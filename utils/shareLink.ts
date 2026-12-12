import type { Place, TravelMode } from "@/types/navigation";

export interface SharedRouteParams {
  origin: Place;
  destination: Place;
  mode?: TravelMode;
}

const MODES: TravelMode[] = ["auto", "motorcycle", "pedestrian"];
const MAX_LABEL_LENGTH = 120;

function formatCoords(place: { lat: number; lng: number }): string {
  return `${place.lat.toFixed(6)},${place.lng.toFixed(6)}`;
}

function cleanLabel(label: string | null | undefined): string | undefined {
  const cleaned = label?.trim().slice(0, MAX_LABEL_LENGTH);
  return cleaned ? cleaned : undefined;
}

/** Enlace para abrir el planificador con origen, destino y modo ya puestos. */
export function buildShareUrl(
  origin: Place,
  destination: Place,
  mode: TravelMode,
  baseUrl: string,
): string {
  const params = new URLSearchParams();
  params.set("o", formatCoords(origin));
  const originLabel = cleanLabel(origin.label);
  if (originLabel) params.set("ol", originLabel);
  params.set("d", formatCoords(destination));
  const destinationLabel = cleanLabel(destination.label);
  if (destinationLabel) params.set("dl", destinationLabel);
  params.set("m", mode);
  return `${baseUrl}?${params.toString()}`;
}

function parseCoords(raw: string | null): { lat: number; lng: number } | null {
  if (!raw) return null;
  const parts = raw.split(",");
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** Lee `?o=lat,lng&ol=…&d=lat,lng&dl=…&m=auto` validando rangos y modo. */
export function parseShareParams(search: string): SharedRouteParams | null {
  const params = new URLSearchParams(search);
  const originCoords = parseCoords(params.get("o"));
  const destinationCoords = parseCoords(params.get("d"));
  if (!originCoords || !destinationCoords) return null;
  if (
    Math.abs(originCoords.lat - destinationCoords.lat) < 1e-6 &&
    Math.abs(originCoords.lng - destinationCoords.lng) < 1e-6
  ) {
    return null;
  }

  const originLabel =
    cleanLabel(params.get("ol")) ??
    `${originCoords.lat.toFixed(5)}, ${originCoords.lng.toFixed(5)}`;
  const destinationLabel =
    cleanLabel(params.get("dl")) ??
    `${destinationCoords.lat.toFixed(5)}, ${destinationCoords.lng.toFixed(5)}`;

  const modeRaw = params.get("m");
  const mode = MODES.includes(modeRaw as TravelMode)
    ? (modeRaw as TravelMode)
    : undefined;

  return {
    origin: {
      ...originCoords,
      label: originLabel,
      detail: originLabel,
      source: "search",
    },
    destination: {
      ...destinationCoords,
      label: destinationLabel,
      detail: destinationLabel,
      source: "search",
    },
    mode,
  };
}
