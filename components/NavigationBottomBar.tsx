"use client";

import type { NavigationSnapshot } from "@/types/navigation";
import SlideToConfirm from "@/components/kokonutui/slide-to-confirm";
import {
  formatDistance,
  formatDurationCompact,
  formatEta,
} from "@/utils/format";
import { MuteIcon, VolumeIcon } from "@/components/icons";
import { Button } from "@heroui/react";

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
    <footer className="relative z-20 flex shrink-0 flex-col border-t border-ink-line bg-ink-900 px-3 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] landscape:flex-row landscape:items-center landscape:gap-3 landscape:px-4 landscape:pt-2 landscape:pb-[max(6px,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-3 landscape:min-w-0 landscape:flex-1">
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
            {snapshot.traffic === "slow" || snapshot.traffic === "heavy" ? (
              <>
                <span className="mx-1.5 text-white/25">·</span>
                <span
                  className={
                    snapshot.traffic === "heavy" ? "text-alert" : "text-amber-300"
                  }
                >
                  {snapshot.traffic === "heavy" ? "Atasco" : "Tráfico lento"}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="caminos-speedo flex w-[64px] shrink-0 flex-col items-center justify-center rounded-2xl border border-ink-line bg-ink-850 px-1 py-1 landscape:w-[58px]">
          <span className="text-[20px] font-black leading-none tabular-nums text-white landscape:text-[17px]">
            {Math.round(snapshot.speed * 3.6)}
          </span>
          <span className="mt-0.5 text-[8px] font-bold uppercase tracking-wider text-muted">
            km/h
          </span>
        </div>

        <Button
          type="button"
          onPress={onToggleVoice}
          aria-label={voiceEnabled ? "Silenciar voz" : "Activar voz"}
          aria-pressed={voiceEnabled}
          variant={voiceEnabled ? "primary" : "ghost"}
          size="sm"
          className="h-[52px] w-[52px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl landscape:h-11 landscape:w-11"
        >
          {voiceEnabled ? (
            <VolumeIcon className="h-6 w-6 landscape:h-5 landscape:w-5" />
          ) : (
            <MuteIcon className="h-6 w-6 landscape:h-5 landscape:w-5" />
          )}
          <span className="text-[9px] font-bold uppercase tracking-wide">
            {voiceEnabled ? "Voz" : "Mudo"}
          </span>
        </Button>
      </div>

      <SlideToConfirm
        tone="alert"
        label="Desliza para cancelar"
        confirmingLabel="Cancelando"
        doneLabel="Ruta cancelada"
        onConfirm={onCancel}
        resetAfter={2000}
        className="mt-2.5 w-full max-w-none landscape:mt-0 landscape:w-[230px] landscape:shrink-0"
      />
    </footer>
  );
}
