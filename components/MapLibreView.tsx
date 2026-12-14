"use client";

import { useEffect, useRef, useState } from "react";

import type { MapViewProps } from "@/types/map";
import type { LatLng, RoutePlan, TravelMode } from "@/types/navigation";
import {
  paceLevelForRatio,
  routeCumulative,
  sliceRouteByAlong,
} from "@/utils/geo";
import type {
  GeoJSONSource,
  LayerSpecification,
  MapMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import { useMapStyle } from "@/contexts/SettingsContext";
import { getMapStyle, type MapStyleId } from "@/types/settings";
import MapViewInner, { PACE_COLORS, vehicleIcons } from "./MapViewInner";

// Mapa Inter carga MapLibre desde CDN (módulo ESM de unpkg), igual que los
// ejemplos oficiales de MapLibre: así el bundle de la app no incluye ~1 MB
// de WebGL y el módulo resuelve su propio worker junto al .mjs servido por
// unpkg (NO se llama setWorkerUrl: forzar la URL cross-origin del worker
// rompe su creación en algunos navegadores y el mapa queda negro). El
// paquete `maplibre-gl` está solo como devDependency para los tipos TS.
const MAPLIBRE_CDN =
  "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
const MAPLIBRE_CSS_CDN =
  "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.css";

type MapLibreModule = typeof import("maplibre-gl");
type MapLibreMap = InstanceType<MapLibreModule["Map"]>;
type MapLibreMarker = InstanceType<MapLibreModule["Marker"]>;

let maplibrePromise: Promise<MapLibreModule> | null = null;

function loadMapLibre(): Promise<MapLibreModule> {
  if (!maplibrePromise) {
    if (!document.getElementById("maplibre-gl-css")) {
      const link = document.createElement("link");
      link.id = "maplibre-gl-css";
      link.rel = "stylesheet";
      link.href = MAPLIBRE_CSS_CDN;
      document.head.appendChild(link);
    }
    const cdnUrl: string = MAPLIBRE_CDN;
    // Sin setWorkerUrl: el módulo de unpkg resuelve su worker junto al .mjs,
    // igual que en el snippet oficial que funciona en el navegador.
    maplibrePromise = import(
      /* webpackIgnore: true */ cdnUrl
    ) as Promise<MapLibreModule>;
  }
  return maplibrePromise;
}

/**
 * Variantes Inter sobre MapLibre. Solo Liberty lleva terreno + hillshade;
 * Bright añade edificios 3D por extrusión (sin terreno, o quedarían
 * enterrados); Satélite es una capa ráster Esri servida por el propio
 * MapLibre. `watchSource` fija la fuente que vigila el watchdog de carga.
 */
interface MapLibreVariant {
  style: string | StyleSpecification;
  terrain: boolean;
  buildings: boolean;
  watchSource: string | null;
}

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "caminos-satellite": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      attribution: "Esri, Maxar, Earthstar Geographics",
    },
  },
  layers: [{ id: "caminos-satellite-layer", type: "raster", source: "caminos-satellite" }],
};

function variantForStyle(id: MapStyleId): MapLibreVariant {
  // URL del estilo vectorial para esta variante (fuente única en types/settings).
  const vectorStyle =
    getMapStyle(id).maplibreUrl ??
    "https://tiles.openfreemap.org/styles/liberty";
  switch (id) {
    case "inter-bright":
      return {
        style: vectorStyle,
        terrain: false,
        buildings: true,
        watchSource: null,
      };
    case "inter-positron":
      return {
        style: vectorStyle,
        terrain: false,
        buildings: false,
        watchSource: null,
      };
    case "inter-satellite":
      return {
        style: SATELLITE_STYLE,
        terrain: false,
        buildings: false,
        watchSource: "caminos-satellite",
      };
    default:
      return {
        style: vectorStyle,
        terrain: true,
        buildings: false,
        watchSource: null,
      };
  }
}
const TERRAIN_TILEJSON = "https://tiles.mapterhorn.com/tilejson.json";
const DEFAULT_CENTER: LatLng = { lat: 40.4168, lng: -3.7038 };
const ROUTE_ACCENT = "#3ecf8e";
const ROUTE_ALT = "#aeb9c9";
const ROUTE_ALT_CASING = "#0b0e13";
const NAV_PITCH = 65;
const PLANNING_PITCH = 60;
/** Rumbo cinematográfico del planning y al soltar el seguimiento. */
const FREE_BEARING = -20;
/** Mismos patrones que en Leaflet, en múltiplos del ancho de línea de MapLibre. */
const MODE_DASH: Record<TravelMode, number[] | undefined> = {
  auto: undefined,
  motorcycle: [2.2, 1.4],
  pedestrian: [0.6, 2.2],
};
const ROUTE_LINE_LAYERS = [
  "caminos-route-alt-casing",
  "caminos-route-alt-core",
  "caminos-route-sel-casing",
  "caminos-route-sel-core",
  "caminos-pace-core",
];

