"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from "react";

import type { AppSettings, MapStyleId } from "@/types/settings";
import type { TravelMode } from "@/types/navigation";
import { DEFAULT_SETTINGS, MAP_STYLES } from "@/types/settings";
import { configureSpeech } from "@/services/speech";
import { configureUnits } from "@/utils/format";
import { saveSettings, loadSettings } from "@/utils/settingsStorage";

type Action =
  | { type: "INIT"; payload: Partial<AppSettings> }
  | { type: "SET_MAP_STYLE"; payload: MapStyleId }
  | { type: "SET_TRAVEL_MODE"; payload: TravelMode }
  | { type: "SET_VOICE"; payload: Partial<AppSettings["voice"]> }
  | { type: "SET_UNITS"; payload: AppSettings["units"] }
  | { type: "SET_BOOL"; payload: { key: keyof Omit<AppSettings, "mapStyle" | "travelMode" | "voice" | "units">; value: boolean } }
  | { type: "SET_NUMBER"; payload: { key: "recalcThresholdMeters" | "recalcThresholdDurationMs"; value: number } }
  | { type: "RESET" };

function reducer(state: AppSettings, action: Action): AppSettings {
  switch (action.type) {
    case "INIT":
      return {
        ...state,
        ...action.payload,
        voice: { ...state.voice, ...(action.payload.voice ?? {}) },
      };
    case "SET_MAP_STYLE":
      return { ...state, mapStyle: action.payload };
    case "SET_TRAVEL_MODE":
      return { ...state, travelMode: action.payload };
    case "SET_VOICE":
      return { ...state, voice: { ...state.voice, ...action.payload } };
    case "SET_UNITS":
      return { ...state, units: action.payload };
    case "SET_BOOL":
      return { ...state, [action.payload.key]: action.payload.value };
    case "SET_NUMBER":
      return { ...state, [action.payload.key]: action.payload.value };
    case "RESET":
      return DEFAULT_SETTINGS;
    default:
      return state;
  }
}

interface SettingsContextValue {
  settings: AppSettings;
  availableStyles: typeof MAP_STYLES;
  setMapStyle: (id: MapStyleId) => void;
  setTravelMode: (mode: TravelMode) => void;
  setVoice: (voice: Partial<AppSettings["voice"]>) => void;
  setUnits: (units: AppSettings["units"]) => void;
  setBoolean: (key: keyof Omit<AppSettings, "mapStyle" | "travelMode" | "voice" | "units">, value: boolean) => void;
  setNumber: (key: "recalcThresholdMeters" | "recalcThresholdDurationMs", value: number) => void;
  reset: () => void;
  ready: boolean;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSettings()
      .then((loaded) => {
        if (!cancelled && loaded) {
          dispatch({ type: "INIT", payload: loaded });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (ready) {
      void saveSettings(state);
    }
  }, [state, ready]);

  // Propaga los ajustes a los servicios globales y al documento.
  useEffect(() => {
    configureSpeech(state.voice);
    configureUnits(state.units);

    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.reduceMotion = state.reduceMotion ? "true" : "false";
    root.dataset.highContrast = state.highContrast ? "true" : "false";
    root.dataset.largeText = state.largeText ? "true" : "false";
    root.dataset.mapStyle = state.mapStyle;
  }, [state]);

  const setMapStyle = (id: MapStyleId) => dispatch({ type: "SET_MAP_STYLE", payload: id });
  const setTravelMode = (mode: TravelMode) => dispatch({ type: "SET_TRAVEL_MODE", payload: mode });
  const setVoice = (voice: Partial<AppSettings["voice"]>) => dispatch({ type: "SET_VOICE", payload: voice });
  const setUnits = (units: AppSettings["units"]) => dispatch({ type: "SET_UNITS", payload: units });
  const setBoolean = (key: keyof Omit<AppSettings, "mapStyle" | "travelMode" | "voice" | "units">, value: boolean) =>
    dispatch({ type: "SET_BOOL", payload: { key, value } });
  const setNumber = (key: "recalcThresholdMeters" | "recalcThresholdDurationMs", value: number) =>
    dispatch({ type: "SET_NUMBER", payload: { key, value } });
  const reset = () => dispatch({ type: "RESET" });

  const value = useMemo(
    () => ({
      settings: state,
      availableStyles: MAP_STYLES,
      setMapStyle,
      setTravelMode,
      setVoice,
      setUnits,
      setBoolean,
      setNumber,
      reset,
      ready,
    }),
    [state, ready],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
}

export function useMapStyle() {
  const { settings, availableStyles } = useSettings();
  const style = availableStyles.find((s) => s.id === settings.mapStyle) ?? availableStyles[0];
  return { style, availableStyles };
}