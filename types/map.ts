import type { LatLng, Place, RoutePaceSegment, RoutePlan } from "@/types/navigation";

export interface MapViewProps {
  mode: "planning" | "navigation";
  routes?: RoutePlan[];
  selectedRouteId?: string | null;
  origin?: Place | null;
  destination?: Place | null;
  userLocation?: LatLng | null;
  accuracy?: number | null;
  heading?: number;
  zoom?: number;
  onMapClick?: (latlng: LatLng) => void;
  pendingSelection?: "origin" | "destination" | null;
  /** Punto elegido en el mapa mientras se confirma el origen o el destino. */
  selectionPoint?: LatLng | null;
  /** Permite tocar otra línea de ruta para seleccionarla. */
  onRouteSelect?: (routeId: string) => void;
  /** En navegación: false = modo libre (el usuario paneó el mapa a mano). */
  followUser?: boolean;
  /** Al cambiar de valor, la cámara vuelve animada a la posición del usuario. */
  recenterSignal?: number;
  /** Centra en la posición actual y reanuda el seguimiento (flecha offscreen). */
  onRecenter?: () => void;
  /** Se invoca cuando el usuario arrastra el mapa durante la navegación. */
  onUserPan?: () => void;
  /** Ruta ya recorrida durante la navegación (breadcrumb GPS). */
  traveledPath?: LatLng[];
  /** Tramos recorridos con ritmo real (verde/ámbar/rojo) en navegación. */
  paceSegments?: RoutePaceSegment[];
}
