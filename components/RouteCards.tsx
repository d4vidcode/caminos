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
    <section id="route-options" aria-label="Rutas disponibles" className="space-y-2.5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white">Elige tu ruta</h2>
          <p className="text-xs font-medium text-muted">
            Toca una tarjeta para verla en el mapa.
          </p>
        </div>
        <span className="rounded-full border border-ink-line px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
          {plans.length} {plans.length === 1 ? "ruta" : "rutas"}
        </span>
      </div>

      <div className="grid gap-2.5">
        {plans.map((plan) => {
          const selected = plan.id === selectedRouteId;
          return (
            <Card
              key={plan.id}
              onClick={() => onSelect(plan.id)}
              className={`flex min-h-[76px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors active:scale-[0.995] cursor-pointer ${
                selected
                  ? "border-neon bg-neon/[0.08]"
                  : "border-ink-line bg-ink-850 hover:border-white/25"
              }`}
            >
              <span
                  className={`mt-0.5 h-9 w-1.5 shrink-0 rounded-full ${
                    selected ? "bg-neon" : "bg-muted/50"
                  }`}
                />

                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-[26px] font-black leading-none tracking-tight text-white">
                      {formatDurationCompact(plan.durationSeconds)}
                    </span>
                    <span className="text-sm font-bold text-muted">•</span>
                    <span className="text-[17px] font-extrabold leading-none text-white/90">
                      {formatDistance(plan.distanceMeters)}
                    </span>
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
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
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                    selected ? "border-neon bg-neon" : "border-muted/60"
                  }`}
                  aria-hidden="true"
                >
                  {selected ? (
                    <span className="h-2 w-2 rounded-full bg-ink-950" />
                  ) : null}
                </span>
              </Card>
          );
        })}
      </div>
    </section>
  );
}
