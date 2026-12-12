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
  /** Punto de paso intermedio (break) para forzar un corredor distinto. */
  viaPoint?: LatLng;
  /** Penalizar vías de peaje (use_tolls = 0 en Valhalla). */
  avoidTolls?: boolean;
  /** Penalizar autopistas/autovías (use_highways = 0 en Valhalla). */
  avoidHighways?: boolean;
  /** Penalizar ferris (use_ferry = 0 en Valhalla). */
  avoidFerries?: boolean;
}

function buildRouteRequest(
  locations: ValhallaRouteRequest["locations"],
  mode: TravelMode,
  alternates: number,
  avoids?: { tolls?: boolean; highways?: boolean; ferries?: boolean },
): ValhallaRouteRequest {
  const request: ValhallaRouteRequest = {
    locations,
    costing: mode,
    directions_options: { language: "es-ES", units: "kilometers" },
    alternates: Math.max(0, Math.min(3, alternates)),
  };

  // Evitar peajes/autopistas/ferris: en Valhalla son pesos 0..1 (0 = evitar
  // con fuerza); no son prohibiciones, así que si no hay otra ruta se usan
  // igualmente. Peajes/autopistas no aplican a peatón; el ferry sí.
  const avoidOptions: Record<string, number> = {};
  if (mode !== "pedestrian") {
    if (avoids?.tolls) avoidOptions.use_tolls = 0;
    if (avoids?.highways) avoidOptions.use_highways = 0;
  }
  if (avoids?.ferries) avoidOptions.use_ferry = 0;

  if (mode === "motorcycle") {
    // La moto puede ir por calles y autopistas (donde no esté prohibida);
    // solo se evitan los caminos de tierra (trails). Penalizar autopistas
    // forzaba rutas callejeras lentas y con rodeos.
    request.costing_options = {
      motorcycle: {
        use_trails: 0.0,
        ...avoidOptions,
      },
    };
  } else if (Object.keys(avoidOptions).length > 0) {
    request.costing_options = {
      [mode]: avoidOptions,
    };
  }

  return request;
}

async function postValhalla(
  endpoint: string,
  request: ValhallaRouteRequest,
  signal?: AbortSignal,
): Promise<ValhallaRouteResponse> {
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

  try {
    return (await response.json()) as ValhallaRouteResponse;
  } catch {
    throw new RoutingError("La respuesta del servidor de rutas no es válida.", "server");
  }
}

/** Punto intermedio desplazado lateralmente para forzar una ruta distinta. */
function offsetViaPoint(origin: LatLng, destination: LatLng, sign: 1 | -1): LatLng {
  const midLat = (origin.lat + destination.lat) / 2;
  const metersPerDegLat = 110_540;
  const metersPerDegLng = 111_320 * Math.cos((midLat * Math.PI) / 180);
  const vx = (destination.lng - origin.lng) * metersPerDegLng;
  const vy = (destination.lat - origin.lat) * metersPerDegLat;
  const length = Math.hypot(vx, vy);
  if (length === 0) return { lat: midLat, lng: (origin.lng + destination.lng) / 2 };
  const offset = Math.min(3_000, Math.max(150, length * 0.22)) * sign;
  const px = (-vy / length) * offset;
  const py = (vx / length) * offset;
  return {
    lat: midLat + py / metersPerDegLat,
    lng: (origin.lng + destination.lng) / 2 + px / metersPerDegLng,
  };
}