const DESTINATION_PIN = `<div class="caminos-pin-inner"><svg width="38" height="50" viewBox="0 0 38 50" aria-hidden="true"><path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#3ecf8e" stroke="#09090b" stroke-width="3"/><circle cx="19" cy="19" r="6.5" fill="#09090b"/></svg></div>`;
const SELECTION_PIN = `<div class="caminos-pin-inner"><svg width="36" height="47" viewBox="0 0 38 50" aria-hidden="true"><path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#5b8def" stroke="#eaf3ff" stroke-width="3"/><circle cx="19" cy="19" r="6.5" fill="#09090b"/></svg></div>`;

type GeoData = Parameters<GeoJSONSource["setData"]>[0];
const EMPTY_FC: GeoData = { type: "FeatureCollection", features: [] };

function toLngLat(point: LatLng): [number, number] {
  return [point.lng, point.lat];
}

function divMarker(html: string): HTMLDivElement {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
}

function circleFeature(center: LatLng, radiusMeters: number): GeoData {
  const dLat = radiusMeters / 111_320;
  const dLng =
    radiusMeters / (111_320 * Math.cos((center.lat * Math.PI) / 180) || 1);
  const coords: [number, number][] = [];
  for (let i = 0; i <= 48; i += 1) {
    const angle = (i / 48) * Math.PI * 2;
    coords.push([
      center.lng + Math.cos(angle) * dLng,
      center.lat + Math.sin(angle) * dLat,
    ]);
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [coords] },
        properties: {},
      },
    ],
  } as GeoData;
}

function vehicleMarkerHtml(mode: TravelMode): string {
  const html = vehicleIcons[mode].options.html;
  const inner =
    typeof html === "string" ? html : '<div class="caminos-user-dot"></div>';
  // Envueltos en .caminos-ml-ground: se escorzan con el pitch (ver globals.css).
  return `<div class="caminos-ml-ground">${inner}</div>`;
}

/**
 * Terreno real (Mapa Inter): DEM raster de Mapterhorn como fuente de
 * elevación + capa hillshade bajo las etiquetas, igual que el ejemplo
 * oficial de terreno de MapLibre. Devuelve la fuente vectorial base
 * (para el watchdog de sourcedata) o null si el estilo aún no está.
 */
function setupTerrain(map: MapLibreMap): string | null {
  try {
    const style = map.getStyle();
    if (!style) return null;
    if (!map.getSource("caminos-terrain")) {
      map.addSource("caminos-terrain", {
        type: "raster-dem",
        url: TERRAIN_TILEJSON,
      });
    }
    if (!map.getSource("caminos-hillshade")) {
      map.addSource("caminos-hillshade", {
        type: "raster-dem",
        url: TERRAIN_TILEJSON,
      });
    }
    map.setTerrain({ source: "caminos-terrain", exaggeration: 1 });
    if (!map.getLayer("caminos-hillshade-layer")) {
      const firstSymbol = style.layers.find(
        (layer) => layer.type === "symbol",
      )?.id;
      map.addLayer(
        {
          id: "caminos-hillshade-layer",
          type: "hillshade",
          source: "caminos-hillshade",
          paint: { "hillshade-exaggeration": 0.3 },
        } as unknown as LayerSpecification,
        firstSymbol,
      );
    }
    return (
      Object.entries(style.sources).find(
        ([, source]) => source.type === "vector",
      )?.[0] ?? null
    );
  } catch {
    // Sin DEM (red/host caído) el mapa sigue plano con el estilo Liberty.
    return null;
  }
}

function firstVectorSourceId(map: MapLibreMap): string | null {
  const style = map.getStyle();
  if (!style) return null;
  return (
    Object.entries(style.sources).find(([, source]) => source.type === "vector")?.[0] ??
    null
  );
}

