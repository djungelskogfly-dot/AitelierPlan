import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import type {
  FurnitureCategory,
  FurnitureItem,
  HouseholdMode,
  LifestyleHabit,
  LifestyleIntake,
  Room,
  RoomTypeOption,
  SpacePlanOption,
} from '../src/types/space.ts';
import {
  buildRectangularWalls,
  clampFurnitureToRoom,
  clampOpeningToRoom,
  toIntMm,
} from '../src/utils/geometry.ts';
import { getOpeningKeepOutZones } from '../src/utils/layoutSolver.ts';
import {
  analyseRoomArchitecture,
  composeArchitecturalLayout,
  type LayoutArchetype,
} from '../src/utils/interiorPlanner.ts';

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

const VALID_HOUSEHOLD_MODES = new Set<HouseholdMode>(['Single', 'Couple', 'Family']);
const VALID_ROOM_TYPES = new Set<RoomTypeOption>([
  'Living Room',
  'Bedroom',
  'Home Office',
  'Dining Room',
]);
const VALID_HABITS = new Set<LifestyleHabit>([
  'Work from home',
  'Hosting guests',
  'Kids play zone',
  'Pet friendly',
  'Extra storage',
  'TV/Movie nights',
  'Reading nook',
]);

const SPACE_PLANS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    plans: {
      type: Type.ARRAY,
      description: 'Exactly 3 distinct architectural furniture layout options.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Short memorable layout option name (2 to 4 words).',
          },
          rationale: {
            type: Type.STRING,
            description:
              'Exactly 2 concise sentences in British English explaining how this layout supports the household mode, chosen habits, and room openings.',
          },
          furniture: {
            type: Type.ARRAY,
            description:
              'Complete list of furniture items placed inside the room in integer millimetres from the top-left (0, 0) origin.',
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
                xMm: {
                  type: Type.INTEGER,
                  description: 'Top-left footprint X coordinate in integer millimetres.',
                },
                yMm: {
                  type: Type.INTEGER,
                  description: 'Top-left footprint Y coordinate in integer millimetres.',
                },
                widthMm: {
                  type: Type.INTEGER,
                  description: 'Local frontage width in integer millimetres (before rotation).',
                },
                depthMm: {
                  type: Type.INTEGER,
                  description: 'Local depth in integer millimetres (before rotation).',
                },
                heightMm: {
                  type: Type.INTEGER,
                  description: 'Vertical height in integer millimetres.',
                },
                rotationDeg: {
                  type: Type.INTEGER,
                  enum: ['0', '90', '180', '270'],
                  description:
                    'Clockwise rotation in degrees (0 = front faces South/+Y, 90 = front faces West/-X, 180 = front faces North/-Y, 270 = front faces East/+X).',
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
                'rotationDeg',
              ],
            },
          },
        },
        required: ['name', 'rationale', 'furniture'],
      },
    },
  },
  required: ['plans'],
};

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

function normaliseRotation(deg: unknown): number {
  const numeric = Number(deg);
  if (!Number.isFinite(numeric)) return 0;
  const snapped = Math.round(numeric / 90) * 90;
  return ((snapped % 360) + 360) % 360;
}

function parseJsonResponse(rawText: string): { plans?: Array<Record<string, unknown>> } {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as { plans?: Array<Record<string, unknown>> };
  } catch {
    const first = unfenced.indexOf('{');
    const last = unfenced.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(unfenced.slice(first, last + 1)) as {
        plans?: Array<Record<string, unknown>>;
      };
    }
    throw new Error('Could not parse structured layout options from model output.');
  }
}

