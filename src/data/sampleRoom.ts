import type {
  FurnitureCategory,
  FurnitureItem,
  HouseholdMode,
  LifestyleHabit,
  LifestyleIntake,
  Room,
  RoomTypeOption,
  SpaceProject,
} from '../types/space';
import { buildRectangularWalls } from '../utils/geometry';

export const PROJECT_STORAGE_KEY = 'atelier_plan_active_project_v1';

export const HOUSEHOLD_MODES: HouseholdMode[] = ['Single', 'Couple', 'Family'];

export const ROOM_TYPE_OPTIONS: RoomTypeOption[] = [
  'Living Room',
  'Bedroom',
  'Home Office',
  'Dining Room',
];

export const LIFESTYLE_HABITS: LifestyleHabit[] = [
  'Work from home',
  'Hosting guests',
  'Kids play zone',
  'Pet friendly',
  'Extra storage',
  'TV/Movie nights',
  'Reading nook',
];

export function createSampleLivingRoom(): Room {
  const widthMm = 4800;
  const depthMm = 3600;
  const ceilingHeightMm = 2600;
  const wallThicknessMm = 150;

  return {
    id: 'room-living-1',
    name: 'Living Room',
    widthMm,
    depthMm,
    ceilingHeightMm,
    wallThicknessMm,
    walls: buildRectangularWalls(widthMm, depthMm, ceilingHeightMm, wallThicknessMm),
    openings: [
      {
        id: 'opening-window-1',
        type: 'window',
        label: 'North Bay Window',
        wallSide: 'north',
        offsetFromStartMm: 1200,
        widthMm: 2400,
        heightMm: 1550,
        sillHeightMm: 750,
      },
      {
        id: 'opening-door-1',
        type: 'door',
        label: 'Hallway Entrance Door',
        wallSide: 'west',
        offsetFromStartMm: 2450,
        widthMm: 900,
        heightMm: 2100,
        sillHeightMm: 0,
        swingDirection: 'inward-right',
      },
    ],
    furniture: [
      {
        id: 'furn-rug-1',
        name: 'Woven Area Rug',
        category: 'rug',
        xMm: 2150,
        yMm: 600,
        widthMm: 1700,
        depthMm: 2400,
        heightMm: 16,
        elevationMm: 0,
        rotationDeg: 0,
      },
      {
        id: 'furn-media-1',
        name: 'Media Console',
        category: 'media_console',
        xMm: 4310,
        yMm: 900,
        widthMm: 1800,
        depthMm: 440,
        heightMm: 540,
        elevationMm: 0,
        rotationDeg: 90,
      },
      {
        id: 'furn-sofa-1',
        name: 'Three-Seater Sofa',
        category: 'sofa',
        xMm: 1550,
        yMm: 700,
        widthMm: 2200,
        depthMm: 920,
        heightMm: 820,
        elevationMm: 0,
        rotationDeg: 270,
        isFavourite: true,
      },
      {
        id: 'furn-coffee-1',
        name: 'Low Coffee Table',
        category: 'coffee_table',
        xMm: 2900,
        yMm: 1200,
        widthMm: 1200,
        depthMm: 650,
        heightMm: 420,
        elevationMm: 0,
        rotationDeg: 270,
      },
      {
        id: 'furn-armchair-1',
        name: 'Reading Armchair',
        category: 'armchair',
        xMm: 2750,
        yMm: 100,
        widthMm: 840,
        depthMm: 820,
        heightMm: 800,
        elevationMm: 0,
        rotationDeg: 0,
        isFavourite: true,
      },
      {
        id: 'furn-sidetable-1',
        name: 'Round Side Table',
        category: 'side_table',
        xMm: 1550,
        yMm: 2970,
        widthMm: 480,
        depthMm: 480,
        heightMm: 520,
        elevationMm: 0,
        rotationDeg: 0,
      },
      {
        id: 'furn-lamp-1',
        name: 'Standing Floor Lamp',
        category: 'lamp',
        xMm: 3680,
        yMm: 100,
        widthMm: 380,
        depthMm: 380,
        heightMm: 1580,
        elevationMm: 0,
        rotationDeg: 0,
      },
      {
        id: 'furn-bookshelf-1',
        name: 'Tall Bookshelf',
        category: 'bookshelf',
        xMm: 50,
        yMm: 450,
        widthMm: 1200,
        depthMm: 360,
        heightMm: 1920,
        elevationMm: 0,
        rotationDeg: 270,
      },
    ],
  };
}

export function createBlankRoom(name = 'New Room', widthMm = 4200, depthMm = 3400): Room {
  const ceilingHeightMm = 2600;
  const wallThicknessMm = 150;
  return {
    id: `room-${Date.now()}`,
    name,
    widthMm,
    depthMm,
    ceilingHeightMm,
    wallThicknessMm,
    walls: buildRectangularWalls(widthMm, depthMm, ceilingHeightMm, wallThicknessMm),
    openings: [
      {
        id: `opening-door-${Date.now()}`,
        type: 'door',
        label: 'Entrance Door',
        wallSide: 'west',
        offsetFromStartMm: Math.max(300, depthMm - 1150),
        widthMm: 860,
        heightMm: 2050,
        sillHeightMm: 0,
        swingDirection: 'inward-right',
      },
    ],
    furniture: [],
  };
}

export const DEFAULT_LIFESTYLE: LifestyleIntake = {
  householdMode: 'Couple',
  roomType: 'Living Room',
  habits: ['Hosting guests', 'TV/Movie nights', 'Reading nook'],
  wishlistNotes:
    'Keep clear circulation from the entrance doorway towards the natural daylight by the window.',
};

