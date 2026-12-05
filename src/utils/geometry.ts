import type {
  FurnitureItem,
  Room,
  RoomOpening,
  WallSegment,
  WallSide,
} from '../types/space';

/** Convert integer millimetres to metres for 3D Three.js world units */
export function mmToMetres(mm: number): number {
  return mm / 1000;
}

/** Round any numeric value to an integer millimetre */
export function toIntMm(value: number): number {
  return Math.round(value);
}

/** Snap an integer millimetre coordinate to a grid increment (default 50 mm) */
export function snapMm(value: number, stepMm = 50): number {
  return Math.round(value / stepMm) * stepMm;
}

/** Build the 4 canonical rectangular perimeter wall segments from integer mm room dimensions */
export function buildRectangularWalls(
  widthMm: number,
  depthMm: number,
  ceilingHeightMm: number,
  wallThicknessMm: number,
): WallSegment[] {
  const w = Math.max(1200, toIntMm(widthMm));
  const d = Math.max(1200, toIntMm(depthMm));
  const h = Math.max(2000, toIntMm(ceilingHeightMm));
  const t = Math.max(80, toIntMm(wallThicknessMm));

  return [
    {
      id: 'wall-north',
      side: 'north',
      label: 'North Wall',
      startMm: { x: 0, y: 0 },
      endMm: { x: w, y: 0 },
      lengthMm: w,
      thicknessMm: t,
      heightMm: h,
    },
    {
      id: 'wall-east',
      side: 'east',
      label: 'East Wall',
      startMm: { x: w, y: 0 },
      endMm: { x: w, y: d },
      lengthMm: d,
      thicknessMm: t,
      heightMm: h,
    },
    {
      id: 'wall-south',
      side: 'south',
      label: 'South Wall',
      startMm: { x: 0, y: d },
      endMm: { x: w, y: d },
      lengthMm: w,
      thicknessMm: t,
      heightMm: h,
    },
    {
      id: 'wall-west',
      side: 'west',
      label: 'West Wall',
      startMm: { x: 0, y: 0 },
      endMm: { x: 0, y: d },
      lengthMm: d,
      thicknessMm: t,
      heightMm: h,
    },
  ];
}

/** Compute effective axis-aligned bounding box of a rotated furniture piece in integer millimetres */
export function getFurnitureFootprintMm(item: FurnitureItem): {
  effectiveWidthMm: number;
  effectiveDepthMm: number;
  centreXMm: number;
  centreYMm: number;
} {
  const normalised = ((item.rotationDeg % 360) + 360) % 360;
  const swapped = normalised === 90 || normalised === 270;
  const effectiveWidthMm = swapped ? item.depthMm : item.widthMm;
  const effectiveDepthMm = swapped ? item.widthMm : item.depthMm;

  return {
    effectiveWidthMm,
    effectiveDepthMm,
    centreXMm: item.xMm + effectiveWidthMm / 2,
    centreYMm: item.yMm + effectiveDepthMm / 2,
  };
}

/**
 * Canonical 2D -> 3D transform for furniture items:
 * - mm divided by 1000
 * - 2D x -> 3D x
 * - 2D y -> 3D z
 * - height/elevation -> 3D y
 * - 2D clockwise rotationDeg -> 3D Y-axis rotation = -degToRad(rotationDeg)
 */
export function getFurniture3DTransform(item: FurnitureItem): {
  position: [number, number, number];
  rotationY: number;
  widthM: number;
  depthM: number;
  heightM: number;
} {
  const { centreXMm, centreYMm } = getFurnitureFootprintMm(item);
  return {
    position: [
      mmToMetres(centreXMm),
      mmToMetres(item.elevationMm),
      mmToMetres(centreYMm),
    ],
    rotationY: (-item.rotationDeg * Math.PI) / 180,
    widthM: mmToMetres(item.widthMm),
    depthM: mmToMetres(item.depthMm),
    heightM: mmToMetres(item.heightMm),
  };
}

