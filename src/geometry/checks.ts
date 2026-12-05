import type { FurnitureCategory, FurnitureItem, Room } from '../types/space.ts';
import { getFurnitureFootprintMm, toIntMm } from '../utils/geometry.ts';

export const MIN_WALKWAY_CLEARANCE_MM = 750;

export interface RectMm {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface WalkwayGapSegment {
  id: string;
  gapMm: number;
  fromId: string;
  toId: string;
  fromLabel: string;
  toLabel: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  orientation: 'horizontal' | 'vertical';
}

export interface GeometryCheckReport {
  overlappingIds: Set<string>;
  overlapPairs: Array<[string, string]>;
  outOfBoundsIds: Set<string>;
  doorBlockedIds: Set<string>;
  deadGapIds: Set<string>;
  /** Red-highlighted items: overlapping, out-of-bounds, or blocking a door/archway */
  errorIds: Set<string>;
  /** All walkway passages narrower than MIN_WALKWAY_CLEARANCE_MM (750 mm) */
  tightWalkways: WalkwayGapSegment[];
  /** Narrowest measured walkway passage in the room (null if fewer than 1 measurable passage) */
  minWalkwayGapMm: number | null;
  hasWalkwayWarning: boolean;
  coveragePercent: number;
  isClear: boolean;
}

const WALL_BACKED_CATEGORIES = new Set<FurnitureCategory>([
  'media_console',
  'bookshelf',
  'wardrobe',
  'bed',
  'desk',
]);

const FRONT_WALKWAY_CATEGORIES = new Set<FurnitureCategory>([
  'bed',
  'sofa',
  'armchair',
  'wardrobe',
  'bookshelf',
  'desk',
  'dining_table',
]);

/** Compute the axis-aligned integer-millimetre bounding rectangle of a furniture item */
export function getFurnitureRectMm(item: FurnitureItem): RectMm {
  const { effectiveWidthMm, effectiveDepthMm } = getFurnitureFootprintMm(item);
  return {
    x1: item.xMm,
    y1: item.yMm,
    x2: item.xMm + effectiveWidthMm,
    y2: item.yMm + effectiveDepthMm,
  };
}

/** Pure check: true if two rectangles strictly overlap in area */
export function doRectsOverlap(a: RectMm, b: RectMm, paddingMm = 0): boolean {
  return !(
    a.x2 + paddingMm <= b.x1 ||
    b.x2 + paddingMm <= a.x1 ||
    a.y2 + paddingMm <= b.y1 ||
    b.y2 + paddingMm <= a.y1
  );
}

/** Pure check: true if any edge of rect lies outside [0, widthMm] × [0, depthMm] */
export function isRectOutOfBounds(rect: RectMm, room: Room): boolean {
  return (
    rect.x1 < 0 ||
    rect.y1 < 0 ||
    rect.x2 > room.widthMm ||
    rect.y2 > room.depthMm
  );
}

/** Compute deterministic keep-out rectangles for doors (full swing) and archways */
export function getOpeningClearanceRects(room: Room): RectMm[] {
  const rects: RectMm[] = [];

  for (const op of room.openings) {
    if (op.type === 'window') continue;
    const sideMargin = 60;
    const depth =
      op.type === 'door'
        ? op.swingDirection?.startsWith('outward')
          ? 600
          : op.widthMm + 100
        : 800;

    if (op.wallSide === 'north') {
      rects.push({
        x1: Math.max(0, op.offsetFromStartMm - sideMargin),
        y1: 0,
        x2: Math.min(room.widthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
        y2: Math.min(room.depthMm, depth),
      });
    } else if (op.wallSide === 'south') {
      rects.push({
        x1: Math.max(0, op.offsetFromStartMm - sideMargin),
        y1: Math.max(0, room.depthMm - depth),
        x2: Math.min(room.widthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
        y2: room.depthMm,
      });
    } else if (op.wallSide === 'west') {
      rects.push({
        x1: 0,
        y1: Math.max(0, op.offsetFromStartMm - sideMargin),
        x2: Math.min(room.widthMm, depth),
        y2: Math.min(room.depthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
      });
    } else {
      rects.push({
        x1: Math.max(0, room.widthMm - depth),
        y1: Math.max(0, op.offsetFromStartMm - sideMargin),
        x2: room.widthMm,
        y2: Math.min(room.depthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
      });
    }
  }

  return rects;
}

/** Pairs that intentionally sit closer than 750 mm (reach zones / furniture ensembles) */
function isIntentionalGroupingPair(a: FurnitureCategory, b: FurnitureCategory): boolean {
  if (a === 'rug' || b === 'rug' || a === 'plant' || b === 'plant') return true;
  const pair = [a, b].sort().join('+');
  return (
    pair === 'coffee_table+sofa' ||
    pair === 'armchair+coffee_table' ||
    pair === 'side_table+sofa' ||
    pair === 'lamp+sofa' ||
    pair === 'armchair+side_table' ||
    pair === 'armchair+lamp' ||
    pair === 'armchair+sofa' ||
    pair === 'desk+office_chair' ||
    pair === 'desk+lamp' ||
    pair === 'desk+side_table' ||
    pair === 'dining_chair+dining_table' ||
    pair === 'dining_chair+dining_chair' ||
    pair === 'bed+nightstand' ||
    pair === 'lamp+nightstand'
  );
}

type WallSideKey = 'north' | 'east' | 'south' | 'west';

function getBackedWall(item: FurnitureItem, rect: RectMm, room: Room): WallSideKey | null {
  const r = ((item.rotationDeg % 360) + 360) % 360;
  const flushThreshold = 130;
  if (r === 0 && rect.y1 <= flushThreshold) return 'north';
  if (r === 180 && room.depthMm - rect.y2 <= flushThreshold) return 'south';
  if (r === 270 && rect.x1 <= flushThreshold) return 'west';
  if (r === 90 && room.widthMm - rect.x2 <= flushThreshold) return 'east';
  return null;
}

function getBackWallGapMm(item: FurnitureItem, rect: RectMm, room: Room): number {
  const r = ((item.rotationDeg % 360) + 360) % 360;
  if (r === 0) return rect.y1;
  if (r === 180) return room.depthMm - rect.y2;
  if (r === 270) return rect.x1;
  return room.widthMm - rect.x2;
}

/**
 * Pure deterministic walkway clearance analysis:
 * Measures real human pass-through passages between non-companion furniture pieces
 * and between furniture fronts / floated backs / dining perimeters and room walls.
 */
export function computeWalkwayGaps(room: Room): {
  allPassages: WalkwayGapSegment[];
  tightWalkways: WalkwayGapSegment[];
  minWalkwayGapMm: number | null;
} {
  const solids = room.furniture.filter((f) => f.category !== 'rug');
  const rects = solids.map((item) => ({
    item,
    rect: getFurnitureRectMm(item),
    backedWall: getBackedWall(item, getFurnitureRectMm(item), room),
  }));

  const allPassages: WalkwayGapSegment[] = [];

  // 1. Furniture-to-furniture pass-through gaps
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];

      if (isIntentionalGroupingPair(a.item.category, b.item.category)) continue;
      if (doRectsOverlap(a.rect, b.rect, 0)) continue;

      // Two wall-backed items side-by-side flush against the same wall do not form a walkway between them
      if (a.backedWall && b.backedWall && a.backedWall === b.backedWall) continue;

      const overlapY1 = Math.max(a.rect.y1, b.rect.y1);
      const overlapY2 = Math.min(a.rect.y2, b.rect.y2);
      const overlapY = overlapY2 - overlapY1;

      const overlapX1 = Math.max(a.rect.x1, b.rect.x1);
      const overlapX2 = Math.min(a.rect.x2, b.rect.x2);
      const overlapX = overlapX2 - overlapX1;

      // Horizontal gap between items overlapping vertically by >= 240 mm
      if (overlapY >= 240) {
        const left = a.rect.x2 <= b.rect.x1 ? a : b;
        const right = left === a ? b : a;
        const gapMm = toIntMm(right.rect.x1 - left.rect.x2);
        if (gapMm > 0 && gapMm <= 2400) {
          const midY = toIntMm((overlapY1 + overlapY2) / 2);
          allPassages.push({
            id: `gap-${left.item.id}-${right.item.id}-h`,
            gapMm,
            fromId: left.item.id,
            toId: right.item.id,
            fromLabel: left.item.name,
            toLabel: right.item.name,
            x1: left.rect.x2,
            y1: midY,
            x2: right.rect.x1,
            y2: midY,
            orientation: 'horizontal',
          });
        }
      }

      // Vertical gap between items overlapping horizontally by >= 240 mm
      if (overlapX >= 240) {
        const top = a.rect.y2 <= b.rect.y1 ? a : b;
        const bottom = top === a ? b : a;
        const gapMm = toIntMm(bottom.rect.y1 - top.rect.y2);
        if (gapMm > 0 && gapMm <= 2400) {
          const midX = toIntMm((overlapX1 + overlapX2) / 2);
          allPassages.push({
            id: `gap-${top.item.id}-${bottom.item.id}-v`,
            gapMm,
            fromId: top.item.id,
            toId: bottom.item.id,
            fromLabel: top.item.name,
            toLabel: bottom.item.name,
            x1: midX,
            y1: top.rect.y2,
            x2: midX,
            y2: bottom.rect.y1,
            orientation: 'vertical',
          });
        }
      }
    }
  }

  // 2. Front-access & floated-aisle clearances to perimeter walls
  for (const entry of rects) {
    const { item, rect } = entry;
    if (isRectOutOfBounds(rect, room)) continue;
    const rot = ((item.rotationDeg % 360) + 360) % 360;
    const midX = toIntMm((rect.x1 + rect.x2) / 2);
    const midY = toIntMm((rect.y1 + rect.y2) / 2);

    // Front-of-item walkway clearance to opposing wall (bed foot, wardrobe doors, desk front, sofa front, etc.)
    if (FRONT_WALKWAY_CATEGORIES.has(item.category)) {
      if (rot === 0) {
        const gap = toIntMm(room.depthMm - rect.y2);
        if (gap > 0 && gap < 1600) {
          allPassages.push({
            id: `wall-front-${item.id}`,
            gapMm: gap,
            fromId: item.id,
            toId: 'wall-south',
            fromLabel: item.name,
            toLabel: 'South Wall',
            x1: midX,
            y1: rect.y2,
            x2: midX,
            y2: room.depthMm,
            orientation: 'vertical',
          });
        }
      } else if (rot === 180) {
        const gap = toIntMm(rect.y1);
        if (gap > 0 && gap < 1600) {
          allPassages.push({
            id: `wall-front-${item.id}`,
            gapMm: gap,
            fromId: item.id,
            toId: 'wall-north',
            fromLabel: item.name,
            toLabel: 'North Wall',
            x1: midX,
            y1: 0,
            x2: midX,
            y2: rect.y1,
            orientation: 'vertical',
          });
        }
      } else if (rot === 90) {
        const gap = toIntMm(rect.x1);
        if (gap > 0 && gap < 1600) {
          allPassages.push({
            id: `wall-front-${item.id}`,
            gapMm: gap,
            fromId: item.id,
            toId: 'wall-west',
            fromLabel: item.name,
            toLabel: 'West Wall',
            x1: 0,
            y1: midY,
            x2: rect.x1,
            y2: midY,
            orientation: 'horizontal',
          });
        }
      } else {
        const gap = toIntMm(room.widthMm - rect.x2);
        if (gap > 0 && gap < 1600) {
          allPassages.push({
            id: `wall-front-${item.id}`,
            gapMm: gap,
            fromId: item.id,
            toId: 'wall-east',
            fromLabel: item.name,
            toLabel: 'East Wall',
            x1: rect.x2,
            y1: midY,
            x2: room.widthMm,
            y2: midY,
            orientation: 'horizontal',
          });
        }
      }
    }

    // Floated sofa rear aisle check (if pulled >= 180 mm off wall, must be >= 750 mm to walk behind)
    if (item.category === 'sofa') {
      const backGap = toIntMm(getBackWallGapMm(item, rect, room));
      if (backGap >= 180 && backGap < 1600) {
        if (rot === 0) {
          allPassages.push({
            id: `wall-back-${item.id}`,
            gapMm: backGap,
            fromId: item.id,
            toId: 'wall-north',
            fromLabel: item.name,
            toLabel: 'North Wall',
            x1: midX,
            y1: 0,
            x2: midX,
            y2: rect.y1,
            orientation: 'vertical',
          });
        } else if (rot === 180) {
          allPassages.push({
            id: `wall-back-${item.id}`,
            gapMm: backGap,
            fromId: item.id,
            toId: 'wall-south',
            fromLabel: item.name,
            toLabel: 'South Wall',
            x1: midX,
            y1: rect.y2,
            x2: midX,
            y2: room.depthMm,
            orientation: 'vertical',
          });
        } else if (rot === 270) {
          allPassages.push({
            id: `wall-back-${item.id}`,
            gapMm: backGap,
            fromId: item.id,
            toId: 'wall-west',
            fromLabel: item.name,
            toLabel: 'West Wall',
            x1: 0,
            y1: midY,
            x2: rect.x1,
            y2: midY,
            orientation: 'horizontal',
          });
        } else {
          allPassages.push({
            id: `wall-back-${item.id}`,
            gapMm: backGap,
            fromId: item.id,
            toId: 'wall-east',
            fromLabel: item.name,
            toLabel: 'East Wall',
            x1: rect.x2,
            y1: midY,
            x2: room.widthMm,
            y2: midY,
            orientation: 'horizontal',
          });
        }
      }
    }

    // Dining table all-around perimeter check (need >= 750 mm on all 4 sides to pull chairs & circulate)
    if (item.category === 'dining_table') {
      const sides: Array<{
        gap: number;
        label: string;
        id: string;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        orientation: 'horizontal' | 'vertical';
      }> = [
        { gap: rect.x1, label: 'West Wall', id: 'west', x1: 0, y1: midY, x2: rect.x1, y2: midY, orientation: 'horizontal' },
        { gap: room.widthMm - rect.x2, label: 'East Wall', id: 'east', x1: rect.x2, y1: midY, x2: room.widthMm, y2: midY, orientation: 'horizontal' },
        { gap: rect.y1, label: 'North Wall', id: 'north', x1: midX, y1: 0, x2: midX, y2: rect.y1, orientation: 'vertical' },
        { gap: room.depthMm - rect.y2, label: 'South Wall', id: 'south', x1: midX, y1: rect.y2, x2: midX, y2: room.depthMm, orientation: 'vertical' },
      ];
      for (const s of sides) {
        const g = toIntMm(s.gap);
        if (g > 0 && g < 1600) {
          allPassages.push({
            id: `dining-${item.id}-${s.id}`,
            gapMm: g,
            fromId: item.id,
            toId: `wall-${s.id}`,
            fromLabel: item.name,
            toLabel: s.label,
            x1: s.x1,
            y1: s.y1,
            x2: s.x2,
            y2: s.y2,
            orientation: s.orientation,
          });
        }
      }
    }
  }

  allPassages.sort((a, b) => a.gapMm - b.gapMm);
  const tightWalkways = allPassages.filter((p) => p.gapMm < MIN_WALKWAY_CLEARANCE_MM);
  const minWalkwayGapMm = allPassages.length > 0 ? allPassages[0].gapMm : null;

  return { allPassages, tightWalkways, minWalkwayGapMm };
}

/**
 * Run all pure deterministic spatial geometry checks on a Room:
 * 1. Solid furniture overlaps
 * 2. Out-of-bounds checks (outside [0, widthMm] × [0, depthMm])
 * 3. Door swing & archway clearance intrusions
 * 4. Unusable dead-sliver gaps behind wall-backed items (140–680 mm)
 * 5. Walkway clearance check (warns whenever any real walkway is under 750 mm)
 */
export function runRoomGeometryChecks(room: Room): GeometryCheckReport {
  const overlappingIds = new Set<string>();
  const overlapPairs: Array<[string, string]> = [];
  const outOfBoundsIds = new Set<string>();
  const doorBlockedIds = new Set<string>();
  const deadGapIds = new Set<string>();

  const openingZones = getOpeningClearanceRects(room);
  const solids = room.furniture.filter((f) => f.category !== 'rug');

  // Out-of-bounds applies to all furniture including rugs
  for (const item of room.furniture) {
    const rect = getFurnitureRectMm(item);
    if (isRectOutOfBounds(rect, room)) {
      outOfBoundsIds.add(item.id);
    }
  }

  // Pairwise solid overlap check
  for (let i = 0; i < solids.length; i++) {
    const rA = getFurnitureRectMm(solids[i]);
    for (let j = i + 1; j < solids.length; j++) {
      const rB = getFurnitureRectMm(solids[j]);
      if (doRectsOverlap(rA, rB, 0)) {
        overlappingIds.add(solids[i].id);
        overlappingIds.add(solids[j].id);
        overlapPairs.push([solids[i].id, solids[j].id]);
      }
    }

    // Door / archway swing intrusion
    for (const zone of openingZones) {
      if (doRectsOverlap(rA, zone, 0)) {
        doorBlockedIds.add(solids[i].id);
      }
    }

    // Unusable dead sliver behind wall-backed furniture (140 mm – 680 mm)
    if (WALL_BACKED_CATEGORIES.has(solids[i].category)) {
      const backGap = getBackWallGapMm(solids[i], rA, room);
      if (backGap > 140 && backGap < 680) {
        deadGapIds.add(solids[i].id);
      }
    }
  }

  const { tightWalkways, minWalkwayGapMm } = computeWalkwayGaps(room);
  const hasWalkwayWarning = tightWalkways.length > 0;

  const errorIds = new Set<string>([
    ...overlappingIds,
    ...outOfBoundsIds,
    ...doorBlockedIds,
  ]);

  const solidArea = solids.reduce((acc, f) => acc + f.widthMm * f.depthMm, 0);
  const roomArea = Math.max(1, room.widthMm * room.depthMm);
  const coveragePercent = Math.round((solidArea / roomArea) * 100);

  return {
    overlappingIds,
    overlapPairs,
    outOfBoundsIds,
    doorBlockedIds,
    deadGapIds,
    errorIds,
    tightWalkways,
    minWalkwayGapMm,
    hasWalkwayWarning,
    coveragePercent,
    isClear: errorIds.size === 0 && !hasWalkwayWarning && deadGapIds.size === 0,
  };
}
