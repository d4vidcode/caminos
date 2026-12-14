"use client";

import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";

import type {
  CachedRoute,
  LatLng,
  Place,
  RoutePlan,
} from "@/types/navigation";
import { MapView } from "@/components/MapView";
import { RouteCards } from "@/components/RouteCards";
import { RouteStops, type StopViaPoint } from "@/components/RouteStops";
import { SearchBox, type StoredSearchPlace } from "@/components/SearchBox";
import { SettingsScreen } from "@/components/SettingsScreen";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CrosshairIcon,
  GearIcon,
  HistoryIcon,
  HomeIcon,
  NavigationIcon,
  PencilIcon,
  PinIcon,
  PlusIcon,
  RouteIcon,
  ShareIcon,
  SwapIcon,
  WorkIcon,
  XIcon,
} from "@/components/icons";
import { Button, Card, Spinner, Chip } from "@heroui/react";
import SlideToConfirm from "@/components/kokonutui/slide-to-confirm";
import {
  formatAccuracy,
  formatDistance,
  formatDurationCompact,
  formatRelativeTime,
} from "@/utils/format";
import { reverseAddress } from "@/services/nominatim";
import { useMapStyle, useSettings } from "@/contexts/SettingsContext";
import {
  placeKey,
  type FavoriteSlot,
  type Favorites,
  type StoredPlace,
} from "@/utils/placesStorage";
import { buildShareUrl } from "@/utils/shareLink";
import { useToast } from "@/components/ToastProvider";

export type GpsStatus = "idle" | "locating" | "ready" | "error";

interface PlannerScreenProps {
  online: boolean;
  origin: Place | null;
  destination: Place | null;
  userLocation: LatLng | null;
  accuracy: number | null;
  gpsStatus: GpsStatus;
  gpsMessage: string | null;
  plans: RoutePlan[];
  selectedRouteId: string | null;
  loading: boolean;
  error: string | null;
  resume: CachedRoute | null;
  onOriginSelect: (place: Place | null) => void;
  onDestinationSelect: (place: Place | null) => void;
  onClearOrigin: () => void;
  onClearDestination: () => void;
  onUseMyLocation: () => void;
  onUseMyLocationForField: (field: "origin" | "destination") => void;
  onSearchRoutes: () => void;
  onSelectRoute: (routeId: string) => void;
  /** Recalcula la ruta pasando por la parada elegida (Overpass). */
  onSearchRouteVia?: (stop: StopViaPoint) => void;
  favorites: Favorites;
  recents: StoredPlace[];
  onApplyStoredPlace: (place: StoredPlace) => void;
  onAssignFavorite: (slot: FavoriteSlot) => void;
  onClearFavorite: (slot: FavoriteSlot) => void;
  onAssignFavoritePlace: (slot: FavoriteSlot, place: StoredPlace) => void;
  onRenameStoredPlace: (place: StoredPlace, newLabel: string) => void;
  onRemoveRecent: (place: StoredPlace) => void;
  onStartNavigation: () => void;
  onDismissError: () => void;
  onResume: () => void;
  onDiscardResume: () => void;
}

/**
 * Chip Casa/Trabajo: toque = ir al favorito (o guardar el destino si está
 * vacío); pulsación larga (450 ms) o clic derecho = (re)guardar el destino
 * actual en ese hueco.
 */
