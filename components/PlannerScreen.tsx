"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useOverlayState } from "@heroui/react";

import type {
  CachedRoute,
  LatLng,
  Place,
  RoutePlan,
  TravelMode,
} from "@/types/navigation";
import { MapView } from "@/components/MapView";
import { RouteCards } from "@/components/RouteCards";
import { SearchBox } from "@/components/SearchBox";
import { SettingsScreen } from "@/components/SettingsScreen";
import { TransportPicker } from "@/components/TransportPicker";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CrosshairIcon,
  GearIcon,
  NavigationIcon,
  PinIcon,
  RouteIcon,
  XIcon,
} from "@/components/icons";
import { Button, Card, Modal, ModalHeader, ModalBody, ModalFooter, Spinner, Chip } from "@heroui/react";
import SlideToConfirm from "@/components/kokonutui/slide-to-confirm";
import {
  formatAccuracy,
  formatDistance,
  formatDurationCompact,
  formatRelativeTime,
} from "@/utils/format";
import { reverseAddress } from "@/services/nominatim";
import { useMapStyle } from "@/contexts/SettingsContext";

export type GpsStatus = "idle" | "locating" | "ready" | "error";

interface PlannerScreenProps {
  online: boolean;
  mode: TravelMode;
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
  onModeChange: (mode: TravelMode) => void;
  onOriginSelect: (place: Place) => void;
  onDestinationSelect: (place: Place) => void;
  onClearOrigin: () => void;
  onClearDestination: () => void;
  onUseMyLocation: () => void;
  onSearchRoutes: () => void;
  onSelectRoute: (routeId: string) => void;
  onStartNavigation: () => void;
  onDismissError: () => void;
  onResume: () => void;
  onDiscardResume: () => void;
}

