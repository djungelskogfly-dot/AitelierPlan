import type {
  FurnitureCategory,
  FurnitureItem,
  Room,
  RoomOpening,
} from '../types/space.ts';
import {
  clampFurnitureToRoom,
  getFurnitureFootprintMm,
  snapMm,
  toIntMm,
} from './geometry.ts';

export interface RectMm {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const WALL_HUGGING_CATEGORIES = new Set<FurnitureCategory>([
  'media_console',
  'bookshelf',
  'wardrobe',
]);

const TALL_WINDOW_BLOCKERS = new Set<FurnitureCategory>([
  'wardrobe',
  'bookshelf',
]);

const CATEGORY_PRIORITY: Record<FurnitureCategory, number> = {
  bed: 1,
  sofa: 2,
  dining_table: 3,
  wardrobe: 4,
  media_console: 5,
  desk: 6,
  bookshelf: 7,
  coffee_table: 8,
  armchair: 9,
  nightstand: 10,
  office_chair: 11,
  dining_chair: 12,
  side_table: 13,
  lamp: 14,
  plant: 15,
  rug: 99,
};

function rectsOverlap(a: RectMm, b: RectMm, paddingMm = 0): boolean {
  return !(
    a.x2 + paddingMm <= b.x1 ||
    b.x2 + paddingMm <= a.x1 ||
    a.y2 + paddingMm <= b.y1 ||
    b.y2 + paddingMm <= a.y1
  );
}

export function getItemRectMm(item: FurnitureItem): RectMm {
  const { effectiveWidthMm, effectiveDepthMm } = getFurnitureFootprintMm(item);
  return {
    x1: item.xMm,
    y1: item.yMm,
    x2: item.xMm + effectiveWidthMm,
    y2: item.yMm + effectiveDepthMm,
  };
}

/**
 * Compute explicit interior keep-out rectangles in integer millimetres
 * for all doors (full swing sweep + margin) and archways (passage clearance).
 */
export function getOpeningKeepOutZones(room: Room): RectMm[] {
  const zones: RectMm[] = [];

  for (const op of room.openings) {
    if (op.type === 'window') continue;

    const sideMargin = 80;
    const depthClearance =
      op.type === 'door'
        ? op.swingDirection?.startsWith('outward')
          ? 650
          : op.widthMm + 140
        : 850; // archway circulation clearance

    if (op.wallSide === 'north') {
      zones.push({
        x1: Math.max(0, op.offsetFromStartMm - sideMargin),
        y1: 0,
        x2: Math.min(room.widthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
        y2: Math.min(room.depthMm, depthClearance),
      });
    } else if (op.wallSide === 'south') {
      zones.push({
        x1: Math.max(0, op.offsetFromStartMm - sideMargin),
        y1: Math.max(0, room.depthMm - depthClearance),
        x2: Math.min(room.widthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
        y2: room.depthMm,
      });
    } else if (op.wallSide === 'west') {
      zones.push({
        x1: 0,
        y1: Math.max(0, op.offsetFromStartMm - sideMargin),
        x2: Math.min(room.widthMm, depthClearance),
        y2: Math.min(room.depthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
      });
    } else {
      zones.push({
        x1: Math.max(0, room.widthMm - depthClearance),
        y1: Math.max(0, op.offsetFromStartMm - sideMargin),
        x2: room.widthMm,
        y2: Math.min(room.depthMm, op.offsetFromStartMm + op.widthMm + sideMargin),
      });
    }
  }

  return zones;
}

/** Compute window zones that tall storage items (> sillHeight) must not block */
function getWindowZones(room: Room): Array<{ rect: RectMm; opening: RoomOpening }> {
  const result: Array<{ rect: RectMm; opening: RoomOpening }> = [];
  const bandDepth = 550;

  for (const op of room.openings) {
    if (op.type !== 'window') continue;
    let rect: RectMm;
    if (op.wallSide === 'north') {
      rect = {
        x1: op.offsetFromStartMm,
        y1: 0,
        x2: op.offsetFromStartMm + op.widthMm,
        y2: bandDepth,
      };
    } else if (op.wallSide === 'south') {
      rect = {
        x1: op.offsetFromStartMm,
        y1: room.depthMm - bandDepth,
        x2: op.offsetFromStartMm + op.widthMm,
        y2: room.depthMm,
      };
    } else if (op.wallSide === 'west') {
      rect = {
        x1: 0,
        y1: op.offsetFromStartMm,
        x2: bandDepth,
        y2: op.offsetFromStartMm + op.widthMm,
      };
    } else {
      rect = {
        x1: room.widthMm - bandDepth,
        y1: op.offsetFromStartMm,
        x2: room.widthMm,
        y2: op.offsetFromStartMm + op.widthMm,
      };
    }
    result.push({ rect, opening: op });
  }
  return result;
}

function isCompanionPair(a: FurnitureCategory, b: FurnitureCategory): boolean {
  const pair = [a, b].sort().join('+');
  return (
    pair === 'desk+office_chair' ||
    pair === 'dining_chair+dining_table' ||
    pair === 'bed+nightstand' ||
    pair === 'side_table+sofa' ||
    pair === 'armchair+side_table' ||
    pair === 'lamp+sofa' ||
    pair === 'armchair+lamp'
  );
}

/** Scale oversized items down to realistic architectural dimensions for the room */
function normaliseItemDimensions(item: FurnitureItem, room: Room): FurnitureItem {
  const minSpan = Math.min(room.widthMm, room.depthMm);
  const maxSpan = Math.max(room.widthMm, room.depthMm);

  let widthMm = item.widthMm;
  let depthMm = item.depthMm;
  let heightMm = item.heightMm;

  switch (item.category) {
    case 'sofa':
      widthMm = Math.min(Math.max(1500, widthMm), Math.min(2300, maxSpan - 1200));
      depthMm = Math.min(Math.max(780, depthMm), 960);
      heightMm = Math.min(Math.max(720, heightMm), 920);
      break;
    case 'armchair':
      widthMm = Math.min(Math.max(700, widthMm), 900);
      depthMm = Math.min(Math.max(720, depthMm), 920);
      heightMm = Math.min(Math.max(720, heightMm), 920);
      break;
    case 'coffee_table':
      widthMm = Math.min(Math.max(700, widthMm), 1200);
      depthMm = Math.min(Math.max(500, depthMm), 700);
      heightMm = Math.min(Math.max(350, heightMm), 480);
      break;
    case 'media_console':
      widthMm = Math.min(Math.max(1100, widthMm), Math.min(1900, maxSpan - 1300));
      depthMm = Math.min(Math.max(360, depthMm), 480);
      heightMm = Math.min(Math.max(420, heightMm), 650);
      break;
    case 'bookshelf':
      widthMm = Math.min(Math.max(600, widthMm), 1200);
      depthMm = Math.min(Math.max(280, depthMm), 400);
      heightMm = Math.min(Math.max(1100, heightMm), Math.min(2100, room.ceilingHeightMm - 300));
      break;
    case 'desk':
      widthMm = Math.min(Math.max(1000, widthMm), 1500);
      depthMm = Math.min(Math.max(550, depthMm), 750);
      heightMm = Math.min(Math.max(700, heightMm), 780);
      break;
    case 'office_chair':
      widthMm = Math.min(Math.max(520, widthMm), 640);
      depthMm = Math.min(Math.max(520, depthMm), 640);
      heightMm = Math.min(Math.max(820, heightMm), 1050);
      break;
    case 'dining_table':
      widthMm = Math.min(Math.max(1100, widthMm), Math.min(1800, maxSpan - 1400));
      depthMm = Math.min(Math.max(750, depthMm), 1000);
      heightMm = Math.min(Math.max(720, heightMm), 780);
      break;
    case 'dining_chair':
      widthMm = Math.min(Math.max(440, widthMm), 520);
      depthMm = Math.min(Math.max(450, depthMm), 540);
      heightMm = Math.min(Math.max(760, heightMm), 920);
      break;
    case 'bed':
      widthMm = Math.min(Math.max(1350, widthMm), Math.min(1800, minSpan - 1100));
      depthMm = Math.min(Math.max(1900, depthMm), Math.min(2100, maxSpan - 900));
      heightMm = Math.min(Math.max(850, heightMm), 1200);
      break;
    case 'wardrobe':
      widthMm = Math.min(Math.max(900, widthMm), 1800);
      depthMm = Math.min(Math.max(520, depthMm), 640);
      heightMm = Math.min(Math.max(1850, heightMm), Math.min(2300, room.ceilingHeightMm - 200));
      break;
    case 'nightstand':
    case 'side_table':
      widthMm = Math.min(Math.max(380, widthMm), 550);
      depthMm = Math.min(Math.max(380, depthMm), 550);
      heightMm = Math.min(Math.max(450, heightMm), 620);
      break;
    case 'lamp':
    case 'plant':
      widthMm = Math.min(Math.max(320, widthMm), 480);
      depthMm = Math.min(Math.max(320, depthMm), 480);
      heightMm = Math.min(Math.max(800, heightMm), 1750);
      break;
    case 'rug':
      widthMm = Math.min(Math.max(1200, widthMm), Math.max(1200, room.widthMm - 900));
      depthMm = Math.min(Math.max(1000, depthMm), Math.max(1000, room.depthMm - 900));
      heightMm = Math.min(Math.max(12, heightMm), 24);
      break;
  }

  return {
    ...item,
    widthMm: toIntMm(widthMm),
    depthMm: toIntMm(depthMm),
    heightMm: toIntMm(heightMm),
    elevationMm: 0,
  };
}

/**
 * Check whether placing `candidate` conflicts with placed solid items,
 * door/archway keep-out zones, or window sill clearances for tall pieces.
 */
function hasConflict(
  candidate: FurnitureItem,
  placedSolids: FurnitureItem[],
  openingZones: RectMm[],
  windowZones: Array<{ rect: RectMm; opening: RoomOpening }>,
  room: Room,
  minClearanceMm: number,
): boolean {
  const rect = getItemRectMm(candidate);
  const wallMargin = 30;

  if (
    rect.x1 < wallMargin ||
    rect.y1 < wallMargin ||
    rect.x2 > room.widthMm - wallMargin ||
    rect.y2 > room.depthMm - wallMargin
  ) {
    return true;
  }

  // Must never intrude into door swing or archway passage zones
  for (const zone of openingZones) {
    if (rectsOverlap(rect, zone, 0)) {
      return true;
    }
  }

  // Tall storage must not cover a window
  if (TALL_WINDOW_BLOCKERS.has(candidate.category)) {
    for (const wz of windowZones) {
      if (candidate.heightMm > wz.opening.sillHeightMm + 150) {
        if (rectsOverlap(rect, wz.rect, 0)) {
          return true;
        }
      }
    }
  }

  // Must never overlap any already-placed solid furniture item
  for (const other of placedSolids) {
    const otherRect = getItemRectMm(other);
    const pad = isCompanionPair(candidate.category, other.category)
      ? Math.min(60, minClearanceMm)
      : minClearanceMm;
    if (rectsOverlap(rect, otherRect, pad)) {
      return true;
    }
  }

  return false;
}

/** Suggest inward-facing rotation when a wall-hugging piece is close to a wall */
function preferredWallRotation(item: FurnitureItem, room: Room): number {
  const rect = getItemRectMm(item);
  const distNorth = rect.y1;
  const distSouth = room.depthMm - rect.y2;
  const distWest = rect.x1;
  const distEast = room.widthMm - rect.x2;
  const minDist = Math.min(distNorth, distSouth, distWest, distEast);

  if (minDist === distNorth) return 0; // back to north, front faces south (+Y)
  if (minDist === distSouth) return 180; // back to south, front faces north (-Y)
  if (minDist === distEast) return 90; // back to east, front faces west (-X)
  return 270; // back to west, front faces east (+X)
}

/**
 * Deterministically resolve all furniture overlaps, door-swing intrusions,
 * and excessive crowding so every layout is architecturally clear and valid.
 */
export function resolveLayoutCollisions(
  rawItems: FurnitureItem[],
  room: Room,
): FurnitureItem[] {
  const openingZones = getOpeningKeepOutZones(room);
  const windowZones = getWindowZones(room);
  const floorAreaSqM = (room.widthMm * room.depthMm) / 1_000_000;

  // Keep layout clear and uncluttered based on room floor area
  const maxSolidItems = floorAreaSqM < 11 ? 5 : floorAreaSqM < 15 ? 7 : 9;
  const maxSolidCoverage = 0.44;
  const roomAreaMm2 = room.widthMm * room.depthMm;

  const normalised = rawItems.map((item) =>
    clampFurnitureToRoom(normaliseItemDimensions(item, room), room),
  );

  const rugs = normalised.filter((i) => i.category === 'rug').slice(0, 1);
  const solids = normalised
    .filter((i) => i.category !== 'rug')
    .sort((a, b) => CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category]);

  const placedSolids: FurnitureItem[] = [];
  let usedAreaMm2 = 0;

  for (const rawItem of solids) {
    if (placedSolids.length >= maxSolidItems) break;

    const itemArea = rawItem.widthMm * rawItem.depthMm;
    if (
      placedSolids.length >= 3 &&
      (usedAreaMm2 + itemArea) / roomAreaMm2 > maxSolidCoverage
    ) {
      continue;
    }

    const baseCandidate = clampFurnitureToRoom(
      {
        ...rawItem,
        xMm: snapMm(rawItem.xMm, 50),
        yMm: snapMm(rawItem.yMm, 50),
      },
      room,
    );

    // 1. Keep LLM's exact placement if it already passes strict 140 mm clearance
    if (!hasConflict(baseCandidate, placedSolids, openingZones, windowZones, room, 140)) {
      placedSolids.push(baseCandidate);
      usedAreaMm2 += itemArea;
      continue;
    }

    // 2. Otherwise search cleanly on a 100 mm architectural grid for the nearest valid spot
    const rotationsToTry = Array.from(
      new Set([
        baseCandidate.rotationDeg,
        preferredWallRotation(baseCandidate, room),
        (baseCandidate.rotationDeg + 90) % 360,
        (baseCandidate.rotationDeg + 180) % 360,
        (baseCandidate.rotationDeg + 270) % 360,
      ]),
    );

    let bestCandidate: FurnitureItem | null = null;
    let bestScore = Infinity;

    for (const clearance of [140, 80]) {
      for (const rot of rotationsToTry) {
        const probeBase: FurnitureItem = { ...baseCandidate, rotationDeg: rot };
        const { effectiveWidthMm, effectiveDepthMm } = getFurnitureFootprintMm(probeBase);
        const maxX = room.widthMm - effectiveWidthMm - 40;
        const maxY = room.depthMm - effectiveDepthMm - 40;
        if (maxX < 40 || maxY < 40) continue;

        for (let y = 50; y <= maxY; y += 100) {
          for (let x = 50; x <= maxX; x += 100) {
            const candidate: FurnitureItem = {
              ...probeBase,
              xMm: x,
              yMm: y,
            };
            if (
              hasConflict(
                candidate,
                placedSolids,
                openingZones,
                windowZones,
                room,
                clearance,
              )
            ) {
              continue;
            }

            const dx = x - baseCandidate.xMm;
            const dy = y - baseCandidate.yMm;
            let score = Math.hypot(dx, dy);

            // Slight preference for preserving original orientation
            if (rot !== baseCandidate.rotationDeg) {
              score += 240;
            }

            // Reward wall-hugging alignment for consoles, wardrobes, and bookshelves
            if (WALL_HUGGING_CATEGORIES.has(candidate.category)) {
              const nearNorth = y <= 100 && rot === 0;
              const nearSouth = y >= maxY - 80 && rot === 180;
              const nearEast = x >= maxX - 80 && rot === 90;
              const nearWest = x <= 100 && rot === 270;
              if (nearNorth || nearSouth || nearEast || nearWest) {
                score -= 220;
              }
            }

            if (score < bestScore) {
              bestScore = score;
              bestCandidate = candidate;
            }
          }
        }
      }

      if (bestCandidate) break;
    }

    if (bestCandidate) {
      placedSolids.push(bestCandidate);
      usedAreaMm2 += itemArea;
    }
  }

  // Position rug cleanly beneath the primary focal group (sofa/bed/dining table), clear of door swings
  const placedRugs: FurnitureItem[] = rugs
    .map((rug) => {
      const anchor = placedSolids.find(
        (s) =>
          s.category === 'sofa' ||
          s.category === 'bed' ||
          s.category === 'dining_table',
      );
      let candidate = rug;
      if (anchor) {
        const anchorFoot = getFurnitureFootprintMm(anchor);
        const rugFoot = getFurnitureFootprintMm(rug);
        // Shift rug slightly in front of sofa or centred under bed/dining table
        let shiftX = 0;
        let shiftY = 0;
        if (anchor.category === 'sofa') {
          const offset = 350;
          if (anchor.rotationDeg === 0) shiftY = offset;
          else if (anchor.rotationDeg === 180) shiftY = -offset;
          else if (anchor.rotationDeg === 90) shiftX = -offset;
          else if (anchor.rotationDeg === 270) shiftX = offset;
        }
        candidate = clampFurnitureToRoom(
          {
            ...rug,
            xMm: snapMm(anchorFoot.centreXMm + shiftX - rugFoot.effectiveWidthMm / 2, 50),
            yMm: snapMm(anchorFoot.centreYMm + shiftY - rugFoot.effectiveDepthMm / 2, 50),
          },
          room,
        );
      }

      // Nudge rug clear of door swings if needed
      const rugRect = getItemRectMm(candidate);
      const hitsOpening = openingZones.some((z) => rectsOverlap(rugRect, z, 0));
      if (!hitsOpening) return candidate;

      // Shrink rug slightly if needed so it stays clean of door swings
      const smaller = clampFurnitureToRoom(
        {
          ...candidate,
          widthMm: Math.max(1200, toIntMm(candidate.widthMm * 0.8)),
          depthMm: Math.max(1000, toIntMm(candidate.depthMm * 0.8)),
        },
        room,
      );
      return smaller;
    })
    .filter(Boolean);

  return [...placedRugs, ...placedSolids];
}

const WALL_BACKED_DEAD_GAP_CATEGORIES = new Set<FurnitureCategory>([
  'sofa',
  'bed',
  'media_console',
  'bookshelf',
  'wardrobe',
  'nightstand',
]);

/**
 * Detect overlapping solid furniture pairs, door-swing intrusions,
 * and unusable interior dead-zone slivers (140-680 mm gaps behind wall-backed furniture).
 */
export function detectLayoutIssues(room: Room): {
  overlappingIds: Set<string>;
  doorBlockedIds: Set<string>;
  deadGapIds: Set<string>;
  coveragePercent: number;
  issueCount: number;
} {
  const overlappingIds = new Set<string>();
  const doorBlockedIds = new Set<string>();
  const deadGapIds = new Set<string>();
  const openingZones = getOpeningKeepOutZones(room);
  const solids = room.furniture.filter((i) => i.category !== 'rug');

  let solidAreaMm2 = 0;

  for (let i = 0; i < solids.length; i++) {
    const a = solids[i];
    const rectA = getItemRectMm(a);
    solidAreaMm2 += (rectA.x2 - rectA.x1) * (rectA.y2 - rectA.y1);

    for (const z of openingZones) {
      if (rectsOverlap(rectA, z, 0)) {
        doorBlockedIds.add(a.id);
      }
    }

    // Check "Flush or Walkable" interior design rule:
    // Back of wall-oriented piece must be flush (<= 130 mm) or have a real walkway (>= 720 mm)
    if (WALL_BACKED_DEAD_GAP_CATEGORIES.has(a.category)) {
      const rot = ((a.rotationDeg % 360) + 360) % 360;
      const backGapMm =
        rot === 0
          ? rectA.y1
          : rot === 90
            ? room.widthMm - rectA.x2
            : rot === 180
              ? room.depthMm - rectA.y2
              : rectA.x1;
      if (backGapMm > 130 && backGapMm < 720) {
        deadGapIds.add(a.id);
      }
    }

    for (let j = i + 1; j < solids.length; j++) {
      const b = solids[j];
      const rectB = getItemRectMm(b);
      if (rectsOverlap(rectA, rectB, 0)) {
        overlappingIds.add(a.id);
        overlappingIds.add(b.id);
      }
    }
  }

  const roomAreaMm2 = Math.max(1, room.widthMm * room.depthMm);
  const coveragePercent = Math.round((solidAreaMm2 / roomAreaMm2) * 100);

  return {
    overlappingIds,
    doorBlockedIds,
    deadGapIds,
    coveragePercent,
    issueCount: overlappingIds.size + doorBlockedIds.size,
  };
}
