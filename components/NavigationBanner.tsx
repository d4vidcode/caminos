"use client";

import type { NavigationSnapshot, RoutePlan } from "@/types/navigation";
import { ManeuverIcon } from "@/components/ManeuverIcon";
import { formatAccuracy, formatDistance } from "@/utils/format";
import { CarIcon, MotorcycleIcon, WalkIcon } from "@/components/icons";

const MODE_LABEL: Record<RoutePlan["mode"], string> = {
  auto: "Auto",
  motorcycle: "Moto",
  pedestrian: "A pie",
};

function ModeGlyph({ mode }: { mode: RoutePlan["mode"] }) {
  const Icon =
    mode === "motorcycle" ? MotorcycleIcon : mode === "pedestrian" ? WalkIcon : CarIcon;
  return <Icon className="h-3.5 w-3.5" />;
}

interface NavigationBannerProps {
  snapshot: NavigationSnapshot;
  route: RoutePlan;
  online: boolean;
  showNextCue?: boolean;
}

export function NavigationBanner({
  snapshot,
  route,
  online,
  showNextCue: showNextCueSetting = true,
}: NavigationBannerProps) {
  const locating = snapshot.status === "locating" && !snapshot.position;
  const step = snapshot.nextStep;
  const following = snapshot.followingStep;

  const showNextCue = Boolean(
    showNextCueSetting &&
      step &&
      following &&
      following.kind !== "depart" &&
      snapshot.distanceToNext <= 100,
  );

  const followingDistance = snapshot.distanceToNext + snapshot.gapToFollowing;

  const distanceLabel = locating
    ? "—"
    : step
      ? formatDistance(snapshot.distanceToNext)
      : formatDistance(snapshot.remainingDistance);

  const actionLabel = locating
    ? "Buscando señal GPS…"
    : step
      ? step.action
      : "Sigue la ruta marcada";

  const secondaryLabel = locating
    ? "Espera unos segundos a que el teléfono ubique tu posición."
    : step
      ? step.streetName
      : "Mantente sobre la línea neón.";

  return (
    <section
      aria-label="Próxima maniobra"
      className="relative flex h-[32dvh] min-h-[205px] max-h-[360px] shrink-0 flex-col overflow-hidden border-b border-neon/20 bg-linear-to-b from-[#071018] to-[#03060a] px-3.5 pb-2.5 pt-[max(9px,env(safe-area-inset-top))] landscape:h-full landscape:max-h-none landscape:min-h-0 landscape:w-[min(350px,42%)] landscape:shrink-0 landscape:border-b-0 landscape:border-r landscape:pl-[max(14px,env(safe-area-inset-left))]"
    >
      <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-[0.16em]">
        <span className="flex min-w-0 items-center gap-1.5 text-muted">
          <ModeGlyph mode={route.mode} />
          <span className="truncate">{MODE_LABEL[route.mode]} · En navegación</span>
        </span>

        <span
          className={`flex shrink-0 items-center gap-1.5 ${
            snapshot.recalculating
              ? "text-neon"
              : !online
                ? "text-alert"
                : snapshot.offRoute || snapshot.weakGps
                  ? "text-amber-300"
                  : "text-muted"
          }`}
        >
          {snapshot.recalculating ? (
            <>
              <span className="h-2.5 w-2.5 animate-spin rounded-full border border-neon border-t-transparent" />
              Recalculando
            </>
          ) : !online ? (
            "Sin conexión"
          ) : snapshot.offRoute ? (
            "Fuera de ruta"
          ) : snapshot.accuracy != null ? (
            `GPS ${formatAccuracy(snapshot.accuracy)}`
          ) : (
            "GPS"
          )}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 items-center gap-2.5 py-1">
        {step ? (
          <ManeuverIcon
            kind={step.kind}
            roundaboutExit={step.roundaboutExit}
            size={128}
            className="h-[clamp(76px,20vw,126px)] w-[clamp(76px,20vw,126px)] shrink-0 landscape:h-[clamp(3.5rem,16dvh,5rem)] landscape:w-[clamp(3.5rem,16dvh,5rem)]"
          />
        ) : (
          <div className="flex h-[clamp(76px,20vw,126px)] w-[clamp(76px,20vw,126px)] shrink-0 items-center justify-center rounded-full border border-white/10 landscape:h-[clamp(3.5rem,16dvh,5rem)] landscape:w-[clamp(3.5rem,16dvh,5rem)]">
            <span className="h-10 w-10 animate-spin rounded-full border-2 border-neon border-t-transparent" />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="text-[clamp(2.45rem,10.5vw,4.25rem)] font-black leading-[0.9] tracking-[-0.04em] text-white tabular-nums landscape:text-[2.9rem]">
            {distanceLabel}
          </div>

          <div
            aria-live="polite"
            className="mt-1 line-clamp-2 text-[clamp(1rem,4.4vw,1.5rem)] font-extrabold leading-[1.08] text-white landscape:text-[1.05rem]"
          >
            {actionLabel}
          </div>

          {secondaryLabel ? (
            <div className="mt-0.5 line-clamp-1 text-[clamp(0.78rem,3.3vw,0.98rem)] font-semibold text-muted landscape:text-[0.8rem]">
              {secondaryLabel}
            </div>
          ) : null}
        </div>
      </div>

      {showNextCue && following && step ? (
        <div className="flex min-h-[38px] items-center gap-2 rounded-xl border border-white/10 bg-white/[0.045] px-2.5 py-1.5">
          <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.14em] text-muted">
            Luego
          </span>
          <ManeuverIcon
            kind={following.kind}
            roundaboutExit={following.roundaboutExit}
            size={32}
            className="h-8 w-8 shrink-0"
          />
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-white/90">
            {following.shortInstruction}
          </span>
          <span className="shrink-0 text-[11px] font-bold tabular-nums text-muted">
            {formatDistance(followingDistance)}
          </span>
        </div>
      ) : (
        <div className="flex min-h-[24px] items-center gap-2 text-[10px] font-semibold text-muted/65">
          <span className="h-1 w-1 rounded-full bg-neon" />
          {snapshot.remainingDistance > 0
            ? `${formatDistance(snapshot.remainingDistance)} hasta el destino`
            : "Llegada"}
        </div>
      )}
    </section>
  );
}
