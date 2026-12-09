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
      className="grid grid-cols-3 gap-2.5"
    >
      {MODES.map(({ id, label, detail, Icon }) => {
        const selected = mode === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(id)}
            className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-2.5 py-2 transition-colors active:scale-[0.98] cursor-pointer ${
              selected
                ? "border-neon bg-neon text-ink-950 shadow-neon"
                : "border-ink-line bg-ink-850 text-white hover:border-white/25"
            }`}
          >
            <Icon className={`h-6 w-6 shrink-0 ${selected ? "text-ink-950" : "text-white"}`} />
            <span className="flex flex-col items-start leading-none">
              <span className="text-sm font-extrabold">{label}</span>
              <span
                className={`mt-0.5 text-[9px] font-semibold ${
                  selected ? "text-ink-950/65" : "text-muted"
                }`}
              >
                {detail}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
