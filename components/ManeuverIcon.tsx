"use client";

import { memo } from "react";

import type { ManeuverKind } from "@/types/navigation";

const ACCENT = "#25ff8f";
const WHITE = "#f5f9fc";
const MUTED = "#647384";

interface ManeuverIconProps {
  kind: ManeuverKind;
  roundaboutExit?: number;
  size?: number;
  className?: string;
}

interface ArrowHeadProps {
  x: number;
  y: number;
  angle: number;
  color?: string;
  scale?: number;
}

function ArrowHead({
  x,
  y,
  angle,
  color = ACCENT,
  scale = 1,
}: ArrowHeadProps) {
  return (
    <path
      d="M 0 -12 L 16 0 L 0 12 Z"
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
  const radius = 24;
  const selected = Math.min(Math.max(1, exit), slots);
  const selectedAngle = -((selected - 1) * 360) / slots;
  const entryAngle = 90;
  const arc = arcPath(cx, cy, radius, entryAngle, selectedAngle);
  const exitAngles = Array.from({ length: slots }, (_, index) => -(index * 360) / slots);

  return (
    <>
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill="none"
        stroke={MUTED}
        strokeWidth={7}
      />

      <path
        d={arc}
        fill="none"
        stroke={ACCENT}
        strokeOpacity={0.2}
        strokeWidth={17}
        strokeLinecap="round"
      />
      <path
        d={arc}
        fill="none"
        stroke={ACCENT}
        strokeWidth={8}
        strokeLinecap="round"
      />

      {exitAngles.map((angle, index) => {
        const isSelected = index === selected - 1;
        const [x1, y1] = polar(cx, cy, radius + 2, angle);
        const [x2, y2] = polar(cx, cy, radius + (isSelected ? 16 : 13), angle);

        return (
          <g key={angle}>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isSelected ? ACCENT : MUTED}
              strokeWidth={isSelected ? 9 : 5}
              strokeLinecap="round"
            />
            {isSelected ? (
              <ArrowHead
                x={polar(cx, cy, radius + 20, angle)[0]}
                y={polar(cx, cy, radius + 20, angle)[1]}
                angle={angle}
                scale={0.8}
              />
            ) : null}
          </g>
        );
      })}

      <path
        d="M 51 105 L 60 96 L 69 105"
        fill="none"
        stroke={WHITE}
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 60 104 V 94"
        fill="none"
        stroke={WHITE}
        strokeWidth={7}
        strokeLinecap="round"
      />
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
    <g transform={`rotate(${rotation} 60 82)`}>
      <path
        d="M 60 108 V 42"
        fill="none"
        stroke={color}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <ArrowHead x={60} y={26} angle={-90} color={arrowColor} />
    </g>
  );
}

function LeftTurn({ sharp = false }: { sharp?: boolean }) {
  return (
    <>
      <path
        d={
          sharp
            ? "M 82 108 V 72 Q 82 44 54 44 H 42"
            : "M 80 108 V 70 Q 80 44 52 44 H 34"
        }
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ArrowHead x={sharp ? 32 : 24} y={44} angle={180} />
    </>
  );
}

function RightTurn({ sharp = false }: { sharp?: boolean }) {
  return (
    <>
      <path
        d={
          sharp
            ? "M 38 108 V 72 Q 38 44 66 44 H 78"
            : "M 40 108 V 70 Q 40 44 68 44 H 86"
        }
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ArrowHead x={sharp ? 88 : 96} y={44} angle={0} />
    </>
  );
}

function Uturn({ direction }: { direction: "left" | "right" }) {
  const left = direction === "left";
  return (
    <>
      <path
        d={
          left
            ? "M 78 108 V 62 A 18 18 0 0 0 42 62 V 86"
            : "M 42 108 V 62 A 18 18 0 0 1 78 62 V 86"
        }
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <ArrowHead x={left ? 42 : 78} y={99} angle={90} />
    </>
  );
}

function Fork({ direction }: { direction: "left" | "right" }) {
  const leftSelected = direction === "left";
  return (
    <>
      <path
        d="M 60 110 V 76"
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <path
        d="M 60 76 C 52 60 42 46 36 28"
        fill="none"
        stroke={leftSelected ? WHITE : MUTED}
        strokeWidth={leftSelected ? 10 : 7}
        strokeLinecap="round"
      />
      <path
        d="M 60 76 C 68 60 78 46 84 28"
        fill="none"
        stroke={leftSelected ? MUTED : WHITE}
        strokeWidth={leftSelected ? 7 : 10}
        strokeLinecap="round"
      />
      <ArrowHead
        x={31}
        y={16}
        angle={-117}
        color={leftSelected ? ACCENT : MUTED}
        scale={0.8}
      />
      <ArrowHead
        x={89}
        y={16}
        angle={-63}
        color={leftSelected ? MUTED : ACCENT}
        scale={0.8}
      />
    </>
  );
}

function Merge() {
  return (
    <>
      <path
        d="M 26 110 C 26 76 44 68 60 52"
        fill="none"
        stroke={MUTED}
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M 94 110 C 94 76 76 68 60 52"
        fill="none"
        stroke={MUTED}
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M 60 58 V 40"
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <ArrowHead x={60} y={24} angle={-90} />
    </>
  );
}

function Ramp({ direction }: { direction: "left" | "right" | "straight" }) {
  if (direction === "straight") {
    return (
      <>
        <StraightArrow />
        <path
          d="M 66 74 C 74 60 78 46 78 32"
          fill="none"
          stroke={MUTED}
          strokeWidth={5}
          strokeLinecap="round"
        />
      </>
    );
  }

  const left = direction === "left";
  return (
    <>
      <path
        d={
          left
            ? "M 70 108 V 76 Q 70 50 44 46 H 34"
            : "M 50 108 V 76 Q 50 50 76 46 H 86"
        }
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ArrowHead x={left ? 24 : 96} y={46} angle={left ? 180 : 0} />
      <path
        d={left ? "M 84 108 V 88" : "M 36 108 V 88"}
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
      <path
        d="M 60 108 V 22"
        fill="none"
        stroke={MUTED}
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d={
          left
            ? "M 60 78 C 48 62 38 46 32 28"
            : "M 60 78 C 72 62 82 46 88 28"
        }
        fill="none"
        stroke={WHITE}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <ArrowHead x={left ? 27 : 93} y={16} angle={left ? -117 : -63} />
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
        strokeWidth={5}
        strokeLinejoin="round"
      />
      <circle cx="60" cy="66" r="7" fill="#04060a" />
    </>
  );
}

function Arrive() {
  return (
    <>
      <path
        d="M 42 108 V 22"
        fill="none"
        stroke={WHITE}
        strokeWidth={9}
        strokeLinecap="round"
      />
      <path
        d="M 42 24 H 94 L 81 45 L 94 66 H 42 Z"
        fill={ACCENT}
        stroke={ACCENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <path
        d="M 53 45 L 61 53 L 76 36"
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