export function sanitizeRoomInput(raw: unknown): Room {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Room geometry is required to generate space plans.');
  }
  const r = raw as Record<string, unknown>;
  const widthMm = Math.min(20000, Math.max(1200, toIntMm(Number(r.widthMm) || 4800)));
  const depthMm = Math.min(20000, Math.max(1200, toIntMm(Number(r.depthMm) || 3600)));
  const ceilingHeightMm = Math.min(
    4800,
    Math.max(2100, toIntMm(Number(r.ceilingHeightMm) || 2600)),
  );
  const wallThicknessMm = Math.min(
    450,
    Math.max(80, toIntMm(Number(r.wallThicknessMm) || 150)),
  );

  const baseRoom: Room = {
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : 'room-1',
    name:
      typeof r.name === 'string' && r.name.trim()
        ? r.name.trim().slice(0, 64)
        : 'Room',
    widthMm,
    depthMm,
    ceilingHeightMm,
    wallThicknessMm,
    walls: buildRectangularWalls(widthMm, depthMm, ceilingHeightMm, wallThicknessMm),
    openings: [],
    furniture: [],
  };

  if (Array.isArray(r.openings)) {
    baseRoom.openings = r.openings
      .slice(0, 16)
      .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
      .map((o, idx) =>
        clampOpeningToRoom(
          {
            id: typeof o.id === 'string' ? o.id : `opening-${idx}`,
            type:
              o.type === 'door' || o.type === 'window' || o.type === 'archway'
                ? o.type
                : 'window',
            label:
              typeof o.label === 'string' && o.label.trim()
                ? o.label.trim().slice(0, 48)
                : 'Opening',
            wallSide:
              o.wallSide === 'north' ||
              o.wallSide === 'east' ||
              o.wallSide === 'south' ||
              o.wallSide === 'west'
                ? o.wallSide
                : 'north',
            offsetFromStartMm: toIntMm(Number(o.offsetFromStartMm) || 0),
            widthMm: toIntMm(Number(o.widthMm) || 900),
            heightMm: toIntMm(Number(o.heightMm) || 2000),
            sillHeightMm: toIntMm(Number(o.sillHeightMm) || 0),
            ...(o.type === 'door' &&
            (o.swingDirection === 'inward-left' ||
              o.swingDirection === 'inward-right' ||
              o.swingDirection === 'outward-left' ||
              o.swingDirection === 'outward-right')
              ? { swingDirection: o.swingDirection }
              : {}),
          },
          baseRoom,
        ),
      );
  }

  return baseRoom;
}

export function sanitizeIntakeInput(raw: unknown): LifestyleIntake {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const householdMode = VALID_HOUSEHOLD_MODES.has(obj.householdMode as HouseholdMode)
    ? (obj.householdMode as HouseholdMode)
    : 'Couple';
  const roomType = VALID_ROOM_TYPES.has(obj.roomType as RoomTypeOption)
    ? (obj.roomType as RoomTypeOption)
    : 'Living Room';
  const habits = Array.isArray(obj.habits)
    ? (obj.habits
        .filter((h) => VALID_HABITS.has(h as LifestyleHabit))
        .slice(0, 10) as LifestyleHabit[])
    : [];
  const wishlistNotes =
    typeof obj.wishlistNotes === 'string' ? obj.wishlistNotes.trim().slice(0, 600) : '';

  return {
    householdMode,
    roomType,
    habits,
    wishlistNotes,
  };
}

