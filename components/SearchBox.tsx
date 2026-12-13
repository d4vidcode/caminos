"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { useDebounce } from "@/hooks/useDebounce";
import type { LatLng, Place } from "@/types/navigation";
import { searchAddress } from "@/services/nominatim";
import { PinIcon, CloseIcon, CrosshairIcon } from "@/components/icons";

interface SearchBoxProps {
  label: string;
  placeholder: string;
  value: Place | null;
  onSelect: (place: Place) => void;
  onClear?: () => void;
  onPickOnMap?: () => void;
  onUseMyLocation?: () => void;
  myLocationDisabled?: boolean;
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
  onPickOnMap,
  onUseMyLocation,
  myLocationDisabled = false,
  near,
  variant = "destination",
  disabled = false,
}: SearchBoxProps) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  const debouncedQuery = useDebounce(query, 460);
  const nearLat = near?.lat;
  const nearLng = near?.lng;

  useEffect(() => {
    setQuery(value?.label ?? "");
  }, [value?.label]);

  useEffect(() => {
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
  }, [debouncedQuery, value?.label, nearLat, nearLng]);

  const selectPlace = (place: Place) => {
    setQuery(place.label);
    setResults([]);
    setSearched(false);
    onSelect(place);
  };

  const clear = () => {
    setQuery("");
    setResults([]);
    setError(null);
    setSearched(false);
    onClear?.();
  };

  const showResults = query.trim().length > 0 && query !== value?.label;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const updateDropdownRect = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setDropdownRect({ top: rect.bottom + 8, left: rect.left, width: rect.width });
  }, []);

  useEffect(() => {
    if (!open || !showResults) return;
    updateDropdownRect();
    window.addEventListener("resize", updateDropdownRect);
    window.addEventListener("scroll", updateDropdownRect, true);
    return () => {
      window.removeEventListener("resize", updateDropdownRect);
      window.removeEventListener("scroll", updateDropdownRect, true);
    };
  }, [open, showResults, updateDropdownRect]);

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

  return (
    <div ref={rootRef} className="relative">
      <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted lg:mb-1.5 lg:gap-2 lg:text-[11px]">
        <PinIcon className="h-3.5 w-3.5" />
        {label}
      </div>

      <div className={`flex min-h-[48px] items-center gap-1 rounded-xl border border-ink-line bg-ink-850 pl-2.5 pr-1 transition-colors focus-within:border-neon/70 lg:min-h-[58px] lg:gap-1.5 lg:rounded-2xl lg:px-3 ${disabled ? "opacity-60" : ""}`}>
        <input
          ref={inputRef}
          inputMode="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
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
          onBlur={() => {
            // Delay to allow click on listbox item
            setTimeout(() => setOpen(false), 200);
          }}
          className="h-[46px] min-w-0 flex-1 bg-transparent text-[16px] font-medium text-white outline-none placeholder:text-muted/70 lg:h-[56px]"
        />

        {loading ? (
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-neon border-t-transparent" />
        ) : null}

        {onUseMyLocation ? (
          <button
            type="button"
            onClick={onUseMyLocation}
            disabled={myLocationDisabled}
            aria-label={`Usar mi ubicación actual como ${label.toLowerCase()}`}
            title="Usar mi ubicación actual"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neon transition-colors hover:bg-neon/10 active:scale-95 disabled:opacity-40 lg:h-11 lg:w-11"
          >
            <CrosshairIcon className="h-5 w-5" />
          </button>
        ) : null}

        {onPickOnMap ? (
          <button
            type="button"
            onClick={onPickOnMap}
            aria-label={`Seleccionar ${label.toLowerCase()} en el mapa`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neon transition-colors hover:bg-neon/10 active:scale-95 lg:h-11 lg:w-11"
          >
            <PinIcon className="h-5 w-5" />
          </button>
        ) : null}

        {query.length > 0 ? (
          <button
            type="button"
            onClick={clear}
            aria-label={`Borrar ${label.toLowerCase()}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-white lg:h-11 lg:w-11"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {open && showResults && dropdownRect
        ? createPortal(
            <div
              className="fixed z-[9999] overflow-y-auto rounded-2xl"
              style={{
                top: dropdownRect.top,
                left: dropdownRect.left,
                width: dropdownRect.width,
                maxHeight: `min(280px, calc(100dvh - ${dropdownRect.top}px - 16px))`,
              }}
            >
              <ul
                id={listboxId}
                role="listbox"
                aria-label={label}
                className="rounded-2xl border border-ink-line bg-ink-850 shadow-panel"
              >
                {results.length > 0 ? (
                  results.map((place, index) => (
                    <li
                      key={`${place.lat}-${place.lng}-${index}`}
                      role="option"
                      aria-selected={index === activeIndex}
                    >
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectPlace(place)}
                        className={`flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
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
                  ))
                ) : (
                  <li className="px-4 py-4 text-sm text-muted">
                    {loading
                      ? "Buscando direcciones…"
                      : query.trim().length < 3
                      ? "Escribe al menos 3 letras para buscar."
                      : error
                      ? error
                      : searched
                      ? "Sin resultados. Prueba con una calle, ciudad o lugar."
                      : "Escribe una dirección, calle o lugar."}
                  </li>
                )}

                <li className="border-t border-ink-line/70 px-4 py-2 text-[10px] font-medium uppercase tracking-wider text-muted/70">
                  Búsqueda: OpenStreetMap Nominatim
                </li>
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
