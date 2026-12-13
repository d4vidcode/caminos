/* Caminos service worker: app shell y teselas del mapa en caché. */
const VERSION = "caminos-v55";
const STATIC_CACHE = `${VERSION}-static`;
const TILE_CACHE = "caminos-tiles-v3";
// Incluye las zonas offline descargadas por el usuario (Ajustes → Mapa);
// al superarse, se retiran primero las teselas más antiguas.
const MAX_TILES = 8000;
const PRECACHE = [
  "/",
  "/manifest.json",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

// Proveedores de teselas que ofrece la configuración. Solo hosts sin clave API.
const TILE_HOSTS = [
  "arcgisonline.com",
  "tile.openstreetmap.org",
  "tile.opentopomap.org",
  "tile-cyclosm.openstreetmap.fr",
  "tile.openstreetmap.fr",
  // Mapa Inter: teselas vectoriales (.pbf) y estilo de OpenFreeMap, y las
  // teselas DEM de terreno de Mapterhorn.
  "openfreemap.org",
  "tiles.mapterhorn.com",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        PRECACHE.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => undefined),
        ),
      );
      // Sin skipWaiting: la página muestra «Nueva versión — Recargar» y el
      // usuario decide cuándo saltar (ver ServiceWorkerRegister).
    })(),
  );
});

// La página pide el salto a la versión en espera al pulsar «Recargar».
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== TILE_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  await Promise.all(keys.slice(0, excess).map((request) => cache.delete(request)));
}

function isTileRequest(url) {
  // Estos hosts solo sirven teselas del mapa, así que cualquier ruta vale.
  return TILE_HOSTS.some((host) => url.hostname.endsWith(host));
}

let tilePutsSinceTrim = 0;

async function cacheFirstTile(request) {
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      try {
        await cache.put(request, response.clone());
      } catch {
        // Una respuesta opaca rechazada por la caché no debe romper la tesela.
      }
      tilePutsSinceTrim += 1;
      if (tilePutsSinceTrim >= 50) {
        tilePutsSinceTrim = 0;
        void trimCache(TILE_CACHE, MAX_TILES);
      }
    }
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Tile offline" });
  }
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Asset offline" });
  }
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(STATIC_CACHE);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);

  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.ok) {
      await cache.put(request, response.clone());
      return response;
    }

    // Algunos proxies devuelven 502 en lugar de rechazar la petición cuando
    // no hay red. En ese caso también queremos servir el shell guardado.
    return (
      (await cache.match(request)) ||
      (await cache.match("/")) ||
      response
    );
  } catch {
    return (
      (await cache.match(request)) ||
      (await cache.match("/")) ||
      new Response(
        "<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><body style=\"background:#09090b;color:#fff;font-family:system-ui;padding:24px\"><h1>Caminos</h1><p>Sin conexión. Abre la app una vez con internet para guardar el mapa y la interfaz.</p></body></html>",
        { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 200 },
      )
    );
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (isTileRequest(url)) {
    event.respondWith(cacheFirstTile(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (url.pathname === "/sw.js") return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirstAsset(request));
    return;
  }

  if (
    url.pathname === "/manifest.json" ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/favicon.svg"
  ) {
    event.respondWith(cacheFirstAsset(request));
  }
});
