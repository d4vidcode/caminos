import type { LatLng, RoutePlan } from "@/types/navigation";
import {
  buildRouteMetrics,
  haversine,
  nearestPointOnRoute,
  pointAtDistance,
} from "@/utils/geo";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const QUERY_TIMEOUT_MS = 35_000;
const SAMPLE_RADIUS_M = 4_000;
const MAX_ROUTE_DISTANCE_M = 2_500;
const DESTINATION_RADIUS_M = 3_000;
const MAX_STOPS = 6;

export type StopAmenity = "fuel" | "parking" | "pharmacy";

export interface RouteStop {
  id: string;
  amenity: StopAmenity;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  operator?: string;
  /** Metros desde la parada hasta la polilínea de la ruta (modo “en ruta”). */
  distanceToRouteMeters?: number;
  /** Distancia recorrida sobre la ruta hasta el punto más cercano (modo “en ruta”). */
  alongMeters?: number;
  /** Metros que quedarían de ruta desde ese punto hasta el destino. */
  remainingMeters?: number;
  /** Metros desde la parada hasta el destino (modo “cerca del destino”). */
  distanceToDestinationMeters?: number;
}

export class OverpassError extends Error {
  readonly code: "aborted" | "timeout" | "network" | "server";

  constructor(message: string, code: OverpassError["code"]) {
    super(message);
    this.name = "OverpassError";
    this.code = code;
  }
}

const FALLBACK_NAME: Record<StopAmenity, string> = {
  fuel: "Gasolinera",
  parking: "Parking",
  pharmacy: "Farmacia",
};

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

function addressFromTags(tags: Record<string, string>): string | undefined {
  const street = tags["addr:street"];
  const houseNumber = tags["addr:housenumber"];
  const city =
    tags["addr:city"] || tags["addr:town"] || tags["addr:village"];
  const streetPart = street
    ? houseNumber
      ? `${street} ${houseNumber}`
      : street
    : undefined;
  const parts = [streetPart, city].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function parseStop(element: OverpassElement, amenity: StopAmenity): RouteStop | null {
  const lat = element.lat ?? element.center?.lat;
  const lng = element.lon ?? element.center?.lon;
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const tags = element.tags ?? {};
  const name = tags.name || tags.brand || tags.operator || FALLBACK_NAME[amenity];
  const operator = tags.operator && tags.operator !== name ? tags.operator : undefined;

  return {
    id: `${element.type ?? "node"}/${element.id ?? `${lat},${lng}`}`,
    amenity,
    name,
    lat,
    lng,
    address: addressFromTags(tags),
    operator,
  };
}

/**
 * Una sola consulta a Overpass por tipo de parada (un `amenity` por
 * petición): la unión de `around:` sobre cada punto muestreado de la ruta.
 */
async function queryOverpass(
  amenity: StopAmenity,
  centers: LatLng[],
  radiusM: number,
  signal?: AbortSignal,
): Promise<RouteStop[]> {
  if (centers.length === 0) return [];

  const aroundClauses = centers
    .map(
      (center) =>
        `  node["amenity"="${amenity}"](around:${radiusM},${center.lat},${center.lng});\n` +
        `  way["amenity"="${amenity}"](around:${radiusM},${center.lat},${center.lng});\n` +
        `  relation["amenity"="${amenity}"](around:${radiusM},${center.lat},${center.lng});`,
    )
    .join("\n");
  const query = `[out:json][timeout:25];\n(\n${aroundClauses}\n);\nout center tags;`;

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener("abort", abortFromCaller);
  const timeout = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({ data: query }).toString(),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    if (signal?.aborted) {
      throw new OverpassError("Búsqueda de paradas cancelada.", "aborted");
    }
    if (controller.signal.aborted) {
      throw new OverpassError(
        "La búsqueda de paradas tardó demasiado. Inténtalo de nuevo.",
        "timeout",
      );
    }
    throw new OverpassError(
      "El servicio de paradas (Overpass) no responde ahora. Revisa tu conexión e inténtalo de nuevo.",
      "network",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new OverpassError(
        "El servicio de paradas (Overpass) está ocupado. Espera unos segundos e inténtalo de nuevo.",
        "server",
      );
    }
    throw new OverpassError(
      "El servicio de paradas (Overpass) no responde ahora. Inténtalo de nuevo.",
      "server",
    );
  }

  let data: OverpassResponse;
  try {
    data = (await response.json()) as OverpassResponse;
  } catch {
    throw new OverpassError(
      "La respuesta del servicio de paradas (Overpass) no es válida.",
      "server",
    );
  }

  const seen = new Set<string>();
  const stops: RouteStop[] = [];
  for (const element of data.elements ?? []) {
    const stop = parseStop(element, amenity);
    if (!stop || seen.has(stop.id)) continue;
    seen.add(stop.id);
    stops.push(stop);
  }
  return stops;
}

