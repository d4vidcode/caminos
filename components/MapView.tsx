"use client";

import dynamic from "next/dynamic";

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

export function MapView(props: MapViewProps) {
  return <MapViewInner {...props} />;
}

export type { MapViewProps } from "@/types/map";
