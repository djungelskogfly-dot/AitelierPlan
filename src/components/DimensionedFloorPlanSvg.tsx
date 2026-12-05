import React from 'react';
import type {
  FurnitureItem,
  LifestyleIntake,
  Room,
  RoomOpening,
  ScaleCalibration,
} from '../types/space';
import { getFurnitureFootprintMm, getRoomAreaSqM } from '../utils/geometry';

interface DimensionedFloorPlanSvgProps {
  projectName: string;
  room: Room;
  lifestyle: LifestyleIntake;
  scaleCalibration: ScaleCalibration;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

const FONT_MONO = "'IBM Plex Mono', 'Courier New', monospace";
const FONT_SANS = "'DM Sans', 'Helvetica Neue', Arial, sans-serif";

function formatMmAndM(mm: number): string {
  const rounded = Math.round(mm);
  const metres = (rounded / 1000).toFixed(2);
  return `${rounded.toLocaleString('en-GB')} mm (${metres} m)`;
}

function fitTextLayout(
  text: string,
  maxWidthMm: number,
  desiredSize: number,
  minSize: number,
  charWidthFactor: number,
): { text: string; fontSize: number } {
  const safeMaxW = Math.max(200, maxWidthMm);
  const len = Math.max(1, text.length);
  const neededWidthAtDesired = len * desiredSize * charWidthFactor;
  if (neededWidthAtDesired <= safeMaxW) {
    return { text, fontSize: desiredSize };
  }
  const scaledSize = Math.floor(safeMaxW / (len * charWidthFactor));
  if (scaledSize >= minSize) {
    return { text, fontSize: scaledSize };
  }
  const maxChars = Math.max(4, Math.floor(safeMaxW / (minSize * charWidthFactor)));
  const truncated =
    text.length > maxChars
      ? `${text.slice(0, Math.max(3, maxChars - 1)).trimEnd()}…`
      : text;
  return { text: truncated, fontSize: minSize };
}

function renderArchitecturalFurniture(item: FurnitureItem) {
  const hw = item.widthMm / 2;
  const hd = item.depthMm / 2;
  const stroke = '#111827';
  const subtleFill = '#F8FAFC';

  switch (item.category) {
    case 'rug':
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={14}
            fill="#FAFAFA"
            stroke="#94A3B8"
            strokeWidth={12}
            strokeDasharray="65 40"
          />
          <rect
            x={-hw + 75}
            y={-hd + 75}
            width={Math.max(0, item.widthMm - 150)}
            height={Math.max(0, item.depthMm - 150)}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={7}
          />
        </g>
      );

    case 'sofa': {
      const backD = Math.min(230, item.depthMm * 0.27);
      const armW = Math.min(170, item.widthMm * 0.1);
      const cushionW = (item.widthMm - armW * 2) / 3;
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={22}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={16}
          />
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={backD}
            rx={14}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={-hw}
            y={-hd + backD * 0.6}
            width={armW}
            height={item.depthMm - backD * 0.6}
            rx={12}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={hw - armW}
            y={-hd + backD * 0.6}
            width={armW}
            height={item.depthMm - backD * 0.6}
            rx={12}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <line
            x1={-hw + armW + cushionW}
            y1={-hd + backD}
            x2={-hw + armW + cushionW}
            y2={hd}
            stroke="#64748B"
            strokeWidth={8}
          />
          <line
            x1={-hw + armW + cushionW * 2}
            y1={-hd + backD}
            x2={-hw + armW + cushionW * 2}
            y2={hd}
            stroke="#64748B"
            strokeWidth={8}
          />
        </g>
      );
    }

    case 'armchair': {
      const backD = Math.min(210, item.depthMm * 0.28);
      const armW = Math.min(140, item.widthMm * 0.18);
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={24}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={16}
          />
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={backD}
            rx={14}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={-hw}
            y={-hd + backD * 0.5}
            width={armW}
            height={item.depthMm - backD * 0.5}
            rx={10}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
          <rect
            x={hw - armW}
            y={-hd + backD * 0.5}
            width={armW}
            height={item.depthMm - backD * 0.5}
            rx={10}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={10}
          />
        </g>
      );
    }

    case 'bed': {
      const headD = Math.min(140, item.depthMm * 0.08);
      const pillowW = Math.max(260, (item.widthMm - 240) / 2);
      return (
        <g>
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={item.depthMm}
            rx={18}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={16}
          />
          <rect
            x={-hw}
            y={-hd}
            width={item.widthMm}
            height={headD}
            fill={subtleFill}
            stroke={stroke}
            strokeWidth={12}
          />
          <rect
            x={-hw + 80}
            y={-hd + headD + 70}
            width={pillowW}
            height={340}
            rx={24}
            fill={subtleFill}
            stroke="#475569"
            strokeWidth={10}
          />
          <rect
            x={hw - 80 - pillowW}
            y={-hd + headD + 70}
            width={pillowW}
            height={340}
            rx={24}
            fill={subtleFill}
            stroke="#475569"
            strokeWidth={10}
          />
          <line
            x1={-hw}
            y1={-hd + headD + 520}
            x2={hw}
            y2={-hd + headD + 520}
            stroke="#64748B"
            strokeWidth={10}
            strokeDasharray="36 24"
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
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={15}
          />
          <circle
            cx={0}
            cy={0}
            r={r * (item.category === 'lamp' ? 0.36 : 0.6)}
            fill={subtleFill}
            stroke="#64748B"
            strokeWidth={9}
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
            rx={14}
            fill="#FFFFFF"
            stroke={stroke}
            strokeWidth={16}
          />
          {(item.category === 'wardrobe' ||
            item.category === 'bookshelf' ||
            item.category === 'media_console') && (
            <line
              x1={-hw}
              y1={hd - Math.min(80, item.depthMm * 0.2)}
              x2={hw}
              y2={hd - Math.min(80, item.depthMm * 0.2)}
              stroke="#64748B"
              strokeWidth={10}
            />
          )}
        </g>
      );
  }
}

