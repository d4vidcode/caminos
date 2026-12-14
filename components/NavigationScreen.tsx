"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOverlayState } from "@heroui/react";

import { ArrivalOverlay } from "@/components/ArrivalOverlay";
import { MapView } from "@/components/MapView";
import { NavigationBanner } from "@/components/NavigationBanner";
import { NavigationBottomBar } from "@/components/NavigationBottomBar";
import { SettingsScreen } from "@/components/SettingsScreen";
import {
  AlertIcon,
  CrosshairIcon,
  GearIcon,
  MotorcycleIcon,
  WalkIcon,
} from "@/components/icons";
import { useMapStyle, useSettings } from "@/contexts/SettingsContext";
import { useNavigation } from "@/hooks/useNavigation";
import { primeSpeech, speak, stopSpeech } from "@/services/speech";
import {
  fetchDetourRoute,
  fetchRoutes,
  routingErrorMessage,
} from "@/services/valhalla";
import type { LatLng, RoutePlan } from "@/types/navigation";
import { isMapLibreStyle } from "@/types/settings";
import { formatAccuracy } from "@/utils/format";
import { prefetchRouteTiles } from "@/utils/tilePrefetch";
import { Button, Modal } from "@heroui/react";

interface NavigationScreenProps {
  route: RoutePlan;
  online: boolean;
  onRouteUpdate: (route: RoutePlan) => void;
  onFinish: () => void;
}

/**
 * Coche visto desde arriba con sombreado pseudo-3D (gradientes laterales,
 * lunas oscuras, techo claro, sombra en el suelo). El frente apunta arriba:
 * al escorzarlo con el pitch del mapa inclinado parece tumbado sobre el plano.
 * Los ids de gradiente son únicos porque el icono se monta una sola vez.
 */
