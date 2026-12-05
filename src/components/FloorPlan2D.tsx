import React, { useMemo, useRef, useState } from 'react';
import type { FurnitureItem, Room, RoomOpening } from '../types/space';
import type { WalkwayGapSegment } from '../geometry/checks';
import {
  clampFurnitureToRoom,
  getFurnitureFootprintMm,
  snapMm,
  toIntMm,
} from '../utils/geometry';

interface FloorPlan2DProps {
  room: Room;
  selectedFurnitureId: string | null;
  conflictIds?: Set<string>;
  deadGapIds?: Set<string>;
  tightWalkways?: WalkwayGapSegment[];
  onSelectFurniture?: (id: string | null) => void;
  onBeginInteraction?: () => void;
  onMoveFurniture?: (id: string, xMm: number, yMm: number) => void;
  onResizeFurniture?: (
    id: string,
    widthMm: number,
    depthMm: number,
    xMm: number,
    yMm: number,
  ) => void;
  interactive?: boolean;
  showDimensions?: boolean;
  showGrid?: boolean;
  compact?: boolean;
  monochrome?: boolean;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

const PAD_LEFT = 760;
const PAD_TOP = 720;
const PAD_RIGHT = 520;
const PAD_BOTTOM = 560;

function renderFurnitureDetail(
  item: FurnitureItem,
  isSelected: boolean,
  monochrome: boolean,
  isConflict: boolean,
  isDeadGap: boolean,
) {
  const hw = item.widthMm / 2;
  const hd = item.depthMm / 2;
  const stroke = monochrome
    ? '#111827'
    : isConflict
      ? '#B42318'
      : isDeadGap
        ? '#B54708'
        : isSelected
          ? '#1E3A5F'
          : '#334155';
  const accentFill = monochrome
    ? '#F3F4F6'
    : isConflict
      ? '#FEE4E2'
      : isDeadGap
        ? '#FEF0C7'
        : isSelected
          ? '#DCE6F2'
          : '#F1F5F9';
  const fill =
    item.category === 'rug'
      ? monochrome
        ? '#FAFAFA'
        : isSelected
          ? '#EEF2F6'
          : '#F7F7F5'
      : monochrome
        ? '#FFFFFF'
        : isConflict
          ? '#FEF3F2'
          : isDeadGap
            ? '#FFFAEB'
            : isSelected
              ? '#EBF1F8'
              : '#FFFFFF';
  const strokeWidth =
    isConflict || isDeadGap ? 22 : isSelected ? 22 : monochrome ? 18 : 14;

  switch (item.category) {
    case 'rug':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={16}
            fill={fill}
            stroke={isSelected ? '#1E3A5F' : '#CBD5E1'}
            strokeWidth={isSelected ? 18 : 12}
            strokeDasharray="60 40"
          />
          <rect
            x={-hw + 80}
            y={-hd + 80}
            width={Math.max(0, item.widthMm - 160)}
            height={Math.max(0, item.depthMm - 160)}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={8}
          />
        </g>
      );

    case 'sofa': {
      const backDepth = Math.min(240, item.depthMm * 0.28);
      const armWidth = Math.min(180, item.widthMm * 0.1);
      const cushionW = (item.widthMm - armWidth * 2) / 3;
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={28}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Backrest along local -Y (back), front faces +Y */}
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={backDepth}
            rx={20}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          {/* Left & Right armrests */}
          <rect
            x={-hw}
            y={-hd + backDepth * 0.6}
            width={armWidth}
            height={item.depthMm - backDepth * 0.6}
            rx={16}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={hw - armWidth}
            y={-hd + backDepth * 0.6}
            width={armWidth}
            height={item.depthMm - backDepth * 0.6}
            rx={16}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          {/* Seat cushion dividers */}
          <line
            x1={-hw + armWidth + cushionW}
            y1={-hd + backDepth}
            x2={-hw + armWidth + cushionW}
            y2={hd}
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.55}
          />
          <line
            x1={-hw + armWidth + cushionW * 2}
            y1={-hd + backDepth}
            x2={-hw + armWidth + cushionW * 2}
            y2={hd}
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.55}
          />
        </g>
      );
    }

    case 'armchair': {
      const backDepth = Math.min(220, item.depthMm * 0.28);
      const armWidth = Math.min(150, item.widthMm * 0.18);
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={32}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={backDepth}
            rx={22}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={-hw}
            y={-hd + backDepth * 0.5}
            width={armWidth}
            height={item.depthMm - backDepth * 0.5}
            rx={14}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={hw - armWidth}
            y={-hd + backDepth * 0.5}
            width={armWidth}
            height={item.depthMm - backDepth * 0.5}
            rx={14}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
        </g>
      );
    }

    case 'side_table':
    case 'lamp':
    case 'plant': {
      const r = Math.min(hw, hd);
      return (
        <g>
          <circle
            cx={0}
            cy={0}
            r={r}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={0}
            cy={0}
            r={r * (item.category === 'lamp' ? 0.35 : 0.62)}
            fill="none"
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.55}
          />
          {item.category === 'plant' && (
            <>
              <line x1={-r * 0.5} y1={-r * 0.5} x2={r * 0.5} y2={r * 0.5} stroke={stroke} strokeWidth={8} strokeOpacity={0.45} />
              <line x1={r * 0.5} y1={-r * 0.5} x2={-r * 0.5} y2={r * 0.5} stroke={stroke} strokeWidth={8} strokeOpacity={0.45} />
            </>
          )}
        </g>
      );
    }

    case 'media_console':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={10}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Slim architectural TV screen outline near back edge (-Y) */}
          <rect
            x={-hw * 0.68}
            y={-hd + 55}
            width={item.widthMm * 0.68}
            height={Math.min(70, item.depthMm * 0.18)}
            rx={8}
            fill={stroke}
            fillOpacity={0.82}
          />
          {/* Front console cabinet face */}
          <line
            x1={-hw + 45}
            y1={hd - 45}
            x2={hw - 45}
            y2={hd - 45}
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.4}
          />
        </g>
      );

    case 'bookshelf':
    case 'nightstand':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={10}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Front-face indicator line along +Y edge */}
          <line
            x1={-hw + 40}
            y1={hd - 45}
            x2={hw - 40}
            y2={hd - 45}
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.45}
          />
        </g>
      );

    case 'bed': {
      const headboardD = Math.min(120, item.depthMm * 0.08);
      const pillowH = Math.min(380, item.depthMm * 0.2);
      const pillowW = Math.max(280, (item.widthMm - 240) / 2);
      const duvetY = -hd + headboardD + pillowH + 140;
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={20}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Headboard along local -Y */}
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={headboardD}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
          {/* Two pillows */}
          <rect
            x={-hw + 80}
            y={-hd + headboardD + 60}
            width={pillowW}
            height={pillowH}
            rx={28}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={hw - 80 - pillowW}
            y={-hd + headboardD + 60}
            width={pillowW}
            height={pillowH}
            rx={28}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={10}
          />
          {/* Duvet fold line */}
          <line
            x1={-hw}
            y1={duvetY}
            x2={hw}
            y2={duvetY}
            stroke={stroke}
            strokeWidth={10}
          />
        </g>
      );
    }

    case 'wardrobe':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={8}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Architectural closet rail + diagonal cross */}
          <line
            x1={-hw + 40}
            y1={0}
            x2={hw - 40}
            y2={0}
            stroke={stroke}
            strokeWidth={8}
            strokeDasharray="45 35"
          />
          <line
            x1={0}
            y1={-hd}
            x2={0}
            y2={hd}
            stroke={stroke}
            strokeWidth={8}
            strokeOpacity={0.5}
          />
        </g>
      );

    case 'desk':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={12}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {/* Subtle laptop / monitor outline near back edge (-Y) */}
          <rect
            x={-Math.min(260, hw * 0.45)}
            y={-hd + 70}
            width={Math.min(520, item.widthMm * 0.45)}
            height={Math.min(180, item.depthMm * 0.28)}
            rx={10}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={8}
          />
        </g>
      );

    case 'office_chair':
    case 'dining_chair': {
      const backD = Math.min(110, item.depthMm * 0.24);
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={item.category === 'office_chair' ? 80 : 36}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          <rect
            x={-hw + 30}
            y={-hd}
            width={Math.max(40, item.widthMm - 60)}
            height={backD}
            rx={22}
            fill={accentFill}
            stroke={stroke}
            strokeWidth={10}
          />
        </g>
      );
    }

    default:
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={18}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          <rect
            x={-hw + 55}
            y={-hd + 55}
            width={Math.max(0, item.widthMm - 110)}
            height={Math.max(0, item.depthMm - 110)}
            rx={10}
            fill="none"
            stroke={stroke}
            strokeWidth={7}
            strokeOpacity={0.35}
          />
        </g>
      );
  }
}

