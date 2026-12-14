import { afterEach, beforeEach, vi } from "vitest";

/**
 * Almacenamiento en memoria con la interfaz `Storage` del navegador.
 * Cada test recibe uno vacío en `window.localStorage`.
 */
function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(String(key)) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(String(key));
    },
    setItem(key: string, value: string) {
      data.set(String(key), String(value));
    },
  };
}

beforeEach(() => {
  // Sin `indexedDB` en el objeto ventana: storage.ts usa su fallback a
  // localStorage, que es donde también vive la migración de la caché v1.
  const fakeWindow = { localStorage: createMemoryStorage() };
  Object.defineProperty(globalThis, "window", {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
