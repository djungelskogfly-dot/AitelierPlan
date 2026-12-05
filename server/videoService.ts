import { GoogleGenAI } from '@google/genai';
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type { Room } from '../src/types/space.ts';
import {
  getVideoMotionPreset,
  type InteriorStyleId,
  type LightingMoodId,
  type VideoMotionPresetId,
  type WalkthroughVoiceId,
} from '../src/types/visualiser.ts';
import {
  generateDesignWalkthrough,
  generateRoomSoundtrack,
  sanitizeLightingMood,
  sanitizeStyleId,
  sanitizeVoiceId,
} from './visualiserService.ts';

const execFileAsync = promisify(execFile);

const VALID_MOTION_PRESETS = new Set<VideoMotionPresetId>([
  'slow_pan_lr',
  'gentle_orbit',
]);

const TARGET_CLIP_DURATION_SEC = 15;
const VIDEO_GENERATION_TIMEOUT_MS = 270_000; // 4.5 minutes for 15s 720p + audio mux
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_STORED_JOBS = 8;

export interface VideoJobRecord {
  id: string;
  status: 'running' | 'completed' | 'failed';
  stage: string;
  motionPreset: VideoMotionPresetId;
  motionLabel: string;
  styleLabel: string;
  lightingLabel: string;
  roomName: string;
  startedAt: number;
  completedAt?: number;
  durationSec: number;
  mimeType: string;
  includesMusic: boolean;
  includesNarrative: boolean;
  transcript?: string;
  voiceName: WalkthroughVoiceId;
  videoBuffer?: Buffer;
  error?: string;
  errorStatusCode?: number;
}

const videoJobs = new Map<string, VideoJobRecord>();

function pruneOldJobs() {
  const now = Date.now();
  for (const [id, job] of videoJobs.entries()) {
    if (now - job.startedAt > JOB_TTL_MS && job.status !== 'running') {
      videoJobs.delete(id);
    }
  }
  while (videoJobs.size > MAX_STORED_JOBS) {
    const oldestKey = videoJobs.keys().next().value;
    if (!oldestKey) break;
    videoJobs.delete(oldestKey);
  }
}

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

function createOmniClient(): GoogleGenAI {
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

export function sanitizeMotionPreset(value: unknown): VideoMotionPresetId {
  return typeof value === 'string' &&
    VALID_MOTION_PRESETS.has(value as VideoMotionPresetId)
    ? (value as VideoMotionPresetId)
    : 'slow_pan_lr';
}

function parseReferenceImageDataUrl(dataUrl: unknown): {
  mimeType: string;
  base64Data: string;
} {
  if (typeof dataUrl !== 'string') {
    const err = new Error(
      'Please select a styled render image before generating an animated clip.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const match = dataUrl.match(
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/,
  );
  if (!match) {
    const err = new Error(
      'Invalid reference image format. Expected a PNG, JPEG, or WebP styled render.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const mimeType = match[1];
  const base64Data = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes < 200 || approxBytes > 12 * 1024 * 1024) {
    const err = new Error(
      'Reference image size is out of bounds. Please select a valid styled render.',
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  return { mimeType, base64Data };
}

function parseOptionalAudioDataUrl(dataUrl: unknown): {
  buffer: Buffer;
  ext: string;
} | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:audio/')) {
    return null;
  }
  const match = dataUrl.match(/^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length < 256 || buffer.length > 15 * 1024 * 1024) {
    return null;
  }
  const ext = mime.includes('wav')
    ? 'wav'
    : mime.includes('ogg')
      ? 'ogg'
      : mime.includes('mp4') || mime.includes('aac')
        ? 'm4a'
        : 'mp3';
  return { buffer, ext };
}

function formatVideoError(err: unknown): { message: string; statusCode: number } {
  const raw = err instanceof Error ? err.message : 'Animated clip generation failed.';
  const status =
    (err as Error & { statusCode?: number; status?: number }).statusCode ??
    (err as Error & { status?: number }).status;

  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw) || status === 429) {
    return {
      statusCode: 429,
      message:
        'Video generation quota limit reached on your Gemini API key. Wait a moment and click Retry, or review your billing tier in Settings > Secrets.',
    };
  }

  if (
    /API_KEY_INVALID|PERMISSION_DENIED|403/i.test(raw) ||
    status === 403
  ) {
    return {
      statusCode: 403,
      message:
        'Gemini API access was rejected for video generation. Please confirm a paid GEMINI_API_KEY is selected in Settings > Secrets.',
    };
  }

  if (/timeout|timed out|DEADLINE_EXCEEDED|AbortError|504/i.test(raw) || status === 504) {
    return {
      statusCode: 504,
      message:
        'The video generation service timed out before finishing the walkthrough clip. Click Retry to try again.',
    };
  }

  return {
    statusCode: status && status >= 400 && status < 600 ? status : 500,
    message: raw,
  };
}

async function probeMediaDurationSec(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 15_000 },
    );
    const parsed = Number.parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

