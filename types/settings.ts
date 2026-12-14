import type { TravelMode } from "@/types/navigation";

export type MapStyleId =
  | "esri-dark"
  | "esri-light"
  | "esri-imagery"
  | "esri-topo"
  | "esri-street"
  | "vice-city"
  | "neon-violet"
  | "mapa-inter"
  | "inter-bright"
  | "inter-positron"
  | "inter-satellite"
  | "osm-standard"
  | "opentopo"
  | "cyclosm"
  | "osm-fr"
  | "osm-hot";

export interface MapStyle {
  id: MapStyleId;
  name: string;
  description: string;
  url: string;
  /** URL del estilo MapLibre (OpenFreeMap) si el estilo se renderiza con MapLibre. */
  maplibreUrl?: string;
  subdomains?: string;
  attribution: string;
  maxNativeZoom: number;
  maxZoom: number;
  previewColor: string;
}

export interface VoiceSettings {
  enabled: boolean;
  rate: number;
  pitch: number;
  volume: number;
  language: "es-ES" | "es-MX" | "es-419";
  /** Voz concreta elegida por el usuario (voiceURI); null = automática. */
  voiceURI: string | null;
}

export interface AppSettings {
  mapStyle: MapStyleId;
  /** Modo de transporte para calcular rutas (se elige en Ajustes). */
  travelMode: TravelMode;
  voice: VoiceSettings;
  units: "metric" | "imperial";
  autoRecalc: boolean;
  recalcThresholdMeters: number;
  recalcThresholdDurationMs: number;
  /** Evitar vías con peaje al calcular rutas (se pasa a Valhalla). */
  avoidTolls: boolean;
  /** Evitar autopistas/autovías al calcular rutas (se pasa a Valhalla). */
  avoidHighways: boolean;
  /** Evitar ferris al calcular rutas (se pasa a Valhalla). */
  avoidFerries: boolean;
  showNextCue: boolean;
  zoomOnManeuver: boolean;
  keepScreenOn: boolean;
  reduceMotion: boolean;
  highContrast: boolean;
  /** Texto grande (escala la interfaz un 25 % vía font-size raíz). */
  largeText: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  mapStyle: "esri-dark",
  travelMode: "auto",
  voice: {
    enabled: true,
    rate: 1.03,
    pitch: 1,
    volume: 1,
    language: "es-ES",
    voiceURI: null,
  },
  units: "metric",
  autoRecalc: true,
  recalcThresholdMeters: 40,
  recalcThresholdDurationMs: 4000,
  avoidTolls: false,
  avoidHighways: false,
  avoidFerries: false,
  showNextCue: true,
  zoomOnManeuver: true,
  keepScreenOn: true,
  reduceMotion: false,
  highContrast: false,
  largeText: false,
};

const ESRI_ATTRIBUTION = "© Esri, HERE, Garmin, © OpenStreetMap contributors";

/**
 * Solo estilos con teselas públicas sin clave. Los proveedores que exigen una
 * API key (Stadia, CARTO) o que retiraron su servicio (Stamen, wmflabs) se
 * eliminaron para no ofrecer opciones que se ven en blanco.
 */