export function createSampleProject(): SpaceProject {
  return {
    id: 'project-sample-living',
    name: 'Sample Living Room',
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    activeStep: 'capture',
    scaleCalibration: {
      confidence: 0.96,
      calibrationSource: 'sample_preset',
      referenceMeasureMm: 4800,
      referenceLabel: 'North wall interior span',
      needsUserVerification: false,
    },
    lifestyle: { ...DEFAULT_LIFESTYLE },
    rooms: [createSampleLivingRoom()],
    generatedPlans: [],
    selectedPlanId: null,
  };
}

export const FURNITURE_CATALOGUE: Array<{
  category: FurnitureCategory;
  label: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}> = [
  { category: 'sofa', label: 'Three-Seater Sofa', widthMm: 2200, depthMm: 920, heightMm: 820 },
  { category: 'armchair', label: 'Lounge Armchair', widthMm: 840, depthMm: 860, heightMm: 800 },
  { category: 'coffee_table', label: 'Coffee Table', widthMm: 1200, depthMm: 650, heightMm: 420 },
  { category: 'media_console', label: 'Media Console', widthMm: 1800, depthMm: 440, heightMm: 540 },
  { category: 'side_table', label: 'Side Table', widthMm: 480, depthMm: 480, heightMm: 520 },
  { category: 'bookshelf', label: 'Bookshelf', widthMm: 1000, depthMm: 360, heightMm: 1920 },
  { category: 'dining_table', label: 'Dining Table', widthMm: 1600, depthMm: 900, heightMm: 750 },
  { category: 'dining_chair', label: 'Dining Chair', widthMm: 480, depthMm: 520, heightMm: 820 },
  { category: 'bed', label: 'King Bed', widthMm: 1600, depthMm: 2100, heightMm: 1050 },
  { category: 'nightstand', label: 'Bedside Table', widthMm: 500, depthMm: 420, heightMm: 550 },
  { category: 'wardrobe', label: 'Double Wardrobe', widthMm: 1500, depthMm: 600, heightMm: 2200 },
  { category: 'desk', label: 'Work Desk', widthMm: 1400, depthMm: 700, heightMm: 740 },
  { category: 'office_chair', label: 'Task Chair', widthMm: 620, depthMm: 620, heightMm: 960 },
  { category: 'rug', label: 'Area Rug', widthMm: 2400, depthMm: 1700, heightMm: 16 },
  { category: 'lamp', label: 'Floor Lamp', widthMm: 380, depthMm: 380, heightMm: 1580 },
  { category: 'plant', label: 'Potted Plant', widthMm: 450, depthMm: 450, heightMm: 1250 },
];

export function createFurnitureFromCatalogue(
  category: FurnitureCategory,
  room: Room,
): FurnitureItem {
  const preset =
    FURNITURE_CATALOGUE.find((item) => item.category === category) ??
    FURNITURE_CATALOGUE[0];

  const xMm = Math.max(0, Math.round((room.widthMm - preset.widthMm) / 2 / 50) * 50);
  const yMm = Math.max(0, Math.round((room.depthMm - preset.depthMm) / 2 / 50) * 50);

  return {
    id: `furn-${category}-${Date.now()}`,
    name: preset.label,
    category: preset.category,
    xMm,
    yMm,
    widthMm: preset.widthMm,
    depthMm: preset.depthMm,
    heightMm: preset.heightMm,
    elevationMm: 0,
    rotationDeg: 0,
  };
}

function normaliseLifestyle(raw: unknown): LifestyleIntake {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_LIFESTYLE };
  }
  const obj = raw as Record<string, unknown>;
  const householdMode = HOUSEHOLD_MODES.includes(obj.householdMode as HouseholdMode)
    ? (obj.householdMode as HouseholdMode)
    : DEFAULT_LIFESTYLE.householdMode;

  const roomType = ROOM_TYPE_OPTIONS.includes(obj.roomType as RoomTypeOption)
    ? (obj.roomType as RoomTypeOption)
    : DEFAULT_LIFESTYLE.roomType;

  const habits = Array.isArray(obj.habits)
    ? (obj.habits.filter((h) =>
        LIFESTYLE_HABITS.includes(h as LifestyleHabit),
      ) as LifestyleHabit[])
    : [...DEFAULT_LIFESTYLE.habits];

  const wishlistNotes =
    typeof obj.wishlistNotes === 'string'
      ? obj.wishlistNotes
      : typeof obj.notes === 'string'
        ? obj.notes
        : DEFAULT_LIFESTYLE.wishlistNotes;

  return {
    householdMode,
    roomType,
    habits,
    wishlistNotes,
  };
}

export function loadProjectFromStorage(): SpaceProject {
  if (typeof window === 'undefined') {
    return createSampleProject();
  }
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) {
      return createSampleProject();
    }
    const parsed = JSON.parse(raw) as Partial<SpaceProject>;
    if (
      !parsed ||
      !Array.isArray(parsed.rooms) ||
      parsed.rooms.length === 0 ||
      !parsed.scaleCalibration
    ) {
      return createSampleProject();
    }
    return {
      ...createSampleProject(),
      ...parsed,
      schemaVersion: 2,
      lifestyle: normaliseLifestyle(parsed.lifestyle),
      generatedPlans: Array.isArray(parsed.generatedPlans) ? parsed.generatedPlans : [],
      selectedPlanId:
        typeof parsed.selectedPlanId === 'string' ? parsed.selectedPlanId : null,
    };
  } catch {
    return createSampleProject();
  }
}

export function saveProjectToStorage(project: SpaceProject): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}
