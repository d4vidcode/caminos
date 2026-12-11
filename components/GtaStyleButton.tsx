"use client";

import { useMapStyle, useSettings } from "@/contexts/SettingsContext";

/** Botón en el mapa para activar/desactivar el estilo GTA 6 Leonida. */
export function GtaStyleButton({ className = "" }: { className?: string }) {
  const { style } = useMapStyle();
  const { setMapStyle } = useSettings();
  const active = style.id === "gta6-leonida";

  return (
    <button
      type="button"
      onClick={() => setMapStyle(active ? "esri-dark" : "gta6-leonida")}
      aria-pressed={active}
      aria-label={active ? "Desactivar estilo GTA 6" : "Activar estilo GTA 6"}
      className={`flex h-12 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold shadow-lg transition-colors ${
        active
          ? "border-[#ff69b4] bg-[#1a1a2e]/90 text-[#ffb6c1]"
          : "border-white/15 bg-ink-950/85 text-white"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full bg-[#ff69b4]"
      />
      GTA 6 Style
    </button>
  );
}
