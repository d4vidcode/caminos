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

  return (
    <section id="route-options" aria-label="Rutas disponibles" className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <h2 className="text-base font-extrabold text-white">Elige tu ruta</h2>
        <span className="rounded-full border border-ink-line px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted">
          {plans.length} {plans.length === 1 ? "ruta" : "rutas"}
        </span>
      </div>

      <div className="grid gap-2">
        {plans.map((plan) => {
          const selected = plan.id === selectedRouteId;
          return (
            <Card
              key={plan.id}
              onClick={() => onSelect(plan.id)}
              className={`flex min-h-[56px] w-full items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors active:scale-[0.995] cursor-pointer ${
                selected
                  ? "border-neon bg-neon/[0.08]"
                  : "border-ink-line bg-ink-850 hover:border-white/25"
              }`}
            >
              <span
                className="flex w-7 shrink-0 items-center justify-center"
                aria-hidden="true"
              >
                <svg width="26" height="8" viewBox="0 0 26 8">
                  <line
                    x1="2"
                    y1="4"
                    x2="24"
                    y2="4"
                    stroke={selected ? "#25ff8f" : "#647384"}
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeDasharray={
                      plan.mode === "pedestrian"
                        ? "0.1 8"
                        : plan.mode === "motorcycle"
                          ? "7 5"
                          : undefined
                    }
                  />
                </svg>
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                  <span className="text-[20px] font-black leading-none tracking-tight text-white">
                    {formatDurationCompact(plan.durationSeconds)}
                  </span>
                  <span className="text-xs font-bold text-muted">•</span>
                  <span className="text-sm font-extrabold leading-none text-white/90">
                    {formatDistance(plan.distanceMeters)}
                  </span>
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                      plan.isPrimary
                        ? "bg-neon/15 text-neon"
                        : "bg-white/[0.06] text-muted"
                    }`}
                  >
                    {plan.isPrimary ? "Principal" : plan.label}
                  </span>
                  {plan.warnings.hasToll ? (
                    <span className="text-[10px] font-semibold text-muted">
                      Peaje
                    </span>
                  ) : null}
                  {plan.warnings.hasFerry ? (
                    <span className="text-[10px] font-semibold text-muted">
                      Transbordador
                    </span>
                  ) : null}
                </span>
              </span>

              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                  selected ? "border-neon bg-neon" : "border-muted/60"
                }`}
                aria-hidden="true"
              >
                {selected ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-ink-950" />
                ) : null}
              </span>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