function FavoriteChip({
  slotLabel,
  place,
  icon,
  editing,
  onApply,
  onAssign,
  onClear,
  onRename,
}: {
  slotLabel: string;
  place: StoredPlace | null;
  icon: ReactNode;
  editing: boolean;
  onApply: (place: StoredPlace) => void;
  onAssign: () => void;
  onClear: () => void;
  onRename: () => void;
}) {
  const timerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startLongPress = () => {
    longPressedRef.current = false;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      timerRef.current = null;
      onAssign();
    }, 450);
  };

  return (
    <span className="flex max-w-full items-center gap-0.5">
      <button
        type="button"
        aria-label={
          editing
            ? `Guardar el destino actual como ${slotLabel}`
            : place
              ? `${slotLabel}: ${place.label}. Toca para ir; mantén pulsado para actualizar.`
              : `Guardar ${slotLabel} desde el destino actual`
        }
        className={`flex min-h-[36px] max-w-full touch-manipulation select-none items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold [-webkit-touch-callout:none] lg:min-h-[40px] lg:px-3 ${
          place
            ? "border-neon/30 bg-neon/10 text-white"
            : "border-dashed border-white/20 bg-transparent text-muted"
        }`}
        onPointerDown={startLongPress}
        onPointerUp={clearTimer}
        onPointerLeave={clearTimer}
        onPointerCancel={clearTimer}
        onContextMenu={(event) => {
          event.preventDefault();
          onAssign();
        }}
        onClick={() => {
          if (longPressedRef.current) {
            longPressedRef.current = false;
            return;
          }
          if (editing) onAssign();
          else if (place) onApply(place);
          else onAssign();
        }}
      >
        <span className={`shrink-0 ${place ? "text-neon" : "text-muted"}`}>
          {icon}
        </span>
        <span className="truncate">
          {place ? `${slotLabel} · ${place.label}` : slotLabel}
        </span>
        {!place ? <PlusIcon className="h-3.5 w-3.5 shrink-0" /> : null}
      </button>
      {editing && place ? (
        <>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-neon/30 bg-neon/10 text-neon"
            onClick={onRename}
            aria-label={`Renombrar ${slotLabel}: ${place.label}`}
            title="Renombrar"
          >
            <PencilIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-red-300/30 bg-red-500/10 text-red-200"
            onClick={onClear}
            aria-label={`Borrar ${slotLabel}: ${place.label}`}
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </>
      ) : null}
    </span>
  );
}

