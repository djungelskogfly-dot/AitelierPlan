import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import type {
  CalibrationSource,
  DoorSwingDirection,
  FurnitureCategory,
  FurnitureItem,
  Room,
  RoomOpening,
  ScaleCalibration,
  WallSide,
} from '../src/types/space.ts';
import {
  buildRectangularWalls,
  clampFurnitureToRoom,
  clampOpeningToRoom,
  toIntMm,
} from '../src/utils/geometry.ts';
import { resolveLayoutCollisions } from '../src/utils/layoutSolver.ts';

export const MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

/** Detect an allowed media MIME type strictly from file magic bytes */
export function detectMimeFromSignature(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;

  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'video/webm';
  }
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }

  return null;
}

/** Verify and normalise declared MIME against actual file magic bytes */
export function resolveVerifiedMimeType(
  buffer: Buffer,
  declaredMime?: string,
): string | null {
  const detected = detectMimeFromSignature(buffer);
  if (!detected || !ALLOWED_MIME_TYPES.has(detected)) {
    return null;
  }

  const normDeclared = (declaredMime ?? '').toLowerCase().trim();
  // Allow empty/generic browser MIME or non-standard image/jpg alias as long as magic bytes match
  if (
    !normDeclared ||
    normDeclared === 'application/octet-stream' ||
    normDeclared === 'image/jpg'
  ) {
    return detected;
  }

  // Allow MP4/QuickTime interchangeably when container has ISO BMFF ftyp header
  if (
    (normDeclared === 'video/mp4' || normDeclared === 'video/quicktime') &&
    (detected === 'video/mp4' || detected === 'video/quicktime')
  ) {
    return detected;
  }

  if (normDeclared === detected) {
    return detected;
  }

  return null;
}

const VALID_WALL_SIDES = new Set<WallSide>(['north', 'east', 'south', 'west']);
const VALID_OPENING_TYPES = new Set(['door', 'window', 'archway']);
const VALID_SWING_DIRS = new Set<DoorSwingDirection>([
  'inward-left',
  'inward-right',
  'outward-left',
  'outward-right',
]);
const VALID_FURNITURE_CATEGORIES = new Set<FurnitureCategory>([
  'sofa',
  'armchair',
  'coffee_table',
  'media_console',
  'side_table',
  'bookshelf',
  'rug',
  'dining_table',
  'dining_chair',
  'bed',
  'nightstand',
  'wardrobe',
  'desk',
  'office_chair',
  'lamp',
  'plant',
]);
const VALID_CALIBRATION_SOURCES = new Set<CalibrationSource>([
  'floorplan_upload',
  'reference_object',
  'manual_entry',
  'lidar_scan',
  'sample_preset',
]);

