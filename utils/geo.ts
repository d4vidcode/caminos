import type { LatLng } from "@/types/navigation";

const EARTH_RADIUS_M = 6_371_008.8;
const METERS_PER_DEG_LAT = 110_574;
const METERS_PER_DEG_LNG = 111_320;

export const toRad = (degrees: number) => (degrees * Math.PI) / 180;
export const toDeg = (radians: number) => (radians * 180) / Math.PI;

export function normalizeHeading(heading: number): number {
  const value = heading % 360;
  return value < 0 ? value + 360 : value;
}

export function haversine(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const deltaLat = lat2 - lat1;
  const deltaLng = toRad(b.lng - a.lng);

  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const deltaLng = toRad(b.lng - a.lng);

  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);

  return normalizeHeading(toDeg(Math.atan2(y, x)));
}

/** Mezcla dos rumbos por el camino angular más corto. */
export function smoothHeading(previous: number, next: number, alpha: number): number {
  if (!Number.isFinite(previous)) return normalizeHeading(next);
  const delta = ((next - previous + 540) % 360) - 180;
  return normalizeHeading(previous + delta * alpha);
}

export interface ProjectedPoint {
  lat: number;
  lng: number;
  x: number;
  y: number;
}

export interface RouteMetrics {
  points: ProjectedPoint[];
  cumulative: number[];
  total: number;
  originLat: number;
  originLng: number;
  cosLat: number;
}

/**
 * Proyecta la ruta a metros locales una sola vez. Con esto el seguimiento GPS
 * evita trigonometría por segmento en cada actualización (importante en móviles viejos).
 */
export function buildRouteMetrics(shape: LatLng[]): RouteMetrics {
  const originLat = shape[0]?.lat ?? 0;
  const originLng = shape[0]?.lng ?? 0;
  const cosLat = Math.cos(toRad(originLat));

  const points: ProjectedPoint[] = new Array(shape.length);
  const cumulative: number[] = new Array(shape.length);

  for (let i = 0; i < shape.length; i += 1) {
    const point = shape[i];
    const x = (point.lng - originLng) * METERS_PER_DEG_LNG * cosLat;
    const y = (point.lat - originLat) * METERS_PER_DEG_LAT;
    points[i] = { lat: point.lat, lng: point.lng, x, y };

    if (i === 0) {
      cumulative[i] = 0;
    } else {
      const previous = points[i - 1];
      cumulative[i] = cumulative[i - 1] + Math.hypot(x - previous.x, y - previous.y);
    }
  }

  return {
    points,
    cumulative,
    total: cumulative[cumulative.length - 1] ?? 0,
    originLat,
    originLng,
    cosLat,
  };
}

export interface NearestRoutePoint {
  /** Distancia perpendicular a la polilínea, en metros. */
  distance: number;
  /** Distancia recorrida sobre la ruta hasta el punto más cercano. */
  along: number;
  segmentIndex: number;
  snapped: LatLng;
}

/**
 * Proyecta la posición GPS sobre la polilínea. Con `hintIndex` (segmento del
 * fix anterior) escanea solo una ventana alrededor del avance; si el mejor
 * candidato no está cerca y en el interior de la ventana, repite con
 * búsqueda completa para no perder nunca el punto real más cercano.
 */
export function nearestPointOnRoute(
  metrics: RouteMetrics,
  position: LatLng,
  hintIndex?: number,
): NearestRoutePoint {
  const { points, cumulative } = metrics;
  if (points.length === 0) {
    return {
      distance: Number.POSITIVE_INFINITY,
      along: 0,
      segmentIndex: 0,
      snapped: position,
    };
  }
  if (points.length === 1) {
    return {
      distance: haversine(points[0], position),
      along: 0,
      segmentIndex: 0,
      snapped: { lat: points[0].lat, lng: points[0].lng },
    };
  }

  const px = (position.lng - metrics.originLng) * METERS_PER_DEG_LNG * metrics.cosLat;
  const py = (position.lat - metrics.originLat) * METERS_PER_DEG_LAT;

  let bestDistanceSq = Number.POSITIVE_INFINITY;
  let bestAlong = 0;
  let bestIndex = 0;
  let bestRatio = 0;

  const scan = (fromIndex: number, toIndex: number) => {
    for (let i = fromIndex; i <= toIndex; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSq = dx * dx + dy * dy;

      let ratio = 0;
      if (lengthSq > 0) {
        ratio = ((px - a.x) * dx + (py - a.y) * dy) / lengthSq;
        if (ratio < 0) ratio = 0;
        else if (ratio > 1) ratio = 1;
      }

      const closestX = a.x + dx * ratio;
      const closestY = a.y + dy * ratio;
      const distanceSq = (px - closestX) ** 2 + (py - closestY) ** 2;

      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = i;
        bestRatio = ratio;
        bestAlong =
          cumulative[i] + Math.sqrt(lengthSq) * ratio;
      }
    }
  };

  const segmentCount = points.length - 1;
  const useWindow =
    hintIndex != null &&
    Number.isFinite(hintIndex) &&
    segmentCount > 240;

  if (useWindow) {
    const hint = Math.floor(hintIndex);
    const windowStart = Math.max(0, hint - 48);
    const windowEnd = Math.min(segmentCount - 1, hint + 48);
    scan(windowStart, windowEnd);
    const bestOnWindowEdge =
      bestIndex === windowStart || bestIndex === windowEnd;
    if (bestDistanceSq > 30 * 30 || bestOnWindowEdge) {
      // Lejos de la ventana, en su borde o en un lazo de la ruta: escaneo total.
      bestDistanceSq = Number.POSITIVE_INFINITY;
      scan(0, segmentCount - 1);
    }
  } else {
    scan(0, segmentCount - 1);
  }

  const a = points[bestIndex];
  const b = points[bestIndex + 1];

  return {
    distance: Math.sqrt(bestDistanceSq),
    along: bestAlong,
    segmentIndex: bestIndex,
    snapped: {
      lat: a.lat + (b.lat - a.lat) * bestRatio,
      lng: a.lng + (b.lng - a.lng) * bestRatio,
    },
  };
}

