"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOverlayState } from "@heroui/react";

import { ArrivalOverlay } from "@/components/ArrivalOverlay";
import { MapView } from "@/components/MapView";
import { NavigationBanner } from "@/components/NavigationBanner";
import { NavigationBottomBar } from "@/components/NavigationBottomBar";
import { SettingsScreen } from "@/components/SettingsScreen";
import { AlertIcon, CrosshairIcon, GearIcon } from "@/components/icons";
import { useMapStyle, useSettings } from "@/contexts/SettingsContext";
import { useNavigation } from "@/hooks/useNavigation";
import { primeSpeech, speak, stopSpeech } from "@/services/speech";
import {
  fetchDetourRoute,
  fetchRoutes,
  routingErrorMessage,
} from "@/services/valhalla";
import type { LatLng, RoutePlan } from "@/types/navigation";
import { formatAccuracy } from "@/utils/format";
import { prefetchRouteTiles } from "@/utils/tilePrefetch";
import { Button, Modal } from "@heroui/react";

interface NavigationScreenProps {
  route: RoutePlan;
  online: boolean;
  onRouteUpdate: (route: RoutePlan) => void;
  onFinish: () => void;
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
          <div className="flex h-[62px] w-[62px] items-center justify-center rounded-full border border-white/15 bg-ink-950/55">
            <svg
              viewBox="0 0 44 44"
              className="h-9 w-9"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M22 4 L36 38 L22 31.5 L8 38 Z"
                fill="#3ecf8e"
                stroke="#09090b"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
        ) : null}

        <div
          aria-hidden="true"
          className="caminos-safe-right pointer-events-none absolute top-3 z-20 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-ink-950/85"
        >
          <div
            className="relative h-8 w-8"
            style={{ transform: `rotate(${-heading}deg)` }}
          >
            <svg viewBox="0 0 32 32" className="h-8 w-8">
              <path d="M16 3 L21 22 L16 19 L11 22 Z" fill="#f87171" />
              <path d="M16 29 L21 22 L16 25 L11 22 Z" fill="#9fb0c0" />
              <circle cx="16" cy="16" r="2" fill="#09090b" />
            </svg>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRecenter}
          disabled={!snapshot.position}
          aria-label={
            freeView
              ? "Volver a centrar el mapa en tu posición"
              : "Centrar mapa en tu posición"
          }
          className={`caminos-safe-right absolute top-[68px] z-20 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border shadow-lg transition-colors ${
            freeView
              ? "border-neon bg-neon text-ink-950"
              : "border-white/15 bg-ink-950/85 text-white"
          } ${snapshot.position ? "" : "opacity-40"}`}
        >
          <CrosshairIcon className="h-6 w-6" />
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

        {freeView && !snapshot.detourOffer ? (
          <button
            type="button"
            onClick={handleRecenter}
            disabled={!snapshot.position}
            className="absolute bottom-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-neon px-4 py-2.5 text-[13px] font-bold text-ink-950 shadow-xl disabled:opacity-40"
          >
            <CrosshairIcon className="h-4 w-4" />
            Centrar en mi posición
          </button>
        ) : null}

        {!showSettings ? (
          <Button
            type="button"
            onPress={() => setShowSettings(true)}
            variant="ghost"
            size="sm"
            aria-label="Abrir configuración"
            className="caminos-safe-left absolute top-12 z-20 h-12 w-12 shrink-0 rounded-full border border-white/15 bg-ink-950/85 text-white shadow-lg"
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
