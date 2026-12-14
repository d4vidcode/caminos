"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { NavigationScreen } from "@/components/NavigationScreen";
import { PlannerScreen, type GpsStatus } from "@/components/PlannerScreen";
import type { StopViaPoint } from "@/components/RouteStops";
import { SettingsProvider } from "@/contexts/SettingsContext";
import { ToastProvider, useToast } from "@/components/ToastProvider";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { primeAudio } from "@/services/audio";
import { primeWakeLock } from "@/hooks/useWakeLock";
import {
  getCurrentPosition,
  geolocationErrorMessage,
  type GeoFix,
} from "@/services/geolocation";
import { reverseAddress } from "@/services/nominatim";
import { primeSpeech, speak } from "@/services/speech";
import {
  fetchRoutes,
  RoutingError,
  routingErrorMessage,
} from "@/services/valhalla";
import type {
  CachedRoute,
  LatLng,
  Place,
  RoutePlan,
  TravelMode,
} from "@/types/navigation";
import {
  cacheRouteOptions,
  clearActiveRoute,
  getCachedRouteOptions,
  getNearestCachedRouteOptions,
  loadActiveRoute,
  requestPersistentStorage,
  routeCacheKey,
  saveActiveRoute,
} from "@/utils/storage";
import { prefetchRouteTiles } from "@/utils/tilePrefetch";
import { loadSettings } from "@/utils/settingsStorage";
import { parseShareParams } from "@/utils/shareLink";
import {
  addRecents,
  loadFavorites,
  loadRecents,
  placeKey,
  saveFavorites,
  saveRecents,
  toStoredPlace,
  type FavoriteSlot,
  type Favorites,
  type StoredPlace,
} from "@/utils/placesStorage";
import { getMapStyle } from "@/types/settings";

interface SearchOverrides {
  origin?: Place;
  destination?: Place;
  mode?: TravelMode;
  /** Punto de paso intermedio (parada elegida): fuerza la ruta por ahí. */
  viaPoint?: LatLng;
  viaLabel?: string;
}

