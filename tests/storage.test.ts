import { describe, expect, it, vi } from "vitest";
import type {
  LatLng,
  RoutePlan,
  RouteStep,
  TravelMode,
} from "@/types/navigation";
import {
  cacheRouteOptions,
  getCachedRouteOptions,
  getNearestCachedRouteOptions,
  loadActiveRoute,
  requestPersistentStorage,
  routeCacheKey,
  saveActiveRoute,
} from "@/utils/storage";

const DAY_MS = 24 * 60 * 60 * 1000;
const ORIGIN: LatLng = { lat: 40.4168, lng: -3.7038 };
const DESTINATION: LatLng = { lat: 40.4897, lng: -3.6815 };
/** Metros por grado de latitud con R = 6 371 000 m (el mismo haversine). */
const METERS_PER_DEGREE_LAT = 111194.92664455873;

/** Punto desplazado `meters` al norte desde `point`. */
function north(point: LatLng, meters: number): LatLng {
  return { lat: point.lat + meters / METERS_PER_DEGREE_LAT, lng: point.lng };
}

function makeStep(id: string, at: LatLng): RouteStep {
  return {
    id,
    kind: "depart",
    valhallaType: 1,
    instruction: "Sal hacia el norte",
    action: "Sal",
    shortInstruction: "Sal",
    voiceInstruction: "sal hacia el norte",
    streetName: "",
    distanceMeters: 1000,
    durationSeconds: 60,
    beginShapeIndex: 0,
    endShapeIndex: 2,
    beginAlongMeters: 0,
    endAlongMeters: 1000,
    location: at,
  };
}

function makePlan(
  id: string,
  origin: LatLng = ORIGIN,
  destination: LatLng = DESTINATION,
  mode: TravelMode = "auto",
): RoutePlan {
  return {
    id,
    mode,
    shape: [
      origin,
      {
        lat: (origin.lat + destination.lat) / 2,
        lng: (origin.lng + destination.lng) / 2,
      },
      destination,
    ],
    steps: [makeStep(`${id}-step`, origin)],
    distanceMeters: 9000,
    durationSeconds: 900,
    origin,
    destination,
    destinationLabel: "Destino",
    label: `Ruta ${id}`,
    isPrimary: true,
    createdAt: 0,
    warnings: {},
  };
}

/** Reloj controlable: `save*` usa Date.now() al guardar y al validar TTL. */
function controlNow(start: number) {
  let current = start;
  vi.spyOn(Date, "now").mockImplementation(() => current);
  return {
    set(value: number) {
      current = value;
    },
    advance(ms: number) {
      current += ms;
    },
  };
}

const ls = () => window.localStorage;

function seedLegacy(key: string, plans: RoutePlan[], savedAt: number): void {
  ls().setItem(
    "caminos:last-route-options",
    JSON.stringify({ key, plans, savedAt }),
  );
}

function seedCacheEntries(entries: unknown[]): void {
  ls().setItem("caminos:route-cache-v2", JSON.stringify(entries));
}

function storedEntry(
  key: string,
  plan: RoutePlan,
  savedAt: number,
): Record<string, unknown> {
  return {
    key,
    plans: [plan],
    savedAt,
    origin: plan.origin,
    destination: plan.destination,
    mode: plan.mode,
    avoids: { tolls: false, highways: false, ferries: false },
  };
}

