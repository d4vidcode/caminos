import type { LatLng, RoutePlan, RouteStep, TravelMode } from "@/types/navigation";
import type { ValhallaManeuver, ValhallaTrip } from "@/types/valhalla";
import { buildRouteMetrics, haversine } from "@/utils/geo";
import {
  actionForStep,
  extractTargetStreet,
  joinStreetNames,
  kindFromValhallaType,
  parseRoundaboutExit,
  voiceActionForStep,
} from "@/utils/maneuvers";
import { decodePolyline } from "@/utils/polyline";

export interface BuildRouteOptions {
  id: string;
  mode: TravelMode;
  origin: LatLng;
  destination: LatLng;
  destinationLabel: string;
  label: string;
  isPrimary: boolean;
}

function hashString(input: string): string {
  let hash = 2_166_136_261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

export function routeFingerprint(plan: RoutePlan): string {
  return hashString(
    [
      plan.mode,
      plan.distanceMeters.toFixed(0),
      plan.durationSeconds.toFixed(0),
      plan.shape[0]?.lat.toFixed(4),
      plan.shape[0]?.lng.toFixed(4),
      plan.shape[plan.shape.length - 1]?.lat.toFixed(4),
      plan.shape[plan.shape.length - 1]?.lng.toFixed(4),
    ].join("|"),
  );
}

/**
 * Convierte una respuesta de Valhalla en un plan de navegación con textos en
 * español, salidas de rotonda resueltas y distancias acumuladas.
 */
export function buildRoutePlan(
  trip: ValhallaTrip,
  options: BuildRouteOptions,
): RoutePlan | null {
  if (!trip?.legs?.length) return null;

  const shape: LatLng[] = [];
  const steps: RouteStep[] = [];
  const distanceFactor = trip.units === "miles" ? 1609.344 : 1000;

  for (const leg of trip.legs) {
    const legShape = decodePolyline(leg.shape, 6);
    if (legShape.length === 0) continue;

    const previousLength = shape.length;
    let legBase = previousLength;

    if (previousLength > 0) {
      const previous = shape[previousLength - 1];
      const first = legShape[0];
      if (haversine(previous, first) < 3) {
        legBase = previousLength - 1;
        shape.push(...legShape.slice(1));
      } else {
        shape.push(...legShape);
      }
    } else {
      shape.push(...legShape);
      legBase = 0;
    }

    for (const maneuver of leg.maneuvers) {
      if (maneuver.type === 0) continue;
      const step = buildStep(maneuver, legBase, shape, distanceFactor);
      if (step) steps.push(step);
    }
  }

  if (shape.length < 2 || steps.length === 0) return null;

  const metrics = buildRouteMetrics(shape);

  for (const step of steps) {
    step.beginAlongMeters = Math.min(
      metrics.total,
      Math.max(0, metrics.cumulative[step.beginShapeIndex] ?? 0),
    );
    step.endAlongMeters = Math.min(
      metrics.total,
      Math.max(0, metrics.cumulative[step.endShapeIndex] ?? 0),
    );
  }

  // La llegada siempre debe quedar al final de la geometría.
  const lastStep = steps[steps.length - 1];
  if (lastStep.kind === "arrive") {
    lastStep.beginAlongMeters = metrics.total;
    lastStep.endAlongMeters = metrics.total;
    lastStep.beginShapeIndex = shape.length - 1;
    lastStep.endShapeIndex = shape.length - 1;
    lastStep.location = shape[shape.length - 1];
  }

  // Resolver la calle de salida de cada rotonda usando la maniobra siguiente
  // o el texto "hacia ..." que ya entrega Valhalla.
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];

    if (step.kind === "roundabout") {
      const roundaboutName = step.streetName;
      const fromInstruction = extractTargetStreet(step.instruction);

      // Valhalla a veces repite el nombre de la rotonda en "hacia ...". En ese
      // caso la calle útil es la de la maniobra que sigue a la salida (27).
      let exitIndex = i + 1;
      while (exitIndex < steps.length && steps[exitIndex].kind === "roundabout-exit") {
        exitIndex += 1;
      }
      const afterExit = steps[exitIndex];
      const exitStreet = afterExit && afterExit.kind !== "arrive" ? afterExit.streetName : "";

      step.streetName =
        fromInstruction && fromInstruction !== roundaboutName
          ? fromInstruction
          : exitStreet || fromInstruction || roundaboutName;
      step.roundaboutExit = step.roundaboutExit ?? steps[i + 1]?.roundaboutExit ?? 1;
    }

    if (step.kind === "roundabout-exit") {
      const previous = steps[i - 1];
      if (previous?.kind === "roundabout") {
        step.roundaboutExit = previous.roundaboutExit;
        step.streetName = previous.streetName;
      }
    }
  }

  for (const step of steps) {
    if (step.kind === "arrive") {
      step.streetName = options.destinationLabel;
    }
    step.action = actionForStep(step.kind, step.streetName, step.roundaboutExit);
    step.voiceInstruction = voiceActionForStep(
      step.kind,
      step.streetName,
      step.roundaboutExit,
    );
    step.shortInstruction = step.streetName
      ? `${step.action} · ${step.streetName}`
      : step.action;
  }

  const summaryLength = trip.summary?.length;
  const summarizedDistance = Number.isFinite(summaryLength)
    ? Math.max(0, (summaryLength as number) * distanceFactor)
    : 0;
  const distanceMeters = summarizedDistance > 0 ? summarizedDistance : metrics.total;

  const summaryTime = trip.summary?.time;
  const durationSeconds = Number.isFinite(summaryTime)
    ? Math.max(0, summaryTime as number)
    : steps.reduce((sum, step) => sum + step.durationSeconds, 0);

  const fallbackId = hashString(
    `${options.mode}|${options.origin.lat}|${options.origin.lng}|${options.destination.lat}|${options.destination.lng}|${distanceMeters.toFixed(0)}`,
  );

  return {
    id: options.id || fallbackId,
    mode: options.mode,
    shape,
    steps,
    distanceMeters,
    durationSeconds,
    origin: options.origin,
    destination: options.destination,
    destinationLabel: options.destinationLabel,
    label: options.label,
    isPrimary: options.isPrimary,
    createdAt: Date.now(),
    warnings: {
      hasToll: trip.summary?.has_toll,
      hasHighway: trip.summary?.has_highway,
      hasFerry: trip.summary?.has_ferry,
    },
  };
}

