import type { VoiceSettings } from "@/types/settings";
import { DEFAULT_SETTINGS } from "@/types/settings";

let initialized = false;
let preferredVoice: SpeechSynthesisVoice | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let config: VoiceSettings = { ...DEFAULT_SETTINGS.voice };

function getSynth(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return null;
  }
  return window.speechSynthesis;
}

function normalizeLang(lang: string): string {
  return lang.toLowerCase().replace("_", "-");
}

function scoreVoice(voice: SpeechSynthesisVoice): number {
  const lang = normalizeLang(voice.lang);
  const desired = normalizeLang(config.language);
  let score = 0;

  if (lang === desired) score += 8;
  else if (lang.startsWith("es")) score += 3;
  else return -1;

  // A igualdad de idioma, preferimos voces locales y de buena calidad.
  if (voice.localService) score += 2;
  if (/google/i.test(voice.name)) score += 1;
  if (/m[oó]nica|paulina|helena|sabina/i.test(voice.name)) score += 1;

  if (desired === "es-419" && lang.startsWith("es-4")) score += 2;
  if (desired === "es-mx" && lang.startsWith("es-mx")) score += 2;

  return score;
}

function loadVoices(): void {
  const synth = getSynth();
  if (!synth) return;

  cachedVoices = synth.getVoices();
  let bestScore = -1;
  preferredVoice = null;

  for (const voice of cachedVoices) {
    const score = scoreVoice(voice);
    if (score > bestScore) {
      bestScore = score;
      preferredVoice = voice;
    }
  }
}

/**
 * Aplica la configuración de voz. Se llama desde SettingsProvider cada vez que
 * cambia cualquier ajuste de voz para que todas las llamadas a speak() usen los
 * valores elegidos por el usuario.
 */
export function configureSpeech(next: Partial<VoiceSettings>): void {
  const previousLanguage = config.language;
  const previousEnabled = config.enabled;
  config = { ...config, ...next };

  if (!config.enabled && previousEnabled) {
    stopSpeech();
  }

  if (initialized && config.language !== previousLanguage) {
    loadVoices();
  }
}

export function speechEnabled(): boolean {
  return config.enabled;
}

export function primeSpeech(): void {
  const synth = getSynth();
  if (!synth) return;

  try {
    synth.resume();
  } catch {
    // Algunos navegadores antiguos no implementan resume.
  }

  if (initialized) return;
  initialized = true;
  loadVoices();

  if (typeof synth.addEventListener === "function") {
    synth.addEventListener("voiceschanged", loadVoices);
  } else {
    synth.onvoiceschanged = loadVoices;
  }

  // En Android la lista de voces llega de forma asíncrona.
  window.setTimeout(loadVoices, 250);
  window.setTimeout(loadVoices, 1_200);
}

export function speechSupported(): boolean {
  return getSynth() !== null;
}

export interface SpeakOptions {
  interrupt?: boolean;
  rate?: number;
  pitch?: number;
  volume?: number;
  /** Permite probar la voz aunque el usuario la tenga silenciada. */
  force?: boolean;
}

export function speak(text: string, options: SpeakOptions = {}): void {
  if (!config.enabled && !options.force) return;

  const synth = getSynth();
  const clean = text.replace(/\s+/g, " ").trim();
  if (!synth || !clean) return;

  primeSpeech();

  try {
    if (options.interrupt !== false && (synth.speaking || synth.pending)) {
      synth.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = preferredVoice?.lang ?? config.language;
    utterance.voice = preferredVoice ?? null;
    utterance.rate = Math.max(
      0.5,
      Math.min(1.5, options.rate ?? config.rate),
    );
    utterance.pitch = Math.max(
      0.5,
      Math.min(2, options.pitch ?? config.pitch),
    );
    utterance.volume = Math.max(0, Math.min(1, options.volume ?? config.volume));

    // Evita que un error de la cola de voz detenga la app.
    utterance.onerror = () => undefined;

    synth.speak(utterance);
  } catch {
    // La navegación visual continúa aunque el TTS falle.
  }
}

export function stopSpeech(): void {
  const synth = getSynth();
  if (!synth) return;
  try {
    synth.cancel();
  } catch {
    // Ignorar.
  }
}
