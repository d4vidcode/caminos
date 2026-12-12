"use client";

import "leaflet/dist/leaflet.css";

import L from "leaflet";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";

import type {
  LatLng,
  Place,
  RoutePaceSegment,
  RoutePlan,
  TravelMode,
} from "@/types/navigation";
import type { MapViewProps } from "@/types/map";
import { useMapStyle } from "@/contexts/SettingsContext";
import { reverseAddress } from "@/services/nominatim";
import {
  paceLevelForRatio,
  routeCumulative,
  sliceRouteByAlong,
  type PaceLevel,
} from "@/utils/geo";

const DEFAULT_CENTER: LatLng = { lat: 40.4168, lng: -3.7038 };
const ROUTE_ACCENT = "#3ecf8e";
const ROUTE_ALT = "#aeb9c9";
const ROUTE_ALT_CASING = "#0b0e13";
/** Línea rosa neón del estilo Neón Violeta: color sólido, sin bordes. */
const ROUTE_NEON = "#ff2fb3";
/** Alternativas en Neón Violeta: sólido apagado, distinguible de la principal. */
const ROUTE_NEON_ALT = "#c084fc";
/** Tramo recorrido en Neón Violeta: sólido claro sobre la ruta. */
const ROUTE_NEON_TRAVELED = "#ffe0f5";
/** Cada modo se dibuja con un patrón reconocible: coche continua, moto guiones, a pie punteada. */
const MODE_DASH: Record<TravelMode, string | undefined> = {
  auto: undefined,
  motorcycle: "18 12",
  pedestrian: "0.1 14",
};
/** Colores del ritmo real por tramos: verde fluido, ámbar lento, rojo atasco. */
export const PACE_COLORS: Record<PaceLevel, string> = {
  free: "#3ecf8e",
  slow: "#f5b544",
  heavy: "#f87171",
};

function toTuple(point: LatLng): [number, number] {
  return [point.lat, point.lng];
}

