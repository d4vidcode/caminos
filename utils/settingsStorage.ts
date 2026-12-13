import type { AppSettings, MapStyleId } from "@/types/settings";
import { DEFAULT_SETTINGS, MAP_STYLES } from "@/types/settings";

const STORAGE_KEY = "caminos:settings";

const MAP_STYLE_IDS = new Set<string>(MAP_STYLES.map((style) => style.id));
const TRAVEL_MODES = new Set(["auto", "motorcycle", "pedestrian"]);
const LANGUAGES = new Set(["es-ES", "es-MX", "es-419"]);

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readNumber(
  source: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = source[key];
  return typeof raw === "number" && Number.isFinite(raw)
    ? clamp(raw, min, max)
    : fallback;
}

function readBoolean(
  source: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const raw = source[key];
  return typeof raw === "boolean" ? raw : fallback;
}

/**
 * Carga los ajustes guardados descartando valores desconocidos. Si el usuario
 * tenía guardado un estilo de mapa que ya no existe, se usa el de por defecto en
 * lugar de dejar el mapa en blanco.
 */
export async function loadSettings(): Promise<Partial<AppSettings> | null> {
  if (!isBrowser()) return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;

    const valid: Partial<AppSettings> = {};

    if (typeof parsed.mapStyle === "string") {
      // "tresd" era el id del mapa 3D anterior y "gta6-leonida" se retiró
      // (MapLibre no funcionaba en el dispositivo): ambos migran al oscuro.
      const mapStyle =
        parsed.mapStyle === "tresd" || parsed.mapStyle === "gta6-leonida"
          ? "esri-dark"
          : parsed.mapStyle;
      if (MAP_STYLE_IDS.has(mapStyle)) {
        valid.mapStyle = mapStyle as MapStyleId;
      }
    }

    if (isRecord(parsed.voice)) {
      const storedVoice = parsed.voice;
      const fallback = DEFAULT_SETTINGS.voice;
      const language =
        typeof storedVoice.language === "string" &&
        LANGUAGES.has(storedVoice.language)
          ? (storedVoice.language as AppSettings["voice"]["language"])
          : fallback.language;

      valid.voice = {
        enabled: readBoolean(storedVoice, "enabled", fallback.enabled),
        rate: readNumber(storedVoice, "rate", fallback.rate, 0.5, 1.5),
        pitch: readNumber(storedVoice, "pitch", fallback.pitch, 0.5, 2),
        volume: readNumber(storedVoice, "volume", fallback.volume, 0, 1),
        language,
        voiceURI:
          typeof storedVoice.voiceURI === "string" &&
          storedVoice.voiceURI.length > 0
            ? storedVoice.voiceURI
            : null,
      };
    }

    if (
      typeof parsed.travelMode === "string" &&
      TRAVEL_MODES.has(parsed.travelMode)
    ) {
      valid.travelMode = parsed.travelMode as AppSettings["travelMode"];
    }

    if (parsed.units === "metric" || parsed.units === "imperial") {
      valid.units = parsed.units;
    }

    valid.autoRecalc = readBoolean(
      parsed,
      "autoRecalc",
      DEFAULT_SETTINGS.autoRecalc,
    );
    valid.avoidTolls = readBoolean(
      parsed,
      "avoidTolls",
      DEFAULT_SETTINGS.avoidTolls,
    );
    valid.avoidHighways = readBoolean(
      parsed,
      "avoidHighways",
      DEFAULT_SETTINGS.avoidHighways,
    );
    valid.avoidFerries = readBoolean(
      parsed,
      "avoidFerries",
      DEFAULT_SETTINGS.avoidFerries,
    );
    valid.recalcThresholdMeters = Math.round(
      readNumber(
        parsed,
        "recalcThresholdMeters",
        DEFAULT_SETTINGS.recalcThresholdMeters,
        10,
        100,
      ) / 5,
    ) * 5;
    valid.recalcThresholdDurationMs = Math.round(
      readNumber(
        parsed,
        "recalcThresholdDurationMs",
        DEFAULT_SETTINGS.recalcThresholdDurationMs,
        1000,
        10000,
      ) / 500,
    ) * 500;

    valid.showNextCue = readBoolean(
      parsed,
      "showNextCue",
      DEFAULT_SETTINGS.showNextCue,
    );
    valid.zoomOnManeuver = readBoolean(
      parsed,
      "zoomOnManeuver",
      DEFAULT_SETTINGS.zoomOnManeuver,
    );
    valid.keepScreenOn = readBoolean(
      parsed,
      "keepScreenOn",
      DEFAULT_SETTINGS.keepScreenOn,
    );
    valid.reduceMotion = readBoolean(
      parsed,
      "reduceMotion",
      DEFAULT_SETTINGS.reduceMotion,
    );
    valid.highContrast = readBoolean(
      parsed,
      "highContrast",
      DEFAULT_SETTINGS.highContrast,
    );
    valid.largeText = readBoolean(
      parsed,
      "largeText",
      DEFAULT_SETTINGS.largeText,
    );

    return valid;
  } catch {
    return null;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors (private mode, quota exceeded, etc.)
  }
}

export async function clearSettings(): Promise<void> {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
