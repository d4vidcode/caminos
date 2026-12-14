import { isMapLibreStyle, type MapStyle } from "@/types/settings";

/** Debe coincidir con TILE_CACHE en public/sw.js. */
const TILE_CACHE = "caminos-tiles-v3";
/** Tope por zona: protege el móvil y el servicio de teselas. */
export const MAX_ZONE_TILES = 6000;
const CONCURRENCY = 5;
/** Tamaño medio estimado de una tesela Esri PNG (para la estimación en MB). */
const AVG_TILE_BYTES = 16_000;
/** Tesela vectorial .pbf media (OpenFreeMap): más pesada que un PNG Esri. */
const AVG_VECTOR_TILE_BYTES = 45_000;
/** Zoom máximo habitual de las teselas vectoriales del planeta (se sobrezoomiza). */
const VECTOR_MAX_ZOOM = 14;
/** TileJSON del DEM de terreno de Mapa Inter (mismo que usa MapLibreView). */
const TERRAIN_TILEJSON = "https://tiles.mapterhorn.com/tilejson.json";
/** Rangos de glifos a precargar: cubre latín y latín extendido (español). */
const GLYPH_RANGES = ["0-255", "256-511", "512-767", "768-1023"];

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
 * Estilos con descarga de zonas:
 * - Esri (ArcGIS): teselas ráster clásicas.
 * - Inter vectoriales (Liberty/Bright/Positron): teselas .pbf + glifos +
 *   sprite (+ DEM en Liberty), descubiertas desde el JSON del estilo.
 * - Inter Satélite: ráster Esri servido por MapLibre (mismas URL).
 * OpenTopoMap y tile.openstreetmap.org quedan fuera por sus políticas.
 */
export function styleAllowsOfflineDownloads(style: MapStyle): boolean {
  if (isVectorMapLibreStyle(style)) return true;
  try {
    return new URL(style.url).hostname.endsWith("arcgisonline.com");
  } catch {
    return false;
  }
}

/** Estilo MapLibre con fuentes vectoriales (todos menos el Satélite ráster). */
export function isVectorMapLibreStyle(style: MapStyle): boolean {
  return isMapLibreStyle(style.id) && style.id !== "inter-satellite";
}

