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
const ACTIVE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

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

export async function cacheRouteOptions(
  key: string,
  plans: RoutePlan[],
): Promise<void> {
  if (!plans.length) return;
  const value: RouteCacheEntry & { key: string } = {
    key,
    plans,
    savedAt: Date.now(),
  };
  const saved = await idbSet(ROUTE_CACHE_KEY, value);
  if (!saved) lsSet(ROUTE_CACHE_KEY, value);
}

export async function getCachedRouteOptions(
  key: string,
): Promise<RouteCacheEntry | null> {
  const stored =
    (await idbGet<RouteCacheEntry & { key: string }>(ROUTE_CACHE_KEY)) ??
    lsGet<RouteCacheEntry & { key: string }>(ROUTE_CACHE_KEY);

  if (!stored || stored.key !== key) return null;
  if (Date.now() - stored.savedAt > CACHE_TTL_MS) return null;
  if (!stored.plans?.length || !stored.plans.every(isValidPlan)) return null;

  return { plans: stored.plans, savedAt: stored.savedAt };
}
