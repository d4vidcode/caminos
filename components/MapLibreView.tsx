"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type LayerSpecification,
  type MapMouseEvent,
} from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import type { MapViewProps } from "@/types/map";
import type { LatLng, RoutePlan, TravelMode } from "@/types/navigation";
import {
  paceLevelForRatio,
  routeCumulative,
  sliceRouteByAlong,
} from "@/utils/geo";
import MapViewInner, { PACE_COLORS, vehicleIcons } from "./MapViewInner";

// Turbopack no incrusta el worker de MapLibre: se sirve como asset estático.
setWorkerUrl(
  new URL(
    "../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs",
    import.meta.url,
  ).toString(),
);

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const DEFAULT_CENTER: LatLng = { lat: 40.4168, lng: -3.7038 };
const ROUTE_ACCENT = "#3ecf8e";
const ROUTE_ALT = "#aeb9c9";
const ROUTE_ALT_CASING = "#0b0e13";
const NAV_PITCH = 60;
const PLANNING_PITCH = 60;
/** Rumbo cinematográfico del planning y al soltar el seguimiento (Leonida). */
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

type LeonidaLayer = {
  id?: string;
  type?: string;
  source?: string;
  minzoom?: number;
  "source-layer"?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

/** Fork del estilo base recoloreado a Leonida: suelo oscuro, agua cian,
 * carreteras claras con halo rosa y etiquetas rosa/blanco. La extrusión de
 * edificios no va en este JSON: se añade en style.load (addLeonidaBuildings). */
function buildLeonidaStyle(base: unknown): Record<string, unknown> {
  const style = JSON.parse(JSON.stringify(base)) as {
    name?: string;
    sky?: unknown;
    sources: Record<string, { type?: string }>;
    layers: LeonidaLayer[];
  };
  style.name = "GTA 6 Leonida";
  style.sky = {
    "sky-color": "#232338",
    "horizon-color": "#4a2b4d",
    "fog-color": "#1a1a2e",
  };
  for (const layer of style.layers ?? []) {
    const id = (layer.id ?? "").toLowerCase();
    const sourceLayer = layer["source-layer"] ?? "";
    layer.paint = layer.paint ?? {};
    if (layer.type === "background") {
      layer.paint["background-color"] = "#1a1a2e";
    } else if (layer.type === "fill" && sourceLayer === "water") {
      layer.paint["fill-color"] = "#00d4ff";
      layer.paint["fill-opacity"] = 0.95;
    } else if (layer.type === "line" && sourceLayer === "waterway") {
      layer.paint["line-color"] = "#00d4ff";
      layer.paint["line-opacity"] = 0.75;
    } else if (layer.type === "fill" && sourceLayer === "building") {
      layer.layout = { ...(layer.layout ?? {}), visibility: "none" };
    } else if (
      layer.type === "fill" &&
      (sourceLayer === "landcover" || sourceLayer === "landuse")
    ) {
      layer.paint["fill-color"] = "#2d2d3a";
    } else if (layer.type === "line" && sourceLayer === "transportation") {
      const casing = id.includes("casing") || id.includes("_case");
      const motorway = id.includes("motorway") || id.includes("trunk");
      const primary = id.includes("primary") || id.includes("secondary");
      if (motorway) {
        layer.paint["line-color"] = casing ? "#ff69b4" : "#e0e0ff";
        layer.paint["line-opacity"] = casing ? 0.55 : 1;
      } else if (primary) {
        layer.paint["line-color"] = casing ? "#ff69b4" : "#cfcfe8";
        layer.paint["line-opacity"] = casing ? 0.35 : 0.95;
      } else if (
        id.includes("path") ||
        id.includes("footway") ||
        id.includes("cycleway") ||
        id.includes("pedestrian")
      ) {
        layer.paint["line-color"] = "#7d7da8";
      } else {
        layer.paint["line-color"] = casing ? "#33334d" : "#a5a5c8";
        layer.paint["line-opacity"] = casing ? 0.8 : 0.9;
      }
    } else if (layer.type === "symbol") {
      const layout = (layer.layout ?? {}) as Record<string, unknown>;
      if ("text-field" in layout) {
        const roadLabel =
          sourceLayer === "transportation_name" ||
          id.includes("road_label") ||
          id.includes("road-label");
        layer.paint["text-color"] = roadLabel ? "#ff69b4" : "#f4f4ff";
        layer.paint["text-halo-color"] = "#14141f";
        layer.paint["text-halo-width"] = 1.4;
      }
    }
  }
  return style as unknown as Record<string, unknown>;
}

function applyLeonida(map: MapLibreMap) {
  try {
    const base = map.getStyle();
    if (!base) return;
    // diff conserva lo idéntico; las capas de ruta se reaplican en el
    // siguiente style.load (addOverlays + applyGeoData).
    map.setStyle(buildLeonidaStyle(base) as never, { diff: true });
  } catch {
    // Si el fork de estilo falla, se mantiene el estilo base.
  }
}

function vehicleMarkerHtml(mode: TravelMode): string {
  const html = vehicleIcons[mode].options.html;
  return typeof html === "string" ? html : '<div class="caminos-user-dot"></div>';
}

/** Añade la extrusión Leonida tras cargar el estilo (style.load): edificios
 * que pasan de cian/rosa claro a magenta según render_height. Devuelve la
 * fuente vectorial base (para el watchdog de sourcedata). */
function addLeonidaBuildings(map: MapLibreMap): string | null {
  const style = map.getStyle();
  if (!style) return null;
  const existing = style.layers.find(
    (layer) => layer.type === "fill-extrusion",
  );
  if (existing) return existing.source ?? null;
  const sourceName = Object.entries(style.sources).find(
    ([, source]) => source.type === "vector",
  )?.[0];
  if (!sourceName) return null;
  const firstSymbol = style.layers.find((layer) => layer.type === "symbol")?.id;
  map.addLayer(
    {
      id: "caminos-buildings-leonida",
      source: sourceName,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 15,
      paint: {
        "fill-extrusion-color": [
          "interpolate",
          ["linear"],
          ["to-number", ["get", "render_height"], 8],
          0,
          "#87ceeb",
          12,
          "#ffb6c1",
          40,
          "#ff69b4",
          90,
          "#ff1493",
        ],
        "fill-extrusion-opacity": 0.85,
        "fill-extrusion-height": ["to-number", ["get", "render_height"], 8],
        "fill-extrusion-base": ["to-number", ["get", "render_min_height"], 0],
      },
    } as unknown as LayerSpecification,
    firstSymbol,
  );
  return sourceName;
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
    userByMode: Record<TravelMode, Marker | null>;
    userGeneric: Marker | null;
    origin: Marker | null;
    destination: Marker | null;
    selection: Marker | null;
  }>({
    userByMode: { auto: null, motorcycle: null, pedestrian: null },
    userGeneric: null,
    origin: null,
    destination: null,
    selection: null,
  });
  const propsRef = useRef(props);
  propsRef.current = props;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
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
  const leonidaAppliedRef = useRef(false);
  const offscreenKeyRef = useRef("none");
  const updateOffscreenRef = useRef<() => void>(() => {});

  const selected =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;
  const normalizedHeading = ((heading % 360) + 360) % 360;
  const destinationPoint: LatLng | null = destination
    ? { lat: destination.lat, lng: destination.lng }
    : selected
      ? selected.destination
      : null;

  useEffect(() => {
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
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        style: STYLE_URL,
        center: toLngLat(center0),
        zoom: p0.mode === "navigation" ? (p0.zoom ?? 16) : 15,
        pitch: p0.mode === "navigation" ? NAV_PITCH : PLANNING_PITCH,
        bearing: p0.mode === "navigation" ? heading0 : FREE_BEARING,
        minZoom: 3,
        maxZoom: 20,
        maxPitch: 75,
        fadeDuration: 0,
        attributionControl: { compact: true },
      });
    } catch {
      setFailed(true);
      return undefined;
    }
    mapRef.current = map;
    markersRef.current = {
      userByMode: {
        auto: new Marker({
          element: divMarker(vehicleMarkerHtml("auto")),
          anchor: "center",
        }),
        motorcycle: new Marker({
          element: divMarker(vehicleMarkerHtml("motorcycle")),
          anchor: "center",
        }),
        pedestrian: new Marker({
          element: divMarker(vehicleMarkerHtml("pedestrian")),
          anchor: "center",
        }),
      },
      userGeneric: new Marker({
        element: divMarker('<div class="caminos-user-dot"></div>'),
        anchor: "center",
      }),
      origin: new Marker({
        element: divMarker('<div class="caminos-origin-dot"></div>'),
        anchor: "center",
      }),
      destination: new Marker({
        element: divMarker(DESTINATION_PIN),
        anchor: "bottom",
      }),
      selection: new Marker({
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

    const onStyleLoad = () => {
      if (!mapRef.current) return;
      readyRef.current = true;
      basemapSourceRef.current = addLeonidaBuildings(map);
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
      if (!leonidaAppliedRef.current) {
        leonidaAppliedRef.current = true;
        applyLeonida(map);
      }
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
  }, []);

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
    const show = (marker: Marker | null, point: LatLng) => {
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
    if (!map || !ready || isNavigation) return;
    if (selected && routes.length > 0) {
      const bounds = new LngLatBounds();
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
      const bounds = new LngLatBounds();
      for (const point of points) bounds.extend(toLngLat(point));
      map.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 });
      map.jumpTo({ pitch: PLANNING_PITCH, bearing: FREE_BEARING });
    }
  }, [
    ready,
    isNavigation,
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
        style={{ backgroundColor: "#1a1a2e" }}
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