/** Zooms útiles según el tipo: vectoriales topan en z14; ráster, en su nativo. */
export function zoneZoomsForStyle(style: MapStyle, zooms: number[]): number[] {
  const maxZoom = isVectorMapLibreStyle(style) ? VECTOR_MAX_ZOOM : style.maxNativeZoom;
  return [...new Set(zooms.filter((zoom) => zoom <= maxZoom))].sort((a, b) => a - b);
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

export function estimateZoneBytes(tiles: number, style?: MapStyle): number {
  const avg =
    style && isVectorMapLibreStyle(style) ? AVG_VECTOR_TILE_BYTES : AVG_TILE_BYTES;
  return tiles * avg;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Plantilla usable solo si sus placeholders son {z}/{x}/{y} (nada de bbox-epsg). */
function isXyzTemplate(template: string): boolean {
  const placeholders = [...template.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
  return placeholders.every((name) => ["z", "x", "y"].includes(name));
}

function fillXyzTemplate(template: string, zoom: number, x: number, y: number): string {
  return template
    .replace("{z}", String(zoom))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
}

function addTemplateTiles(
  urls: Set<string>,
  template: string,
  bounds: ZoneBounds,
  zooms: number[],
): void {
  for (const zoom of zooms) {
    const { xMin, xMax, yMin, yMax } = tileRange(bounds, zoom);
    for (let x = xMin; x <= xMax; x += 1) {
      for (let y = yMin; y <= yMax; y += 1) {
        urls.add(fillXyzTemplate(template, zoom, x, y));
      }
    }
  }
}

interface VectorStyleAssets {
  tileTemplates: string[];
  glyphTemplate: string | null;
  spriteBase: string | null;
  fontStacks: string[][];
}

const vectorAssetsCache = new Map<string, Promise<VectorStyleAssets>>();

/** Lee el JSON del estilo (pasa por el SW, que lo cachea) y extrae sus fuentes. */
function fetchVectorAssets(style: MapStyle): Promise<VectorStyleAssets> {
  const styleUrl = style.maplibreUrl;
  if (!styleUrl) {
    return Promise.reject(new Error("Este estilo Inter no declara URL de estilo."));
  }
  const cached = vectorAssetsCache.get(styleUrl);
  if (cached) return cached;

  const promise = (async (): Promise<VectorStyleAssets> => {
    const response = await fetch(styleUrl);
    if (!response.ok) throw new Error(`No se pudo leer el estilo (${response.status}).`);
    const json: unknown = await response.json();
    if (!isRecord(json)) throw new Error("Estilo MapLibre no válido.");

    const tileTemplates: string[] = [];
    const sources = isRecord(json.sources) ? json.sources : {};
    for (const source of Object.values(sources)) {
      if (!isRecord(source)) continue;
      const direct = stringArray(source.tiles).filter(isXyzTemplate);
      if (direct.length > 0) {
        tileTemplates.push(...direct);
        continue;
      }
      if (typeof source.url === "string") {
        try {
          const tilejsonResponse = await fetch(source.url);
          if (!tilejsonResponse.ok) continue;
          const tilejson: unknown = await tilejsonResponse.json();
          if (isRecord(tilejson)) {
            tileTemplates.push(...stringArray(tilejson.tiles).filter(isXyzTemplate));
          }
        } catch {
          // Sin TileJSON de esa fuente: se omite.
        }
      }
    }

    const fontStacks: string[][] = [];
    const seenStacks = new Set<string>();
    const layers = Array.isArray(json.layers) ? json.layers : [];
    for (const layer of layers) {
      if (!isRecord(layer) || !isRecord(layer.layout)) continue;
      const stack = stringArray(layer.layout["text-font"]);
      const key = stack.join(",");
      if (stack.length > 0 && !seenStacks.has(key)) {
        seenStacks.add(key);
        fontStacks.push(stack);
      }
    }

    const spriteRaw = typeof json.sprite === "string"
      ? json.sprite
      : isRecord(json.sprite) && typeof json.sprite.url === "string"
        ? json.sprite.url
        : null;

    return {
      tileTemplates,
      glyphTemplate: typeof json.glyphs === "string" ? json.glyphs : null,
      spriteBase: spriteRaw ? spriteRaw.replace(/\.json$/, "") : null,
      fontStacks,
    };
  })();

  vectorAssetsCache.set(styleUrl, promise);
  return promise;
}

/** Teselas ráster clásicas (Esri/OpenTopoMap…) para una zona. */
function collectRasterTileUrls(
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

/**
 * URLs a descargar para una zona. En estilos vectoriales incluye además
 * glifos, sprite y (en Liberty) las teselas del DEM de terreno, para que
 * el mapa abra completo sin conexión.
 */
async function collectZoneTileUrls(
  style: MapStyle,
  bounds: ZoneBounds,
  zooms: number[],
): Promise<string[]> {
  if (!isVectorMapLibreStyle(style)) {
    return collectRasterTileUrls(style, bounds, zooms);
  }

  const assets = await fetchVectorAssets(style);
  const effectiveZooms = zoneZoomsForStyle(style, zooms);
  const urls = new Set<string>();

  for (const template of assets.tileTemplates) {
    addTemplateTiles(urls, template, bounds, effectiveZooms);
  }

  if (assets.glyphTemplate) {
    for (const stack of assets.fontStacks) {
      for (const range of GLYPH_RANGES) {
        urls.add(
          assets.glyphTemplate
            .replace("{fontstack}", encodeURIComponent(stack.join(",")))
            .replace("{range}", range),
        );
      }
    }
  }

  if (assets.spriteBase) {
    for (const suffix of [".json", ".png", "@2x.json", "@2x.png", "@3x.json", "@3x.png"]) {
      urls.add(`${assets.spriteBase}${suffix}`);
    }
  }

  if (style.id === "mapa-inter") {
    try {
      const response = await fetch(TERRAIN_TILEJSON);
      if (response.ok) {
        const tilejson: unknown = await response.json();
        if (isRecord(tilejson)) {
          const maxZoom =
            typeof tilejson.maxzoom === "number" ? tilejson.maxzoom : 12;
          const demZooms = effectiveZooms.filter(
            (zoom) => zoom <= maxZoom && zoom >= 8,
          );
          for (const template of stringArray(tilejson.tiles).filter(isXyzTemplate)) {
            addTemplateTiles(urls, template, bounds, demZooms);
          }
        }
      }
    } catch {
      // Sin DEM la zona vectorial sigue siendo útil en plano.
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

  const allUrls = await collectZoneTileUrls(options.style, options.bounds, options.zooms);
  const vector = isVectorMapLibreStyle(options.style);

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
        // Ráster Esri: no-cors opaco (como siempre). Vectorial: CORS normal
        // (OpenFreeMap/Mapterhorn lo permiten) para no cachear errores.
        await fetch(url, vector ? undefined : { mode: "no-cors" });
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
  const urls = await collectZoneTileUrls(style, bounds, zooms);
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
