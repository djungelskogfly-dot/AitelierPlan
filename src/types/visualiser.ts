/**
 * Shared types and architectural style/lighting definitions for Step 4
 * (3D Visualiser, Style Customiser, Multi-Style Gallery, and Audio Studio).
 */

export type InteriorStyleId =
  | 'japandi'
  | 'warm_minimalist'
  | 'mid_century_modern'
  | 'modern_organic'
  | 'contemporary_industrial'
  | 'coastal_calm';

export type LightingMoodId =
  | 'morning_daylight'
  | 'golden_hour'
  | 'warm_evening';

export type VisualiserCameraId = 'corner' | 'eye_level' | 'top_angle';

export type WalkthroughVoiceId = 'Kore' | 'Zephyr' | 'Charon' | 'Puck';

export interface InteriorStylePreset {
  id: InteriorStyleId;
  name: string;
  tagline: string;
  swatches: [string, string, string, string];
  materialPrompt: string;
  musicDirection: string;
}

export interface LightingMoodPreset {
  id: LightingMoodId;
  label: string;
  shortDesc: string;
  renderPrompt: string;
  musicAtmosphere: string;
}

export interface StyledRenderItem {
  id: string;
  imageDataUrl: string;
  claySnapshotDataUrl: string;
  styleId: InteriorStyleId;
  styleLabel: string;
  lightingMood: LightingMoodId;
  lightingLabel: string;
  cameraId: VisualiserCameraId;
  cameraLabel: string;
  customNotes: string;
  createdAt: string;
  isFavourite: boolean;
}

export interface RoomSoundtrack {
  id: string;
  audioDataUrl: string;
  styleId: InteriorStyleId;
  styleLabel: string;
  lightingMood: LightingMoodId;
  lightingLabel: string;
  promptSummary: string;
  lyriaNotes?: string;
  createdAt: string;
}

export interface DesignWalkthrough {
  id: string;
  audioDataUrl: string;
  transcript: string;
  styleLabel: string;
  lightingLabel: string;
  voiceName: WalkthroughVoiceId;
  createdAt: string;
}

export type VideoMotionPresetId = 'slow_pan_lr' | 'gentle_orbit';

export interface VideoMotionPreset {
  id: VideoMotionPresetId;
  label: string;
  shortDesc: string;
  motionPrompt: string;
}

export interface AnimatedClipItem {
  id: string;
  renderId: string;
  styleLabel: string;
  lightingLabel: string;
  motionPreset: VideoMotionPresetId;
  motionLabel: string;
  videoUrl: string;
  downloadUrl: string;
  mimeType: string;
  durationSec: number;
  includesMusic: boolean;
  includesNarrative: boolean;
  transcript?: string;
  voiceName?: WalkthroughVoiceId;
  createdAt: string;
}

export const VIDEO_MOTION_PRESETS: VideoMotionPreset[] = [
  {
    id: 'slow_pan_lr',
    label: 'Slow Pan Left to Right',
    shortDesc: 'Unhurried 15s architectural slider glide sweeping left to right',
    motionPrompt:
      'Ultra-smooth, unhurried architectural camera dolly pan moving slowly and steadily from left to right across the room over the full 15 seconds. Keep every wall, window, door, lighting fixture, and furniture piece completely fixed, solid, and geometrically faithful to the reference frame — no morphing, no new objects, no sudden cuts. Subtle natural light shimmer across woven fabrics and timber grain as the camera glides smoothly across the space in a calm 15-second interior architecture showcase.',
  },
  {
    id: 'gentle_orbit',
    label: 'Gentle Room Orbit',
    shortDesc: 'Graceful 15s cinematic arc orbit revealing depth and parallax',
    motionPrompt:
      'Gentle, stabilised architectural camera orbit gliding smoothly along a subtle curved arc around the centre of the room over the full 15 seconds to reveal natural spatial depth and parallax. Strictly preserve the exact room layout, walls, window and door placements, materials, colour palette, and every furniture piece from the reference image without altering or distorting geometry. Photorealistic 15-second architectural walkthrough cinematography.',
  },
];

