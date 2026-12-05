import { GoogleGenAI } from '@google/genai';
import type { Room } from '../src/types/space.ts';
import {
  getLightingPreset,
  getStylePreset,
  type InteriorStyleId,
  type LightingMoodId,
  type WalkthroughVoiceId,
} from '../src/types/visualiser.ts';

const VALID_STYLE_IDS = new Set<InteriorStyleId>([
  'japandi',
  'warm_minimalist',
  'mid_century_modern',
  'modern_organic',
  'contemporary_industrial',
  'coastal_calm',
]);

const VALID_LIGHTING_IDS = new Set<LightingMoodId>([
  'morning_daylight',
  'golden_hour',
  'warm_evening',
]);

const VALID_VOICES = new Set<WalkthroughVoiceId>([
  'Kore',
  'Zephyr',
  'Charon',
  'Puck',
]);

const ALLOWED_AUDIO_MIME_PREFIXES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/flac',
  'video/webm',
];

function getApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets.',
    ) as Error & { statusCode?: number };
    err.statusCode = 500;
    throw err;
  }
  return apiKey;
}

function createStandardAi(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getApiKey(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Dedicated v1beta client required by @google/genai >= 3.x for Lyria preview
 * models and TTS speechConfig (SDK 3.x defaults to v1).
 */
function createV1BetaAi(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getApiKey(),
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function sanitizeStyleId(value: unknown): InteriorStyleId {
  return typeof value === 'string' && VALID_STYLE_IDS.has(value as InteriorStyleId)
    ? (value as InteriorStyleId)
    : 'japandi';
}

export function sanitizeLightingMood(value: unknown): LightingMoodId {
  return typeof value === 'string' &&
    VALID_LIGHTING_IDS.has(value as LightingMoodId)
    ? (value as LightingMoodId)
    : 'morning_daylight';
}

export function sanitizeVoiceId(value: unknown): WalkthroughVoiceId {
  return typeof value === 'string' && VALID_VOICES.has(value as WalkthroughVoiceId)
    ? (value as WalkthroughVoiceId)
    : 'Kore';
}

function parseImageDataUrl(dataUrl: unknown): {
  mimeType: string;
  base64Data: string;
} {
  if (typeof dataUrl !== 'string') {
    const err = new Error(
      'A valid 3D clay PNG snapshot is required to generate a styled render.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    const err = new Error(
      'Invalid image snapshot format. Expected a PNG or JPEG data URL from the 3D viewport.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const mimeType = match[1];
  const base64Data = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes < 200 || approxBytes > 10 * 1024 * 1024) {
    const err = new Error(
      'Snapshot size is out of bounds. Please capture a fresh 3D viewport view.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  return { mimeType, base64Data };
}

function summarizeRoomContext(room?: Partial<Room>): string {
  if (!room || typeof room !== 'object') {
    return 'Residential interior room';
  }
  const name = typeof room.name === 'string' && room.name.trim() ? room.name.trim() : 'Living Room';
  const wM = typeof room.widthMm === 'number' ? (room.widthMm / 1000).toFixed(2) : '4.80';
  const dM = typeof room.depthMm === 'number' ? (room.depthMm / 1000).toFixed(2) : '3.60';
  const hM =
    typeof room.ceilingHeightMm === 'number'
      ? (room.ceilingHeightMm / 1000).toFixed(2)
      : '2.60';

  const openingsDesc = Array.isArray(room.openings)
    ? room.openings
        .slice(0, 8)
        .map(
          (op) =>
            `${op.type} (${op.label || op.type}) on ${op.wallSide} wall (${Math.round(op.widthMm)} mm wide)`,
        )
        .join('; ')
    : '';

  const furnitureDesc = Array.isArray(room.furniture)
    ? room.furniture
        .slice(0, 18)
        .map((f) => `${f.name} (${f.category.replace(/_/g, ' ')})`)
        .join(', ')
    : '';

  return [
    `Room: ${name} (${wM} m × ${dM} m, ceiling ${hM} m).`,
    openingsDesc ? `Architectural openings: ${openingsDesc}.` : '',
    furnitureDesc ? `Furniture present in the 3D clay reference: ${furnitureDesc}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Generates a photorealistic styled interior render from a 3D white-clay snapshot
 * using gemini-3.1-flash-lite-image while strictly preserving room geometry and layout.
 */
export async function generateStyledRender(params: {
  snapshotDataUrl: string;
  styleId: InteriorStyleId;
  lightingMood: LightingMoodId;
  customNotes?: string;
  cameraLabel?: string;
  room?: Partial<Room>;
}): Promise<{
  imageDataUrl: string;
  styleLabel: string;
  lightingLabel: string;
}> {
  const { mimeType, base64Data } = parseImageDataUrl(params.snapshotDataUrl);
  const stylePreset = getStylePreset(params.styleId);
  const lightingPreset = getLightingPreset(params.lightingMood);
  const customNotes =
    typeof params.customNotes === 'string'
      ? params.customNotes.trim().slice(0, 500)
      : '';
  const cameraLabel =
    typeof params.cameraLabel === 'string' && params.cameraLabel.trim()
      ? params.cameraLabel.trim().slice(0, 80)
      : 'Architectural 3D View';
  const roomContext = summarizeRoomContext(params.room);

  const prompt = [
    'You are an award-winning architectural visualiser creating a photorealistic interior design render from the attached 3D white-clay massing model.',
    '',
    'CRITICAL GEOMETRIC PRESERVATION RULES (MUST OBEY STRICTLY):',
    '1. Treat the attached 3D white-clay image as an exact, immutable architectural blueprint.',
    '2. Preserve the EXACT camera angle, focal length, perspective, room proportions, wall boundaries, and ceiling height from the 3D clay reference.',
    '3. Keep EVERY door and window in its exact wall position and size — do not invent new windows, erase existing openings, or shift walls.',
    '4. Keep EVERY furniture piece in its exact position, scale, and orientation shown in the 3D clay model — do not move, delete, swap, or add large furniture pieces.',
    '5. If the 3D view is a cutaway architectural diorama or top-angle overview, preserve that exact architectural cutaway framing cleanly with crisp architectural wall cross-sections.',
    '',
    `SPACE CONTEXT: ${roomContext} Camera angle: ${cameraLabel}.`,
    '',
    `INTERIOR STYLE — ${stylePreset.name.toUpperCase()}: ${stylePreset.materialPrompt}`,
    '',
    `LIGHTING MOOD — ${lightingPreset.label.toUpperCase()}: ${lightingPreset.renderPrompt}`,
    customNotes ? `\nUSER CUSTOM STYLE NOTES (incorporate faithfully): ${customNotes}` : '',
    '',
    'RENDERING QUALITY:',
    'Photorealistic architectural photography (Architectural Digest / Dezeen standard), physically accurate global illumination, natural wood grain, tactile woven fabrics, soft ambient occlusion and realistic contact shadows beneath furniture legs, natural view through windows, zero text, zero logos, zero watermarks, and zero UI overlays.',
  ]
    .filter(Boolean)
    .join('\n');

  const ai = createStandardAi();
  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite-image',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      imageConfig: {
        aspectRatio: '16:9',
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      const outMime = part.inlineData.mimeType || 'image/png';
      return {
        imageDataUrl: `data:${outMime};base64,${part.inlineData.data}`,
        styleLabel: stylePreset.name,
        lightingLabel: lightingPreset.label,
      };
    }
  }

  throw new Error(
    'The image visualiser did not return a rendered image. Please try adjusting your custom notes or camera angle and try again.',
  );
}

/**
 * Generates a 30-second ambient room soundtrack tailored to the 3D room,
 * interior style, and lighting mood using Lyria (lyria-3-clip-preview).
 */
export async function generateRoomSoundtrack(params: {
  styleId: InteriorStyleId;
  lightingMood: LightingMoodId;
  roomName?: string;
  customNotes?: string;
  referenceImageDataUrl?: string;
}): Promise<{
  audioDataUrl: string;
  styleLabel: string;
  lightingLabel: string;
  promptSummary: string;
  lyriaNotes?: string;
}> {
  const stylePreset = getStylePreset(params.styleId);
  const lightingPreset = getLightingPreset(params.lightingMood);
  const roomName =
    typeof params.roomName === 'string' && params.roomName.trim()
      ? params.roomName.trim().slice(0, 80)
      : 'Living Room';
  const customNotes =
    typeof params.customNotes === 'string'
      ? params.customNotes.trim().slice(0, 240)
      : '';

  const musicPrompt = [
    `Compose an atmospheric 30-second instrumental room soundtrack for a ${stylePreset.name} ${roomName} bathed in ${lightingPreset.label} light.`,
    `Musical direction: ${stylePreset.musicDirection}.`,
    `Emotional lighting atmosphere: ${lightingPreset.musicAtmosphere}.`,
    customNotes ? `Design mood cues: ${customNotes}.` : '',
    'Purely instrumental background ambience for an architectural 3D walkthrough; smooth warm mastering, cohesive groove, no spoken words or lyrics.',
  ]
    .filter(Boolean)
    .join(' ');

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (typeof params.referenceImageDataUrl === 'string' && params.referenceImageDataUrl) {
    try {
      const parsed = parseImageDataUrl(params.referenceImageDataUrl);
      parts.push({
        inlineData: {
          mimeType: parsed.mimeType,
          data: parsed.base64Data,
        },
      });
    } catch {
      // Ignore malformed optional visual reference and proceed with text prompt
    }
  }
  parts.push({ text: musicPrompt });

  const betaAi = createV1BetaAi();
  // Omit responseModalities so Lyria returns both audio/mpeg inlineData and optional text notes
  const stream = await betaAi.models.generateContentStream({
    model: 'lyria-3-clip-preview',
    contents: parts.length === 1 ? musicPrompt : { parts },
  });

  const audioChunks: Buffer[] = [];
  const textNotes: string[] = [];
  let audioMime = 'audio/mpeg';

  for await (const chunk of stream) {
    const chunkParts = chunk.candidates?.[0]?.content?.parts ?? [];
    for (const part of chunkParts) {
      if (part.inlineData?.data) {
        if (part.inlineData.mimeType) {
          audioMime = part.inlineData.mimeType;
        }
        audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
      } else if (part.text) {
        textNotes.push(part.text.trim());
      }
    }
  }

  if (audioChunks.length === 0) {
    throw new Error(
      'Lyria did not return an audio track for this style. Please try again shortly.',
    );
  }

  const combined = Buffer.concat(audioChunks);
  return {
    audioDataUrl: `data:${audioMime};base64,${combined.toString('base64')}`,
    styleLabel: stylePreset.name,
    lightingLabel: lightingPreset.label,
    promptSummary: `${stylePreset.name} · ${lightingPreset.label} ambience`,
    lyriaNotes: textNotes.join(' ').trim() || undefined,
  };
}

/**
 * Generates a warm British-English spoken interior design walkthrough of the room
 * using Gemini text + gemini-3.8-flash-lite-tts (via dedicated v1beta client).
 */
export async function generateDesignWalkthrough(params: {
  room?: Partial<Room>;
  styleId: InteriorStyleId;
  lightingMood: LightingMoodId;
  customNotes?: string;
  voiceName?: WalkthroughVoiceId;
  targetDurationSec?: number;
}): Promise<{
  audioDataUrl: string;
  transcript: string;
  styleLabel: string;
  lightingLabel: string;
  voiceName: WalkthroughVoiceId;
}> {
  const stylePreset = getStylePreset(params.styleId);
  const lightingPreset = getLightingPreset(params.lightingMood);
  const voiceName = sanitizeVoiceId(params.voiceName);
  const customNotes =
    typeof params.customNotes === 'string'
      ? params.customNotes.trim().slice(0, 320)
      : '';
  const roomContext = summarizeRoomContext(params.room);
  const isClipPaced = typeof params.targetDurationSec === 'number' && params.targetDurationSec <= 16;

  const ai = createStandardAi();
  const scriptResponse = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: [
      isClipPaced
        ? 'Write a warm, engaging 3-to-4 sentence spoken architectural room walkthrough (strictly 45 to 58 words) in natural British English.'
        : 'Write a warm, engaging 3-to-4 sentence spoken architectural room walkthrough (strictly 48 to 62 words) in natural British English.',
      'Speak directly to the homeowner as if guiding them through the space, specifically highlighting the main points of the room:',
      '1) How the room proportions, entry flow, and natural light from the actual windows shape the layout.',
      '2) The key furniture zones and hero pieces actually present in the room context (mention specific anchor furniture pieces by name, such as seating, tables, bed, desk, rug, or storage).',
      '3) How the chosen interior style materials and lighting mood elevate the atmosphere and tie the space together.',
      'Only reference furniture pieces and openings that appear in the context below. Return plain spoken prose only — no headings, no bullet points, no markdown, no stage directions.',
      `Context: ${roomContext}`,
      `Chosen style: ${stylePreset.name} (${stylePreset.tagline} — ${stylePreset.materialPrompt}).`,
      `Lighting mood: ${lightingPreset.label} (${lightingPreset.shortDesc}).`,
      customNotes ? `Homeowner custom notes to weave in naturally: ${customNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const transcript = (scriptResponse.text ?? '')
    .replace(/[*#_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!transcript) {
    throw new Error('Could not prepare the interior design walkthrough narration.');
  }

  const ttsAi = createV1BetaAi();
  const ttsResponse = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        parts: [
          {
            text: `Say warmly and clearly: ${transcript}`,
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const ttsParts = ttsResponse.candidates?.[0]?.content?.parts ?? [];
  for (const part of ttsParts) {
    if (part.inlineData?.data) {
      // Unary gemini-3.8-flash-lite-tts returns a complete audio/wav file with RIFF header
      const outMime = part.inlineData.mimeType || 'audio/wav';
      return {
        audioDataUrl: `data:${outMime};base64,${part.inlineData.data}`,
        transcript,
        styleLabel: stylePreset.name,
        lightingLabel: lightingPreset.label,
        voiceName,
      };
    }
  }

  throw new Error(
    'The narration voice service did not return audio. Please try again.',
  );
}

/**
 * Transcribes a short user voice note into crisp British-English custom style notes
 * using gemini-3.5-transcribe.
 */
export async function transcribeStyleNotes(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{ transcript: string }> {
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const isAllowed = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) =>
    cleanMime.startsWith(prefix),
  );
  if (!isAllowed) {
    const err = new Error(
      'Unsupported audio format for voice dictation. Please record using your browser microphone.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const modelMime = cleanMime === 'video/webm' ? 'audio/webm' : cleanMime;
  const ai = createV1BetaAi();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: modelMime,
            data: params.buffer.toString('base64'),
          },
        },
        {
          text: 'Transcribe this homeowner interior design style note cleanly in British English. Remove filler words and return only the concise style description.',
        },
      ],
    },
  });

  const transcript = (response.text ?? '').trim();
  if (!transcript) {
    throw new Error(
      'No speech was detected in the recording. Please try speaking a little closer to your microphone.',
    );
  }

  return { transcript };
}
