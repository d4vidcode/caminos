import { isMapLibreStyle, type MapStyle } from "@/types/settings";

/** Debe coincidir con TILE_CACHE en public/sw.js. */
const TILE_CACHE = "caminos-tiles-v3";
/** Tope por zona: protege el móvil y el servicio de teselas. */
export const MAX_ZONE_TILES = 6000;
const CONCURRENCY = 5;
/** Tamaño medio estimado de una tesela Esri PNG (para la estimación en MB). */
const AVG_TILE_BYTES = 16_000;

export interface ZoneBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export type ZoneQuality = "light" | "medium" | "detailed";

export const QUALITY_OPTIONS: Array<{
  id: ZoneQuality;
  label: string;
  zooms: number[];
  hint: string;
}> = [
  { id: "light", label: "Ligera", zooms: [12, 13, 14], hint: "z12–14 · panorámica" },
  { id: "medium", label: "Media", zooms: [13, 14, 15], hint: "z13–15 · conducción" },
  { id: "detailed", label: "Detallada", zooms: [14, 15, 16], hint: "z14–16 · calles" },
];

/**
 * Solo los estilos servidos por Esri (ArcGIS) se ofrecen para descarga de
 * zonas. OpenTopoMap prohíbe copiar/descargar sus teselas para uso offline y
 * la política de tile.openstreetmap.org no permite descarga masiva; Mapa
 * Inter es vectorial (MapLibre), así que tampoco aplica.
 */
export function styleAllowsOfflineDownloads(style: MapStyle): boolean {
  if (isMapLibreStyle(style.id)) return false;
  try {
    return new URL(style.url).hostname.endsWith("arcgisonline.com");
  } catch {
    return false;
  }
}

function tileX(lng: number, zoom: number): number {
  const n = 2 ** zoom;
  return Math.floor(((lng + 180) / 360) * n);
}

function tileY(lat: number, zoom: number): number {
  const n = 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
}

function tileRange(
  bounds: ZoneBounds,
  zoom: number,
): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const max = 2 ** zoom - 1;
  const clampIndex = (value: number) =>
    Math.min(max, Math.max(0, value));
  return {
    xMin: clampIndex(tileX(bounds.minLng, zoom)),
    xMax: clampIndex(tileX(bounds.maxLng, zoom)),
    yMin: clampIndex(tileY(bounds.maxLat, zoom)),
    yMax: clampIndex(tileY(bounds.minLat, zoom)),
  };
}

export function tileCountForBounds(
  bounds: ZoneBounds,
  zooms: number[],
  maxNativeZoom: number,
): number {
  let total = 0;
  for (const zoom of zooms) {
    if (zoom > maxNativeZoom) continue;
    const { xMin, xMax, yMin, yMax } = tileRange(bounds, zoom);
    total += (xMax - xMin + 1) * (yMax - yMin + 1);
  }
  return total;
}

export function estimateZoneBytes(tiles: number): number {
  return tiles * AVG_TILE_BYTES;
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

export function collectZoneTileUrls(
  style: MapStyle,
  bounds: ZoneBounds,
  zooms: number[],
): string[] {
  const urls = new Set<string>();
  for (const zoom of zooms) {
    if (zoom > style.maxNativeZoom) continue;
    const { xMin, xMax, yMin, yMax } = tileRange(bounds, zoom);
    for (let x = xMin; x <= xMax; x += 1) {
      for (let y = yMin; y <= yMax; y += 1) {
        urls.add(tileUrl(style, zoom, x, y));
      }
    }
  }
  return [...urls];
}

function assertDownloadAllowed() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error("Sin conexión. Conecta a internet para descargar la zona.");
  }
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (connection?.saveData) {
    throw new Error("El ahorro de datos está activado: no se descargan zonas.");
  }
  if (
    connection?.effectiveType === "slow-2g" ||
    connection?.effectiveType === "2g"
  ) {
    throw new Error("Conexión demasiado lenta para descargar una zona.");
  }
}

export interface ZoneDownloadProgress {
  done: number;
  total: number;
  failed: number;
  cancelled: boolean;
}

/**
 * Descarga las teselas de la zona a través del Service Worker (que las guarda
 * en la caché de teselas). Omite las que ya estén cacheadas. Devuelve cuántas
 * se han descargado realmente.
 */
export async function downloadZoneTiles(options: {
  style: MapStyle;
  bounds: ZoneBounds;
  zooms: number[];
  onProgress?: (progress: ZoneDownloadProgress) => void;
  shouldCancel?: () => boolean;
}): Promise<{ downloaded: number; total: number; failed: number; cancelled: boolean }> {
  assertDownloadAllowed();

  const allUrls = collectZoneTileUrls(options.style, options.bounds, options.zooms);

  let cachedUrls = new Set<string>();
  try {
    const cache = await caches.open(TILE_CACHE);
    cachedUrls = new Set((await cache.keys()).map((request) => request.url));
  } catch {
    // Sin Cache Storage: el SW cacheará lo que pueda al descargar.
  }

  const pending = allUrls.filter((url) => !cachedUrls.has(url));
  const total = pending.length;
  let index = 0;
  let done = 0;
  let failed = 0;
  let cancelled = false;

  const report = () => {
    options.onProgress?.({ done, total, failed, cancelled });
  };
  report();

  const worker = async () => {
    while (index < pending.length) {
      if (options.shouldCancel?.()) {
        cancelled = true;
        return;
      }
      const url = pending[index];
      index += 1;
      try {
        await fetch(url, { mode: "no-cors" });
      } catch {
        failed += 1;
      }
      done += 1;
      if (done % 5 === 0 || done === total) report();
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, Math.max(1, total)) }, worker),
  );
  report();

  return { downloaded: done - failed, total, failed, cancelled };
}

/** Borra de la caché de teselas las URLs de una zona ya descargada. */
export async function deleteZoneTiles(
  style: MapStyle,
  bounds: ZoneBounds,
  zooms: number[],
): Promise<number> {
  const urls = collectZoneTileUrls(style, bounds, zooms);
  try {
    const cache = await caches.open(TILE_CACHE);
    let deleted = 0;
    for (const url of urls) {
      if (await cache.delete(url)) deleted += 1;
    }
    return deleted;
  } catch {
    return 0;
  }
}

/** Uso de almacenamiento del origen (cachés + IndexedDB + localStorage). */
export async function getStorageUsage(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
    const estimate = await navigator.storage.estimate();
    if (typeof estimate.usage !== "number" || typeof estimate.quota !== "number") {
      return null;
    }
    return { usage: estimate.usage, quota: estimate.quota };
  } catch {
    return null;
  }
}