/**
 * Combines the generated MP4 video with the composed Lyria song (soft background bed)
 * and spoken walkthrough narrative (prominent lead voice) into a single MP4 clip.
 */
async function muxVideoWithSongAndNarrative(params: {
  videoBuffer: Buffer;
  song: { buffer: Buffer; ext: string };
  narrative: { buffer: Buffer; ext: string };
}): Promise<{ buffer: Buffer; durationSec: number }> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'atelier-clip-'));
  try {
    const videoPath = path.join(workDir, 'raw.mp4');
    const songPath = path.join(workDir, `song.${params.song.ext}`);
    const narrativePath = path.join(workDir, `narrative.${params.narrative.ext}`);
    const outputPath = path.join(workDir, 'combined.mp4');

    await Promise.all([
      fs.writeFile(videoPath, params.videoBuffer),
      fs.writeFile(songPath, params.song.buffer),
      fs.writeFile(narrativePath, params.narrative.buffer),
    ]);

    const [videoDurRaw, narrativeDurRaw] = await Promise.all([
      probeMediaDurationSec(videoPath),
      probeMediaDurationSec(narrativePath),
    ]);

    const videoDur = videoDurRaw > 1 ? videoDurRaw : TARGET_CLIP_DURATION_SEC;
    const narrativeDur = narrativeDurRaw > 0.5 ? narrativeDurRaw : 10;

    // Start narrative cleanly at 0.5s over the softer Lyria song bed and leave a 1.2s musical outro.
    // Always guarantee the video is at least as long as the full narrative so zero words are ever cut off.
    const voiceDelaySec = 0.5;
    const voiceDelayMs = Math.round(voiceDelaySec * 1000);
    const outroTailSec = 1.2;
    const neededDuration = voiceDelaySec + narrativeDur + outroTailSec;
    const finalDur = Math.min(60, Math.max(videoDur, neededDuration));

    const stretchRatio = finalDur / videoDur;
    const needsReencode = stretchRatio > 1.02;
    const fadeOutDur = Math.min(1.6, Math.max(0.8, finalDur * 0.1));
    const fadeOutStart = Math.max(0.5, finalDur - fadeOutDur).toFixed(2);
    const finalDurStr = finalDur.toFixed(2);

    // Keep the Lyria song warm and clearly audible (0.34 ≈ -9.4 dB) while sitting comfortably
    // underneath the lead narrative voice (1.22 ≈ +1.7 dB), with normalize=0 and a soft peak limiter.
    const audioFilterParts = [
      `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.34,afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur.toFixed(2)},atrim=0:${finalDurStr},asetpts=PTS-STARTPTS[music]`,
      `[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=1.22,adelay=${voiceDelayMs}|${voiceDelayMs},apad=whole_dur=${finalDurStr},atrim=0:${finalDurStr},asetpts=PTS-STARTPTS[voice]`,
      `[music][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`,
    ];

    let videoFilter = '';
    if (stretchRatio > 1.35) {
      // Longer narrative: use a seamless forward-and-reverse camera glide so motion stays fluid
      // across the entire narration without heavy slow-motion distortion or cut-off speech.
      const pingPongDur = videoDur * 2;
      const ppStretch =
        finalDur > pingPongDur
          ? `,setpts=${(finalDur / pingPongDur).toFixed(4)}*PTS`
          : '';
      videoFilter = `[0:v]split[vf0][vr0];[vf0]setpts=PTS-STARTPTS[vf];[vr0]reverse,setpts=PTS-STARTPTS[vrev];[vf][vrev]concat=n=2:v=1:a=0${ppStretch},trim=duration=${finalDurStr}[vout]`;
    } else if (needsReencode) {
      // Slight extension (<= 1.35x): gently slow down camera glide to match narrative seamlessly.
      videoFilter = `[0:v]setpts=${stretchRatio.toFixed(4)}*PTS[vout]`;
    }

    const filterComplex = videoFilter
      ? `${videoFilter};${audioFilterParts.join(';')}`
      : audioFilterParts.join(';');

    const ffmpegArgs = [
      '-y',
      '-i',
      videoPath,
      '-stream_loop',
      '-1',
      '-i',
      songPath,
      '-i',
      narrativePath,
      '-filter_complex',
      filterComplex,
      '-map',
      needsReencode ? '[vout]' : '0:v:0',
      '-map',
      '[aout]',
      ...(needsReencode
        ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']
        : ['-c:v', 'copy']),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      finalDurStr,
      '-movflags',
      '+faststart',
      outputPath,
    ];

    await execFileAsync('ffmpeg', ffmpegArgs, {
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024,
    });

    const combinedBuffer = await fs.readFile(outputPath);
    if (combinedBuffer.length === 0) {
      throw new Error('FFmpeg produced an empty MP4 output.');
    }

    const actualDur = await probeMediaDurationSec(outputPath);
    return {
      buffer: combinedBuffer,
      durationSec: Math.round(actualDur > 1 ? actualDur : finalDur),
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function generateOmniVideoBuffer(params: {
  mimeType: string;
  base64Data: string;
  motionPreset: VideoMotionPresetId;
  styleLabel: string;
  lightingLabel: string;
  roomName: string;
}): Promise<Buffer> {
  const preset = getVideoMotionPreset(params.motionPreset);
  const prompt = [
    `Create a seamless ${TARGET_CLIP_DURATION_SEC}-second photorealistic architectural interior walkthrough clip starting directly from the attached ${params.styleLabel} ${params.roomName} reference render in ${params.lightingLabel} lighting.`,
    preset.motionPrompt,
    `No text, no watermarks, no abrupt jump cuts, natural architectural realism throughout all ${TARGET_CLIP_DURATION_SEC} seconds.`,
  ].join(' ');

  const ai = createOmniClient();
  const interaction = await ai.interactions.create(
    {
      model: 'gemini-omni-1.2-flash',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.base64Data,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      background: false,
      store: false,
      stream: false,
      response_format: {
        type: 'video',
        aspect_ratio: '16:9',
        duration: `${TARGET_CLIP_DURATION_SEC}s`,
        resolution: '720p',
      },
    },
    { timeout: VIDEO_GENERATION_TIMEOUT_MS },
  );

  const videoPart = interaction.output_video;
  let videoBuffer: Buffer | null = null;

  if (videoPart?.data) {
    videoBuffer = Buffer.from(videoPart.data, 'base64');
  } else if (videoPart?.uri) {
    const dlRes = await fetch(videoPart.uri, {
      headers: {
        'x-goog-api-key': getApiKey(),
      },
    });
    if (!dlRes.ok) {
      throw new Error(
        `Could not download generated video stream (HTTP ${dlRes.status}).`,
      );
    }
    videoBuffer = Buffer.from(await dlRes.arrayBuffer());
  }

  if (!videoBuffer || videoBuffer.length === 0) {
    throw new Error(
      'Gemini Omni completed without returning video frames. Please click Retry to try again.',
    );
  }

  return videoBuffer;
}

async function runCombinedClipPipeline(params: {
  jobId: string;
  mimeType: string;
  base64Data: string;
  motionPreset: VideoMotionPresetId;
  styleId: InteriorStyleId;
  lightingMood: LightingMoodId;
  styleLabel: string;
  lightingLabel: string;
  roomName: string;
  customNotes?: string;
  room?: Partial<Room>;
  voiceName: WalkthroughVoiceId;
  existingSong: { buffer: Buffer; ext: string } | null;
  existingNarrative: { buffer: Buffer; ext: string } | null;
  existingTranscript?: string;
}) {
  const job = videoJobs.get(params.jobId);
  if (!job) return;

  try {
    job.stage =
      params.existingSong && params.existingNarrative
        ? 'Synthesising 15-second walkthrough video with Gemini Omni…'
        : 'Synthesising 15-second walkthrough video, Lyria soundtrack, and spoken narrative…';

    const songPromise = params.existingSong
      ? Promise.resolve(params.existingSong)
      : generateRoomSoundtrack({
          styleId: params.styleId,
          lightingMood: params.lightingMood,
          roomName: params.roomName,
          customNotes: params.customNotes,
        }).then((res) => {
          const parsed = parseOptionalAudioDataUrl(res.audioDataUrl);
          if (!parsed) {
            throw new Error('Could not decode composed Lyria soundtrack audio.');
          }
          return parsed;
        });

    const narrativePromise = params.existingNarrative
      ? Promise.resolve({
          audio: params.existingNarrative,
          transcript: params.existingTranscript,
        })
      : generateDesignWalkthrough({
          room: params.room,
          styleId: params.styleId,
          lightingMood: params.lightingMood,
          customNotes: params.customNotes,
          voiceName: params.voiceName,
          targetDurationSec: TARGET_CLIP_DURATION_SEC,
        }).then((res) => {
          const parsed = parseOptionalAudioDataUrl(res.audioDataUrl);
          if (!parsed) {
            throw new Error('Could not decode spoken walkthrough narration audio.');
          }
          return {
            audio: parsed,
            transcript: res.transcript,
          };
        });

    const videoPromise = generateOmniVideoBuffer({
      mimeType: params.mimeType,
      base64Data: params.base64Data,
      motionPreset: params.motionPreset,
      styleLabel: params.styleLabel,
      lightingLabel: params.lightingLabel,
      roomName: params.roomName,
    });

    const [videoBuffer, song, narrativeResult] = await Promise.all([
      videoPromise,
      songPromise,
      narrativePromise,
    ]);

    job.stage = 'Mixing softer Lyria song underneath spoken narrative into final MP4…';

    const muxed = await muxVideoWithSongAndNarrative({
      videoBuffer,
      song,
      narrative: narrativeResult.audio,
    });

    job.videoBuffer = muxed.buffer;
    job.durationSec = muxed.durationSec;
    job.mimeType = 'video/mp4';
    job.includesMusic = true;
    job.includesNarrative = true;
    job.transcript = narrativeResult.transcript;
    job.stage = 'Completed';
    job.status = 'completed';
    job.completedAt = Date.now();
  } catch (err) {
    const formatted = formatVideoError(err);
    job.status = 'failed';
    job.stage = 'Failed';
    job.error = formatted.message;
    job.errorStatusCode = formatted.statusCode;
    job.completedAt = Date.now();
  }
}

export function startAnimatedClipJob(params: {
  referenceImageDataUrl: unknown;
  motionPreset: unknown;
  styleId?: unknown;
  lightingMood?: unknown;
  styleLabel?: unknown;
  lightingLabel?: unknown;
  roomName?: unknown;
  customNotes?: unknown;
  room?: Partial<Room>;
  voiceName?: unknown;
  soundtrackAudioDataUrl?: unknown;
  walkthroughAudioDataUrl?: unknown;
  walkthroughTranscript?: unknown;
}): {
  jobId: string;
  status: 'running';
  stage: string;
  motionPreset: VideoMotionPresetId;
  motionLabel: string;
  durationSec: number;
} {
  pruneOldJobs();

  const { mimeType, base64Data } = parseReferenceImageDataUrl(
    params.referenceImageDataUrl,
  );
  const motionPreset = sanitizeMotionPreset(params.motionPreset);
  const preset = getVideoMotionPreset(motionPreset);
  const styleId = sanitizeStyleId(params.styleId);
  const lightingMood = sanitizeLightingMood(params.lightingMood);
  const voiceName = sanitizeVoiceId(params.voiceName);

  // Verify API key upfront before returning 202
  getApiKey();

  const styleLabel =
    typeof params.styleLabel === 'string' && params.styleLabel.trim()
      ? params.styleLabel.trim().slice(0, 60)
      : 'Styled Interior';
  const lightingLabel =
    typeof params.lightingLabel === 'string' && params.lightingLabel.trim()
      ? params.lightingLabel.trim().slice(0, 60)
      : 'Natural Daylight';
  const roomName =
    typeof params.roomName === 'string' && params.roomName.trim()
      ? params.roomName.trim().slice(0, 60)
      : 'Living Room';
  const customNotes =
    typeof params.customNotes === 'string'
      ? params.customNotes.trim().slice(0, 320)
      : undefined;

  const existingSong = parseOptionalAudioDataUrl(params.soundtrackAudioDataUrl);
  const existingNarrative = parseOptionalAudioDataUrl(params.walkthroughAudioDataUrl);
  const existingTranscript =
    typeof params.walkthroughTranscript === 'string' && params.walkthroughTranscript.trim()
      ? params.walkthroughTranscript.trim().slice(0, 1200)
      : undefined;

  const initialStage =
    existingSong && existingNarrative
      ? 'Synthesising 15-second walkthrough video with Gemini Omni…'
      : 'Synthesising 15-second walkthrough video, Lyria soundtrack, and spoken narrative…';

  const jobId = `vid-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const record: VideoJobRecord = {
    id: jobId,
    status: 'running',
    stage: initialStage,
    motionPreset,
    motionLabel: preset.label,
    styleLabel,
    lightingLabel,
    roomName,
    startedAt: Date.now(),
    durationSec: TARGET_CLIP_DURATION_SEC,
    mimeType: 'video/mp4',
    includesMusic: true,
    includesNarrative: true,
    transcript: existingTranscript,
    voiceName,
  };
  videoJobs.set(jobId, record);

  void runCombinedClipPipeline({
    jobId,
    mimeType,
    base64Data,
    motionPreset,
    styleId,
    lightingMood,
    styleLabel,
    lightingLabel,
    roomName,
    customNotes,
    room: params.room,
    voiceName,
    existingSong,
    existingNarrative,
    existingTranscript,
  });

  return {
    jobId,
    status: 'running',
    stage: initialStage,
    motionPreset,
    motionLabel: preset.label,
    durationSec: TARGET_CLIP_DURATION_SEC,
  };
}

export function getVideoJob(jobId: string): VideoJobRecord | undefined {
  return videoJobs.get(jobId);
}