export const MAP_STYLES: MapStyle[] = [
  {
    id: "esri-dark",
    name: "Esri Dark Gray",
    description: "Oscuro oficial de Esri, sin clave API y con gran contraste.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 16,
    maxZoom: 19,
    previewColor: "#20232a",
  },
  {
    id: "esri-light",
    name: "Esri Light Gray",
    description: "Claro y neutro, ideal para conducir de día.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 16,
    maxZoom: 19,
    previewColor: "#e9e9e9",
  },
  {
    id: "esri-imagery",
    name: "Satélite",
    description: "Imagen aérea de Esri, útil para referencias visuales.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "© Esri, Maxar, Earthstar Geographics, © OpenStreetMap contributors",
    maxNativeZoom: 17,
    maxZoom: 19,
    previewColor: "#39433a",
  },
  {
    id: "esri-topo",
    name: "Esri Topographic",
    description: "Mapa topográfico claro con nombres de calles y relieves.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#e7e1d5",
  },
  {
    id: "esri-street",
    name: "Esri Streets",
    description: "Calles a color, clara y con nombres de vías.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#eee9df",
  },
  {
    id: "vice-city",
    name: "Vice City",
    description: "Cartel de Miami: turquesa y colores intensos sobre Esri Streets (filtro CSS).",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#37c8c0",
  },
  {
    id: "neon-violet",
    name: "Neón Violeta",
    description:
      "Morado inmersivo: navegación inclinada y cercana, línea rosa neón (filtro CSS sobre Esri Streets).",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTRIBUTION,
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#7c3aed",
  },
  {
    id: "mapa-inter",
    name: "Mapa Inter",
    description: "Terreno 3D real con sombras (MapLibre + Mapterhorn, estilo Liberty).",
    // La vista MapLibre (CDN) aplica Liberty + terreno; esta URL ráster es la
    // reserva Leaflet (sin WebGL2 o si el CDN falla) y la miniatura.
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    maplibreUrl: "https://tiles.openfreemap.org/styles/liberty",
    attribution:
      "© OpenFreeMap | © OpenStreetMap contributors | Terreno: Mapterhorn",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#e8eae4",
  },
  {
    id: "inter-bright",
    name: "Inter Bright 3D",
    description: "Claro con edificios en 3D (MapLibre, sin terreno).",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    maplibreUrl: "https://tiles.openfreemap.org/styles/bright",
    attribution: "© OpenFreeMap | © OpenStreetMap contributors",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#eef1ee",
  },
  {
    id: "inter-positron",
    name: "Inter Positron",
    description: "Claro y minimalista de MapLibre; deja lucir la ruta.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    maplibreUrl: "https://tiles.openfreemap.org/styles/positron",
    attribution: "© OpenFreeMap | © OpenStreetMap contributors",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#f7f7f7",
  },
  {
    id: "inter-satellite",
    name: "Inter Satélite",
    description: "Imagen aérea Esri sobre MapLibre, con zoom e inclinación 3D.",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Esri, Maxar, Earthstar Geographics | © OpenStreetMap contributors",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#39433a",
  },
  {
    id: "osm-standard",
    name: "OpenStreetMap",
    description: "El mapa clásico de OSM, claro y muy detallado.",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#f2efe9",
  },
  {
    id: "opentopo",
    name: "OpenTopoMap",
    description: "Topográfico con curvas de nivel, ideal para ir a pie.",
    // El servidor oficial está en modo backup: ya no sirve z16-17 (tope fiable z15 en Europa).
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors | © OpenTopoMap (CC-BY-SA)",
    maxNativeZoom: 15,
    maxZoom: 19,
    previewColor: "#e9e6da",
  },
  {
    id: "cyclosm",
    name: "CyclOSM",
    description: "Orientado a ciclismo y moto: rutas, pendientes y carriles.",
    url: "https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors | © CyclOSM (CC-BY-SA)",
    // z19 se renderiza en vivo y falla a menudo en móvil; z18 es el último fiable.
    maxNativeZoom: 18,
    maxZoom: 19,
    previewColor: "#f4f8fb",
  },
  {
    id: "osm-fr",
    name: "OSM Francia",
    description: "El mapa estándar servido desde Francia, rápido en Europa.",
    url: "https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#f2efe9",
  },
  {
    id: "osm-hot",
    name: "Humanitario (HOT)",
    description: "Resalta infraestructura crítica y zonas de interés humanitario.",
    url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors | © Humanitarian OSM Team",
    maxNativeZoom: 19,
    maxZoom: 19,
    previewColor: "#fdf8f2",
  },
];

export function getMapStyle(id: MapStyleId): MapStyle {
  return MAP_STYLES.find((s) => s.id === id) ?? MAP_STYLES[0];
}

/** Estilos que se renderizan con MapLibre (CDN) si hay WebGL2. */
export const MAPLIBRE_STYLE_IDS: MapStyleId[] = [
  "mapa-inter",
  "inter-bright",
  "inter-positron",
  "inter-satellite",
];

export function isMapLibreStyle(id: MapStyleId): boolean {
  return MAPLIBRE_STYLE_IDS.includes(id);
}

/**
 * Tesela de muestra de Madrid para las tarjetas de configuración. Se pide a
 * z12, que existe en todos los proveedores y ocupa muy poco.
 */
export function mapStylePreviewUrl(style: MapStyle): string {
  return style.url
    .replace("{s}", "a")
    .replace("{z}", "12")
    .replace("{x}", "2005")
    .replace("{y}", "1544")
    .replace("{r}", "");
}