export function getVideoMotionPreset(
  id: VideoMotionPresetId,
): VideoMotionPreset {
  return (
    VIDEO_MOTION_PRESETS.find((preset) => preset.id === id) ??
    VIDEO_MOTION_PRESETS[0]
  );
}

export const INTERIOR_STYLE_PRESETS: InteriorStylePreset[] = [
  {
    id: 'japandi',
    name: 'Japandi',
    tagline: 'Pale oak, limewash, tatami calm',
    swatches: ['#EDE8DF', '#C9B296', '#7A6A58', '#2E312E'],
    materialPrompt:
      'Japandi architectural interior: pale matte white-oak wide-plank flooring, warm chalky limewash plaster walls, oatmeal linen and textured bouclé upholstery, low-profile natural ash and smoked-oak timber joinery, woven wool-and-jute rug, understated ceramic vessels, sheer off-white linen window drapery, quiet Japanese-Scandinavian wabi-sabi restraint.',
    musicDirection:
      'serene instrumental Japandi ambient soundtrack, soft felt piano, delicate plucked koto harmonics, warm sustained low cello notes, spacious acoustic room reverb, slow meditative 68 BPM, no vocals',
  },
  {
    id: 'warm_minimalist',
    name: 'Warm Minimalist',
    tagline: 'Limestone plaster, travertine, oat bouclé',
    swatches: ['#F3EFE8', '#DDD3C3', '#B59E84', '#4B443C'],
    materialPrompt:
      'Warm Minimalist editorial interior: soft warm-white matte architectural plaster walls, light honed European oak herringbone timber flooring, cream bouclé seating, honed travertine stone tabletops, brushed warm oak cabinetry, subtle tonal wool rug, clean shadow-gap skirting, serene sculptural simplicity with zero visual clutter.',
    musicDirection:
      'intimate instrumental warm minimalist ambient piano and soft atmospheric strings, gentle harmonic swells, cosy architectural studio acoustics, peaceful 72 BPM, no vocals',
  },
  {
    id: 'mid_century_modern',
    name: 'Mid-Century Modern',
    tagline: 'Oiled walnut, cognac leather, olive wool',
    swatches: ['#EFEAE0', '#8C5230', '#5E6B4F', '#2F363B'],
    materialPrompt:
      'Mid-Century Modern architectural interior: rich oiled American walnut timber furniture with tapered legs, warm crisp gallery-white walls, medium-tone parquet hardwood floor, tailored moss-olive woven wool sofa and warm cognac aniline leather accent upholstery, geometric cream-and-charcoal wool rug, brushed brass lighting fixtures, authentic 1960s architectural joinery.',
    musicDirection:
      'mellow instrumental mid-century modern lounge jazz, warm brushed snare drums, upright acoustic bass, smooth mellow vibraphone and soft Rhodes electric piano chords, refined 88 BPM, no vocals',
  },
  {
    id: 'modern_organic',
    name: 'Modern Organic',
    tagline: 'Clay plaster, raw linen, terracotta accents',
    swatches: ['#EFE7DC', '#C9B7A2', '#A86D4F', '#55604F'],
    materialPrompt:
      'Modern Organic interior architecture: hand-trowelled warm sand clay plaster walls, natural brushed oak floorboards, unbleached oatmeal linen upholstery, curved solid timber and honed limestone furniture surfaces, hand-knotted chunky wool rug, earthy terracotta and olive ceramic accents, lush indoor botanical foliage.',
    musicDirection:
      'earthy instrumental organic acoustic ambient music, warm nylon-string acoustic guitar arpeggios, soft wooden flute textures, subtle organic cello warmth, sunlit 76 BPM, no vocals',
  },
  {
    id: 'contemporary_industrial',
    name: 'Contemporary Industrial',
    tagline: 'Microcement, blackened steel, smoked oak',
    swatches: ['#D7D5D0', '#8F8D88', '#7A5438', '#24272B'],
    materialPrompt:
      'Contemporary Industrial loft interior: refined trowelled warm-grey architectural microcement walls and matte polished concrete floor, matte blackened-steel frames and window mullions, smoked dark-oak joinery, saddle-brown leather and charcoal heavyweight canvas upholstery, flat-weave slate wool rug, warm architectural gallery lighting.',
    musicDirection:
      'sophisticated instrumental downtempo architectural lo-fi ambient, warm electric Rhodes keys, deep subtle sub-bass pulse, crisp brushed hi-hats, moody urban loft atmosphere, 82 BPM, no vocals',
  },
  {
    id: 'coastal_calm',
    name: 'Coastal Calm',
    tagline: 'Bleached oak, chalk linen, sea-salt blue',
    swatches: ['#F6F5F0', '#D9CFC1', '#8FA8B8', '#3F5A6B'],
    materialPrompt:
      'Coastal Calm British-Hamptons architectural interior: bright chalk-white painted walls with refined architectural timber panelling, wide bleached coastal-oak floorboards, relaxed slipcovered off-white and soft stone linen seating, pale weathered timber tables, woven natural sisal rug, muted sea-glass blue and sand woven cushions, airy sheer cotton curtains.',
    musicDirection:
      'breezy instrumental coastal acoustic soundtrack, delicate fingerpicked acoustic guitar, airy soft Rhodes chords, gentle shimmering marimba textures, sunlit calm seaside serenity, 78 BPM, no vocals',
  },
];

