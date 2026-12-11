export type TravelMode = "auto" | "motorcycle" | "pedestrian";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Place {
  lat: number;
  lng: number;
  label: string;
  detail?: string;
  source: "gps" | "search";
}

export type ManeuverKind =
  | "depart"
  | "arrive"
  | "straight"
  | "left"
  | "slight-left"
  | "sharp-left"
  | "right"
  | "slight-right"
  | "sharp-right"
  | "uturn-left"
  | "uturn-right"
  | "roundabout"
  | "roundabout-exit"
  | "fork-left"
  | "fork-right"
  | "merge"
  | "ramp-left"
  | "ramp-right"
  | "ramp-straight"
  | "exit-left"
  | "exit-right"
  | "ferry"
  | "unknown";

export interface RouteStep {
  id: string;
  kind: ManeuverKind;
  valhallaType: number;
  /** Texto completo devuelto por Valhalla (en español). */
  instruction: string;
  /** Acción corta para el banner: "Gira a la derecha". */
  action: string;
  /** Acción + calle, para la píldora "Luego". */
  shortInstruction: string;
  /** Frase sin distancia, pensada para TTS: "gira a la derecha hacia Calle X". */
  voiceInstruction: string;
  /** Calle objetivo o salida de la rotonda. */
  streetName: string;
  /** Longitud de este tramo en metros. */
  distanceMeters: number;
  durationSeconds: number;
  beginShapeIndex: number;
  endShapeIndex: number;
  /** Distancia acumulada desde el inicio de la ruta hasta esta maniobra. */
  beginAlongMeters: number;
  endAlongMeters: number;
  location: LatLng;
  roundaboutExit?: number;
  bearingBefore?: number;
  bearingAfter?: number;
  travelMode?: string;
}

export interface RoutePlan {
  id: string;
  mode: TravelMode;
  shape: LatLng[];
  steps: RouteStep[];
  distanceMeters: number;
  durationSeconds: number;
  origin: LatLng;
  destination: LatLng;
  destinationLabel: string;
  label: string;
  isPrimary: boolean;
  createdAt: number;
  warnings: {
    hasToll?: boolean;
    hasHighway?: boolean;
    hasFerry?: boolean;
  };
}

export interface CachedRoute {
  plan: RoutePlan;
  savedAt: number;
}

export interface RouteCacheEntry {
  plans: RoutePlan[];
  savedAt: number;
}

export interface RoutePaceSegment {
  /** Distancia acumulada al inicio del tramo coloreado. */
  fromAlong: number;
  /** Distancia acumulada al final del tramo coloreado. */
  toAlong: number;
  /** Ratio medio velocidad real/esperada medido en el tramo (0..1.5). */
  ratio: number;
}

export interface DetourOffer {
  /** Segundos estimados que se ahorran desviando frente al ETA con tráfico. */
  savingSeconds: number;
}

export interface NavigationSnapshot {
  status: "locating" | "navigating" | "arrived" | "error";
  position: LatLng | null;
  accuracy: number | null;
  heading: number;
  speed: number;
  nextStep: RouteStep | null;
  followingStep: RouteStep | null;
  distanceToNext: number;
  gapToFollowing: number;
  progressAlong: number;
  progressIndex: number;
  remainingDistance: number;
  remainingDuration: number;
  eta: number | null;
  /** Tráfico detectado con el GPS propio frente a la velocidad esperada del tramo. */
  traffic: "free" | "slow" | "heavy" | null;
  trafficRatio: number | null;
  /** Puntos GPS ya recorridos en esta navegación. */
  traveledPoints: LatLng[];
  /** Tramos ya recorridos con su ritmo real, para colorear la ruta. */
  paceSegments: RoutePaceSegment[];
  /** Oferta de desvío proactivo por atasco sostenido, si está activa. */
  detourOffer: DetourOffer | null;
  offRoute: boolean;
  recalculating: boolean;
  weakGps: boolean;
  mapZoom: number;
  gpsError: string | null;
}
