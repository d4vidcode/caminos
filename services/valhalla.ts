import type { LatLng, RoutePlan, TravelMode } from "@/types/navigation";
import type {
  ValhallaAlternate,
  ValhallaRouteRequest,
  ValhallaRouteResponse,
  ValhallaTrip,
} from "@/types/valhalla";
import { buildRoutePlan } from "@/utils/routeBuilder";

const DEFAULT_VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";
const ROUTE_TIMEOUT_MS = 25_000;

export class RoutingError extends Error {
  readonly code: "aborted" | "timeout" | "network" | "server" | "empty";

  constructor(
    message: string,
    code: "aborted" | "timeout" | "network" | "server" | "empty",
  ) {
    super(message);
    this.name = "RoutingError";
    this.code = code;
  }
}

export interface FetchRoutesOptions {
  origin: LatLng;
  destination: LatLng;
  mode: TravelMode;
  destinationLabel?: string;
  alternates?: number;
  heading?: number;
  signal?: AbortSignal;
}

export async function fetchRoutes({
  origin,
  destination,
  mode,
  destinationLabel = "Destino",
  alternates = 2,
  heading,
  signal,
}: FetchRoutesOptions): Promise<RoutePlan[]> {
  const endpoint =
    process.env.NEXT_PUBLIC_VALHALLA_URL?.trim() || DEFAULT_VALHALLA_URL;

  const originLocation: ValhallaRouteRequest["locations"][number] = {
    lat: origin.lat,
    lon: origin.lng,
    type: "break",
  };

  if (typeof heading === "number" && Number.isFinite(heading)) {
    originLocation.heading = Math.round(((heading % 360) + 360) % 360);
    originLocation.heading_tolerance = 60;
  }

  const request: ValhallaRouteRequest = {
    locations: [
      originLocation,
      { lat: destination.lat, lon: destination.lng, type: "break" },
    ],
    costing: mode,
    directions_options: { language: "es-ES", units: "kilometers" },
    alternates: Math.max(0, Math.min(3, alternates)),
  };

  if (mode === "motorcycle") {
    // La moto puede ir por calles y autopistas (donde no esté prohibida);
    // solo se evitan los caminos de tierra (trails). Penalizar autopistas
    // forzaba rutas callejeras lentas y con rodeos.
    request.costing_options = {
      motorcycle: {
        use_trails: 0.0,
      },
    };
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener("abort", abortFromCaller);
  const timeout = setTimeout(() => controller.abort(), ROUTE_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(request),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    if (signal?.aborted) {
      throw new RoutingError("Búsqueda de ruta cancelada.", "aborted");
    }
    if (controller.signal.aborted) {
      throw new RoutingError(
        "El servidor de rutas tardó demasiado. Inténtalo de nuevo.",
        "timeout",
      );
    }
    throw new RoutingError(
      "No hay conexión con el servidor de rutas. Revisa tu red.",
      "network",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: string };
      detail = body?.error ?? "";
    } catch {
      // Sin cuerpo útil.
    }

    if (response.status === 429) {
      throw new RoutingError(
        "El servidor de rutas está ocupado. Espera unos segundos.",
        "server",
      );
    }

    throw new RoutingError(
      detail ||
        `El servidor de rutas respondió con un error (${response.status}).`,
      "server",
    );
  }

  let data: ValhallaRouteResponse;
  try {
    data = (await response.json()) as ValhallaRouteResponse;
  } catch {
    throw new RoutingError("La respuesta del servidor de rutas no es válida.", "server");
  }

  if (!data?.trip?.legs?.length) {
    throw new RoutingError("No se encontró una ruta para ese destino.", "empty");
  }

  if (data.trip.status !== 0) {
    throw new RoutingError(
      data.trip.status_message || "No se pudo calcular la ruta.",
      "server",
    );
  }

  const createdAt = Date.now().toString(36);

  // Valhalla no garantiza que el trip principal sea siempre la ruta más
  // rápida: a veces una alternativa resulta más corta/rápida (rodeos del
  // 2-3x frente a la recta). Se evalúan todos los candidatos y se promueve
  // a principal la más rápida (desempate: la más corta).
  const candidates: RoutePlan[] = [];

  const primaryTrip = buildRoutePlan(data.trip, {
    id: `${mode}-candidate-trip-${createdAt}`,
    mode,
    origin,
    destination,
    destinationLabel,
    label: "Ruta principal",
    isPrimary: false,
  });
  if (primaryTrip) candidates.push(primaryTrip);

  const alternatesRaw = data.alternates ?? [];

  for (let i = 0; i < alternatesRaw.length; i += 1) {
    const entry = alternatesRaw[i] as ValhallaAlternate | ValhallaTrip;
    const trip = "trip" in entry ? entry.trip : entry;
    if (!trip?.legs?.length || trip.status !== 0) continue;

    const plan = buildRoutePlan(trip, {
      id: `${mode}-candidate-alt-${i}-${createdAt}`,
      mode,
      origin,
      destination,
      destinationLabel,
      label: "Alternativa",
      isPrimary: false,
    });

    if (!plan) continue;

    const isDuplicate = candidates.some(
      (existing) =>
        Math.abs(existing.distanceMeters - plan.distanceMeters) < 20 &&
        Math.abs(existing.durationSeconds - plan.durationSeconds) < 12,
    );
    if (!isDuplicate) candidates.push(plan);
  }

  if (candidates.length === 0) {
    throw new RoutingError("La ruta recibida no tiene geometría utilizable.", "empty");
  }

  candidates.sort(
    (a, b) =>
      a.durationSeconds - b.durationSeconds || a.distanceMeters - b.distanceMeters,
  );

  const best = candidates[0];
  const plans = candidates
    .filter(
      (plan, index) =>
        index === 0 ||
        (plan.durationSeconds <= best.durationSeconds * 1.6 &&
          plan.distanceMeters <= best.distanceMeters * 1.75),
    )
    .slice(0, 3)
    .map((plan, index) => ({
      ...plan,
      id: index === 0 ? `${mode}-principal-${createdAt}` : `${mode}-alt-${index}-${createdAt}`,
      label: index === 0 ? "Ruta principal" : `Alternativa ${index}`,
      isPrimary: index === 0,
    }));

  return plans;
}

export function routingErrorMessage(error: unknown): string {
  if (error instanceof RoutingError) {
    return error.message;
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "Sin conexión. Conecta a internet para calcular una ruta nueva.";
  }
  return "No se pudo calcular la ruta. Inténtalo de nuevo.";
}