const userIcon = L.divIcon({
  className: "caminos-div-icon",
  html: '<div class="caminos-user-dot"></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

function vehicleIcon(glyph: string): L.DivIcon {
  return L.divIcon({
    className: "caminos-div-icon",
    html: `<div class="caminos-vehicle-badge"><div class="caminos-vehicle-glyph">${glyph}</div></div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

const CAR_GLYPH = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.2C7.5 3.5 8.1 3 8.8 3h6.4c.7 0 1.3.5 1.3 1.2v15.6c0 .7-.6 1.2-1.3 1.2H8.8c-.7 0-1.3-.5-1.3-1.2Z"/><path d="M7.6 8.6h8.8"/><path d="M7.6 15.4h8.8"/><path d="M5.6 7.2v3.4M18.4 7.2v3.4M5.6 13.4v3.4M18.4 13.4v3.4" stroke-width="2.2"/><path d="M9.8 5.6h.01M14.2 5.6h.01" stroke-width="2.6"/></svg>`;
const MOTO_GLYPH = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(-90 12 12)"><circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17 9 11.5h2.5l4 5.5M11.5 11.5 15.5 11 18.5 17M15.5 11l1.1-2.4h1.7M8.2 10.8h3.3"/><circle cx="13" cy="4.8" r="1.7" fill="#ffffff" stroke="none"/><path d="M12.5 6.6 11.2 10.6M12.5 6.8l2.8 3.7M11.2 10.6l2.1 3 1-3.2"/></g></svg>`;
const WALK_GLYPH = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(-90 12 12)"><circle cx="12.9" cy="4.9" r="1.8" fill="#ffffff" stroke="none"/><path d="M12.4 6.9 11.4 12M12.2 8l2.4 2.7M12.2 8 10 11M11.4 12l2.6 2.9 1.9 3.4M11.4 12l-2.3 2.7-.9 3.8"/></g></svg>`;

export const vehicleIcons: Record<TravelMode, L.DivIcon> = {
  auto: vehicleIcon(CAR_GLYPH),
  motorcycle: vehicleIcon(MOTO_GLYPH),
  pedestrian: vehicleIcon(WALK_GLYPH),
};

const originIcon = L.divIcon({
  className: "caminos-div-icon",
  html: '<div class="caminos-origin-dot"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const destinationIcon = L.divIcon({
  className: "caminos-div-icon",
  html: `<div class="caminos-pin-inner"><svg width="38" height="50" viewBox="0 0 38 50" aria-hidden="true">
    <path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#3ecf8e" stroke="#09090b" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#09090b"/>
  </svg></div>`,
  iconSize: [38, 50],
  iconAnchor: [19, 47],
});

const destinationIconNeon = L.divIcon({
  className: "caminos-div-icon",
  html: `<div class="caminos-pin-inner"><svg width="38" height="50" viewBox="0 0 38 50" aria-hidden="true">
    <path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#ff2fb3" stroke="#20082f" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#20082f"/>
  </svg></div>`,
  iconSize: [38, 50],
  iconAnchor: [19, 47],
});

const selectionIcon = L.divIcon({
  className: "caminos-div-icon",
  html: `<div class="caminos-pin-inner"><svg width="36" height="47" viewBox="0 0 38 50" aria-hidden="true">
    <path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#5b8def" stroke="#eaf3ff" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#09090b"/>
  </svg></div>`,
  iconSize: [36, 47],
  iconAnchor: [18, 44],
});

const RoutePolyline = memo(function RoutePolyline({
  route,
  selected,
  onSelect,
  paceSegments,
  neon,
}: {
  route: RoutePlan;
  selected: boolean;
  onSelect?: () => void;
  paceSegments?: RoutePaceSegment[];
  neon?: boolean;
}) {
  const positions = useMemo(
    () => route.shape.map((point) => toTuple(point)),
    [route.shape],
  );
  const pacePolylines = useMemo(() => {
    if (!paceSegments?.length) return [];
    const cumulative = routeCumulative(route.shape);
    return paceSegments
      .map((segment) => ({
        positions: sliceRouteByAlong(
          route.shape,
          cumulative,
          segment.fromAlong,
          segment.toAlong,
        ).map(toTuple),
        color: PACE_COLORS[paceLevelForRatio(segment.ratio)],
      }))
      .filter((line) => line.positions.length > 1);
  }, [route.shape, paceSegments]);
  const dashArray = MODE_DASH[route.mode];

  if (!selected) {
    const interactive = Boolean(onSelect);
    const clickHandlers = interactive
      ? {
          click: (event: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(event.originalEvent);
            onSelect?.();
          },
        }
      : undefined;

    // Neón Violeta: alternativa en color sólido, sin casing.
    if (neon) {
      return (
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_NEON_ALT,
            weight: 5,
            opacity: 0.9,
            dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive,
          }}
          smoothFactor={1.4}
          interactive={interactive}
          eventHandlers={clickHandlers}
        />
      );
    }

    return (
      <>
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_ALT_CASING,
            weight: 10,
            opacity: 0.55,
            dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive: false,
          }}
          smoothFactor={1.4}
          interactive={false}
        />
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_ALT,
            weight: 6,
            opacity: 1,
            dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive,
          }}
          smoothFactor={1.4}
          interactive={interactive}
          eventHandlers={clickHandlers}
        />
      </>
    );
  }

  return (
    <>
      {/* Neón Violeta: sin casing, halo ni centro claro; solo el sólido. */}
      {neon ? null : (
        <Polyline
          positions={positions}
          pathOptions={{
            color: "#04160d",
            weight: 14,
            opacity: 0.9,
            dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive: false,
          }}
          smoothFactor={1.2}
          interactive={false}
        />
      )}
      <Polyline
        positions={positions}
        pathOptions={{
          color: neon ? ROUTE_NEON : ROUTE_ACCENT,
          weight: 8,
          opacity: 1,
          dashArray,
          lineCap: "round",
          lineJoin: "round",
          interactive: false,
        }}
        smoothFactor={1.2}
        interactive={false}
      />
      {pacePolylines.map((line, index) => (
        <Polyline
          key={index}
          positions={line.positions}
          pathOptions={{
            color: line.color,
            weight: 8,
            opacity: 1,
            dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive: false,
          }}
          smoothFactor={1.2}
          interactive={false}
        />
      ))}
    </>
  );
});

