export interface ValhallaManeuver {
  type: number;
  instruction?: string;
  verbal_pre_transition_instruction?: string;
  verbal_post_transition_instruction?: string;
  verbal_transition_alert_instruction?: string;
  verbal_succinct_transition_instruction?: string;
  street_names?: string[];
  begin_street_names?: string[];
  roundabout_exit_count?: number;
  bearing_before?: number;
  bearing_after?: number;
  time: number;
  length: number;
  begin_shape_index: number;
  end_shape_index: number;
  travel_mode?: string;
  travel_type?: string;
  verbal_multi_cue?: boolean;
}

export interface ValhallaSummary {
  time: number;
  length: number;
  has_toll?: boolean;
  has_highway?: boolean;
  has_ferry?: boolean;
  has_time_restrictions?: boolean;
}

export interface ValhallaLocation {
  lat: number;
  lon: number;
  type?: string;
  heading?: number;
  heading_tolerance?: number;
}

export interface ValhallaLeg {
  maneuvers: ValhallaManeuver[];
  summary: ValhallaSummary;
  shape: string;
}

export interface ValhallaTrip {
  locations?: Array<{
    lat: number;
    lon: number;
    type?: string;
    name?: string;
  }>;
  legs: ValhallaLeg[];
  summary: ValhallaSummary;
  status: number;
  status_message?: string;
  units: "kilometers" | "miles" | string;
  language: string;
}

export interface ValhallaAlternate {
  trip: ValhallaTrip;
}

export interface ValhallaRouteResponse {
  trip: ValhallaTrip;
  alternates?: Array<ValhallaAlternate | ValhallaTrip>;
}

export interface ValhallaRouteRequest {
  locations: ValhallaLocation[];
  costing: string;
  costing_options?: Record<string, Record<string, number>>;
  directions_options: {
    language: string;
    units: "kilometers" | "miles";
  };
  alternates?: number;
}