function buildStep(
  maneuver: ValhallaManeuver,
  legBase: number,
  shape: LatLng[],
  distanceFactor: number,
): RouteStep | null {
  const kind = kindFromValhallaType(maneuver.type);
  const beginShapeIndex = clampIndex(legBase + maneuver.begin_shape_index, shape.length);
  const endShapeIndex = clampIndex(legBase + maneuver.end_shape_index, shape.length);
  const location = shape[beginShapeIndex];
  if (!location) return null;

  const instruction = (maneuver.instruction ?? "").trim();
  let streetName =
    joinStreetNames(maneuver.street_names) || extractTargetStreet(instruction);

  const roundaboutExit =
    maneuver.type === 26
      ? (maneuver.roundabout_exit_count ??
        parseRoundaboutExit(instruction) ??
        1)
      : maneuver.type === 27
        ? maneuver.roundabout_exit_count
        : undefined;

  if (kind === "roundabout" && !streetName) {
    streetName = "";
  }

  const durationSeconds = Number.isFinite(maneuver.time) ? maneuver.time : 0;
  const distanceMeters = Number.isFinite(maneuver.length)
    ? Math.max(0, maneuver.length * distanceFactor)
    : 0;

  return {
    id: `${maneuver.type}-${beginShapeIndex}-${legBase}-${maneuver.bearing_after ?? 0}`,
    kind,
    valhallaType: maneuver.type,
    instruction,
    action: "",
    shortInstruction: "",
    voiceInstruction: "",
    streetName,
    distanceMeters,
    durationSeconds,
    beginShapeIndex,
    endShapeIndex,
    beginAlongMeters: 0,
    endAlongMeters: 0,
    location,
    roundaboutExit,
    bearingBefore: maneuver.bearing_before,
    bearingAfter: maneuver.bearing_after,
    travelMode: maneuver.travel_mode,
  };
}

function clampIndex(index: number, length: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(length - 1, Math.round(index)));
}
