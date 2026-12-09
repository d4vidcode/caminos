"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ArrivalOverlay } from "@/components/ArrivalOverlay";
import { MapView } from "@/components/MapView";
import { NavigationBanner } from "@/components/NavigationBanner";
import { NavigationBottomBar } from "@/components/NavigationBottomBar";
import { SettingsScreen } from "@/components/SettingsScreen";
import { AlertIcon, CrosshairIcon, GearIcon } from "@/components/icons";
import { useMapStyle, useSettings } from "@/contexts/SettingsContext";
import { useNavigation } from "@/hooks/useNavigation";
import { primeSpeech, speak, stopSpeech } from "@/services/speech";
import { fetchRoutes, routingErrorMessage } from "@/services/valhalla";
import type { LatLng, RoutePlan } from "@/types/navigation";
import { formatAccuracy } from "@/utils/format";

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
  const recalcErrorTimer = useRef<number | null>(null);
  const { settings, setVoice } = useSettings();
  const { style } = useMapStyle();
  const voiceEnabled = settings.voice.enabled;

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
        setRecalcError(routingErrorMessage(error));
        if (recalcErrorTimer.current != null) {
          window.clearTimeout(recalcErrorTimer.current);
        }
        recalcErrorTimer.current = window.setTimeout(() => {
          setRecalcError(null);
          recalcErrorTimer.current = null;
        }, 7_000);
        return null;
      }
    },
    [onRouteUpdate, route.destination, route.destinationLabel, route.mode],
  );

  const { snapshot, retryLocation, wakeLockHeld } = useNavigation({
    route,
    voiceEnabled,
    autoRecalc: settings.autoRecalc,
    offRouteMeters: settings.recalcThresholdMeters,
    offRouteDurationMs: settings.recalcThresholdDurationMs,
    zoomOnManeuver: settings.zoomOnManeuver,
    keepScreenOn: settings.keepScreenOn,
    onRecalculate: handleRecalculate,
  });

  const routes = useMemo(() => [route], [route]);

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
    <main className="relative flex h-dvh w-full select-none flex-col overflow-hidden bg-ink-950 text-white">
      <NavigationBanner
        snapshot={snapshot}
        route={route}
        online={online}
        showNextCue={settings.showNextCue}
      />

      <section
        aria-label="Mapa de navegación"
        className="relative min-h-0 flex-1 overflow-hidden bg-ink-950"
      >
        <MapView
          mode="navigation"
          routes={routes}
          selectedRouteId={route.id}
          userLocation={snapshot.position}
          heading={heading}
          zoom={snapshot.mapZoom}
        />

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
                fill="#25ff8f"
                stroke="#04060a"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-ink-950/85"
        >
          <div
            className="relative h-8 w-8"
            style={{ transform: `rotate(${-heading}deg)` }}
          >
            <svg viewBox="0 0 32 32" className="h-8 w-8">
              <path d="M16 3 L21 22 L16 19 L11 22 Z" fill="#ff4d5e" />
              <path d="M16 29 L21 22 L16 25 L11 22 Z" fill="#9fb0c0" />
              <circle cx="16" cy="16" r="2" fill="#04060a" />
            </svg>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings(true)}
          aria-label="Abrir configuración"
          className="absolute right-3 top-16 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-ink-950/85 text-white transition-colors hover:bg-ink-900"
        >
          <GearIcon className="h-5 w-5" />
        </button>

        {wakeLockHeld ? (
          <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/10 bg-ink-950/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-neon">
            <span className="h-1.5 w-1.5 rounded-full bg-neon" />
            Pantalla activa
          </div>
        ) : null}

        {snapshot.recalculating ? (
          <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-neon/40 bg-ink-950/[0.92] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-neon">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-neon border-t-transparent" />
            Recalculando ruta
          </div>
        ) : snapshot.offRoute ? (
          <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border border-amber-300/40 bg-ink-950/[0.92] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Fuera de ruta
          </div>
        ) : null}

        {recalcError ? (
          <div
            role="status"
            className="pointer-events-none absolute bottom-9 left-1/2 z-20 w-[min(92%,340px)] -translate-x-1/2 rounded-xl border border-alert/35 bg-ink-950/95 px-3 py-2 text-center text-[11px] font-semibold leading-snug text-white"
          >
            {recalcError}
          </div>
        ) : null}

        {snapshot.weakGps && snapshot.accuracy != null ? (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded-full border border-amber-300/25 bg-ink-950/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300">
            GPS débil {formatAccuracy(snapshot.accuracy)}
          </div>
        ) : null}

        <div className="pointer-events-none absolute bottom-3 right-3 z-20 rounded bg-ink-950/75 px-2 py-1 text-[8px] font-medium text-white/50">
          {style.attribution}
        </div>
      </section>

      <NavigationBottomBar
        snapshot={snapshot}
        voiceEnabled={voiceEnabled}
        onToggleVoice={toggleVoice}
        onCancel={onFinish}
      />

      {arrivalVisible ? (
        <ArrivalOverlay
          route={route}
          onFinish={onFinish}
          onViewMap={() => setArrivalDismissed(true)}
        />
      ) : null}

      {snapshot.status === "error" ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gps-error-title"
          className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_20%,rgba(255,77,94,0.12),transparent_45%),#03060a] px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(24px,env(safe-area-inset-top))]"
        >
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-alert/40 bg-alert/10">
            <AlertIcon className="h-10 w-10 text-alert" />
          </div>
          <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.24em] text-alert">
            GPS no disponible
          </p>
          <h2
            id="gps-error-title"
            className="mt-2 text-center text-2xl font-black leading-tight text-white"
          >
            No podemos seguir tu posición
          </h2>
          <p className="mt-3 max-w-sm text-center text-sm font-medium leading-relaxed text-muted">
            {snapshot.gpsError ??
              "Activa el permiso de ubicación y vuelve a intentarlo."}
          </p>
          <button
            type="button"
            onClick={retryLocation}
            className="mt-6 flex min-h-[60px] w-full max-w-sm items-center justify-center gap-2 rounded-2xl bg-neon px-5 text-lg font-black text-ink-950"
          >
            <CrosshairIcon className="h-5 w-5" />
            Reintentar ubicación
          </button>
          <button
            type="button"
            onClick={onFinish}
            className="mt-2 min-h-[50px] w-full max-w-sm rounded-2xl border border-ink-line text-sm font-bold text-muted"
          >
            Cancelar ruta
          </button>
        </div>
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