function renderOpening2D(opening: RoomOpening, room: Room, monochrome: boolean) {
  const t = room.wallThicknessMm;
  const off = opening.offsetFromStartMm;
  const w = opening.widthMm;

  // Position opening in its wall local frame (origin = start of opening on interior wall face, +x along wall, +y into room)
  let transform = '';
  if (opening.wallSide === 'north') {
    transform = `translate(${off}, 0)`;
  } else if (opening.wallSide === 'south') {
    transform = `translate(${off + w}, ${room.depthMm}) rotate(180)`;
  } else if (opening.wallSide === 'east') {
    transform = `translate(${room.widthMm}, ${off}) rotate(90)`;
  } else {
    // west wall: +x along wall runs bottom-to-top if rotated -90, so map offset cleanly:
    // Start of west wall is (0, 0) going down (+Y). Rotating +90 maps +X -> +Y, +Y -> -X (outward).
    // Instead, place at (0, off + w) rotated -90: +X goes up (-Y), +Y goes right (+X, inward)!
    transform = `translate(0, ${off + w}) rotate(-90)`;
  }

  if (opening.type === 'window') {
    return (
      <g key={opening.id} transform={transform}>
        {/* Clear wall cut */}
        <rect x={0} y={-t - 6} width={w} height={t + 12} fill="#FFFFFF" />
        {/* Frame jambs */}
        <line x1={0} y1={-t} x2={0} y2={0} stroke="#111827" strokeWidth={18} />
        <line x1={w} y1={-t} x2={w} y2={0} stroke="#111827" strokeWidth={18} />
        {/* Outer & inner sill lines */}
        <line x1={0} y1={-t} x2={w} y2={-t} stroke="#64748B" strokeWidth={10} />
        <line x1={0} y1={0} x2={w} y2={0} stroke="#64748B" strokeWidth={10} />
        {/* Double glazing lines */}
        <line
          x1={0}
          y1={-t * 0.62}
          x2={w}
          y2={-t * 0.62}
          stroke={monochrome ? '#111827' : '#1E3A5F'}
          strokeWidth={14}
        />
        <line
          x1={0}
          y1={-t * 0.38}
          x2={w}
          y2={-t * 0.38}
          stroke={monochrome ? '#111827' : '#1E3A5F'}
          strokeWidth={14}
        />
      </g>
    );
  }

  if (opening.type === 'archway') {
    return (
      <g key={opening.id} transform={transform}>
        <rect x={0} y={-t - 6} width={w} height={t + 12} fill="#FFFFFF" />
        <line x1={0} y1={-t} x2={0} y2={0} stroke="#111827" strokeWidth={18} />
        <line x1={w} y1={-t} x2={w} y2={0} stroke="#111827" strokeWidth={18} />
        <line
          x1={0}
          y1={-t / 2}
          x2={w}
          y2={-t / 2}
          stroke="#64748B"
          strokeWidth={10}
          strokeDasharray="45 35"
        />
      </g>
    );
  }

  // Door with architectural leaf + 90-degree swing arc
  const swingInward = !opening.swingDirection?.startsWith('outward');
  const hingeRight = opening.swingDirection?.endsWith('right') ?? true;
  const dirY = swingInward ? 1 : -1;
  const hingeX = hingeRight ? w : 0;
  const latchX = hingeRight ? 0 : w;
  const openY = swingInward ? w : -t - w;
  const baseY = swingInward ? 0 : -t;
  const sweepFlag =
    (hingeRight && swingInward) || (!hingeRight && !swingInward) ? 0 : 1;

  return (
    <g key={opening.id} transform={transform}>
      {/* Clear wall break */}
      <rect x={0} y={-t - 6} width={w} height={t + 12} fill="#FFFFFF" />
      {/* Door jamb caps */}
      <line x1={0} y1={-t} x2={0} y2={0} stroke="#111827" strokeWidth={18} />
      <line x1={w} y1={-t} x2={w} y2={0} stroke="#111827" strokeWidth={18} />
      {/* Swing arc */}
      <path
        d={`M ${latchX} ${baseY} A ${w} ${w} 0 0 ${sweepFlag} ${hingeX} ${openY}`}
        fill="none"
        stroke="#64748B"
        strokeWidth={11}
        strokeDasharray="40 30"
      />
      {/* Door leaf */}
      <line
        x1={hingeX}
        y1={baseY}
        x2={hingeX}
        y2={baseY + dirY * w}
        stroke="#111827"
        strokeWidth={24}
        strokeLinecap="round"
      />
    </g>
  );
}