function CarTopViewIcon() {
  return (
    <svg
      viewBox="0 0 48 48"
      className="h-[54px] w-[54px]"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="caminos-car-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8cebbd" />
          <stop offset="0.45" stopColor="#3ecf8e" />
          <stop offset="1" stopColor="#17915c" />
        </linearGradient>
        <linearGradient id="caminos-car-roof" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#a9f3cd" />
          <stop offset="0.5" stopColor="#55dc9f" />
          <stop offset="1" stopColor="#25a96e" />
        </linearGradient>
        <linearGradient id="caminos-car-glass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfe8ff" />
          <stop offset="0.55" stopColor="#5b7fa3" />
          <stop offset="1" stopColor="#2c4258" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="26.5" rx="14.5" ry="19" fill="#000000" opacity="0.35" />
      <g fill="#0b0e13">
        <rect x="9.5" y="11" width="4.5" height="9" rx="2" />
        <rect x="34" y="11" width="4.5" height="9" rx="2" />
        <rect x="9.5" y="28" width="4.5" height="9" rx="2" />
        <rect x="34" y="28" width="4.5" height="9" rx="2" />
      </g>
      <rect
        x="12"
        y="6"
        width="24"
        height="36"
        rx="7"
        fill="url(#caminos-car-body)"
        stroke="#07402b"
        strokeWidth="1.2"
      />
      <path
        d="M15.5 15h17l1.5 6h-20Z"
        fill="url(#caminos-car-glass)"
        stroke="#16283c"
        strokeWidth="0.8"
      />
      <rect
        x="16"
        y="22"
        width="16"
        height="10"
        rx="3"
        fill="url(#caminos-car-roof)"
        stroke="#07402b"
        strokeWidth="0.8"
      />
      <path
        d="M16.5 33.5h15l1 4.5h-17Z"
        fill="url(#caminos-car-glass)"
        stroke="#16283c"
        strokeWidth="0.8"
      />
      <g fill="#25a96e" stroke="#07402b" strokeWidth="0.7">
        <rect x="10.2" y="18.5" width="3" height="4" rx="1.2" />
        <rect x="34.8" y="18.5" width="3" height="4" rx="1.2" />
      </g>
      <g fill="#fff3b0" stroke="#c9a93f" strokeWidth="0.7">
        <ellipse cx="16" cy="8.6" rx="2.4" ry="1.6" />
        <ellipse cx="32" cy="8.6" rx="2.4" ry="1.6" />
      </g>
      <g fill="#ff6b6b">
        <rect x="13.8" y="39.6" width="4.6" height="1.9" rx="0.9" />
        <rect x="29.6" y="39.6" width="4.6" height="1.9" rx="0.9" />
      </g>
      <path
        d="M15.5 10v27"
        stroke="#ffffff"
        strokeOpacity="0.4"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NavigationScreen({
  route,
  online,
  onRouteUpdate,
  onFinish,
}: NavigationScreenProps) {
  const [arrivalDismissed, setArrivalDismissed] = useState(false);
  const [recalcError, setRecalcError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [freeView, setFreeView] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [gpsErrorOpen, setGpsErrorOpen] = useState(false);
  const gpsErrorState = useOverlayState({ isOpen: gpsErrorOpen, onOpenChange: setGpsErrorOpen });
  const recalcErrorTimer = useRef<number | null>(null);
  const { settings, setVoice } = useSettings();
  const { style } = useMapStyle();
  // El distintivo centrado (coche/moto/peatón) se escorza como los iconos de
  // suelo en los mapas inclinados: tilt CSS de Neón Violeta (48°) o pitch de
  // Mapa Inter (65°, solo si MapLibre está activo con WebGL2; si no, plano).
  const hasWebGL2 = useMemo(() => {
    try {
      return Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      return false;
    }
  }, []);
  const badgeSquash =
    style.id === "neon-violet"
      ? Math.cos((48 * Math.PI) / 180)
      : isMapLibreStyle(style.id) && hasWebGL2
        ? Math.cos((65 * Math.PI) / 180)
        : 1;
  const voiceEnabled = settings.voice.enabled;

  const handleUserPan = useCallback(() => setFreeView(true), []);

  const handleRecenter = useCallback(() => {
    setFreeView(false);
    setRecenterSignal((value) => value + 1);
  }, []);

  const showRoutingError = useCallback((error: unknown) => {
    setRecalcError(routingErrorMessage(error));
    if (recalcErrorTimer.current != null) {
      window.clearTimeout(recalcErrorTimer.current);
    }
    recalcErrorTimer.current = window.setTimeout(() => {
      setRecalcError(null);
      recalcErrorTimer.current = null;
    }, 7_000);
  }, []);

  const handleRecalculate = useCallback(
    async (position: LatLng, heading: number): Promise<RoutePlan | null> => {
      try {
        const plans = await fetchRoutes({
          origin: position,
          destination: route.destination,
          mode: route.mode,
          destinationLabel: route.destinationLabel,
          alternates: 0,
          heading,
          avoidTolls: settings.avoidTolls,
          avoidHighways: settings.avoidHighways,
          avoidFerries: settings.avoidFerries,
        });

        const next = plans[0];
        if (!next) return null;

        const updated: RoutePlan = {
          ...next,
          destinationLabel: route.destinationLabel,
        };
        onRouteUpdate(updated);
        setRecalcError(null);
        return updated;
      } catch (error) {
        showRoutingError(error);
        return null;
      }
    },
    [onRouteUpdate, route.destination, route.destinationLabel, route.mode, showRoutingError, settings.avoidTolls, settings.avoidHighways, settings.avoidFerries],
  );

  const handleDetour = useCallback(
    async (
      position: LatLng,
      heading: number,
      adjustedRemainingSeconds: number,
    ): Promise<RoutePlan | null> => {
      try {
        const plan = await fetchDetourRoute({
          origin: position,
          destination: route.destination,
          mode: route.mode,
          destinationLabel: route.destinationLabel,
          heading,
          maxDurationSeconds: Math.max(60, adjustedRemainingSeconds - 90),
          avoidTolls: settings.avoidTolls,
          avoidHighways: settings.avoidHighways,
          avoidFerries: settings.avoidFerries,
        });

        if (!plan) return null;

        const updated: RoutePlan = {
          ...plan,
          destinationLabel: route.destinationLabel,
        };
        onRouteUpdate(updated);
        setRecalcError(null);
        return updated;
      } catch (error) {
        showRoutingError(error);
        return null;
      }
    },
    [onRouteUpdate, route.destination, route.destinationLabel, route.mode, showRoutingError, settings.avoidTolls, settings.avoidHighways, settings.avoidFerries],
  );

  const {
    snapshot,
    retryLocation,
    acceptDetour,
    dismissDetour,
    wakeLockHeld,
    wakeLockSupported,
    wakeLockError,
  } = useNavigation({
      route,
      voiceEnabled,
      autoRecalc: settings.autoRecalc,
      offRouteMeters: settings.recalcThresholdMeters,
      offRouteDurationMs: settings.recalcThresholdDurationMs,
      zoomOnManeuver: settings.zoomOnManeuver,
      keepScreenOn: settings.keepScreenOn,
      onRecalculate: handleRecalculate,
      onDetour: handleDetour,
    });

  const routes = useMemo(() => [route], [route]);

  // Precargar teselas del corredor (al entrar, tras recalcular o al cambiar
  // de estilo) para que el mapa no se quede en blanco y funcione sin datos.
  useEffect(() => {
    void prefetchRouteTiles(route.shape, style);
  }, [route.id, route.shape, style]);

  useEffect(() => {
    if (snapshot.status !== "arrived") setArrivalDismissed(false);
  }, [snapshot.status]);

  useEffect(
    () => () => {
      if (recalcErrorTimer.current != null) {
        window.clearTimeout(recalcErrorTimer.current);
      }
    },
    [],
  );

  const toggleVoice = () => {
    const next = !settings.voice.enabled;
    setVoice({ enabled: next });
    if (next) {
      primeSpeech();
      speak("Voz activada.", { force: true });
    } else {
      stopSpeech();
    }
  };

  const heading = snapshot.heading;
  const arrivalVisible = snapshot.status === "arrived" && !arrivalDismissed;

  return (
    <main className="relative flex h-dvh w-full select-none flex-col overflow-hidden bg-ink-950 text-white landscape:flex-row">
      <NavigationBanner
        snapshot={snapshot}
        route={route}
        online={online}
        showNextCue={settings.showNextCue}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <section
        aria-label="Mapa de navegación"
        className="relative min-h-0 flex-1 overflow-hidden bg-ink-950"
      >
        <MapView
          mode="navigation"
          routes={routes}
          selectedRouteId={route.id}
          userLocation={snapshot.position}
          accuracy={snapshot.accuracy}
          traveledPath={snapshot.traveledPoints}
          paceSegments={snapshot.paceSegments}
          heading={heading}
          zoom={snapshot.mapZoom}
          followUser={!freeView}
          recenterSignal={recenterSignal}
          onRecenter={handleRecenter}
          onUserPan={handleUserPan}
        />

        {snapshot.paceSegments.length > 0 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2.5 rounded-full border border-ink-line bg-ink-950/80 px-3 py-1.5 text-[10px] font-semibold text-white/85"
          >
            <span className="text-white/55">Tu ritmo</span>
            <span className="flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "#3ecf8e" }}
              />
              Fluido
            </span>
            <span className="flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "#f5b544" }}
              />
              Lento
            </span>
            <span className="flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "#f87171" }}
              />
              Atasco
            </span>
          </div>
        ) : null}

        {!freeView ? (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
          <div
            className="flex h-[62px] w-[62px] items-center justify-center rounded-full border border-white/15 bg-ink-950/55 transition-transform duration-300"
            style={{ transform: `scaleY(${badgeSquash.toFixed(3)})` }}
          >
            {route.mode === "auto" ? (
              <CarTopViewIcon />
            ) : route.mode === "motorcycle" ? (
              <MotorcycleIcon className="h-11 w-11 text-[#3ecf8e]" />
            ) : (
              <WalkIcon className="h-11 w-11 text-[#3ecf8e]" />
            )}
          </div>
        </div>
        ) : null}

        <button
          type="button"
          onClick={handleRecenter}
          disabled={!snapshot.position}
          aria-label={
            freeView
              ? "Volver a centrar el mapa en tu posición"
              : "Centrar mapa en tu posición"
          }
          className={`caminos-safe-right absolute top-3 z-20 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border shadow-lg transition-colors lg:h-12 lg:w-12 ${
            freeView
              ? "border-neon bg-neon text-ink-950"
              : "border-white/15 bg-ink-950/85 text-white"
          } ${snapshot.position ? "" : "opacity-40"}`}
        >
          <CrosshairIcon className="h-5 w-5 lg:h-6 lg:w-6" />
        </button>

        {snapshot.detourOffer && !snapshot.recalculating ? (
          <div className="absolute inset-x-3 bottom-3 z-20 rounded-2xl border border-ink-line bg-ink-900/95 p-3 shadow-xl">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-alert/15 text-alert">
                <AlertIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white">
                  {snapshot.traffic === "heavy"
                    ? "Atasco en tu ruta"
                    : "Tráfico lento en tu ruta"}
                </p>
                <p className="text-xs text-muted">
                  Desviar por otra vía · ahorrar ~
                  {Math.max(
                    1,
                    Math.round(snapshot.detourOffer.savingSeconds / 60),
                  )}{" "}
                  min
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={acceptDetour}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl bg-neon px-4 text-sm font-bold text-ink-950"
              >
                Desviar
              </button>
              <button
                type="button"
                onClick={dismissDetour}
                className="flex min-h-[48px] items-center justify-center rounded-xl border border-ink-line bg-ink-850 px-4 text-sm font-semibold text-white"
              >
                Seguir así
              </button>
            </div>
          </div>
        ) : null}

        {!showSettings ? (
          <Button
            type="button"
            onPress={() => setShowSettings(true)}
            variant="ghost"
            size="sm"
            aria-label="Abrir configuración"
            className="caminos-safe-left absolute top-12 z-20 h-10 w-10 shrink-0 rounded-full border border-white/15 bg-ink-950/85 text-white shadow-lg lg:h-12 lg:w-12"
          >
            <GearIcon className="h-5 w-5" />
          </Button>
        ) : null}

        {wakeLockHeld ? (
          <div           className="caminos-safe-left pointer-events-none absolute top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/10 bg-ink-950/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-neon">
            <span className="h-1.5 w-1.5 rounded-full bg-neon" />
            Pantalla activa
          </div>
        ) : settings.keepScreenOn && wakeLockSupported && wakeLockError ? (
          <div
            title={wakeLockError}
            className="caminos-safe-left pointer-events-none absolute top-3 z-20 flex max-w-[70vw] items-center gap-1.5 rounded-full border border-amber-300/35 bg-ink-950/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />
            <span className="truncate">Pantalla sin bloquear — toca el mapa</span>
          </div>
        ) : null}

        {snapshot.recalculating ? (
          <div className="pointer-events-none absolute left-1/2 top-[52px] z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-neon/40 bg-ink-950/[0.92] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-neon">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-neon border-t-transparent" />
            Recalculando ruta
          </div>
        ) : snapshot.offRoute ? (
          <div className="pointer-events-none absolute left-1/2 top-[52px] z-20 -translate-x-1/2 rounded-full border border-amber-300/40 bg-ink-950/[0.92] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Fuera de ruta
          </div>
        ) : null}

        {recalcError ? (
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 top-[100px] z-20 w-[min(84%,320px)] -translate-x-1/2 rounded-xl border border-alert/35 bg-ink-950/95 px-3 py-2 text-center text-[11px] font-semibold leading-snug text-white"
          >
            {recalcError}
          </div>
        ) : null}

        {snapshot.weakGps && snapshot.accuracy != null ? (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded-full border border-amber-300/25 bg-ink-950/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300">
            GPS débil {formatAccuracy(snapshot.accuracy)}
          </div>
        ) : null}

        <div className="caminos-safe-right pointer-events-none absolute bottom-3 z-20 rounded bg-ink-950/75 px-2 py-1 text-[8px] font-medium text-white/50">
          {style.attribution}
        </div>
      </section>

      <NavigationBottomBar
        snapshot={snapshot}
        voiceEnabled={voiceEnabled}
        onToggleVoice={toggleVoice}
        onCancel={onFinish}
      />
      </div>

      {arrivalVisible ? (
        <ArrivalOverlay
          route={route}
          onFinish={onFinish}
          onViewMap={() => setArrivalDismissed(true)}
        />
      ) : null}

      {snapshot.status === "error" ? (
        <Modal state={gpsErrorState}>
          <Modal.Container size="lg" className="z-50 bg-transparent border-none shadow-none">
            <Modal.Dialog className="bg-transparent border-none shadow-none">
              <Modal.Header className="flex flex-col items-center text-center pb-0">
                <div className="flex h-20 w-20 items-center justify-center rounded-full border border-alert/40 bg-alert/10">
                  <AlertIcon className="h-10 w-10 text-alert" />
                </div>
                <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.24em] text-alert">
                  GPS no disponible
                </p>
                <h2 id="gps-error-title" className="mt-2 text-center text-2xl font-black leading-tight text-white">
                  No podemos seguir tu posición
                </h2>
                <p className="mt-3 max-w-sm text-center text-sm font-medium leading-relaxed text-muted">
                  {snapshot.gpsError ?? "Activa el permiso de ubicación y vuelve a intentarlo."}
                </p>
              </Modal.Header>
              <Modal.Footer className="flex flex-col gap-2 justify-center w-full max-w-sm">
                <Button
                  type="button"
                  onPress={() => {
                    retryLocation();
                    gpsErrorState.close();
                  }}
                  variant="primary"
                  size="lg"
                  className="min-h-[60px] w-full rounded-2xl font-black"
                >
                  <CrosshairIcon className="h-5 w-5 mr-2" />
                  Reintentar ubicación
                </Button>
                <Button
                  type="button"
                  onPress={() => {
                    onFinish();
                    gpsErrorState.close();
                  }}
                  variant="outline"
                  size="lg"
                  className="min-h-[50px] w-full rounded-2xl font-bold"
                >
                  Cancelar ruta
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal>
      ) : null}

      {showSettings ? (
        <SettingsScreen
          onClose={() => setShowSettings(false)}
          online={online}
          currentDistance={route.distanceMeters}
          currentDuration={route.durationSeconds}
        />
      ) : null}
    </main>
  );
}
