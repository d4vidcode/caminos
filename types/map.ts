import type { LatLng, Place, RoutePlan } from "@/types/navigation";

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
}