export function PlannerScreen({
  online,
  origin,
  destination,
  userLocation,
  accuracy,
  gpsStatus,
  gpsMessage,
  plans,
  selectedRouteId,
  loading,
  error,
  resume,
  onOriginSelect,
  onDestinationSelect,
  onClearOrigin,
  onClearDestination,
  onUseMyLocation,
  onUseMyLocationForField,
  onSearchRoutes,
  onSelectRoute,
  onSearchRouteVia,
  favorites,
  recents,
  onApplyStoredPlace,
  onAssignFavorite,
  onClearFavorite,
  onAssignFavoritePlace,
  onRenameStoredPlace,
  onRemoveRecent,
  onStartNavigation,
  onDismissError,
  onResume,
  onDiscardResume,
}: PlannerScreenProps) {
  const selectedPlan =
    plans.find((plan) => plan.id === selectedRouteId) ?? plans[0] ?? null;
  // Favoritos + recientes para el desplegable de búsqueda (también offline).
  const storedPlaces: StoredSearchPlace[] = [
    ...(favorites.home
      ? [{ place: favorites.home, kind: "home" as const }]
      : []),
    ...(favorites.work
      ? [{ place: favorites.work, kind: "work" as const }]
      : []),
    ...recents
      .filter(
        (place) =>
          (!favorites.home || placeKey(place) !== placeKey(favorites.home)) &&
          (!favorites.work || placeKey(place) !== placeKey(favorites.work)),
      )
      .map((place) => ({ place, kind: "recent" as const })),
  ];
  const canSearch = Boolean(origin && destination) && !loading;

  const handleSwap = () => {
    if (!origin && !destination) return;
    onOriginSelect(destination);
    onDestinationSelect(origin);
  };

  const handleShareRoute = async () => {
    if (!origin || !destination) return;
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const url = buildShareUrl(origin, destination, settings.travelMode, baseUrl);
    const text = `Ruta en Caminos: ${origin.label} → ${destination.label}`;

    const copyLink = async () => {
      try {
        await navigator.clipboard.writeText(url);
        showToast("Enlace copiado", {
          description: "Ábrelo en otro móvil para ver la ruta ya preparada.",
        });
      } catch {
        showToast("Comparte este enlace", { description: url });
      }
    };

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Caminos — ruta", text, url });
      } catch (shareError) {
        // AbortError = el usuario canceló la hoja de compartir.
        if ((shareError as Error)?.name !== "AbortError") {
          await copyLink();
        }
      }
    } else {
      await copyLink();
    }
  };
  const [showSettings, setShowSettings] = useState(false);
  const [placesEditing, setPlacesEditing] = useState(false);
  const [renameTarget, setRenameTarget] = useState<StoredPlace | null>(null);
  const [renameText, setRenameText] = useState("");

  const openRename = (place: StoredPlace) => {
    setRenameTarget(place);
    setRenameText(place.label);
  };

  const saveRename = () => {
    if (!renameTarget) return;
    const label = renameText.trim().slice(0, 60);
    if (label && label !== renameTarget.label) {
      onRenameStoredPlace(renameTarget, label);
    }
    setRenameTarget(null);
  };
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [showMapConfirm, setShowMapConfirm] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<"origin" | "destination" | null>(null);
  const [mapSelection, setMapSelection] = useState<LatLng | null>(null);
  const [mapSelectionAddress, setMapSelectionAddress] = useState<string>("");
  const mapSectionRef = useRef<HTMLElement | null>(null);
  const reverseTokenRef = useRef(0);
  const { style } = useMapStyle();
  const { settings } = useSettings();
  const showToast = useToast();

  const handleMapClick = useCallback((latlng: LatLng) => {
    setMapSelection(latlng);
    const coordinates = `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
    setMapSelectionAddress(coordinates);
    const token = ++reverseTokenRef.current;
    reverseAddress(latlng)
      .then((addr) => {
        if (reverseTokenRef.current !== token) return;
        if (addr) setMapSelectionAddress(addr);
      })
      .catch(() => undefined);
  }, []);

  const confirmMapSelection = useCallback(() => {
    if (!mapSelection) return;
    const place: Place = {
      lat: mapSelection.lat,
      lng: mapSelection.lng,
      label: mapSelectionAddress,
      detail: mapSelectionAddress,
      source: "search",
    };
    if (pendingSelection === "origin") {
      onOriginSelect(place);
    } else if (pendingSelection === "destination") {
      onDestinationSelect(place);
    }
    setPendingSelection(null);
    setMapSelection(null);
    setMapSelectionAddress("");
  }, [mapSelection, mapSelectionAddress, pendingSelection, onOriginSelect, onDestinationSelect]);

  const cancelMapSelection = useCallback(() => {
    reverseTokenRef.current += 1;
    setPendingSelection(null);
    setMapSelection(null);
    setMapSelectionAddress("");
    setShowMapConfirm(false);
  }, []);

  useEffect(() => {
    if (!pendingSelection) return;
    const timer = window.setTimeout(() => {
      mapSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingSelection]);

  useEffect(() => {
    if (plans.length === 0) return;
    const timer = window.setTimeout(() => {
      document.getElementById("route-options")?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [plans]);

  return (
    <>
      <main className="flex h-dvh flex-col overflow-hidden bg-ink-950 text-white max-lg:landscape:flex-row lg:grid lg:h-dvh lg:grid-cols-[minmax(0,1.35fr)_minmax(430px,1fr)] lg:overflow-hidden">
      <section
        ref={mapSectionRef}
        aria-label="Mapa de planificación"
        className="relative min-h-0 min-w-0 flex-1 overflow-hidden lg:h-full"
      >
        <MapView
          mode="planning"
          routes={plans}
          selectedRouteId={selectedRouteId}
          origin={origin}
          destination={destination}
          userLocation={userLocation}
          accuracy={accuracy}
          onMapClick={handleMapClick}
          pendingSelection={pendingSelection}
          selectionPoint={mapSelection}
          onRouteSelect={pendingSelection ? undefined : onSelectRoute}
        />

        <div className="caminos-fab-top-left pointer-events-none absolute z-10 flex h-12 items-center gap-2 rounded-full border border-white/15 bg-ink-950/85 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-white">
          <Chip
            variant="soft"
            size="sm"
            className="shrink-0 bg-neon/15 text-neon border-neon/30"
          >
            <RouteIcon className="h-3.5 w-3.5" />
          </Chip>
          Caminos
        </div>

        {pendingSelection ? (
          <Card
            className="absolute bottom-16 left-3 right-[72px] z-20 border-neon/40 bg-ink-950/95 shadow-panel"
          >
            <div className="flex items-center gap-2 p-2">
              <PinIcon className="h-4 w-4 shrink-0 text-neon" />
              <span className="min-w-0 flex-1 leading-snug text-xs font-semibold text-white">
                Toca el mapa para elegir{" "}
                {pendingSelection === "origin" ? "el origen" : "el destino"}.
              </span>
              <Button
                type="button"
                onPress={cancelMapSelection}
                variant="ghost"
                size="sm"
                className="rounded-lg border-ink-line text-[11px] font-bold text-muted"
              >
                Cancelar
              </Button>
            </div>
          </Card>
        ) : null}

        <Button
          type="button"
          onPress={onUseMyLocation}
          isDisabled={gpsStatus === "locating"}
          aria-label="Usar mi ubicación actual"
          variant="ghost"
          size="sm"
          className="caminos-safe-right absolute bottom-[43px] z-20 h-12 w-12 shrink-0 rounded-full border border-white/15 bg-ink-950/85 text-white shadow-lg"
        >
          {gpsStatus === "locating" ? (
            <Spinner className="h-5 w-5" color="success" size="sm" />
          ) : (
            <CrosshairIcon className="h-6 w-6" />
          )}
        </Button>

        {!showSettings ? (
          <Button
            type="button"
            onPress={() => setShowSettings(true)}
            variant="ghost"
            size="sm"
            aria-label="Abrir configuración"
            className="caminos-fab-top-right absolute z-20 h-12 w-12 shrink-0 rounded-full border border-white/15 bg-ink-950/85 text-white shadow-lg"
          >
            <GearIcon className="h-5 w-5" />
          </Button>
        ) : null}

        <Chip
          variant="soft"
          size="sm"
          className="caminos-safe-left pointer-events-none absolute bottom-[43px] z-10 bg-ink-950/70 px-2 py-0.5 text-[9px] leading-tight text-white/55"
        >
          {style.attribution}
        </Chip>
      </section>

      <section className={`relative z-10 -mt-5 flex shrink-0 flex-col transition-[max-height] duration-300 ease-out ${sheetExpanded ? "max-h-[88dvh]" : "max-h-[62dvh]"} overflow-hidden rounded-t-[28px] border-t border-ink-line bg-ink-900 shadow-panel max-lg:landscape:mt-0 max-lg:landscape:h-full max-lg:landscape:max-h-full max-lg:landscape:w-[min(400px,46%)] max-lg:landscape:rounded-tr-none max-lg:landscape:rounded-bl-[28px] max-lg:landscape:border-l max-lg:landscape:border-t-0 lg:m-0 lg:h-full lg:max-h-full lg:rounded-none lg:border-l lg:border-t-0`}>
        {showSettings ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <SettingsScreen
              variant="panel"
              onClose={() => setShowSettings(false)}
              online={online}
              currentDistance={selectedPlan?.distanceMeters}
              currentDuration={selectedPlan?.durationSeconds}
            />
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setSheetExpanded((value) => !value)}
              aria-expanded={sheetExpanded}
              aria-label={sheetExpanded ? "Contraer panel" : "Expandir panel"}
              className="flex h-6 shrink-0 touch-manipulation items-center justify-center landscape:hidden lg:h-9 lg:hidden"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-10 rounded-full bg-white/25 transition-transform duration-300 ${sheetExpanded ? "scale-x-75" : ""}`}
              />
            </button>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 pb-2 pt-1 max-lg:landscape:pt-5 lg:space-y-3 lg:px-7 lg:pt-3 lg:pb-6">
        {resume ? (
          <Card
            className="border-neon/35 bg-neon/[0.06] shadow-neon/10"
          >
            <div className="flex items-start gap-2 p-2 lg:p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neon/15 text-neon">
                <NavigationIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-neon">
                  Ruta en curso
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm font-bold text-white">
                  {resume.plan.destinationLabel}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Guardada {formatRelativeTime(resume.savedAt)} ·{" "}
                  {formatDistance(resume.plan.distanceMeters)} ·{" "}
                  {formatDurationCompact(resume.plan.durationSeconds)}
                </p>
                <div className="mt-3 flex gap-2">
                  <Button
                    type="button"
                    onPress={onResume}
                    variant="primary"
                    className="min-h-[44px] flex-1 rounded-xl font-extrabold"
                  >
                    Reanudar
                  </Button>
                  <Button
                    type="button"
                    onPress={onDiscardResume}
                    variant="outline"
                    className="min-h-[44px] rounded-xl font-bold"
                  >
                    Descartar
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        <Card className="border-ink-line/50 bg-ink-850/50">
          <div className="p-1.5 lg:p-3">
            <div className="mb-1 lg:mb-3">
              <SearchBox
                label="Origen"
                placeholder="Calle, ciudad o lugar de salida"
                value={origin}
                onSelect={onOriginSelect}
                onClear={onClearOrigin}
                onPickOnMap={() => {
                  setPendingSelection("origin");
                  setShowMapConfirm(true);
                }}
                near={userLocation}
                variant="origin"
                onUseMyLocation={() => onUseMyLocationForField("origin")}
                myLocationDisabled={gpsStatus === "locating"}
                storedPlaces={storedPlaces}
              />
              {origin?.source === "gps" ? (
                <Card className="mt-1 border-neon/20 bg-neon/[0.04] px-1.5 py-1 lg:p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-muted">
                      <CrosshairIcon className="h-3.5 w-3.5 shrink-0 text-neon" />
                      <span className="truncate">
                        {origin.detail ?? "Usando tu ubicación GPS"}
                      </span>
                    </span>
                    {gpsStatus === "ready" ? (
                      <Chip variant="soft" size="sm" className="bg-neon/15 text-neon border-neon/30">
                        {formatAccuracy(accuracy)}
                      </Chip>
                    ) : null}
                  </div>
                </Card>
              ) : null}
            </div>

            <div className="relative z-20 mt-1 flex h-0 justify-end pr-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onPress={handleSwap}
                isDisabled={!origin && !destination}
                aria-label="Intercambiar origen y destino"
                className="h-10 w-10 shrink-0 rounded-full border border-ink-line bg-ink-800 text-neon lg:h-11 lg:w-11"
              >
                <SwapIcon className="h-[18px] w-[18px]" />
              </Button>
            </div>

            <div className="mt-7">
            <SearchBox
              label="Destino"
              placeholder="¿A dónde quieres ir?"
              value={destination}
              onSelect={onDestinationSelect}
              onClear={onClearDestination}
              onPickOnMap={() => {
                setPendingSelection("destination");
                setShowMapConfirm(true);
              }}
              near={userLocation ?? (origin ? { lat: origin.lat, lng: origin.lng } : null)}
              onUseMyLocation={() => onUseMyLocationForField("destination")}
              myLocationDisabled={gpsStatus === "locating"}
              storedPlaces={storedPlaces}
            />
            </div>

            <div className="mt-1.5 lg:mt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <FavoriteChip
                  slotLabel="Casa"
                  place={favorites.home}
                  icon={<HomeIcon className="h-4 w-4" />}
                  editing={placesEditing}
                  onApply={onApplyStoredPlace}
                  onAssign={() => onAssignFavorite("home")}
                  onClear={() => onClearFavorite("home")}
                  onRename={() => {
                    if (favorites.home) openRename(favorites.home);
                  }}
                />
                <FavoriteChip
                  slotLabel="Trabajo"
                  place={favorites.work}
                  icon={<WorkIcon className="h-4 w-4" />}
                  editing={placesEditing}
                  onApply={onApplyStoredPlace}
                  onAssign={() => onAssignFavorite("work")}
                  onClear={() => onClearFavorite("work")}
                  onRename={() => {
                    if (favorites.work) openRename(favorites.work);
                  }}
                />
                {recents.map((place) => (
                  <span
                    key={placeKey(place)}
                    className="flex max-w-full items-center gap-0.5 rounded-full border border-ink-line bg-ink-800 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-white/85 lg:pl-3"
                  >
                    <button
                      type="button"
                      className="flex min-h-[32px] min-w-0 touch-manipulation items-center gap-1.5 lg:min-h-[36px]"
                      onClick={() => onApplyStoredPlace(place)}
                      aria-label={`Ir a ${place.label}`}
                    >
                      <HistoryIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
                      <span className="truncate">{place.label}</span>
                    </button>
                    <button
                      type="button"
                      className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full text-muted"
                      onClick={() => onRemoveRecent(place)}
                      aria-label={`Quitar ${place.label} de recientes`}
                    >
                      <CloseIcon className="h-3.5 w-3.5" />
                    </button>
                    {placesEditing ? (
                      <>
                        <button
                          type="button"
                          className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-neon/30 bg-neon/10 text-neon"
                          onClick={() => openRename(place)}
                          aria-label={`Renombrar ${place.label}`}
                          title="Renombrar"
                        >
                          <PencilIcon className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-neon/30 bg-neon/10 text-neon"
                          onClick={() => onAssignFavoritePlace("home", place)}
                          aria-label={`Guardar ${place.label} como Casa`}
                          title="Guardar como Casa"
                        >
                          <HomeIcon className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-neon/30 bg-neon/10 text-neon"
                          onClick={() => onAssignFavoritePlace("work", place)}
                          aria-label={`Guardar ${place.label} como Trabajo`}
                          title="Guardar como Trabajo"
                        >
                          <WorkIcon className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                  </span>
                ))}
                <button
                  type="button"
                  className={`flex min-h-[32px] shrink-0 touch-manipulation items-center rounded-full border px-2.5 text-xs font-bold lg:min-h-[36px] lg:px-3 ${
                    placesEditing
                      ? "border-neon bg-neon text-ink-950"
                      : "border-ink-line bg-ink-800 text-white/85"
                  }`}
                  onClick={() => setPlacesEditing((value) => !value)}
                  aria-pressed={placesEditing}
                >
                  {placesEditing ? "Listo" : "Editar"}
                </button>
              </div>
              <p className="mt-1 hidden text-[10px] leading-snug text-muted min-[400px]:block">
                {placesEditing
                  ? "Editando: toca Casa o Trabajo para guardar el destino actual, el lápiz renombra, la ✕ roja lo borra y los iconos guardan un reciente como favorito."
                  : "Toca un favorito o reciente para ir. Mantén pulsado Casa o Trabajo para guardar el destino actual; Editar borra y asigna favoritos."}
              </p>
            </div>
          </div>
        </Card>

        {!(gpsStatus === "ready" && origin?.source === "gps") ? (
        <Card className="border-ink-line/50 bg-ink-850/50 px-1.5 py-1.5 lg:p-3">
          <div
            aria-live="polite"
            className={`flex items-start gap-2 rounded-xl px-1 text-xs font-medium transition-colors ${
              gpsStatus === "error" ? "text-alert" : "text-muted"
            }`}
          >
            {gpsStatus === "locating" ? (
              <>
                <Spinner className="mt-0.5 h-3.5 w-3.5 shrink-0" color="success" size="sm" />
                Obteniendo tu ubicación GPS…
              </>
            ) : gpsStatus === "ready" ? (
              <>
                <Chip
                  className="mt-0.5 shrink-0 bg-neon/15 text-neon border-neon/30"
                  variant="soft"
                  size="sm"
                >
                  <CrosshairIcon className="h-3.5 w-3.5" />
                </Chip>
                Ubicación lista. También puedes escribir otro origen.
              </>
            ) : gpsStatus === "error" ? (
              <>
                <Chip
                  className="mt-0.5 shrink-0 bg-alert/15 text-alert border-alert/30"
                  variant="soft"
                  size="sm"
                >
                  <AlertIcon className="h-3.5 w-3.5" />
                </Chip>
                <span className="min-w-0 flex-1">
                  {gpsMessage ?? "No se pudo obtener tu ubicación."}{" "}
                  <Button
                    type="button"
                    onPress={onUseMyLocation}
                    variant="ghost"
                    size="sm"
                    className="font-bold underline decoration-white/30 underline-offset-2 px-0"
                  >
                    Reintentar
                  </Button>
                </span>
              </>
            ) : (
              <>
                <Chip
                  className="mt-0.5 shrink-0 bg-white/5 text-muted border-white/10"
                  variant="soft"
                  size="sm"
                >
                  <CrosshairIcon className="h-3.5 w-3.5" />
                </Chip>
                Activa la ubicación para usar tu posición actual como origen.
              </>
            )}
          </div>
        </Card>
        ) : null}

        {error ? (
          <Card className="border-alert/35 bg-alert/[0.08]">
            <div className="flex items-start gap-2 p-2 lg:p-3.5">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-alert" />
              <span className="min-w-0 flex-1 leading-snug text-sm text-white">{error}</span>
              <Button
                type="button"
                onPress={onDismissError}
                variant="ghost"
                size="sm"
                aria-label="Cerrar aviso"
                className="shrink-0 min-h-[44px] px-3 text-xs font-bold"
              >
                Cerrar
              </Button>
            </div>
          </Card>
        ) : null}

        {plans.length > 0 ? (
          <Card className="border-ink-line/50 bg-ink-850/50 px-1.5 py-1.5 lg:p-3">
            <RouteCards
              plans={plans}
              selectedRouteId={selectedPlan?.id ?? null}
              onSelect={onSelectRoute}
            />
          </Card>
        ) : null}

        {selectedPlan && onSearchRouteVia ? (
          <Card className="border-ink-line/50 bg-ink-850/50 px-1.5 py-1.5 lg:p-3">
            <RouteStops plan={selectedPlan} onSelectStop={onSearchRouteVia} />
          </Card>
        ) : null}
            </div>

            <div
              className={`shrink-0 border-t border-ink-line bg-ink-900 px-2 pt-1.5 lg:px-7 lg:pt-2 ${
                selectedPlan
                  ? "pb-2 lg:pb-3"
                  : "pb-[max(12px,env(safe-area-inset-bottom))] lg:pb-4"
              }`}
            >
              <div className="flex flex-col items-center gap-2">
                <Button
                  type="button"
                  onPress={onSearchRoutes}
                  isDisabled={!canSearch}
                  variant="primary"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl text-[16px] font-extrabold lg:min-h-[60px] lg:rounded-2xl lg:text-[17px]"
                >
                  {loading ? (
                    <>
                      <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink-950/30 border-t-ink-950" />
                      Calculando ruta…
                    </>
                  ) : (
                    <>
                      <RouteIcon className="h-5 w-5" />
                      {plans.length > 0 ? "Volver a calcular" : "Calcular ruta"}
                    </>
                  )}
                </Button>

                {!online ? (
                  <Chip variant="soft" size="sm" className="bg-amber-500/15 text-amber-300 border-amber-500/30">
                    Sin conexión: se intentará usar la última ruta guardada.
                  </Chip>
                ) : null}
              </div>
            </div>

            {selectedPlan ? (
              <div className="shrink-0 border-t border-ink-line bg-ink-900 px-2 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] lg:px-7 lg:pt-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                      Ruta seleccionada
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-white">
                      {selectedPlan.label ?? "Ruta principal"} ·{" "}
                      {formatDurationCompact(selectedPlan.durationSeconds)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleShareRoute()}
                      aria-label="Compartir ruta"
                      className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border border-ink-line bg-ink-800 text-neon"
                    >
                      <ShareIcon className="h-5 w-5" />
                    </button>
                    <span className="text-sm font-extrabold text-neon">
                      {formatDistance(selectedPlan.distanceMeters)}
                    </span>
                  </div>
                </div>
                <SlideToConfirm
                  label="Desliza para iniciar navegación"
                  confirmingLabel="Iniciando"
                  doneLabel="Navegación iniciada"
                  onConfirm={onStartNavigation}
                  resetAfter={2000}
                  className="mt-3 w-full max-w-none"
                />
              </div>
            ) : null}
          </>
        )}
      </section>
    </main>

      {showMapConfirm && mapSelection && pendingSelection ? (
        <div className="fixed inset-0 z-40 pointer-events-none">
          <div className="absolute left-4 right-4 top-20 md:left-1/2 md:top-24 md:-translate-x-1/2 md:w-[90%] md:max-w-md pointer-events-auto max-h-[calc(100dvh-6rem)] overflow-y-auto">
            <Card className="border-neon/40 bg-ink-950/95 shadow-panel">
              <div className="p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-lg font-extrabold text-white">
                    Confirma el {pendingSelection === "origin" ? "origen" : "destino"}
                  </h2>
                  <Button
                    type="button"
                    onPress={cancelMapSelection}
                    variant="ghost"
                    size="sm"
                    aria-label="Cancelar"
                    className="h-11 w-11 shrink-0 rounded-lg text-muted hover:text-white hover:bg-white/10"
                  >
                    <XIcon className="h-5 w-5" />
                  </Button>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-neon/10 border border-neon/20">
                  <PinIcon className="h-6 w-6 shrink-0 text-neon" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-white">{mapSelectionAddress}</p>
                    <p className="mt-0.5 font-mono text-xs text-muted">
                      {mapSelection.lat.toFixed(5)}, {mapSelection.lng.toFixed(5)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted text-center">
                  Toca otro punto del mapa para cambiarlo antes de confirmar.
                </p>
                <div className="mt-4 flex gap-2">
                  <Button
                    type="button"
                    onPress={cancelMapSelection}
                    variant="outline"
                    className="min-h-[48px] flex-1 rounded-xl font-bold"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onPress={confirmMapSelection}
                    variant="primary"
                    className="min-h-[48px] flex-1 rounded-xl font-extrabold active:scale-[0.99]"
                  >
                    <CheckIcon className="mr-1.5 inline h-5 w-5" />
                    Confirmar
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {renameTarget ? (
        <div className="fixed inset-0 z-40 pointer-events-none">
          <div className="absolute left-4 right-4 top-20 md:left-1/2 md:top-24 md:-translate-x-1/2 md:w-[90%] md:max-w-md pointer-events-auto">
            <Card className="border-neon/40 bg-ink-950/95 shadow-panel">
              <form
                className="p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveRename();
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-lg font-extrabold text-white">Renombrar lugar</h2>
                  <Button
                    type="button"
                    onPress={() => setRenameTarget(null)}
                    variant="ghost"
                    size="sm"
                    aria-label="Cancelar renombrar"
                    className="h-11 w-11 shrink-0 rounded-lg text-muted hover:text-white hover:bg-white/10"
                  >
                    <XIcon className="h-5 w-5" />
                  </Button>
                </div>
                <label
                  htmlFor="caminos-rename-input"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-[0.18em] text-muted"
                >
                  Nombre guardado
                </label>
                <input
                  id="caminos-rename-input"
                  value={renameText}
                  onChange={(event) => setRenameText(event.target.value)}
                  maxLength={60}
                  autoFocus
                  autoComplete="off"
                  className="h-12 w-full rounded-xl border border-ink-line bg-ink-850 px-3 text-[16px] font-medium text-white outline-none focus:border-neon/70"
                />
                <p className="mt-1.5 truncate text-xs text-muted">
                  Antes: {renameTarget.label}
                </p>
                <div className="mt-4 flex gap-2">
                  <Button
                    type="button"
                    onPress={() => setRenameTarget(null)}
                    variant="outline"
                    className="min-h-[48px] flex-1 rounded-xl font-bold"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    isDisabled={
                      !renameText.trim() ||
                      renameText.trim() === renameTarget.label
                    }
                    className="min-h-[48px] flex-1 rounded-xl font-extrabold active:scale-[0.99]"
                  >
                    <CheckIcon className="mr-1.5 inline h-5 w-5" />
                    Guardar
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      ) : null}
    </>
  );
}