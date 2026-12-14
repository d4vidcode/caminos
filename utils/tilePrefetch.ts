import type { LatLng } from "@/types/navigation";
import { isMapLibreStyle, type MapStyle } from "@/types/settings";

/** Debe coincidir con TILE_CACHE en public/sw.js. */
const TILE_CACHE = "caminos-tiles-v3";
const MAX_PREFETCH_TILES = 1400;
const CONCURRENCY = 6;
/** Zoom prioritario para el corredor: primero el de navegación, luego contexto. */
const CORRIDOR_ZOOMS = [16, 15] as const;
const ROUTE_ZOOMS = [14, 17] as const;
const MAX_ZOOM = 17;

function tileXY(lat: number, lng: number, zoom: number): [number, number] {
  const n = 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  const max = n - 1;
  return [
    Math.min(max, Math.max(0, x)),
    Math.min(max, Math.max(0, y)),
  ];
}

/** Espejo de cómo Leaflet construye la URL de tesela ({s} por (x+y) % subdominios). */
function tileUrl(style: MapStyle, zoom: number, x: number, y: number): string {
  const subdomains = style.subdomains ?? "";
  const subdomain = subdomains
    ? subdomains[Math.abs(x + y) % subdomains.length]
    : "";
  return style.url
    .replace("{s}", subdomain)
    .replace("{z}", String(zoom))
    .replace("{x}", String(x))
    .replace("{y}", String(y))
    .replace("{r}", "");
}

function shouldSkipPrefetch(): boolean {
  if (typeof navigator === "undefined") return true;
  if (!navigator.onLine) return true;
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (connection?.saveData) return true;
  if (
    connection?.effectiveType === "slow-2g" ||
    connection?.effectiveType === "2g"
  ) {
    return true;
  }
  return false;
}

/** Puntos muestreados a lo largo de la polilínea cada `stepMeters`. */
function sampleAlongShape(shape: LatLng[], stepMeters: number): LatLng[] {
  if (shape.length < 2) return shape;
  const sampled: LatLng[] = [shape[0]];
  let sinceLast = 0;
  for (let i = 1; i < shape.length; i += 1) {
    const a = shape[i - 1];
    const b = shape[i];
    const segmentMeters =
      Math.hypot(b.lat - a.lat, b.lng - a.lng) * 111_320 ||
      0;
    let travelled = 0;
    while (sinceLast + (segmentMeters - travelled) >= stepMeters) {
      const missing = stepMeters - sinceLast;
      travelled += missing;
      const ratio = segmentMeters > 0 ? travelled / segmentMeters : 1;
      sampled.push({
        lat: a.lat + (b.lat - a.lat) * ratio,
        lng: a.lng + (b.lng - a.lng) * ratio,
      });
      sinceLast = 0;
    }
    sinceLast += segmentMeters - travelled;
  }
  sampled.push(shape[shape.length - 1]);
  return sampled;
}

function collectTiles(
  style: MapStyle,
  shape: LatLng[],
  zooms: readonly number[],
  withCorridor: boolean,
): string[] {
  const urls = new Set<string>();
  for (const zoom of zooms) {
    if (zoom > style.maxNativeZoom || zoom > MAX_ZOOM) continue;
    // Altura de tesela en metros a esa latitud, muestreo a tercios de tesela.
    const midLat = shape[Math.floor(shape.length / 2)]?.lat ?? 0;
    const tileMeters =
      (40_075_016.686 / 2 ** zoom) * Math.cos((midLat * Math.PI) / 180);
    const stepMeters = Math.max(60, tileMeters / 3);
    for (const point of sampleAlongShape(shape, stepMeters)) {
      const [x, y] = tileXY(point.lat, point.lng, zoom);
      urls.add(tileUrl(style, zoom, x, y));
      if (withCorridor) {
        urls.add(tileUrl(style, zoom, x - 1, y));
        urls.add(tileUrl(style, zoom, x + 1, y));
        urls.add(tileUrl(style, zoom, x, y - 1));
        urls.add(tileUrl(style, zoom, x, y + 1));
      }
    }
  }
  return [...urls];
}

async function downloadWithConcurrency(urls: string[]): Promise<void> {
  let index = 0;
  const worker = async () => {
    while (index < urls.length) {
      const url = urls[index];
      index += 1;
      try {
        await fetch(url, { mode: "no-cors" });
      } catch {
        // Sin red o tesela fallida: la caché simplemente no se pobla.
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker),
  );
}

/**
 * Descarga en segundo plano las teselas del corredor de la ruta para que el
 * Service Worker las sirva desde caché (también sin conexión). Idempotente:
 * las URLs ya cacheadas se saltan. No bloquea la UI.
 */
export async function prefetchRouteTiles(
  shape: LatLng[] | LatLng[][],
  style: MapStyle,
): Promise<void> {
  const shapes = Array.isArray(shape[0]) ? (shape as LatLng[][]) : [shape as LatLng[]];
  const usable = shapes.filter((item) => item.length >= 2);
  if (shouldSkipPrefetch() || usable.length === 0 || isMapLibreStyle(style.id)) return;

  let alreadyCached = new Set<string>();
  try {
    const cache = await caches.open(TILE_CACHE);
    alreadyCached = new Set((await cache.keys()).map((request) => request.url));
  } catch {
    // Sin Cache Storage disponible: se descarga igualmente vía SW/red.
  }

  // La primera forma (ruta principal) manda en el orden; el tope global
  // recorta primero el corredor de las alternativas.
  const wantedSet = new Set<string>();
  for (const item of usable) {
    for (const url of collectTiles(style, item, CORRIDOR_ZOOMS, true)) {
      wantedSet.add(url);
    }
    for (const url of collectTiles(style, item, ROUTE_ZOOMS, false)) {
      wantedSet.add(url);
    }
  }
  const wanted = [...wantedSet].filter((url) => !alreadyCached.has(url));

  if (wanted.length === 0) return;
  await downloadWithConcurrency(wanted.slice(0, MAX_PREFETCH_TILES));
}
