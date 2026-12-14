"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";

import { useMapStyle } from "@/contexts/SettingsContext";
import { isMapLibreStyle } from "@/types/settings";
import type { MapViewProps } from "@/types/map";

function MapLoading() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-ink-900">
      <div className="flex items-center gap-3 text-sm font-semibold text-muted">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-neon border-t-transparent" />
        Cargando mapa…
      </div>
    </div>
  );
}

const MapViewInner = dynamic(() => import("./MapViewInner"), {
  ssr: false,
  loading: MapLoading,
});

// Estilos Inter (MapLibre desde CDN) solo con WebGL2; sin WebGL2
// o si el CDN falla, se usa el mapa ráster Leaflet de reserva.
const MapLibreView = dynamic(() => import("./MapLibreView"), {
  ssr: false,
  loading: MapLoading,
});

function webgl2Available(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2"));
  } catch {
    return false;
  }
}

export function MapView(props: MapViewProps) {
  const { style } = useMapStyle();
  const hasWebGL2 = useMemo(webgl2Available, []);
  if (isMapLibreStyle(style.id) && hasWebGL2) {
    return <MapLibreView {...props} />;
  }
  return <MapViewInner {...props} />;
}

export type { MapViewProps } from "@/types/map";
