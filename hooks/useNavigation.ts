"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  DetourOffer,
  LatLng,
  NavigationSnapshot,
  RoutePaceSegment,
  RoutePlan,
  RouteStep,
} from "@/types/navigation";
import { useWakeLock } from "@/hooks/useWakeLock";
import { playWakeTone } from "@/services/audio";
import {
  geolocationErrorMessage,
  geolocationSupported,
  toFix,
} from "@/services/geolocation";
import { speak, stopSpeech } from "@/services/speech";
import {
  bearing,
  buildRouteMetrics,
  haversine,
  nearestPointOnRoute,
  normalizeHeading,
  paceLevelForRatio,
  routeBearingAt,
  smoothHeading,
  type PaceLevel,
  type RouteMetrics,
} from "@/utils/geo";
import { buildVoiceAnnouncement } from "@/utils/maneuvers";
import {
  createGpsCadenceState,
  gpsWatchOptions,
  nextGpsCadence,
  type GpsCadence,
  type GpsCadenceState,
} from "@/utils/gpsCadence";
import { formatSpokenDistance } from "@/utils/format";

const VOICE_LEADS = [
  { min: 300, seconds: 14 },
  { min: 100, seconds: 7 },
  { min: 25, seconds: 3.5 },
] as const;
const DEFAULT_OFF_ROUTE_METERS = 40;
const DEFAULT_OFF_ROUTE_DURATION_MS = 4_000;
const RECALC_COOLDOWN_MS = 20_000;
const TONE_LEAD_MS = 800;

export interface UseNavigationOptions {
  route: RoutePlan;
  voiceEnabled: boolean;
  autoRecalc?: boolean;
  offRouteMeters?: number;
  offRouteDurationMs?: number;
  zoomOnManeuver?: boolean;
  keepScreenOn?: boolean;
  onRecalculate?: (
    position: LatLng,
    heading: number,
  ) => Promise<RoutePlan | null>;
  /** Desvío proactivo: busca una alternativa que bata al ETA con tráfico. */
  onDetour?: (
    position: LatLng,
    heading: number,
    adjustedRemainingSeconds: number,
  ) => Promise<RoutePlan | null>;
  onArrive?: () => void;
}

export interface UseNavigationResult {
  snapshot: NavigationSnapshot;
  retryLocation: () => void;
  acceptDetour: () => void;
  dismissDetour: () => void;
  wakeLockHeld: boolean;
  wakeLockSupported: boolean;
  wakeLockError: string | null;
}

interface LastFix {
  position: LatLng;
  timestamp: number;
}

function findUpcomingIndex(steps: RouteStep[], along: number): number {
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (step.kind === "depart") continue;
    if (step.beginAlongMeters > along + 6) return i;
  }
  return Math.max(0, steps.length - 1);
}

/**
 * Convierte los buckets de ritmo (ratio por franja de distancia) en tramos
 * contiguos del mismo nivel, listos para pintar sobre la ruta.
 */
function buildPaceSegments(
  buckets: number[],
  bucketMeters: number,
): RoutePaceSegment[] {
  const segments: RoutePaceSegment[] = [];
  let current: RoutePaceSegment | null = null;
  let level: PaceLevel | null = null;
  let ratioSum = 0;
  let count = 0;

  const flush = () => {
    if (current) {
      current.ratio = ratioSum / Math.max(1, count);
      segments.push(current);
    }
    current = null;
    level = null;
    ratioSum = 0;
    count = 0;
  };

  for (let i = 0; i < buckets.length; i += 1) {
    const value = buckets[i];
    if (value == null || !Number.isFinite(value)) {
      flush();
      continue;
    }
    const bucketLevel = paceLevelForRatio(value);
    const from = i * bucketMeters;
    const to = from + bucketMeters;
    if (
      current &&
      level === bucketLevel &&
      Math.abs(current.toAlong - from) < 0.001
    ) {
      current.toAlong = to;
      ratioSum += value;
      count += 1;
    } else {
      flush();
      current = { fromAlong: from, toAlong: to, ratio: value };
      level = bucketLevel;
      ratioSum = value;
      count = 1;
    }
  }
  flush();
  return segments;
}

