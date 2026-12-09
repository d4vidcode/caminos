let audioContext: AudioContext | null = null;
let primed = false;

type AudioContextConstructor = new () => AudioContext;

function getConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const withWebkit = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return window.AudioContext ?? withWebkit.webkitAudioContext ?? null;
}

/**
 * Debe llamarse dentro de un gesto del usuario (botón Iniciar). Desbloquea
 * el audio en iOS/Android y permite el tono de aviso.
 */
export async function primeAudio(): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const Constructor = getConstructor();
    if (!Constructor) return false;

    if (!audioContext) {
      audioContext = new Constructor();
    }

    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }

    primed = audioContext.state === "running";
    return primed;
  } catch {
    return false;
  }
}

export function audioPrimed(): boolean {
  return primed;
}

/**
 * Dos notas cortas (~0,25 s) para despertar altavoces Bluetooth antes del TTS.
 * No usa archivos de audio.
 */
export function playWakeTone(): void {
  if (typeof window === "undefined") return;

  try {
    if (!audioContext) {
      const Constructor = getConstructor();
      if (!Constructor) return;
      audioContext = new Constructor();
    }

    if (audioContext.state === "suspended") {
      void audioContext.resume();
    }

    const now = audioContext.currentTime + 0.02;
    const notes = [
      { frequency: 880, offset: 0 },
      { frequency: 1318.5, offset: 0.115 },
    ];

    for (const note of notes) {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = now + note.offset;

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note.frequency, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.085);

      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.1);
    }
  } catch {
    // Audio no disponible: la voz sigue funcionando.
  }
}
