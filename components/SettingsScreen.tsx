"use client";

import { useEffect, useState } from "react";

import { useSettings } from "@/contexts/SettingsContext";
import { OfflineZones } from "@/components/OfflineZones";
import { TransportPicker } from "@/components/TransportPicker";
import { testWakeLock, useWakeLock } from "@/hooks/useWakeLock";
import {
  listVoiceOptions,
  onVoicesChanged,
  primeSpeech,
  speak,
  type VoiceOption,
} from "@/services/speech";
import { mapStylePreviewUrl } from "@/types/settings";
import { formatDistance } from "@/utils/format";
import {
  CarIcon,
  CloseIcon,
  GearIcon,
  MuteIcon,
  PaletteIcon,
  PinIcon,
  RouteIcon,
  VolumeIcon,
  WalkIcon,
} from "@/components/icons";

interface SettingsScreenProps {
  onClose: () => void;
  online: boolean;
  currentDistance?: number;
  currentDuration?: number;
  /** "overlay" = fixed full-screen (mobile + nav). "panel" = fills its grid cell on desktop. */
  variant?: "overlay" | "panel";
}

export function SettingsScreen({
  onClose,
  online,
  currentDistance,
  currentDuration,
  variant = "overlay",
}: SettingsScreenProps) {
  const {
    settings,
    availableStyles,
    setMapStyle,
    setTravelMode,
    setVoice,
    setUnits,
    setBoolean,
    setNumber,
    reset,
    ready,
  } = useSettings();

  const [activeTab, setActiveTab] = useState<"map" | "voice" | "navigation" | "display" | "about">("map");
  const { supported: wakeLockSupported } = useWakeLock(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [voiceOptions, setVoiceOptions] = useState<VoiceOption[]>([]);
  const [wakeTesting, setWakeTesting] = useState(false);
  const [wakeTest, setWakeTest] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleTestWakeLock = async () => {
    setWakeTesting(true);
    setWakeTest(null);
    const result = await testWakeLock();
    setWakeTest(result);
    setWakeTesting(false);
  };

  // La lista de voces TTS llega de forma asíncrona: se pide al abrir la
  // pestaña de voz y se refresca cuando el dispositivo las publica.
  useEffect(() => {
    if (activeTab !== "voice") return;
    primeSpeech();
    const refresh = () => setVoiceOptions(listVoiceOptions());
    refresh();
    const unsubscribe = onVoicesChanged(refresh);
    const retry = window.setTimeout(refresh, 800);
    return () => {
      unsubscribe();
      window.clearTimeout(retry);
    };
  }, [activeTab]);

  const spanishVoices = voiceOptions.filter((voice) =>
    voice.lang.toLowerCase().startsWith("es"),
  );
  const localVoices = spanishVoices.filter((voice) => voice.localService);
  const networkVoices = spanishVoices.filter((voice) => !voice.localService);
  const storedVoiceURI = settings.voice.voiceURI;
  const selectedVoice = storedVoiceURI
    ? voiceOptions.find((voice) => voice.voiceURI === storedVoiceURI)
    : undefined;
  const storedVoiceMissing =
    storedVoiceURI != null &&
    !voiceOptions.some((voice) => voice.voiceURI === storedVoiceURI);

  const tabs = [
    { id: "map", label: "Mapa", icon: RouteIcon },
    { id: "voice", label: "Voz", icon: VolumeIcon },
    { id: "navigation", label: "Navegación", icon: CarIcon },
    { id: "display", label: "Pantalla", icon: PaletteIcon },
    { id: "about", label: "Acerca de", icon: GearIcon },
  ] as const;

  const currentStyle = availableStyles.find((s) => s.id === settings.mapStyle) ?? availableStyles[0];

  const testVoice = () => {
    setTestingVoice(true);
    speak("Esta es una prueba de la voz de navegación.", {
      force: true,
      rate: settings.voice.rate,
      pitch: settings.voice.pitch,
      volume: settings.voice.volume,
    });
    window.setTimeout(() => setTestingVoice(false), 1_600);
  };

  const handleSliderChange = (
    key: "rate" | "pitch" | "volume",
    value: number,
  ) => setVoice({ [key]: value });

  const handleRecalcDistanceChange = (value: number) =>
    setNumber("recalcThresholdMeters", value);

  const handleRecalcDurationChange = (value: number) =>
    setNumber("recalcThresholdDurationMs", value);

  const styleOptions = availableStyles.map((style) => ({
    ...style,
    selected: style.id === settings.mapStyle,
  }));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      className={
        variant === "panel"
          ? "fixed inset-x-0 top-0 z-50 flex h-dvh flex-col bg-ink-900 text-white lg:relative lg:inset-auto lg:z-auto lg:h-full lg:max-h-full"
          : "fixed inset-x-0 top-0 z-50 flex h-dvh flex-col bg-ink-900 text-white"
      }
    >
      <header className="relative z-10 shrink-0 border-b border-ink-line bg-ink-900/95 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
        <h1 id="settings-title" className="text-xl font-black tracking-tight text-white">
          Configuración
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar configuración"
          className="relative z-20 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-ink-line bg-ink-850 text-white transition-colors hover:bg-ink-800 active:scale-95"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
        </div>
      </header>

      <div className="flex shrink-0 justify-center overflow-x-auto border-b border-ink-line bg-ink-900/80 px-2 py-2">
        <div className="flex w-full max-w-3xl gap-1">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                activeTab === id
                  ? "bg-neon/15 text-neon border border-neon/30"
                  : "text-muted hover:text-white hover:bg-white/[0.04]"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 [&>div]:mx-auto [&>div]:w-full [&>div]:max-w-3xl">
          {activeTab === "map" ? (
            <div className="space-y-4 animate-fade-up">
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold text-white">Estilo del mapa</h2>
                  <p className="text-sm text-muted">
                    Elige el aspecto visual del mapa. Los estilos oscuros ahorran batería en pantallas OLED.
                  </p>
                </section>

                <div className="grid grid-cols-2 gap-3 min-[620px]:grid-cols-3 min-[960px]:grid-cols-4">
                  {styleOptions.map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setMapStyle(style.id)}
                      className={`relative group flex flex-col items-center gap-2 rounded-2xl border p-3 transition-all ${
                        style.selected
                          ? "border-neon bg-neon/[0.08] shadow-neon"
                          : "border-ink-line bg-ink-850 hover:border-white/25 hover:bg-ink-800"
                      }`}
                    >
                      <div
                        className="relative h-20 w-full overflow-hidden rounded-xl border border-ink-line"
                        style={{ backgroundColor: style.previewColor }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={mapStylePreviewUrl(style)}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          className="h-full w-full object-cover"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                        />
                        {style.selected && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                            <span className="text-2xl font-black text-neon">✓</span>
                          </div>
                        )}
                      </div>
                      <div className="w-full text-left">
                        <p className="font-bold text-white truncate">{style.name}</p>
                        <p className="text-[11px] text-muted truncate">{style.description}</p>
                      </div>
                    </button>
                  ))}
                </div>

                <section className="space-y-3 pt-2 border-t border-ink-line/50">
                  <h2 className="text-lg font-extrabold text-white">Estilo actual</h2>
                  <div className="flex items-center gap-3 rounded-xl border border-ink-line bg-ink-850 p-3">
                    <div
                      className="h-12 w-12 shrink-0 rounded-xl"
                      style={{ backgroundColor: currentStyle.previewColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-white">{currentStyle.name}</p>
                      <p className="text-sm text-muted">{currentStyle.attribution}</p>
                    </div>
                  </div>
                </section>

                <OfflineZones />
              </div>
          ) : null}

          {activeTab === "voice" ? (
            <div className="space-y-4 animate-fade-up">
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold text-white">Configuración de voz</h2>
                  <p className="text-sm text-muted">
                    Ajusta cómo suenan las indicaciones de navegación. La voz usa la API nativa del navegador (Web Speech API).
                  </p>
                </section>

                <label className="flex items-center justify-between gap-3 rounded-2xl border border-ink-line bg-ink-850 p-4 cursor-pointer">
                  <div className="min-w-0">
                    <p className="font-medium text-white">Indicaciones por voz</p>
                    <p className="text-sm text-muted">
                      Anuncia las maniobras mientras navegas
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.voice.enabled}
                    onChange={(e) => setVoice({ enabled: e.target.checked })}
                    className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                    aria-label="Indicaciones por voz"
                  />
                </label>

                <section className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-white">Velocidad</span>
                      <span className="text-sm font-mono text-neon">{settings.voice.rate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="1.5"
                      step="0.01"
                      value={settings.voice.rate}
                      onChange={(e) => handleSliderChange("rate", Number(e.target.value))}
                      className="w-full h-2 appearance-none bg-ink-line rounded-full accent-neon"
                      aria-label="Velocidad de la voz"
                    />
                    <div className="flex justify-between text-[10px] text-muted">
                      <span>Lenta (0.5x)</span>
                      <span>Normal (1x)</span>
                      <span>Rápida (1.5x)</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-white">Tono</span>
                      <span className="text-sm font-mono text-neon">{settings.voice.pitch.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.01"
                      value={settings.voice.pitch}
                      onChange={(e) => handleSliderChange("pitch", Number(e.target.value))}
                      className="w-full h-2 appearance-none bg-ink-line rounded-full accent-neon"
                      aria-label="Tono de la voz"
                    />
                    <div className="flex justify-between text-[10px] text-muted">
                      <span>Grave (0.5)</span>
                      <span>Normal (1)</span>
                      <span>Agudo (2)</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-white">Volumen</span>
                      <span className="text-sm font-mono text-neon">{Math.round(settings.voice.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={settings.voice.volume}
                      onChange={(e) => handleSliderChange("volume", Number(e.target.value))}
                      className="w-full h-2 appearance-none bg-ink-line rounded-full accent-neon"
                      aria-label="Volumen de la voz"
                    />
                    <div className="flex justify-between text-[10px] text-muted">
                      <span>
                        <MuteIcon className="inline h-3 w-3" /> Silencio
                      </span>
                      <span>
                        <VolumeIcon className="inline h-3 w-3" /> Máximo
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-center justify-between font-medium text-white">
                      <span>Idioma de la voz</span>
                      <select
                        value={settings.voice.language}
                        onChange={(e) =>
                          setVoice({ language: e.target.value as "es-ES" | "es-MX" | "es-419" })
                        }
                        className="min-h-[44px] rounded-xl border border-ink-line bg-ink-850 px-3 py-2 text-sm font-medium text-white focus:border-neon focus:outline-none"
                      >
                        <option value="es-ES">Español (España)</option>
                        <option value="es-MX">Español (México)</option>
                        <option value="es-419">Español (Latinoamérica)</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="voice-concrete"
                      className="block font-medium text-white"
                    >
                      Voz concreta
                    </label>
                    <select
                      id="voice-concrete"
                      value={settings.voice.voiceURI ?? ""}
                      onChange={(e) =>
                        setVoice({
                          voiceURI: e.target.value || null,
                        })
                      }
                      className="min-h-[44px] w-full rounded-xl border border-ink-line bg-ink-850 px-3 py-2 text-sm font-medium text-white focus:border-neon focus:outline-none"
                    >
                      <option value="">Automática (recomendada)</option>
                      {storedVoiceMissing && storedVoiceURI ? (
                        <option value={storedVoiceURI}>
                          {storedVoiceURI} (guardada, no disponible aquí)
                        </option>
                      ) : null}
                      {localVoices.length > 0 ? (
                        <optgroup label="Locales · sin conexión">
                          {localVoices.map((voice) => (
                            <option key={voice.voiceURI} value={voice.voiceURI}>
                              {voice.name} · {voice.lang} · en el dispositivo
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {networkVoices.length > 0 ? (
                        <optgroup label="De red · necesitan conexión">
                          {networkVoices.map((voice) => (
                            <option key={voice.voiceURI} value={voice.voiceURI}>
                              {voice.name} · {voice.lang} · por red
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                    <p className="text-[11px] leading-snug text-muted">
                      {voiceOptions.length === 0
                        ? "Cargando las voces de tu dispositivo…"
                        : spanishVoices.length === 0
                          ? "Este dispositivo no ofrece voces en español: se usará la voz automática."
                          : "Elige una voz concreta o deja la automática, que prefiere las locales. Las voces locales están en el dispositivo y funcionan sin conexión; las de red se generan online y la necesitan. Pulsa «Probar voz» para escucharla."}
                    </p>
                    {selectedVoice && !selectedVoice.localService ? (
                      <p className="text-[11px] leading-snug text-amber-300">
                        Ojo: la voz elegida es de red; sin conexión no sonará.
                      </p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={testVoice}
                    disabled={testingVoice}
                    className="w-full min-h-[52px] rounded-2xl border border-neon/40 bg-neon/[0.08] text-neon font-bold text-base transition-colors hover:bg-neon/[0.15] disabled:opacity-50"
                  >
                    {testingVoice ? (
                      "Probando…"
                    ) : (
                      <>
                        <VolumeIcon className="inline h-5 w-5 mr-2" />
                        Probar voz
                      </>
                    )}
                  </button>
                </section>
              </div>
          ) : null}

          {activeTab === "navigation" ? (
            <div className="space-y-4 animate-fade-up">
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold text-white">Comportamiento de navegación</h2>
                  <p className="text-sm text-muted">
                    Ajusta cómo reacciona la app a desvíos y recálculos de ruta.
                  </p>
                </section>

                <section className="space-y-3 border-t border-ink-line/50 pt-4">
                  <div>
                    <h3 className="text-base font-extrabold text-white">Modo de transporte</h3>
                    <p className="text-sm text-muted">
                      Se usa al calcular rutas en el planificador.
                    </p>
                  </div>
                  <TransportPicker
                    mode={settings.travelMode}
                    onChange={setTravelMode}
                  />
                </section>

                <section className="space-y-4 border-t border-ink-line/50 pt-4">
                  <div>
                    <h3 className="text-base font-extrabold text-white">Evitar en las rutas</h3>
                    <p className="text-sm text-muted">
                      Penaliza estas vías al calcular. Si no hay alternativa, se usan igualmente.
                    </p>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Evitar peajes</p>
                      <p className="text-sm text-muted">
                        Busca rutas sin vías de peaje
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.avoidTolls}
                      onChange={(e) => setBoolean("avoidTolls", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Evitar peajes"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Evitar autopistas</p>
                      <p className="text-sm text-muted">
                        Prioriza carreteras convencionales y calles
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.avoidHighways}
                      onChange={(e) => setBoolean("avoidHighways", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Evitar autopistas"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Evitar ferris</p>
                      <p className="text-sm text-muted">
                        Evita cruces en ferry cuando haya otra vía
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.avoidFerries}
                      onChange={(e) => setBoolean("avoidFerries", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Evitar ferris"
                    />
                  </label>
                </section>

                <section className="space-y-4">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Recálculo automático</p>
                      <p className="text-sm text-muted">
                        Recalcula la ruta si te sales del camino
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.autoRecalc}
                      onChange={(e) => setBoolean("autoRecalc", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Recálculo automático"
                    />
                  </label>

                  <div className="space-y-2 border-t border-ink-line/50 pt-4">
                    <label className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 pr-1">
                        <p className="font-medium text-white">Umbral de desvío</p>
                        <p className="text-sm text-muted">
                          Distancia fuera de ruta antes de recalcular
                        </p>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="100"
                        step="5"
                        value={settings.recalcThresholdMeters}
                        onChange={(e) => handleRecalcDistanceChange(Number(e.target.value))}
                        className="w-32 shrink-0 min-[420px]:w-48 h-2 appearance-none bg-ink-line rounded-full accent-neon"
                        aria-label="Umbral de desvío"
                        disabled={!settings.autoRecalc}
                      />
                    </label>
                    <div className="flex justify-between text-[10px] text-muted">
                      <span>{formatDistance(10)} (estricto)</span>
                      <span>{formatDistance(settings.recalcThresholdMeters)}</span>
                      <span>{formatDistance(100)} (permisivo)</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 pr-1">
                        <p className="font-medium text-white">Tiempo mínimo fuera de ruta</p>
                        <p className="text-sm text-muted">
                          Segundos continuos antes de recalcular
                        </p>
                      </div>
                      <input
                        type="range"
                        min="1000"
                        max="10000"
                        step="500"
                        value={settings.recalcThresholdDurationMs}
                        onChange={(e) => handleRecalcDurationChange(Number(e.target.value))}
                        className="w-32 shrink-0 min-[420px]:w-48 h-2 appearance-none bg-ink-line rounded-full accent-neon"
                        aria-label="Tiempo mínimo fuera de ruta en milisegundos"
                        disabled={!settings.autoRecalc}
                      />
                    </label>
                    <div className="flex justify-between text-[10px] text-muted">
                      <span>1 s</span>
                      <span>{(settings.recalcThresholdDurationMs / 1000).toFixed(1)} s</span>
                      <span>10 s</span>
                    </div>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Píldora «Luego»</p>
                      <p className="text-sm text-muted">
                        Muestra la siguiente maniobra si está cerca
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.showNextCue}
                      onChange={(e) => setBoolean("showNextCue", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Píldora Luego"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <p className="font-medium text-white">Zoom automático en maniobras</p>
                      <p className="text-sm text-muted">
                        Acerca el mapa al acercarse a un giro
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.zoomOnManeuver}
                      onChange={(e) => setBoolean("zoomOnManeuver", e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                      aria-label="Zoom automático en maniobras"
                    />
                  </label>
                </section>
              </div>
          ) : null}

          {activeTab === "display" ? (
            <div className="space-y-4 animate-fade-up">
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold text-white">Pantalla y apariencia</h2>
                  <p className="text-sm text-muted">
                    Opciones visuales y de ahorro de energía.
                  </p>
                </section>

                <section className="space-y-4">
<label className="flex items-center justify-between cursor-pointer">
                      <div>
                        <p className="font-medium text-white">Mantener pantalla encendida</p>
                        <p className="text-sm text-muted">
                          {wakeLockSupported
                            ? "Usa Screen Wake Lock API durante la navegación"
                            : "Tu navegador no lo admite: la pantalla se apagará según tus ajustes del sistema"}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.keepScreenOn}
                        onChange={(e) => setBoolean("keepScreenOn", e.target.checked)}
                        className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                        aria-label="Mantener pantalla encendida"
                      />
                    </label>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => void handleTestWakeLock()}
                      disabled={wakeTesting}
                      className="min-h-[44px] w-full rounded-xl border border-ink-line bg-ink-850 px-3 text-sm font-bold text-white transition-colors hover:border-neon/40 disabled:opacity-50"
                    >
                      {wakeTesting
                        ? "Comprobando…"
                        : "Comprobar bloqueo de pantalla"}
                    </button>
                    {wakeTest ? (
                      <p
                        role="status"
                        className={`text-xs font-medium leading-snug ${
                          wakeTest.ok ? "text-neon" : "text-alert"
                        }`}
                      >
                        {wakeTest.message}
                      </p>
                    ) : null}
                    <p className="text-[11px] leading-snug text-muted">
                      La app lo pide al iniciar la navegación y lo renueva al
                      volver a la app o tocar la pantalla. Si se deniega, en
                      Android suele ser el Ahorro de batería: Ajustes →
                      Aplicaciones → Caminos (o Chrome) → Batería → Sin
                      restricciones, y sube el tiempo de espera de la pantalla
                      en los ajustes del sistema.
                    </p>
                  </div>

<label className="flex items-center justify-between cursor-pointer">
                      <div>
                        <p className="font-medium text-white">Reducir movimiento</p>
                        <p className="text-sm text-muted">
                          Desactiva animaciones (respeta prefers-reduced-motion)
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.reduceMotion}
                        onChange={(e) => setBoolean("reduceMotion", e.target.checked)}
                        className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                        aria-label="Reducir movimiento"
                      />
                    </label>

<label className="flex items-center justify-between cursor-pointer">
                      <div>
                        <p className="font-medium text-white">Alto contraste forzado</p>
                        <p className="text-sm text-muted">
                          Aumenta el contraste de la interfaz
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.highContrast}
                        onChange={(e) => setBoolean("highContrast", e.target.checked)}
                        className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                        aria-label="Alto contraste forzado"
                      />
                    </label>

<label className="flex items-center justify-between cursor-pointer">
                      <div>
                        <p className="font-medium text-white">Texto grande</p>
                        <p className="text-sm text-muted">
                          Agranda todos los textos de la interfaz un 25 %
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.largeText}
                        onChange={(e) => setBoolean("largeText", e.target.checked)}
                        className="h-5 w-5 shrink-0 rounded border-ink-line bg-ink-850 accent-[#3ecf8e] cursor-pointer"
                        aria-label="Texto grande"
                      />
                    </label>

                  <div className="space-y-2 pt-2 border-t border-ink-line/50">
                    <label className="flex items-center justify-between font-medium text-white">
                      <span>Unidades de medida</span>
                      <select
                        value={settings.units}
                        onChange={(e) =>
                          setUnits(e.target.value as "metric" | "imperial")
                        }
                        className="min-h-[44px] rounded-xl border border-ink-line bg-ink-850 px-3 py-2 text-sm font-medium text-white focus:border-neon focus:outline-none"
                      >
                        <option value="metric">Métrico (km, m)</option>
                        <option value="imperial">Imperial (mi, ft)</option>
                      </select>
                    </label>
                  </div>
                </section>
              </div>
          ) : null}

          {activeTab === "about" ? (
            <div className="space-y-4 animate-fade-up">
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold text-white">Acerca de Caminos</h2>
                  <p className="text-sm text-muted">
                    Navegación GPS paso a paso, ultra ligera y de alto contraste.
                  </p>
                </section>

                <section className="space-y-3 rounded-2xl border border-ink-line bg-ink-850 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Versión</p>
                      <p className="font-mono text-white">1.0.0</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Framework</p>
                      <p className="font-mono text-white">Next.js 16 (App Router)</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Mapa</p>
                      <p className="font-mono text-white">Leaflet + React-Leaflet</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Enrutamiento</p>
                      <p className="font-mono text-white">Valhalla (OSM)</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Geocodificación</p>
                      <p className="font-mono text-white">Nominatim (OSM)</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Voz</p>
                      <p className="font-mono text-white">Web Speech API</p>
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-2xl border border-ink-line bg-ink-850 p-4">
                  <h3 className="text-sm font-extrabold text-white">Créditos y licencias</h3>
                  <div className="mt-2 space-y-1 text-sm text-muted leading-relaxed">
                    <p>Mapas © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" className="text-neon underline">OpenStreetMap</a> contributors</p>
                    <p>Teselas © <a href="https://www.esri.com/" target="_blank" rel="noopener" className="text-neon underline">Esri</a> y <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" className="text-neon underline">OpenStreetMap</a></p>
                    <p>Rutas © <a href="https://github.com/valhalla/valhalla" target="_blank" rel="noopener" className="text-neon underline">Valhalla</a></p>
                    <p>Búsqueda © <a href="https://nominatim.org/" target="_blank" rel="noopener" className="text-neon underline">Nominatim</a></p>
                    <p>Iconos: <a href="https://lucide.dev/" target="_blank" rel="noopener" className="text-neon underline">Lucide</a> (adaptados)</p>
                  </div>
                </section>

                <section className="space-y-3 pt-2 border-t border-ink-line/50">
                  <h3 className="text-sm font-extrabold text-white">Datos y privacidad</h3>
                  <div className="space-y-1 text-sm text-muted leading-relaxed">
                    <p>• No se recopilan datos personales ni de ubicación.</p>
                    <p>• Las rutas se guardan localmente en tu dispositivo (IndexedDB/localStorage).</p>
                    <p>• Funciona offline tras la primera carga (PWA + Service Worker).</p>
                    <p>• Código abierto bajo licencia MIT.</p>
                  </div>
                </section>

                <section className="space-y-3 pt-2 border-t border-ink-line/50">
                  <button
                    type="button"
                    onClick={() => {
                      if (resetConfirm) {
                        reset();
                        setResetConfirm(false);
                      } else {
                        setResetConfirm(true);
                        setTimeout(() => setResetConfirm(false), 3000);
                      }
                    }}
                    className={`w-full min-h-[52px] rounded-2xl font-bold transition-colors ${
                      resetConfirm
                        ? "border-alert bg-alert/15 text-alert"
                        : "border-alert/35 bg-alert/[0.08] text-alert"
                    }`}
                  >
                    {resetConfirm ? "¿Seguro? Toca de nuevo para restablecer" : "Restablecer ajustes"}
                  </button>
                </section>
              </div>
          ) : null}
        </div>
    </div>
  );
}