function buildInitialSnapshot(route: RoutePlan, metrics: RouteMetrics): NavigationSnapshot {
  const nextIndex = findUpcomingIndex(route.steps, 0);
  const nextStep = route.steps[nextIndex] ?? null;
  const followingStep = route.steps[nextIndex + 1] ?? null;
  const distanceToNext = nextStep
    ? Math.max(0, nextStep.beginAlongMeters)
    : 0;
  const gapToFollowing =
    nextStep && followingStep
      ? Math.max(0, followingStep.beginAlongMeters - nextStep.beginAlongMeters)
      : 0;

  return {
    status: "locating",
    position: null,
    accuracy: null,
    heading: routeBearingAt(metrics, 0),
    speed: 0,
    nextStep,
    followingStep,
    distanceToNext,
    gapToFollowing,
    progressAlong: 0,
    progressIndex: 0,
    remainingDistance: metrics.total,
    remainingDuration: route.durationSeconds,
    eta: Date.now() + route.durationSeconds * 1000,
    traffic: null,
    trafficRatio: null,
    traveledPoints: [],
    paceSegments: [],
    detourOffer: null,
    offRoute: false,
    recalculating: false,
    weakGps: false,
    mapZoom: 16,
    gpsError: null,
  };
}

function voiceDistance(meters: number): string {
  return formatSpokenDistance(meters);
}