function PlanningCamera({
  routes,
  selectedRouteId,
  origin,
  destination,
  userLocation,
}: {
  routes: RoutePlan[];
  selectedRouteId?: string | null;
  origin?: Place | null;
  destination?: Place | null;
  userLocation?: LatLng | null;
}) {
  const map = useMap();
  const selected =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;

  const idleKey = [
    origin?.lat,
    origin?.lng,
    destination?.lat,
    destination?.lng,
    userLocation?.lat,
    userLocation?.lng,
  ].join(",");

  useEffect(() => {
    if (selected) {
      const bounds = L.latLngBounds([]);
      for (const route of routes) {
        for (const point of route.shape) bounds.extend(toTuple(point));
      }
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          padding: [34, 34],
          maxZoom: 16,
          animate: false,
        });
      }
      return;
    }

    const points: [number, number][] = [];
    if (userLocation) points.push(toTuple(userLocation));
    if (origin) points.push([origin.lat, origin.lng]);
    if (destination) points.push([destination.lat, destination.lng]);

    if (points.length === 1) {
      map.setView(points[0], 15, { animate: false });
    } else if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), {
        padding: [40, 40],
        maxZoom: 15,
        animate: false,
      });
    }
  }, [map, selected?.id, selected?.shape, routes.length, idleKey, selected]);

  return null;
}

function MapZoomLimits({ maxNativeZoom }: { maxNativeZoom: number }) {
  const map = useMap();

  useEffect(() => {
    // Un nivel por encima del nativo: Leaflet reescala teselas reales en vez
    // de pedir niveles que el servidor no sirve (404 = mapa en blanco).
    const limit = maxNativeZoom + 1;
    map.setMaxZoom(limit);
    if (map.getZoom() > limit) {
      map.setZoom(limit, { animate: false });
    }
  }, [map, maxNativeZoom]);

  return null;
}

function MapSizeKeeper() {
  const map = useMap();

  useEffect(() => {
    map.invalidateSize({ animate: false });
    const container = map.getContainer();
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        map.invalidateSize({ animate: false, pan: true });
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [map]);

  return null;
}

function NavigationCamera({
  center,
  zoom,
  follow,
  recenterSignal,
}: {
  center: LatLng | null;
  zoom: number;
  follow: boolean;
  recenterSignal?: number;
}) {
  const map = useMap();
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const centerRef = useRef<LatLng | null>(null);
  centerRef.current = center;
  const followRef = useRef(follow);
  followRef.current = follow;
  const fromRef = useRef<LatLng | null>(null);
  const targetRef = useRef<LatLng | null>(null);
  const startRef = useRef(0);
  const durationRef = useRef(0);
  const lastCenterAtRef = useRef(0);
  const rafRef = useRef(0);

  const beginGlide = (from: LatLng, to: LatLng, duration: number) => {
    fromRef.current = from;
    targetRef.current = to;
    startRef.current = performance.now();
    durationRef.current = duration;
    if (!rafRef.current) {
      const step = () => {
        rafRef.current = 0;
        const currentFrom = fromRef.current;
        const currentTo = targetRef.current;
        if (!currentFrom || !currentTo || !followRef.current) return;
        const progress = Math.min(
          1,
          (performance.now() - startRef.current) /
            Math.max(1, durationRef.current),
        );
        map.setView(
          [
            currentFrom.lat + (currentTo.lat - currentFrom.lat) * progress,
            currentFrom.lng + (currentTo.lng - currentFrom.lng) * progress,
          ],
          zoomRef.current,
          { animate: false },
        );
        if (progress < 1) {
          rafRef.current = requestAnimationFrame(step);
        }
      };
      rafRef.current = requestAnimationFrame(step);
    }
  };

  useEffect(() => {
    if (!center || !follow) return;

    const now = performance.now();
    const current = map.getCenter();
    const leapMeters = Math.hypot(
      (center.lat - current.lat) * 111_320,
      (center.lng - current.lng) * 111_320,
    );
    const duration =
      leapMeters > 400
        ? 1
        : Math.min(
            1_500,
            Math.max(250, now - (lastCenterAtRef.current || now)),
          );
    lastCenterAtRef.current = now;
    beginGlide({ lat: current.lat, lng: current.lng }, center, duration);
  }, [map, center, follow]);

  useEffect(() => {
    if (!recenterSignal || !follow) return;
    const target = centerRef.current;
    if (!target) return;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const current = map.getCenter();
    const leapMeters = Math.hypot(
      (target.lat - current.lat) * 111_320,
      (target.lng - current.lng) * 111_320,
    );
    if (leapMeters < 2) {
      fromRef.current = target;
      targetRef.current = target;
      map.setView([target.lat, target.lng], zoomRef.current, {
        animate: false,
      });
      return;
    }
    // Vuelta animada a tu posición; al terminar, el seguimiento por fixes
    // (efecto anterior) continúa la animación de navegación con normalidad.
    const duration = Math.min(1_000, Math.max(450, leapMeters * 0.6));
    lastCenterAtRef.current = performance.now();
    beginGlide({ lat: current.lat, lng: current.lng }, target, duration);
  }, [map, recenterSignal, follow]);

  useEffect(
    () => () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    },
    [],
  );

  return null;
}

