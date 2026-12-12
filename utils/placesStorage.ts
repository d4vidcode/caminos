import type { Place } from "@/types/navigation";

export type FavoriteSlot = "home" | "work";

export interface StoredPlace {
  lat: number;
  lng: number;
  label: string;
  detail?: string;
}

export interface Favorites {
  home: StoredPlace | null;
  work: StoredPlace | null;
}

const FAVORITES_KEY = "caminos:favoritos";
const RECENTS_KEY = "caminos:recientes";
export const MAX_RECENTS = 6;

export function placeKey(place: { lat: number; lng: number }): string {
  return `${place.lat.toFixed(5)},${place.lng.toFixed(5)}`;
}

function isStoredPlace(value: unknown): value is StoredPlace {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.lat === "number" &&
    Number.isFinite(candidate.lat) &&
    typeof candidate.lng === "number" &&
    Number.isFinite(candidate.lng) &&
    typeof candidate.label === "string" &&
    candidate.label.length > 0
  );
}

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === "undefined") return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin almacenamiento (modo privado): los favoritos duran solo la sesión.
  }
}

export function toStoredPlace(place: Place): StoredPlace {
  return {
    lat: place.lat,
    lng: place.lng,
    label: place.label,
    detail: place.detail,
  };
}

export function loadFavorites(): Favorites {
  const raw = readJson<Partial<Favorites>>(FAVORITES_KEY, {});
  return {
    home: isStoredPlace(raw?.home) ? raw.home : null,
    work: isStoredPlace(raw?.work) ? raw.work : null,
  };
}

export function saveFavorites(favorites: Favorites) {
  writeJson(FAVORITES_KEY, favorites);
}

export function loadRecents(): StoredPlace[] {
  const raw = readJson<unknown>(RECENTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isStoredPlace).slice(0, MAX_RECENTS);
}

export function saveRecents(recents: StoredPlace[]) {
  writeJson(RECENTS_KEY, recents.slice(0, MAX_RECENTS));
}

/** Añade lugares buscados al frente de recientes, sin duplicados (GPS no). */
export function addRecents(
  current: StoredPlace[],
  places: Array<Place | null | undefined>,
): StoredPlace[] {
  const fresh = places
    .filter(
      (place): place is Place => place != null && place.source === "search",
    )
    .map(toStoredPlace);
  if (fresh.length === 0) return current;

  const freshKeys = new Set(fresh.map(placeKey));
  return [
    ...fresh,
    ...current.filter((place) => !freshKeys.has(placeKey(place))),
  ].slice(0, MAX_RECENTS);
}