export const LIGHTING_MOOD_PRESETS: LightingMoodPreset[] = [
  {
    id: 'morning_daylight',
    label: 'Morning Daylight',
    shortDesc: 'Crisp natural morning sun & airy shadows',
    renderPrompt:
      'Crisp morning natural daylight streaming cleanly through the windows, high-key balanced exposure, cool-neutral white sunlight with soft airy diffused bounce light across plaster walls and natural floor grain.',
    musicAtmosphere: 'fresh, bright, uplifting morning clarity',
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    shortDesc: 'Low amber afternoon rays & warm depth',
    renderPrompt:
      'Warm late-afternoon golden hour sunlight casting long diagonal amber sunbeams across the floor and furniture upholstery, rich sculptural depth, warm honeyed highlights and soft painterly shadow falloff.',
    musicAtmosphere: 'warm, glowing, golden late-afternoon nostalgia',
  },
  {
    id: 'warm_evening',
    label: 'Warm Evening',
    shortDesc: 'Cosy dusk twilight & soft interior glow',
    renderPrompt:
      'Intimate warm evening interior lighting at blue-hour dusk: deep twilight blue visible outside the windows while warm 2700K interior floor lamps, architectural wall washers, and concealed cove light bathe the room in an inviting amber glow.',
    musicAtmosphere: 'cosy, intimate, relaxed evening sanctuary',
  },
];

export const VISUALISER_CAMERA_PRESETS: Array<{
  id: VisualiserCameraId;
  label: string;
  description: string;
}> = [
  {
    id: 'corner',
    label: 'Corner Wide View',
    description: 'Wide diagonal perspective showcasing full layout and openings',
  },
  {
    id: 'eye_level',
    label: 'Eye-Level Entry',
    description: 'Human 1.55 m eye height looking into the room from the entrance',
  },
  {
    id: 'top_angle',
    label: 'Top-Angle Overview',
    description: 'Elevated architectural overview of room zoning and circulation',
  },
];

export const WALKTHROUGH_VOICES: Array<{
  id: WalkthroughVoiceId;
  label: string;
  tone: string;
}> = [
  { id: 'Kore', label: 'Kore', tone: 'Warm & poised' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright & airy' },
  { id: 'Charon', label: 'Charon', tone: 'Calm & architectural' },
  { id: 'Puck', label: 'Puck', tone: 'Lively & conversational' },
];

export function getStylePreset(id: InteriorStyleId): InteriorStylePreset {
  return (
    INTERIOR_STYLE_PRESETS.find((preset) => preset.id === id) ??
    INTERIOR_STYLE_PRESETS[0]
  );
}

export function getLightingPreset(id: LightingMoodId): LightingMoodPreset {
  return (
    LIGHTING_MOOD_PRESETS.find((preset) => preset.id === id) ??
    LIGHTING_MOOD_PRESETS[0]
  );
}