function NavigationGestures({
  free,
  onUserPan,
}: {
  free: boolean;
  onUserPan?: () => void;
}) {
  const map = useMap();

  useEffect(() => {
    // El arrastre queda siempre activo en navegación para detectar el paneo
    // manual. El zoom táctil/rueda solo en modo libre: con el mapa rotado,
    // Leaflet calcularía mal el centro del pinch.
    map.dragging?.enable();
    if (free) {
      map.touchZoom?.enable();
      map.scrollWheelZoom?.enable();
    } else {
      map.touchZoom?.disable();
      map.scrollWheelZoom?.disable();
    }
  }, [map, free]);

  useEffect(() => {
    if (!onUserPan) return undefined;
    const handler = () => onUserPan();
    map.on("dragstart", handler);
    return () => {
      map.off("dragstart", handler);
    };
  }, [map, onUserPan]);

  return null;
}

function MapClickHandler({
  onClick,
  enabled,
}: {
  onClick: ((latlng: LatLng) => void) | undefined;
  enabled: boolean;
}) {
  const map = useMap();

  useEffect(() => {
    if (!enabled || !onClick) return;

    const handler = (e: L.LeafletMouseEvent) => {
      onClick({ lat: e.latlng.lat, lng: e.latlng.lng });
    };

    map.on("click", handler);
    map.getContainer().style.cursor = "crosshair";

    return () => {
      map.off("click", handler);
      map.getContainer().style.cursor = "";
    };
  }, [map, onClick, enabled]);

  return null;
}

function rotationScale(heading: number, width: number, height: number): number {
  const normalized = ((heading % 180) + 180) % 180;
  const angle = (normalized * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(angle));
  const sine = Math.abs(Math.sin(angle));
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  const scale = Math.max(cosine + (h / w) * sine, cosine + (w / h) * sine, 1);
  return Math.min(3.5, scale);
}

type OffscreenArrow = { x: number; y: number; angle: number };

function OffscreenUserCalculator({
  position,
  active,
  onChange,
}: {
  position: LatLng | null;
  active: boolean;
  onChange: (arrow: OffscreenArrow | null) => void;
}) {
  const map = useMap();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const positionRef = useRef(position);
  positionRef.current = position;
  const activeRef = useRef(active);
  activeRef.current = active;
  const keyRef = useRef("none");

  const compute = useCallback(() => {
    const pos = positionRef.current;
    if (!activeRef.current || !pos) {
      if (keyRef.current !== "none") {
        keyRef.current = "none";
        onChangeRef.current(null);
      }
      return;
    }
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const point = map.latLngToContainerPoint([pos.lat, pos.lng]);
    const margin = 34;
    const x = Math.min(size.x - margin, Math.max(margin, point.x));
    const y = Math.min(size.y - margin, Math.max(margin, point.y));
    if (point.x === x && point.y === y) {
      if (keyRef.current !== "none") {
        keyRef.current = "none";
        onChangeRef.current(null);
      }
      return;
    }
    const angle = (Math.atan2(point.y - y, point.x - x) * 180) / Math.PI + 90;
    const key = `${Math.round(x)},${Math.round(y)},${Math.round(angle)}`;
    if (keyRef.current === key) return;
    keyRef.current = key;
    onChangeRef.current({ x, y, angle });
  }, [map]);

  useEffect(() => {
    map.on("move", compute);
    map.on("zoom", compute);
    map.on("resize", compute);
    compute();
    return () => {
      map.off("move", compute);
      map.off("zoom", compute);
      map.off("resize", compute);
    };
  }, [map, compute]);

  useEffect(() => {
    compute();
  }, [compute, position, active]);

  useEffect(
    () => () => {
      keyRef.current = "none";
      onChangeRef.current(null);
    },
    [],
  );

  return null;
}