export async function generateThreeSpacePlans(params: {
  room: Room;
  lifestyle: LifestyleIntake;
}): Promise<{ plans: SpacePlanOption[] }> {
  const ai = getGeminiClient();
  const { room, lifestyle } = params;

  const openingKeepOutZones = getOpeningKeepOutZones(room);
  const archAnalysis = analyseRoomArchitecture(room);
  const floorAreaSqM = Number(((room.widthMm * room.depthMm) / 1_000_000).toFixed(1));
  const targetPieceRange =
    floorAreaSqM < 11 ? '5 to 6' : floorAreaSqM < 15 ? '6 to 8' : '7 to 9';

  const geometrySummary = {
    roomName: room.name,
    widthMm: room.widthMm,
    depthMm: room.depthMm,
    floorAreaSqM,
    ceilingHeightMm: room.ceilingHeightMm,
    wallThicknessMm: room.wallThicknessMm,
    architecturalWallHierarchy: {
      primaryGlareFreeFocalWall: archAnalysis.primaryFocalWall,
      secondaryAnchorWall: archAnalysis.secondaryAnchorWall,
      daylightWindowWall: archAnalysis.daylightWall,
      entryCirculationWalls: archAnalysis.entryWalls,
      unbrokenWallSegmentsMm: Object.fromEntries(
        (['north', 'east', 'south', 'west'] as const).map((side) => [
          side,
          archAnalysis.walls[side].solidSegments,
        ]),
      ),
    },
    openings: room.openings.map((o) => ({
      type: o.type,
      label: o.label,
      wallSide: o.wallSide,
      offsetFromStartMm: o.offsetFromStartMm,
      widthMm: o.widthMm,
      heightMm: o.heightMm,
      sillHeightMm: o.sillHeightMm,
      swingDirection: o.swingDirection,
    })),
    doorAndArchwayKeepOutRectsMm: openingKeepOutZones.map((z) => ({
      xMinMm: z.x1,
      yMinMm: z.y1,
      xMaxMm: z.x2,
      yMaxMm: z.y2,
    })),
  };

  const prompt = [
    `Generate exactly 3 genuinely distinct, architect-grade 2D furniture layout options for this ${lifestyle.roomType} using RIBA / BIID interior design space planning principles.`,
    '',
    'ROOM GEOMETRY & ARCHITECTURAL WALL ANALYSIS (integer millimetres from top-left (0, 0) origin; +X East, +Y South):',
    JSON.stringify(geometrySummary),
    '',
    'HOUSEHOLD LIFESTYLE INTAKE:',
    `- Household mode: ${lifestyle.householdMode}`,
    `- Target room type: ${lifestyle.roomType}`,
    `- Selected habits: ${lifestyle.habits.length > 0 ? lifestyle.habits.join(', ') : 'Balanced everyday living'}`,
    `- Wishlist & must-have notes: ${lifestyle.wishlistNotes || 'None specified'}`,
    '',
    'RIBA / BIID INTERIOR DESIGN SPACE PLANNING PRINCIPLES (MANDATORY):',
    '1. ZERO DEAD ZONES ("Flush or Walkable" Rule): Never leave unusable 140–680 mm slivers behind wall-backed furniture (sofas, beds, consoles, wardrobes, bookshelves). Place backs strictly flush (50 mm skirting clearance) against solid wall segments, OR float a sofa/desk ONLY when >= 1000 mm of purposeful walkable space or a secondary zone sits behind it.',
    '2. GROUPED FUNCTIONAL ENSEMBLES (No Scattered Islands):',
    '   - Living Room: Align sofa directly facing the glare-free focal wall (media_console perpendicular to windows); centre coffee_table 420 mm in front of the sofa; place accent armchair at 90° flanking the coffee table facing inward; tuck side_table or floor lamp beside sofa armrests to activate corners; anchor the group with 1 area rug tucked under the sofa front legs.',
    '   - Bedroom: Centre bed headboard flush on a solid wall (never blocking windows), flanked symmetrically by nightstands (60 mm gap), with wardrobe flush on an adjacent/opposite solid wall.',
    '   - Home Office: Place desk for glare-free daylight (command position or window-aligned) with office_chair strictly facing the desk (110 mm gap) and bookshelf flush to a solid wall.',
    '   - Dining Room: Centre dining_table with >= 850 mm circulation perimeter and align dining_chair items symmetrically facing the table, plus flush wall storage.',
    '3. ACTIVATE EVERY USABLE QUADRANT: Assign secondary corners to the user’s selected habits (e.g. Work from home -> desk + office_chair near daylight; Reading nook -> armchair + floor lamp; Extra storage -> tall bookshelf flush to solid wall; Hosting guests -> extra armchair/side table).',
    '4. RETURN EXACTLY 3 DISTINCT ARCHITECTURAL ARCHETYPES:',
    '   - Option 1: Classic Glare-Free Focal Wall (primary ensemble anchored along the strongest unbroken solid wall axis).',
    '   - Option 2: Daylight-Oriented Layout (rotated 90° to maximise window views and natural light across seating or work zones).',
    '   - Option 3: Dual-Zone Open Circulation (compact primary ensemble liberating a dedicated secondary habit zone with an uninterrupted >= 900 mm walkway from the entry).',
    `5. Include ${targetPieceRange} purposeful furniture pieces per plan (plus at most 1 area rug) proportioned to this ${floorAreaSqM} m² room.`,
    '6. Every item MUST use integer millimetres and rotationDeg in {0, 90, 180, 270} (0 = faces South/+Y, 90 = faces West/-X, 180 = faces North/-Y, 270 = faces East/+X). Never block doorAndArchwayKeepOutRectsMm or overlap solid items.',
    '7. Give each option a crisp 2–4 word architectural name and an exact 2-sentence rationale in British English explaining how the zoning eliminates dead space and serves the chosen habits.',
  ].join('\n');

  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a RIBA-qualified British residential spatial planner creating collision-free, millimetre-accurate 2D furniture layouts in structured JSON.',
          responseMimeType: 'application/json',
          responseSchema: SPACE_PLANS_SCHEMA,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response while generating layouts.');
      }

      const parsed = parseJsonResponse(rawText);
      const rawPlans = Array.isArray(parsed.plans) ? parsed.plans : [];
      if (rawPlans.length === 0) {
        throw new Error('No space plan options were returned.');
      }

      const archetypes: LayoutArchetype[] = [
        'focal_wall',
        'daylight_oriented',
        'zoned_circulation',
      ];
      const ts = Date.now();
      const sanitizedPlans: SpacePlanOption[] = rawPlans.slice(0, 3).map((plan, pIdx) => {
        const rawFurniture = Array.isArray(plan.furniture) ? plan.furniture : [];
        const furniture: FurnitureItem[] = rawFurniture
          .slice(0, 24)
          .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
          .map((f, fIdx) => {
            const category = VALID_FURNITURE_CATEGORIES.has(
              String(f.category) as FurnitureCategory,
            )
              ? (String(f.category) as FurnitureCategory)
              : 'side_table';

            const candidate: FurnitureItem = {
              id: `plan-${ts}-${pIdx}-furn-${fIdx}`,
              name:
                typeof f.name === 'string' && f.name.trim()
                  ? f.name.trim().slice(0, 48)
                  : category.replace(/_/g, ' '),
              category,
              xMm: toIntMm(Number(f.xMm) || 200),
              yMm: toIntMm(Number(f.yMm) || 200),
              widthMm: Math.min(
                room.widthMm - 100,
                Math.max(250, toIntMm(Number(f.widthMm) || 800)),
              ),
              depthMm: Math.min(
                room.depthMm - 100,
                Math.max(250, toIntMm(Number(f.depthMm) || 600)),
              ),
              heightMm: Math.min(
                room.ceilingHeightMm - 100,
                Math.max(12, toIntMm(Number(f.heightMm) || 750)),
              ),
              elevationMm: 0,
              rotationDeg: normaliseRotation(f.rotationDeg),
            };

            return clampFurnitureToRoom(candidate, room);
          });

        const resolvedFurniture = composeArchitecturalLayout({
          rawItems: furniture,
          room,
          roomType: lifestyle.roomType,
          archetype: archetypes[pIdx] ?? 'focal_wall',
          lifestyle,
        });

        return {
          id: `space-plan-${ts}-${pIdx + 1}`,
          name:
            typeof plan.name === 'string' && plan.name.trim()
              ? plan.name.trim().slice(0, 56)
              : `Option ${pIdx + 1}`,
          rationale:
            typeof plan.rationale === 'string' && plan.rationale.trim()
              ? plan.rationale.trim().slice(0, 380)
              : 'Balanced zoning that respects existing door swings and natural daylight. Keeps everyday circulation clear across the room.',
          furniture: resolvedFurniture,
        };
      });

      return { plans: sanitizedPlans };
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
