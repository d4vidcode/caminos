import type { AppSettings } from "@/types/settings";

export type UnitSystem = AppSettings["units"];

let unitSystem: UnitSystem = "metric";

/**
 * Cambia el sistema de unidades de toda la interfaz. Se llama desde
 * SettingsProvider para que también lo usen los textos hablados.
 */
export function configureUnits(next: UnitSystem): void {
  unitSystem = next;
}

export function getUnitSystem(): UnitSystem {
  return unitSystem;
}

function decimal(value: number, digits: number): string {
  return value.toFixed(digits).replace(".", ",");
}

export function formatDistance(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return "—";
  const value = Math.max(0, meters);

  if (unitSystem === "imperial") {
    const feet = value * 3.28084;

    if (feet < 1000) {
      const rounded =
        feet >= 100
          ? Math.round(feet / 10) * 10
          : feet >= 20
            ? Math.round(feet / 5) * 5
            : Math.round(feet);

      if (rounded < 1000) return `${rounded} ft`;
    }

    const miles = value / 1609.344;
    return `${decimal(miles, miles < 10 ? 1 : 0)} mi`;
  }

  if (value < 1000) {
    const rounded =
      value >= 100
        ? Math.round(value / 10) * 10
        : value >= 20
          ? Math.round(value / 5) * 5
          : Math.round(value);

    if (rounded >= 1000) return "1,0 km";
    return `${rounded} m`;
  }

  const km = value / 1000;
  const digits = km < 10 ? 1 : 0;
  return `${decimal(km, digits)} km`;
}

/**
 * Distancia para la voz. Se redondea a decenas para que suene natural y usa
 * palabras completas ("metros", "kilómetros", "pies", "millas").
 */
export function formatSpokenDistance(meters: number): string {
  if (!Number.isFinite(meters)) return "";
  const value = Math.max(0, meters);

  if (unitSystem === "imperial") {
    const feet = value * 3.28084;
    if (feet < 1000) {
      return `${Math.max(10, Math.round(feet / 10) * 10)} pies`;
    }
    const miles = Math.round((feet / 5280) * 10) / 10;
    return miles === 1 ? "1 milla" : `${decimal(miles, 1)} millas`;
  }

  if (value >= 1000) {
    const km = Math.round(value / 100) / 10;
    return km === 1
      ? "1 kilómetro"
      : `${decimal(km, 1)} kilómetros`;
  }
  return `${Math.max(10, Math.round(value / 10) * 10)} metros`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));

  if (total < 60) return "menos de 1 min";
  if (total < 3600) return `${Math.round(total / 60)} min`;

  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
}

export function formatDurationCompact(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  if (total <= 0) return "0 min";
  if (total < 3600) return `${Math.max(1, Math.round(total / 60))} min`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
}

export function formatEta(timestamp: number | null | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "--:--";
  return new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function formatSpeedKmh(speedMetersPerSecond: number): string {
  return `${Math.max(0, Math.round(speedMetersPerSecond * 3.6))}`;
}

export function formatSpeed(speedMetersPerSecond: number): string {
  const value = Math.max(0, speedMetersPerSecond);
  if (unitSystem === "imperial") {
    return `${Math.round(value * 2.23694)} mph`;
  }
  return `${Math.round(value * 3.6)} km/h`;
}

export function formatAccuracy(accuracy: number | null | undefined): string {
  if (accuracy == null || !Number.isFinite(accuracy)) return "—";

  if (unitSystem === "imperial") {
    const feet = accuracy * 3.28084;
    if (feet < 1000) return `±${Math.round(feet)} ft`;
    return `±${decimal(feet / 5280, 1)} mi`;
  }

  return `±${Math.round(accuracy)} m`;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
  }).format(new Date(timestamp));
}

export function compactLabel(label: string, max = 46): string {
  const clean = label.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}
