"use client";

import type { RoutePlan } from "@/types/navigation";
import {
  formatDistance,
  formatDurationCompact,
} from "@/utils/format";
import { CheckIcon, FlagIcon } from "@/components/icons";

interface ArrivalOverlayProps {
  route: RoutePlan;
  onFinish: () => void;
  onViewMap: () => void;
}

export function ArrivalOverlay({
  route,
  onFinish,
  onViewMap,
}: ArrivalOverlayProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="arrival-title"
      className="absolute inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto bg-[radial-gradient(circle_at_50%_20%,rgba(37,255,143,0.12),transparent_45%),#03060a] px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(24px,env(safe-area-inset-top))]"
    >
      <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-neon bg-neon/10 shadow-neon">
        <CheckIcon className="h-12 w-12 text-neon" />
      </div>

      <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.28em] text-neon">
        Navegación completada
      </p>
      <h2
        id="arrival-title"
        className="mt-1 text-center text-[clamp(2.2rem,11vw,3.3rem)] font-black leading-none tracking-tight text-white"
      >
        Has llegado
      </h2>

      <div className="mt-4 flex max-w-sm items-start gap-2.5 rounded-2xl border border-ink-line bg-ink-900/90 px-4 py-3">
        <FlagIcon className="mt-0.5 h-5 w-5 shrink-0 text-neon" />
        <p className="line-clamp-3 text-center text-sm font-bold leading-snug text-white/90 sm:text-left">
          {route.destinationLabel}
        </p>
      </div>

      <div className="mt-6 grid w-full max-w-sm grid-cols-2 gap-3">
        <div className="rounded-2xl border border-ink-line bg-ink-900 p-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
            Recorrido
          </p>
          <p className="mt-1 text-xl font-black text-white">
            {formatDistance(route.distanceMeters)}
          </p>
        </div>
        <div className="rounded-2xl border border-ink-line bg-ink-900 p-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
            Tiempo estimado
          </p>
          <p className="mt-1 text-xl font-black text-white">
            {formatDurationCompact(route.durationSeconds)}
          </p>
        </div>
      </div>

      <button
        type="button"
        autoFocus
        onClick={onFinish}
        className="mt-7 flex min-h-[60px] w-full max-w-sm items-center justify-center rounded-2xl bg-neon px-5 text-lg font-black text-ink-950 shadow-neon"
      >
        Finalizar
      </button>
      <button
        type="button"
        onClick={onViewMap}
        className="mt-2 min-h-[48px] w-full max-w-sm rounded-2xl border border-ink-line text-sm font-bold text-muted"
      >
        Ver el mapa
      </button>
    </div>
  );
}