export default function MapViewInner({
  mode,
  routes = [],
  selectedRouteId,
  origin,
  destination,
  userLocation,
  accuracy,
  heading = 0,
  zoom = 16,
  onMapClick,
  pendingSelection,
  selectionPoint,
  onRouteSelect,
  followUser = true,
  recenterSignal,
  onRecenter,
  onUserPan,
  traveledPath,
  paceSegments,
}: MapViewProps) {
  const isNavigation = mode === "navigation";
  const selected =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;

  const center =
    userLocation ??
    origin ??
    selected?.origin ??
    (destination
      ? { lat: destination.lat, lng: destination.lng }
      : DEFAULT_CENTER);

  const destinationPoint: LatLng | null = destination
    ? { lat: destination.lat, lng: destination.lng }
    : selected
      ? selected.destination
      : null;

  const { style } = useMapStyle();

  const orderedRoutes = useMemo(() => {
    if (!selected || routes.length < 2) return routes;
    return [
      ...routes.filter((route) => route.id !== selected.id),
      selected,
    ];
  }, [routes, selected]);

  const traveledPositions = useMemo(
    () => (traveledPath ?? []).map(toTuple),
    [traveledPath],
  );

  const shellRef = useRef<HTMLDivElement | null>(null);
  const [offscreen, setOffscreen] = useState<OffscreenArrow | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const normalizedHeading = ((heading % 360) + 360) % 360;

  useEffect(() => {
    if (!isNavigation) return;
    const element = shellRef.current;
    if (!element) return;

    const update = () => {
      setSize({
        width: element.clientWidth || 1,
        height: element.clientHeight || 1,
      });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isNavigation]);

  const scale =
    isNavigation && followUser
      ? rotationScale(normalizedHeading, size.width, size.height)
      : 1;

  const isNeonViolet = style.id === "neon-violet";
  // Neón Violeta: navegación más cercana (un nivel más que el resto de estilos).
  const navZoom = Math.min(
    zoom + (isNeonViolet ? 1 : 0),
    style.maxNativeZoom + 1,
  );
  // Tilt pseudo-3D en 2D: solo con seguimiento (en modo libre el mapa vuelve
  // plano y la flecha offscreen, calculada en coordenadas del contenedor,
  // sigue siendo exacta).
  const tiltActive = isNeonViolet && isNavigation && followUser;
  const tiltScale = tiltActive ? 1.55 : 1;
  const totalScale = scale * tiltScale;

  return (
    <div ref={shellRef} className="relative h-full w-full overflow-hidden bg-ink-950">
      <div
        className="absolute inset-0 will-change-transform"
        style={
          {
            transform: isNavigation
              ? tiltActive
                ? `perspective(850px) rotateX(48deg) rotateZ(${-normalizedHeading}deg) scale(${totalScale})`
                : `rotate(${followUser ? -normalizedHeading : 0}deg) scale(${scale})`
              : undefined,
            transformOrigin: tiltActive ? "50% 50%" : undefined,
            transition: isNavigation ? "transform 260ms linear" : undefined,
            "--map-counter-rotate":
              isNavigation && followUser ? `${normalizedHeading}deg` : "0deg",
            "--map-counter-scale":
              isNavigation && followUser ? `${1 / totalScale}` : "1",
            "--caminos-user-heading":
              isNavigation && !followUser ? `${normalizedHeading}deg` : "0deg",
          } as CSSProperties
        }
      >
        <MapContainer
          center={[center.lat, center.lng]}
          zoom={isNavigation ? navZoom : 15}
          minZoom={3}
          maxZoom={style.maxNativeZoom + 1}
          zoomControl={false}
          attributionControl={false}
          preferCanvas
          className="h-full w-full"
          dragging={!isNavigation}
          touchZoom={!isNavigation}
          doubleClickZoom={!isNavigation}
          scrollWheelZoom={!isNavigation}
          boxZoom={false}
          keyboard={false}
          zoomAnimation={false}
          fadeAnimation={false}
          markerZoomAnimation={false}
          inertia={!isNavigation}
        >
          <MapZoomLimits maxNativeZoom={style.maxNativeZoom} />
          <MapSizeKeeper />
          <TileLayer
            key={style.id}
            url={style.url}
            subdomains={style.subdomains ?? "abc"}
            minZoom={3}
            maxZoom={style.maxZoom}
            maxNativeZoom={style.maxNativeZoom}
            detectRetina={false}
            updateWhenIdle={false}
            updateWhenZooming={false}
            errorTileUrl="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
            keepBuffer={3}
            attribution={style.attribution}
          />

          {orderedRoutes.map((route) => (
            <RoutePolyline
              key={route.id}
              route={route}
              selected={selected?.id === route.id}
              paceSegments={
                isNavigation && selected?.id === route.id
                  ? paceSegments
                  : undefined
              }
              neon={isNeonViolet && selected?.id === route.id}
              onSelect={
                onRouteSelect
                  ? () => onRouteSelect(route.id)
                  : undefined
              }
            />
          ))}

          {isNavigation &&
          traveledPositions.length > 1 &&
          !(paceSegments && paceSegments.length > 0) ? (
            isNeonViolet ? (
              <Polyline
                positions={traveledPositions}
                pathOptions={{
                  color: ROUTE_NEON_TRAVELED,
                  weight: 5,
                  opacity: 0.95,
                  lineCap: "round",
                  lineJoin: "round",
                  interactive: false,
                }}
                smoothFactor={1.2}
                interactive={false}
              />
            ) : (
            <>
              <Polyline
                positions={traveledPositions}
                pathOptions={{
                  color: "#0b0e13",
                  weight: 9,
                  opacity: 0.45,
                  lineCap: "round",
                  lineJoin: "round",
                  interactive: false,
                }}
                smoothFactor={1.2}
                interactive={false}
              />
              <Polyline
                positions={traveledPositions}
                pathOptions={{
                  color: "#d7dee8",
                  weight: 5,
                  opacity: 0.95,
                  lineCap: "round",
                  lineJoin: "round",
                  interactive: false,
                }}
                smoothFactor={1.2}
                interactive={false}
              />
            </>
            )
          ) : null}

          {userLocation ? (
            <>
              {accuracy != null && accuracy > 0 && accuracy < 500 ? (
                <Circle
                  center={toTuple(userLocation)}
                  radius={accuracy}
                  pathOptions={{
                    color: "#5b8def",
                    weight: 1,
                    opacity: 0.6,
                    fillColor: "#5b8def",
                    fillOpacity: 0.1,
                    interactive: false,
                  }}
                />
              ) : null}
              <Marker
                position={toTuple(userLocation)}
                icon={selected ? vehicleIcons[selected.mode] : userIcon}
                interactive={false}
                zIndexOffset={600}
              />
            </>
          ) : null}

          {!isNavigation && origin && origin.source === "search" ? (
            <Marker
              position={[origin.lat, origin.lng]}
              icon={originIcon}
              interactive={false}
              zIndexOffset={500}
            />
          ) : null}

          {destinationPoint ? (
            <Marker
              position={toTuple(destinationPoint)}
              icon={isNeonViolet ? destinationIconNeon : destinationIcon}
              interactive={false}
              zIndexOffset={700}
            />
          ) : null}

          {!isNavigation && selectionPoint ? (
            <Marker
              position={toTuple(selectionPoint)}
              icon={selectionIcon}
              interactive={false}
              zIndexOffset={800}
            />
          ) : null}

          {isNavigation ? (
            <>
              <NavigationCamera
                center={userLocation ?? selected?.origin ?? null}
                zoom={navZoom}
                follow={followUser}
                recenterSignal={recenterSignal}
              />
              <NavigationGestures free={!followUser} onUserPan={onUserPan} />
              <OffscreenUserCalculator
                position={userLocation ?? null}
                active={!followUser}
                onChange={setOffscreen}
              />
            </>
          ) : (
            <>
              <PlanningCamera
                routes={routes}
                selectedRouteId={selectedRouteId}
                origin={origin}
                destination={destination}
                userLocation={userLocation}
              />
              <MapClickHandler
                onClick={onMapClick}
                enabled={Boolean(onMapClick && pendingSelection)}
              />
            </>
          )}
        </MapContainer>
      </div>

      {isNavigation && !followUser && offscreen ? (
        onRecenter ? (
          <button
            type="button"
            aria-label="Centrar en tu posición"
            onClick={onRecenter}
            className="caminos-offscreen-arrow absolute z-[600] cursor-pointer"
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
            className="caminos-offscreen-arrow pointer-events-none absolute z-[600]"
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

      {!isNavigation ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_35%,rgba(2,5,9,0.35)_100%)]" />
      ) : null}
    </div>
  );
}
