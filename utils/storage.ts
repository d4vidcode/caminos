import type {
  CachedRoute,
  LatLng,
  RouteCacheEntry,
  RoutePlan,
  TravelMode,
} from "@/types/navigation";

const DB_NAME = "caminos";
const DB_VERSION = 1;
const STORE = "navigation";
const ACTIVE_KEY = "active";
const ROUTE_CACHE_KEY = "last-route-options";
const ROUTE_CACHE_STORE_KEY = "route-cache-v2";
const ACTIVE_TTL_MS = 6 * 60 * 60 * 1000;
/** 7 días: una ruta habitual (casa/trabajo) sigue sirviendo offline una semana. */
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Trayectos distintos que se conservan (el más reciente primero). */
const MAX_CACHED_ROUTE_SETS = 6;
/** Origen GPS a ±750 m sigue siendo «el mismo trayecto» buscando offline. */
const NEAREST_ORIGIN_METERS = 750;
/** Destino a ±300 m (suele ser el mismo pin de favorito/reciente). */
const NEAREST_DESTINATION_METERS = 300;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !("indexedDB" in window)) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(key);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(value, key);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function lsGet<T>(key: string): T | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(`caminos:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function lsSet<T>(key: string, value: T): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(`caminos:${key}`, JSON.stringify(value));
  } catch {
    // Sin espacio o modo privado: la app sigue funcionando en memoria.
  }
}

function lsDelete(key: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(`caminos:${key}`);
  } catch {
    // Ignorar.
  }
}

function isValidPlan(plan: RoutePlan | null | undefined): plan is RoutePlan {
  return Boolean(
    plan &&
      plan.id &&
      Array.isArray(plan.shape) &&
      plan.shape.length > 1 &&
      Array.isArray(plan.steps) &&
      plan.steps.length > 0,
  );
}

export function routeCacheKey(
  origin: LatLng,
  destination: LatLng,
  mode: TravelMode,
  avoids?: { tolls?: boolean; highways?: boolean; ferries?: boolean },
): string {
  const round = (value: number) => value.toFixed(3);
  const base = `${mode}:${round(origin.lat)},${round(origin.lng)}>${round(
    destination.lat,
  )},${round(destination.lng)}`;
  if (!avoids?.tolls && !avoids?.highways && !avoids?.ferries) return base;
  return `${base}|evita:t${avoids.tolls ? 1 : 0}h${avoids.highways ? 1 : 0}f${avoids.ferries ? 1 : 0}`;
}

export async function saveActiveRoute(plan: RoutePlan): Promise<void> {
  const value: CachedRoute = { plan, savedAt: Date.now() };
  const saved = await idbSet(ACTIVE_KEY, value);
  if (!saved) lsSet(ACTIVE_KEY, value);
}

export async function loadActiveRoute(): Promise<CachedRoute | null> {
  const stored = (await idbGet<CachedRoute>(ACTIVE_KEY)) ?? lsGet<CachedRoute>(ACTIVE_KEY);
  if (!stored) return null;

  if (
    Date.now() - stored.savedAt > ACTIVE_TTL_MS ||
    !isValidPlan(stored.plan)
  ) {
    await clearActiveRoute();
    return null;
  }

  return stored;
}

export async function clearActiveRoute(): Promise<void> {
  await idbDelete(ACTIVE_KEY);
  lsDelete(ACTIVE_KEY);
}

interface StoredRouteCacheEntry {
  key: string;
  plans: RoutePlan[];
  savedAt: number;
  origin: LatLng;
  destination: LatLng;
  mode: TravelMode;
  avoids: { tolls: boolean; highways: boolean; ferries: boolean };
}

function parseAvoidsFromKey(key: string) {
  const match = /\|evita:t([01])h([01])f([01])/.exec(key);
  return {
    tolls: match?.[1] === "1",
    highways: match?.[2] === "1",
    ferries: match?.[3] === "1",
  };
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function isUsableEntry(entry: StoredRouteCacheEntry): boolean {
  return Boolean(
    entry &&
      entry.key &&
      entry.plans?.length &&
      entry.plans.every(isValidPlan) &&
      entry.origin &&
      entry.destination &&
      Date.now() - entry.savedAt <= CACHE_TTL_MS,
  );
}

/** Entradas guardadas; migra la entrada única antigua si aún existe. */
async function loadRouteCacheEntries(): Promise<StoredRouteCacheEntry[]> {
  const stored =
    (await idbGet<StoredRouteCacheEntry[]>(ROUTE_CACHE_STORE_KEY)) ??
    lsGet<StoredRouteCacheEntry[]>(ROUTE_CACHE_STORE_KEY);
  if (Array.isArray(stored)) {
    return stored.filter(isUsableEntry).slice(0, MAX_CACHED_ROUTE_SETS);
  }

  const legacy =
    (await idbGet<RouteCacheEntry & { key: string }>(ROUTE_CACHE_KEY)) ??
    lsGet<RouteCacheEntry & { key: string }>(ROUTE_CACHE_KEY);
  if (!legacy?.key || !legacy.plans?.length || !legacy.plans.every(isValidPlan)) {
    return [];
  }
  const first = legacy.plans[0];
  return [
    {
      key: legacy.key,
      plans: legacy.plans,
      savedAt: legacy.savedAt,
      origin: first.origin,
      destination: first.destination,
      mode: first.mode,
      avoids: parseAvoidsFromKey(legacy.key),
    },
  ].filter(isUsableEntry);
}

async function saveRouteCacheEntries(
  entries: StoredRouteCacheEntry[],
): Promise<void> {
  const saved = await idbSet(ROUTE_CACHE_STORE_KEY, entries);
  if (!saved) lsSet(ROUTE_CACHE_STORE_KEY, entries);
}

export async function cacheRouteOptions(
  key: string,
  plans: RoutePlan[],
): Promise<void> {
  if (!plans.length) return;
  const first = plans[0];
  const entry: StoredRouteCacheEntry = {
    key,
    plans,
    savedAt: Date.now(),
    origin: first.origin,
    destination: first.destination,
    mode: first.mode,
    avoids: parseAvoidsFromKey(key),
  };
  const existing = (await loadRouteCacheEntries()).filter(
    (item) => item.key !== key,
  );
  await saveRouteCacheEntries([entry, ...existing].slice(0, MAX_CACHED_ROUTE_SETS));
}

export async function getCachedRouteOptions(
  key: string,
): Promise<RouteCacheEntry | null> {
  const entries = await loadRouteCacheEntries();
  const found = entries.find((entry) => entry.key === key);
  return found ? { plans: found.plans, savedAt: found.savedAt } : null;
}

/**
 * Fallback offline por cercanía: el origen GPS nunca coincide al metro con la
 * vez anterior, así que la clave exacta (redondeo a ~100 m) falla a menudo.
 * Exige mismo modo y mismos evitares, origen a ≤750 m y destino a ≤300 m.
 */
export async function getNearestCachedRouteOptions(
  origin: LatLng,
  destination: LatLng,
  mode: TravelMode,
  avoids?: { tolls?: boolean; highways?: boolean; ferries?: boolean },
): Promise<RouteCacheEntry | null> {
  const entries = await loadRouteCacheEntries();
  let best: { entry: StoredRouteCacheEntry; score: number } | null = null;

  for (const entry of entries) {
    if (entry.mode !== mode) continue;
    if (
      avoids &&
      (entry.avoids.tolls !== Boolean(avoids.tolls) ||
        entry.avoids.highways !== Boolean(avoids.highways) ||
        entry.avoids.ferries !== Boolean(avoids.ferries))
    ) {
      continue;
    }
    const originDist = haversineMeters(origin, entry.origin);
    const destinationDist = haversineMeters(destination, entry.destination);
    if (
      originDist > NEAREST_ORIGIN_METERS ||
      destinationDist > NEAREST_DESTINATION_METERS
    ) {
      continue;
    }
    const score = originDist + destinationDist * 2;
    if (!best || score < best.score) best = { entry, score };
  }

  return best ? { plans: best.entry.plans, savedAt: best.entry.savedAt } : null;
}

/** Pide almacenamiento persistente para que Android no expulse zonas/cachés. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      await navigator.storage.persist();
    }
  } catch {
    // Sin efecto: la caché sigue funcionando mientras el sistema la tolere.
  }
}