/** Rumbo de la ruta en un punto de avance dado, útil antes de moverse. */
export function routeBearingAt(metrics: RouteMetrics, along: number): number {
  const { points, cumulative } = metrics;
  if (points.length < 2) return 0;

  let index = 0;
  for (let i = 0; i < cumulative.length - 1; i += 1) {
    if (cumulative[i + 1] >= along) {
      index = i;
      break;
    }
  }

  const from = points[index];
  const to = points[Math.min(index + 2, points.length - 1)];
  if (!from || !to) return 0;
  return bearing({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng });
}

/** Punto aproximado a una distancia dada sobre la ruta. */
export function pointAtDistance(metrics: RouteMetrics, along: number): LatLng {
  if (metrics.points.length === 0) return { lat: 0, lng: 0 };
  if (along <= 0) {
    const first = metrics.points[0];
    return { lat: first.lat, lng: first.lng };
  }
  if (along >= metrics.total) {
    const last = metrics.points[metrics.points.length - 1];
    return { lat: last.lat, lng: last.lng };
  }

  for (let i = 0; i < metrics.cumulative.length - 1; i += 1) {
    const start = metrics.cumulative[i];
    const end = metrics.cumulative[i + 1];
    if (along <= end) {
      const ratio = (along - start) / Math.max(1e-6, end - start);
      const a = metrics.points[i];
      const b = metrics.points[i + 1];
      return {
        lat: a.lat + (b.lat - a.lat) * ratio,
        lng: a.lng + (b.lng - a.lng) * ratio,
      };
    }
  }

  const last = metrics.points[metrics.points.length - 1];
  return { lat: last.lat, lng: last.lng };
}

export type PaceLevel = "free" | "slow" | "heavy";

/**
 * Nivel de ritmo para un ratio velocidad real/esperada, con los mismos
 * umbrales que la detección de tráfico (>=0.65 fluido, <0.35 atasco).
 */
export function paceLevelForRatio(ratio: number): PaceLevel {
  if (ratio >= 0.65) return "free";
  if (ratio >= 0.35) return "slow";
  return "heavy";
}

/** Distancia acumulada (m) de cada punto de la forma de la ruta. */
export function routeCumulative(shape: LatLng[]): number[] {
  const cumulative: number[] = new Array(shape.length);
  for (let i = 0; i < shape.length; i += 1) {
    cumulative[i] =
      i === 0 ? 0 : cumulative[i - 1] + haversine(shape[i - 1], shape[i]);
  }
  return cumulative;
}

/**
 * Subtramo de la ruta entre dos distancias acumuladas, interpolando los
 * puntos de corte para que el borde sea exacto aunque ningún vértice caiga
 * justo en el límite.
 */
export function sliceRouteByAlong(
  shape: LatLng[],
  cumulative: number[],
  from: number,
  to: number,
): LatLng[] {
  const points: LatLng[] = [];
  const push = (point: LatLng) => {
    const last = points[points.length - 1];
    if (!last || Math.abs(last.lat - point.lat) > 1e-9 || Math.abs(last.lng - point.lng) > 1e-9) {
      points.push(point);
    }
  };

  for (let i = 0; i < shape.length - 1; i += 1) {
    const a = shape[i];
    const b = shape[i + 1];
    const start = cumulative[i];
    const end = cumulative[i + 1];
    if (end < from || start > to) continue;
    const span = Math.max(1e-6, end - start);
    const at = (distance: number): LatLng => {
      const t = (distance - start) / span;
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      };
    };
    push(at(Math.max(start, from)));
    push(at(Math.min(end, to)));
  }

  return points;
}

export function isValidLatLng(value: LatLng | null | undefined): value is LatLng {
  return Boolean(
    value &&
      Number.isFinite(value.lat) &&
      Number.isFinite(value.lng) &&
      Math.abs(value.lat) <= 90 &&
      Math.abs(value.lng) <= 180,
  );
}
