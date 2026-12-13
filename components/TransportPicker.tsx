"use client";

import type { ComponentType } from "react";

import type { TravelMode } from "@/types/navigation";
import { CarIcon, MotorcycleIcon, WalkIcon } from "@/components/icons";

const MODES: Array<{
  id: TravelMode;
  label: string;
  detail: string;
  Icon: ComponentType<{ className?: string }>;
}> = [
  { id: "auto", label: "Auto", detail: "Ruta rápida", Icon: CarIcon },
  {
    id: "motorcycle",
    label: "Moto",
    detail: "Evita autopistas",
    Icon: MotorcycleIcon,
  },
  { id: "pedestrian", label: "A pie", detail: "Calles y senderos", Icon: WalkIcon },
];

interface TransportPickerProps {
  mode: TravelMode;
  onChange: (mode: TravelMode) => void;
}

export function TransportPicker({ mode, onChange }: TransportPickerProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Modo de transporte"
      className="grid grid-cols-3 gap-1 lg:gap-1.5"
    >
      {MODES.map(({ id, label, detail, Icon }) => {
        const selected = mode === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${label}: ${detail}`}
            title={detail}
            onClick={() => onChange(id)}
            className={`flex h-8 items-center justify-center gap-1 rounded-md border px-1 py-0.5 transition-colors active:scale-[0.98] cursor-pointer lg:h-10 lg:rounded-lg lg:px-1.5 lg:py-1 ${
              selected
                ? "border-neon bg-neon text-ink-950 shadow-neon"
                : "border-ink-line bg-ink-850 text-white hover:border-white/25"
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 lg:h-[18px] lg:w-[18px] ${selected ? "text-ink-950" : "text-white"}`} />
            <span className="text-[11px] font-extrabold leading-none lg:text-xs">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
