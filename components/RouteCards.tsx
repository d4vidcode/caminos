"use client";

import type { RoutePlan } from "@/types/navigation";
import {
  formatDistance,
  formatDurationCompact,
} from "@/utils/format";
import { Card } from "@heroui/react";

interface RouteCardsProps {
  plans: RoutePlan[];
  selectedRouteId: string | null;
  onSelect: (routeId: string) => void;
}

export function RouteCards({
  plans,
  selectedRouteId,
  onSelect,
}: RouteCardsProps) {
  if (plans.length === 0) return null;

  let alternateCount = 0;
  const labelFor = (plan: RoutePlan): string => {
    if (plan.isPrimary) return "Principal";
    alternateCount += 1;
    return `Alt. ${alternateCount}`;
  };

  return (
    <section id="route-options" aria-label="Rutas disponibles" className="space-y-1.5">
      <h2 className="px-0.5 text-sm font-extrabold text-white">Elige tu ruta</h2>

      <div
        role="radiogroup"
        aria-label="Elige tu ruta"
        className={`grid gap-1.5 min-[400px]:gap-2 ${
          plans.length === 1
            ? "grid-cols-1"
            : plans.length === 2
              ? "grid-cols-2"
              : "grid-cols-3"
        }`}
      >
        {plans.map((plan) => {
          const selected = plan.id === selectedRouteId;
          const label = labelFor(plan);
          return (
            <Card
              key={plan.id}
              role="radio"
              aria-checked={selected}
              aria-label={`${label}: ${formatDurationCompact(plan.durationSeconds)}, ${formatDistance(plan.distanceMeters)}`}
              onClick={() => onSelect(plan.id)}
              className={`flex min-h-[68px] cursor-pointer flex-col justify-center gap-1 rounded-2xl border px-2.5 py-2 text-left transition-colors active:scale-[0.98] ${
                selected
                  ? "border-neon bg-neon/[0.08]"
                  : "border-ink-line bg-ink-850 hover:border-white/25"
              }`}
            >
              <span className="flex items-center justify-between gap-1">
                <span
                  className={`text-[9px] font-bold uppercase tracking-wider ${
                    plan.isPrimary ? "text-neon" : "text-muted"
                  }`}
                >
                  {label}
                </span>
                <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true" className="shrink-0">
                  <line
                    x1="1"
                    y1="3"
                    x2="17"
                    y2="3"
                    stroke={selected ? "#3ecf8e" : "#71717a"}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeDasharray={
                      plan.mode === "pedestrian"
                        ? "0.1 6"
                        : plan.mode === "motorcycle"
                          ? "5 4"
                          : undefined
                    }
                  />
                </svg>
              </span>
              <span className="whitespace-nowrap text-[15px] font-black leading-none tracking-tight text-white min-[400px]:text-[16px]">
                {formatDurationCompact(plan.durationSeconds)}
              </span>
              <span className="truncate text-[11px] font-bold leading-none text-muted">
                {formatDistance(plan.distanceMeters)}
                {plan.warnings.hasToll ? " · Peaje" : ""}
                {plan.warnings.hasFerry ? " · Transb." : ""}
              </span>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
