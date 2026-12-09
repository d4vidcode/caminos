"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { useDebounce } from "@/hooks/useDebounce";
import type { LatLng, Place } from "@/types/navigation";
import { searchAddress } from "@/services/nominatim";
import { SearchIcon, PinIcon, CloseIcon } from "@/components/icons";

interface SearchBoxProps {
  label: string;
  placeholder: string;
  value: Place | null;
  onSelect: (place: Place) => void;
  onClear?: () => void;
  near?: LatLng | null;
  variant?: "origin" | "destination";
  disabled?: boolean;
}

export function SearchBox({
  label,
  placeholder,
  value,
  onSelect,
  onClear,
  near,
  variant = "destination",
  disabled = false,
}: SearchBoxProps) {
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const debouncedQuery = useDebounce(query, 460);
  const nearLat = near?.lat;
  const nearLng = near?.lng;

  useEffect(() => {
    setQuery(value?.label ?? "");
  }, [value?.label]);

  useEffect(() => {
    if (!open) return;
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 3 || trimmed === value?.label) {
      setResults([]);
      setLoading(false);
      setError(null);
      setSearched(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setError(null);

    searchAddress(trimmed, {
      near:
        nearLat != null && nearLng != null
          ? { lat: nearLat, lng: nearLng }
          : null,
      signal: controller.signal,
    })
      .then((places) => {
        if (cancelled) return;
        setResults(places);
        setActiveIndex(places.length > 0 ? 0 : -1);
        setSearched(true);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setResults([]);
        setSearched(true);
        setError(
          reason instanceof Error
            ? reason.message
            : "No se pudo buscar la dirección.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedQuery, open, value?.label, nearLat, nearLng]);

  const selectPlace = (place: Place) => {
    setQuery(place.label);
    setOpen(false);
    setResults([]);
    setActiveIndex(-1);
    onSelect(place);
    inputRef.current?.blur();
  };

  const clear = () => {
    setQuery("");
    setResults([]);
    setError(null);
    setSearched(false);
    setOpen(false);
    onClear?.();
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex((index) =>
        results.length === 0 ? -1 : (index + 1) % results.length,
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) =>
        results.length === 0
          ? -1
          : (index - 1 + results.length) % results.length,
      );
      return;
    }

    if (event.key === "Enter" && open) {
      const place = results[activeIndex] ?? results[0];
      if (place) {
        event.preventDefault();
        selectPlace(place);
      }
    }
  };

  const showPanel = open && query.trim().length > 0 && query !== value?.label;

  return (
    <div className="relative">
      <div className="mb-1.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">
        {variant === "origin" ? <PinIcon className="h-3.5 w-3.5" /> : <PinIcon className="h-3.5 w-3.5" />}
        {label}
      </div>

      <div
        className={`flex min-h-[58px] items-center gap-3 rounded-2xl border bg-ink-850 px-4 transition-colors focus-within:border-neon/70 ${
          disabled ? "opacity-60" : "border-ink-line"
        }`}
      >
        <SearchIcon className="h-5 w-5 shrink-0 text-muted" />
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-label={label}
          placeholder={placeholder}
          value={query}
          disabled={disabled}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            if (query.trim().length > 0) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className="h-[56px] min-w-0 flex-1 bg-transparent text-[16px] font-medium text-white outline-none placeholder:text-muted/70"
        />

        {loading ? (
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-neon border-t-transparent" />
        ) : null}

        {query.length > 0 ? (
          <button
            type="button"
            onClick={clear}
            aria-label={`Borrar ${label.toLowerCase()}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-white"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {showPanel ? (
        <div className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-ink-line bg-ink-850 shadow-panel">
          {results.length > 0 ? (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Resultados de búsqueda"
              className="max-h-[280px] overflow-y-auto"
            >
              {results.map((place, index) => (
                <li key={`${place.lat}-${place.lng}-${index}`} role="option" aria-selected={index === activeIndex}>
                  <button
                    type="button"
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => selectPlace(place)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                      index === activeIndex ? "bg-white/[0.07]" : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <PinIcon className="mt-0.5 h-5 w-5 shrink-0 text-neon" />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold leading-snug text-white">
                        {place.label}
                      </span>
                      {place.detail && place.detail !== place.label ? (
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          {place.detail}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-4 text-sm text-muted">
              {loading
                ? "Buscando direcciones…"
                : query.trim().length < 3
                  ? "Escribe al menos 3 letras para buscar."
                  : error
                    ? error
                    : searched
                      ? "Sin resultados. Prueba con una calle, ciudad o lugar."
                      : "Escribe una dirección, calle o lugar."}
            </div>
          )}

          <div className="border-t border-ink-line/70 px-4 py-2 text-[10px] font-medium uppercase tracking-wider text-muted/70">
            Búsqueda: OpenStreetMap Nominatim
          </div>
        </div>
      ) : null}
    </div>
  );
}