const SPACE_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    projectName: {
      type: Type.STRING,
      description: 'Short descriptive name for the captured space (British English).',
    },
    extractionNotes: {
      type: Type.STRING,
      description:
        'Brief plain-English architectural note summarising what was observed and any assumptions made.',
    },
    scaleCalibration: {
      type: Type.OBJECT,
      properties: {
        confidence: {
          type: Type.NUMBER,
          description: 'Confidence score between 0.0 and 1.0.',
        },
        calibrationSource: {
          type: Type.STRING,
          enum: ['floorplan_upload', 'reference_object', 'manual_entry', 'lidar_scan'],
          description: 'How scale was estimated from the uploaded media.',
        },
        referenceMeasureMm: {
          type: Type.INTEGER,
          description:
            'Primary known or estimated reference span in integer millimetres (e.g. main wall width or standard 900 mm doorway).',
        },
        referenceLabel: {
          type: Type.STRING,
          description: 'Human-readable description of the reference measurement.',
        },
        needsUserVerification: {
          type: Type.BOOLEAN,
          description:
            'True whenever dimensions were estimated visually or could benefit from tape-measure confirmation.',
        },
      },
      required: [
        'confidence',
        'calibrationSource',
        'referenceMeasureMm',
        'referenceLabel',
        'needsUserVerification',
      ],
    },
    rooms: {
      type: Type.ARRAY,
      description: 'Array containing exactly one extracted primary room.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Room name (e.g. Living Room, Kitchen Diner, Principal Bedroom).',
          },
          widthMm: {
            type: Type.INTEGER,
            description:
              'Interior room width along X axis (West to East) in integer millimetres.',
          },
          depthMm: {
            type: Type.INTEGER,
            description:
              'Interior room depth along Y axis (North to South) in integer millimetres.',
          },
          ceilingHeightMm: {
            type: Type.INTEGER,
            description:
              'Floor-to-ceiling height in integer millimetres. Use 2600 if unknown.',
          },
          wallThicknessMm: {
            type: Type.INTEGER,
            description:
              'Structural wall thickness in integer millimetres. Use 150 if unknown.',
          },
          openings: {
            type: Type.ARRAY,
            description: 'Doors, windows, and archways positioned on perimeter walls.',
            items: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  enum: ['door', 'window', 'archway'],
                },
                label: { type: Type.STRING },
                wallSide: {
                  type: Type.STRING,
                  enum: ['north', 'east', 'south', 'west'],
                },
                offsetFromStartMm: {
                  type: Type.INTEGER,
                  description:
                    'Offset in integer mm from x=0 (for north/south walls) or y=0 (for west/east walls).',
                },
                widthMm: { type: Type.INTEGER },
                heightMm: { type: Type.INTEGER },
                sillHeightMm: {
                  type: Type.INTEGER,
                  description: '0 for doors/archways; typically 700-950 for windows.',
                },
                swingDirection: {
                  type: Type.STRING,
                  enum: ['inward-left', 'inward-right', 'outward-left', 'outward-right'],
                  description: 'Door leaf swing direction when type is door.',
                },
              },
              required: [
                'type',
                'label',
                'wallSide',
                'offsetFromStartMm',
                'widthMm',
                'heightMm',
                'sillHeightMm',
              ],
            },
          },
          furniture: {
            type: Type.ARRAY,
            description:
              'Visible furniture items placed inside the room in integer millimetres from top-left (0, 0) origin.',
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: [
                    'sofa',
                    'armchair',
                    'coffee_table',
                    'media_console',
                    'side_table',
                    'bookshelf',
                    'rug',
                    'dining_table',
                    'dining_chair',
                    'bed',
                    'nightstand',
                    'wardrobe',
                    'desk',
                    'office_chair',
                    'lamp',
                    'plant',
                  ],
                },
                xMm: { type: Type.INTEGER },
                yMm: { type: Type.INTEGER },
                widthMm: { type: Type.INTEGER },
                depthMm: { type: Type.INTEGER },
                heightMm: { type: Type.INTEGER },
                elevationMm: { type: Type.INTEGER },
                rotationDeg: {
                  type: Type.INTEGER,
                  description: '0, 90, 180, or 270 degrees clockwise in 2D plan view.',
                },
              },
              required: [
                'name',
                'category',
                'xMm',
                'yMm',
                'widthMm',
                'depthMm',
                'heightMm',
                'elevationMm',
                'rotationDeg',
              ],
            },
          },
        },
        required: [
          'name',
          'widthMm',
          'depthMm',
          'ceilingHeightMm',
          'wallThicknessMm',
          'openings',
          'furniture',
        ],
      },
    },
  },
  required: ['projectName', 'extractionNotes', 'scaleCalibration', 'rooms'],
};

interface RawExtractionPayload {
  projectName?: unknown;
  extractionNotes?: unknown;
  scaleCalibration?: Record<string, unknown>;
  rooms?: Array<Record<string, unknown>>;
}

export interface SpaceExtractionResult {
  projectName: string;
  extractionNotes: string;
  scaleCalibration: ScaleCalibration;
  rooms: Room[];
}

function normaliseRotation(deg: number): number {
  const snapped = Math.round(deg / 90) * 90;
  return ((snapped % 360) + 360) % 360;
}

function parseJsonPayload(rawText: string): RawExtractionPayload {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as RawExtractionPayload;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as RawExtractionPayload;
    }
    throw new Error('Could not parse structured room JSON from model output.');
  }
}

