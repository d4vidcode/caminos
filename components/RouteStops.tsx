"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import type { RoutePlan } from "@/types/navigation";
import {
  findStopsAlongRoute,
  findStopsNearDestination,
  stopsErrorMessage,
  type RouteStop,
  type StopAmenity,
} from "@/services/overpass";
import {
  FuelIcon,
  ParkingIcon,
  PillIcon,
  SearchIcon,
} from "@/components/icons";
import { Button, Spinner } from "@heroui/react";
import { formatDistance } from "@/utils/format";

export interface StopViaPoint {
  lat: number;
  lng: number;
  label: string;
}

const AMENITY_OPTIONS: { id: StopAmenity; label: string; icon: ReactNode }[] = [
  { id: "fuel", label: "Gasolinera", icon: <FuelIcon className="h-4 w-4" /> },
  { id: "parking", label: "Parking", icon: <ParkingIcon className="h-4 w-4" /> },
  { id: "pharmacy", label: "Farmacia", icon: <PillIcon className="h-4 w-4" /> },
];

type StopScope = "route" | "destination";

const SCOPE_OPTIONS: { id: StopScope; label: string }[] = [
  { id: "route", label: "En ruta" },
  { id: "destination", label: "Cerca del destino" },
];

function SegmentedRow<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
}: {
  ariaLabel: string;
  options: { id: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="flex flex-wrap gap-1.5"
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.id)}
            className={`flex min-h-[40px] touch-manipulation items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors active:scale-[0.98] ${
              selected
                ? "border-neon/40 bg-neon/10 text-white"
                : "border-white/15 bg-ink-800 text-muted"
            }`}
          >
            <span className={`shrink-0 ${selected ? "text-neon" : "text-muted"}`}>
              {option.icon}
            </span>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function RouteStops({
  plan,
  onSelectStop,
}: {
  plan: RoutePlan;
  onSelectStop: (stop: StopViaPoint) => void;
}) {
  const [amenity, setAmenity] = useState<StopAmenity>("fuel");
  const [scope, setScope] = useState<StopScope>("route");
  const [stops, setStops] = useState<RouteStop[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const searchKeyRef = useRef<string>("");

  // Al cambiar de ruta o de criterios, los resultados anteriores ya no valen
  // (eran de otro camino); se cancela la búsqueda en curso si la había.
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    searchKeyRef.current = "";
    setStops(null);
    setError(null);
    setLoading(false);
  }, [plan.id, amenity, scope]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const handleSearch = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    searchKeyRef.current = `${plan.id}|${amenity}|${scope}`;

    setLoading(true);
    setError(null);
    setStops(null);

    try {
      const results =
        scope === "route"
          ? await findStopsAlongRoute(plan, amenity, controller.signal)
          : await findStopsNearDestination(plan, amenity, controller.signal);
      if (controller.signal.aborted) return;
      setStops(results);
    } catch (searchError) {
      if (controller.signal.aborted) return;
      setError(stopsErrorMessage(searchError));
      setStops(null);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const amenityIcon =
    AMENITY_OPTIONS.find((option) => option.id === amenity)?.icon ?? null;

  const metaFor = (stop: RouteStop): string => {
    if (scope === "route") {
      const parts: string[] = [];
      if (stop.distanceToRouteMeters != null) {
        parts.push(
          `a ${formatDistance(stop.distanceToRouteMeters)} del camino`,
        );
      }
      if (stop.remainingMeters != null) {
        parts.push(`quedan ${formatDistance(stop.remainingMeters)}`);
      }
      return parts.join(" · ");
    }
    return stop.distanceToDestinationMeters != null
      ? `a ${formatDistance(stop.distanceToDestinationMeters)} del destino`
      : "";
  };

  return (
    <section aria-label="Paradas en ruta" className="space-y-3">
      <h2 className="px-0.5 text-sm font-extrabold text-white">
        Paradas en ruta
      </h2>

      <SegmentedRow
        ariaLabel="Tipo de parada"
        options={AMENITY_OPTIONS}
        value={amenity}
        onChange={setAmenity}
      />
      <SegmentedRow
        ariaLabel="Dónde buscar la parada"
        options={SCOPE_OPTIONS}
        value={scope}
        onChange={setScope}
      />

      <Button
        type="button"
        onPress={() => void handleSearch()}
        isDisabled={loading}
        variant="primary"
        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold"
      >
        {loading ? (
          <>
            <Spinner size="sm" color="success" />
            Buscando paradas…
          </>
        ) : (
          <>
            <SearchIcon className="h-4 w-4" />
            Buscar paradas
          </>
        )}
      </Button>

      {error ? (
        <p role="alert" className="px-0.5 text-xs font-medium leading-snug text-alert">
          {error}
        </p>
      ) : null}

      {stops ? (
        stops.length === 0 ? (
          <p className="px-0.5 text-xs font-medium leading-snug text-muted">
            {scope === "route"
              ? "No se encontraron paradas de este tipo cerca de la ruta."
              : "No se encontraron paradas de este tipo cerca del destino."}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {stops.map((stop) => {
              const meta = metaFor(stop);
              const detail = [stop.address, meta].filter(Boolean).join(" · ");
              return (
                <li key={stop.id}>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectStop({
                        lat: stop.lat,
                        lng: stop.lng,
                        label: stop.name,
                      })
                    }
                    aria-label={`Recalcular pasando por ${stop.name}`}
                    className="flex min-h-[56px] w-full touch-manipulation items-center gap-3 rounded-xl border border-ink-line bg-ink-800/70 px-3 py-2.5 text-left transition-colors active:scale-[0.99] active:border-neon/40"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neon/10 text-neon">
                      {amenityIcon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-white">
                        {stop.name}
                      </span>
                      {detail ? (
                        <span className="block truncate text-xs text-muted">
                          {detail}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      <p className="px-0.5 text-[10px] leading-snug text-muted">
        Datos de OpenStreetMap (Overpass). Al tocar una parada se recalcula la
        ruta pasando por ella.
      </p>
    </section>
  );
}