export async function fetchRoutes({
  origin,
  destination,
  mode,
  destinationLabel = "Destino",
  alternates = 2,
  heading,
  signal,
  viaPoint,
  avoidTolls,
  avoidHighways,
  avoidFerries,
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

  const request = buildRouteRequest(
    [
      originLocation,
      ...(viaPoint
        ? [{ lat: viaPoint.lat, lon: viaPoint.lng, type: "break" as const }]
        : []),
      { lat: destination.lat, lon: destination.lng, type: "break" },
    ],
    mode,
    alternates,
    { tolls: avoidTolls, highways: avoidHighways, ferries: avoidFerries },
  );

  const data = await postValhalla(endpoint, request, signal);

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

  // En rutas urbanas cortas/medias Valhalla suele no devolver alternativas.
  // Si faltan candidatas, se piden dos rutas forzadas por un punto intermedio
  // desplazado a cada lado de la recta A-B (en paralelo; si fallan, se ignoran).
  if (alternates > 0 && candidates.length < 3 && !signal?.aborted && !viaPoint) {
    const midLat = (origin.lat + destination.lat) / 2;
    const dx =
      (destination.lng - origin.lng) *
      111_320 *
      Math.cos((midLat * Math.PI) / 180);
    const dy = (destination.lat - origin.lat) * 110_540;
    const straight = Math.hypot(dx, dy);

    if (straight > 600) {
      const viaResults = await Promise.allSettled(
        ([1, -1] as const).map((sign) => {
          const via = offsetViaPoint(origin, destination, sign);
          return postValhalla(
            endpoint,
            buildRouteRequest(
              [
                originLocation,
                { lat: via.lat, lon: via.lng, type: "break" },
                { lat: destination.lat, lon: destination.lng, type: "break" },
              ],
              mode,
              0,
              {
                tolls: avoidTolls,
                highways: avoidHighways,
                ferries: avoidFerries,
              },
            ),
            signal,
          );
        }),
      );

      for (const result of viaResults) {
        if (result.status !== "fulfilled") continue;
        const trip = result.value.trip;
        if (!trip?.legs?.length || trip.status !== 0) continue;

        const plan = buildRoutePlan(trip, {
          id: `${mode}-candidate-via-${createdAt}`,
          mode,
          origin,
          destination,
          destinationLabel,
          label: "Alternativa",
          isPrimary: false,
        });
        if (!plan) continue;

        // Guarda solo para rutas generadas por vía: en trayectos largos el
        // punto lateral puede caer en carreteras lentas (horas de más).
        const bestSoFar = Math.min(
          ...candidates.map((existing) => existing.durationSeconds),
        );
        if (plan.durationSeconds > bestSoFar * 3) continue;

        const isDuplicate = candidates.some(
          (existing) =>
            Math.abs(existing.distanceMeters - plan.distanceMeters) < 20 &&
            Math.abs(existing.durationSeconds - plan.durationSeconds) < 12,
        );
        if (!isDuplicate) candidates.push(plan);
        if (candidates.length >= 3) break;
      }
    }
  }

  if (candidates.length === 0) {
    throw new RoutingError("La ruta recibida no tiene geometría utilizable.", "empty");
  }

  candidates.sort(
    (a, b) =>
      a.durationSeconds - b.durationSeconds || a.distanceMeters - b.distanceMeters,
  );

  // Sin filtrar por duración/distancia: el usuario debe ver siempre la
  // principal (la más rápida) y las alternativas para elegir.
  const plans = candidates
    .slice(0, 3)
    .map((plan, index) => ({
      ...plan,
      id: index === 0 ? `${mode}-principal-${createdAt}` : `${mode}-alt-${index}-${createdAt}`,
      label: index === 0 ? "Ruta principal" : `Alternativa ${index}`,
      isPrimary: index === 0,
    }));

  return plans;
}

export interface FetchDetourOptions {
  origin: LatLng;
  destination: LatLng;
  mode: TravelMode;
  destinationLabel?: string;
  heading?: number;
  /** Duración máxima aceptable: la alternativa debe batir al ETA con tráfico. */
  maxDurationSeconds: number;
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  avoidFerries?: boolean;
}

/**
 * Desvío proactivo por atasco: prueba (en secuencia, no en paralelo) una ruta
 * forzada por un punto lateral a cada lado de la recta posición→destino y
 * devuelve la primera que ahorra tiempo, o la mejor si ambas lo hacen.
 */
export async function fetchDetourRoute({
  origin,
  destination,
  mode,
  destinationLabel,
  heading,
  maxDurationSeconds,
  avoidTolls,
  avoidHighways,
  avoidFerries,
}: FetchDetourOptions): Promise<RoutePlan | null> {
  let best: RoutePlan | null = null;

  for (const sign of [1, -1] as const) {
    try {
      const via = offsetViaPoint(origin, destination, sign);
      const plans = await fetchRoutes({
        origin,
        destination,
        mode,
        destinationLabel,
        alternates: 0,
        heading,
        viaPoint: via,
        avoidTolls,
        avoidHighways,
        avoidFerries,
      });
      const plan = plans[0];
      if (!plan) continue;
      if (plan.durationSeconds <= maxDurationSeconds) return plan;
      if (!best || plan.durationSeconds < best.durationSeconds) best = plan;
    } catch {
      // Sin ruta por este lado: se prueba el otro.
    }
  }

  return best && best.durationSeconds <= maxDurationSeconds ? best : null;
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
