import type { LatLng } from "@/types/navigation";

export interface GeoFix {
  position: LatLng;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export function geolocationSupported(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

export function getCurrentPosition(
  options: { timeout?: number; maximumAge?: number; requireHighAccuracy?: boolean } = {},
): Promise<GeoFix> {
  return new Promise((resolve, reject) => {
    if (!geolocationSupported()) {
      reject(new Error("Este dispositivo no soporta geolocalización."));
      return;
    }

    const maxAge = options.requireHighAccuracy ? 0 : options.maximumAge ?? 5_000;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const fix = toFix(position);
        if (!fix) {
          reject(new Error("La ubicación recibida no es válida."));
          return;
        }

        // Si pedimos alta precisión y la exactitud es mala (>100m), rechazamos
        if (options.requireHighAccuracy && fix.accuracy != null && fix.accuracy > 100) {
          reject(new Error(`Precisión insuficiente (±${Math.round(fix.accuracy)}m). Sal a cielo abierto y espera a que el GPS fije.`));
          return;
        }

        resolve(fix);
      },
      (error) => reject(error),
      {
        enableHighAccuracy: true,
        timeout: options.timeout ?? 15_000,
        maximumAge: maxAge,
      },
    );
  });
}

export function toFix(position: GeolocationPosition): GeoFix | null {
  const { latitude, longitude, accuracy, heading, speed } = position.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  return {
    position: { lat: latitude, lng: longitude },
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    heading: heading != null && Number.isFinite(heading) ? heading : null,
    speed: speed != null && Number.isFinite(speed) && speed >= 0 ? speed : null,
    timestamp: position.timestamp || Date.now(),
  };
}

export function geolocationErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as GeolocationPositionError).code;
    if (code === 1) {
      return "Permiso de ubicación denegado. Actívalo en los ajustes del navegador para navegar.";
    }
    if (code === 2) {
      return "No se pudo determinar tu ubicación. Busca cielo abierto e inténtalo de nuevo.";
    }
    if (code === 3) {
      return "La señal GPS tardó demasiado. Seguimos intentando localizarte.";
    }
  }
  if (error instanceof Error) return error.message;
  return "No se pudo obtener tu ubicación.";
}
