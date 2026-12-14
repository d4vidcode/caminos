import { describe, expect, it, vi } from "vitest";
import type { AppSettings } from "@/types/settings";
import { DEFAULT_SETTINGS } from "@/types/settings";
import {
  clearSettings,
  loadSettings,
  saveSettings,
} from "@/utils/settingsStorage";

const ls = () => window.localStorage;

function seed(raw: unknown): void {
  ls().setItem(
    "caminos:settings",
    typeof raw === "string" ? raw : JSON.stringify(raw),
  );
}

describe("loadSettings: ausencia y corrupción", () => {
  it("devuelve null si no hay ajustes guardados", async () => {
    expect(await loadSettings()).toBeNull();
  });

  it("devuelve null ante JSON corrupto", async () => {
    seed("{esto-no-es-json");
    expect(await loadSettings()).toBeNull();
  });

  it("devuelve null si el JSON no es un objeto", async () => {
    seed("[1,2,3]");
    expect(await loadSettings()).toBeNull();
    seed('"texto"');
    expect(await loadSettings()).toBeNull();
    seed("42");
    expect(await loadSettings()).toBeNull();
    seed("null");
    expect(await loadSettings()).toBeNull();
  });

  it("un objeto vacío rellena los valores por defecto acotados", async () => {
    seed({});
    const loaded = await loadSettings();
    expect(loaded).toMatchObject({
      autoRecalc: DEFAULT_SETTINGS.autoRecalc,
      avoidTolls: DEFAULT_SETTINGS.avoidTolls,
      avoidHighways: DEFAULT_SETTINGS.avoidHighways,
      avoidFerries: DEFAULT_SETTINGS.avoidFerries,
      recalcThresholdMeters: DEFAULT_SETTINGS.recalcThresholdMeters,
      recalcThresholdDurationMs: DEFAULT_SETTINGS.recalcThresholdDurationMs,
      showNextCue: DEFAULT_SETTINGS.showNextCue,
      zoomOnManeuver: DEFAULT_SETTINGS.zoomOnManeuver,
      keepScreenOn: DEFAULT_SETTINGS.keepScreenOn,
      reduceMotion: DEFAULT_SETTINGS.reduceMotion,
      highContrast: DEFAULT_SETTINGS.highContrast,
      largeText: DEFAULT_SETTINGS.largeText,
    });
    // Sin clave guardada, estos quedan sin definir: los pone el reducer
    // con DEFAULT_SETTINGS al hidratar.
    expect(loaded?.mapStyle).toBeUndefined();
    expect(loaded?.travelMode).toBeUndefined();
    expect(loaded?.units).toBeUndefined();
    expect(loaded?.voice).toBeUndefined();
  });
});

describe("loadSettings: migración de estilos retirados", () => {
  it('migra "tresd" y "gta6-leonida" a "esri-dark"', async () => {
    seed({ mapStyle: "tresd" });
    expect((await loadSettings())?.mapStyle).toBe("esri-dark");

    seed({ mapStyle: "gta6-leonida" });
    expect((await loadSettings())?.mapStyle).toBe("esri-dark");
  });

  it("descarta estilos desconocidos y conserva los válidos", async () => {
    seed({ mapStyle: "mapa-que-no-existe" });
    expect((await loadSettings())?.mapStyle).toBeUndefined();

    seed({ mapStyle: "neon-violet" });
    expect((await loadSettings())?.mapStyle).toBe("neon-violet");

    seed({ mapStyle: "inter-satellite" });
    expect((await loadSettings())?.mapStyle).toBe("inter-satellite");

    seed({ mapStyle: 42 });
    expect((await loadSettings())?.mapStyle).toBeUndefined();
  });
});

describe("loadSettings: booleanos con tipos incorrectos", () => {
  it("usa el valor por defecto si no es un booleano", async () => {
    seed({
      autoRecalc: "sí",
      avoidTolls: 1,
      keepScreenOn: null,
      largeText: true,
      highContrast: false,
    });
    const loaded = await loadSettings();
    expect(loaded?.autoRecalc).toBe(DEFAULT_SETTINGS.autoRecalc);
    expect(loaded?.avoidTolls).toBe(DEFAULT_SETTINGS.avoidTolls);
    expect(loaded?.keepScreenOn).toBe(DEFAULT_SETTINGS.keepScreenOn);
    expect(loaded?.largeText).toBe(true);
    expect(loaded?.highContrast).toBe(false);
  });
});