export function useNavigation({
  route,
  voiceEnabled,
  autoRecalc = true,
  offRouteMeters = DEFAULT_OFF_ROUTE_METERS,
  offRouteDurationMs = DEFAULT_OFF_ROUTE_DURATION_MS,
  zoomOnManeuver = true,
  keepScreenOn = true,
  onRecalculate,
  onDetour,
  onArrive,
}: UseNavigationOptions): UseNavigationResult {
  const metrics = useMemo(() => buildRouteMetrics(route.shape), [route.shape]);
  const [snapshot, setSnapshot] = useState<NavigationSnapshot>(() =>
    buildInitialSnapshot(route, metrics),
  );
  const [retryNonce, setRetryNonce] = useState(0);
  const [gpsCadence, setGpsCadence] = useState<GpsCadence>("normal");
  const wakeLock = useWakeLock(
    keepScreenOn &&
      (snapshot.status === "locating" || snapshot.status === "navigating"),
  );

  const routeRef = useRef(route);
  routeRef.current = route;
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const voiceRef = useRef(voiceEnabled);
  voiceRef.current = voiceEnabled;
  const autoRecalcRef = useRef(autoRecalc);
  autoRecalcRef.current = autoRecalc;
  const offRouteMetersRef = useRef(offRouteMeters);
  offRouteMetersRef.current = offRouteMeters;
  const offRouteDurationRef = useRef(offRouteDurationMs);
  offRouteDurationRef.current = offRouteDurationMs;
  const zoomOnManeuverRef = useRef(zoomOnManeuver);
  zoomOnManeuverRef.current = zoomOnManeuver;
  const onRecalculateRef = useRef(onRecalculate);
  onRecalculateRef.current = onRecalculate;
  const onDetourRef = useRef(onDetour);
  onDetourRef.current = onDetour;
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;

  const watchIdRef = useRef<number | null>(null);
  const lastFixRef = useRef<LastFix | null>(null);
  const gpsCadenceStateRef = useRef<GpsCadenceState>(createGpsCadenceState());
  const headingRef = useRef<number>(routeBearingAt(metrics, 0));
  const lastSegmentRef = useRef(0);
  const arrivedRef = useRef(false);
  const offRouteSinceRef = useRef<number | null>(null);
  const lastRecalcAtRef = useRef(0);
  const recalcInFlightRef = useRef(false);
  const zoomRef = useRef(16);
  const lastZoomChangeRef = useRef(0);
  const trafficRatioRef = useRef<number | null>(null);
  const slowSinceRef = useRef<number | null>(null);
  const trafficLevelRef = useRef<NavigationSnapshot["traffic"]>(null);
  const traveledRef = useRef<LatLng[]>([]);
  const paceBucketsRef = useRef<number[]>([]);
  const paceBucketMetersRef = useRef(100);
  const heavySinceRef = useRef<number | null>(null);
  const detourOfferRef = useRef<DetourOffer | null>(null);
  const detourSuppressedUntilRef = useRef(0);
  const adjustedRemainingRef = useRef(0);

  useEffect(() => {
    trafficRatioRef.current = null;
    slowSinceRef.current = null;
    trafficLevelRef.current = null;
    heavySinceRef.current = null;
    detourOfferRef.current = null;
    paceBucketsRef.current = [];
    paceBucketMetersRef.current = Math.max(
      40,
      Math.min(150, metricsRef.current.total / 500),
    );
  }, [route.id]);

  const announceStepKeyRef = useRef<string | null>(null);
  const announcedThresholdsRef = useRef<Set<number>>(new Set());
  const lastStepDistanceRef = useRef<number>(Number.POSITIVE_INFINITY);
  const arrivalAnnouncedRef = useRef(false);
  const speakTimerRef = useRef<number | null>(null);

  const cancelQueuedSpeech = useCallback(() => {
    if (speakTimerRef.current != null) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
  }, []);

  const announce = useCallback(
    (text: string) => {
      if (!voiceRef.current) return;
      cancelQueuedSpeech();
      stopSpeech();
      playWakeTone();
      speakTimerRef.current = window.setTimeout(() => {
        speakTimerRef.current = null;
        if (voiceRef.current) speak(text);
      }, TONE_LEAD_MS);
    },
    [cancelQueuedSpeech],
  );

  const retryLocation = useCallback(() => {
    cancelQueuedSpeech();
    stopSpeech();
    setSnapshot((previous) => ({
      ...previous,
      status: "locating",
      gpsError: null,
      weakGps: false,
    }));
    setRetryNonce((value) => value + 1);
  }, [cancelQueuedSpeech]);

  const runRouteChange = useCallback(
    async (
      task: () => Promise<RoutePlan | null>,
      startMessage: string,
      failMessage: string,
      markOffRoute: boolean,
    ) => {
      if (recalcInFlightRef.current) return;

      recalcInFlightRef.current = true;
      lastRecalcAtRef.current = Date.now();
      offRouteSinceRef.current = null;
      setSnapshot((previous) => ({
        ...previous,
        recalculating: true,
        offRoute: markOffRoute ? true : previous.offRoute,
        detourOffer: null,
      }));
      detourOfferRef.current = null;
      announce(startMessage);

      try {
        const updated = await task();
        if (updated) {
          announce("Ruta recalculada.");
        } else {
          announce(failMessage);
        }
      } catch {
        announce(failMessage);
      } finally {
        recalcInFlightRef.current = false;
        setSnapshot((previous) => ({
          ...previous,
          recalculating: false,
        }));
      }
    },
    [announce],
  );

  const runRecalculation = useCallback(
    async (position: LatLng, heading: number) => {
      const recalculate = onRecalculateRef.current;
      if (!recalculate) return;
      await runRouteChange(
        () => recalculate(position, heading),
        "Recalculando ruta.",
        "No se pudo recalcular la ruta. Sigue por la ruta marcada.",
        true,
      );
    },
    [runRouteChange],
  );

  const dismissDetour = useCallback(() => {
    detourOfferRef.current = null;
    detourSuppressedUntilRef.current = Date.now() + 300_000;
    setSnapshot((previous) =>
      previous.detourOffer ? { ...previous, detourOffer: null } : previous,
    );
  }, []);

  const acceptDetour = useCallback(() => {
    const offer = detourOfferRef.current;
    const detour = onDetourRef.current;
    const lastFix = lastFixRef.current;
    if (!offer || !detour || !lastFix || recalcInFlightRef.current) return;

    detourSuppressedUntilRef.current = Date.now() + 180_000;
    const adjustedRemaining = adjustedRemainingRef.current;
    void runRouteChange(
      () => detour(lastFix.position, headingRef.current, adjustedRemaining),
      "Buscando un desvío.",
      "No se encontró un desvío que ahorre tiempo. Sigue por la ruta marcada.",
      false,
    );
  }, [runRouteChange]);

  const handlePosition = useCallback(
    (geoPosition: GeolocationPosition) => {
      if (arrivedRef.current) return;

      const fix = toFix(geoPosition);
      const currentRoute = routeRef.current;
      const currentMetrics = metricsRef.current;
      if (!fix || !currentRoute || currentMetrics.points.length < 2) return;

      const now = Date.now();
      const previousFix = lastFixRef.current;
      const elapsed = previousFix
        ? Math.max(0.5, (fix.timestamp - previousFix.timestamp) / 1000)
        : 0;
      const moved = previousFix
        ? haversine(previousFix.position, fix.position)
        : 0;

      let speed = fix.speed;
      if (speed == null || (speed < 0.5 && moved > 3)) {
        speed = previousFix && elapsed > 0 ? moved / elapsed : 0;
      }
      speed = Math.max(0, Math.min(55, speed ?? 0));

      // Cadencia eco del GPS: parado o muy lento de forma sostenida, el watch
      // se recrea con un maximumAge mayor para espaciar los fixes (batería).
      const eco = nextGpsCadence(gpsCadenceStateRef.current, speed, now);
      gpsCadenceStateRef.current = eco.state;
      if (eco.changed) setGpsCadence(eco.state.cadence);

      let heading = fix.heading;
      if (speed > 1.2) {
        if ((heading == null || !Number.isFinite(heading)) && moved > 2) {
          heading = bearing(previousFix!.position, fix.position);
        }
        if (heading != null && Number.isFinite(heading)) {
          headingRef.current = smoothHeading(
            headingRef.current,
            normalizeHeading(heading),
            0.32,
          );
        }
      }
      const currentHeading = headingRef.current;

      const snapped = nearestPointOnRoute(
        currentMetrics,
        fix.position,
        lastSegmentRef.current,
      );
      lastSegmentRef.current = snapped.segmentIndex;
      const along = Math.max(0, Math.min(currentMetrics.total, snapped.along));
      const remaining = Math.max(0, currentMetrics.total - along);

      // Breadcrumb: guardar la posición real cuando avanza >= 5 m para
      // pintar la ruta ya recorrida sobre el mapa.
      const traveledSoFar = traveledRef.current;
      const lastTraveled = traveledSoFar[traveledSoFar.length - 1];
      if (!lastTraveled || haversine(lastTraveled, fix.position) >= 5) {
        traveledSoFar.push({ lat: fix.position.lat, lng: fix.position.lng });
        if (traveledSoFar.length > 2000) {
          traveledRef.current = traveledSoFar.filter((_, i) => i % 2 === 0);
        }
      }

      const nextIndex = findUpcomingIndex(currentRoute.steps, along);
      const nextStep = currentRoute.steps[nextIndex] ?? null;
      const followingStep = currentRoute.steps[nextIndex + 1] ?? null;
      const distanceToNext = nextStep
        ? Math.max(0, nextStep.beginAlongMeters - along)
        : 0;
      const gapToFollowing =
        nextStep && followingStep
          ? Math.max(
              0,
              followingStep.beginAlongMeters - nextStep.beginAlongMeters,
            )
          : 0;

      const ratio =
        currentMetrics.total > 0 ? remaining / currentMetrics.total : 0;
      const remainingDuration = Math.max(
        0,
        currentRoute.durationSeconds * ratio,
      );
      const eta = now + remainingDuration * 1000;

      let targetZoom = 16;
      if (zoomOnManeuverRef.current) {
        if (distanceToNext < 100) targetZoom = 17;
        else if (speed > 15) targetZoom = 15;
      }

      if (
        targetZoom !== zoomRef.current &&
        now - lastZoomChangeRef.current > 5_000
      ) {
        zoomRef.current = targetZoom;
        lastZoomChangeRef.current = now;
      }

      const accuracyOkay = fix.accuracy == null || fix.accuracy <= 80;
      const offRouteNow =
        snapped.distance > offRouteMetersRef.current && accuracyOkay;

      if (offRouteNow) {
        if (offRouteSinceRef.current == null) offRouteSinceRef.current = now;
      } else {
        offRouteSinceRef.current = null;
      }

      // Detección local de tráfico: velocidad real (GPS) frente a la velocidad
      // esperada del tramo según Valhalla (distancia/tiempo de la maniobra).
      // EMA + sostenido 10s para no confundir un semáforo con un atasco.
      let trafficLevel: NavigationSnapshot["traffic"] = trafficLevelRef.current;
      if (
        currentRoute.mode !== "pedestrian" &&
        nextStep &&
        nextStep.durationSeconds > 0 &&
        nextStep.distanceMeters > 30 &&
        snapped.distance < 40 &&
        along > 25
      ) {
        const expectedSpeed = nextStep.distanceMeters / nextStep.durationSeconds;
        if (expectedSpeed >= 3.5) {
          const instant = Math.max(0, Math.min(1.5, speed / expectedSpeed));
          const prevRatio = trafficRatioRef.current;
          trafficRatioRef.current =
            prevRatio == null ? instant : prevRatio + (instant - prevRatio) * 0.25;

          // Ritmo del tramo actual para colorear la ruta: EMA propio por
          // franja de distancia. Se ignoran sampleos casi parado para no
          // pintar de rojo cada semáforo; un atasco real avanza a rastras y
          // sí registra ratio bajo.
          if (speed >= 0.8) {
            const bucketIndex = Math.floor(along / paceBucketMetersRef.current);
            const prevBucket = paceBucketsRef.current[bucketIndex];
            paceBucketsRef.current[bucketIndex] =
              prevBucket == null
                ? instant
                : prevBucket + (instant - prevBucket) * 0.25;
          }
        }
      }
      const ratioEma = trafficRatioRef.current;
      if (ratioEma != null) {
        if (ratioEma < 0.55) {
          if (slowSinceRef.current == null) slowSinceRef.current = now;
        } else if (ratioEma >= 0.65) {
          slowSinceRef.current = null;
        }
        if (slowSinceRef.current != null && now - slowSinceRef.current >= 10_000) {
          trafficLevel = ratioEma < 0.3 ? "heavy" : "slow";
        } else if (ratioEma >= 0.65) {
          trafficLevel = "free";
        } else {
          trafficLevel = trafficLevelRef.current === "free" ? "free" : null;
        }
        if (trafficLevel !== trafficLevelRef.current) {
          if (trafficLevel === "heavy") {
            announce("Atasco en tu ruta.");
          } else if (trafficLevel === "slow" && trafficLevelRef.current !== "heavy") {
            announce("Tráfico lento en tu ruta.");
          }
          trafficLevelRef.current = trafficLevel;
        }
        if (trafficLevel === "heavy") {
          if (heavySinceRef.current == null) heavySinceRef.current = now;
        } else {
          heavySinceRef.current = null;
        }
      }
      const trafficFactor =
        trafficLevel === "heavy" ? 1.6 : trafficLevel === "slow" ? 1.3 : 1;
      const adjustedRemainingDuration = remainingDuration * trafficFactor;
      const adjustedEta = now + adjustedRemainingDuration * 1000;
      adjustedRemainingRef.current = adjustedRemainingDuration;

      // Desvío proactivo: con atasco sostenido (heavy 15 s o slow 30 s) y un
      // ahorro estimado >= 2 min frente al ETA con tráfico, se ofrece
      // recalcular por una vía alternativa. Al descartar se suprime 5 min;
      // tras un intento, 3 min. Desaparece si el tráfico se libera.
      let detourOffer = detourOfferRef.current;
      const sustainedHeavy =
        trafficLevel === "heavy" &&
        heavySinceRef.current != null &&
        now - heavySinceRef.current >= 15_000;
      const sustainedSlow =
        trafficLevel === "slow" &&
        slowSinceRef.current != null &&
        now - slowSinceRef.current >= 30_000;
      const savingSeconds = adjustedRemainingDuration - remainingDuration;
      if (
        (sustainedHeavy || sustainedSlow) &&
        savingSeconds >= 120 &&
        now >= detourSuppressedUntilRef.current &&
        !recalcInFlightRef.current &&
        !offRouteNow &&
        onDetourRef.current
      ) {
        if (!detourOffer) {
          detourOffer = { savingSeconds: Math.round(savingSeconds) };
          detourOfferRef.current = detourOffer;
          announce(
            "Tienes un desvío disponible para ahorrar tiempo. Pulsa Desviar si quieres tomarlo.",
          );
        }
      } else if (trafficLevel === "free" || trafficLevel === null) {
        detourOffer = null;
        detourOfferRef.current = null;
      }

      const shouldRecalculate =
        autoRecalcRef.current &&
        offRouteNow &&
        !recalcInFlightRef.current &&
        offRouteSinceRef.current != null &&
        now - offRouteSinceRef.current >= offRouteDurationRef.current &&
        now - lastRecalcAtRef.current >= RECALC_COOLDOWN_MS;

      const arrivalDistance =
        nextStep?.kind === "arrive" ? Math.min(distanceToNext, remaining) : remaining;
      const shouldArrive =
        (remaining <= 25 && snapped.distance <= 55) ||
        (arrivalDistance <= 20 && snapped.distance < 55);

      if (shouldArrive) {
        arrivedRef.current = true;
        cancelQueuedSpeech();
        stopSpeech();
        offRouteSinceRef.current = null;

        if (watchIdRef.current != null && navigator.geolocation) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
        }

        setSnapshot({
          status: "arrived",
          position: fix.position,
          accuracy: fix.accuracy,
          heading: currentHeading,
          speed,
          nextStep: nextStep ?? currentRoute.steps[currentRoute.steps.length - 1] ?? null,
          followingStep: null,
          distanceToNext: 0,
          gapToFollowing: 0,
          progressAlong: currentMetrics.total,
          progressIndex: Math.max(0, currentMetrics.points.length - 1),
          remainingDistance: 0,
          remainingDuration: 0,
          eta: now,
          traffic: null,
          trafficRatio: null,
          traveledPoints: traveledRef.current.slice(),
          paceSegments: buildPaceSegments(
            paceBucketsRef.current,
            paceBucketMetersRef.current,
          ),
          detourOffer: null,
          offRoute: false,
          recalculating: false,
          weakGps: (fix.accuracy ?? 0) > 60,
          mapZoom: zoomRef.current,
          gpsError: null,
        });

        announce("Has llegado a tu destino.");
        onArriveRef.current?.();
        return;
      }

      if (nextStep && nextStep.kind !== "arrive") {
        const stepKey = nextStep.id;
        const onRouteForVoice = snapped.distance < 75;

        if (stepKey !== announceStepKeyRef.current) {
          announceStepKeyRef.current = stepKey;
          announcedThresholdsRef.current.clear();
          lastStepDistanceRef.current = distanceToNext;
          arrivalAnnouncedRef.current = false;

          if (
            onRouteForVoice &&
            distanceToNext > 8 &&
            distanceToNext <= Math.max(35, speed * 4)
          ) {
            announce(
              buildVoiceAnnouncement(
                nextStep.voiceInstruction,
                nextStep.kind,
                null,
              ),
            );
          }
        } else if (onRouteForVoice && distanceToNext < lastStepDistanceRef.current) {
          const thresholds = VOICE_LEADS.map((lead) =>
            Math.max(lead.min, speed * lead.seconds),
          );
          const crossed = thresholds
            .map((threshold, index) => ({ threshold, index }))
            .filter(
              ({ threshold, index }) =>
                lastStepDistanceRef.current >= threshold &&
                distanceToNext <= threshold &&
                !announcedThresholdsRef.current.has(index),
            );

          if (crossed.length > 0) {
            const closest = Math.min(...crossed.map((entry) => entry.threshold));
            for (const { index } of crossed) {
              announcedThresholdsRef.current.add(index);
            }
            announce(
              buildVoiceAnnouncement(
                nextStep.voiceInstruction,
                nextStep.kind,
                closest,
              ),
            );
          }
          lastStepDistanceRef.current = distanceToNext;
        } else {
          lastStepDistanceRef.current = distanceToNext;
        }
      } else if (nextStep?.kind === "arrive") {
        const stepKey = nextStep.id;
        if (stepKey !== announceStepKeyRef.current) {
          announceStepKeyRef.current = stepKey;
          announcedThresholdsRef.current.clear();
          arrivalAnnouncedRef.current = false;
          lastStepDistanceRef.current = distanceToNext;
        }

        if (
          snapped.distance < 75 &&
          distanceToNext <= 120 &&
          distanceToNext > 30 &&
          !arrivalAnnouncedRef.current
        ) {
          arrivalAnnouncedRef.current = true;
          announce(`Tu destino está a ${voiceDistance(distanceToNext)}.`);
        }
        lastStepDistanceRef.current = distanceToNext;
      }

      lastFixRef.current = {
        position: fix.position,
        timestamp: fix.timestamp || now,
      };

      setSnapshot({
        status: "navigating",
        position: fix.position,
        accuracy: fix.accuracy,
        heading: currentHeading,
        speed,
        nextStep,
        followingStep,
        distanceToNext,
        gapToFollowing,
        progressAlong: along,
        progressIndex: snapped.segmentIndex,
        remainingDistance: remaining,
        remainingDuration: adjustedRemainingDuration,
        eta: adjustedEta,
        traffic: trafficLevel,
        trafficRatio: trafficRatioRef.current,
        traveledPoints: traveledRef.current.slice(),
        paceSegments: buildPaceSegments(
          paceBucketsRef.current,
          paceBucketMetersRef.current,
        ),
        detourOffer,
        offRoute: offRouteNow,
        recalculating: recalcInFlightRef.current,
        weakGps: (fix.accuracy ?? 0) > 60,
        mapZoom: zoomRef.current,
        gpsError: null,
      });

      if (shouldRecalculate) {
        void runRecalculation(fix.position, currentHeading);
      }
    },
    [announce, cancelQueuedSpeech, runRecalculation],
  );

  useEffect(() => {
    cancelQueuedSpeech();
    announceStepKeyRef.current = null;
    announcedThresholdsRef.current.clear();
    lastStepDistanceRef.current = Number.POSITIVE_INFINITY;
    arrivalAnnouncedRef.current = false;
    offRouteSinceRef.current = null;

    // Tras un recálculo, retomar el avance desde el último fix en vez de
    // volver a mostrar el inicio de la ruta durante ~1 s.
    let along = 0;
    lastSegmentRef.current = 0;
    const lastFix = lastFixRef.current;
    if (lastFix && metrics.points.length >= 2) {
      const snapped = nearestPointOnRoute(metrics, lastFix.position);
      along = Math.max(0, Math.min(metrics.total, snapped.along));
      lastSegmentRef.current = snapped.segmentIndex;
    }

    const nextIndex = findUpcomingIndex(route.steps, along);
    const nextStep = route.steps[nextIndex] ?? null;
    const followingStep = route.steps[nextIndex + 1] ?? null;
    const remaining = Math.max(0, metrics.total - along);
    const ratio = metrics.total > 0 ? remaining / metrics.total : 0;
    const remainingDuration = Math.max(0, route.durationSeconds * ratio);

    setSnapshot((previous) => ({
      ...previous,
      nextStep,
      followingStep,
      distanceToNext: nextStep
        ? Math.max(0, nextStep.beginAlongMeters - along)
        : 0,
      gapToFollowing:
        nextStep && followingStep
          ? Math.max(
              0,
              followingStep.beginAlongMeters - nextStep.beginAlongMeters,
            )
          : 0,
      progressAlong: along,
      progressIndex: lastSegmentRef.current,
      remainingDistance: remaining,
      remainingDuration,
      eta: Date.now() + remainingDuration * 1000,
      paceSegments: [],
      detourOffer: null,
      offRoute: false,
      recalculating: false,
    }));
  }, [route, metrics, cancelQueuedSpeech]);

  useEffect(() => {
    if (!voiceEnabled) {
      cancelQueuedSpeech();
      stopSpeech();
    }
  }, [voiceEnabled, cancelQueuedSpeech]);

  // Reinicio explícito (reintentar ubicación): vuelve a la cadencia normal.
  useEffect(() => {
    arrivedRef.current = false;
    lastFixRef.current = null;
    gpsCadenceStateRef.current = createGpsCadenceState();
    setGpsCadence("normal");
    setSnapshot((previous) => ({
      ...previous,
      status: "locating",
      gpsError: null,
      weakGps: false,
    }));
  }, [retryNonce]);

  useEffect(() => {
    if (!geolocationSupported()) {
      setSnapshot((previous) => ({
        ...previous,
        status: "error",
        gpsError:
          "Este navegador no soporta geolocalización. Usa Chrome o Safari actualizado.",
      }));
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      handlePosition,
      (error) => {
        if (error.code === 1) {
          setSnapshot((previous) => ({
            ...previous,
            status: "error",
            gpsError: geolocationErrorMessage(error),
            recalculating: false,
          }));

          if (watchIdRef.current != null && navigator.geolocation) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
          }
          return;
        }

        setSnapshot((previous) => ({
          ...previous,
          status: previous.position ? "navigating" : "locating",
          weakGps: true,
          gpsError: geolocationErrorMessage(error),
        }));
      },
      gpsWatchOptions(gpsCadence),
    );

    watchIdRef.current = watchId;

    return () => {
      if (navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (watchIdRef.current === watchId) {
        watchIdRef.current = null;
      }
    };
  }, [retryNonce, handlePosition, gpsCadence]);

  useEffect(
    () => () => {
      cancelQueuedSpeech();
      stopSpeech();
    },
    [cancelQueuedSpeech],
  );

  return {
    snapshot,
    retryLocation,
    acceptDetour,
    dismissDetour,
    wakeLockHeld: wakeLock.held,
    wakeLockSupported: wakeLock.supported,
    wakeLockError: wakeLock.error,
  };
}
