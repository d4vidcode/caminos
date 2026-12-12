import type { LatLng, Place } from "@/types/navigation";
import { compactLabel } from "@/utils/format";

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const searchCache = new Map<string, Place[]>();
const reverseCache = new Map<string, string>();
const CACHE_LIMIT = 30;

interface NominatimSearchResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: Record<string, string>;
  /** [minLat, maxLat, minLng, maxLng] como cadenas (respuesta de Nominatim). */
  boundingbox?: string[];
}

interface NominatimReverseResult {
  display_name?: string;
  address?: Record<string, string>;
}

export class GeocodingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeocodingError";
  }
}

function remember<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= CACHE_LIMIT) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, value);
}

function shortLabel(result: NominatimSearchResult): string {
  const address = result.address ?? {};
  const parts = result.display_name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const road = address.road || address.pedestrian || address.footway;
  if (road && address.house_number) {
    const city = address.city || address.town || address.village || address.municipality;
    return compactLabel(
      [road === parts[0] ? parts[0] : `${road} ${address.house_number}`, city]
        .filter(Boolean)
        .join(", "),
    );
  }

  return compactLabel(parts.slice(0, 3).join(", "));
}

export async function searchAddress(
  query: string,
  options: { near?: LatLng | null; signal?: AbortSignal; limit?: number } = {},
): Promise<Place[]> {
  const trimmed = query.replace(/\s+/g, " ").trim();
  if (trimmed.length < 3) return [];

  const cacheKey = `${trimmed.toLowerCase()}|${options.near ? `${options.near.lat.toFixed(1)},${options.near.lng.toFixed(1)}` : "any"}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const url = new URL(`${NOMINATIM_BASE}/search`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", trimmed);
  url.searchParams.set("limit", String(options.limit ?? 6));
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "es");
  url.searchParams.set("dedupe", "1");

  if (options.near) {
    const delta = 0.6;
    url.searchParams.set(
      "viewbox",
      [
        options.near.lng - delta,
        options.near.lat + delta,
        options.near.lng + delta,
        options.near.lat - delta,
      ].join(","),
    );
    url.searchParams.set("bounded", "0");
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "Accept-Language": "es",
      },
      signal: options.signal,
      cache: "no-store",
    });
  } catch {
    if (options.signal?.aborted) return [];
    throw new GeocodingError("No hay conexión para buscar direcciones.");
  }

  if (!response.ok) {
    throw new GeocodingError(
      response.status === 429
        ? "Demasiadas búsquedas. Espera un momento."
        : "El buscador no está disponible ahora mismo.",
    );
  }

  let data: NominatimSearchResult[];
  try {
    data = (await response.json()) as NominatimSearchResult[];
  } catch {
    throw new GeocodingError("La respuesta del buscador no es válida.");
  }

  const places: Place[] = data
    .map<Place | null>((result) => {
      const lat = Number.parseFloat(result.lat);
      const lng = Number.parseFloat(result.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

      return {
        lat,
        lng,
        label: shortLabel(result),
        detail: result.display_name,
        source: "search" as const,
      };
    })
    .filter((place): place is Place => place !== null);

  remember(searchCache, cacheKey, places);
  return places;
}

export interface PlaceBoundsResult {
  label: string;
  detail: string;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number };
}

/**
 * Busca lugares devolviendo su caja envolvente (boundingbox de Nominatim),
 * para descargar zonas offline. Si un resultado no trajera caja, se usa una
 * ventana pequeña (±0,05°) alrededor de sus coordenadas.
 */
export async function searchPlaceBounds(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceBoundsResult[]> {
  const trimmed = query.replace(/\s+/g, " ").trim();
  if (trimmed.length < 3) return [];

  const url = new URL(`${NOMINATIM_BASE}/search`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", trimmed);
  url.searchParams.set("limit", "5");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "es");
  url.searchParams.set("dedupe", "1");

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "Accept-Language": "es",
      },
      signal,
      cache: "no-store",
    });
  } catch {
    if (signal?.aborted) return [];
    throw new GeocodingError("No hay conexión para buscar la ciudad.");
  }

  if (!response.ok) {
    throw new GeocodingError(
      response.status === 429
        ? "Demasiadas búsquedas. Espera un momento."
        : "El buscador no está disponible ahora mismo.",
    );
  }

  let data: NominatimSearchResult[];
  try {
    data = (await response.json()) as NominatimSearchResult[];
  } catch {
    throw new GeocodingError("La respuesta del buscador no es válida.");
  }

  const results: PlaceBoundsResult[] = [];
  for (const result of data) {
    const lat = Number.parseFloat(result.lat);
    const lng = Number.parseFloat(result.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    let bounds: PlaceBoundsResult["bounds"];
    const box = result.boundingbox?.map((value) => Number.parseFloat(value));
    if (box && box.length === 4 && box.every((value) => Number.isFinite(value))) {
      bounds = { minLat: box[0], maxLat: box[1], minLng: box[2], maxLng: box[3] };
    } else {
      bounds = {
        minLat: lat - 0.05,
        maxLat: lat + 0.05,
        minLng: lng - 0.05,
        maxLng: lng + 0.05,
      };
    }

    results.push({
      label: shortLabel(result),
      detail: result.display_name,
      bounds,
    });
  }
  return results;
}

export async function reverseAddress(
  position: LatLng,
  signal?: AbortSignal,
): Promise<string | null> {
  const cacheKey = `${position.lat.toFixed(3)},${position.lng.toFixed(3)}`;
  const cached = reverseCache.get(cacheKey);
  if (cached) return cached;

  const url = new URL(`${NOMINATIM_BASE}/reverse`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(position.lat));
  url.searchParams.set("lon", String(position.lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("accept-language", "es");

  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json", "Accept-Language": "es" },
      signal,
      cache: "no-store",
    });
    if (!response.ok) return null;

    const data = (await response.json()) as NominatimReverseResult;
    const address = data.address ?? {};
    const road =
      address.road ||
      address.pedestrian ||
      address.footway ||
      address.square ||
      address.neighbourhood ||
      address.suburb;
    const city =
      address.city || address.town || address.village || address.municipality;

    const label = [road, city].filter(Boolean).join(", ");
    if (!label) return null;

    const finalLabel = compactLabel(label, 52);
    remember(reverseCache, cacheKey, finalLabel);
    return finalLabel;
  } catch {
    return null;
  }
}
