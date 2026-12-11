"use client";

import { useEffect, useRef, useState } from "react";

import type { MapViewProps } from "@/types/map";
import type { LatLng } from "@/types/navigation";
import MapViewInner from "./MapViewInner";

// Cliente del embed de map3d (cartesiancs/map3d, MIT): un iframe a
// https://map.fleet.im/embed.html controlado por postMessage. El paquete npm
// @cartesiancs/map3d aún no está publicado (404 en el registro), así que el
// protocolo se implementa aquí directamente: comandos { map3d: 1, type, … }
// y eventos ready / unauthorized / select / move desde el iframe.
// Limitaciones aceptadas del embed: sin ruta ni marcadores superpuestos,
// sin uso offline y el origen debe estar registrado por cartesiancs.
const EMBED_SRC = "https://map.fleet.im/embed.html";
const EMBED_ORIGIN = "https://map.fleet.im";
const DEFAULT_CENTER: LatLng = { lat: 40.4168, lng: -3.7038 };

type Map3DCommand =
  | { type: "hello" }
  | { type: "flyTo"; lat: number; lng: number; distance?: number }
  | { type: "setTheme"; theme: "dark" }
  | { type: "setRoads"; on: boolean };

function zoomToDistance(zoom: number): number {
  return Math.min(8_000, Math.max(250, 1400 * 2 ** (16 - zoom)));
}

export default function Map3DEmbedView(props: MapViewProps) {
  const {
    mode,
    routes = [],
    selectedRouteId,
    origin,
    destination,
    userLocation,
    zoom = 16,
    followUser = true,
    recenterSignal,
  } = props;
  const isNavigation = mode === "navigation";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const readyRef = useRef(false);
  const unauthorizedRef = useRef(false);
  const pendingRef = useRef<Map3DCommand[]>([]);
  const lastFlyRef = useRef(0);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [diag, setDiag] = useState<string | null>(
    "Cargando ciudad 3D (map.fleet.im)…",
  );

  const selected =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;
  const centerPoint: LatLng =
    userLocation ??
    origin ??
    selected?.origin ??
    (destination
      ? { lat: destination.lat, lng: destination.lng }
      : DEFAULT_CENTER);

  const post = (command: Map3DCommand) => {
    iframeRef.current?.contentWindow?.postMessage(
      { map3d: 1, ...command },
      EMBED_ORIGIN,
    );
  };

  const send = (command: Map3DCommand) => {
    if (readyRef.current) post(command);
    else pendingRef.current.push(command);
  };

  const flyToThrottled = (
    lat: number,
    lng: number,
    distance: number,
    force = false,
  ) => {
    const now = Date.now();
    if (!force && now - lastFlyRef.current < 1_000) return;
    lastFlyRef.current = now;
    send({ type: "flyTo", lat, lng, distance });
  };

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
    const url = new URL(EMBED_SRC);
    url.searchParams.set("lat", String(center0.lat));
    url.searchParams.set("lng", String(center0.lng));
    url.searchParams.set(
      "distance",
      String(
        p0.mode === "navigation"
          ? zoomToDistance(p0.zoom ?? 16)
          : 1600,
      ),
    );
    url.searchParams.set("theme", "dark");
    url.searchParams.set("roads", "1");

    const iframe = document.createElement("iframe");
    iframe.src = url.href;
    iframe.title = "Ciudad 3D (map3d)";
    iframe.style.cssText = "border:0;width:100%;height:100%;display:block";
    iframeRef.current = iframe;
    const onLoad = () => post({ type: "hello" });
    iframe.addEventListener("load", onLoad);

    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== iframe.contentWindow ||
        event.origin !== EMBED_ORIGIN
      ) {
        return;
      }
      const data = event.data as {
        map3d?: number;
        type?: string;
        lat?: number;
        lng?: number;
      };
      if (data?.map3d !== 1) return;
      if (data.type === "ready") {
        readyRef.current = true;
        setReady(true);
        setDiag(null);
        const queued = pendingRef.current.splice(0);
        for (const command of queued) post(command);
        return;
      }
      if (data.type === "unauthorized") {
        unauthorizedRef.current = true;
        setDiag(
          "map3d no autorizó este origen: debe registrarlo cartesiancs en su repo (src/embed/clients.ts).",
        );
        return;
      }
      if (data.type === "move" && typeof data.lat === "number" && typeof data.lng === "number") {
        const p = propsRef.current;
        if (p.mode !== "navigation" || !p.userLocation) return;
        // Ignorar el tránsito de nuestros propios flyTo.
        if (Date.now() - lastFlyRef.current < 1_500) return;
        const gps = p.userLocation;
        const meters = Math.hypot(
          (data.lat - gps.lat) * 111_320,
          (data.lng - gps.lng) *
            111_320 *
            Math.cos((gps.lat * Math.PI) / 180),
        );
        if (meters > 200) p.onUserPan?.();
      }
    };
    window.addEventListener("message", onMessage);
    container.append(iframe);

    const loadTimeout = window.setTimeout(() => {
      if (!readyRef.current && !unauthorizedRef.current) {
        setDiag("Sin respuesta de map.fleet.im (¿sin conexión?).");
      }
    }, 15_000);

    return () => {
      window.clearTimeout(loadTimeout);
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
      iframe.remove();
      if (iframeRef.current === iframe) iframeRef.current = null;
      readyRef.current = false;
      pendingRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!ready || isNavigation) return;
    flyToThrottled(centerPoint.lat, centerPoint.lng, 1800);
    // Solo cuando cambia el punto central de planificación.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNavigation, centerPoint.lat, centerPoint.lng]);

  useEffect(() => {
    if (!ready || !isNavigation || !followUser) return;
    const target = userLocation ?? selected?.origin ?? null;
    if (!target) return;
    flyToThrottled(target.lat, target.lng, zoomToDistance(zoom));
    // El objetivo se recalcula en cada fix GPS.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNavigation, followUser, userLocation, zoom]);

  useEffect(() => {
    if (!ready || !isNavigation || !recenterSignal || !followUser) return;
    const target = propsRef.current.userLocation ?? selected?.origin ?? null;
    if (!target) return;
    flyToThrottled(target.lat, target.lng, zoomToDistance(zoom), true);
    // Solo al cambiar la señal de recentrado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNavigation, recenterSignal, followUser]);

  const abandon3D = () => {
    iframeRef.current?.remove();
    iframeRef.current = null;
    readyRef.current = false;
    pendingRef.current = [];
    setFailed(true);
  };

  if (failed) {
    return <MapViewInner {...props} />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <div ref={containerRef} className="absolute inset-0" />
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
