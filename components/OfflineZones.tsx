"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useSettings } from "@/contexts/SettingsContext";
import { PinIcon, SearchIcon } from "@/components/icons";
import { searchPlaceBounds, type PlaceBoundsResult } from "@/services/nominatim";
import { getMapStyle } from "@/types/settings";
import { formatRelativeTime } from "@/utils/format";
import {
  MAX_ZONE_TILES,
  QUALITY_OPTIONS,
  deleteZoneTiles,
  downloadZoneTiles,
  estimateZoneBytes,
  getStorageUsage,
  styleAllowsOfflineDownloads,
  tileCountForBounds,
  zoneZoomsForStyle,
  type ZoneDownloadProgress,
  type ZoneQuality,
} from "@/utils/zoneDownload";
import { loadZones, saveZones, zoneIdFor, type StoredZone } from "@/utils/zonesStorage";

function formatMegabytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export function OfflineZones() {
  const { settings, availableStyles } = useSettings();
  const currentStyle =
    availableStyles.find((style) => style.id === settings.mapStyle) ??
    availableStyles[0];
  const downloadStyle = styleAllowsOfflineDownloads(currentStyle)
    ? currentStyle
    : getMapStyle("esri-dark");
  const usingFallbackStyle = downloadStyle.id !== currentStyle.id;

  const [zones, setZones] = useState<StoredZone[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceBoundsResult[]>([]);
  const [selected, setSelected] = useState<PlaceBoundsResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [quality, setQuality] = useState<ZoneQuality>("medium");
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<ZoneDownloadProgress | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const cancelRef = useRef(false);

  const refreshUsage = () => {
    void getStorageUsage().then(setUsage);
  };

  useEffect(() => {
    setZones(loadZones());
    refreshUsage();
    // Solo al montar: las zonas guardadas viven en localStorage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zooms = useMemo(
    () =>
      zoneZoomsForStyle(
        downloadStyle,
        QUALITY_OPTIONS.find((option) => option.id === quality)?.zooms ?? [],
      ),
    [quality, downloadStyle],
  );

  const totalTiles = selected
    ? tileCountForBounds(selected.bounds, zooms, downloadStyle.maxNativeZoom)
    : 0;
  const estimatedBytes = estimateZoneBytes(totalTiles, downloadStyle);
  const tooManyTiles = totalTiles > MAX_ZONE_TILES;

  const handleSearch = async () => {
    setSearching(true);
    setSearchError(null);
    setDoneMessage(null);
    try {
      const found = await searchPlaceBounds(query);
      setResults(found);
      setSelected(found[0] ?? null);
      if (found.length === 0) setSearchError("Sin resultados para esa búsqueda.");
    } catch (error) {
      setResults([]);
      setSelected(null);
      setSearchError(
        error instanceof Error ? error.message : "No se pudo buscar la ciudad.",
      );
    } finally {
      setSearching(false);
    }
  };

  const handleDownload = async () => {
    if (!selected || tooManyTiles || downloading) return;
    if (usage && usage.usage + estimatedBytes > usage.quota * 0.9) {
      setActionError(
        "No hay espacio suficiente en el dispositivo para descargar esta zona con esa calidad.",
      );
      return;
    }

    setActionError(null);
    setDoneMessage(null);
    setDownloading(true);
    cancelRef.current = false;
    try {
      const result = await downloadZoneTiles({
        style: downloadStyle,
        bounds: selected.bounds,
        zooms,
        onProgress: setProgress,
        shouldCancel: () => cancelRef.current,
      });

      const zone: StoredZone = {
        id: zoneIdFor(selected.label, downloadStyle.id, zooms),
        name: selected.label,
        bounds: selected.bounds,
        zooms,
        styleId: downloadStyle.id,
        tiles: totalTiles - result.failed,
        totalTiles,
        downloadedAt: Date.now(),
      };
      setZones((previous) => {
        const next = [zone, ...previous.filter((item) => item.id !== zone.id)];
        saveZones(next);
        return next;
      });

      setDoneMessage(
        result.cancelled
          ? `Descarga cancelada: ${result.downloaded.toLocaleString("es-ES")} teselas guardadas.`
          : result.failed > 0
            ? `Zona guardada, aunque fallaron ${result.failed.toLocaleString("es-ES")} teselas.`
            : "Zona guardada. Ya puedes usarla sin conexión.",
      );
      refreshUsage();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo descargar la zona.",
      );
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  const handleDelete = async (zone: StoredZone) => {
    setConfirmDeleteId(null);
    await deleteZoneTiles(getMapStyle(zone.styleId), zone.bounds, zone.zooms);
    setZones((previous) => {
      const next = previous.filter((item) => item.id !== zone.id);
      saveZones(next);
      return next;
    });
    refreshUsage();
  };

  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <section className="space-y-3 border-t border-ink-line/50 pt-4">
      <div>
        <h2 className="text-lg font-extrabold text-white">Zonas sin conexión</h2>
        <p className="text-sm text-muted">
          Descarga los mapas de una ciudad para moverte sin datos en esa zona.
        </p>
        <p className="mt-1 text-xs text-muted">
          Estilos Esri e Inter (vectorial, con terreno en Mapa Inter): otros
          proveedores (OpenTopoMap, OpenStreetMap) prohíben la descarga masiva de teselas.
          {usingFallbackStyle
            ? ` Tu estilo actual (${currentStyle.name}) no lo permite: se descargará con ${downloadStyle.name}.`
            : ""}
        </p>
      </div>

      <div className="flex gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleSearch();
            }
          }}
          placeholder="Ciudad o zona, p. ej. Segovia"
          aria-label="Ciudad o zona para descargar"
          className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-ink-line bg-ink-850 px-3 text-base font-medium text-white placeholder:text-muted focus:border-neon focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void handleSearch()}
          disabled={searching || query.trim().length < 3}
          className="flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl bg-neon px-4 text-sm font-extrabold text-ink-950 disabled:opacity-40"
        >
          <SearchIcon className="h-4 w-4" />
          {searching ? "Buscando…" : "Buscar"}
        </button>
      </div>

      {searchError ? <p className="text-sm text-alert">{searchError}</p> : null}

      {results.length > 0 ? (
        <ul className="space-y-1.5" aria-label="Resultados de búsqueda">
          {results.map((result) => {
            const active = selected === result;
            return (
              <li key={`${result.label}-${result.bounds.minLat}`}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(result);
                    setActionError(null);
                    setDoneMessage(null);
                  }}
                  aria-pressed={active}
                  className={`flex min-h-[48px] w-full items-center gap-2 rounded-xl border px-3 py-2 text-left ${
                    active
                      ? "border-neon/50 bg-neon/10"
                      : "border-ink-line bg-ink-850"
                  }`}
                >
                  <PinIcon
                    className={`h-4 w-4 shrink-0 ${active ? "text-neon" : "text-muted"}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-white">
                      {result.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted">
                      {result.detail}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {selected ? (
        <div className="space-y-3 rounded-2xl border border-ink-line bg-ink-850 p-3">
          <div
            role="radiogroup"
            aria-label="Calidad de la descarga"
            className="grid grid-cols-3 gap-1.5"
          >
            {QUALITY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={quality === option.id}
                disabled={downloading}
                onClick={() => setQuality(option.id)}
                className={`min-h-[48px] rounded-xl border px-2 py-1.5 text-center disabled:opacity-40 ${
                  quality === option.id
                    ? "border-neon/50 bg-neon/10 text-white"
                    : "border-ink-line bg-ink-800 text-muted"
                }`}
              >
                <span className="block text-sm font-extrabold">{option.label}</span>
                <span className="block text-[10px] leading-tight">{option.hint}</span>
              </button>
            ))}
          </div>

          <p className={`text-sm ${tooManyTiles ? "text-alert" : "text-muted"}`}>
            {selected.label} · ≈ {totalTiles.toLocaleString("es-ES")} teselas · ≈{" "}
            {formatMegabytes(estimatedBytes)} con {downloadStyle.name}
            {tooManyTiles
              ? ` — supera el límite de ${MAX_ZONE_TILES.toLocaleString("es-ES")} por zona; elige una calidad menor o una zona más pequeña.`
              : ""}
          </p>

          {downloading ? (
            <div className="space-y-2">
              <div
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 overflow-hidden rounded-full bg-ink-700"
              >
                <div
                  className="h-full rounded-full bg-neon transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted">
                  {progress
                    ? `${progress.done.toLocaleString("es-ES")} / ${progress.total.toLocaleString("es-ES")} teselas (${progressPercent}%)`
                    : "Preparando descarga…"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="min-h-[44px] shrink-0 rounded-xl border border-ink-line bg-ink-800 px-3 text-sm font-bold text-white"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={tooManyTiles}
              className="min-h-[52px] w-full rounded-2xl bg-neon text-base font-extrabold text-ink-950 disabled:opacity-40"
            >
              Descargar zona sin conexión
            </button>
          )}
        </div>
      ) : null}

      {actionError ? <p className="text-sm text-alert">{actionError}</p> : null}
      {doneMessage ? <p className="text-sm text-neon">{doneMessage}</p> : null}

      {zones.length > 0 ? (
        <ul className="space-y-1.5" aria-label="Zonas descargadas">
          {zones.map((zone) => (
            <li
              key={zone.id}
              className="flex items-center gap-2 rounded-xl border border-ink-line bg-ink-850 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-white">{zone.name}</p>
                <p className="text-[11px] text-muted">
                  {getMapStyle(zone.styleId).name} · z{zone.zooms[0]}–
                  {zone.zooms[zone.zooms.length - 1]} ·{" "}
                  {zone.tiles.toLocaleString("es-ES")} teselas ·{" "}
                  {formatRelativeTime(zone.downloadedAt)}
                </p>
              </div>
              {confirmDeleteId === zone.id ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDelete(zone)}
                    className="min-h-[44px] rounded-lg bg-alert px-3 text-xs font-extrabold text-white"
                  >
                    Borrar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[44px] rounded-lg border border-ink-line px-3 text-xs font-bold text-white"
                  >
                    No
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(zone.id)}
                  aria-label={`Borrar zona ${zone.name}`}
                  className="min-h-[44px] shrink-0 rounded-lg border border-ink-line px-3 text-xs font-bold text-alert"
                >
                  Borrar
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-1">
        {usage ? (
          <p className="text-xs text-muted">
            La app usa ≈ {formatMegabytes(usage.usage)} de{" "}
            {formatMegabytes(usage.quota)} en este dispositivo (incluye mapas
            offline y rutas guardadas).
          </p>
        ) : null}
        <p className="text-[11px] leading-snug text-muted">
          La caché de teselas se comparte con los corredores de ruta (máx. 8000
          teselas); al superarse, las más antiguas se retiran automáticamente.
          Borrar una zona libera sus teselas de la caché.
        </p>
      </div>
    </section>
  );
}