/** Edificios 3D de Bright: extrusiones OpenMapTiles desde z15, antes de las etiquetas. */
function addBuildings3D(map: MapLibreMap, sourceId: string): void {
  try {
    if (map.getLayer("caminos-buildings-3d")) return;
    const style = map.getStyle();
    const firstSymbol = style?.layers.find((layer) => layer.type === "symbol")?.id;
    map.addLayer(
      {
        id: "caminos-buildings-3d",
        type: "fill-extrusion",
        source: sourceId,
        "source-layer": "building",
        minzoom: 15,
        filter: ["!==", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": [
            "interpolate",
            ["linear"],
            ["get", "render_height"],
            0,
            "#d5dbe3",
            20,
            "#8fb3e8",
            60,
            "#5b8def",
          ],
          "fill-extrusion-height": [
            "interpolate",
            ["linear"],
            ["zoom"],
            15,
            0,
            15.05,
            ["get", "render_height"],
          ],
          "fill-extrusion-base": [
            "interpolate",
            ["linear"],
            ["zoom"],
            15,
            0,
            15.05,
            ["get", "render_min_height"],
          ],
          "fill-extrusion-opacity": 0.85,
        },
      } as unknown as LayerSpecification,
      firstSymbol,
    );
  } catch {
    // Sin capa de edificios el mapa Bright sigue siendo usable.
  }
}

/** Aplica lo propio de cada variante y devuelve la fuente a vigilar. */
function setupVariant(map: MapLibreMap, variant: MapLibreVariant): string | null {
  if (variant.watchSource) return variant.watchSource;
  if (variant.terrain) return setupTerrain(map);
  try {
    map.setTerrain(null);
  } catch {
    // Sin terreno previo no hay nada que limpiar.
  }
  const basemapId = firstVectorSourceId(map);
  if (variant.buildings && basemapId) addBuildings3D(map, basemapId);
  return basemapId;
}

function addLineLayer(
  map: MapLibreMap,
  spec: Record<string, unknown>,
) {
  const id = spec.id as string;
  if (!map.getLayer(id)) {
    map.addLayer(spec as unknown as LayerSpecification);
  }
}