export function PlannerScreen({
  online,
  mode,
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
  onModeChange,
  onOriginSelect,
  onDestinationSelect,
  onClearOrigin,
  onClearDestination,
  onUseMyLocation,
  onSearchRoutes,
  onSelectRoute,
  onStartNavigation,
  onDismissError,
  onResume,
  onDiscardResume,
}: PlannerScreenProps) {
  const selectedPlan =
    plans.find((plan) => plan.id === selectedRouteId) ?? plans[0] ?? null;
  const canSearch = Boolean(origin && destination) && !loading;
  const [showSettings, setShowSettings] = useState(false);
  const [showMapConfirm, setShowMapConfirm] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<"origin" | "destination" | null>(null);
  const [mapSelection, setMapSelection] = useState<LatLng | null>(null);
  const [mapSelectionAddress, setMapSelectionAddress] = useState<string>("");
  const mapSectionRef = useRef<HTMLElement | null>(null);
  const reverseTokenRef = useRef(0);
  const { style } = useMapStyle();

  const mapConfirmState = useOverlayState({ isOpen: showMapConfirm, onOpenChange: setShowMapConfirm });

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

  if (showSettings) {
    return (
      <SettingsScreen
        onClose={() => setShowSettings(false)}
        online={online}
        currentDistance={selectedPlan?.distanceMeters}
        currentDuration={selectedPlan?.durationSeconds}
      />
    );
  }

  return (
    <>
      <main className="min-h-dvh bg-ink-950 text-white lg:grid lg:h-dvh lg:grid-cols-[minmax(0,1.35fr)_minmax(430px,1fr)] lg:overflow-hidden">
      <section
        ref={mapSectionRef}
        aria-label="Mapa de planificación"
        className="relative h-[38dvh] min-h-[250px] overflow-hidden lg:h-full lg:min-h-0"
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

        <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-ink-950/85 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white">
          <Chip
            variant="soft"
            size="sm"
            className="shrink-0 bg-neon/15 text-neon border-neon/30"
          >
            <RouteIcon className="h-3.5 w-3.5" />
          </Chip>
          Planificar ruta
        </div>

        {pendingSelection ? (
          <Card
            className="absolute inset-x-3 top-14 z-20 border-neon/40 bg-ink-950/95 shadow-panel"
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
          className="h-12 w-12 rounded-full border border-white/20 bg-ink-950/90 text-neon shadow-panel transition-colors hover:bg-ink-800 disabled:opacity-70"
        >
          {gpsStatus === "locating" ? (
            <Spinner className="h-5 w-5" color="success" size="sm" />
          ) : (
            <CrosshairIcon className="h-6 w-6" />
          )}
        </Button>

        <Chip
          variant="soft"
          size="sm"
          className="pointer-events-none absolute bottom-3 left-3 z-10 bg-ink-950/70 text-white/55"
        >
          {style.attribution}
        </Chip>
      </section>

      <section className="relative z-10 -mt-5 rounded-t-[28px] border-t border-ink-line bg-ink-900 px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-5 shadow-panel lg:m-0 lg:h-full lg:overflow-y-auto lg:rounded-none lg:border-l lg:border-t-0 lg:px-7 lg:pb-10 lg:pt-7">
        <header className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-neon/40 bg-neon/10 text-neon">
              <RouteIcon className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.26em] text-neon/80">
                Navegación GPS
              </p>
              <h1 className="text-[30px] font-black leading-none tracking-tight text-white">
                Caminos
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onPress={() => setShowSettings(true)}
              aria-label="Abrir configuración"
              className="h-10 w-10 rounded-xl border border-ink-line bg-ink-850 text-muted hover:bg-ink-800 hover:text-white"
            >
              <GearIcon className="h-5 w-5" />
            </Button>
            <Chip
              variant="soft"
              size="sm"
              className={`shrink-0 ${!online ? "bg-alert/15 text-alert border-alert/30" : "bg-neon/15 text-neon border-neon/30"}`}
            >
              {!online ? (
                <>
                  <AlertIcon className="mr-1 h-3 w-3" />
                  Sin conexión
                </>
              ) : (
                <>
                  <CheckIcon className="mr-1 h-3 w-3" />
                  Listo
                </>
              )}
            </Chip>
          </div>
        </header>

        <Card className="border-ink-line/50 bg-ink-850/50 mb-4">
          <p className="p-3 text-sm font-medium leading-relaxed text-muted">
            Instrucciones gigantes, voz y mapa oscuro. Diseñado para leerlo en medio
            segundo.
          </p>
        </Card>

        {resume ? (
          <Card
            className="mt-4 border-neon/35 bg-neon/[0.06] shadow-neon/10"
          >
            <div className="flex items-start gap-3 p-4">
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
                    className="min-h-[44px] flex-1 rounded-xl text-sm font-extrabold text-ink-950"
                  >
                    Reanudar
                  </Button>
                  <Button
                    type="button"
                    onPress={onDiscardResume}
                    variant="outline"
                    className="min-h-[44px] rounded-xl border-ink-line text-sm font-bold text-muted"
                  >
                    Descartar
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        <Card className="mt-4 border-ink-line/50 bg-ink-850/50">
          <div className="p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-white">Modo de transporte</h2>
              <Chip variant="soft" size="sm" className="bg-white/5 text-muted border-white/10">
                Antes de iniciar
              </Chip>
            </div>
            <TransportPicker mode={mode} onChange={onModeChange} />
          </div>
        </Card>

        <Card className="mt-4 border-ink-line/50 bg-ink-850/50">
          <div className="p-3 space-y-4">
            <div>
              <SearchBox
                label="Origen"
                placeholder="Calle, ciudad o lugar de salida"
                value={origin}
                onSelect={onOriginSelect}
                onClear={onClearOrigin}
                near={userLocation}
                variant="origin"
              />
              <Button
                type="button"
                onPress={() => {
                  setPendingSelection("origin");
                  setShowMapConfirm(true);
                }}
                variant="outline"
                className="mt-2 w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border-ink-line bg-ink-850 text-white font-medium hover:border-neon/50 hover:bg-ink-800"
              >
                <PinIcon className="h-5 w-5 text-neon" />
                Seleccionar en el mapa
              </Button>
              {origin?.source === "gps" ? (
                <Card className="mt-1.5 border-neon/20 bg-neon/[0.04] p-2">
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

            <SearchBox
              label="Destino"
              placeholder="¿A dónde quieres ir?"
              value={destination}
              onSelect={onDestinationSelect}
              onClear={onClearDestination}
              near={userLocation ?? (origin ? { lat: origin.lat, lng: origin.lng } : null)}
            />
            <Button
              type="button"
              onPress={() => {
                setPendingSelection("destination");
                setShowMapConfirm(true);
              }}
              variant="outline"
              className="mt-2 w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border-ink-line bg-ink-850 text-white font-medium hover:border-neon/50 hover:bg-ink-800"
            >
              <PinIcon className="h-5 w-5 text-neon" />
              Seleccionar en el mapa
            </Button>
          </div>
        </Card>

        <Card className="mt-4 border-ink-line/50 bg-ink-850/50 p-3">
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
                    className="font-bold text-white underline decoration-white/30 underline-offset-2 px-0"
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

        <Button
          type="button"
          onPress={onSearchRoutes}
          isDisabled={!canSearch}
          variant="primary"
          className="mt-5 flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl text-[17px] font-extrabold text-ink-950 disabled:cursor-not-allowed disabled:opacity-35 shadow-neon/20 hover:shadow-neon/30"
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
          <Chip variant="soft" size="sm" className="mt-2 mx-auto bg-amber-500/15 text-amber-300 border-amber-500/30">
            Sin conexión: se intentará usar la última ruta guardada.
          </Chip>
        ) : null}

        {error ? (
          <Card className="mt-4 border-alert/35 bg-alert/[0.08]">
            <div className="flex items-start gap-3 p-3.5">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-alert" />
              <span className="min-w-0 flex-1 leading-snug text-sm text-white">{error}</span>
              <Button
                type="button"
                onPress={onDismissError}
                variant="ghost"
                size="sm"
                aria-label="Cerrar aviso"
                className="shrink-0 text-xs font-bold text-muted"
              >
                Cerrar
              </Button>
            </div>
          </Card>
        ) : null}

        {plans.length > 0 ? (
          <Card className="mt-6 border-ink-line/50 bg-ink-850/50">
            <RouteCards
              plans={plans}
              selectedRouteId={selectedPlan?.id ?? null}
              onSelect={onSelectRoute}
            />

            <div className="mt-4 p-4 border-t border-ink-line/50">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                    Ruta seleccionada
                  </p>
                  <p className="mt-0.5 truncate text-sm font-bold text-white">
                    {selectedPlan?.label ?? "Ruta principal"} ·{" "}
                    {formatDurationCompact(selectedPlan?.durationSeconds)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-neon">
                  {formatDistance(selectedPlan?.distanceMeters)}
                </span>
              </div>
              <SlideToConfirm
                label="Desliza para iniciar navegación"
                confirmingLabel="Iniciando"
                doneLabel="Navegación iniciada"
                onConfirm={onStartNavigation}
                resetAfter={2000}
                className="mt-3"
              />
            </div>
          </Card>
        ) : null}

        <footer className="mt-7 border-t border-ink-line/70 pt-4">
          <Card className="bg-transparent border-none p-0 text-[10px] leading-relaxed text-muted/70">
            <p>
              Caminos funciona como app instalable. Añádela a tu pantalla de inicio
              para abrirla a pantalla completa.
            </p>
            <p className="mt-1.5">
              Mapas © OpenStreetMap · Teselas © Esri · Rutas Valhalla · Búsqueda
              Nominatim
            </p>
          </Card>
        </footer>
      </section>
    </main>

      {showMapConfirm && mapSelection && pendingSelection ? (
        <Modal state={mapConfirmState}>
          <Modal.Container size="lg" className="bg-transparent border-none shadow-none">
            <Modal.Dialog className="bg-transparent border-none shadow-none">
              <Modal.Header className="flex items-center justify-between pb-0">
                <h2 id="map-select-title" className="text-lg font-extrabold text-white">
                  Confirma el {pendingSelection === "origin" ? "origen" : "destino"}
                </h2>
                <Button
                  type="button"
                  onPress={cancelMapSelection}
                  variant="ghost"
                  size="sm"
                  aria-label="Cancelar"
                  className="h-8 w-8 rounded-lg text-muted hover:text-white hover:bg-white/10"
                >
                  <XIcon className="h-5 w-5" />
                </Button>
              </Modal.Header>
              <Modal.Body className="pt-4">
                <Card className="border-neon/20 bg-neon/[0.04] p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-neon/15 text-neon">
                      <PinIcon className="h-6 w-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">{mapSelectionAddress}</p>
                      <p className="mt-0.5 font-mono text-xs text-muted">
                        {mapSelection.lat.toFixed(5)}, {mapSelection.lng.toFixed(5)}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-muted">
                    Toca otro punto del mapa para cambiarlo antes de confirmar.
                  </p>
                </Card>
              </Modal.Body>
              <Modal.Footer className="flex gap-2 pt-4">
                <Button
                  type="button"
                  onPress={cancelMapSelection}
                  variant="outline"
                  className="min-h-[48px] flex-1 rounded-xl border-ink-line text-sm font-bold text-muted hover:bg-ink-800"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onPress={confirmMapSelection}
                  variant="primary"
                  className="min-h-[48px] flex-1 rounded-xl text-sm font-extrabold text-ink-950 shadow-neon active:scale-[0.99]"
                >
                  <CheckIcon className="mr-1.5 inline h-5 w-5" />
                  Confirmar
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal>
      ) : null}
    </>
  );
}