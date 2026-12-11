"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";

import { useMapStyle } from "@/contexts/SettingsContext";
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

// MapLibre (WebGL) solo se descarga si eliges el estilo 3D; el resto sigue en Leaflet.
const MapLibreView = dynamic(() => import("./MapLibreView"), {
  ssr: false,
  loading: MapLoading,
});

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    // MapLibre v6 requiere WebGL2; con solo WebGL1 el lienzo queda en negro.
    return Boolean(canvas.getContext("webgl2"));
  } catch {
    return false;
  }
}

export function MapView(props: MapViewProps) {
  const { style } = useMapStyle();
  const hasWebGL = useMemo(webglAvailable, []);
  if (style.id === "tresd" && hasWebGL) {
    return <MapLibreView {...props} />;
  }
  return <MapViewInner {...props} />;
}

export type { MapViewProps } from "@/types/map";
