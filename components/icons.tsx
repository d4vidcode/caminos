import {
  ArrowUpDown,
  Briefcase,
  Car,
  Check,
  ChevronRight,
  Crosshair,
  Flag,
  Footprints,
  Fuel,
  History,
  Home,
  MapPin,
  Navigation,
  Palette,
  Pencil,
  Pill,
  Plus,
  RefreshCw,
  Route,
  Search,
  Settings,
  Share2,
  SquareParking,
  TriangleAlert,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { SVGProps } from "react";

// Iconos de Lucide re-exportados con los nombres que ya usa la app.
export const SearchIcon = Search;
export const PinIcon = MapPin;
export const CrosshairIcon = Crosshair;
export const CarIcon = Car;
export const WalkIcon = Footprints;
export const VolumeIcon = Volume2;
export const MuteIcon = VolumeX;
export const CloseIcon = X;
export const RouteIcon = Route;
export const NavigationIcon = Navigation;
export const FlagIcon = Flag;
export const CheckIcon = Check;
export const RefreshIcon = RefreshCw;
export const AlertIcon = TriangleAlert;
export const ChevronRightIcon = ChevronRight;
export const PlusIcon = Plus;
export const GearIcon = Settings;
export const SwapIcon = ArrowUpDown;
export const PaletteIcon = Palette;
export const XIcon = X;
export const HomeIcon = Home;
export const WorkIcon = Briefcase;
export const HistoryIcon = History;
export const ShareIcon = Share2;
export const FuelIcon = Fuel;
export const PillIcon = Pill;
export const ParkingIcon = SquareParking;
export const PencilIcon = Pencil;

// Lucide no tiene icono de moto: se conserva el SVG propio con el mismo
// estilo de trazo (24x24, stroke 2, currentColor).
type IconProps = SVGProps<SVGSVGElement>;

export function MotorcycleIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <circle cx="5" cy="16.5" r="3.5" />
      <circle cx="19" cy="16.5" r="3.5" />
      <path d="M8.5 16.5h4l3-7h-3M10 9h5l2 4.5" />
      <path d="M15.5 9 17 6h2" />
    </svg>
  );
}
