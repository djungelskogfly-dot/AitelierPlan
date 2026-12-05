/**
 * Canonical data model for Atelier Plan (Home Space Planner).
 *
 * Coordinate convention:
 * - Origin (0, 0) is the interior top-left (North-West) corner of each room.
 * - All spatial dimensions, wall lengths, openings, positions, and furniture sizes
 *   are stored strictly as integer millimetres (mm).
 * - In 2D plan view: +X runs right (East), +Y runs down (South).
 * - In 3D visualiser: 2D (x, y) maps to 3D (x / 1000, z / 1000) in metres,
 *   and vertical height/elevation maps to 3D +Y (mm / 1000).
 */

export type WizardStepId =
  | 'capture'
  | 'lifestyle'
  | 'plan2d'
  | 'visualiser3d'
  | 'export';

export type WallSide = 'north' | 'east' | 'south' | 'west';

export interface Point2DMm {
  /** Integer millimetres from room top-left (0, 0) along the X axis */
  x: number;
  /** Integer millimetres from room top-left (0, 0) along the Y axis */
  y: number;
}

export interface WallSegment {
  id: string;
  side: WallSide;
  label: string;
  startMm: Point2DMm;
  endMm: Point2DMm;
  /** Integer millimetres */
  lengthMm: number;
  /** Integer millimetres */
  thicknessMm: number;
  /** Integer millimetres */
  heightMm: number;
}

export type OpeningType = 'door' | 'window' | 'archway';

export type DoorSwingDirection =
  | 'inward-left'
  | 'inward-right'
  | 'outward-left'
  | 'outward-right';

export interface RoomOpening {
  id: string;
  type: OpeningType;
  label: string;
  wallSide: WallSide;
  /**
   * Distance in integer millimetres from the start of the wall segment:
   * - north/south walls: measured left-to-right from x = 0
   * - west/east walls: measured top-to-bottom from y = 0
   */
  offsetFromStartMm: number;
  /** Clear opening width in integer millimetres */
  widthMm: number;
  /** Opening height in integer millimetres */
  heightMm: number;
  /** Vertical distance from finished floor to bottom of opening (0 for doors) in integer millimetres */
  sillHeightMm: number;
  /** Applicable when type === 'door' */
  swingDirection?: DoorSwingDirection;
}

export type FurnitureCategory =
  | 'sofa'
  | 'armchair'
  | 'coffee_table'
  | 'media_console'
  | 'side_table'
  | 'bookshelf'
  | 'rug'
  | 'dining_table'
  | 'dining_chair'
  | 'bed'
  | 'nightstand'
  | 'wardrobe'
  | 'desk'
  | 'office_chair'
  | 'lamp'
  | 'plant';

export interface FurnitureItem {
  id: string;
  name: string;
  category: FurnitureCategory;
  /** Top-left footprint X position in integer millimetres from (0, 0) origin */
  xMm: number;
  /** Top-left footprint Y position in integer millimetres from (0, 0) origin */
  yMm: number;
  /** Local frontage width in integer millimetres (before rotation) */
  widthMm: number;
  /** Local depth in integer millimetres (before rotation) */
  depthMm: number;
  /** Vertical height in integer millimetres */
  heightMm: number;
  /** Elevation above finished floor in integer millimetres (0 = floor-resting) */
  elevationMm: number;
  /** Clockwise rotation in degrees in 2D plan view (0, 90, 180, 270) */
  rotationDeg: number;
  /** Whether the user has marked this item as a favourite */
  isFavourite?: boolean;
  notes?: string;
}

export interface Room {
  id: string;
  name: string;
  /** Interior room width (X axis, West to East) in integer millimetres */
  widthMm: number;
  /** Interior room depth (Y axis, North to South) in integer millimetres */
  depthMm: number;
  /** Floor-to-ceiling height in integer millimetres */
  ceilingHeightMm: number;
  /** Structural wall thickness in integer millimetres */
  wallThicknessMm: number;
  /** Canonical perimeter walls derived from room dimensions */
  walls: WallSegment[];
  /** Doors, windows, and archways positioned on perimeter walls */
  openings: RoomOpening[];
  /** Furniture items positioned inside the room in integer millimetres */
  furniture: FurnitureItem[];
}

export type CalibrationSource =
  | 'sample_preset'
  | 'manual_entry'
  | 'reference_object'
  | 'floorplan_upload'
  | 'lidar_scan';

export interface ScaleCalibration {
  /** Calibration confidence between 0 and 1 */
  confidence: number;
  /** Provenance of the current scale measurement */
  calibrationSource: CalibrationSource;
  /** Reference known length used to establish scale, in integer millimetres */
  referenceMeasureMm: number;
  /** Optional human-readable description of the reference object (e.g. "Standard doorway") */
  referenceLabel?: string;
  /** Flag indicating whether the user still needs to verify measurements on site */
  needsUserVerification: boolean;
}

export type HouseholdMode = 'Single' | 'Couple' | 'Family';

export type RoomTypeOption =
  | 'Living Room'
  | 'Bedroom'
  | 'Home Office'
  | 'Dining Room';

export type LifestyleHabit =
  | 'Work from home'
  | 'Hosting guests'
  | 'Kids play zone'
  | 'Pet friendly'
  | 'Extra storage'
  | 'TV/Movie nights'
  | 'Reading nook';

export interface LifestyleIntake {
  householdMode: HouseholdMode;
  roomType: RoomTypeOption;
  habits: LifestyleHabit[];
  wishlistNotes: string;
}

export interface SpacePlanOption {
  id: string;
  name: string;
  rationale: string;
  furniture: FurnitureItem[];
}

export interface SpaceProject {
  id: string;
  name: string;
  schemaVersion: number;
  updatedAt: string;
  activeStep: WizardStepId;
  scaleCalibration: ScaleCalibration;
  lifestyle: LifestyleIntake;
  /** Top-level rooms[] array (MVP single room, extensible to multi-room) */
  rooms: Room[];
  /** Up to 3 generated space plan options from Step 2 -> Step 3 */
  generatedPlans: SpacePlanOption[];
  /** Currently selected plan option id, if loaded from generatedPlans */
  selectedPlanId: string | null;
}