describe("routeCacheKey", () => {
  it("redondea las coordenadas a 3 decimales (~100 m)", () => {
    const a = routeCacheKey(
      { lat: 40.41681, lng: -3.70381 },
      DESTINATION,
      "auto",
    );
    const b = routeCacheKey(
      { lat: 40.41684, lng: -3.70384 },
      DESTINATION,
      "auto",
    );
    const c = routeCacheKey(
      { lat: 40.4164, lng: -3.7038 },
      DESTINATION,
      "auto",
    );
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("incluye el modo como prefijo", () => {
    expect(routeCacheKey(ORIGIN, DESTINATION, "motorcycle")).toMatch(/^motorcycle:/);
    expect(routeCacheKey(ORIGIN, DESTINATION, "pedestrian")).toMatch(/^pedestrian:/);
  });

  it("añade el sufijo de evitares solo si hay alguno activo", () => {
    const conEvitar = routeCacheKey(ORIGIN, DESTINATION, "auto", {
      tolls: true,
      ferries: true,
    });
    expect(conEvitar.endsWith("|evita:t1h0f1")).toBe(true);

    const sinEvitar = routeCacheKey(ORIGIN, DESTINATION, "auto");
    expect(sinEvitar.includes("|evita:")).toBe(false);

    const todoFalso = routeCacheKey(ORIGIN, DESTINATION, "auto", {
      tolls: false,
      highways: false,
      ferries: false,
    });
    expect(todoFalso).toBe(sinEvitar);
  });
});

describe("caché exacta de opciones de ruta", () => {
  it("guarda y recupera por clave", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    const plan = makePlan("p1");
    await cacheRouteOptions(key, [plan]);

    const found = await getCachedRouteOptions(key);
    expect(found?.plans.map((p) => p.id)).toEqual(["p1"]);
    expect(found?.savedAt).toBeTypeOf("number");
  });

  it("no devuelve nada para una clave desconocida ni guarda sin planes", async () => {
    await cacheRouteOptions("auto:x>y", []);
    expect(await getCachedRouteOptions("auto:x>y")).toBeNull();
    expect(await getCachedRouteOptions("auto:otra>clave")).toBeNull();
  });

  it("re-guardar la misma clave reemplaza las opciones anteriores", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("vieja")]);
    await cacheRouteOptions(key, [makePlan("nueva")]);

    const found = await getCachedRouteOptions(key);
    expect(found?.plans.map((p) => p.id)).toEqual(["nueva"]);
  });

  it("conserva como máximo 6 trayectos (el más antiguo se expulsa)", async () => {
    const keys: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const destination = north(DESTINATION, i * 2000);
      const key = routeCacheKey(ORIGIN, destination, "auto");
      keys.push(key);
      await cacheRouteOptions(key, [makePlan(`p${i}`, ORIGIN, destination)]);
    }

    expect(await getCachedRouteOptions(keys[0])).toBeNull();
    expect((await getCachedRouteOptions(keys[6]))?.plans[0].id).toBe("p6");
    expect((await getCachedRouteOptions(keys[1]))?.plans[0].id).toBe("p1");
  });

  it("las entradas caducan a los 7 días", async () => {
    const t0 = 1_700_000_000_000;
    const clock = controlNow(t0);
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("p1")]);

    clock.advance(6 * DAY_MS);
    expect(await getCachedRouteOptions(key)).not.toBeNull();

    clock.advance(2 * DAY_MS);
    expect(await getCachedRouteOptions(key)).toBeNull();
  });
});

describe("caché por cercanía (fallback offline)", () => {
  it("encuentra la ruta con el origen a 500 m y el destino a 200 m", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("p1")]);

    const found = await getNearestCachedRouteOptions(
      north(ORIGIN, 500),
      north(DESTINATION, 200),
      "auto",
    );
    expect(found?.plans[0].id).toBe("p1");
  });

  it("rechaza si el origen está a más de 750 m", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("p1")]);

    const found = await getNearestCachedRouteOptions(
      north(ORIGIN, 900),
      DESTINATION,
      "auto",
    );
    expect(found).toBeNull();
  });

  it("rechaza si el destino está a más de 300 m", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("p1")]);

    const found = await getNearestCachedRouteOptions(
      ORIGIN,
      north(DESTINATION, 400),
      "auto",
    );
    expect(found).toBeNull();
  });

  it("rechaza si el modo es distinto", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    await cacheRouteOptions(key, [makePlan("p1")]);

    const found = await getNearestCachedRouteOptions(
      ORIGIN,
      DESTINATION,
      "motorcycle",
    );
    expect(found).toBeNull();
  });

  it("exige los mismos evitares cuando se pasan; sin pasarlos, acepta cualquiera", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto", { tolls: true });
    await cacheRouteOptions(key, [makePlan("p1")]);

    const sinPeajes = await getNearestCachedRouteOptions(
      ORIGIN,
      DESTINATION,
      "auto",
      { tolls: false, highways: false, ferries: false },
    );
    expect(sinPeajes).toBeNull();

    const conPeajes = await getNearestCachedRouteOptions(
      ORIGIN,
      DESTINATION,
      "auto",
      { tolls: true },
    );
    expect(conPeajes?.plans[0].id).toBe("p1");

    const sinFiltro = await getNearestCachedRouteOptions(
      ORIGIN,
      DESTINATION,
      "auto",
    );
    expect(sinFiltro?.plans[0].id).toBe("p1");
  });

  it("elige la mejor puntuación, con el destino pesando el doble", async () => {
    // Cerca en origen (0 m) pero destino a 200 m → puntuación 400.
    await cacheRouteOptions(routeCacheKey(ORIGIN, north(DESTINATION, 200), "auto"), [
      makePlan("origen-cerca", ORIGIN, north(DESTINATION, 200)),
    ]);
    // Origen a 300 m, destino exacto → puntuación 300: gana pese a estar
    // más lejos en origen, porque la distancia al destino pesa doble.
    await cacheRouteOptions(
      routeCacheKey(north(ORIGIN, 300), DESTINATION, "auto"),
      [makePlan("destino-exacto", north(ORIGIN, 300), DESTINATION)],
    );

    const found = await getNearestCachedRouteOptions(ORIGIN, DESTINATION, "auto");
    expect(found?.plans[0].id).toBe("destino-exacto");
  });

  it("sin caché guardada devuelve null", async () => {
    expect(
      await getNearestCachedRouteOptions(ORIGIN, DESTINATION, "auto"),
    ).toBeNull();
  });
});