function addOverlays(map: MapLibreMap, dash: number[] | undefined) {
  for (const id of [
    "caminos-routes",
    "caminos-traveled",
    "caminos-pace",
    "caminos-accuracy",
  ]) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "geojson", data: EMPTY_FC });
    }
  }

  if (!map.getLayer("caminos-accuracy-fill")) {
    map.addLayer({
      id: "caminos-accuracy-fill",
      type: "fill",
      source: "caminos-accuracy",
      paint: { "fill-color": "#5b8def", "fill-opacity": 0.12 },
    } as unknown as LayerSpecification);
  }

  const linePaint = (color: string, width: number, opacity: number) => ({
    "line-color": color,
    "line-width": width,
    "line-opacity": opacity,
    ...(dash ? { "line-dasharray": dash } : {}),
  });

  addLineLayer(map, {
    id: "caminos-traveled-casing",
    type: "line",
    source: "caminos-traveled",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint("#0b0e13", 9, 0.45),
  });
  addLineLayer(map, {
    id: "caminos-traveled-core",
    type: "line",
    source: "caminos-traveled",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint("#d7dee8", 5, 0.95),
  });
  addLineLayer(map, {
    id: "caminos-route-alt-casing",
    type: "line",
    source: "caminos-routes",
    filter: ["==", ["get", "selected"], false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint(ROUTE_ALT_CASING, 10, 0.55),
  });
  addLineLayer(map, {
    id: "caminos-route-alt-core",
    type: "line",
    source: "caminos-routes",
    filter: ["==", ["get", "selected"], false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint(ROUTE_ALT, 6, 1),
  });
  addLineLayer(map, {
    id: "caminos-route-sel-casing",
    type: "line",
    source: "caminos-routes",
    filter: ["==", ["get", "selected"], true],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint("#04160d", 14, 0.9),
  });
  addLineLayer(map, {
    id: "caminos-route-sel-core",
    type: "line",
    source: "caminos-routes",
    filter: ["==", ["get", "selected"], true],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint(ROUTE_ACCENT, 8, 1),
  });
  addLineLayer(map, {
    id: "caminos-pace-core",
    type: "line",
    source: "caminos-pace",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: linePaint(
      [
        "match",
        ["get", "level"],
        "free",
        PACE_COLORS.free,
        "slow",
        PACE_COLORS.slow,
        PACE_COLORS.heavy,
      ] as unknown as string,
      8,
      1,
    ),
  });
}

function routeFeature(route: RoutePlan, isSelected: boolean) {
  return {
    type: "Feature" as const,
    geometry: {
      type: "LineString" as const,
      coordinates: route.shape.map(toLngLat),
    },
    properties: { routeId: route.id, selected: isSelected },
  };
}

function applyGeoData(map: MapLibreMap, p: MapViewProps) {
  const routes = p.routes ?? [];
  const selectedRoute =
    routes.find((route) => route.id === p.selectedRouteId) ??
    routes[0] ??
    null;
  const routesSource = map.getSource("caminos-routes") as
    | GeoJSONSource
    | undefined;
  if (routesSource) {
    routesSource.setData({
      type: "FeatureCollection",
      features: routes.map((route) =>
        routeFeature(route, selectedRoute?.id === route.id),
      ),
    } as GeoData);
    const dash = MODE_DASH[selectedRoute?.mode ?? "auto"];
    for (const id of ROUTE_LINE_LAYERS) {
      if (map.getLayer(id)) {
        map.setPaintProperty(id, "line-dasharray", (dash ?? null) as never);
      }
    }
  }
  const traveledSource = map.getSource("caminos-traveled") as
    | GeoJSONSource
    | undefined;
  if (traveledSource) {
    const path = p.traveledPath ?? [];
    traveledSource.setData(
      path.length > 1 && !(p.paceSegments && p.paceSegments.length > 0)
        ? ({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: {
                  type: "LineString",
                  coordinates: path.map(toLngLat),
                },
                properties: {},
              },
            ],
          } as GeoData)
        : EMPTY_FC,
    );
  }
  const paceSource = map.getSource("caminos-pace") as
    | GeoJSONSource
    | undefined;
  if (paceSource) {
    const segments = p.paceSegments ?? [];
    if (segments.length > 0 && selectedRoute) {
      const cumulative = routeCumulative(selectedRoute.shape);
      paceSource.setData({
        type: "FeatureCollection",
        features: segments
          .map((segment) => ({
            type: "Feature" as const,
            geometry: {
              type: "LineString" as const,
              coordinates: sliceRouteByAlong(
                selectedRoute.shape,
                cumulative,
                segment.fromAlong,
                segment.toAlong,
              ).map(toLngLat),
            },
            properties: { level: paceLevelForRatio(segment.ratio) },
          }))
          .filter((feature) => feature.geometry.coordinates.length > 1),
      } as GeoData);
    } else {
      paceSource.setData(EMPTY_FC);
    }
  }
  const accuracySource = map.getSource("caminos-accuracy") as
    | GeoJSONSource
    | undefined;
  if (accuracySource) {
    accuracySource.setData(
      p.userLocation && p.accuracy != null && p.accuracy > 0 && p.accuracy < 500
        ? circleFeature(p.userLocation, p.accuracy)
        : EMPTY_FC,
    );
  }
}

