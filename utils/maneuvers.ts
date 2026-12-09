import type { ManeuverKind } from "@/types/navigation";
import { formatSpokenDistance } from "@/utils/format";

const KIND_BY_TYPE: Record<number, ManeuverKind> = {
  1: "depart",
  2: "depart",
  3: "depart",
  4: "arrive",
  5: "arrive",
  6: "arrive",
  7: "straight",
  8: "straight",
  9: "slight-right",
  10: "right",
  11: "sharp-right",
  12: "uturn-right",
  13: "uturn-left",
  14: "sharp-left",
  15: "left",
  16: "slight-left",
  17: "ramp-straight",
  18: "ramp-right",
  19: "ramp-left",
  20: "exit-right",
  21: "exit-left",
  22: "straight",
  23: "fork-right",
  24: "fork-left",
  25: "merge",
  26: "roundabout",
  27: "roundabout-exit",
  28: "ferry",
  29: "ferry",
  41: "merge",
  42: "merge",
};

const ORDINAL_SHORT = [
  "1.ª",
  "2.ª",
  "3.ª",
  "4.ª",
  "5.ª",
  "6.ª",
  "7.ª",
  "8.ª",
];

const ORDINAL_WORD = [
  "primera",
  "segunda",
  "tercera",
  "cuarta",
  "quinta",
  "sexta",
  "séptima",
  "octava",
];

export function kindFromValhallaType(type: number): ManeuverKind {
  return KIND_BY_TYPE[type] ?? "unknown";
}

export function ordinalShort(exit: number): string {
  const index = Math.max(1, Math.round(exit)) - 1;
  return ORDINAL_SHORT[index] ?? `${index + 1}.ª`;
}

export function ordinalWord(exit: number): string {
  const index = Math.max(1, Math.round(exit)) - 1;
  return ORDINAL_WORD[index] ?? `${index + 1}.ª`;
}

export function parseRoundaboutExit(instruction: string | undefined): number | undefined {
  if (!instruction) return undefined;
  const match =
    instruction.match(/\bsalida\s+(\d+)\s*(?:\.?\s*[ªº°])?/i) ??
    instruction.match(/(\d+)\s*\.?\s*[ªº°]\s*salida/i);
  if (!match) return undefined;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function extractTargetStreet(instruction: string | undefined): string {
  if (!instruction) return "";

  const hacia = instruction.match(/\bhacia\s+(.+?)(?:\s*\.\s*$|$)/i);
  if (hacia?.[1]) return cleanStreet(hacia[1]);

  const direction = instruction.match(
    /\ben\s+direcci[oó]n\s+a\s+(.+?)(?:\s*\.\s*$|$)/i,
  );
  if (direction?.[1]) return cleanStreet(direction[1]);

  return "";
}

function cleanStreet(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/[.;,\s]+$/g, "")
    .trim();
}

export function joinStreetNames(names: string[] | undefined): string {
  if (!names?.length) return "";
  const unique: string[] = [];
  for (const raw of names) {
    const name = cleanStreet(raw);
    if (name && !unique.includes(name)) unique.push(name);
  }
  return unique.slice(0, 2).join(" / ");
}

export function actionForStep(
  kind: ManeuverKind,
  streetName: string,
  roundaboutExit?: number,
): string {
  switch (kind) {
    case "depart":
      return "Comienza la ruta";
    case "arrive":
      return "Llegada al destino";
    case "straight":
      return "Continúa recto";
    case "left":
      return "Gira a la izquierda";
    case "slight-left":
      return "Gira levemente a la izquierda";
    case "sharp-left":
      return "Giro cerrado a la izquierda";
    case "right":
      return "Gira a la derecha";
    case "slight-right":
      return "Gira levemente a la derecha";
    case "sharp-right":
      return "Giro cerrado a la derecha";
    case "uturn-left":
    case "uturn-right":
      return "Cambio de sentido";
    case "roundabout":
      return `Toma la ${ordinalShort(roundaboutExit ?? 1)} salida`;
    case "roundabout-exit":
      return "Sal de la rotonda";
    case "fork-left":
      return "Mantente a la izquierda";
    case "fork-right":
      return "Mantente a la derecha";
    case "merge":
      return "Incorpórate a la vía";
    case "ramp-left":
      return "Toma la rampa a la izquierda";
    case "ramp-right":
      return "Toma la rampa a la derecha";
    case "ramp-straight":
      return "Continúa por la rampa";
    case "exit-left":
      return "Toma la salida a la izquierda";
    case "exit-right":
      return "Toma la salida a la derecha";
    case "ferry":
      return "Toma el transbordador";
    default:
      return streetName ? `Continúa hacia ${streetName}` : "Continúa";
  }
}

export function voiceActionForStep(
  kind: ManeuverKind,
  streetName: string,
  roundaboutExit?: number,
): string {
  const street = streetName ? ` hacia ${streetName}` : "";

  switch (kind) {
    case "depart":
      return streetName ? `comienza la ruta por ${streetName}` : "comienza la ruta";
    case "arrive":
      return "has llegado a tu destino";
    case "straight":
      return `continúa recto${street}`;
    case "left":
      return `gira a la izquierda${street}`;
    case "slight-left":
      return `gira levemente a la izquierda${street}`;
    case "sharp-left":
      return `haz un giro cerrado a la izquierda${street}`;
    case "right":
      return `gira a la derecha${street}`;
    case "slight-right":
      return `gira levemente a la derecha${street}`;
    case "sharp-right":
      return `haz un giro cerrado a la derecha${street}`;
    case "uturn-left":
    case "uturn-right":
      return "haz un cambio de sentido";
    case "roundabout":
      return `entra a la rotonda y toma la ${ordinalWord(
        roundaboutExit ?? 1,
      )} salida${street}`;
    case "roundabout-exit":
      return `sal de la rotonda${street}`;
    case "fork-left":
      return `mantente a la izquierda${street}`;
    case "fork-right":
      return `mantente a la derecha${street}`;
    case "merge":
      return `incorpórate a la vía${street}`;
    case "ramp-left":
      return `toma la rampa a la izquierda${street}`;
    case "ramp-right":
      return `toma la rampa a la derecha${street}`;
    case "ramp-straight":
      return `continúa por la rampa${street}`;
    case "exit-left":
      return `toma la salida a la izquierda${street}`;
    case "exit-right":
      return `toma la salida a la derecha${street}`;
    case "ferry":
      return "toma el transbordador";
    default:
      return `continúa${street}`;
  }
}

export function buildVoiceAnnouncement(
  voiceInstruction: string,
  kind: ManeuverKind,
  meters: number | null,
): string {
  if (kind === "arrive") return "Has llegado a tu destino.";

  const prefix =
    meters == null ? "Ahora, " : `En ${formatSpokenDistance(meters)}, `;
  return `${prefix}${voiceInstruction}.`;
}

export function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}