describe("loadSettings: umbrales con clamp y redondeo al paso", () => {
  it("limita recalcThresholdMeters a [10, 100] y redondea a múltiplos de 5", async () => {
    seed({ recalcThresholdMeters: 5 });
    expect((await loadSettings())?.recalcThresholdMeters).toBe(10);

    seed({ recalcThresholdMeters: 1000 });
    expect((await loadSettings())?.recalcThresholdMeters).toBe(100);

    seed({ recalcThresholdMeters: 43 });
    expect((await loadSettings())?.recalcThresholdMeters).toBe(45);

    seed({ recalcThresholdMeters: 42 });
    expect((await loadSettings())?.recalcThresholdMeters).toBe(40);

    seed({ recalcThresholdMeters: "40" });
    expect((await loadSettings())?.recalcThresholdMeters).toBe(
      DEFAULT_SETTINGS.recalcThresholdMeters,
    );
  });

  it("limita recalcThresholdDurationMs a [1000, 10000] y redondea a 500", async () => {
    seed({ recalcThresholdDurationMs: 100 });
    expect((await loadSettings())?.recalcThresholdDurationMs).toBe(1000);

    seed({ recalcThresholdDurationMs: 99999 });
    expect((await loadSettings())?.recalcThresholdDurationMs).toBe(10000);

    seed({ recalcThresholdDurationMs: 4300 });
    expect((await loadSettings())?.recalcThresholdDurationMs).toBe(4500);

    seed({ recalcThresholdDurationMs: "4000" });
    expect((await loadSettings())?.recalcThresholdDurationMs).toBe(
      DEFAULT_SETTINGS.recalcThresholdDurationMs,
    );
  });
});

describe("loadSettings: voz", () => {
  it("conserva una voz válida completa, incluida la voz concreta", async () => {
    seed({
      voice: {
        enabled: false,
        rate: 1.2,
        pitch: 0.8,
        volume: 0.5,
        language: "es-MX",
        voiceURI: "com.example.voz",
      },
    });
    expect((await loadSettings())?.voice).toEqual({
      enabled: false,
      rate: 1.2,
      pitch: 0.8,
      volume: 0.5,
      language: "es-MX",
      voiceURI: "com.example.voz",
    });
  });

  it("limita rate/pitch/volume a su rango y descarta idiomas no soportados", async () => {
    seed({
      voice: {
        enabled: true,
        rate: 5,
        pitch: 0.1,
        volume: 2,
        language: "en-US",
        voiceURI: "",
      },
    });
    const voice = (await loadSettings())?.voice;
    expect(voice?.rate).toBe(1.5);
    expect(voice?.pitch).toBe(0.5);
    expect(voice?.volume).toBe(1);
    expect(voice?.language).toBe(DEFAULT_SETTINGS.voice.language);
    expect(voice?.voiceURI).toBeNull();

    seed({ voice: { volume: -1, voiceURI: 42 } });
    const clamped = (await loadSettings())?.voice;
    expect(clamped?.volume).toBe(0);
    expect(clamped?.voiceURI).toBeNull();
    expect(clamped?.rate).toBe(DEFAULT_SETTINGS.voice.rate);
  });

  it("sin objeto voice válido, no devuelve voz", async () => {
    seed({ voice: "voz-mala" });
    expect((await loadSettings())?.voice).toBeUndefined();
    seed({ voice: [1, 2] });
    expect((await loadSettings())?.voice).toBeUndefined();
  });
});

describe("loadSettings: travelMode y units", () => {
  it("conserva modos y unidades válidas y descarta el resto", async () => {
    seed({ travelMode: "motorcycle", units: "imperial" });
    const loaded = await loadSettings();
    expect(loaded?.travelMode).toBe("motorcycle");
    expect(loaded?.units).toBe("imperial");

    seed({ travelMode: "bicycle", units: "yards" });
    const invalid = await loadSettings();
    expect(invalid?.travelMode).toBeUndefined();
    expect(invalid?.units).toBeUndefined();
  });

  it("descarta claves desconocidas", async () => {
    seed({ claveInventada: true, otro: 123 });
    const loaded = await loadSettings();
    expect(loaded).not.toHaveProperty("claveInventada");
    expect(loaded).not.toHaveProperty("otro");
  });
});

describe("saveSettings / clearSettings", () => {
  it("guarda y vuelve a cargar los ajustes (roundtrip)", async () => {
    const custom: AppSettings = {
      ...DEFAULT_SETTINGS,
      mapStyle: "vice-city",
      travelMode: "pedestrian",
      units: "imperial",
      largeText: true,
      voice: {
        enabled: false,
        rate: 0.9,
        pitch: 1.1,
        volume: 0.75,
        language: "es-419",
        voiceURI: "com.example.otra-voz",
      },
    };
    await saveSettings(custom);

    const raw = ls().getItem("caminos:settings");
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw as string).mapStyle).toBe("vice-city");

    expect(await loadSettings()).toEqual(custom);

    await clearSettings();
    expect(ls().getItem("caminos:settings")).toBeNull();
    expect(await loadSettings()).toBeNull();
  });

  it("un fallo de cuota al guardar no lanza", async () => {
    vi.spyOn(ls(), "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    await expect(
      saveSettings(DEFAULT_SETTINGS),
    ).resolves.toBeUndefined();
  });
});