/** Clamp a furniture item's top-left (xMm, yMm) so it remains inside the room boundaries */
export function clampFurnitureToRoom(
  item: FurnitureItem,
  room: Room,
): FurnitureItem {
  const { effectiveWidthMm, effectiveDepthMm } = getFurnitureFootprintMm(item);
  const maxX = Math.max(0, room.widthMm - effectiveWidthMm);
  const maxY = Math.max(0, room.depthMm - effectiveDepthMm);
  return {
    ...item,
    xMm: Math.min(Math.max(0, toIntMm(item.xMm)), maxX),
    yMm: Math.min(Math.max(0, toIntMm(item.yMm)), maxY),
  };
}

/** Return the length in millimetres of a given room wall side */
export function getWallLengthMm(room: Room, side: WallSide): number {
  return side === 'north' || side === 'south' ? room.widthMm : room.depthMm;
}

/** Clamp an opening so it stays within its host wall length and ceiling height */
export function clampOpeningToRoom(
  opening: RoomOpening,
  room: Room,
): RoomOpening {
  const wallLen = getWallLengthMm(room, opening.wallSide);
  const widthMm = Math.min(Math.max(400, toIntMm(opening.widthMm)), wallLen - 200);
  const maxOffset = Math.max(100, wallLen - widthMm - 100);
  const offsetFromStartMm = Math.min(
    Math.max(100, toIntMm(opening.offsetFromStartMm)),
    maxOffset,
  );
  const sillHeightMm =
    opening.type === 'door' || opening.type === 'archway'
      ? 0
      : Math.min(Math.max(0, toIntMm(opening.sillHeightMm)), room.ceilingHeightMm - 600);
  const heightMm = Math.min(
    Math.max(500, toIntMm(opening.heightMm)),
    room.ceilingHeightMm - sillHeightMm - 100,
  );

  return {
    ...opening,
    widthMm,
    offsetFromStartMm,
    sillHeightMm,
    heightMm,
  };
}

/** Calculate floor area in square metres formatted to 2 decimal places */
export function getRoomAreaSqM(room: Room): number {
  return (room.widthMm * room.depthMm) / 1_000_000;
}

/** Format millimetres cleanly for architectural display */
export function formatMm(mm: number): string {
  return `${Math.round(mm).toLocaleString('en-GB')} mm`;
}

/**
 * Proportionally rescale a room and all extracted plan coordinates (walls, openings,
 * and furniture positions/footprints) when the user confirms or adjusts the main room width.
 */
export function rescaleRoomProportionally(room: Room, targetWidthMm: number): Room {
  const safeTargetW = Math.min(20000, Math.max(1200, toIntMm(targetWidthMm)));
  if (room.widthMm <= 0 || safeTargetW === room.widthMm) {
    return room;
  }

  const ratio = safeTargetW / room.widthMm;
  const scaledDepthMm = Math.min(20000, Math.max(1200, toIntMm(room.depthMm * ratio)));

  const rescaledBase: Room = {
    ...room,
    widthMm: safeTargetW,
    depthMm: scaledDepthMm,
    walls: buildRectangularWalls(
      safeTargetW,
      scaledDepthMm,
      room.ceilingHeightMm,
      room.wallThicknessMm,
    ),
    openings: [],
    furniture: [],
  };

  rescaledBase.openings = room.openings.map((op) =>
    clampOpeningToRoom(
      {
        ...op,
        offsetFromStartMm: toIntMm(op.offsetFromStartMm * ratio),
        widthMm: Math.max(400, toIntMm(op.widthMm * ratio)),
      },
      rescaledBase,
    ),
  );

  rescaledBase.furniture = room.furniture.map((item) =>
    clampFurnitureToRoom(
      {
        ...item,
        xMm: toIntMm(item.xMm * ratio),
        yMm: toIntMm(item.yMm * ratio),
        widthMm: Math.max(200, toIntMm(item.widthMm * ratio)),
        depthMm: Math.max(200, toIntMm(item.depthMm * ratio)),
      },
      rescaledBase,
    ),
  );

  return rescaledBase;
}

