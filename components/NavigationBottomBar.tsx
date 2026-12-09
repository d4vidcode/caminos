"use client";

import { useEffect, useRef, useState } from "react";

import type { NavigationSnapshot } from "@/types/navigation";
import SlideToConfirm from "@/components/kokonutui/slide-to-confirm";
import {
  formatDistance,
  formatDurationCompact,
  formatEta,
} from "@/utils/format";
import { MuteIcon, VolumeIcon } from "@/components/icons";

interface NavigationBottomBarProps {
  snapshot: NavigationSnapshot;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onCancel: () => void;
}

export function NavigationBottomBar({
  snapshot,
  voiceEnabled,
  onToggleVoice,
  onCancel,
}: NavigationBottomBarProps) {
  return (
    <footer className="relative z-20 flex h-[10dvh] min-h-[70px] max-h-[96px] shrink-0 items-stretch gap-2 border-t border-ink-line bg-ink-900 px-2.5 pb-[max(5px,env(safe-area-inset-bottom))] pt-2">
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <div className="flex items-baseline gap-2">
          <span className="text-[9px] font-bold uppercase tracking-[0.15em] text-muted">
            Llegada
          </span>
          <span className="text-[clamp(1.15rem,5.6vw,1.55rem)] font-black leading-none tabular-nums text-white">
            {formatEta(snapshot.eta)}
          </span>
        </div>
        <div className="mt-1 truncate text-[11px] font-bold text-muted">
          {formatDistance(snapshot.remainingDistance)}
          <span className="mx-1.5 text-white/25">·</span>
          {formatDurationCompact(snapshot.remainingDuration)}
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={voiceEnabled ? "Silenciar voz" : "Activar voz"}
        aria-pressed={voiceEnabled}
        title={voiceEnabled ? "Silenciar voz" : "Activar voz"}
        className={`flex w-12 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border transition-colors ${
          voiceEnabled
            ? "border-neon/35 bg-neon/[0.08] text-neon"
            : "border-ink-line bg-ink-850 text-muted"
        }`}
      >
        {voiceEnabled ? (
          <VolumeIcon className="h-5 w-5" />
        ) : (
          <MuteIcon className="h-5 w-5" />
        )}
        <span className="text-[8px] font-bold uppercase tracking-wide">
          {voiceEnabled ? "Voz" : "Mudo"}
        </span>
      </button>

      <SlideToConfirm
        label="Desliza para cancelar ruta"
        confirmingLabel="Cancelando"
        doneLabel="Ruta cancelada"
        onConfirm={onCancel}
        resetAfter={2000}
      />
    </footer>
  );
}
