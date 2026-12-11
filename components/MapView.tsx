"use client";

import dynamic from "next/dynamic";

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

// El embed 3D de map3d (iframe) solo se carga si eliges el estilo 3D.
const Map3DView = dynamic(() => import("./Map3DEmbedView"), {
  ssr: false,
  loading: MapLoading,
});

export function MapView(props: MapViewProps) {
  const { style } = useMapStyle();
  if (style.id === "tresd") {
    return <Map3DView {...props} />;
  }
  return <MapViewInner {...props} />;
}

export type { MapViewProps } from "@/types/map";
