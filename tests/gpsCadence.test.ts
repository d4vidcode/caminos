import { describe, expect, it } from "vitest";
import {
  createGpsCadenceState,
  gpsWatchOptions,
  GPS_EXIT_SPEED_MPS,
  GPS_SLOW_DWELL_MS,
  GPS_SLOW_SPEED_MPS,
  GPS_STOPPED_DWELL_MS,
  GPS_STOPPED_SPEED_MPS,
  nextGpsCadence,
  type GpsCadenceState,
} from "@/utils/gpsCadence";

/** Aplica una secuencia de muestras [velocidad, instante] y devuelve el estado. */
function feed(
  state: GpsCadenceState,
  samples: Array<[number, number]>,
): GpsCadenceState {
  let current = state;
  for (const [speed, now] of samples) {
    current = nextGpsCadence(current, speed, now).state;
  }
  return current;
}

describe("nextGpsCadence", () => {
  it("empieza en normal y no cambia con velocidades altas", () => {
    const start = createGpsCadenceState();
    expect(start.cadence).toBe("normal");

    const step = nextGpsCadence(start, 12, 1_000);
    expect(step.changed).toBe(false);
    expect(step.state.cadence).toBe("normal");
  });

  it("pasa a lento solo tras sostener velocidad baja el dwell completo", () => {
    const slow = GPS_SLOW_SPEED_MPS - 0.5;
    let state = createGpsCadenceState();
    state = feed(state, [[slow, 0]]);
    expect(state.cadence).toBe("normal");

    // Justo antes de cumplir el dwell sigue en normal.
    state = feed(state, [[slow, GPS_SLOW_DWELL_MS - 1]]);
    expect(state.cadence).toBe("normal");

    const step = nextGpsCadence(state, slow, GPS_SLOW_DWELL_MS);
    expect(step.state.cadence).toBe("slow");
    expect(step.changed).toBe(true);
  });

  it("pasa a parado tras el dwell de parado, pasando antes por lento", () => {
    const stopped = GPS_STOPPED_SPEED_MPS - 0.3;
    let state = feed(createGpsCadenceState(), [
      [stopped, 0],
      [stopped, GPS_SLOW_DWELL_MS],
    ]);
    expect(state.cadence).toBe("slow");

    state = feed(state, [[stopped, GPS_STOPPED_DWELL_MS - 1]]);
    expect(state.cadence).toBe("slow");

    state = feed(state, [[stopped, GPS_STOPPED_DWELL_MS]]);
    expect(state.cadence).toBe("stopped");
  });

  it("un acelerón reinicia los temporizadores de velocidad sostenida", () => {
    const slow = GPS_SLOW_SPEED_MPS - 0.5;
    let state = feed(createGpsCadenceState(), [
      [slow, 0],
      [slow, GPS_SLOW_DWELL_MS - 1_000],
      [8, GPS_SLOW_DWELL_MS],
    ]);
    expect(state.cadence).toBe("normal");
    expect(state.slowSince).toBeNull();

    // Hay que volver a sostener la velocidad baja desde cero.
    state = feed(state, [[slow, GPS_SLOW_DWELL_MS + 1_000]]);
    expect(state.cadence).toBe("normal");
    state = feed(state, [[slow, GPS_SLOW_DWELL_MS + 1_000 + GPS_SLOW_DWELL_MS]]);
    expect(state.cadence).toBe("slow");
  });

  it("sale a normal de inmediato al acelerar por encima del umbral de salida", () => {
    const stoppedState = feed(createGpsCadenceState(), [
      [0, 0],
      [0, GPS_STOPPED_DWELL_MS],
    ]);
    expect(stoppedState.cadence).toBe("stopped");

    const step = nextGpsCadence(stoppedState, GPS_EXIT_SPEED_MPS, GPS_STOPPED_DWELL_MS + 1);
    expect(step.state.cadence).toBe("normal");
    expect(step.changed).toBe(true);
  });

  it("en la banda de histéresis conserva la cadencia eco actual", () => {
    const inBand = (GPS_SLOW_SPEED_MPS + GPS_EXIT_SPEED_MPS) / 2;
    let state = feed(createGpsCadenceState(), [
      [0, 0],
      [0, GPS_STOPPED_DWELL_MS],
    ]);
    expect(state.cadence).toBe("stopped");

    // Rodar a ~10 km/h no sale del modo parado: sigue en la misma cadencia.
    state = feed(state, [[inBand, GPS_STOPPED_DWELL_MS + 30_000]]);
    expect(state.cadence).toBe("stopped");

    // Pero desde parado, rodar lento sostenido degrada a «slow», no a normal.
    state = feed(state, [
      [1.5, GPS_STOPPED_DWELL_MS + 31_000],
      [1.5, GPS_STOPPED_DWELL_MS + 31_000 + GPS_SLOW_DWELL_MS],
    ]);
    expect(state.cadence).toBe("slow");
  });

  it("no emite changed si la cadencia se mantiene", () => {
    let state = feed(createGpsCadenceState(), [
      [1, 0],
      [1, GPS_SLOW_DWELL_MS],
    ]);
    expect(state.cadence).toBe("slow");

    const step = nextGpsCadence(state, 1, GPS_SLOW_DWELL_MS + 1_000);
    expect(step.changed).toBe(false);
    state = step.state;
    expect(state.slowSince).toBe(0);
  });
});

describe("gpsWatchOptions", () => {
  it("espacia la edad máxima aceptada según la cadencia", () => {
    expect(gpsWatchOptions("normal").maximumAge).toBe(1_000);
    expect(gpsWatchOptions("slow").maximumAge).toBe(4_000);
    expect(gpsWatchOptions("stopped").maximumAge).toBe(10_000);
  });

  it("mantiene siempre alta precisión y timeout", () => {
    for (const cadence of ["normal", "slow", "stopped"] as const) {
      const options = gpsWatchOptions(cadence);
      expect(options.enableHighAccuracy).toBe(true);
      expect(options.timeout).toBe(20_000);
    }
  });
});
