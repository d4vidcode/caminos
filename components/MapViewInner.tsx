"use client";

import "leaflet/dist/leaflet.css";

import L from "leaflet";
import {
  memo,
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

import type { LatLng, Place, RoutePlan, TravelMode } from "@/types/navigation";
import type { MapViewProps } from "@/types/map";
import { useMapStyle } from "@/contexts/SettingsContext";
import { reverseAddress } from "@/services/nominatim";

const DEFAULT_CENTER: LatLng = { lat: 40.4168, lng: -3.7038 };
const ROUTE_ACCENT = "#25ff8f";
const ROUTE_ALT = "#5c6978";
/** Cada modo se dibuja con un patrón reconocible: coche continua, moto guiones, a pie punteada. */
const MODE_DASH: Record<TravelMode, string | undefined> = {
  auto: undefined,
  motorcycle: "18 12",
  pedestrian: "0.1 14",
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

const originIcon = L.divIcon({
  className: "caminos-div-icon",
  html: '<div class="caminos-origin-dot"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const destinationIcon = L.divIcon({
  className: "caminos-div-icon",
  html: `<div class="caminos-pin-inner"><svg width="38" height="50" viewBox="0 0 38 50" aria-hidden="true">
    <path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#25ff8f" stroke="#04060a" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#04060a"/>
  </svg></div>`,
  iconSize: [38, 50],
  iconAnchor: [19, 47],
});

const selectionIcon = L.divIcon({
  className: "caminos-div-icon",
  html: `<div class="caminos-pin-inner"><svg width="36" height="47" viewBox="0 0 38 50" aria-hidden="true">
    <path d="M19 48C19 48 35 31 35 19A16 16 0 1 0 3 19C3 31 19 48 19 48Z" fill="#2f8cff" stroke="#eaf3ff" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#04060a"/>
  </svg></div>`,
  iconSize: [36, 47],
  iconAnchor: [18, 44],
});

const RoutePolyline = memo(function RoutePolyline({
  route,
  selected,
  onSelect,
}: {
  route: RoutePlan;
  selected: boolean;
  onSelect?: () => void;
}) {
  const positions = useMemo(
    () => route.shape.map((point) => toTuple(point)),
    [route.shape],
  );
  const dashArray = MODE_DASH[route.mode];

  if (!selected) {
    const interactive = Boolean(onSelect);

    return (
      <Polyline
        positions={positions}
        pathOptions={{
          color: ROUTE_ALT,
          weight: 6,
          opacity: 0.7,
          dashArray,
          lineCap: "round",
          lineJoin: "round",
          interactive,
        }}
        smoothFactor={1.4}
        interactive={interactive}
        eventHandlers={
          interactive
            ? {
                click: (event: L.LeafletMouseEvent) => {
                  L.DomEvent.stopPropagation(event.originalEvent);
                  onSelect?.();
                },
              }
            : undefined
        }
      />
    );
  }

  return (
    <>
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
      <Polyline
        positions={positions}
        pathOptions={{
          color: ROUTE_ACCENT,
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
    map.invalidateSize();
    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    return () => window.clearTimeout(timer);
  }, [map]);

  useEffect(() => {
    if (selected) {
      const bounds = L.latLngBounds(selected.shape.map(toTuple));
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

function NavigationCamera({
  center,
  zoom,
}: {
  center: LatLng | null;
  zoom: number;
}) {
  const map = useMap();
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const fromRef = useRef<LatLng | null>(null);
  const targetRef = useRef<LatLng | null>(null);
  const startRef = useRef(0);
  const durationRef = useRef(0);
  const lastCenterAtRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    map.invalidateSize();
    return undefined;
  }, [map]);

  useEffect(() => {
    if (!center) return;

    const now = performance.now();
    const current = map.getCenter();
    const leapMeters = Math.hypot(
      (center.lat - current.lat) * 111_320,
      (center.lng - current.lng) * 111_320,
    );
    fromRef.current = { lat: current.lat, lng: current.lng };
    targetRef.current = center;
    startRef.current = now;
    durationRef.current =
      leapMeters > 400
        ? 1
        : Math.min(
            1_500,
            Math.max(250, now - (lastCenterAtRef.current || now)),
          );
    lastCenterAtRef.current = now;

    if (!rafRef.current) {
      const step = () => {
        rafRef.current = 0;
        const from = fromRef.current;
        const to = targetRef.current;
        if (!from || !to) return;
        const t = Math.min(
          1,
          (performance.now() - startRef.current) /
            Math.max(1, durationRef.current),
        );
        map.setView(
          [
            from.lat + (to.lat - from.lat) * t,
            from.lng + (to.lng - from.lng) * t,
          ],
          zoomRef.current,
          { animate: false },
        );
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        }
      };
      rafRef.current = requestAnimationFrame(step);
    }
  }, [map, center]);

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

  const shellRef = useRef<HTMLDivElement | null>(null);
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

  const scale = isNavigation
    ? rotationScale(normalizedHeading, size.width, size.height)
    : 1;

  return (
    <div ref={shellRef} className="relative h-full w-full overflow-hidden bg-ink-950">
      <div
        className="absolute inset-0 will-change-transform"
        style={
          {
            transform: isNavigation
              ? `rotate(${-normalizedHeading}deg) scale(${scale})`
              : undefined,
            transition: isNavigation ? "transform 260ms linear" : undefined,
            "--map-counter-rotate": isNavigation
              ? `${normalizedHeading}deg`
              : "0deg",
            "--map-counter-scale": isNavigation ? `${1 / scale}` : "1",
          } as CSSProperties
        }
      >
        <MapContainer
          center={[center.lat, center.lng]}
          zoom={isNavigation ? zoom : 15}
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
              onSelect={
                onRouteSelect
                  ? () => onRouteSelect(route.id)
                  : undefined
              }
            />
          ))}

          {!isNavigation && userLocation ? (
            <>
              {accuracy != null && accuracy > 0 && accuracy < 500 ? (
                <Circle
                  center={toTuple(userLocation)}
                  radius={accuracy}
                  pathOptions={{
                    color: "#2f8cff",
                    weight: 1,
                    opacity: 0.6,
                    fillColor: "#2f8cff",
                    fillOpacity: 0.1,
                    interactive: false,
                  }}
                />
              ) : null}
              <Marker
                position={toTuple(userLocation)}
                icon={userIcon}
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
              icon={destinationIcon}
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
            <NavigationCamera center={userLocation ?? selected?.origin ?? null} zoom={zoom} />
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

      {!isNavigation ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_35%,rgba(2,5,9,0.35)_100%)]" />
      ) : null}
    </div>
  );
}