function NavigationAppInner() {
  const online = useOnlineStatus();

  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [userLocation, setUserLocation] = useState<Place | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("idle");
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);

  const [plans, setPlans] = useState<RoutePlan[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<RoutePlan | null>(null);
  const [resume, setResume] = useState<CachedRoute | null>(null);
  const [favorites, setFavorites] = useState<Favorites>(loadFavorites);
  const [recents, setRecents] = useState<StoredPlace[]>(loadRecents);
  // Atajo PWA («Ir a casa» / «Ir al trabajo» del icono): slot pendiente de
  // aplicar cuando el favorito y el origen (GPS) estén disponibles.
  const [shortcutGo, setShortcutGo] = useState<FavoriteSlot | null>(null);
  const shortcutAppliedRef = useRef(false);
  const shortcutSearchedRef = useRef(false);
  const shortcutWarnedRef = useRef(false);
  // Modo de un enlace compartido: manda sobre el de Ajustes en esta sesión.
  const sharedModeRef = useRef<TravelMode | null>(null);

  const showToast = useToast();

  const abortRef = useRef<AbortController | null>(null);
  const autoLocatedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void requestPersistentStorage();
    loadActiveRoute()
      .then((entry) => {
        if (!cancelled && entry) setResume(entry);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const locate = useCallback(
    async (
      forceOrigin: boolean,
      requireHighAccuracy = false,
      showToastForGps = false,
      targetField: "origin" | "destination" = "origin"
    ): Promise<Place | null> => {
      setGpsStatus("locating");
      setGpsMessage(null);

      const applyFix = (fix: GeoFix): Place => {
        const gpsPlace: Place = {
          lat: fix.position.lat,
          lng: fix.position.lng,
          label: "Mi ubicación",
          source: "gps",
        };

        setUserLocation(gpsPlace);
        setAccuracy(fix.accuracy);
        setGpsStatus("ready");

        if (targetField === "destination") {
          setDestination(gpsPlace);
        } else {
          setOrigin((previous) => {
            if (!forceOrigin && previous && previous.source === "search") {
              return previous;
            }
            return gpsPlace;
          });
        }

        void reverseAddress(fix.position).then((detail) => {
          if (!detail) return;
          if (targetField === "destination") {
            setDestination((previous) =>
              previous && previous.source === "gps"
                ? { ...previous, detail }
                : previous,
            );
          } else {
            setOrigin((previous) =>
              previous && previous.source === "gps"
                ? { ...previous, detail }
                : previous,
            );
          }
        });

        return gpsPlace;
      };

      if (showToastForGps) {
        const promise = (async (): Promise<GeoFix> => {
          try {
            return await getCurrentPosition({
              timeout: 8_000,
              maximumAge: 0,
              requireHighAccuracy: true,
            });
          } catch {
            // Fallback: en interiores la alta precisión suele fallar o dar
            // >100 m; una posición aproximada sí permite setear el campo.
            return getCurrentPosition({
              timeout: 12_000,
              maximumAge: 30_000,
              requireHighAccuracy: false,
            });
          }
        });

        let capturedPlace: Place | null = null;
        showToast.promise(promise, {
          loading: "Obteniendo GPS",
          success: (fix: GeoFix) => {
            capturedPlace = applyFix(fix);
            return [
              "Ubicación lista",
              `Precisión ${fix.accuracy?.toFixed(0) ?? "?"}m`,
            ];
          },
          error: (error: unknown) => {
            setGpsStatus("error");
            setGpsMessage(geolocationErrorMessage(error));
            return [
              "GPS no disponible",
              error instanceof Error ? error.message : "Error desconocido",
            ];
          },
        });
        try {
          await promise;
        } catch {
          // El estado de error ya se actualizó en el toast.
        }
        return capturedPlace;
      }

      try {
        const fix = await getCurrentPosition({
          timeout: 15_000,
          maximumAge: requireHighAccuracy ? 0 : 5_000,
          requireHighAccuracy,
        });
        return applyFix(fix);
      } catch (reason) {
        setGpsStatus("error");
        setGpsMessage(geolocationErrorMessage(reason));
        return null;
      }
    },
    [showToast],
  );

  // Enlace compartido (?o=…&d=…&m=…): deja el planificador preparado.
  // Va antes de la localización automática para que el origen compartido
  // (source "search") no lo pise el fix GPS al resolverse.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const go = params.get("go");
    if (go === "home" || go === "work") {
      setShortcutGo(go);
    } else if (go != null) {
      // Valor desconocido: se ignora y se limpia de la URL.
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }

    const shared = parseShareParams(window.location.search);
    if (!shared) {
      // Sin enlace compartido, el parámetro del atajo ya se consumió arriba.
      if (go === "home" || go === "work") {
        window.history.replaceState(null, "", window.location.pathname);
      }
      return;
    }
    setOrigin(shared.origin);
    setDestination(shared.destination);
    if (shared.mode) sharedModeRef.current = shared.mode;
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (autoLocatedRef.current) return;
    autoLocatedRef.current = true;
    // Primera vez: no exigimos alta precisión para no bloquear al usuario
    void locate(false, false);
  }, [locate]);

  const searchRoutes = useCallback(
    async (overrides: SearchOverrides = {}) => {
      const from = overrides.origin ?? origin;
      const to = overrides.destination ?? destination;

      if (!from || !to) {
        setError("Necesitas un origen y un destino para calcular la ruta.");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      // NavigationAppInner está fuera del SettingsProvider: se leen los
      // evitares guardados igual que el estilo para las teselas.
      const savedSettings = await loadSettings();
      const avoids = {
        tolls: savedSettings?.avoidTolls ?? false,
        highways: savedSettings?.avoidHighways ?? false,
        ferries: savedSettings?.avoidFerries ?? false,
      };
      // Modo: override explícito > enlace compartido > Ajustes > auto.
      const searchMode: TravelMode =
        overrides.mode ??
        sharedModeRef.current ??
        savedSettings?.travelMode ??
        "auto";

      const key = routeCacheKey(from, to, searchMode, avoids);

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (overrides.viaPoint) {
          // Con parada no vale la ruta directa cacheada: mostrar otra ruta
          // etiquetada como “con parada” sería engañoso. Error explícito.
          setError(
            "Sin conexión: no se puede recalcular pasando por la parada.",
          );
          setLoading(false);
          return;
        }

        const cached =
          (await getCachedRouteOptions(key)) ??
          (await getNearestCachedRouteOptions(from, to, searchMode, avoids));
        if (controller.signal.aborted) return;

        if (cached) {
          setPlans(cached.plans);
          setSelectedRouteId(cached.plans[0]?.id ?? null);
          setError(
            "Sin conexión. Usando la última ruta guardada para esta búsqueda.",
          );
        } else {
          setError(
            "Sin conexión. Conecta a internet para calcular una ruta nueva.",
          );
        }
        setLoading(false);
        return;
      }

      // Si la petición falla por red/timeout (túnel, sin datos) aunque
      // navigator.onLine diga que hay conexión, se sirve la ruta guardada.
      let servedFromCache = false;
      const promise = fetchRoutes({
        origin: from,
        destination: to,
        mode: searchMode,
        destinationLabel: to.label,
        alternates: overrides.viaPoint ? 0 : 3,
        viaPoint: overrides.viaPoint,
        signal: controller.signal,
        avoidTolls: avoids.tolls,
        avoidHighways: avoids.highways,
        avoidFerries: avoids.ferries,
      })
        .then((result) => {
          if (controller.signal.aborted) throw new Error("Aborted");
          if (!result.length) throw new Error("Sin rutas");
          return result;
        })
        .catch(async (error: unknown) => {
          if (overrides.viaPoint || controller.signal.aborted) throw error;
          const offlineCapable =
            error instanceof RoutingError &&
            (error.code === "network" || error.code === "timeout");
          if (!offlineCapable) throw error;
          const cached =
            (await getCachedRouteOptions(key)) ??
            (await getNearestCachedRouteOptions(from, to, searchMode, avoids));
          if (!cached || controller.signal.aborted) throw error;
          servedFromCache = true;
          return cached.plans;
        });

      showToast.promise(promise, {
        loading: "Calculando ruta",
        success: (routes: RoutePlan[]) => {
          setPlans(routes);
          setSelectedRouteId(routes[0].id);
          if (!overrides.viaPoint && !servedFromCache) {
            // Una ruta con parada no debe contaminar la caché de la ruta
            // directa A→B ni los recientes: se guardaría como si fuera directa.
            setRecents((previous) => {
              const next = addRecents(previous, [to, from]);
              if (next !== previous) saveRecents(next);
              return next;
            });
            void cacheRouteOptions(key, routes);
          }
          // Poblar la caché de teselas del corredor de TODAS las alternativas
          // para navegar sin conexión elija la que elija el usuario.
          // NavigationAppInner está fuera del SettingsProvider: se lee el estilo guardado.
          if (!servedFromCache) {
            void loadSettings()
              .then((saved) =>
                prefetchRouteTiles(
                  routes.map((plan) => plan.shape),
                  getMapStyle(saved?.mapStyle ?? "esri-dark"),
                ),
              )
              .catch(() => undefined);
          }
          setLoading(false);
          if (servedFromCache) {
            return [
              "Sin conexión con el servidor de rutas",
              "Mostrando la ruta guardada para este trayecto",
            ];
          }
          if (overrides.viaPoint) {
            return [
              "Ruta con parada calculada",
              overrides.viaLabel ?? "Pasando por la parada elegida",
            ];
          }
          return [
            "Ruta calculada",
            `${routes.length} alternativa${routes.length > 1 ? "s" : ""} encontrada${routes.length > 1 ? "s" : ""}`,
          ];
        },
        error: (error: unknown) => {
          setLoading(false);
          return [
            "Error al calcular ruta",
            error instanceof Error ? error.message : "Error desconocido",
          ];
        },
      });
    },
    [destination, origin, showToast],
  );

  // Atajo PWA: aplica el favorito como destino y, en cuanto haya origen
  // (normalmente el GPS automático), calcula la ruta directamente.
  useEffect(() => {
    if (!shortcutGo) return;

    const slotLabel = shortcutGo === "home" ? "Casa" : "Trabajo";
    const favorite = favorites[shortcutGo];

    if (!favorite) {
      if (!shortcutWarnedRef.current) {
        shortcutWarnedRef.current = true;
        showToast(`Todavía no tienes guardado ${slotLabel}`, {
          description: `Escribe el destino una vez y mantén pulsado el chip ${slotLabel} para guardarlo.`,
        });
      }
      setShortcutGo(null);
      return;
    }

    const favoritePlace: Place = { ...favorite, source: "search" };

    if (!destination || placeKey(destination) !== placeKey(favoritePlace)) {
      if (!shortcutAppliedRef.current) {
        shortcutAppliedRef.current = true;
        setDestination(favoritePlace);
      } else {
        // El usuario cambió el destino a mano mientras llegaba el origen:
        // el atajo deja de mandar.
        setShortcutGo(null);
      }
      return;
    }

    if (origin && !shortcutSearchedRef.current) {
      shortcutSearchedRef.current = true;
      setShortcutGo(null);
      void searchRoutes({ origin, destination: favoritePlace });
    }
  }, [shortcutGo, favorites, destination, origin, searchRoutes, showToast]);

  const handleSearchRouteVia = (stop: StopViaPoint) => {
    if (!origin || !destination) return;
    void searchRoutes({
      viaPoint: { lat: stop.lat, lng: stop.lng },
      viaLabel: stop.label,
    });
  };

  const clearPlans = () => {
    setPlans([]);
    setSelectedRouteId(null);
  };

  const handleOriginSelect = (place: Place | null) => {
    setOrigin(place);
    clearPlans();
    setError(null);
  };

  const handleDestinationSelect = (place: Place | null) => {
    setDestination(place);
    clearPlans();
    setError(null);
  };

  const handleApplyStoredPlace = (place: StoredPlace) => {
    if (origin && placeKey(origin) === placeKey(place)) {
      showToast("Ese lugar ya es tu origen", {
        description: "Elige otro destino o intercambia origen y destino.",
      });
      return;
    }
    handleDestinationSelect({ ...place, source: "search" });
  };

  const handleAssignFavorite = (slot: FavoriteSlot) => {
    const slotLabel = slot === "home" ? "Casa" : "Trabajo";
    const candidate =
      destination?.source === "search"
        ? destination
        : origin?.source === "search"
          ? origin
          : null;

    if (!candidate) {
      showToast("Todavía no hay un destino que guardar", {
        description: `Busca un destino y luego toca ${slotLabel} en modo Editar para guardarlo aquí.`,
      });
      return;
    }

    const next: Favorites = {
      ...favorites,
      [slot]: toStoredPlace(candidate),
    };
    setFavorites(next);
    saveFavorites(next);
    showToast(`${slotLabel} guardado`, {
      description: candidate.label,
    });
  };

  const handleClearFavorite = (slot: FavoriteSlot) => {
    const slotLabel = slot === "home" ? "Casa" : "Trabajo";
    const removed = favorites[slot];
    const next: Favorites = { ...favorites, [slot]: null };
    setFavorites(next);
    saveFavorites(next);
    showToast(`${slotLabel} borrado`, {
      description: removed?.label ?? "Favorito vacío",
    });
  };

  const handleAssignFavoritePlace = (slot: FavoriteSlot, place: StoredPlace) => {
    const slotLabel = slot === "home" ? "Casa" : "Trabajo";
    const next: Favorites = { ...favorites, [slot]: place };
    setFavorites(next);
    saveFavorites(next);
    showToast(`${slotLabel} guardado`, { description: place.label });
  };

  const handleRenameStoredPlace = (place: StoredPlace, newLabel: string) => {
    const label = newLabel.trim().slice(0, 60);
    if (!label) return;
    const key = placeKey(place);

    setFavorites((previous) => {
      const next: Favorites = {
        home:
          previous.home && placeKey(previous.home) === key
            ? { ...previous.home, label }
            : previous.home,
        work:
          previous.work && placeKey(previous.work) === key
            ? { ...previous.work, label }
            : previous.work,
      };
      saveFavorites(next);
      return next;
    });
    setRecents((previous) => {
      const next = previous.map((item) =>
        placeKey(item) === key ? { ...item, label } : item,
      );
      saveRecents(next);
      return next;
    });
    showToast("Lugar renombrado", { description: label });
  };

  const handleRemoveRecent = (place: StoredPlace) => {
    setRecents((previous) => {
      const next = previous.filter(
        (item) => placeKey(item) !== placeKey(place),
      );
      saveRecents(next);
      return next;
    });
  };

  const handleUseMyLocationForField = async (
    field: "origin" | "destination",
  ) => {
    const place = await locate(field === "origin", true, true, field);
    if (!place) return;

    if (field === "destination") {
      handleDestinationSelect(place);
    } else {
      handleOriginSelect(place);
    }

    if (plans.length > 0) {
      const nextOrigin = field === "origin" ? place : origin;
      const nextDestination = field === "destination" ? place : destination;
      if (nextOrigin && nextDestination) {
        setPlans([]);
        setSelectedRouteId(null);
        void searchRoutes({
          origin: nextOrigin,
          destination: nextDestination,
        });
      }
    }
  };

  const handleClearOrigin = () => {
    setOrigin(null);
    clearPlans();
    setError(null);
  };

  const handleClearDestination = () => {
    setDestination(null);
    clearPlans();
    setError(null);
  };

  const handleUseMyLocation = async () => {
    await locate(true, true, true);

    // The toast handles the GPS, but we need to check if plans exist and recalculate
    // The toast callback sets origin, so we can just trigger search if needed
    if (plans.length > 0 && destination && origin?.source === "gps") {
      setPlans([]);
      setSelectedRouteId(null);
      void searchRoutes({ origin, destination });
    }
  };

  const handleStartNavigation = () => {
    const selected =
      plans.find((plan) => plan.id === selectedRouteId) ?? plans[0] ?? null;

    if (!selected) {
      setError("Primero calcula una ruta.");
      return;
    }

    const active: RoutePlan = {
      ...selected,
      destinationLabel: destination?.label ?? selected.destinationLabel,
    };

    void primeAudio();
    void primeWakeLock();
    primeSpeech();
    setActiveRoute(active);
    setResume(null);
    void saveActiveRoute(active);
    speak("Navegación iniciada.");
  };

  const handleResume = () => {
    if (!resume) return;
    void primeAudio();
    void primeWakeLock();
    primeSpeech();
    setActiveRoute(resume.plan);
    setResume(null);
    speak("Navegación reanudada.");
  };

  const handleDiscardResume = () => {
    setResume(null);
    void clearActiveRoute();
  };

  const handleRouteUpdate = useCallback((updated: RoutePlan) => {
    setActiveRoute(updated);
    void saveActiveRoute(updated);
  }, []);

  const handleFinish = useCallback(() => {
    setActiveRoute(null);
    setResume(null);
    setError(null);
    void clearActiveRoute();
  }, []);

  return (
    <SettingsProvider>
      {activeRoute ? (
        <NavigationScreen
          route={activeRoute}
          online={online}
          onRouteUpdate={handleRouteUpdate}
          onFinish={handleFinish}
        />
      ) : (
        <PlannerScreen
          online={online}
          origin={origin}
          destination={destination}
          userLocation={userLocation}
          accuracy={accuracy}
          gpsStatus={gpsStatus}
          gpsMessage={gpsMessage}
          plans={plans}
          selectedRouteId={selectedRouteId}
          loading={loading}
          error={error}
          resume={resume}
          onOriginSelect={handleOriginSelect}
          onDestinationSelect={handleDestinationSelect}
          onClearOrigin={handleClearOrigin}
          onClearDestination={handleClearDestination}
          onUseMyLocation={() => void handleUseMyLocation()}
          onUseMyLocationForField={handleUseMyLocationForField}
          onSearchRoutes={() => void searchRoutes()}
          onSelectRoute={setSelectedRouteId}
          onSearchRouteVia={handleSearchRouteVia}
          favorites={favorites}
          recents={recents}
          onApplyStoredPlace={handleApplyStoredPlace}
          onAssignFavorite={handleAssignFavorite}
          onClearFavorite={handleClearFavorite}
          onAssignFavoritePlace={handleAssignFavoritePlace}
          onRenameStoredPlace={handleRenameStoredPlace}
          onRemoveRecent={handleRemoveRecent}
          onStartNavigation={handleStartNavigation}
          onDismissError={() => setError(null)}
          onResume={handleResume}
          onDiscardResume={handleDiscardResume}
        />
      )}
    </SettingsProvider>
  );
}

export function NavigationApp() {
  return (
    <ToastProvider>
      <NavigationAppInner />
    </ToastProvider>
  );
}
