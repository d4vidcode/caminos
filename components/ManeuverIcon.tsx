"use client";

import { memo } from "react";

import type { ManeuverKind } from "@/types/navigation";

const ACCENT = "#25ff8f";
const WHITE = "#f5f9fc";
const EDGE = "#46586e";
const MUTED = "#647384";
const ISLAND = "#1c2b3d";

interface ManeuverIconProps {
  kind: ManeuverKind;
  roundaboutExit?: number;
  size?: number;
  className?: string;
}

/** Road stroke: slate casing under a white core, so the glyph reads as a road at any size. */
function Road({ d, width = 11 }: { d: string; width?: number }) {
  return (
    <>
      <path
        d={d}
        fill="none"
        stroke={EDGE}
        strokeWidth={width + 6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke={WHITE}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

function PlainRoad({
  d,
  width = 7,
  color = MUTED,
}: {
  d: string;
  width?: number;
  color?: string;
}) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

interface ArrowHeadProps {
  x: number;
  y: number;
  angle: number;
  color?: string;
  scale?: number;
}

/** Dart-shaped head: tip toward +x before rotation, so angle 0 points right and -90 points up. */
function ArrowHead({
  x,
  y,
  angle,
  color = ACCENT,
  scale = 1,
}: ArrowHeadProps) {
  return (
    <path
      d="M 0 -15 L 19 0 L 0 15 L 6 0 Z"
      fill={color}
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale})`}
    />
  );
}

function polar(
  cx: number,
  cy: number,
  radius: number,
  angleDegrees: number,
): [number, number] {
  const angle = (angleDegrees * Math.PI) / 180;
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

function arcPath(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
): string {
  const delta = endAngle - startAngle;
  if (Math.abs(delta) >= 359.99) {
    const [startX, startY] = polar(cx, cy, radius, startAngle);
    const [endX, endY] = polar(cx, cy, radius, startAngle + 0.01);
    return `M ${startX} ${startY} A ${radius} ${radius} 0 1 0 ${endX} ${endY}`;
  }

  const [startX, startY] = polar(cx, cy, radius, startAngle);
  const [endX, endY] = polar(cx, cy, radius, endAngle);
  const largeArc = Math.abs(delta) > 180 ? 1 : 0;
  const sweep = delta < 0 ? 0 : 1;

  return `M ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} ${sweep} ${endX} ${endY}`;
}

function Roundabout({
  exit,
  slots,
}: {
  exit: number;
  slots: number;
}) {
  const cx = 60;
  const cy = 60;
  const radius = 26;
  const selected = Math.min(Math.max(1, exit), slots);
  const selectedAngle = -((selected - 1) * 360) / slots;
  const entryAngle = 90;
  const arc = arcPath(cx, cy, radius, entryAngle, selectedAngle);
  const exitAngles = Array.from({ length: slots }, (_, index) => -(index * 360) / slots);
  const [selectedHeadX, selectedHeadY] = polar(cx, cy, radius + 18, selectedAngle);

  return (
    <>
      {/* Entry stem merging into the ring. */}
      <Road d="M 60 114 V 88" />

      {/* Exit spokes under the ring casing. */}
      {exitAngles.map((angle, index) => {
        const isSelected = index === selected - 1;
        const [x1, y1] = polar(cx, cy, radius + 4, angle);
        const [x2, y2] = polar(cx, cy, radius + (isSelected ? 15 : 18), angle);
        return (
          <g key={angle}>
            {isSelected ? (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={EDGE}
                strokeWidth={15}
                strokeLinecap="round"
              />
            ) : null}
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isSelected ? WHITE : MUTED}
              strokeWidth={isSelected ? 9 : 5}
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* Ring: casing, glow, white road, neon arc over the travelled part. */}
      <circle cx={cx} cy={cy} r={radius} fill="none" stroke={EDGE} strokeWidth={17} />
      <path
        d={arc}
        fill="none"
        stroke={ACCENT}
        strokeOpacity={0.18}
        strokeWidth={19}
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy} r={radius} fill="none" stroke={WHITE} strokeWidth={11} />
      <path d={arc} fill="none" stroke={ACCENT} strokeWidth={11} strokeLinecap="round" />

      {/* Central island. */}
      <circle cx={cx} cy={cy} r={19} fill={ISLAND} />

      <ArrowHead x={selectedHeadX} y={selectedHeadY} angle={selectedAngle} scale={0.7} />
      <ArrowHead x={cx} y={97} angle={-90} scale={0.8} />
    </>
  );
}

function StraightArrow({
  rotation = 0,
  color = WHITE,
  arrowColor = ACCENT,
}: {
  rotation?: number;
  color?: string;
  arrowColor?: string;
}) {
  return (
    <g transform={`rotate(${rotation} 60 108)`}>
      {color === WHITE ? (
        <Road d="M 60 108 V 36" />
      ) : (
        <PlainRoad d="M 60 108 V 36" width={10} color={color} />
      )}
      <ArrowHead x={60} y={30} angle={-90} color={arrowColor} />
    </g>
  );
}

function LeftTurn({ sharp = false }: { sharp?: boolean }) {
  return (
    <>
      <Road
        d={
          sharp
            ? "M 78 108 V 72 Q 78 46 56 48 L 40 58"
            : "M 78 108 V 68 Q 78 42 52 42 H 34"
        }
      />
      {sharp ? (
        <ArrowHead x={42} y={57} angle={148} />
      ) : (
        <ArrowHead x={30} y={42} angle={180} />
      )}
    </>
  );
}

function RightTurn({ sharp = false }: { sharp?: boolean }) {
  return (
    <>
      <Road
        d={sharp
          ? "M 42 108 V 72 Q 42 46 64 48 L 80 58"
          : "M 42 108 V 68 Q 42 42 68 42 H 86"}
      />
      {sharp ? (
        <ArrowHead x={78} y={57} angle={32} />
      ) : (
        <ArrowHead x={90} y={42} angle={0} />
      )}
    </>
  );
}

function Uturn({ direction }: { direction: "left" | "right" }) {
  const left = direction === "left";
  return (
    <>
      <Road
        d={
          left
            ? "M 78 108 V 62 A 18 18 0 0 0 42 62 V 96"
            : "M 42 108 V 62 A 18 18 0 0 1 78 62 V 96"
        }
      />
      <ArrowHead x={left ? 42 : 78} y={100} angle={90} scale={0.9} />
    </>
  );
}

function Fork({ direction }: { direction: "left" | "right" }) {
  const leftSelected = direction === "left";
  return (
    <>
      <Road d="M 60 110 V 76" />
      {leftSelected ? (
        <Road d="M 60 80 C 50 64 41 48 35 32" />
      ) : (
        <PlainRoad d="M 60 80 C 50 64 41 48 35 32" />
      )}
      {leftSelected ? (
        <PlainRoad d="M 60 80 C 70 64 79 48 85 32" />
      ) : (
        <Road d="M 60 80 C 70 64 79 48 85 32" />
      )}
      <ArrowHead
        x={33}
        y={28}
        angle={-117}
        color={leftSelected ? ACCENT : MUTED}
        scale={0.9}
      />
      <ArrowHead
        x={87}
        y={28}
        angle={-63}
        color={leftSelected ? MUTED : ACCENT}
        scale={0.9}
      />
    </>
  );
}

function Merge() {
  return (
    <>
      <PlainRoad d="M 28 108 C 28 78 44 66 58 56" />
      <PlainRoad d="M 92 108 C 92 78 76 66 62 56" />
      <Road d="M 60 68 V 32" />
      <ArrowHead x={60} y={28} angle={-90} />
    </>
  );
}

function Ramp({ direction }: { direction: "left" | "right" | "straight" }) {
  if (direction === "straight") {
    return (
      <>
        <StraightArrow />
        <PlainRoad d="M 64 76 C 74 62 80 48 80 34" width={6} />
      </>
    );
  }

  const left = direction === "left";
  return (
    <>
      <Road
        d={
          left
            ? "M 72 108 V 78 Q 72 52 46 48 H 36"
            : "M 48 108 V 78 Q 48 52 74 48 H 84"
        }
      />
      <ArrowHead x={left ? 32 : 88} y={48} angle={left ? 180 : 0} />
      <path
        d={left ? "M 86 108 V 90" : "M 34 108 V 90"}
        fill="none"
        stroke={MUTED}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray="2 10"
      />
    </>
  );
}

function Exit({ direction }: { direction: "left" | "right" }) {
  const left = direction === "left";
  return (
    <>
      <PlainRoad d="M 60 108 V 26" width={8} />
      {left ? (
        <Road d="M 60 82 C 48 66 38 50 33 32" />
      ) : (
        <Road d="M 60 82 C 72 66 82 50 87 32" />
      )}
      <ArrowHead x={left ? 31 : 89} y={28} angle={left ? -117 : -63} scale={0.9} />
    </>
  );
}

function Ferry() {
  return (
    <>
      <path
        d="M 32 74 H 88 L 78 94 H 42 Z"
        fill={ACCENT}
        stroke={WHITE}
        strokeWidth={4}
        strokeLinejoin="round"
      />
      <path
        d="M 60 74 V 34"
        fill="none"
        stroke={WHITE}
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M 60 38 L 84 52 L 60 60 Z"
        fill={WHITE}
      />
      <path
        d="M 26 104 C 34 96 42 112 50 104 C 58 96 66 112 74 104 C 82 96 90 112 96 104"
        fill="none"
        stroke={MUTED}
        strokeWidth={5}
        strokeLinecap="round"
      />
    </>
  );
}

function Depart() {
  return (
    <>
      <path
        d="M 60 16 L 92 104 L 60 86 L 28 104 Z"
        fill={ACCENT}
        stroke={WHITE}
        strokeWidth={6}
        strokeLinejoin="round"
      />
      <circle cx="60" cy="66" r="7" fill="#04060a" />
    </>
  );
}

function Arrive() {
  return (
    <>
      <Road d="M 44 108 V 26" />
      <path
        d="M 44 26 H 96 L 82 47 L 96 68 H 44 Z"
        fill={ACCENT}
        stroke={ACCENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <path
        d="M 55 47 L 63 55 L 78 38"
        fill="none"
        stroke="#04060a"
        strokeWidth={6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

function IconBody({
  kind,
  roundaboutExit,
}: {
  kind: ManeuverKind;
  roundaboutExit?: number;
}) {
  switch (kind) {
    case "depart":
      return <Depart />;
    case "arrive":
      return <Arrive />;
    case "left":
      return <LeftTurn />;
    case "slight-left":
      return <StraightArrow rotation={-24} />;
    case "sharp-left":
      return <LeftTurn sharp />;
    case "right":
      return <RightTurn />;
    case "slight-right":
      return <StraightArrow rotation={24} />;
    case "sharp-right":
      return <RightTurn sharp />;
    case "uturn-left":
      return <Uturn direction="left" />;
    case "uturn-right":
      return <Uturn direction="right" />;
    case "roundabout":
    case "roundabout-exit": {
      const exit = Math.max(1, Math.round(roundaboutExit ?? 1));
      const slots = Math.min(6, Math.max(4, exit));
      return <Roundabout exit={exit} slots={slots} />;
    }
    case "fork-left":
      return <Fork direction="left" />;
    case "fork-right":
      return <Fork direction="right" />;
    case "merge":
      return <Merge />;
    case "ramp-left":
      return <Ramp direction="left" />;
    case "ramp-right":
      return <Ramp direction="right" />;
    case "ramp-straight":
      return <Ramp direction="straight" />;
    case "exit-left":
      return <Exit direction="left" />;
    case "exit-right":
      return <Exit direction="right" />;
    case "ferry":
      return <Ferry />;
    case "straight":
    case "unknown":
    default:
      return <StraightArrow />;
  }
}

export const ManeuverIcon = memo(function ManeuverIcon({
  kind,
  roundaboutExit,
  size = 96,
  className,
}: ManeuverIconProps) {
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <IconBody kind={kind} roundaboutExit={roundaboutExit} />
    </svg>
  );
});
