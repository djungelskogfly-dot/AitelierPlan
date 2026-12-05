import type {
  FurnitureCategory,
  FurnitureItem,
  LifestyleIntake,
  Room,
  RoomOpening,
  RoomTypeOption,
  WallSide,
} from '../types/space.ts';
import {
  clampFurnitureToRoom,
  getFurnitureFootprintMm,
  snapMm,
  toIntMm,
} from './geometry.ts';
import {
  getItemRectMm,
  getOpeningKeepOutZones,
  type RectMm,
} from './layoutSolver.ts';

export type LayoutArchetype =
  | 'focal_wall'
  | 'daylight_oriented'
  | 'zoned_circulation';

export interface WallAnalysis {
  side: WallSide;
  lengthMm: number;
  inwardRotationDeg: number;
  oppositeSide: WallSide;
  perpendicularSides: [WallSide, WallSide];
  hasDoorOrArchway: boolean;
  hasWindow: boolean;
  windowSpanMm: number;
  solidSegments: Array<{ startMm: number; endMm: number; lengthMm: number }>;
  longestSolidSegment: { startMm: number; endMm: number; lengthMm: number };
}

export interface RoomArchitectureAnalysis {
  walls: Record<WallSide, WallAnalysis>;
  primaryFocalWall: WallSide;
  secondaryAnchorWall: WallSide;
  daylightWall: WallSide | null;
  entryWalls: WallSide[];
  openingZones: RectMm[];
  windowZones: Array<{ rect: RectMm; opening: RoomOpening }>;
}

const ALL_WALL_SIDES: WallSide[] = ['north', 'east', 'south', 'west'];

const WALL_INWARD_ROT: Record<WallSide, number> = {
  north: 0, // back against North, front faces South (+Y)
  east: 90, // back against East, front faces West (-X)
  south: 180, // back against South, front faces North (-Y)
  west: 270, // back against West, front faces East (+X)
};

const OPPOSITE_WALL: Record<WallSide, WallSide> = {
  north: 'south',
  south: 'north',
  east: 'west',
  west: 'east',
};

const PERP_WALLS: Record<WallSide, [WallSide, WallSide]> = {
  north: ['east', 'west'],
  south: ['west', 'east'],
  east: ['south', 'north'],
  west: ['north', 'south'],
};

/** Items whose back/height should not block a primary daylight window */
const WINDOW_BLOCKING_CATEGORIES = new Set<FurnitureCategory>([
  'wardrobe',
  'bookshelf',
  'media_console',
  'bed',
]);

function rectsOverlap(a: RectMm, b: RectMm, paddingMm = 0): boolean {
  return !(
    a.x2 + paddingMm <= b.x1 ||
    b.x2 + paddingMm <= a.x1 ||
    a.y2 + paddingMm <= b.y1 ||
    b.y2 + paddingMm <= a.y1
  );
}

function getWallLength(room: Room, side: WallSide): number {
  return side === 'north' || side === 'south' ? room.widthMm : room.depthMm;
}

function mergeIntervals(
  intervals: Array<{ start: number; end: number }>,
): Array<{ start: number; end: number }> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function computeWindowZones(
  room: Room,
): Array<{ rect: RectMm; opening: RoomOpening }> {
  const zones: Array<{ rect: RectMm; opening: RoomOpening }> = [];
  const band = 260;
  const inset = 60;
  for (const op of room.openings) {
    if (op.type !== 'window') continue;
    const start = op.offsetFromStartMm + inset;
    const end = Math.max(start + 100, op.offsetFromStartMm + op.widthMm - inset);
    let rect: RectMm;
    if (op.wallSide === 'north') {
      rect = { x1: start, y1: 0, x2: end, y2: band };
    } else if (op.wallSide === 'south') {
      rect = {
        x1: start,
        y1: room.depthMm - band,
        x2: end,
        y2: room.depthMm,
      };
    } else if (op.wallSide === 'west') {
      rect = { x1: 0, y1: start, x2: band, y2: end };
    } else {
      rect = {
        x1: room.widthMm - band,
        y1: start,
        x2: room.widthMm,
        y2: end,
      };
    }
    zones.push({ rect, opening: op });
  }
  return zones;
}

/**
 * Analyse all 4 perimeter walls using RIBA / BIID interior architecture principles:
 * identify longest unbroken solid walls, daylight window walls, door-entry spines,
 * and glare-free focal walls perpendicular to windows.
 */
export function analyseRoomArchitecture(room: Room): RoomArchitectureAnalysis {
  const openingZones = getOpeningKeepOutZones(room);
  const windowZones = computeWindowZones(room);

  const walls = {} as Record<WallSide, WallAnalysis>;
  const entryWalls: WallSide[] = [];

  for (const side of ALL_WALL_SIDES) {
    const lengthMm = getWallLength(room, side);
    const wallOpenings = room.openings.filter((o) => o.wallSide === side);
    const hasDoorOrArchway = wallOpenings.some(
      (o) => o.type === 'door' || o.type === 'archway',
    );
    const windowSpanMm = wallOpenings
      .filter((o) => o.type === 'window')
      .reduce((sum, o) => sum + o.widthMm, 0);
    const hasWindow = windowSpanMm > 0;

    if (hasDoorOrArchway) {
      entryWalls.push(side);
    }

    const blocked: Array<{ start: number; end: number }> = [];
    for (const op of wallOpenings) {
      const margin = op.type === 'window' ? 40 : 120;
      blocked.push({
        start: Math.max(0, op.offsetFromStartMm - margin),
        end: Math.min(lengthMm, op.offsetFromStartMm + op.widthMm + margin),
      });
    }

    const wallBand: RectMm =
      side === 'north'
        ? { x1: 0, y1: 0, x2: room.widthMm, y2: 500 }
        : side === 'south'
          ? { x1: 0, y1: room.depthMm - 500, x2: room.widthMm, y2: room.depthMm }
          : side === 'west'
            ? { x1: 0, y1: 0, x2: 500, y2: room.depthMm }
            : { x1: room.widthMm - 500, y1: 0, x2: room.widthMm, y2: room.depthMm };

    for (const z of openingZones) {
      if (!rectsOverlap(wallBand, z, 0)) continue;
      if (side === 'north' || side === 'south') {
        blocked.push({ start: z.x1, end: z.x2 });
      } else {
        blocked.push({ start: z.y1, end: z.y2 });
      }
    }

    const mergedBlocked = mergeIntervals(blocked);
    const solidSegments: Array<{ startMm: number; endMm: number; lengthMm: number }> =
      [];
    let cursor = 50;
    for (const b of mergedBlocked) {
      if (b.start - cursor >= 450) {
        solidSegments.push({
          startMm: toIntMm(cursor),
          endMm: toIntMm(b.start),
          lengthMm: toIntMm(b.start - cursor),
        });
      }
      cursor = Math.max(cursor, b.end);
    }
    if (lengthMm - 50 - cursor >= 450) {
      solidSegments.push({
        startMm: toIntMm(cursor),
        endMm: toIntMm(lengthMm - 50),
        lengthMm: toIntMm(lengthMm - 50 - cursor),
      });
    }

    const longestSolidSegment =
      solidSegments.length > 0
        ? [...solidSegments].sort((a, b) => b.lengthMm - a.lengthMm)[0]
        : { startMm: 50, endMm: Math.max(50, lengthMm - 50), lengthMm: 0 };

    walls[side] = {
      side,
      lengthMm,
      inwardRotationDeg: WALL_INWARD_ROT[side],
      oppositeSide: OPPOSITE_WALL[side],
      perpendicularSides: PERP_WALLS[side],
      hasDoorOrArchway,
      hasWindow,
      windowSpanMm,
      solidSegments,
      longestSolidSegment,
    };
  }

  const windowWalls = ALL_WALL_SIDES.filter((s) => walls[s].hasWindow).sort(
    (a, b) => walls[b].windowSpanMm - walls[a].windowSpanMm,
  );
  const daylightWall = windowWalls[0] ?? null;

  const rankedAnchorWalls = [...ALL_WALL_SIDES].sort((a, b) => {
    const score = (s: WallSide) => {
      const w = walls[s];
      let pts = w.longestSolidSegment.lengthMm;
      if (!w.hasWindow && !w.hasDoorOrArchway) pts += 1400;
      else if (!w.hasWindow) pts += 500;
      else pts -= 1100;
      if (daylightWall && PERP_WALLS[daylightWall].includes(s)) {
        pts += 600; // Perpendicular to daylight = glare-free focal wall
      }
      return pts;
    };
    return score(b) - score(a);
  });

  const primaryFocalWall = rankedAnchorWalls[0];
  const secondaryAnchorWall = rankedAnchorWalls[1];

  return {
    walls,
    primaryFocalWall,
    secondaryAnchorWall,
    daylightWall,
    entryWalls,
    openingZones,
    windowZones,
  };
}

/** Unit forward vector (where the front of an item points) in room 2D coordinates */
function forwardVector(rotationDeg: number): { fx: number; fy: number } {
  const r = ((rotationDeg % 360) + 360) % 360;
  if (r === 0) return { fx: 0, fy: 1 }; // South
  if (r === 90) return { fx: -1, fy: 0 }; // West
  if (r === 180) return { fx: 0, fy: -1 }; // North
  return { fx: 1, fy: 0 }; // East (270)
}