/**
 * Paradas a lo largo de la ruta: se muestrea la polilínea (~12 puntos) y se
 * busca en un radio de 4 km alrededor de cada muestra; luego se descartan
 * las que quedan lejos del camino (>2,5 km) o pegadas a origen/destino
 * (fuera del 2-98 % del recorrido) y se devuelven las 6 más cercanas.
 */
export async function findStopsAlongRoute(
  plan: RoutePlan,
  amenity: StopAmenity,
  signal?: AbortSignal,
): Promise<RouteStop[]> {
  const metrics = buildRouteMetrics(plan.shape);
  const total = metrics.total;
  if (total <= 0 || plan.shape.length < 2) return [];

  const step = Math.min(40_000, Math.max(8_000, total / 12));
  const sampleCount = Math.min(12, Math.max(1, Math.ceil(total / step)));
  const centers: LatLng[] = [];
  for (let i = 0; i < sampleCount; i += 1) {
    centers.push(pointAtDistance(metrics, ((i + 0.5) * total) / sampleCount));
  }

  const raw = await queryOverpass(amenity, centers, SAMPLE_RADIUS_M, signal);
  const minAlong = total * 0.02;
  const maxAlong = total * 0.98;

  return raw
    .map((stop) => {
      const nearest = nearestPointOnRoute(metrics, { lat: stop.lat, lng: stop.lng });
      return {
        ...stop,
        distanceToRouteMeters: nearest.distance,
        alongMeters: nearest.along,
        remainingMeters: Math.max(0, total - nearest.along),
      };
    })
    .filter(
      (stop) =>
        (stop.distanceToRouteMeters ?? Number.POSITIVE_INFINITY) <=
          MAX_ROUTE_DISTANCE_M &&
        (stop.alongMeters ?? 0) >= minAlong &&
        (stop.alongMeters ?? Number.POSITIVE_INFINITY) <= maxAlong,
    )
    .sort(
      (a, b) =>
        (a.distanceToRouteMeters ?? 0) - (b.distanceToRouteMeters ?? 0),
    )
    .slice(0, MAX_STOPS);
}

/** Paradas en un radio de 3 km alrededor del destino de la ruta. */
export async function findStopsNearDestination(
  plan: RoutePlan,
  amenity: StopAmenity,
  signal?: AbortSignal,
): Promise<RouteStop[]> {
  const raw = await queryOverpass(
    amenity,
    [plan.destination],
    DESTINATION_RADIUS_M,
    signal,
  );

  return raw
    .map((stop) => ({
      ...stop,
      distanceToDestinationMeters: haversine(
        { lat: stop.lat, lng: stop.lng },
        plan.destination,
      ),
    }))
    .filter(
      (stop) =>
        (stop.distanceToDestinationMeters ?? Number.POSITIVE_INFINITY) <=
        DESTINATION_RADIUS_M,
    )
    .sort(
      (a, b) =>
        (a.distanceToDestinationMeters ?? 0) -
        (b.distanceToDestinationMeters ?? 0),
    )
    .slice(0, MAX_STOPS);
}

export function stopsErrorMessage(error: unknown): string {
  if (error instanceof OverpassError) return error.message;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "Sin conexión: no se pueden buscar paradas ahora.";
  }
  return "El servicio de paradas (Overpass) no responde ahora. Inténtalo de nuevo.";
}
