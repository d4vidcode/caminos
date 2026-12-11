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
import MapViewInner from "./MapViewInner";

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
const PLANNING_PITCH = 50;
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

/** Añade extrusión de edificios si el estilo base no trae ya una capa 3D. Devuelve la fuente base. */
function ensure3DBuildings(map: MapLibreMap): string | null {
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
      id: "caminos-buildings-3d",
      source: sourceName,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 15,
      paint: {
        "fill-extrusion-color": "#b9c4d4",
        "fill-extrusion-opacity": 0.92,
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
  for (const id of ["caminos-routes", "caminos-traveled", "caminos-accuracy"]) {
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
    traveledPath,
  } = props;
  const isNavigation = mode === "navigation";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<{
    user: Marker | null;
    origin: Marker | null;
    destination: Marker | null;
    selection: Marker | null;
  }>({ user: null, origin: null, destination: null, selection: null });
  const propsRef = useRef(props);
  propsRef.current = props;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [diag, setDiag] = useState<string | null>("Cargando mapa 3D…");
  const prevFollowRef = useRef(followUser);
  const lastCenterAtRef = useRef(0);
  const readyRef = useRef(false);
  const sourceLoadedRef = useRef(false);
  const basemapSourceRef = useRef<string | null>(null);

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
        bearing: p0.mode === "navigation" ? heading0 : 0,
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
      user: new Marker({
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

    const onStyleLoad = () => {
      if (!mapRef.current) return;
      readyRef.current = true;
      basemapSourceRef.current = ensure3DBuildings(map);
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
      setReady(true);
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
      for (const marker of Object.values(markersRef.current)) {
        marker?.remove();
      }
      markersRef.current = {
        user: null,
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
    const source = map.getSource("caminos-routes") as GeoJSONSource | undefined;
    if (!source) return;
    const features = routes.map((route) =>
      routeFeature(route, selected?.id === route.id),
    );
    source.setData({ type: "FeatureCollection", features } as GeoData);
    const dash = MODE_DASH[(selected ?? routes[0])?.mode ?? "auto"];
    for (const id of ROUTE_LINE_LAYERS) {
      if (map.getLayer(id)) {
        map.setPaintProperty(id, "line-dasharray", (dash ?? null) as never);
      }
    }
  }, [ready, routes, selected?.id, selected?.mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const source = map.getSource("caminos-traveled") as
      | GeoJSONSource
      | undefined;
    if (!source) return;
    if (!traveledPath || traveledPath.length < 2) {
      source.setData(EMPTY_FC);
      return;
    }
    source.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: traveledPath.map(toLngLat),
          },
          properties: {},
        },
      ],
    } as GeoData);
  }, [ready, traveledPath]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const markers = markersRef.current;
    const show = (marker: Marker | null, point: LatLng) => {
      if (!marker) return;
      marker.remove();
      marker.setLngLat(toLngLat(point)).addTo(map);
    };
    if (userLocation) show(markers.user, userLocation);
    else markers.user?.remove();
    if (!isNavigation && origin && origin.source === "search") {
      show(markers.origin, origin);
    } else markers.origin?.remove();
    if (destinationPoint) show(markers.destination, destinationPoint);
    else markers.destination?.remove();
    if (!isNavigation && selectionPoint) {
      show(markers.selection, selectionPoint);
    } else markers.selection?.remove();

    const accuracySource = map.getSource("caminos-accuracy") as
      | GeoJSONSource
      | undefined;
    if (accuracySource) {
      accuracySource.setData(
        userLocation && accuracy != null && accuracy > 0 && accuracy < 500
          ? circleFeature(userLocation, accuracy)
          : EMPTY_FC,
      );
    }
  }, [
    ready,
    isNavigation,
    userLocation,
    accuracy,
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
      map.jumpTo({ pitch: PLANNING_PITCH, bearing: 0 });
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
        bearing: 0,
      });
    } else if (points.length > 1) {
      const bounds = new LngLatBounds();
      for (const point of points) bounds.extend(toLngLat(point));
      map.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 });
      map.jumpTo({ pitch: PLANNING_PITCH, bearing: 0 });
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
      if (wasFollowing) map.easeTo({ bearing: 0, duration: 350 });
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
    map.jumpTo({
      center: toLngLat(center),
      zoom,
      bearing: normalizedHeading,
      pitch: NAV_PITCH,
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
        style={{ backgroundColor: "#9fc7d9" }}
      />
      {!isNavigation ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_35%,rgba(2,5,9,0.35)_100%)]" />
      ) : null}
      {diag ? (
        <div className="absolute bottom-3 left-3 z-20 max-w-[86%] rounded-xl border border-ink-line bg-ink-900/95 px-3 py-2 shadow-lg">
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