export default function MapLibreView(props: MapViewProps) {
  const {
    mode,
    routes = [],
    selectedRouteId,
    origin,
    destination,
    userLocation,
    accuracy,
    heading = 0,
    zoom = 16,
    pendingSelection,
    selectionPoint,
    followUser = true,
    recenterSignal,
    onRecenter,
    traveledPath,
    paceSegments,
  } = props;
  const isNavigation = mode === "navigation";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<{
    userByMode: Record<TravelMode, MapLibreMarker | null>;
    userGeneric: MapLibreMarker | null;
    origin: MapLibreMarker | null;
    destination: MapLibreMarker | null;
    selection: MapLibreMarker | null;
  }>({
    userByMode: { auto: null, motorcycle: null, pedestrian: null },
    userGeneric: null,
    origin: null,
    destination: null,
    selection: null,
  });
  const propsRef = useRef(props);
  propsRef.current = props;
  const { style: mapStyle } = useMapStyle();
  const variantRef = useRef(variantForStyle(mapStyle.id));
  variantRef.current = variantForStyle(mapStyle.id);
  const appliedVariantIdRef = useRef<MapStyleId>(mapStyle.id);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // Módulo MapLibre cargado desde CDN; el mapa se crea cuando llega.
  const [ml, setMl] = useState<MapLibreModule | null>(null);

  useEffect(() => {
    let alive = true;
    loadMapLibre()
      .then((mod) => {
        if (alive) setMl(mod);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  const [diag, setDiag] = useState<string | null>("Cargando mapa 3D…");
  const [offscreen, setOffscreen] = useState<{
    x: number;
    y: number;
    angle: number;
  } | null>(null);
  const prevFollowRef = useRef(followUser);
  const lastCenterAtRef = useRef(0);
  const readyRef = useRef(false);
  const sourceLoadedRef = useRef(false);
  const basemapSourceRef = useRef<string | null>(null);
  const offscreenKeyRef = useRef("none");
  const updateOffscreenRef = useRef<() => void>(() => {});
  const updateGroundTiltRef = useRef<() => void>(() => {});

  const selected =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;
  const normalizedHeading = ((heading % 360) + 360) % 360;
  const destinationPoint: LatLng | null = destination
    ? { lat: destination.lat, lng: destination.lng }
    : selected
      ? selected.destination
      : null;

  useEffect(() => {
    if (!ml) return;
    const container = containerRef.current;
    if (!container) return;
    const p0 = propsRef.current;
    const routes0 = p0.routes ?? [];
    const selected0 =
      routes0.find((route) => route.id === p0.selectedRouteId) ??
      routes0[0] ??
      null;
    const center0: LatLng =
      p0.userLocation ??
      p0.origin ??
      selected0?.origin ??
      (p0.destination
        ? { lat: p0.destination.lat, lng: p0.destination.lng }
        : DEFAULT_CENTER);
    const heading0 = (((p0.heading ?? 0) % 360) + 360) % 360;
    const { Map: MapCtor, Marker: MarkerCtor } = ml;
    let map: MapLibreMap;
    try {
      map = new MapCtor({
        container,
        style: variantRef.current.style,
        center: toLngLat(center0),
        zoom: p0.mode === "navigation" ? (p0.zoom ?? 16) : 15,
        pitch: p0.mode === "navigation" ? NAV_PITCH : PLANNING_PITCH,
        bearing: p0.mode === "navigation" ? heading0 : FREE_BEARING,
        minZoom: 3,
        maxZoom: 20,
        maxPitch: 85,
        fadeDuration: 0,
        attributionControl: false,
      });
    } catch {
      setFailed(true);
      return undefined;
    }
    mapRef.current = map;
    markersRef.current = {
      userByMode: {
        auto: new MarkerCtor({
          element: divMarker(vehicleMarkerHtml("auto")),
          anchor: "center",
        }),
        motorcycle: new MarkerCtor({
          element: divMarker(vehicleMarkerHtml("motorcycle")),
          anchor: "center",
        }),
        pedestrian: new MarkerCtor({
          element: divMarker(vehicleMarkerHtml("pedestrian")),
          anchor: "center",
        }),
      },
      userGeneric: new MarkerCtor({
        element: divMarker(
          '<div class="caminos-ml-ground"><div class="caminos-user-dot"></div></div>',
        ),
        anchor: "center",
      }),
      origin: new MarkerCtor({
        element: divMarker(
          '<div class="caminos-ml-ground"><div class="caminos-origin-dot"></div></div>',
        ),
        anchor: "center",
      }),
      destination: new MarkerCtor({
        element: divMarker(DESTINATION_PIN),
        anchor: "bottom",
      }),
      selection: new MarkerCtor({
        element: divMarker(SELECTION_PIN),
        anchor: "bottom",
      }),
    };

    const computeOffscreen = () => {
      const p = propsRef.current;
      if (p.mode !== "navigation" || p.followUser || !p.userLocation) {
        if (offscreenKeyRef.current !== "none") {
          offscreenKeyRef.current = "none";
          setOffscreen(null);
        }
        return;
      }
      const container = map.getContainer();
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      const point = map.project(toLngLat(p.userLocation));
      const margin = 34;
      const x = Math.min(width - margin, Math.max(margin, point.x));
      const y = Math.min(height - margin, Math.max(margin, point.y));
      if (point.x === x && point.y === y) {
        if (offscreenKeyRef.current !== "none") {
          offscreenKeyRef.current = "none";
          setOffscreen(null);
        }
        return;
      }
      const angle =
        (Math.atan2(point.y - y, point.x - x) * 180) / Math.PI + 90;
      const key = `${Math.round(x)},${Math.round(y)},${Math.round(angle)}`;
      if (offscreenKeyRef.current === key) return;
      offscreenKeyRef.current = key;
      setOffscreen({ x, y, angle });
    };
    updateOffscreenRef.current = computeOffscreen;

    // Escorzo de los iconos de suelo: MapLibre pinta los markers siempre
    // verticales (billboard); con el terreno inclinado deben tumbarse con
    // el plano: scaleY(cos(pitch)) simula la perspectiva del suelo.
    const applyGroundTilt = () => {
      const pitchRad = (map.getPitch() * Math.PI) / 180;
      const squash = Math.cos(pitchRad).toFixed(3);
      container
        .querySelectorAll<HTMLElement>(".caminos-ml-ground")
        .forEach((element) => {
          element.style.transform = `scaleY(${squash})`;
        });
    };
    updateGroundTiltRef.current = applyGroundTilt;

    const onStyleLoad = () => {
      if (!mapRef.current) return;
      readyRef.current = true;
      if (!basemapSourceRef.current) {
        basemapSourceRef.current = setupVariant(map, variantRef.current);
      }
      if (!sourceLoadedRef.current) {
        setDiag("Estilo cargado, cargando teselas…");
      }
      const current = propsRef.current;
      const currentRoutes = current.routes ?? [];
      const currentSelected =
        currentRoutes.find((route) => route.id === current.selectedRouteId) ??
        currentRoutes[0] ??
        null;
      addOverlays(
        map,
        MODE_DASH[(currentSelected ?? currentRoutes[0])?.mode ?? "auto"],
      );
      applyGeoData(map, current);
      setReady(true);
      computeOffscreen();
    };
    map.on("style.load", onStyleLoad);

    const clickHandler = (event: MapMouseEvent) => {
      const p = propsRef.current;
      if (p.mode !== "planning") return;
      try {
        const hits = map.queryRenderedFeatures(event.point, {
          layers: ["caminos-route-alt-casing", "caminos-route-alt-core"],
        });
        const hit = hits.find((feature) => feature.properties?.routeId);
        if (hit && p.onRouteSelect) {
          p.onRouteSelect(String(hit.properties.routeId));
          return;
        }
      } catch {
        // Las capas de ruta aún no están listas.
      }
      if (p.pendingSelection && p.onMapClick) {
        p.onMapClick({ lat: event.lngLat.lat, lng: event.lngLat.lng });
      }
    };
    map.on("click", clickHandler);

    const dragHandler = () => {
      const p = propsRef.current;
      if (p.mode === "navigation") p.onUserPan?.();
    };
    map.on("dragstart", dragHandler);

    const errorHandler = (event: { error?: { message?: string } }) => {
      const message = String(event.error?.message ?? "");
      if (message) setDiag(`Error: ${message}`);
      if (/worker/i.test(message)) {
        try {
          map.remove();
        } catch {
          // El mapa ya estaba destruido.
        }
        mapRef.current = null;
        setFailed(true);
      }
    };
    map.on("error", errorHandler);

    const sourceDataHandler = (event: {
      sourceId?: string;
      isSourceLoaded?: boolean;
    }) => {
      if (
        event.sourceId &&
        event.sourceId === basemapSourceRef.current &&
        event.isSourceLoaded
      ) {
        sourceLoadedRef.current = true;
        setDiag(null);
      }
    };
    map.on("sourcedata", sourceDataHandler);
    map.on("move", computeOffscreen);
    map.on("move", applyGroundTilt);
    map.on("zoom", computeOffscreen);
    map.on("resize", computeOffscreen);

    // Si el estilo o las teselas no llegan (red/host inalcanzable), mejor el mapa ráster.
    const loadTimeout = window.setTimeout(() => {
      if (readyRef.current && sourceLoadedRef.current) return;
      try {
        map.remove();
      } catch {
        // El mapa ya estaba destruido.
      }
      mapRef.current = null;
      setFailed(true);
    }, 15_000);

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container);

    return () => {
      window.clearTimeout(loadTimeout);
      observer.disconnect();
      map.off("style.load", onStyleLoad);
      map.off("click", clickHandler);
      map.off("dragstart", dragHandler);
      map.off("error", errorHandler);
      map.off("sourcedata", sourceDataHandler);
      map.off("move", computeOffscreen);
      map.off("move", applyGroundTilt);
      map.off("zoom", computeOffscreen);
      map.off("resize", computeOffscreen);
      const markers = markersRef.current;
      for (const marker of Object.values(markers.userByMode)) {
        marker?.remove();
      }
      markers.userGeneric?.remove();
      markers.origin?.remove();
      markers.destination?.remove();
      markers.selection?.remove();
      markersRef.current = {
        userByMode: { auto: null, motorcycle: null, pedestrian: null },
        userGeneric: null,
        origin: null,
        destination: null,
        selection: null,
      };
      try {
        map.remove();
      } catch {
        // El mapa ya estaba destruido (p. ej. fallo del worker).
      }
      mapRef.current = null;
    };
  }, [ml]);

  // Cambio de variante con el mapa ya vivo (p. ej. desde Ajustes en el
  // planificador): setStyle recarga el fondo y `style.load` reaplica
  // terreno/edificios y las capas de ruta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (appliedVariantIdRef.current === mapStyle.id) return;
    appliedVariantIdRef.current = mapStyle.id;
    basemapSourceRef.current = null;
    sourceLoadedRef.current = false;
    try {
      map.setStyle(variantRef.current.style);
    } catch {
      setFailed(true);
    }
  }, [mapStyle.id, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    applyGeoData(map, propsRef.current);
  }, [
    ready,
    routes,
    selected?.id,
    selected?.mode,
    traveledPath,
    paceSegments,
    userLocation,
    accuracy,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const markers = markersRef.current;
    const show = (marker: MapLibreMarker | null, point: LatLng) => {
      if (!marker) return;
      marker.remove();
      marker.setLngLat(toLngLat(point)).addTo(map);
    };
    if (userLocation) {
      const vehicleMarker = selected
        ? markers.userByMode[selected.mode]
        : null;
      for (const mode of ["auto", "motorcycle", "pedestrian"] as TravelMode[]) {
        if (mode !== selected?.mode) markers.userByMode[mode]?.remove();
      }
      if (vehicleMarker) {
        show(vehicleMarker, userLocation);
        markers.userGeneric?.remove();
      } else {
        show(markers.userGeneric, userLocation);
      }
    } else {
      for (const marker of Object.values(markers.userByMode)) {
        marker?.remove();
      }
      markers.userGeneric?.remove();
    }
    if (!isNavigation && origin && origin.source === "search") {
      show(markers.origin, origin);
    } else markers.origin?.remove();
    if (destinationPoint) show(markers.destination, destinationPoint);
    else markers.destination?.remove();
    if (!isNavigation && selectionPoint) {
      show(markers.selection, selectionPoint);
    } else markers.selection?.remove();
    updateGroundTiltRef.current();
  }, [
    ready,
    isNavigation,
    userLocation,
    selected?.mode,
    origin,
    destinationPoint,
    selectionPoint,
  ]);

  const firstPoint = selected?.shape[0];
  const lastPoint = selected?.shape[selected.shape.length - 1];
  const planningKey = [
    origin?.lat,
    origin?.lng,
    destination?.lat,
    destination?.lng,
    userLocation?.lat,
    userLocation?.lng,
    selected?.id,
    routes.length,
    firstPoint?.lat,
    firstPoint?.lng,
    lastPoint?.lat,
    lastPoint?.lng,
  ].join(",");

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !isNavigation || !ml) return;
    if (selected && routes.length > 0) {
      const bounds = new ml.LngLatBounds();
      for (const route of routes) {
        for (const point of route.shape) bounds.extend(toLngLat(point));
      }
      map.fitBounds(bounds, { padding: 34, maxZoom: 16, duration: 0 });
      map.jumpTo({ pitch: PLANNING_PITCH, bearing: FREE_BEARING });
      return;
    }
    const points: LatLng[] = [];
    if (userLocation) points.push(userLocation);
    if (origin) points.push(origin);
    if (destination) points.push(destination);
    if (points.length === 1) {
      map.jumpTo({
        center: toLngLat(points[0]),
        zoom: 15,
        pitch: PLANNING_PITCH,
        bearing: FREE_BEARING,
      });
    } else if (points.length > 1) {
      const bounds = new ml.LngLatBounds();
      for (const point of points) bounds.extend(toLngLat(point));
      map.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 });
      map.jumpTo({ pitch: PLANNING_PITCH, bearing: FREE_BEARING });
    }
  }, [
    ready,
    isNavigation,
    ml,
    planningKey,
    selected,
    routes,
    userLocation,
    origin,
    destination,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !isNavigation) return;
    const wasFollowing = prevFollowRef.current;
    prevFollowRef.current = followUser;
    if (!followUser) {
      if (wasFollowing) map.easeTo({ bearing: FREE_BEARING, duration: 350 });
      return;
    }
    const center = userLocation ?? selected?.origin ?? null;
    if (!center) return;
    const current = map.getCenter();
    const leapMeters = Math.hypot(
      (center.lat - current.lat) * 111_320,
      (center.lng - current.lng) * 111_320,
    );
    const now = performance.now();
    const duration =
      leapMeters > 400
        ? 1
        : Math.min(
            1_500,
            Math.max(250, now - (lastCenterAtRef.current || now)),
          );
    lastCenterAtRef.current = now;
    map.easeTo({
      center: toLngLat(center),
      zoom,
      bearing: normalizedHeading,
      pitch: NAV_PITCH,
      duration,
    });
  }, [
    ready,
    isNavigation,
    userLocation,
    heading,
    zoom,
    followUser,
    selected?.origin,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !isNavigation || !recenterSignal || !followUser) {
      return;
    }
    const center = userLocation ?? selected?.origin ?? null;
    if (!center) return;
    const current = map.getCenter();
    const leapMeters = Math.hypot(
      (center.lat - current.lat) * 111_320,
      (center.lng - current.lng) * 111_320,
    );
    // Vuelta animada (450–1000 ms) a tu posición; el efecto de seguimiento
    // anterior ya pidió la misma cámara y esta easeTo, posterior en el
    // mismo commit, la sustituye y continúa la animación de navegación.
    const duration =
      leapMeters < 2
        ? 1
        : Math.min(1_000, Math.max(450, leapMeters * 0.6));
    map.easeTo({
      center: toLngLat(center),
      zoom,
      bearing: normalizedHeading,
      pitch: NAV_PITCH,
      duration,
    });
    // Solo al cambiar la señal: el centro/rumbo se leen en ese instante.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNavigation, recenterSignal, followUser]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (isNavigation && followUser) {
      map.touchZoomRotate?.disable();
      map.scrollZoom?.disable();
    } else {
      map.touchZoomRotate?.enable();
      map.scrollZoom?.enable();
    }
    map.dragPan?.enable();
  }, [ready, isNavigation, followUser]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.style.cursor =
      !isNavigation && pendingSelection ? "crosshair" : "";
  }, [isNavigation, pendingSelection]);

  useEffect(() => {
    updateOffscreenRef.current();
  }, [ready, userLocation, followUser, isNavigation]);

  const abandon3D = () => {
    try {
      mapRef.current?.remove();
    } catch {
      // El mapa ya estaba destruido.
    }
    mapRef.current = null;
    setFailed(true);
  };

  if (failed) {
    return <MapViewInner {...props} />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{ backgroundColor: "#dfe7ea" }}
      />
      {!isNavigation ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_35%,rgba(2,5,9,0.35)_100%)]" />
      ) : null}
      {offscreen ? (
        onRecenter ? (
          <button
            type="button"
            aria-label="Centrar en tu posición"
            onClick={onRecenter}
            className="caminos-offscreen-arrow absolute z-20 cursor-pointer"
            style={{
              left: offscreen.x,
              top: offscreen.y,
              transform: `translate(-50%, -50%) rotate(${offscreen.angle}deg)`,
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 19 19 12 15.2 5 19Z" fill="#ffffff" />
            </svg>
          </button>
        ) : (
          <div
            aria-hidden="true"
            className="caminos-offscreen-arrow pointer-events-none absolute z-20"
            style={{
              left: offscreen.x,
              top: offscreen.y,
              transform: `translate(-50%, -50%) rotate(${offscreen.angle}deg)`,
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 19 19 12 15.2 5 19Z" fill="#ffffff" />
            </svg>
          </div>
        )
      ) : null}
      {diag ? (
        <div className="absolute bottom-16 left-1/2 z-20 w-[min(92%,360px)] -translate-x-1/2 rounded-xl border border-ink-line bg-ink-900/95 px-3 py-2 text-center shadow-lg">
          <p className="text-[12px] font-semibold leading-snug text-zinc-100">
            {diag}
          </p>
          <button
            type="button"
            onClick={abandon3D}
            className="mt-1.5 rounded-lg bg-ink-700 px-2.5 py-1.5 text-[12px] font-semibold text-white"
          >
            Usar mapa normal
          </button>
        </div>
      ) : null}
    </div>
  );
}
