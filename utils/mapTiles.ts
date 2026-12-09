/**
 * Teselas del mapa.
 *
 * CARTO exige una API key desde agosto de 2026 y sin ella devuelve teselas con
 * la marca de agua "API KEY REQUIRED". Por eso el valor por defecto es el mapa
 * oscuro de Esri, que no necesita clave. Si tienes una clave de CARTO, define
 * NEXT_PUBLIC_TILE_URL con la URL de /rastertiles/dark_all/ y su ?key=...
 */
const DEFAULT_TILE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";

const DEFAULT_ATTRIBUTION =
  "© Esri, HERE, Garmin, © OpenStreetMap contributors";

const tileUrl = process.env.NEXT_PUBLIC_TILE_URL?.trim() || DEFAULT_TILE_URL;
const isCarto = tileUrl.includes("cartocdn.com");

const configuredNativeZoom = Number(
  process.env.NEXT_PUBLIC_TILE_MAX_NATIVE_ZOOM ?? "",
);

export const MAP_TILES = {
  url: tileUrl,
  attribution:
    process.env.NEXT_PUBLIC_TILE_ATTRIBUTION?.trim() || DEFAULT_ATTRIBUTION,
  /** Esri no tiene teselas propias por encima de z16; Leaflet las amplía. */
  maxNativeZoom:
    Number.isFinite(configuredNativeZoom) && configuredNativeZoom > 0
      ? configuredNativeZoom
      : isCarto
        ? 20
        : 16,
  maxZoom: 19,
} as const;