function getLocalAxisVectors(rotationDeg: number): {
  ux: number;
  uy: number;
  vx: number;
  vy: number;
} {
  const r = ((rotationDeg % 360) + 360) % 360;
  if (r === 0) return { ux: 1, uy: 0, vx: 0, vy: 1 };
  if (r === 90) return { ux: 0, uy: 1, vx: -1, vy: 0 };
  if (r === 180) return { ux: -1, uy: 0, vx: 0, vy: -1 };
  return { ux: 0, uy: -1, vx: 1, vy: 0 };
}

export const FloorPlan2D: React.FC<FloorPlan2DProps> = ({
  room,
  selectedFurnitureId,
  conflictIds,
  deadGapIds,
  tightWalkways,
  onSelectFurniture,
  onBeginInteraction,
  onMoveFurniture,
  onResizeFurniture,
  interactive = false,
  showDimensions = true,
  showGrid = true,
  compact = false,
  monochrome = false,
  svgRef: externalSvgRef,
}) => {
  const internalRef = useRef<SVGSVGElement | null>(null);
  const svgElementRef = externalSvgRef ?? internalRef;

  const [dragState, setDragState] = useState<{
    id: string;
    offsetXMm: number;
    offsetYMm: number;
    hasMoved: boolean;
  } | null>(null);

  const [resizeState, setResizeState] = useState<{
    id: string;
    axis: 'width' | 'depth';
    startPointerX: number;
    startPointerY: number;
    startWidthMm: number;
    startDepthMm: number;
    startCentreX: number;
    startCentreY: number;
    rotationDeg: number;
    hasResized: boolean;
  } | null>(null);

  const t = room.wallThicknessMm;
  const padLeft = showDimensions ? PAD_LEFT : t + 160;
  const padTop = showDimensions ? PAD_TOP : t + 160;
  const padRight = showDimensions ? PAD_RIGHT : t + 160;
  const padBottom = showDimensions ? PAD_BOTTOM : t + 160;
  const viewMinX = -padLeft;
  const viewMinY = -padTop;
  const viewWidth = room.widthMm + padLeft + padRight;
  const viewHeight = room.depthMm + padTop + padBottom;

  // Render rugs first so seating/tables remain on top and directly clickable;
  // render selected item last among solids so its resize handles stay unobstructed.
  const sortedFurniture = useMemo(() => {
    return [...room.furniture].sort((a, b) => {
      if (a.category === 'rug' && b.category !== 'rug') return -1;
      if (a.category !== 'rug' && b.category === 'rug') return 1;
      if (a.id === selectedFurnitureId && b.id !== selectedFurnitureId) return 1;
      if (b.id === selectedFurnitureId && a.id !== selectedFurnitureId) return -1;
      return 0;
    });
  }, [room.furniture, selectedFurnitureId]);

  const clientToSvgMm = (clientX: number, clientY: number) => {
    const svg = svgElementRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  };

  const handlePointerDownFurniture = (
    e: React.PointerEvent<SVGGElement>,
    item: FurnitureItem,
  ) => {
    e.stopPropagation();
    onSelectFurniture?.(item.id);
    if (!interactive || !onMoveFurniture) return;

    const coords = clientToSvgMm(e.clientX, e.clientY);
    if (!coords) return;

    (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
    setDragState({
      id: item.id,
      offsetXMm: coords.x - item.xMm,
      offsetYMm: coords.y - item.yMm,
      hasMoved: false,
    });
  };

  const handlePointerDownResize = (
    e: React.PointerEvent<SVGRectElement>,
    item: FurnitureItem,
    axis: 'width' | 'depth',
  ) => {
    e.stopPropagation();
    if (!interactive || !onResizeFurniture) return;
    const coords = clientToSvgMm(e.clientX, e.clientY);
    if (!coords) return;

    const foot = getFurnitureFootprintMm(item);
    (e.currentTarget as SVGRectElement).setPointerCapture(e.pointerId);
    setResizeState({
      id: item.id,
      axis,
      startPointerX: coords.x,
      startPointerY: coords.y,
      startWidthMm: item.widthMm,
      startDepthMm: item.depthMm,
      startCentreX: foot.centreXMm,
      startCentreY: foot.centreYMm,
      rotationDeg: item.rotationDeg,
      hasResized: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (resizeState && onResizeFurniture) {
      const coords = clientToSvgMm(e.clientX, e.clientY);
      if (!coords) return;

      const dx = coords.x - resizeState.startPointerX;
      const dy = coords.y - resizeState.startPointerY;
      const { ux, uy, vx, vy } = getLocalAxisVectors(resizeState.rotationDeg);
      const ax = resizeState.axis === 'width' ? ux : vx;
      const ay = resizeState.axis === 'width' ? uy : vy;
      const deltaAlong = dx * ax + dy * ay;

      const startSize =
        resizeState.axis === 'width'
          ? resizeState.startWidthMm
          : resizeState.startDepthMm;
      const nextSize = Math.min(4000, Math.max(200, snapMm(startSize + deltaAlong, 50)));
      const actualDelta = nextSize - startSize;

      const nextWidthMm =
        resizeState.axis === 'width' ? nextSize : resizeState.startWidthMm;
      const nextDepthMm =
        resizeState.axis === 'depth' ? nextSize : resizeState.startDepthMm;

      const newCentreX = resizeState.startCentreX + ax * (actualDelta / 2);
      const newCentreY = resizeState.startCentreY + ay * (actualDelta / 2);
      const swapped =
        resizeState.rotationDeg === 90 || resizeState.rotationDeg === 270;
      const effW = swapped ? nextDepthMm : nextWidthMm;
      const effD = swapped ? nextWidthMm : nextDepthMm;
      const nextXMm = toIntMm(newCentreX - effW / 2);
      const nextYMm = toIntMm(newCentreY - effD / 2);

      if (!resizeState.hasResized && actualDelta !== 0) {
        onBeginInteraction?.();
        setResizeState((prev) => (prev ? { ...prev, hasResized: true } : null));
      }
      if (actualDelta !== 0 || resizeState.hasResized) {
        onResizeFurniture(
          resizeState.id,
          nextWidthMm,
          nextDepthMm,
          nextXMm,
          nextYMm,
        );
      }
      return;
    }

    if (!dragState || !onMoveFurniture) return;
    const item = room.furniture.find((f) => f.id === dragState.id);
    if (!item) return;
    const coords = clientToSvgMm(e.clientX, e.clientY);
    if (!coords) return;

    const rawX = snapMm(coords.x - dragState.offsetXMm, 50);
    const rawY = snapMm(coords.y - dragState.offsetYMm, 50);
    const clamped = clampFurnitureToRoom({ ...item, xMm: rawX, yMm: rawY }, room);

    if (clamped.xMm !== item.xMm || clamped.yMm !== item.yMm) {
      if (!dragState.hasMoved) {
        onBeginInteraction?.();
        setDragState((prev) => (prev ? { ...prev, hasMoved: true } : null));
      }
      onMoveFurniture(item.id, clamped.xMm, clamped.yMm);
    }
  };

  const handlePointerUp = () => {
    if (dragState) setDragState(null);
    if (resizeState) setResizeState(null);
  };

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const verticals: React.ReactNode[] = [];
    const horizontals: React.ReactNode[] = [];

    for (let x = 200; x < room.widthMm; x += 200) {
      const isMajor = x % 1000 === 0;
      verticals.push(
        <line
          key={`vx-${x}`}
          x1={x}
          y1={0}
          x2={x}
          y2={room.depthMm}
          stroke={isMajor ? '#E2E8F0' : '#F1F5F9'}
          strokeWidth={isMajor ? 10 : 6}
        />,
      );
    }

    for (let y = 200; y < room.depthMm; y += 200) {
      const isMajor = y % 1000 === 0;
      horizontals.push(
        <line
          key={`hy-${y}`}
          x1={0}
          y1={y}
          x2={room.widthMm}
          y2={y}
          stroke={isMajor ? '#E2E8F0' : '#F1F5F9'}
          strokeWidth={isMajor ? 10 : 6}
        />,
      );
    }
    return (
      <g pointerEvents="none">
        {verticals}
        {horizontals}
      </g>
    );
  }, [room.widthMm, room.depthMm, showGrid]);

  const dimOffset = t + 260;

  return (
    <svg
      ref={svgElementRef}
      viewBox={`${viewMinX} ${viewMinY} ${viewWidth} ${viewHeight}`}
      className="h-full w-full select-none bg-white"
      role="img"
      aria-label={`Architectural 2D floor plan of ${room.name} (${room.widthMm} by ${room.depthMm} millimetres)`}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={() => onSelectFurniture?.(null)}
    >
      {/* Clean white architectural paper backdrop */}
      <rect
        x={viewMinX}
        y={viewMinY}
        width={viewWidth}
        height={viewHeight}
        fill="#FFFFFF"
      />

      {/* Exterior wall shell */}
      <rect
        x={-t}
        y={-t}
        width={room.widthMm + t * 2}
        height={room.depthMm + t * 2}
        fill={monochrome ? '#111827' : '#1E293B'}
      />

      {/* Interior floor surface: strictly (0, 0) to (widthMm, depthMm) */}
      <rect
        x={0}
        y={0}
        width={room.widthMm}
        height={room.depthMm}
        fill="#FFFFFF"
      />

      {/* Millimetre drafting grid */}
      {gridLines}

      {/* Crisp interior perimeter hairline */}
      <rect
        x={0}
        y={0}
        width={room.widthMm}
        height={room.depthMm}
        fill="none"
        stroke="#0F172A"
        strokeWidth={14}
        pointerEvents="none"
      />

      {/* Architectural openings (doors, windows, archways) */}
      <g pointerEvents="none">
        {room.openings.map((opening) => renderOpening2D(opening, room, monochrome))}
      </g>

      {/* Furniture layer */}
      <g>
        {sortedFurniture.map((item) => {
          const {
            effectiveWidthMm,
            effectiveDepthMm,
            centreXMm,
            centreYMm,
          } = getFurnitureFootprintMm(item);
          const isSelected = selectedFurnitureId === item.id;
          const isConflict = !monochrome && Boolean(conflictIds?.has(item.id));
          const isDeadGap =
            !monochrome && !isConflict && Boolean(deadGapIds?.has(item.id));
          const showLabel =
            !compact &&
            item.category !== 'rug' &&
            effectiveWidthMm >= 740 &&
            effectiveDepthMm >= 420;
          const fontSize = Math.min(
            94,
            Math.max(66, Math.floor(Math.min(effectiveWidthMm, effectiveDepthMm) * 0.16)),
          );
          const maxChars = Math.max(5, Math.floor((effectiveWidthMm - 140) / (fontSize * 0.64)));
          const labelText =
            item.name.length > maxChars
              ? `${item.name.slice(0, Math.max(4, maxChars - 1))}…`
              : item.name;

          return (
            <g
              key={item.id}
              transform={`translate(${centreXMm}, ${centreYMm}) rotate(${item.rotationDeg})`}
              onPointerDown={(e) => handlePointerDownFurniture(e, item)}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFurniture?.(item.id);
              }}
              style={{
                cursor: interactive ? 'grab' : onSelectFurniture ? 'pointer' : 'default',
              }}
            >
              {renderFurnitureDetail(item, isSelected, monochrome, isConflict, isDeadGap)}

              {/* Upright architectural furniture label sized strictly inside piece footprint */}
              {showLabel && (
                <g transform={`rotate(${-item.rotationDeg})`} pointerEvents="none">
                  <text
                    x={0}
                    y={Math.round(fontSize * 0.34)}
                    textAnchor="middle"
                    fill={
                      monochrome
                        ? '#111827'
                        : isConflict
                          ? '#B42318'
                          : isDeadGap
                            ? '#B54708'
                            : isSelected
                              ? '#1E3A5F'
                              : '#475569'
                    }
                    fontSize={fontSize}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={isSelected || isConflict || isDeadGap ? 600 : 400}
                  >
                    {labelText}
                  </text>
                </g>
              )}

              {/* Interactive width (+X) & depth (+Y) resize handles when selected */}
              {interactive && isSelected && !monochrome && onResizeFurniture && (
                <g>
                  {/* Selection bounding halo */}
                  <rect
                    x={-item.widthMm / 2 - 22}
                    y={-item.depthMm / 2 - 22}
                    width={item.widthMm + 44}
                    height={item.depthMm + 44}
                    rx={18}
                    fill="none"
                    stroke={isConflict ? '#B42318' : '#1E3A5F'}
                    strokeWidth={12}
                    strokeDasharray="40 28"
                    pointerEvents="none"
                  />
                  {/* Width (+X edge) resize handle */}
                  <rect
                    x={item.widthMm / 2 - 42}
                    y={-58}
                    width={84}
                    height={116}
                    rx={18}
                    fill="#1E3A5F"
                    stroke="#FFFFFF"
                    strokeWidth={16}
                    style={{
                      cursor:
                        item.rotationDeg === 90 || item.rotationDeg === 270
                          ? 'ns-resize'
                          : 'ew-resize',
                    }}
                    onPointerDown={(e) => handlePointerDownResize(e, item, 'width')}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <title>Drag to resize width (50 mm steps)</title>
                  </rect>
                  {/* Depth (+Y edge) resize handle */}
                  <rect
                    x={-58}
                    y={item.depthMm / 2 - 42}
                    width={116}
                    height={84}
                    rx={18}
                    fill="#1E3A5F"
                    stroke="#FFFFFF"
                    strokeWidth={16}
                    style={{
                      cursor:
                        item.rotationDeg === 90 || item.rotationDeg === 270
                          ? 'ew-resize'
                          : 'ns-resize',
                    }}
                    onPointerDown={(e) => handlePointerDownResize(e, item, 'depth')}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <title>Drag to resize depth (50 mm steps)</title>
                  </rect>
                </g>
              )}
            </g>
          );
        })}
      </g>

      {/* Tight walkway clearance callouts (< 750 mm) */}
      {!compact && !monochrome && tightWalkways && tightWalkways.length > 0 && (
        <g pointerEvents="none">
          {tightWalkways.slice(0, 3).map((seg) => {
            const mx = (seg.x1 + seg.x2) / 2;
            const my = (seg.y1 + seg.y2) / 2;
            const isHoriz = seg.orientation === 'horizontal';
            return (
              <g key={seg.id}>
                <line
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke="#B54708"
                  strokeWidth={16}
                  strokeDasharray="36 24"
                />
                {/* Crisp architectural end ticks */}
                {isHoriz ? (
                  <>
                    <line x1={seg.x1} y1={seg.y1 - 55} x2={seg.x1} y2={seg.y1 + 55} stroke="#B54708" strokeWidth={16} />
                    <line x1={seg.x2} y1={seg.y2 - 55} x2={seg.x2} y2={seg.y2 + 55} stroke="#B54708" strokeWidth={16} />
                  </>
                ) : (
                  <>
                    <line x1={seg.x1 - 55} y1={seg.y1} x2={seg.x1 + 55} y2={seg.y1} stroke="#B54708" strokeWidth={16} />
                    <line x1={seg.x2 - 55} y1={seg.y2} x2={seg.x2 + 55} y2={seg.y2} stroke="#B54708" strokeWidth={16} />
                  </>
                )}
                <rect
                  x={mx - 220}
                  y={my - 76}
                  width={440}
                  height={152}
                  rx={24}
                  fill="#FFFAEB"
                  stroke="#B54708"
                  strokeWidth={12}
                />
                <text
                  x={mx}
                  y={my + 32}
                  textAnchor="middle"
                  fill="#B54708"
                  fontSize={92}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {seg.gapMm} mm
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Top-left (0, 0) architectural datum origin marker */}
      <g pointerEvents="none">
        <circle cx={0} cy={0} r={34} fill={monochrome ? '#111827' : '#1E3A5F'} />
        <circle cx={0} cy={0} r={14} fill="#FFFFFF" />
        {!compact && (
          <text
            x={-t - 65}
            y={-t - 85}
            textAnchor="end"
            fill="#64748B"
            fontSize={105}
            fontFamily="IBM Plex Mono, monospace"
          >
            (0, 0)
          </text>
        )}
      </g>

      {/* Architectural exterior dimension chains */}
      {showDimensions && (
        <g pointerEvents="none" stroke="#64748B" fill="#334155">
          {/* North overall width dimension */}
          <line x1={0} y1={-t - 40} x2={0} y2={-dimOffset - 60} strokeWidth={8} />
          <line
            x1={room.widthMm}
            y1={-t - 40}
            x2={room.widthMm}
            y2={-dimOffset - 60}
            strokeWidth={8}
          />
          <line
            x1={0}
            y1={-dimOffset}
            x2={room.widthMm}
            y2={-dimOffset}
            strokeWidth={10}
          />
          {/* Architectural 45-degree ticks */}
          <line
            x1={-40}
            y1={-dimOffset + 40}
            x2={40}
            y2={-dimOffset - 40}
            strokeWidth={14}
            stroke="#1E293B"
          />
          <line
            x1={room.widthMm - 40}
            y1={-dimOffset + 40}
            x2={room.widthMm + 40}
            y2={-dimOffset - 40}
            strokeWidth={14}
            stroke="#1E293B"
          />
          <text
            x={room.widthMm / 2}
            y={-dimOffset - 75}
            textAnchor="middle"
            stroke="none"
            fontSize={130}
            fontWeight={500}
            fontFamily="IBM Plex Mono, monospace"
          >
            {room.widthMm.toLocaleString('en-GB')} mm
          </text>

          {/* West overall depth dimension */}
          <line x1={-t - 40} y1={0} x2={-dimOffset - 60} y2={0} strokeWidth={8} />
          <line
            x1={-t - 40}
            y1={room.depthMm}
            x2={-dimOffset - 60}
            y2={room.depthMm}
            strokeWidth={8}
          />
          <line
            x1={-dimOffset}
            y1={0}
            x2={-dimOffset}
            y2={room.depthMm}
            strokeWidth={10}
          />
          <line
            x1={-dimOffset - 40}
            y1={40}
            x2={-dimOffset + 40}
            y2={-40}
            strokeWidth={14}
            stroke="#1E293B"
          />
          <line
            x1={-dimOffset - 40}
            y1={room.depthMm + 40}
            x2={-dimOffset + 40}
            y2={room.depthMm - 40}
            strokeWidth={14}
            stroke="#1E293B"
          />
          <text
            x={-dimOffset - 85}
            y={room.depthMm / 2}
            textAnchor="middle"
            stroke="none"
            fontSize={130}
            fontWeight={500}
            fontFamily="IBM Plex Mono, monospace"
            transform={`rotate(-90, ${-dimOffset - 85}, ${room.depthMm / 2})`}
          >
            {room.depthMm.toLocaleString('en-GB')} mm
          </text>

          {/* Subtle North compass marker bottom-right */}
          <g transform={`translate(${room.widthMm + t + 210}, ${room.depthMm - 140})`}>
            <circle cx={0} cy={0} r={95} fill="none" stroke="#94A3B8" strokeWidth={9} />
            <polygon points="0,-78 -26,18 0,0 26,18" fill="#1E293B" stroke="none" />
            <text
              x={0}
              y={175}
              textAnchor="middle"
              stroke="none"
              fill="#64748B"
              fontSize={96}
              fontFamily="IBM Plex Mono, monospace"
            >
              N
            </text>
          </g>
        </g>
      )}
    </svg>
  );
};