function renderArchitecturalOpening(
  opening: RoomOpening,
  room: Room,
  indexLabel: string,
) {
  const t = room.wallThicknessMm;
  const w = opening.widthMm;
  const off = opening.offsetFromStartMm;

  const isHorizontal =
    opening.wallSide === 'north' || opening.wallSide === 'south';
  const rectX = isHorizontal
    ? off
    : opening.wallSide === 'west'
      ? -t
      : room.widthMm;
  const rectY = !isHorizontal
    ? off
    : opening.wallSide === 'north'
      ? -t
      : room.depthMm;
  const rectW = isHorizontal ? w : t;
  const rectH = isHorizontal ? t : w;

  if (opening.type === 'window') {
    const labelX = isHorizontal
      ? off + w / 2
      : opening.wallSide === 'west'
        ? -t - 75
        : room.widthMm + t + 115;
    const labelY = isHorizontal
      ? opening.wallSide === 'north'
        ? -t - 68
        : room.depthMm + t + 112
      : off + w / 2;

    return (
      <g key={opening.id}>
        <rect
          x={rectX}
          y={rectY}
          width={rectW}
          height={rectH}
          fill="#FFFFFF"
          stroke="#111827"
          strokeWidth={12}
        />
        {isHorizontal ? (
          <>
            <line
              x1={rectX}
              y1={rectY + t * 0.34}
              x2={rectX + w}
              y2={rectY + t * 0.34}
              stroke="#1E3A5F"
              strokeWidth={10}
            />
            <line
              x1={rectX}
              y1={rectY + t * 0.66}
              x2={rectX + w}
              y2={rectY + t * 0.66}
              stroke="#1E3A5F"
              strokeWidth={10}
            />
          </>
        ) : (
          <>
            <line
              x1={rectX + t * 0.34}
              y1={rectY}
              x2={rectX + t * 0.34}
              y2={rectY + w}
              stroke="#1E3A5F"
              strokeWidth={10}
            />
            <line
              x1={rectX + t * 0.66}
              y1={rectY}
              x2={rectX + t * 0.66}
              y2={rectY + w}
              stroke="#1E3A5F"
              strokeWidth={10}
            />
          </>
        )}
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          fill="#1E3A5F"
          stroke="#FFFFFF"
          strokeWidth={16}
          paintOrder="stroke"
          strokeLinejoin="round"
          fontSize={68}
          fontWeight={600}
          fontFamily={FONT_MONO}
          transform={
            !isHorizontal ? `rotate(-90, ${labelX}, ${labelY})` : undefined
          }
        >
          {indexLabel} {w}mm
        </text>
      </g>
    );
  }

  if (opening.type === 'archway') {
    return (
      <g key={opening.id}>
        <rect
          x={rectX}
          y={rectY}
          width={rectW}
          height={rectH}
          fill="#FFFFFF"
          stroke="#64748B"
          strokeWidth={10}
          strokeDasharray="36 24"
        />
      </g>
    );
  }

  // Door with architectural 90-degree swing arc + leaf
  const swingInward = !opening.swingDirection?.startsWith('outward');
  const hingeEnd = opening.swingDirection?.endsWith('right') ?? true;
  let hingeX = 0;
  let hingeY = 0;
  let closedX = 0;
  let closedY = 0;
  let openX = 0;
  let openY = 0;

  if (opening.wallSide === 'north') {
    const yEdge = swingInward ? 0 : -t;
    const dirY = swingInward ? 1 : -1;
    hingeX = hingeEnd ? off + w : off;
    hingeY = yEdge;
    closedX = hingeEnd ? off : off + w;
    closedY = yEdge;
    openX = hingeX;
    openY = yEdge + dirY * w;
  } else if (opening.wallSide === 'south') {
    const yEdge = swingInward ? room.depthMm : room.depthMm + t;
    const dirY = swingInward ? -1 : 1;
    hingeX = hingeEnd ? off + w : off;
    hingeY = yEdge;
    closedX = hingeEnd ? off : off + w;
    closedY = yEdge;
    openX = hingeX;
    openY = yEdge + dirY * w;
  } else if (opening.wallSide === 'west') {
    const xEdge = swingInward ? 0 : -t;
    const dirX = swingInward ? 1 : -1;
    hingeX = xEdge;
    hingeY = hingeEnd ? off + w : off;
    closedX = xEdge;
    closedY = hingeEnd ? off : off + w;
    openX = xEdge + dirX * w;
    openY = hingeY;
  } else {
    const xEdge = swingInward ? room.widthMm : room.widthMm + t;
    const dirX = swingInward ? -1 : 1;
    hingeX = xEdge;
    hingeY = hingeEnd ? off + w : off;
    closedX = xEdge;
    closedY = hingeEnd ? off : off + w;
    openX = xEdge + dirX * w;
    openY = hingeY;
  }

  const vx1 = closedX - hingeX;
  const vy1 = closedY - hingeY;
  const vx2 = openX - hingeX;
  const vy2 = openY - hingeY;
  const cross = vx1 * vy2 - vy1 * vx2;
  const sweepFlag = cross > 0 ? 1 : 0;

  const arcMidX = hingeX + (vx1 + vx2) * 0.42;
  const arcMidY = hingeY + (vy1 + vy2) * 0.42;

  return (
    <g key={opening.id}>
      <rect x={rectX} y={rectY} width={rectW} height={rectH} fill="#FFFFFF" />
      <path
        d={`M ${closedX} ${closedY} A ${w} ${w} 0 0 ${sweepFlag} ${openX} ${openY}`}
        fill="none"
        stroke="#475569"
        strokeWidth={11}
        strokeDasharray="44 30"
      />
      <line
        x1={hingeX}
        y1={hingeY}
        x2={openX}
        y2={openY}
        stroke="#111827"
        strokeWidth={22}
        strokeLinecap="round"
      />
      <text
        x={arcMidX}
        y={arcMidY + 22}
        textAnchor="middle"
        fill="#334155"
        stroke="#FFFFFF"
        strokeWidth={18}
        paintOrder="stroke"
        strokeLinejoin="round"
        fontSize={68}
        fontWeight={600}
        fontFamily={FONT_MONO}
      >
        {indexLabel} {w}mm
      </text>
    </g>
  );
}