function sanitizeExtraction(
  raw: RawExtractionPayload,
  mimeType: string,
): SpaceExtractionResult {
  const rawRoom = Array.isArray(raw.rooms) && raw.rooms.length > 0 ? raw.rooms[0] : null;
  if (!rawRoom) {
    throw new Error('The model did not return a room geometry.');
  }

  const widthMm = Math.min(14000, Math.max(1800, toIntMm(Number(rawRoom.widthMm) || 4400)));
  const depthMm = Math.min(14000, Math.max(1800, toIntMm(Number(rawRoom.depthMm) || 3500)));
  const rawCeiling = Number(rawRoom.ceilingHeightMm);
  const ceilingHeightMm =
    Number.isFinite(rawCeiling) && rawCeiling >= 2100 && rawCeiling <= 4800
      ? toIntMm(rawCeiling)
      : 2600;
  const rawWallT = Number(rawRoom.wallThicknessMm);
  const wallThicknessMm =
    Number.isFinite(rawWallT) && rawWallT >= 80 && rawWallT <= 450
      ? toIntMm(rawWallT)
      : 150;

  const baseRoom: Room = {
    id: `room-extracted-${Date.now()}`,
    name:
      typeof rawRoom.name === 'string' && rawRoom.name.trim().length > 0
        ? rawRoom.name.trim().slice(0, 64)
        : 'Captured Room',
    widthMm,
    depthMm,
    ceilingHeightMm,
    wallThicknessMm,
    walls: buildRectangularWalls(widthMm, depthMm, ceilingHeightMm, wallThicknessMm),
    openings: [],
    furniture: [],
  };

  const rawOpenings = Array.isArray(rawRoom.openings) ? rawRoom.openings : [];
  const openings: RoomOpening[] = rawOpenings
    .slice(0, 16)
    .map((entry, idx): RoomOpening | null => {
      if (!entry || typeof entry !== 'object') return null;
      const o = entry as Record<string, unknown>;
      const type = VALID_OPENING_TYPES.has(String(o.type))
        ? (String(o.type) as RoomOpening['type'])
        : 'window';
      const wallSide = VALID_WALL_SIDES.has(String(o.wallSide) as WallSide)
        ? (String(o.wallSide) as WallSide)
        : 'north';
      const defaultWidth = type === 'door' ? 860 : 1600;
      const defaultHeight = type === 'door' ? 2050 : 1400;
      const defaultSill = type === 'window' ? 800 : 0;

      const swingRaw = String(o.swingDirection ?? '');
      const swingDirection: DoorSwingDirection | undefined =
        type === 'door'
          ? VALID_SWING_DIRS.has(swingRaw as DoorSwingDirection)
            ? (swingRaw as DoorSwingDirection)
            : 'inward-right'
          : undefined;

      const candidate: RoomOpening = {
        id: `opening-ext-${Date.now()}-${idx}`,
        type,
        label:
          typeof o.label === 'string' && o.label.trim().length > 0
            ? o.label.trim().slice(0, 48)
            : type === 'door'
              ? `Door ${idx + 1}`
              : type === 'window'
                ? `Window ${idx + 1}`
                : `Archway ${idx + 1}`,
        wallSide,
        offsetFromStartMm: toIntMm(Number(o.offsetFromStartMm) || 500),
        widthMm: toIntMm(Number(o.widthMm) || defaultWidth),
        heightMm: toIntMm(Number(o.heightMm) || defaultHeight),
        sillHeightMm: type === 'window' ? toIntMm(Number(o.sillHeightMm) || defaultSill) : 0,
        ...(swingDirection ? { swingDirection } : {}),
      };

      return clampOpeningToRoom(candidate, baseRoom);
    })
    .filter((item): item is RoomOpening => item !== null);

  const rawFurniture = Array.isArray(rawRoom.furniture) ? rawRoom.furniture : [];
  const furniture: FurnitureItem[] = rawFurniture
    .slice(0, 24)
    .map((entry, idx): FurnitureItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const f = entry as Record<string, unknown>;
      const category = VALID_FURNITURE_CATEGORIES.has(
        String(f.category) as FurnitureCategory,
      )
        ? (String(f.category) as FurnitureCategory)
        : 'side_table';

      const candidate: FurnitureItem = {
        id: `furn-ext-${Date.now()}-${idx}`,
        name:
          typeof f.name === 'string' && f.name.trim().length > 0
            ? f.name.trim().slice(0, 48)
            : category.replace(/_/g, ' '),
        category,
        xMm: toIntMm(Number(f.xMm) || 400),
        yMm: toIntMm(Number(f.yMm) || 400),
        widthMm: Math.min(widthMm - 100, Math.max(250, toIntMm(Number(f.widthMm) || 800))),
        depthMm: Math.min(depthMm - 100, Math.max(250, toIntMm(Number(f.depthMm) || 600))),
        heightMm: Math.min(
          ceilingHeightMm - 100,
          Math.max(12, toIntMm(Number(f.heightMm) || 750)),
        ),
        elevationMm: Math.max(0, toIntMm(Number(f.elevationMm) || 0)),
        rotationDeg: normaliseRotation(Number(f.rotationDeg) || 0),
      };

      return clampFurnitureToRoom(candidate, baseRoom);
    })
    .filter((item): item is FurnitureItem => item !== null);

  baseRoom.openings = openings;
  baseRoom.furniture = resolveLayoutCollisions(furniture, baseRoom);

  const rawCal = raw.scaleCalibration ?? {};
  const rawSource = String(rawCal.calibrationSource ?? '');
  const defaultSource: CalibrationSource =
    mimeType === 'application/pdf' ? 'floorplan_upload' : 'reference_object';
  const calibrationSource: CalibrationSource = VALID_CALIBRATION_SOURCES.has(
    rawSource as CalibrationSource,
  )
    ? (rawSource as CalibrationSource)
    : defaultSource;

  const rawConf = Number(rawCal.confidence);
  const confidence = Number.isFinite(rawConf)
    ? Math.min(1, Math.max(0.15, Number(rawConf.toFixed(2))))
    : 0.72;

  const refMeasure = toIntMm(Number(rawCal.referenceMeasureMm) || widthMm);
  const scaleCalibration: ScaleCalibration = {
    confidence,
    calibrationSource,
    referenceMeasureMm: Math.min(20000, Math.max(300, refMeasure)),
    referenceLabel:
      typeof rawCal.referenceLabel === 'string' && rawCal.referenceLabel.trim().length > 0
        ? rawCal.referenceLabel.trim().slice(0, 80)
        : 'Estimated primary room width',
    needsUserVerification:
      typeof rawCal.needsUserVerification === 'boolean'
        ? rawCal.needsUserVerification
        : true,
  };

  return {
    projectName:
      typeof raw.projectName === 'string' && raw.projectName.trim().length > 0
        ? raw.projectName.trim().slice(0, 64)
        : baseRoom.name,
    extractionNotes:
      typeof raw.extractionNotes === 'string' && raw.extractionNotes.trim().length > 0
        ? raw.extractionNotes.trim().slice(0, 320)
        : 'Room envelope and openings extracted. Confirm the main room width below to lock scale.',
    scaleCalibration,
    rooms: [baseRoom],
  };
}

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets.',
    );
    (err as Error & { statusCode?: number }).statusCode = 500;
    throw err;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export async function extractSpaceFromMedia(params: {
  buffer: Buffer;
  mimeType: string;
  mediaKind?: string;
  userNotes?: string;
}): Promise<SpaceExtractionResult> {
  const ai = getGeminiClient();
  const base64Data = params.buffer.toString('base64');

  const safeNotes = (params.userNotes ?? '').trim().slice(0, 400);
  const mediaHint =
    params.mediaKind === 'floorplan'
      ? 'This upload is an architectural floor plan.'
      : params.mediaKind === 'video'
        ? 'This upload is a short room walkthrough video clip.'
        : 'This upload is a room photograph.';

  const promptText = [
    mediaHint,
    'Extract the single primary room into the canonical integer-millimetre JSON schema.',
    'If the floor plan shows an entire flat or house with multiple rooms, extract the primary Living Room (or whichever specific room the user context note names) using that room’s printed millimetre dimensions.',
    'Coordinate rules:',
    '- Origin (0, 0) is the interior top-left (North-West) corner of the room.',
    '- North wall runs along y=0 from x=0 to x=widthMm.',
    '- South wall runs along y=depthMm from x=0 to x=widthMm.',
    '- West wall runs along x=0 from y=0 to y=depthMm.',
    '- East wall runs along x=widthMm from y=0 to y=depthMm.',
    '- All wall lengths, opening offsets, widths, heights, sill heights, and furniture xMm/yMm/sizes must be integer millimetres.',
    '- If ceiling height is not explicitly printed or measurable, set ceilingHeightMm to 2600.',
    '- Include doors with realistic swingDirection (inward-left, inward-right, outward-left, outward-right) and windows with realistic sillHeightMm.',
    '- Extract any clearly visible major furniture items (sofa, armchair, coffee_table, media_console, dining_table, bookshelf, rug, side_table, lamp, plant) with non-overlapping integer millimetre positions inside the room.',
    '- Populate scaleCalibration accurately: if printed dimensions exist on a floor plan, use calibrationSource "floorplan_upload" with higher confidence; if estimated from a photo or video using standard objects (e.g. ~900 mm doorway or ~2100 mm door height), use calibrationSource "reference_object" and set needsUserVerification to true.',
    '- Use British English spelling in labels and extractionNotes.',
    safeNotes ? `User context note: ${safeNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: base64Data,
              },
            },
            {
              text: promptText,
            },
          ],
        },
        config: {
          systemInstruction:
            'You are a precision British architectural surveyor converting floor plans, room photographs, and short walkthrough clips into clean integer-millimetre room geometry JSON.',
          responseMimeType: 'application/json',
          responseSchema: SPACE_EXTRACTION_SCHEMA,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const jsonText = (response.text ?? '').trim();
      if (!jsonText) {
        throw new Error('Gemini returned an empty response for this upload.');
      }

      const parsed = parseJsonPayload(jsonText);
      return sanitizeExtraction(parsed, params.mimeType);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET/i.test(msg);
      if (attempt < maxAttempts && isTransient) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        continue;
      }
      break;
    }
  }

  throw lastError;
}