describe("migración desde la caché v1 (entrada única)", () => {
  it("migra la entrada antigua y recupera sus evitares de la clave", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto", {
      highways: true,
      ferries: true,
    });
    seedLegacy(key, [makePlan("legacy")], Date.now());

    const exact = await getCachedRouteOptions(key);
    expect(exact?.plans[0].id).toBe("legacy");

    const nearest = await getNearestCachedRouteOptions(
      north(ORIGIN, 300),
      DESTINATION,
      "auto",
      { highways: true, ferries: true },
    );
    expect(nearest?.plans[0].id).toBe("legacy");

    const sinEvitar = await getNearestCachedRouteOptions(
      ORIGIN,
      DESTINATION,
      "auto",
      { highways: false, ferries: false },
    );
    expect(sinEvitar).toBeNull();
  });

  it("ignora la entrada antigua si sus planes no son válidos", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    const invalid = makePlan("legacy");
    invalid.shape = [ORIGIN];
    seedLegacy(key, [invalid], Date.now());

    expect(await getCachedRouteOptions(key)).toBeNull();
  });

  it("ignora la entrada antigua si ha caducado", async () => {
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");
    seedLegacy(key, [makePlan("legacy")], Date.now() - 8 * DAY_MS);

    expect(await getCachedRouteOptions(key)).toBeNull();
  });

  it("la caché v2 tiene precedencia sobre la entrada v1", async () => {
    const keyV2 = routeCacheKey(ORIGIN, DESTINATION, "auto");
    const keyV1 = routeCacheKey(ORIGIN, north(DESTINATION, 5000), "auto");
    seedCacheEntries([
      storedEntry(keyV2, makePlan("v2"), Date.now()),
    ]);
    seedLegacy(keyV1, [makePlan("v1")], Date.now());

    expect((await getCachedRouteOptions(keyV2))?.plans[0].id).toBe("v2");
    expect(await getCachedRouteOptions(keyV1)).toBeNull();
  });
});

describe("datos corruptos en la caché", () => {
  it("un JSON corrupto no rompe la lectura y se puede volver a guardar", async () => {
    ls().setItem("caminos:route-cache-v2", "{esto-no-es-json");
    const key = routeCacheKey(ORIGIN, DESTINATION, "auto");

    expect(await getCachedRouteOptions(key)).toBeNull();

    await cacheRouteOptions(key, [makePlan("p1")]);
    expect((await getCachedRouteOptions(key))?.plans[0].id).toBe("p1");
  });

  it("filtra las entradas con planes inválidos conservando las válidas", async () => {
    const invalidPlan = makePlan("mala");
    invalidPlan.steps = [];
    const validPlan = makePlan("buena");
    const keyBad = routeCacheKey(ORIGIN, north(DESTINATION, 1000), "auto");
    const keyGood = routeCacheKey(ORIGIN, DESTINATION, "auto");
    seedCacheEntries([
      storedEntry(keyBad, invalidPlan, Date.now()),
      storedEntry(keyGood, validPlan, Date.now()),
    ]);

    expect(await getCachedRouteOptions(keyBad)).toBeNull();
    expect((await getCachedRouteOptions(keyGood))?.plans[0].id).toBe("buena");
  });
});

describe("ruta activa", () => {
  it("guarda y carga la ruta activa", async () => {
    await saveActiveRoute(makePlan("activa"));

    const loaded = await loadActiveRoute();
    expect(loaded?.plan.id).toBe("activa");
  });

  it("caduca a las 6 horas y se borra", async () => {
    const t0 = 1_700_000_000_000;
    const clock = controlNow(t0);
    await saveActiveRoute(makePlan("activa"));

    clock.set(t0 + 7 * 60 * 60 * 1000);
    expect(await loadActiveRoute()).toBeNull();
    expect(ls().getItem("caminos:active")).toBeNull();
  });

  it("descarta una ruta activa con plan inválido", async () => {
    const invalid = makePlan("mala");
    invalid.shape = [ORIGIN];
    await saveActiveRoute(invalid);

    expect(await loadActiveRoute()).toBeNull();
  });
});

describe("requestPersistentStorage", () => {
  it("no falla si navigator.storage no existe", async () => {
    await expect(requestPersistentStorage()).resolves.toBeUndefined();
  });

  it("llama a navigator.storage.persist si está disponible", async () => {
    const persist = vi.fn(async () => true);
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", {
      value: { storage: { persist } },
      configurable: true,
    });
    try {
      await requestPersistentStorage();
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      if (original) {
        Object.defineProperty(globalThis, "navigator", original);
      } else {
        delete (globalThis as { navigator?: unknown }).navigator;
      }
    }
  });
});