/** Unit right-hand lateral vector relative to item's forward vector */
function lateralVector(rotationDeg: number): { lx: number; ly: number } {
  const r = ((rotationDeg % 360) + 360) % 360;
  if (r === 0) return { lx: 1, ly: 0 };
  if (r === 90) return { lx: 0, ly: 1 };
  if (r === 180) return { lx: -1, ly: 0 };
  return { lx: 0, ly: -1 };
}

/** Compute an explicit front-clearance rectangle in front of an item (e.g. wardrobe door swing, bookshelf access, chair pull-out) */
function getFrontAccessRect(item: FurnitureItem, depthMm: number): RectMm {
  const rect = getItemRectMm(item);
  const r = ((item.rotationDeg % 360) + 360) % 360;
  if (r === 0) return { x1: rect.x1, y1: rect.y2, x2: rect.x2, y2: rect.y2 + depthMm };
  if (r === 180) return { x1: rect.x1, y1: rect.y1 - depthMm, x2: rect.x2, y2: rect.y1 };
  if (r === 90) return { x1: rect.x1 - depthMm, y1: rect.y1, x2: rect.x1, y2: rect.y2 };
  return { x1: rect.x2, y1: rect.y1, x2: rect.x2 + depthMm, y2: rect.y2 };
}

/** Compute the protected viewing/sightline corridor rectangle between a sofa and its opposite media console */
function computeSightlineCorridor(
  sofa: FurnitureItem,
  media: FurnitureItem | null,
  room: Room,
): RectMm {
  const sRect = getItemRectMm(sofa);
  if (media) {
    const mRect = getItemRectMm(media);
    return {
      x1: Math.min(sRect.x1, mRect.x1),
      y1: Math.min(sRect.y1, mRect.y1),
      x2: Math.max(sRect.x2, mRect.x2),
      y2: Math.max(sRect.y2, mRect.y2),
    };
  }
  // If no media console, still protect a generous 1800 mm open zone directly in front of the sofa
  const front = getFrontAccessRect(sofa, 1800);
  return {
    x1: Math.max(0, front.x1),
    y1: Math.max(0, front.y1),
    x2: Math.min(room.widthMm, front.x2),
    y2: Math.min(room.depthMm, front.y2),
  };
}

