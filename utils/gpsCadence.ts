/**
 * Cadencia adaptativa del GPS para ahorrar batería: con el vehículo en
 * movimiento se pide la máxima frecuencia; cuando va muy lento o está
 * parado se admite una posición guardada más antigua (`maximumAge`), lo
 * que permite al sistema espaciar los fixes sin perder precisión cuando
 * vuelve a moverse (la salida del modo eco es inmediata al acelerar).
 */

export type GpsCadence = "normal" | "slow" | "stopped";

/** Velocidad (m/s) por debajo de la cual se considera «muy lento» (~8 km/h). */
export const GPS_SLOW_SPEED_MPS = 2.5;
/** Velocidad (m/s) por debajo de la cual se considera «parado» (~3 km/h). */
export const GPS_STOPPED_SPEED_MPS = 0.8;
/** Velocidad (m/s) a partir de la cual se vuelve a la cadencia normal. */
export const GPS_EXIT_SPEED_MPS = 3.0;
/** Tiempo a velocidad lenta antes de espaciar los fixes. */
export const GPS_SLOW_DWELL_MS = 5_000;
/** Tiempo parado antes de espaciar al máximo los fixes. */
export const GPS_STOPPED_DWELL_MS = 10_000;

const MAX_AGE_MS: Record<GpsCadence, number> = {
  normal: 1_000,
  slow: 4_000,
  stopped: 10_000,
};

export interface GpsCadenceState {
  cadence: GpsCadence;
  /** Marca temporal desde la que la velocidad es lenta; null si no lo es. */
  slowSince: number | null;
  /** Marca temporal desde la que la velocidad es de parado; null si no. */
  stoppedSince: number | null;
}

export function createGpsCadenceState(): GpsCadenceState {
  return { cadence: "normal", slowSince: null, stoppedSince: null };
}

export interface GpsCadenceStep {
  state: GpsCadenceState;
  /** true si la cadencia cambia y hay que recrear el watchPosition. */
  changed: boolean;
}

/**
 * Avanza la máquina de estados con una nueva muestra de velocidad.
 * La entrada a modos eco exige velocidad sostenida (evita parpadeos en
 * semáforos); la salida a «normal» es inmediata al superar
 * GPS_EXIT_SPEED_MPS. Entre GPS_SLOW_SPEED_MPS y GPS_EXIT_SPEED_MPS se
 * conserva la cadencia actual (histéresis).
 */
export function nextGpsCadence(
  state: GpsCadenceState,
  speedMps: number,
  now: number,
): GpsCadenceStep {
  const slowSince =
    speedMps < GPS_SLOW_SPEED_MPS ? (state.slowSince ?? now) : null;
  const stoppedSince =
    speedMps < GPS_STOPPED_SPEED_MPS ? (state.stoppedSince ?? now) : null;

  let target = state.cadence;
  if (speedMps >= GPS_EXIT_SPEED_MPS) {
    target = "normal";
  } else if (
    stoppedSince != null &&
    now - stoppedSince >= GPS_STOPPED_DWELL_MS
  ) {
    target = "stopped";
  } else if (slowSince != null && now - slowSince >= GPS_SLOW_DWELL_MS) {
    target = "slow";
  }

  const changed = target !== state.cadence;
  return {
    state: { cadence: target, slowSince, stoppedSince },
    changed,
  };
}

/** Opciones de `watchPosition` para cada cadencia (siempre alta precisión). */
export function gpsWatchOptions(cadence: GpsCadence): PositionOptions {
  return {
    enableHighAccuracy: true,
    maximumAge: MAX_AGE_MS[cadence],
    timeout: 20_000,
  };
}
