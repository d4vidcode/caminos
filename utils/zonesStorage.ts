import type { MapStyleId } from "@/types/settings";
import type { ZoneBounds } from "@/utils/zoneDownload";
import { MAP_STYLES } from "@/types/settings";

const ZONES_KEY = "caminos:zonas-offline";

export interface StoredZone {
  id: string;
  name: string;
  bounds: ZoneBounds;
  zooms: number[];
  styleId: MapStyleId;
  /** Teselas que la zona ocupa en caché (incluye las ya presentes al descargar). */
  tiles: number;
  /** Total de teselas de la zona (descargadas + ya cacheadas). */
  totalTiles: number;
  downloadedAt: number;
}

function isStoredZone(value: unknown): value is StoredZone {
  if (!value || typeof value !== "object") return false;
  const zone = value as Record<string, unknown>;
  const bounds = zone.bounds as Record<string, unknown> | undefined;
  return (
    typeof zone.id === "string" &&
    typeof zone.name === "string" &&
    typeof zone.styleId === "string" &&
    MAP_STYLES.some((style) => style.id === zone.styleId) &&
    Array.isArray(zone.zooms) &&
    zone.zooms.every((zoom) => typeof zoom === "number") &&
    typeof zone.tiles === "number" &&
    typeof zone.totalTiles === "number" &&
    typeof zone.downloadedAt === "number" &&
    bounds != null &&
    typeof bounds.minLat === "number" &&
    typeof bounds.maxLat === "number" &&
    typeof bounds.minLng === "number" &&
    typeof bounds.maxLng === "number"
  );
}

export function loadZones(): StoredZone[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(ZONES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredZone);
  } catch {
    return [];
  }
}

export function saveZones(zones: StoredZone[]) {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(ZONES_KEY, JSON.stringify(zones));
  } catch {
    // Sin almacenamiento: las zonas solo duran esta sesión.
  }
}

export function zoneIdFor(name: string, styleId: MapStyleId, zooms: number[]): string {
  return `${styleId}|${zooms.join("-")}|${name.trim().toLowerCase()}`;
}