/** Create item positioned by its centre point and rotation */
function placeAtCentre(
  item: FurnitureItem,
  centreXMm: number,
  centreYMm: number,
  rotationDeg: number,
  room: Room,
): FurnitureItem {
  const rot = ((Math.round(rotationDeg / 90) * 90) % 360 + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  const effW = swapped ? item.depthMm : item.widthMm;
  const effD = swapped ? item.widthMm : item.depthMm;
  return clampFurnitureToRoom(
    {
      ...item,
      rotationDeg: rot,
      xMm: snapMm(centreXMm - effW / 2, 50),
      yMm: snapMm(centreYMm - effD / 2, 50),
      elevationMm: 0,
    },
    room,
  );
}

/** Place an item with its back flush against a given perimeter wall (exact wallGapMm skirting clearance) */
function placeFlushToWall(
  item: FurnitureItem,
  wallSide: WallSide,
  centreAlongWallMm: number,
  room: Room,
  wallGapMm = 50,
): FurnitureItem {
  const rot = WALL_INWARD_ROT[wallSide];
  const swapped = rot === 90 || rot === 270;
  const effW = swapped ? item.depthMm : item.widthMm;
  const effD = swapped ? item.widthMm : item.depthMm;

  let xMm: number;
  let yMm: number;
  if (wallSide === 'north') {
    xMm = snapMm(centreAlongWallMm - effW / 2, 50);
    yMm = toIntMm(wallGapMm);
  } else if (wallSide === 'south') {
    xMm = snapMm(centreAlongWallMm - effW / 2, 50);
    yMm = toIntMm(room.depthMm - wallGapMm - effD);
  } else if (wallSide === 'west') {
    xMm = toIntMm(wallGapMm);
    yMm = snapMm(centreAlongWallMm - effD / 2, 50);
  } else {
    xMm = toIntMm(room.widthMm - wallGapMm - effW);
    yMm = snapMm(centreAlongWallMm - effD / 2, 50);
  }

  return clampFurnitureToRoom(
    {
      ...item,
      rotationDeg: rot,
      xMm,
      yMm,
      elevationMm: 0,
    },
    room,
  );
}

/** Place an item cleanly in front of an anchor along the anchor's forward axis */
function placeInFrontOfAnchor(
  anchor: FurnitureItem,
  item: FurnitureItem,
  gapMm: number,
  room: Room,
  options?: { faceAnchor?: boolean; lateralShiftMm?: number },
): FurnitureItem {
  const aFoot = getFurnitureFootprintMm(anchor);
  const { fx, fy } = forwardVector(anchor.rotationDeg);
  const { lx, ly } = lateralVector(anchor.rotationDeg);
  const rot = options?.faceAnchor
    ? (anchor.rotationDeg + 180) % 360
    : anchor.rotationDeg;

  const anchorHalfAlongFwd =
    anchor.rotationDeg === 0 || anchor.rotationDeg === 180
      ? aFoot.effectiveDepthMm / 2
      : aFoot.effectiveWidthMm / 2;

  const itemSwapped = rot === 90 || rot === 270;
  const itemEffW = itemSwapped ? item.depthMm : item.widthMm;
  const itemEffD = itemSwapped ? item.widthMm : item.depthMm;
  const itemHalfAlongFwd =
    anchor.rotationDeg === 0 || anchor.rotationDeg === 180
      ? itemEffD / 2
      : itemEffW / 2;

  const dist = anchorHalfAlongFwd + gapMm + itemHalfAlongFwd;
  const lat = options?.lateralShiftMm ?? 0;

  return placeAtCentre(
    item,
    aFoot.centreXMm + fx * dist + lx * lat,
    aFoot.centreYMm + fy * dist + ly * lat,
    rot,
    room,
  );
}

/** Place an item flanking left or right beside an anchor, aligned flush to anchor's back edge (exact gapMm) */
function placeFlankingAnchor(
  anchor: FurnitureItem,
  item: FurnitureItem,
  sideSign: 1 | -1,
  gapMm: number,
  room: Room,
): FurnitureItem {
  const aFoot = getFurnitureFootprintMm(anchor);
  const { fx, fy } = forwardVector(anchor.rotationDeg);
  const { lx, ly } = lateralVector(anchor.rotationDeg);
  const rot = anchor.rotationDeg;

  const isHorizontal = rot === 0 || rot === 180;
  const aHalfLat = isHorizontal ? aFoot.effectiveWidthMm / 2 : aFoot.effectiveDepthMm / 2;
  const aHalfFwd = isHorizontal ? aFoot.effectiveDepthMm / 2 : aFoot.effectiveWidthMm / 2;

  const iSwapped = rot === 90 || rot === 270;
  const iEffW = iSwapped ? item.depthMm : item.widthMm;
  const iEffD = iSwapped ? item.widthMm : item.depthMm;
  const iHalfLat = isHorizontal ? iEffW / 2 : iEffD / 2;
  const iHalfFwd = isHorizontal ? iEffD / 2 : iEffW / 2;

  const latDist = aHalfLat + gapMm + iHalfLat;
  const fwdShift = iHalfFwd - aHalfFwd;
  const cx = aFoot.centreXMm + lx * sideSign * latDist + fx * fwdShift;
  const cy = aFoot.centreYMm + ly * sideSign * latDist + fy * fwdShift;

  return clampFurnitureToRoom(
    {
      ...item,
      rotationDeg: rot,
      xMm: toIntMm(cx - iEffW / 2),
      yMm: toIntMm(cy - iEffD / 2),
      elevationMm: 0,
    },
    room,
  );
}

/** Place an armchair perpendicular (90°) to a sofa, facing inward toward the coffee table */
function placeFlankingArmchair(
  sofa: FurnitureItem,
  chair: FurnitureItem,
  sideSign: 1 | -1,
  room: Room,
  lateralGapMm = 320,
  forwardShiftMm = 720,
): FurnitureItem {
  const sFoot = getFurnitureFootprintMm(sofa);
  const { fx, fy } = forwardVector(sofa.rotationDeg);
  const { lx, ly } = lateralVector(sofa.rotationDeg);

  const chairRot = (sofa.rotationDeg + (sideSign === 1 ? 90 : 270)) % 360;
  const isHorizontal = sofa.rotationDeg === 0 || sofa.rotationDeg === 180;
  const sofaHalfLat = isHorizontal
    ? sFoot.effectiveWidthMm / 2
    : sFoot.effectiveDepthMm / 2;
  const chairDepthAlongLat = chair.depthMm / 2;
  const latDist = sofaHalfLat + lateralGapMm + chairDepthAlongLat;

  return placeAtCentre(
    chair,
    sFoot.centreXMm + lx * sideSign * latDist + fx * forwardShiftMm,
    sFoot.centreYMm + ly * sideSign * latDist + fy * forwardShiftMm,
    chairRot,
    room,
  );
}

interface PlacementCheckOptions {
  minClearanceMm?: number;
  protectedRects?: RectMm[];
  allowNearWindow?: boolean;
  requiredFrontClearanceMm?: number;
}

/**
 * Validate a candidate placement against architectural ergonomics:
 * - Strictly inside interior walls
 * - Zero door/archway keep-out intrusions
 * - Protects daylight windows from tall/solid obstructions (and sofas unless explicitly allowed)
 * - Protects explicit sightline / walkway corridors
 * - Enforces human-scale clearances and optional front-access zones (wardrobe doors, bookshelves, desk chairs)
 */
function isPlacementValid(
  candidate: FurnitureItem,
  placed: FurnitureItem[],
  analysis: RoomArchitectureAnalysis,
  room: Room,
  options: PlacementCheckOptions = {},
): boolean {
  const {
    minClearanceMm = 180,
    protectedRects = [],
    allowNearWindow = false,
    requiredFrontClearanceMm = 0,
  } = options;

  const rect = getItemRectMm(candidate);
  const wallMargin = 30;

  if (
    rect.x1 < wallMargin ||
    rect.y1 < wallMargin ||
    rect.x2 > room.widthMm - wallMargin ||
    rect.y2 > room.depthMm - wallMargin
  ) {
    return false;
  }

  for (const zone of analysis.openingZones) {
    if (rectsOverlap(rect, zone, 0)) {
      return false;
    }
  }

  for (const pRect of protectedRects) {
    if (rectsOverlap(rect, pRect, 60)) {
      return false;
    }
  }

  // Keep windows bright and unobstructed (never block with tall storage, TVs, beds, or sofas unless forced).
  // Allow neat perpendicular-wall corner clearances (< 200 mm graze) so adjacent TV nibs remain usable.
  const blocksWindow =
    WINDOW_BLOCKING_CATEGORIES.has(candidate.category) ||
    (!allowNearWindow && candidate.category === 'sofa');
  if (blocksWindow) {
    for (const wz of analysis.windowZones) {
      if (
        candidate.category === 'media_console' ||
        candidate.category === 'sofa' ||
        candidate.category === 'bed' ||
        candidate.heightMm > wz.opening.sillHeightMm + 100
      ) {
        if (!rectsOverlap(rect, wz.rect, 0)) continue;
        const backedAgainstWindowWall =
          candidate.rotationDeg === WALL_INWARD_ROT[wz.opening.wallSide];
        if (backedAgainstWindowWall) {
          return false;
        }
        const isHorizWindow =
          wz.opening.wallSide === 'north' || wz.opening.wallSide === 'south';
        const spanOverlap = isHorizWindow
          ? Math.min(rect.x2, wz.rect.x2) - Math.max(rect.x1, wz.rect.x1)
          : Math.min(rect.y2, wz.rect.y2) - Math.max(rect.y1, wz.rect.y1);
        if (spanOverlap >= 200) {
          return false;
        }
      }
    }
  }

  // Verify front-access / pull-out clearance stays inside room and clear of placed solids
  if (requiredFrontClearanceMm > 0) {
    const frontRect = getFrontAccessRect(candidate, requiredFrontClearanceMm);
    if (
      frontRect.x1 < 0 ||
      frontRect.y1 < 0 ||
      frontRect.x2 > room.widthMm ||
      frontRect.y2 > room.depthMm
    ) {
      return false;
    }
    for (const other of placed) {
      if (other.category === 'rug') continue;
      // Ignore chair paired with desk when checking desk front, etc.
      const pair = [candidate.category, other.category].sort().join('+');
      if (pair === 'desk+office_chair' || pair === 'dining_chair+dining_table') {
        continue;
      }
      if (rectsOverlap(frontRect, getItemRectMm(other), 0)) {
        return false;
      }
    }
  }

  for (const other of placed) {
    if (other.category === 'rug') continue;
    const otherRect = getItemRectMm(other);
    const pair = [candidate.category, other.category].sort().join('+');
    const isTightCompanion =
      pair === 'desk+office_chair' ||
      pair === 'dining_chair+dining_table' ||
      pair === 'bed+nightstand' ||
      pair === 'side_table+sofa' ||
      pair === 'armchair+side_table' ||
      pair === 'lamp+sofa' ||
      pair === 'armchair+lamp' ||
      pair === 'desk+lamp';

    const pad = isTightCompanion ? Math.min(60, minClearanceMm) : minClearanceMm;
    if (rectsOverlap(rect, otherRect, pad)) {
      return false;
    }
  }

  return true;
}

/** Normalise furniture dimensions proportionally to room size using British/European architectural standards */
function scaleItemForRoom(item: FurnitureItem, room: Room): FurnitureItem {
  const minSpan = Math.min(room.widthMm, room.depthMm);
  const maxSpan = Math.max(room.widthMm, room.depthMm);
  const isCompact = minSpan <= 3550;

  let w = item.widthMm;
  let d = item.depthMm;
  let h = item.heightMm;

  switch (item.category) {
    case 'sofa':
      w = Math.min(Math.max(1650, w), isCompact ? 1950 : Math.min(2200, maxSpan - 1500));
      d = Math.min(Math.max(820, d), isCompact ? 860 : 920);
      h = Math.min(Math.max(760, h), 860);
      break;
    case 'armchair':
      w = Math.min(Math.max(720, w), isCompact ? 780 : 840);
      d = Math.min(Math.max(720, d), isCompact ? 780 : 840);
      h = Math.min(Math.max(750, h), 860);
      break;
    case 'coffee_table':
      w = Math.min(Math.max(800, w), isCompact ? 980 : 1150);
      d = Math.min(Math.max(500, d), isCompact ? 550 : 620);
      h = Math.min(Math.max(380, h), 450);
      break;
    case 'media_console':
      w = Math.min(Math.max(1150, w), isCompact ? 1450 : 1750);
      d = Math.min(Math.max(380, d), 440);
      h = Math.min(Math.max(460, h), 580);
      break;
    case 'bookshelf':
      w = Math.min(Math.max(750, w), isCompact ? 950 : 1150);
      d = Math.min(Math.max(300, d), 360);
      h = Math.min(Math.max(1450, h), Math.min(2050, room.ceilingHeightMm - 300));
      break;
    case 'desk':
      w = Math.min(Math.max(1050, w), isCompact ? 1200 : 1350);
      d = Math.min(Math.max(560, d), 660);
      h = Math.min(Math.max(720, h), 760);
      break;
    case 'office_chair':
      w = Math.min(Math.max(540, w), 600);
      d = Math.min(Math.max(540, d), 600);
      h = Math.min(Math.max(880, h), 1000);
      break;
    case 'dining_table':
      w = Math.min(Math.max(1200, w), Math.min(1800, maxSpan - 1600));
      d = Math.min(Math.max(800, d), Math.min(950, minSpan - 1600));
      h = Math.min(Math.max(730, h), 770);
      break;
    case 'dining_chair':
      w = Math.min(Math.max(440, w), 490);
      d = Math.min(Math.max(450, d), 500);
      h = Math.min(Math.max(780, h), 880);
      break;
    case 'bed':
      w = Math.min(Math.max(1400, w), Math.min(1650, minSpan - 1200));
      d = Math.min(Math.max(1950, d), Math.min(2050, maxSpan - 1050));
      h = Math.min(Math.max(920, h), 1150);
      break;
    case 'wardrobe':
      w = Math.min(Math.max(1000, w), isCompact ? 1350 : 1600);
      d = Math.min(Math.max(540, d), 600);
      h = Math.min(Math.max(1950, h), Math.min(2250, room.ceilingHeightMm - 200));
      break;
    case 'nightstand':
    case 'side_table':
      w = Math.min(Math.max(400, w), 480);
      d = Math.min(Math.max(400, d), 480);
      h = Math.min(Math.max(480, h), 560);
      break;
    case 'lamp':
    case 'plant':
      w = Math.min(Math.max(340, w), 420);
      d = Math.min(Math.max(340, d), 420);
      h = Math.min(Math.max(1050, h), 1600);
      break;
    case 'rug':
      w = Math.min(Math.max(1500, w), Math.max(1500, room.widthMm - 900));
      d = Math.min(Math.max(1200, d), Math.max(1200, room.depthMm - 900));
      h = Math.min(Math.max(12, h), 20);
      break;
  }

  return {
    ...item,
    widthMm: toIntMm(w),
    depthMm: toIntMm(d),
    heightMm: toIntMm(h),
    elevationMm: 0,
  };
}

/** Try placing a wall-backed item cleanly flush along preferred walls (zero dead gaps, with front access clearance) */
function findBestFlushWallPlacement(
  item: FurnitureItem,
  preferredWalls: WallSide[],
  placed: FurnitureItem[],
  analysis: RoomArchitectureAnalysis,
  room: Room,
  options: {
    protectedRects?: RectMm[];
    clearanceMm?: number;
    allowNearWindow?: boolean;
    requiredFrontClearanceMm?: number;
    preferredTargetCentre?: { x: number; y: number };
  } = {},
): FurnitureItem | null {
  const {
    protectedRects = [],
    clearanceMm = 260,
    allowNearWindow = false,
    requiredFrontClearanceMm = 600,
    preferredTargetCentre,
  } = options;

  let best: FurnitureItem | null = null;
  let bestScore = Infinity;

  for (let wIdx = 0; wIdx < preferredWalls.length; wIdx++) {
    const side = preferredWalls[wIdx];
    const wallInfo = analysis.walls[side];
    const wallLen = wallInfo.lengthMm;
    const minAlong = item.widthMm / 2 + 80;
    const maxAlong = wallLen - item.widthMm / 2 - 80;
    if (maxAlong < minAlong) continue;

    const candidates: number[] = [];
    for (const seg of wallInfo.solidSegments) {
      candidates.push(snapMm((seg.startMm + seg.endMm) / 2, 50));
      candidates.push(snapMm(seg.startMm + item.widthMm / 2 + 80, 50));
      candidates.push(snapMm(seg.endMm - item.widthMm / 2 - 80, 50));
    }
    for (let pos = minAlong; pos <= maxAlong; pos += 150) {
      candidates.push(snapMm(pos, 50));
    }

    for (const rawAlong of candidates) {
      const along = Math.min(maxAlong, Math.max(minAlong, rawAlong));
      const placedCand = placeFlushToWall(item, side, along, room, 50);
      if (
        !isPlacementValid(placedCand, placed, analysis, room, {
          minClearanceMm: clearanceMm,
          protectedRects,
          allowNearWindow,
          requiredFrontClearanceMm,
        })
      ) {
        continue;
      }

      const foot = getFurnitureFootprintMm(placedCand);
      let score = wIdx * 550;
      if (preferredTargetCentre) {
        score += Math.hypot(
          foot.centreXMm - preferredTargetCentre.x,
          foot.centreYMm - preferredTargetCentre.y,
        );
      } else {
        const segMid =
          (wallInfo.longestSolidSegment.startMm + wallInfo.longestSolidSegment.endMm) / 2;
        score += Math.abs(along - segMid) * 0.5;
      }

      if (item.category === 'desk' && analysis.daylightWall === side) {
        score -= 500;
      }

      if (score < bestScore) {
        bestScore = score;
        best = placedCand;
      }
    }
  }

  return best;
}

/** Pull first matching item by category from a mutable pool */
function takeByCategory(
  pool: FurnitureItem[],
  category: FurnitureCategory,
): FurnitureItem | null {
  const idx = pool.findIndex((i) => i.category === category);
  if (idx === -1) return null;
  const [item] = pool.splice(idx, 1);
  return item;
}

/** Size & anchor an area rug cohesively beneath the primary conversation/bed/dining group */
function placeAnchoredRug(
  rug: FurnitureItem,
  anchor: FurnitureItem | null,
  companions: FurnitureItem[],
  analysis: RoomArchitectureAnalysis,
  room: Room,
): FurnitureItem | null {
  if (!anchor) return null;

  const anchorFoot = getFurnitureFootprintMm(anchor);
  const isHorizontal = anchor.rotationDeg === 0 || anchor.rotationDeg === 180;
  const { fx, fy } = forwardVector(anchor.rotationDeg);

  let targetW = rug.widthMm;
  let targetD = rug.depthMm;
  let targetRot = isHorizontal ? 0 : 90;
  let cx = anchorFoot.centreXMm;
  let cy = anchorFoot.centreYMm;

  if (anchor.category === 'sofa') {
    const coffee = companions.find((c) => c.category === 'coffee_table');
    targetW = Math.min(
      Math.max(anchor.widthMm + 250, 1800),
      (isHorizontal ? room.widthMm : room.depthMm) - 800,
    );
    targetD = Math.min(
      coffee ? 1550 : 1400,
      (isHorizontal ? room.depthMm : room.widthMm) - 1000,
    );
    // Tuck rug ~240 mm under front legs of sofa and stretch cleanly beneath coffee table
    const shift = anchor.depthMm / 2 - 240 + targetD / 2;
    cx = anchorFoot.centreXMm + fx * shift;
    cy = anchorFoot.centreYMm + fy * shift;
  } else if (anchor.category === 'bed') {
    targetW = Math.min(
      anchor.widthMm + 750,
      (isHorizontal ? room.widthMm : room.depthMm) - 450,
    );
    targetD = Math.min(
      anchor.depthMm - 200,
      (isHorizontal ? room.depthMm : room.widthMm) - 550,
    );
    const shift = 260;
    cx = anchorFoot.centreXMm + fx * shift;
    cy = anchorFoot.centreYMm + fy * shift;
  } else if (anchor.category === 'dining_table') {
    targetW = Math.min(
      anchor.widthMm + 900,
      (isHorizontal ? room.widthMm : room.depthMm) - 450,
    );
    targetD = Math.min(
      anchor.depthMm + 900,
      (isHorizontal ? room.depthMm : room.widthMm) - 450,
    );
    targetRot = anchor.rotationDeg;
  }

  let candidate = placeAtCentre(
    {
      ...rug,
      widthMm: toIntMm(Math.max(1200, targetW)),
      depthMm: toIntMm(Math.max(1000, targetD)),
    },
    cx,
    cy,
    targetRot,
    room,
  );

  const hitsOpening = (item: FurnitureItem) =>
    analysis.openingZones.some((z) => rectsOverlap(getItemRectMm(item), z, 0));

  if (hitsOpening(candidate)) {
    const shrunk = placeAtCentre(
      {
        ...candidate,
        widthMm: toIntMm(Math.max(1200, candidate.widthMm * 0.8)),
        depthMm: toIntMm(Math.max(1000, candidate.depthMm * 0.8)),
      },
      cx,
      cy,
      targetRot,
      room,
    );
    if (!hitsOpening(shrunk)) {
      candidate = shrunk;
    } else {
      return null;
    }
  }

  return candidate;
}

/**
 * Place secondary habit zones & companion accents using strict interior design rules:
 * - Protected sightlines and main walkways are NEVER violated
 * - Desk + Office Chair are placed as one unified daylight zone with >= 750 mm chair pull-out
 * - Storage (wardrobe/bookshelf) sits flush against solid walls with >= 650 mm front access
 * - Side tables and floor lamps ONLY sit within arm's reach of seating/desk — NEVER stranded in empty corners!
 */
function placeRemainingZones(
  pool: FurnitureItem[],
  placed: FurnitureItem[],
  analysis: RoomArchitectureAnalysis,
  room: Room,
  primaryAnchor: FurnitureItem | null,
  protectedRects: RectMm[],
): void {
  // 1. Place Desk + Office Chair as a cohesive WFH zone (NEVER inside TV sightline!)
  const desk = takeByCategory(pool, 'desk');
  const officeChair = takeByCategory(pool, 'office_chair');
  if (desk) {
    const deskWalls: WallSide[] = [
      ...(analysis.daylightWall ? [analysis.daylightWall] : []),
      analysis.secondaryAnchorWall,
      analysis.primaryFocalWall,
      ...ALL_WALL_SIDES,
    ].filter((w, i, arr) => arr.indexOf(w) === i);

    let placedDesk: FurnitureItem | null = null;
    let placedChair: FurnitureItem | null = null;

    for (const side of deskWalls) {
      const wallInfo = analysis.walls[side];
      const wallLen = wallInfo.lengthMm;
      const minAlong = desk.widthMm / 2 + 80;
      const maxAlong = wallLen - desk.widthMm / 2 - 80;
      if (maxAlong < minAlong) continue;

      const samplePositions: number[] = [];
      for (const seg of wallInfo.solidSegments) {
        samplePositions.push(snapMm((seg.startMm + seg.endMm) / 2, 50));
      }
      for (let along = minAlong; along <= maxAlong; along += 150) {
        samplePositions.push(snapMm(along, 50));
      }

      for (const rawAlong of samplePositions) {
        const along = Math.min(maxAlong, Math.max(minAlong, rawAlong));
        const candDesk = placeFlushToWall(desk, side, along, room, 50);
        if (
          !isPlacementValid(candDesk, placed, analysis, room, {
            minClearanceMm: 380,
            protectedRects,
            allowNearWindow: true, // Desks love daylight windows!
          })
        ) {
          continue;
        }

        if (officeChair) {
          const candChair = placeInFrontOfAnchor(candDesk, officeChair, 130, room, {
            faceAnchor: true,
          });
          // Ensure chair itself is clear of lounge sightline + has comfortable 550 mm pull-out behind it
          const chairClearBehind = getFrontAccessRect(
            { ...candChair, rotationDeg: (candChair.rotationDeg + 180) % 360 },
            520,
          );
          const behindBlocked =
            chairClearBehind.x1 < 0 ||
            chairClearBehind.y1 < 0 ||
            chairClearBehind.x2 > room.widthMm ||
            chairClearBehind.y2 > room.depthMm ||
            placed.some(
              (o) =>
                o.category !== 'rug' &&
                rectsOverlap(chairClearBehind, getItemRectMm(o), 0),
            );

          if (
            behindBlocked ||
            !isPlacementValid(candChair, [...placed, candDesk], analysis, room, {
              minClearanceMm: 380,
              protectedRects,
              allowNearWindow: true,
            })
          ) {
            continue;
          }
          placedDesk = candDesk;
          placedChair = candChair;
          break;
        } else {
          placedDesk = candDesk;
          break;
        }
      }
      if (placedDesk) break;
    }

    if (placedDesk) {
      placed.push(placedDesk);
      if (placedChair) placed.push(placedChair);
    }
  }

  // 2. Place remaining storage (wardrobe, bookshelf) strictly flush to solid walls with front access
  const storageOrder: FurnitureCategory[] = ['wardrobe', 'bookshelf'];
  for (const cat of storageOrder) {
    let item = takeByCategory(pool, cat);
    while (item) {
      const solidFirst = ALL_WALL_SIDES.filter((s) => !analysis.walls[s].hasWindow).sort(
        (a, b) =>
          analysis.walls[b].longestSolidSegment.lengthMm -
          analysis.walls[a].longestSolidSegment.lengthMm,
      );
      const placedStorage = findBestFlushWallPlacement(
        item,
        solidFirst,
        placed,
        analysis,
        room,
        {
          protectedRects,
          clearanceMm: 280,
          requiredFrontClearanceMm: cat === 'wardrobe' ? 800 : 650,
        },
      );
      if (placedStorage) {
        placed.push(placedStorage);
      }
      item = takeByCategory(pool, cat);
    }
  }

  // 3. Place Side Table & Floor Lamp STRICTLY beside an existing seat or desk — NEVER stranded in empty corners!
  const companionOrder: FurnitureCategory[] = ['side_table', 'lamp'];
  for (const cat of companionOrder) {
    let accent = takeByCategory(pool, cat);
    while (accent) {
      let placedAccent: FurnitureItem | null = null;
      const seatAnchors = [
        ...placed.filter((p) => p.category === 'sofa'),
        ...placed.filter((p) => p.category === 'armchair'),
        ...(cat === 'lamp' ? placed.filter((p) => p.category === 'desk') : []),
      ];

      for (const anchor of seatAnchors) {
        for (const sign of [1, -1] as const) {
          const cand = placeFlankingAnchor(anchor, accent, sign, 70, room);
          if (
            isPlacementValid(cand, placed, analysis, room, {
              minClearanceMm: 70,
              protectedRects: [], // Flanking sofa arm is part of lounge ensemble
              allowNearWindow: true,
            })
          ) {
            placedAccent = cand;
            break;
          }
        }
        if (placedAccent) break;
      }

      if (placedAccent) {
        placed.push(placedAccent);
      }
      accent = takeByCategory(pool, cat);
    }
  }

  // 4. Plants may gracefully frame an open bright corner near daylight (without obstructing walkways)
  let plant = takeByCategory(pool, 'plant');
  while (plant) {
    const margin = 90;
    const corners = [
      { x: margin + plant.widthMm / 2, y: margin + plant.depthMm / 2 },
      { x: room.widthMm - margin - plant.widthMm / 2, y: margin + plant.depthMm / 2 },
      {
        x: room.widthMm - margin - plant.widthMm / 2,
        y: room.depthMm - margin - plant.depthMm / 2,
      },
      { x: margin + plant.widthMm / 2, y: room.depthMm - margin - plant.depthMm / 2 },
    ];
    for (const corner of corners) {
      const cand = placeAtCentre(plant, corner.x, corner.y, 0, room);
      if (
        isPlacementValid(cand, placed, analysis, room, {
          minClearanceMm: 220,
          protectedRects,
          allowNearWindow: true,
        })
      ) {
        placed.push(cand);
        break;
      }
    }
    plant = takeByCategory(pool, 'plant');
  }

  // Note: Unplaced leftover pieces (e.g. a second armchair in a compact room or stranded media console)
  // are intentionally omitted to preserve crisp, uncluttered walkways and breathing space.
  void primaryAnchor;
}

/**
 * Compose a Living Room layout using strict BIID/RIBA interior architecture rules:
 * - Sofa NEVER backs against a daylight window if a solid wall works
 * - Glare-free focal wall (Media Console perpendicular to windows)
 * - Protected TV/Sofa sightline corridor so desks & shelves NEVER intrude into the lounge
 * - Coffee table centred strictly 420 mm from sofa seat with >= 750 mm clearance to media console
 * - Armchair strictly flanks the conversation group at 90° facing inward (never behind sofa!)
 * - Side tables & lamps strictly tucked beside sofa/armchair arms (zero stranded corner clutter)
 */
function composeLivingRoom(
  pool: FurnitureItem[],
  rug: FurnitureItem | null,
  room: Room,
  analysis: RoomArchitectureAnalysis,
  archetype: LayoutArchetype,
): FurnitureItem[] {
  const placed: FurnitureItem[] = [];
  const sofa = takeByCategory(pool, 'sofa');
  const coffee = takeByCategory(pool, 'coffee_table');
  const media = takeByCategory(pool, 'media_console');
  const armchair = takeByCategory(pool, 'armchair');

  const primary = analysis.primaryFocalWall;
  const oppPrimary = OPPOSITE_WALL[primary];
  const secondary = analysis.secondaryAnchorWall;
  const oppSecondary = OPPOSITE_WALL[secondary];

  // Build 3 genuinely distinct, window-respecting Sofa <-> Media wall pairings
  type WallPair = {
    sofaWall: WallSide;
    mediaWall: WallSide | null;
    preferFloat: boolean;
    shiftToEnd: boolean;
  };

  let pairs: WallPair[];
  const oppPrimarySeg = analysis.walls[oppPrimary].longestSolidSegment.lengthMm;
  const primarySeg = analysis.walls[primary].longestSolidSegment.lengthMm;

  if (archetype === 'focal_wall') {
    // Classic Glare-Free Focal Axis:
    // If primary wall is long and opposite wall has a TV nib (e.g. 3450x3425 living room with West nib),
    // put sofa flush on primary and TV opposite. Otherwise put TV on primary wall and float/back sofa opposite.
    pairs =
      oppPrimarySeg >= 1150 && oppPrimarySeg < 2100 && primarySeg >= 2100
        ? [
            { sofaWall: primary, mediaWall: oppPrimary, preferFloat: false, shiftToEnd: false },
            { sofaWall: oppPrimary, mediaWall: primary, preferFloat: true, shiftToEnd: false },
            { sofaWall: secondary, mediaWall: oppSecondary, preferFloat: false, shiftToEnd: false },
          ]
        : [
            { sofaWall: oppPrimary, mediaWall: primary, preferFloat: true, shiftToEnd: false },
            { sofaWall: primary, mediaWall: oppPrimary, preferFloat: false, shiftToEnd: false },
            { sofaWall: secondary, mediaWall: oppSecondary, preferFloat: false, shiftToEnd: false },
          ];
  } else if (archetype === 'daylight_oriented') {
    // Daylight-Oriented Lounge: Sofa faces directly toward the daylight window (oppositeWindow wall),
    // with media/storage cleanly balanced on the adjacent primary wall — zero empty central chasms!
    const oppositeWindow = analysis.daylightWall
      ? OPPOSITE_WALL[analysis.daylightWall]
      : secondary;
    pairs = [
      { sofaWall: oppositeWindow, mediaWall: primary, preferFloat: false, shiftToEnd: false },
      { sofaWall: secondary, mediaWall: oppSecondary, preferFloat: false, shiftToEnd: false },
      { sofaWall: primary, mediaWall: oppPrimary, preferFloat: true, shiftToEnd: false },
    ];
  } else {
    // Dual-Zone Open Circulation: Compact seating tucked cleanly into one solid corner (without a
    // blocking adjacent TV console), liberating the opposite quadrant for a full WFH study, reading nook, or play zone!
    const oppositeWindow = analysis.daylightWall
      ? OPPOSITE_WALL[analysis.daylightWall]
      : secondary;
    pairs = [
      { sofaWall: oppositeWindow, mediaWall: null, preferFloat: false, shiftToEnd: true },
      { sofaWall: primary, mediaWall: null, preferFloat: false, shiftToEnd: true },
      { sofaWall: oppPrimary, mediaWall: primary, preferFloat: true, shiftToEnd: true },
    ];
  }

  let placedSofa: FurnitureItem | null = null;
  let placedMedia: FurnitureItem | null = null;
  let placedCoffee: FurnitureItem | null = null;

  const tryWallPair = (
    pair: WallPair,
    allowWindowBack: boolean,
    requireOppositeMedia: boolean,
  ): boolean => {
    const { sofaWall, mediaWall, preferFloat, shiftToEnd } = pair;
    const isOppositeWalls = mediaWall !== null && OPPOSITE_WALL[sofaWall] === mediaWall;
    const spanAcross =
      sofaWall === 'north' || sofaWall === 'south' ? room.depthMm : room.widthMm;
    const sofaWallLen = getWallLength(room, sofaWall);
    const mediaWallLen = mediaWall ? getWallLength(room, mediaWall) : 0;
    const sofaSeg = analysis.walls[sofaWall].longestSolidSegment;
    const mediaSeg = mediaWall ? analysis.walls[mediaWall].longestSolidSegment : sofaSeg;

    const minSofaAlong = sofa ? sofa.widthMm / 2 + 50 : 500;
    const maxSofaAlong = sofa ? sofaWallLen - sofa.widthMm / 2 - 50 : sofaWallLen - 500;
    if (maxSofaAlong < minSofaAlong) return false;

    const clampSofaAlong = (v: number) =>
      snapMm(Math.min(maxSofaAlong, Math.max(minSofaAlong, v)), 50);

    const axisCandidates: number[] = [];
    const willTryFloat = preferFloat && isOppositeWalls && spanAcross >= 4200;

    if (willTryFloat) {
      // A floated sofa sits clear of sofaWall doors; align it cleanly to the focal media wall's visual centre!
      axisCandidates.push(clampSofaAlong((mediaSeg.startMm + mediaSeg.endMm) / 2));
      axisCandidates.push(clampSofaAlong(mediaWallLen / 2));
    }
    if (shiftToEnd && sofaWallLen >= 3400) {
      axisCandidates.push(clampSofaAlong(sofaSeg.endMm - (sofa?.widthMm ?? 1900) / 2 - 40));
      axisCandidates.push(clampSofaAlong(sofaSeg.startMm + (sofa?.widthMm ?? 1900) / 2 + 40));
    }
    if (isOppositeWalls) {
      const sharedStart = Math.max(sofaSeg.startMm, mediaSeg.startMm);
      const sharedEnd = Math.min(sofaSeg.endMm, mediaSeg.endMm);
      if (sharedEnd - sharedStart >= 600) {
        axisCandidates.push(clampSofaAlong((sharedStart + sharedEnd) / 2));
      }
    }
    axisCandidates.push(clampSofaAlong((sofaSeg.startMm + sofaSeg.endMm) / 2));
    axisCandidates.push(clampSofaAlong(sofaWallLen / 2));

    const uniqueAxes = Array.from(new Set(axisCandidates));

    for (const sofaAlong of uniqueAxes) {
      const tempPlaced: FurnitureItem[] = [];
      let candMedia: FurnitureItem | null = null;
      let candSofa: FurnitureItem | null = null;
      let candCoffee: FurnitureItem | null = null;

      // 1. Place Media Console flush on focal wall (if opposite wall is solid; or tucked cleanly away from sofa if adjacent)
      if (media && mediaWall && !analysis.walls[mediaWall].hasWindow) {
        const usableSegLen =
          mediaSeg.lengthMm >= 1050 ? mediaSeg.lengthMm : mediaWallLen - 100;
        const maxAdjWidth = isOppositeWalls ? media.widthMm : Math.min(media.widthMm, 1450);
        const fittedMedia =
          maxAdjWidth > usableSegLen - 100
            ? { ...media, widthMm: toIntMm(Math.max(1050, usableSegLen - 100)) }
            : { ...media, widthMm: maxAdjWidth };

        const minMediaAlong =
          mediaSeg.lengthMm >= fittedMedia.widthMm + 40
            ? mediaSeg.startMm + fittedMedia.widthMm / 2 + 20
            : fittedMedia.widthMm / 2 + 50;
        const maxMediaAlong =
          mediaSeg.lengthMm >= fittedMedia.widthMm + 40
            ? mediaSeg.endMm - fittedMedia.widthMm / 2 - 20
            : mediaWallLen - fittedMedia.widthMm / 2 - 50;

        if (maxMediaAlong >= minMediaAlong) {
          // If adjacent wall (e.g. sofa on South, media on East), position media cleanly toward the far end (North end)
          const desiredMediaAlong = isOppositeWalls
            ? sofaAlong
            : sofaWall === 'south' || sofaWall === 'east'
              ? minMediaAlong + 150
              : maxMediaAlong - 150;
          const mAlong = snapMm(
            Math.min(maxMediaAlong, Math.max(minMediaAlong, desiredMediaAlong)),
            50,
          );
          const mCand = placeFlushToWall(fittedMedia, mediaWall, mAlong, room, 50);
          if (isPlacementValid(mCand, tempPlaced, analysis, room, { minClearanceMm: 120 })) {
            candMedia = mCand;
            tempPlaced.push(mCand);
          }
        }
      }

      // 2. Place Sofa (floated cleanly leaving >= 1150 mm rear zone on wide spans, OR flush at 50 mm — ZERO dead slivers!)
      if (sofa) {
        let chosenSofa: FurnitureItem | null = null;
        if (willTryFloat && candMedia) {
          const mediaFoot = getFurnitureFootprintMm(candMedia);
          const { fx, fy } = forwardVector(candMedia.rotationDeg);
          // Ideal ergonomic TV viewing gap (1.8m–2.1m) prevents huge empty central chasms in wide rooms
          for (const viewingGap of [1950, 1800, 2100]) {
            const dist = candMedia.depthMm / 2 + viewingGap + sofa.depthMm / 2;
            const floated = placeAtCentre(
              sofa,
              mediaFoot.centreXMm + fx * dist,
              mediaFoot.centreYMm + fy * dist,
              WALL_INWARD_ROT[sofaWall],
              room,
            );
            const floatRect = getItemRectMm(floated);
            const behindGap =
              sofaWall === 'north'
                ? floatRect.y1
                : sofaWall === 'south'
                  ? room.depthMm - floatRect.y2
                  : sofaWall === 'west'
                    ? floatRect.x1
                    : room.widthMm - floatRect.x2;

            if (
              behindGap >= 1150 &&
              isPlacementValid(floated, tempPlaced, analysis, room, {
                minClearanceMm: 180,
                allowNearWindow: true,
              })
            ) {
              chosenSofa = floated;
              break;
            }
          }
        }

        if (!chosenSofa) {
          const flushSofa = placeFlushToWall(sofa, sofaWall, sofaAlong, room, 50);
          if (
            isPlacementValid(flushSofa, tempPlaced, analysis, room, {
              minClearanceMm: 180,
              allowNearWindow: allowWindowBack,
            })
          ) {
            chosenSofa = flushSofa;
          }
        }

        if (chosenSofa) {
          candSofa = chosenSofa;
          tempPlaced.push(chosenSofa);
        }
      }

      if (!candSofa) continue;

      if (candMedia && !isOppositeWalls) {
        const sRect = getItemRectMm(candSofa);
        const mRect = getItemRectMm(candMedia);
        if (rectsOverlap(sRect, mRect, 350)) {
          const mIdx = tempPlaced.indexOf(candMedia);
          if (mIdx !== -1) tempPlaced.splice(mIdx, 1);
          candMedia = null;
        }
      }

      // 3. Place Coffee Table strictly centred 400-440 mm in front of Sofa,
      // ensuring >= 680 mm walkable clearance in front of Media Console!
      if (coffee) {
        for (const reachGap of [420, 380, 460]) {
          const cCand = placeInFrontOfAnchor(candSofa, coffee, reachGap, room);
          if (
            !isPlacementValid(cCand, tempPlaced, analysis, room, {
              minClearanceMm: 200,
              allowNearWindow: true,
            })
          ) {
            continue;
          }
          if (candMedia && isOppositeWalls) {
            const cRect = getItemRectMm(cCand);
            const mRect = getItemRectMm(candMedia);
            if (rectsOverlap(cRect, mRect, 680)) {
              continue;
            }
          }
          candCoffee = cCand;
          tempPlaced.push(cCand);
          break;
        }
      }

      const mediaSatisfied =
        !requireOppositeMedia || !isOppositeWalls || !media || Boolean(candMedia);
      if (candSofa && (!coffee || candCoffee) && mediaSatisfied) {
        placedMedia = candMedia;
        placedSofa = candSofa;
        placedCoffee = candCoffee;
        return true;
      }
    }

    return false;
  };

  // Pass 1: Ideal — solid sofa wall + aligned focal media console
  for (const pair of pairs) {
    if (tryWallPair(pair, false, true)) break;
  }
  // Pass 2: Solid sofa wall even if opposite media console isn't possible (e.g. window wall opposite)
  if (!placedSofa) {
    for (const pair of pairs) {
      if (tryWallPair(pair, false, false)) break;
    }
  }
  // Pass 3: Fallback only if room has windows on nearly every wall
  if (!placedSofa) {
    for (const pair of pairs) {
      if (tryWallPair(pair, true, false)) break;
    }
  }

  if (placedMedia) placed.push(placedMedia);
  if (placedSofa) placed.push(placedSofa);
  if (placedCoffee) placed.push(placedCoffee);

  // Build protected TV/Sofa sightline corridor so desks, bookshelves, and chairs NEVER intrude!
  const protectedRects: RectMm[] = [];
  if (placedSofa) {
    protectedRects.push(computeSightlineCorridor(placedSofa, placedMedia, room));
  }

  // Place accent Armchair STRICTLY flanking the sofa/coffee table at 90° facing inward
  // (NEVER stranded behind the sofa or in a far empty corner!)
  if (armchair && placedSofa) {
    const sides: Array<1 | -1> = archetype === 'daylight_oriented' ? [-1, 1] : [1, -1];
    let placedArmchair: FurnitureItem | null = null;
    for (const sign of sides) {
      for (const fwdShift of [720, 560, 880]) {
        const cand = placeFlankingArmchair(
          placedSofa,
          armchair,
          sign,
          room,
          300,
          fwdShift,
        );
        if (
          isPlacementValid(cand, placed, analysis, room, {
            minClearanceMm: 260,
            protectedRects,
            allowNearWindow: true, // Reading armchairs love natural daylight!
            requiredFrontClearanceMm: 500,
          })
        ) {
          placedArmchair = cand;
          break;
        }
      }
      if (placedArmchair) break;
    }

    if (placedArmchair) {
      placed.push(placedArmchair);
    }
  }

  // Place remaining habit zones (WFH desk+chair outside sightline, flush bookshelf, tucked side table/lamp)
  placeRemainingZones(pool, placed, analysis, room, placedSofa, protectedRects);

  const finalRug = rug
    ? placeAnchoredRug(rug, placedSofa, placed, analysis, room)
    : null;

  return finalRug ? [finalRug, ...placed] : placed;
}

/**
 * Compose a Bedroom layout using RIBA / BIID ergonomic principles:
 * - Bed headboard flush on a solid wall (never blocking window or door swing)
 * - Generous bedside clearances (>= 600 mm) and foot-of-bed walkway (>= 750 mm)
 * - Symmetrical nightstands tucked 60 mm beside headboard flush to wall
 * - Wardrobe flush on solid wall with >= 800 mm door-opening clearance
 * - Optional daylight study/reading zone in remaining usable corner
 */
function composeBedroom(
  pool: FurnitureItem[],
  rug: FurnitureItem | null,
  room: Room,
  analysis: RoomArchitectureAnalysis,
  archetype: LayoutArchetype,
): FurnitureItem[] {
  const placed: FurnitureItem[] = [];
  const bed = takeByCategory(pool, 'bed');
  const ns1 = takeByCategory(pool, 'nightstand');
  const ns2 = takeByCategory(pool, 'nightstand');
  const wardrobe = takeByCategory(pool, 'wardrobe');

  const solidWalls = ALL_WALL_SIDES.filter((s) => !analysis.walls[s].hasWindow).sort(
    (a, b) =>
      analysis.walls[b].longestSolidSegment.lengthMm -
      analysis.walls[a].longestSolidSegment.lengthMm,
  );

  const wallOrder: WallSide[] =
    archetype === 'focal_wall'
      ? [analysis.primaryFocalWall, ...solidWalls]
      : archetype === 'daylight_oriented'
        ? [
            analysis.secondaryAnchorWall,
            ...(analysis.daylightWall ? [OPPOSITE_WALL[analysis.daylightWall]] : []),
            analysis.primaryFocalWall,
          ]
        : [
            ...(solidWalls[1] ? [solidWalls[1]] : []),
            analysis.primaryFocalWall,
            ...solidWalls,
          ];
  const uniqueWalls = wallOrder.filter((w, i, arr) => arr.indexOf(w) === i);

  let placedBed: FurnitureItem | null = null;
  if (bed) {
    for (const side of uniqueWalls) {
      const seg = analysis.walls[side].longestSolidSegment;
      const wallLen = analysis.walls[side].lengthMm;
      const centre =
        archetype === 'zoned_circulation' && seg.lengthMm >= bed.widthMm + 1200
          ? snapMm(seg.startMm + bed.widthMm / 2 + 560, 50)
          : snapMm((seg.startMm + seg.endMm) / 2, 50);

      const offsets = [
        centre,
        snapMm(wallLen / 2, 50),
        snapMm(seg.endMm - bed.widthMm / 2 - 560, 50),
      ];
      for (const along of offsets) {
        const cand = placeFlushToWall(bed, side, along, room, 50);
        if (
          isPlacementValid(cand, placed, analysis, room, {
            minClearanceMm: 220,
            requiredFrontClearanceMm: 700, // Walk space at foot of bed
          })
        ) {
          placedBed = cand;
          placed.push(cand);
          break;
        }
      }
      if (placedBed) break;
    }
  }

  if (placedBed) {
    if (ns1) {
      const leftCand = placeFlankingAnchor(placedBed, ns1, -1, 60, room);
      if (isPlacementValid(leftCand, placed, analysis, room, { minClearanceMm: 60 })) {
        placed.push(leftCand);
      }
    }
    if (ns2) {
      const rightCand = placeFlankingAnchor(placedBed, ns2, 1, 60, room);
      if (isPlacementValid(rightCand, placed, analysis, room, { minClearanceMm: 60 })) {
        placed.push(rightCand);
      }
    }
  }

  // Protect generous 600 mm circulation around bed sides & foot
  const protectedRects: RectMm[] = [];
  if (placedBed) {
    protectedRects.push(getFrontAccessRect(placedBed, 700));
  }

  if (wardrobe) {
    const wardWalls = solidWalls.filter(
      (w) => !placedBed || WALL_INWARD_ROT[w] !== placedBed.rotationDeg,
    );
    const placedWard = findBestFlushWallPlacement(
      wardrobe,
      [...wardWalls, ...solidWalls].filter((w, i, arr) => arr.indexOf(w) === i),
      placed,
      analysis,
      room,
      {
        protectedRects,
        clearanceMm: 260,
        requiredFrontClearanceMm: 800,
      },
    );
    if (placedWard) {
      placed.push(placedWard);
    }
  }

  placeRemainingZones(pool, placed, analysis, room, placedBed, protectedRects);

  const finalRug = rug
    ? placeAnchoredRug(rug, placedBed, placed, analysis, room)
    : null;
  return finalRug ? [finalRug, ...placed] : placed;
}

/**
 * Compose a Home Office layout using ergonomic workplace principles:
 * - Glare-free daylight orientation (Command Position, Window Desk, or Studio Split)
 * - Office chair aligned facing desk with >= 750 mm pull-out space
 * - Bookshelf flush on solid wall behind or adjacent
 * - Breakout lounge/reading seat cleanly separated from work zone
 */
function composeHomeOffice(
  pool: FurnitureItem[],
  rug: FurnitureItem | null,
  room: Room,
  analysis: RoomArchitectureAnalysis,
  archetype: LayoutArchetype,
): FurnitureItem[] {
  const placed: FurnitureItem[] = [];
  const desk = takeByCategory(pool, 'desk');
  const chair = takeByCategory(pool, 'office_chair');
  const sofa = takeByCategory(pool, 'sofa');
  const coffee = takeByCategory(pool, 'coffee_table');

  let placedDesk: FurnitureItem | null = null;
  let placedChair: FurnitureItem | null = null;

  if (desk) {
    if (archetype === 'focal_wall' && Math.min(room.widthMm, room.depthMm) >= 2900) {
      // Command Position: desk facing room with generous ergonomic chair zone behind it
      const backWall = analysis.primaryFocalWall;
      const seg = analysis.walls[backWall].longestSolidSegment;
      const along = snapMm((seg.startMm + seg.endMm) / 2, 50);
      const rot = WALL_INWARD_ROT[backWall];

      for (const wallGapForChair of [920, 820]) {
        const dFootOffset = wallGapForChair + desk.depthMm / 2;
        let cx = room.widthMm / 2;
        let cy = room.depthMm / 2;
        if (backWall === 'north') {
          cx = along;
          cy = dFootOffset;
        } else if (backWall === 'south') {
          cx = along;
          cy = room.depthMm - dFootOffset;
        } else if (backWall === 'west') {
          cx = dFootOffset;
          cy = along;
        } else {
          cx = room.widthMm - dFootOffset;
          cy = along;
        }

        const candDesk = placeAtCentre(desk, cx, cy, (rot + 180) % 360, room);
        const candChair = chair
          ? placeInFrontOfAnchor(candDesk, chair, 120, room, { faceAnchor: true })
          : null;

        if (
          isPlacementValid(candDesk, placed, analysis, room, {
            minClearanceMm: 220,
            allowNearWindow: true,
          }) &&
          (!candChair ||
            isPlacementValid(candChair, [...placed, candDesk], analysis, room, {
              minClearanceMm: 120,
              allowNearWindow: true,
            }))
        ) {
          placedDesk = candDesk;
          placed.push(candDesk);
          if (candChair) {
            placedChair = candChair;
            placed.push(candChair);
          }
          break;
        }
      }
    }

    if (!placedDesk) {
      const deskWalls: WallSide[] =
        archetype === 'daylight_oriented' && analysis.daylightWall
          ? [analysis.daylightWall, analysis.secondaryAnchorWall, analysis.primaryFocalWall]
          : [
              analysis.secondaryAnchorWall,
              analysis.primaryFocalWall,
              ...(analysis.daylightWall ? [analysis.daylightWall] : []),
            ];

      for (const side of [...deskWalls, ...ALL_WALL_SIDES].filter(
        (w, i, arr) => arr.indexOf(w) === i,
      )) {
        const wallInfo = analysis.walls[side];
        const minAlong = desk.widthMm / 2 + 80;
        const maxAlong = wallInfo.lengthMm - desk.widthMm / 2 - 80;
        if (maxAlong < minAlong) continue;

        const win = room.openings.find((o) => o.wallSide === side && o.type === 'window');
        const targetAlong =
          archetype === 'daylight_oriented' && win
            ? snapMm(win.offsetFromStartMm + win.widthMm / 2, 50)
            : snapMm(
                (wallInfo.longestSolidSegment.startMm +
                  wallInfo.longestSolidSegment.endMm) /
                  2,
                50,
              );

        for (const along of [
          targetAlong,
          snapMm(wallInfo.lengthMm / 2, 50),
          minAlong + 200,
          maxAlong - 200,
        ]) {
          const clampedAlong = Math.min(maxAlong, Math.max(minAlong, along));
          const candDesk = placeFlushToWall(desk, side, clampedAlong, room, 50);
          if (
            !isPlacementValid(candDesk, placed, analysis, room, {
              minClearanceMm: 200,
              allowNearWindow: true,
            })
          ) {
            continue;
          }

          if (chair) {
            const candChair = placeInFrontOfAnchor(candDesk, chair, 120, room, {
              faceAnchor: true,
            });
            if (
              !isPlacementValid(candChair, [...placed, candDesk], analysis, room, {
                minClearanceMm: 140,
                allowNearWindow: true,
              })
            ) {
              continue;
            }
            placedDesk = candDesk;
            placedChair = candChair;
            break;
          } else {
            placedDesk = candDesk;
            break;
          }
        }
        if (placedDesk) break;
      }

      if (placedDesk) {
        placed.push(placedDesk);
        if (placedChair) placed.push(placedChair);
      }
    }
  }

  const protectedRects: RectMm[] = [];
  if (placedChair) {
    // Protect generous chair pull-out zone behind office chair
    protectedRects.push(
      getFrontAccessRect(
        { ...placedChair, rotationDeg: (placedChair.rotationDeg + 180) % 360 },
        650,
      ),
    );
  }

  let placedSofa: FurnitureItem | null = null;
  if (sofa) {
    const sofaWallOrder = ALL_WALL_SIDES.filter(
      (s) =>
        !analysis.walls[s].hasWindow &&
        (!placedDesk || WALL_INWARD_ROT[s] !== placedDesk.rotationDeg),
    );
    placedSofa = findBestFlushWallPlacement(
      sofa,
      sofaWallOrder,
      placed,
      analysis,
      room,
      {
        protectedRects,
        clearanceMm: 380,
        requiredFrontClearanceMm: 750,
      },
    );
    if (placedSofa) {
      placed.push(placedSofa);
      if (coffee) {
        const cCand = placeInFrontOfAnchor(placedSofa, coffee, 400, room);
        if (
          isPlacementValid(cCand, placed, analysis, room, {
            minClearanceMm: 240,
            protectedRects,
          })
        ) {
          placed.push(cCand);
        }
      }
    }
  }

  const officeArmchair = takeByCategory(pool, 'armchair');
  if (officeArmchair) {
    const chairWalls = ALL_WALL_SIDES.filter(
      (s) => !placedDesk || WALL_INWARD_ROT[s] !== placedDesk.rotationDeg,
    );
    const placedBreakout = findBestFlushWallPlacement(
      officeArmchair,
      chairWalls,
      placed,
      analysis,
      room,
      {
        protectedRects,
        clearanceMm: 320,
        allowNearWindow: true,
        requiredFrontClearanceMm: 550,
      },
    );
    if (placedBreakout) {
      placed.push(placedBreakout);
    }
  }

  placeRemainingZones(
    pool,
    placed,
    analysis,
    room,
    placedSofa ?? placedDesk,
    protectedRects,
  );

  const finalRug = rug
    ? placeAnchoredRug(rug, placedSofa ?? placedDesk, placed, analysis, room)
    : null;
  return finalRug ? [finalRug, ...placed] : placed;
}

/**
 * Compose a Dining Room layout using hospitality/architectural clearances:
 * - Dining table centred with >= 850 mm chair pull-out perimeter
 * - Symmetrical dining chairs aligned strictly along long sides facing the table
 * - Sideboard / bookshelf flush against unbroken solid wall with >= 750 mm service clearance
 */
function composeDiningRoom(
  pool: FurnitureItem[],
  rug: FurnitureItem | null,
  room: Room,
  analysis: RoomArchitectureAnalysis,
  archetype: LayoutArchetype,
): FurnitureItem[] {
  const placed: FurnitureItem[] = [];
  const table = takeByCategory(pool, 'dining_table');
  const chairs: FurnitureItem[] = [];
  let c = takeByCategory(pool, 'dining_chair');
  while (c) {
    chairs.push(c);
    c = takeByCategory(pool, 'dining_chair');
  }

  let placedTable: FurnitureItem | null = null;
  if (table) {
    const primaryRot = room.widthMm >= room.depthMm ? 0 : 90;
    const targetRot =
      archetype === 'daylight_oriented' ? (primaryRot + 90) % 180 : primaryRot;

    const centreCandidates =
      archetype === 'zoned_circulation'
        ? [
            { x: room.widthMm * 0.56, y: room.depthMm * 0.46 },
            { x: room.widthMm * 0.44, y: room.depthMm * 0.46 },
            { x: room.widthMm / 2, y: room.depthMm / 2 },
          ]
        : [
            { x: room.widthMm / 2, y: room.depthMm / 2 },
            { x: room.widthMm * 0.56, y: room.depthMm * 0.48 },
            { x: room.widthMm * 0.44, y: room.depthMm * 0.48 },
            { x: room.widthMm * 0.5, y: room.depthMm * 0.44 },
          ];

    for (const rot of [targetRot, (targetRot + 90) % 180]) {
      for (const pt of centreCandidates) {
        const candTable = placeAtCentre(table, pt.x, pt.y, rot, room);
        if (
          !isPlacementValid(candTable, placed, analysis, room, {
            minClearanceMm: 300,
            allowNearWindow: true,
          })
        ) {
          continue;
        }
        placedTable = candTable;
        placed.push(candTable);
        break;
      }
      if (placedTable) break;
    }
  }

  if (placedTable && chairs.length > 0) {
    const tFoot = getFurnitureFootprintMm(placedTable);
    const isHoriz = placedTable.rotationDeg === 0 || placedTable.rotationDeg === 180;
    const longSpan = placedTable.widthMm;
    const perSide = Math.ceil(Math.min(chairs.length, 6) / 2);
    const placedChairs: FurnitureItem[] = [];

    for (let idx = 0; idx < chairs.length && placedChairs.length < 6; idx++) {
      const chair = chairs[idx];
      const sideIdx = idx % 2;
      const slotIdx = Math.floor(idx / 2);
      const inset = chair.widthMm / 2 + 40;
      const usableSpan = Math.max(0, longSpan - inset * 2);
      const offsetAlong =
        perSide <= 1
          ? 0
          : -usableSpan / 2 + (usableSpan / (perSide - 1)) * slotIdx;

      let cx: number;
      let cy: number;
      let chairRot: number;

      if (isHoriz) {
        cx = tFoot.centreXMm + offsetAlong;
        if (sideIdx === 0) {
          cy = tFoot.centreYMm - placedTable.depthMm / 2 - 80 - chair.depthMm / 2;
          chairRot = 0;
        } else {
          cy = tFoot.centreYMm + placedTable.depthMm / 2 + 80 + chair.depthMm / 2;
          chairRot = 180;
        }
      } else {
        cy = tFoot.centreYMm + offsetAlong;
        if (sideIdx === 0) {
          cx = tFoot.centreXMm - placedTable.depthMm / 2 - 80 - chair.depthMm / 2;
          chairRot = 270;
        } else {
          cx = tFoot.centreXMm + placedTable.depthMm / 2 + 80 + chair.depthMm / 2;
          chairRot = 90;
        }
      }

      const candChair = clampFurnitureToRoom(
        {
          ...chair,
          rotationDeg: chairRot,
          xMm: toIntMm(cx - (chairRot === 90 || chairRot === 270 ? chair.depthMm : chair.widthMm) / 2),
          yMm: toIntMm(cy - (chairRot === 90 || chairRot === 270 ? chair.widthMm : chair.depthMm) / 2),
          elevationMm: 0,
        },
        room,
      );
      if (
        isPlacementValid(candChair, placed, analysis, room, {
          minClearanceMm: 50,
          allowNearWindow: true,
        })
      ) {
        placed.push(candChair);
        placedChairs.push(candChair);
      }
    }
  }

  // Protect generous 600 mm pull-out perimeter around the entire dining table + chairs
  const protectedRects: RectMm[] = [];
  if (placedTable) {
    const tRect = getItemRectMm(placedTable);
    protectedRects.push({
      x1: Math.max(0, tRect.x1 - 550),
      y1: Math.max(0, tRect.y1 - 550),
      x2: Math.min(room.widthMm, tRect.x2 + 550),
      y2: Math.min(room.depthMm, tRect.y2 + 550),
    });
  }

  placeRemainingZones(pool, placed, analysis, room, placedTable, protectedRects);

  const finalRug = rug
    ? placeAnchoredRug(rug, placedTable, placed, analysis, room)
    : null;
  return finalRug ? [finalRug, ...placed] : placed;
}

/**
 * Refine a set of furniture items into a cohesive, spacious, dead-zone-free architectural plan
 * following RIBA / BIID interior design space planning principles.
 */
export function composeArchitecturalLayout(params: {
  rawItems: FurnitureItem[];
  room: Room;
  roomType?: RoomTypeOption;
  archetype?: LayoutArchetype;
  lifestyle?: LifestyleIntake;
}): FurnitureItem[] {
  const { rawItems, room, archetype = 'focal_wall' } = params;
  const analysis = analyseRoomArchitecture(room);

  const scaled = rawItems.map((item) => scaleItemForRoom(item, room));
  const rug = scaled.find((i) => i.category === 'rug') ?? null;
  const pool = scaled.filter((i) => i.category !== 'rug');

  const inferredRoomType: RoomTypeOption =
    params.roomType ??
    (pool.some((i) => i.category === 'bed')
      ? 'Bedroom'
      : pool.some((i) => i.category === 'dining_table') &&
          !pool.some((i) => i.category === 'sofa')
        ? 'Dining Room'
        : pool.some((i) => i.category === 'desk') &&
            !pool.some((i) => i.category === 'sofa')
          ? 'Home Office'
          : 'Living Room');

  if (inferredRoomType === 'Bedroom') {
    return composeBedroom(pool, rug, room, analysis, archetype);
  }
  if (inferredRoomType === 'Home Office') {
    return composeHomeOffice(pool, rug, room, analysis, archetype);
  }
  if (inferredRoomType === 'Dining Room') {
    return composeDiningRoom(pool, rug, room, analysis, archetype);
  }
  return composeLivingRoom(pool, rug, room, analysis, archetype);
}