export const DimensionedFloorPlanSvg: React.FC<DimensionedFloorPlanSvgProps> = ({
  projectName,
  room,
  lifestyle,
  scaleCalibration,
  svgRef,
}) => {
  const t = room.wallThicknessMm;
  const outerW = room.widthMm + t * 2;
  const outerD = room.depthMm + t * 2;
  const areaSqM = getRoomAreaSqM(room);

  const innerDimOff = t + 275;
  const outerDimOff = t + 575;

  // Generous drafting margins derived directly from outerDimOff so exterior dimension chains,
  // top header strip, and title block always have clean breathing room with zero overlap.
  const marginLeft = outerDimOff + 420;
  const marginRight = innerDimOff + 450;
  const marginTop = outerDimOff + 680;
  const marginBetweenPlanAndTitle = innerDimOff + 360;
  const titleBlockH = 960;
  const marginBottom = 260;

  const sheetX = -marginLeft;
  const sheetY = -marginTop;
  const sheetW = room.widthMm + marginLeft + marginRight;
  const sheetH =
    marginTop +
    room.depthMm +
    marginBetweenPlanAndTitle +
    titleBlockH +
    marginBottom;

  const titleX = sheetX + 180;
  const titleY = room.depthMm + marginBetweenPlanAndTitle;
  const titleW = sheetW - 360;

  // Left 56% = Project/Household Summary, Right 44% = Scale Bar + North Compass
  const dividerX = titleX + titleW * 0.56;
  const leftColTextMaxW = titleW * 0.56 - 220;
  const rightColW = titleW * 0.44;
  const rightColPad = 120;
  const rightColInnerW = rightColW - rightColPad * 2;
  const compassReserveW = 330;
  const scaleZoneMaxW = Math.max(560, rightColInnerW - compassReserveW);

  // Calibrated graphic scale bar strictly in true SVG millimetre units (1:1 with room geometry)
  const scaleBarTotalMm =
    scaleZoneMaxW - 140 >= 2000
      ? 2000
      : scaleZoneMaxW - 140 >= 1500
        ? 1500
        : scaleZoneMaxW - 140 >= 1000
          ? 1000
          : 500;
  const scaleSubDivMm = scaleBarTotalMm === 500 ? 250 : 500;
  const scaleSubCount = Math.round(scaleBarTotalMm / scaleSubDivMm);

  const sortedFurniture = [...room.furniture].sort((a, b) => {
    if (a.category === 'rug' && b.category !== 'rug') return -1;
    if (b.category === 'rug' && a.category !== 'rug') return 1;
    return 0;
  });

  // Precompute non-rug furniture boxes so rug labels only render in an unobstructed corner
  const solidFurnitureBoxes = sortedFurniture
    .filter((f) => f.category !== 'rug')
    .map((f) => {
      const fp = getFurnitureFootprintMm(f);
      return {
        minXMm: fp.centreXMm - fp.effectiveWidthMm / 2,
        maxXMm: fp.centreXMm + fp.effectiveWidthMm / 2,
        minYMm: fp.centreYMm - fp.effectiveDepthMm / 2,
        maxYMm: fp.centreYMm + fp.effectiveDepthMm / 2,
      };
    });

  // Assign opening codes (D1, D2, W1, W2...)
  let doorCount = 0;
  let windowCount = 0;
  const openingCodes = new Map<string, string>();
  for (const op of room.openings) {
    if (op.type === 'door') {
      doorCount += 1;
      openingCodes.set(op.id, `D${doorCount}`);
    } else if (op.type === 'window') {
      windowCount += 1;
      openingCodes.set(op.id, `W${windowCount}`);
    } else {
      openingCodes.set(op.id, 'A');
    }
  }

  const habitsSummary =
    lifestyle.habits.length > 0
      ? lifestyle.habits.join(' · ')
      : 'General residential layout';

  // Fit top sheet header left & right texts cleanly with a guaranteed centre gap
  const innerSheetW = sheetW - 400;
  const headerLeft = fitTextLayout(
    'Aiteiler PLAN · DIMENSIONED FLOOR PLAN',
    innerSheetW * 0.52,
    118,
    74,
    0.62,
  );
  const headerRight = fitTextLayout(
    'ALL DIMENSIONS IN mm & m',
    innerSheetW * 0.4,
    92,
    66,
    0.64,
  );

  // 500 mm architectural grid lines
  const gridLines: React.ReactNode[] = [];
  for (let x = 500; x < room.widthMm; x += 500) {
    const major = x % 1000 === 0;
    gridLines.push(
      <line
        key={`gx-${x}`}
        x1={x}
        y1={0}
        x2={x}
        y2={room.depthMm}
        stroke={major ? '#E2E8F0' : '#F1F5F9'}
        strokeWidth={major ? 9 : 6}
      />,
    );
  }
  for (let y = 500; y < room.depthMm; y += 500) {
    const major = y % 1000 === 0;
    gridLines.push(
      <line
        key={`gy-${y}`}
        x1={0}
        y1={y}
        x2={room.widthMm}
        y2={y}
        stroke={major ? '#E2E8F0' : '#F1F5F9'}
        strokeWidth={major ? 9 : 6}
      />,
    );
  }

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${sheetX} ${sheetY} ${sheetW} ${sheetH}`}
      className="h-auto w-full select-none bg-white"
      role="img"
      aria-label={`Dimensioned architectural floor plan of ${room.name}`}
    >
      {/* Pure white architectural drawing sheet */}
      <rect
        x={sheetX}
        y={sheetY}
        width={sheetW}
        height={sheetH}
        fill="#FFFFFF"
      />

      {/* Crisp drawing sheet border */}
      <rect
        x={sheetX + 100}
        y={sheetY + 100}
        width={sheetW - 200}
        height={sheetH - 200}
        fill="none"
        stroke="#0F172A"
        strokeWidth={18}
      />

      {/* Top sheet header strip (well clear of North outer wall dimensions) */}
      <text
        x={sheetX + 200}
        y={sheetY + 245}
        fill="#0F172A"
        fontSize={headerLeft.fontSize}
        fontWeight={500}
        fontFamily={FONT_SANS}
      >
        <tspan fill="#2563EB" fontWeight={700}>
          {headerLeft.text.slice(0, 2)}
        </tspan>
        {headerLeft.text.slice(2)}
      </text>
      <text
        x={sheetX + sheetW - 200}
        y={sheetY + 245}
        textAnchor="end"
        fill="#475569"
        fontSize={headerRight.fontSize}
        fontFamily={FONT_MONO}
      >
        {headerRight.text}
      </text>
      <line
        x1={sheetX + 100}
        y1={sheetY + 315}
        x2={sheetX + sheetW - 100}
        y2={sheetY + 315}
        stroke="#CBD5E1"
        strokeWidth={10}
      />

      {/* Solid structural perimeter walls */}
      <rect
        x={-t}
        y={-t}
        width={outerW}
        height={outerD}
        fill="#1E293B"
      />

      {/* Interior room floor */}
      <rect x={0} y={0} width={room.widthMm} height={room.depthMm} fill="#FFFFFF" />
      {gridLines}
      <rect
        x={0}
        y={0}
        width={room.widthMm}
        height={room.depthMm}
        fill="none"
        stroke="#0F172A"
        strokeWidth={16}
      />

      {/* Openings (doors with swing arcs + windows) */}
      <g>
        {room.openings.map((op) =>
          renderArchitecturalOpening(op, room, openingCodes.get(op.id) ?? ''),
        )}
      </g>

      {/* Labelled furniture footprints with dimensions */}
      <g>
        {sortedFurniture.map((item, idx) => {
          const {
            effectiveWidthMm,
            effectiveDepthMm,
            centreXMm,
            centreYMm,
          } = getFurnitureFootprintMm(item);

          const isRug = item.category === 'rug';
          const dimText = `${item.widthMm}×${item.depthMm}`;
          const innerPadW = Math.max(120, effectiveWidthMm - 140);
          const innerPadH = Math.max(120, effectiveDepthMm - 120);

          const fitsTwoLines =
            !isRug && effectiveWidthMm >= 740 && effectiveDepthMm >= 520;
          const fitsOneLine =
            !isRug &&
            !fitsTwoLines &&
            effectiveWidthMm >= 540 &&
            effectiveDepthMm >= 340;

          const desiredNameSize = Math.min(
            82,
            Math.max(48, Math.floor(Math.min(innerPadW * 0.16, innerPadH * 0.28))),
          );
          const fittedName = fitTextLayout(
            item.name,
            innerPadW,
            desiredNameSize,
            46,
            0.62,
          );
          const fittedDimTwoLine = fitTextLayout(
            `${dimText} mm`,
            innerPadW,
            Math.max(42, Math.round(fittedName.fontSize * 0.78)),
            38,
            0.65,
          );
          const fittedDimOneLine = fitTextLayout(
            dimText,
            innerPadW,
            Math.min(62, Math.floor(innerPadH * 0.34)),
            38,
            0.65,
          );

          // For rugs, pick an uncluttered spot near an open edge so furniture never hides or collides with rug text
          let rugLabelPos: {
            x: number;
            y: number;
            anchor: 'start' | 'end' | 'middle';
          } | null = null;
          let fittedRugLabel: { text: string; fontSize: number } | null = null;
          if (isRug && effectiveWidthMm >= 900 && effectiveDepthMm >= 600) {
            fittedRugLabel = fitTextLayout(
              `${item.name} (${dimText} mm)`,
              effectiveWidthMm - 240,
              62,
              46,
              0.64,
            );
            const candidates: Array<{
              rx: number;
              ry: number;
              anchor: 'start' | 'end' | 'middle';
            }> = [
              { rx: 0, ry: effectiveDepthMm / 2 - 95, anchor: 'middle' },
              { rx: 0, ry: -effectiveDepthMm / 2 + 135, anchor: 'middle' },
              {
                rx: -effectiveWidthMm / 2 + 120,
                ry: effectiveDepthMm / 2 - 95,
                anchor: 'start',
              },
              {
                rx: effectiveWidthMm / 2 - 120,
                ry: effectiveDepthMm / 2 - 95,
                anchor: 'end',
              },
            ];
            for (const c of candidates) {
              const wx = centreXMm + c.rx;
              const wy = centreYMm + c.ry;
              const blocked = solidFurnitureBoxes.some(
                (b) =>
                  wx >= b.minXMm - 180 &&
                  wx <= b.maxXMm + 180 &&
                  wy >= b.minYMm - 90 &&
                  wy <= b.maxYMm + 90,
              );
              if (!blocked) {
                rugLabelPos = { x: c.rx, y: c.ry, anchor: c.anchor };
                break;
              }
            }
          }

          return (
            <g
              key={item.id}
              transform={`translate(${centreXMm}, ${centreYMm}) rotate(${item.rotationDeg})`}
            >
              {renderArchitecturalFurniture(item)}

              {/* Upright furniture label + dimensions (fitted strictly inside piece footprint) */}
              <g transform={`rotate(${-item.rotationDeg})`}>
                {isRug ? (
                  rugLabelPos && fittedRugLabel ? (
                    <text
                      x={rugLabelPos.x}
                      y={rugLabelPos.y}
                      textAnchor={rugLabelPos.anchor}
                      fill="#64748B"
                      stroke="#FFFFFF"
                      strokeWidth={18}
                      paintOrder="stroke"
                      strokeLinejoin="round"
                      fontSize={fittedRugLabel.fontSize}
                      fontFamily={FONT_MONO}
                    >
                      {fittedRugLabel.text}
                    </text>
                  ) : null
                ) : fitsTwoLines ? (
                  <>
                    <text
                      x={0}
                      y={-Math.round(fittedDimTwoLine.fontSize * 0.25)}
                      textAnchor="middle"
                      fill="#0F172A"
                      stroke="#FFFFFF"
                      strokeWidth={20}
                      paintOrder="stroke"
                      strokeLinejoin="round"
                      fontSize={fittedName.fontSize}
                      fontWeight={600}
                      fontFamily={FONT_SANS}
                    >
                      {fittedName.text}
                    </text>
                    <text
                      x={0}
                      y={Math.round(fittedDimTwoLine.fontSize * 1.05)}
                      textAnchor="middle"
                      fill="#475569"
                      stroke="#FFFFFF"
                      strokeWidth={18}
                      paintOrder="stroke"
                      strokeLinejoin="round"
                      fontSize={fittedDimTwoLine.fontSize}
                      fontFamily={FONT_MONO}
                    >
                      {fittedDimTwoLine.text}
                    </text>
                  </>
                ) : fitsOneLine ? (
                  <text
                    x={0}
                    y={Math.round(fittedDimOneLine.fontSize * 0.35)}
                    textAnchor="middle"
                    fill="#0F172A"
                    stroke="#FFFFFF"
                    strokeWidth={18}
                    paintOrder="stroke"
                    strokeLinejoin="round"
                    fontSize={fittedDimOneLine.fontSize}
                    fontWeight={600}
                    fontFamily={FONT_MONO}
                  >
                    {fittedDimOneLine.text}
                  </text>
                ) : (
                  <text
                    x={0}
                    y={18}
                    textAnchor="middle"
                    fill="#0F172A"
                    stroke="#FFFFFF"
                    strokeWidth={16}
                    paintOrder="stroke"
                    strokeLinejoin="round"
                    fontSize={52}
                    fontWeight={700}
                    fontFamily={FONT_MONO}
                  >
                    F{idx + 1}
                  </text>
                )}
              </g>
            </g>
          );
        })}
      </g>

      {/* Outer & Interior Wall Dimension Chains (mm and m) */}
      <g stroke="#475569" fill="#0F172A">
        {/* NORTH: Interior clear span */}
        <line x1={0} y1={-t - 30} x2={0} y2={-innerDimOff - 45} strokeWidth={8} />
        <line
          x1={room.widthMm}
          y1={-t - 30}
          x2={room.widthMm}
          y2={-innerDimOff - 45}
          strokeWidth={8}
        />
        <line
          x1={0}
          y1={-innerDimOff}
          x2={room.widthMm}
          y2={-innerDimOff}
          strokeWidth={10}
        />
        <line
          x1={-36}
          y1={-innerDimOff + 36}
          x2={36}
          y2={-innerDimOff - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <line
          x1={room.widthMm - 36}
          y1={-innerDimOff + 36}
          x2={room.widthMm + 36}
          y2={-innerDimOff - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <text
          x={room.widthMm / 2}
          y={-innerDimOff - 55}
          textAnchor="middle"
          stroke="none"
          fontSize={106}
          fontWeight={500}
          fontFamily={FONT_MONO}
          fill="#334155"
        >
          Interior: {formatMmAndM(room.widthMm)}
        </text>

        {/* NORTH: Outer wall total span */}
        <line x1={-t} y1={-t - 30} x2={-t} y2={-outerDimOff - 50} strokeWidth={8} />
        <line
          x1={room.widthMm + t}
          y1={-t - 30}
          x2={room.widthMm + t}
          y2={-outerDimOff - 50}
          strokeWidth={8}
        />
        <line
          x1={-t}
          y1={-outerDimOff}
          x2={room.widthMm + t}
          y2={-outerDimOff}
          strokeWidth={12}
          stroke="#0F172A"
        />
        <line
          x1={-t - 40}
          y1={-outerDimOff + 40}
          x2={-t + 40}
          y2={-outerDimOff - 40}
          strokeWidth={16}
          stroke="#0F172A"
        />
        <line
          x1={room.widthMm + t - 40}
          y1={-outerDimOff + 40}
          x2={room.widthMm + t + 40}
          y2={-outerDimOff - 40}
          strokeWidth={16}
          stroke="#0F172A"
        />
        <text
          x={room.widthMm / 2}
          y={-outerDimOff - 65}
          textAnchor="middle"
          stroke="none"
          fontSize={120}
          fontWeight={700}
          fontFamily={FONT_MONO}
          fill="#0F172A"
        >
          Outer Wall: {formatMmAndM(outerW)}
        </text>

        {/* SOUTH: Outer wall mirror dimension */}
        <line
          x1={-t}
          y1={room.depthMm + t + 30}
          x2={-t}
          y2={room.depthMm + innerDimOff + 50}
          strokeWidth={8}
        />
        <line
          x1={room.widthMm + t}
          y1={room.depthMm + t + 30}
          x2={room.widthMm + t}
          y2={room.depthMm + innerDimOff + 50}
          strokeWidth={8}
        />
        <line
          x1={-t}
          y1={room.depthMm + innerDimOff}
          x2={room.widthMm + t}
          y2={room.depthMm + innerDimOff}
          strokeWidth={10}
        />
        <line
          x1={-t - 36}
          y1={room.depthMm + innerDimOff + 36}
          x2={-t + 36}
          y2={room.depthMm + innerDimOff - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <line
          x1={room.widthMm + t - 36}
          y1={room.depthMm + innerDimOff + 36}
          x2={room.widthMm + t + 36}
          y2={room.depthMm + innerDimOff - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <text
          x={room.widthMm / 2}
          y={room.depthMm + innerDimOff + 130}
          textAnchor="middle"
          stroke="none"
          fontSize={106}
          fontWeight={600}
          fontFamily={FONT_MONO}
          fill="#334155"
        >
          {formatMmAndM(outerW)}
        </text>

        {/* WEST: Interior clear depth */}
        <line x1={-t - 30} y1={0} x2={-innerDimOff - 45} y2={0} strokeWidth={8} />
        <line
          x1={-t - 30}
          y1={room.depthMm}
          x2={-innerDimOff - 45}
          y2={room.depthMm}
          strokeWidth={8}
        />
        <line
          x1={-innerDimOff}
          y1={0}
          x2={-innerDimOff}
          y2={room.depthMm}
          strokeWidth={10}
        />
        <line
          x1={-innerDimOff - 36}
          y1={36}
          x2={-innerDimOff + 36}
          y2={-36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <line
          x1={-innerDimOff - 36}
          y1={room.depthMm + 36}
          x2={-innerDimOff + 36}
          y2={room.depthMm - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <text
          x={-innerDimOff - 65}
          y={room.depthMm / 2}
          textAnchor="middle"
          stroke="none"
          fontSize={104}
          fontWeight={500}
          fontFamily={FONT_MONO}
          fill="#334155"
          transform={`rotate(-90, ${-innerDimOff - 65}, ${room.depthMm / 2})`}
        >
          Interior: {formatMmAndM(room.depthMm)}
        </text>

        {/* WEST: Outer wall total depth */}
        <line x1={-t - 30} y1={-t} x2={-outerDimOff - 50} y2={-t} strokeWidth={8} />
        <line
          x1={-t - 30}
          y1={room.depthMm + t}
          x2={-outerDimOff - 50}
          y2={room.depthMm + t}
          strokeWidth={8}
        />
        <line
          x1={-outerDimOff}
          y1={-t}
          x2={-outerDimOff}
          y2={room.depthMm + t}
          strokeWidth={12}
          stroke="#0F172A"
        />
        <line
          x1={-outerDimOff - 40}
          y1={-t + 40}
          x2={-outerDimOff + 40}
          y2={-t - 40}
          strokeWidth={16}
          stroke="#0F172A"
        />
        <line
          x1={-outerDimOff - 40}
          y1={room.depthMm + t + 40}
          x2={-outerDimOff + 40}
          y2={room.depthMm + t - 40}
          strokeWidth={16}
          stroke="#0F172A"
        />
        <text
          x={-outerDimOff - 75}
          y={room.depthMm / 2}
          textAnchor="middle"
          stroke="none"
          fontSize={118}
          fontWeight={700}
          fontFamily={FONT_MONO}
          fill="#0F172A"
          transform={`rotate(-90, ${-outerDimOff - 75}, ${room.depthMm / 2})`}
        >
          Outer Wall: {formatMmAndM(outerD)}
        </text>

        {/* EAST: Outer wall mirror depth */}
        <line
          x1={room.widthMm + t + 30}
          y1={-t}
          x2={room.widthMm + innerDimOff + 50}
          y2={-t}
          strokeWidth={8}
        />
        <line
          x1={room.widthMm + t + 30}
          y1={room.depthMm + t}
          x2={room.widthMm + innerDimOff + 50}
          y2={room.depthMm + t}
          strokeWidth={8}
        />
        <line
          x1={room.widthMm + innerDimOff}
          y1={-t}
          x2={room.widthMm + innerDimOff}
          y2={room.depthMm + t}
          strokeWidth={10}
        />
        <line
          x1={room.widthMm + innerDimOff - 36}
          y1={-t + 36}
          x2={room.widthMm + innerDimOff + 36}
          y2={-t - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <line
          x1={room.widthMm + innerDimOff - 36}
          y1={room.depthMm + t + 36}
          x2={room.widthMm + innerDimOff + 36}
          y2={room.depthMm + t - 36}
          strokeWidth={14}
          stroke="#0F172A"
        />
        <text
          x={room.widthMm + innerDimOff + 125}
          y={room.depthMm / 2}
          textAnchor="middle"
          stroke="none"
          fontSize={106}
          fontWeight={600}
          fontFamily={FONT_MONO}
          fill="#334155"
          transform={`rotate(90, ${room.widthMm + innerDimOff + 125}, ${room.depthMm / 2})`}
        >
          {formatMmAndM(outerD)}
        </text>
      </g>

      {/* Architectural Title Block, Household Summary, Room Area & Calibrated Scale Bar */}
      {(() => {
        const titleLine1 = fitTextLayout(
          `${projectName} — ${room.name}`,
          leftColTextMaxW,
          126,
          76,
          0.6,
        );
        const titleLine2 = fitTextLayout(
          `Floor Area: ${areaSqM.toFixed(2)} m² · Ceiling: ${formatMmAndM(room.ceilingHeightMm)}`,
          leftColTextMaxW,
          100,
          66,
          0.64,
        );
        const titleLine3 = fitTextLayout(
          `Household: ${lifestyle.householdMode} · ${lifestyle.roomType}`,
          leftColTextMaxW,
          96,
          68,
          0.56,
        );
        const titleLine4 = fitTextLayout(
          `Habits: ${habitsSummary}`,
          leftColTextMaxW,
          86,
          62,
          0.54,
        );
        const titleLine5 = fitTextLayout(
          `Walls: ${room.wallThicknessMm} mm · ${room.openings.length} openings · ${room.furniture.length} furniture pieces`,
          leftColTextMaxW,
          80,
          58,
          0.64,
        );

        const rightX = dividerX + rightColPad;
        const barY = titleY + 320;
        const barH = 84;
        const northX = titleX + titleW - 185;
        const northY = titleY + 240;

        const scaleHeading = fitTextLayout(
          'CALIBRATED SCALE BAR (1:1)',
          scaleZoneMaxW,
          96,
          64,
          0.62,
        );
        const calibrationLine = fitTextLayout(
          `Calibration: ${scaleCalibration.needsUserVerification ? 'Unverified' : 'Verified'} (${Math.round(scaleCalibration.confidence * 100)}%)`,
          rightColInnerW,
          82,
          58,
          0.64,
        );
        const refSpanLine = fitTextLayout(
          `Ref span: ${formatMmAndM(scaleCalibration.referenceMeasureMm)}`,
          rightColInnerW,
          78,
          56,
          0.64,
        );

        return (
          <g>
            <rect
              x={titleX}
              y={titleY}
              width={titleW}
              height={titleBlockH}
              fill="#F8FAFC"
              stroke="#0F172A"
              strokeWidth={14}
            />

            {/* Vertical divider between Project/Household Summary (left 56%) and Calibrated Scale Bar (right 44%) */}
            <line
              x1={dividerX}
              y1={titleY}
              x2={dividerX}
              y2={titleY + titleBlockH}
              stroke="#0F172A"
              strokeWidth={12}
            />

            {/* Left Block: Project, Room Area, Ceiling, Household Summary */}
            <text
              x={titleX + 110}
              y={titleY + 180}
              fill="#0F172A"
              fontSize={titleLine1.fontSize}
              fontWeight={700}
              fontFamily={FONT_SANS}
            >
              {titleLine1.text}
            </text>

            <text
              x={titleX + 110}
              y={titleY + 350}
              fill="#1E3A5F"
              fontSize={titleLine2.fontSize}
              fontWeight={600}
              fontFamily={FONT_MONO}
            >
              {titleLine2.text}
            </text>

            <text
              x={titleX + 110}
              y={titleY + 520}
              fill="#111827"
              fontSize={titleLine3.fontSize}
              fontWeight={600}
              fontFamily={FONT_SANS}
            >
              {titleLine3.text}
            </text>

            <text
              x={titleX + 110}
              y={titleY + 675}
              fill="#475569"
              fontSize={titleLine4.fontSize}
              fontFamily={FONT_SANS}
            >
              {titleLine4.text}
            </text>

            <text
              x={titleX + 110}
              y={titleY + 835}
              fill="#64748B"
              fontSize={titleLine5.fontSize}
              fontFamily={FONT_MONO}
            >
              {titleLine5.text}
            </text>

            {/* Right Block: True-Scale Calibrated Graphic Scale Bar + North Arrow */}
            <g>
              <text
                x={rightX}
                y={titleY + 180}
                fill="#0F172A"
                fontSize={scaleHeading.fontSize}
                fontWeight={700}
                fontFamily={FONT_SANS}
              >
                {scaleHeading.text}
              </text>

              {/* Alternating true-geometry scale segments (1:1 in SVG millimetre coords) */}
              {Array.from({ length: scaleSubCount }).map((_, i) => (
                <rect
                  key={`sb-${i}`}
                  x={rightX + i * scaleSubDivMm}
                  y={barY}
                  width={scaleSubDivMm}
                  height={barH}
                  fill={i % 2 === 0 ? '#0F172A' : '#FFFFFF'}
                  stroke="#0F172A"
                  strokeWidth={12}
                />
              ))}

              {/* Scale tick labels */}
              {Array.from({ length: scaleSubCount + 1 }).map((_, i) => {
                const metres = (i * scaleSubDivMm) / 1000;
                const tickX = rightX + i * scaleSubDivMm;
                const labelText =
                  metres === 0
                    ? '0'
                    : scaleSubDivMm === 250
                      ? `${metres.toFixed(2)}m`
                      : `${metres.toFixed(1)}m`;
                return (
                  <g key={`sbt-${i}`}>
                    <line
                      x1={tickX}
                      y1={barY + barH}
                      x2={tickX}
                      y2={barY + barH + 40}
                      stroke="#0F172A"
                      strokeWidth={10}
                    />
                    <text
                      x={tickX}
                      y={barY + barH + 135}
                      textAnchor={i === 0 ? 'start' : 'middle'}
                      fill="#0F172A"
                      fontSize={76}
                      fontWeight={600}
                      fontFamily={FONT_MONO}
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })}

              <text
                x={rightX}
                y={titleY + 710}
                fill="#475569"
                fontSize={calibrationLine.fontSize}
                fontFamily={FONT_MONO}
              >
                {calibrationLine.text}
              </text>
              <text
                x={rightX}
                y={titleY + 840}
                fill="#64748B"
                fontSize={refSpanLine.fontSize}
                fontFamily={FONT_MONO}
              >
                {refSpanLine.text}
              </text>

              {/* Architectural North Compass (isolated cleanly in top-right corner) */}
              <g transform={`translate(${northX}, ${northY})`}>
                <circle
                  cx={0}
                  cy={0}
                  r={94}
                  fill="#FFFFFF"
                  stroke="#0F172A"
                  strokeWidth={11}
                />
                <polygon points="0,-74 -26,18 0,2 26,18" fill="#0F172A" />
                <text
                  x={0}
                  y={180}
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize={88}
                  fontWeight={700}
                  fontFamily={FONT_MONO}
                >
                  N
                </text>
              </g>
            </g>
          </g>
        );
      })()}
    </svg>
  );
};
