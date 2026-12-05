import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  extractSpaceFromMedia,
  MAX_MEDIA_BYTES,
  resolveVerifiedMimeType,
} from './server/spaceExtractor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || (IS_PROD ? 8080 : 3000);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_BYTES,
    files: 1,
    fields: 6,
  },
});

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 10 * 1024 * 1024,
      files: 1,
      fields: 4,
    },
  });

  const handleGeminiApiError = (
    err: unknown,
    res: Response,
    fallbackMessage: string,
  ) => {
    const message = err instanceof Error ? err.message : fallbackMessage;
    const statusCode =
      (err as Error & { statusCode?: number; status?: number }).statusCode ??
      (err as Error & { status?: number }).status;

    if (
      /API_KEY_INVALID|PERMISSION_DENIED|403/i.test(message) ||
      statusCode === 403
    ) {
      res.status(403).json({
        error:
          'Gemini API access was rejected. Please verify your GEMINI_API_KEY and billing tier in Settings > Secrets.',
      });
      return;
    }

    if (/RESOURCE_EXHAUSTED|429/i.test(message) || statusCode === 429) {
      res.status(429).json({
        error:
          'Gemini API quota limit reached. Please try again shortly or review your API key billing tier in Settings > Secrets.',
      });
      return;
    }

    res
      .status(statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 500)
      .json({
        error: message,
      });
  };

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.post(
    '/api/space/extract',
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('media')(req, res, (err: unknown) => {
        if (!err) {
          next();
          return;
        }
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error:
              'The uploaded file exceeds the 15 MB limit. Please choose a smaller image, PDF, or shorter walkthrough clip.',
          });
          return;
        }
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Could not read the uploaded media file.',
        });
      });
    },
    async (req: Request, res: Response) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({
          error:
            'Please select a floor plan, room photo, or short walkthrough video to upload.',
        });
        return;
      }

      const verifiedMime = resolveVerifiedMimeType(file.buffer, file.mimetype);
      if (!verifiedMime) {
        res.status(400).json({
          error:
            'Unsupported or invalid media format. Please upload a valid PNG, JPG, WebP, PDF, or MP4/WebM/MOV clip under 15 MB.',
        });
        return;
      }

      const mediaKind =
        typeof req.body?.mediaKind === 'string' ? req.body.mediaKind : undefined;
      const userNotes =
        typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 400) : undefined;

      try {
        const extracted = await extractSpaceFromMedia({
          buffer: file.buffer,
          mimeType: verifiedMime,
          mediaKind,
          userNotes,
        });
        res.json(extracted);
      } catch (err) {
        handleGeminiApiError(err, res, 'Space extraction failed.');
      }
    },
  );

  app.post('/api/space/generate-plans', async (req: Request, res: Response) => {
    try {
      const { generateThreeSpacePlans, sanitizeIntakeInput, sanitizeRoomInput } =
        await import('./server/spacePlanner.ts');
      const room = sanitizeRoomInput(req.body?.room);
      const lifestyle = sanitizeIntakeInput(req.body?.lifestyle);
      const result = await generateThreeSpacePlans({ room, lifestyle });
      res.json(result);
    } catch (err) {
      handleGeminiApiError(err, res, 'Could not generate space plans.');
    }
  });

  app.post('/api/visualiser/render', async (req: Request, res: Response) => {
    try {
      const {
        generateStyledRender,
        sanitizeLightingMood,
        sanitizeStyleId,
      } = await import('./server/visualiserService.ts');
      const result = await generateStyledRender({
        snapshotDataUrl: req.body?.snapshotDataUrl,
        styleId: sanitizeStyleId(req.body?.styleId),
        lightingMood: sanitizeLightingMood(req.body?.lightingMood),
        customNotes: req.body?.customNotes,
        cameraLabel: req.body?.cameraLabel,
        room: req.body?.room,
      });
      res.json(result);
    } catch (err) {
      handleGeminiApiError(err, res, 'Could not generate styled interior render.');
    }
  });

  app.post('/api/visualiser/soundtrack', async (req: Request, res: Response) => {
    try {
      const {
        generateRoomSoundtrack,
        sanitizeLightingMood,
        sanitizeStyleId,
      } = await import('./server/visualiserService.ts');
      const result = await generateRoomSoundtrack({
        styleId: sanitizeStyleId(req.body?.styleId),
        lightingMood: sanitizeLightingMood(req.body?.lightingMood),
        roomName: req.body?.roomName,
        customNotes: req.body?.customNotes,
        referenceImageDataUrl: req.body?.referenceImageDataUrl,
      });
      res.json(result);
    } catch (err) {
      handleGeminiApiError(err, res, 'Could not generate Lyria room soundtrack.');
    }
  });

  app.post('/api/visualiser/walkthrough', async (req: Request, res: Response) => {
    try {
      const {
        generateDesignWalkthrough,
        sanitizeLightingMood,
        sanitizeStyleId,
        sanitizeVoiceId,
      } = await import('./server/visualiserService.ts');
      const result = await generateDesignWalkthrough({
        room: req.body?.room,
        styleId: sanitizeStyleId(req.body?.styleId),
        lightingMood: sanitizeLightingMood(req.body?.lightingMood),
        customNotes: req.body?.customNotes,
        voiceName: sanitizeVoiceId(req.body?.voiceName),
      });
      res.json(result);
    } catch (err) {
      handleGeminiApiError(err, res, 'Could not generate spoken design walkthrough.');
    }
  });

  app.post(
    '/api/visualiser/transcribe',
    (req: Request, res: Response, next: NextFunction) => {
      audioUpload.single('audio')(req, res, (err: unknown) => {
        if (!err) {
          next();
          return;
        }
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Voice recording exceeds the 10 MB limit. Please record a shorter note.',
          });
          return;
        }
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Could not read the recorded audio note.',
        });
      });
    },
    async (req: Request, res: Response) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({
          error: 'No audio recording was received. Please try recording again.',
        });
        return;
      }

      try {
        const { transcribeStyleNotes } = await import('./server/visualiserService.ts');
        const result = await transcribeStyleNotes({
          buffer: file.buffer,
          mimeType: file.mimetype || 'audio/webm',
        });
        res.json(result);
      } catch (err) {
        handleGeminiApiError(err, res, 'Could not transcribe voice notes.');
      }
    },
  );

  // Step 5: Lengthened Animated 3D Video Clip (15s Omni + Softer Lyria Song + Spoken Narrative)
  app.post('/api/visualiser/video/start', async (req: Request, res: Response) => {
    try {
      const { startAnimatedClipJob } = await import('./server/videoService.ts');
      const job = startAnimatedClipJob({
        referenceImageDataUrl: req.body?.referenceImageDataUrl,
        motionPreset: req.body?.motionPreset,
        styleId: req.body?.styleId,
        lightingMood: req.body?.lightingMood,
        styleLabel: req.body?.styleLabel,
        lightingLabel: req.body?.lightingLabel,
        roomName: req.body?.roomName,
        customNotes: req.body?.customNotes,
        room: req.body?.room,
        voiceName: req.body?.voiceName,
        soundtrackAudioDataUrl: req.body?.soundtrackAudioDataUrl,
        walkthroughAudioDataUrl: req.body?.walkthroughAudioDataUrl,
        walkthroughTranscript: req.body?.walkthroughTranscript,
      });
      res.status(202).json(job);
    } catch (err) {
      handleGeminiApiError(err, res, 'Could not start animated clip generation.');
    }
  });

  app.get('/api/visualiser/video/:jobId', async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const { getVideoJob } = await import('./server/videoService.ts');
    const job = getVideoJob(jobId);

    if (!job) {
      res.status(404).json({
        error: 'Video generation job not found or expired. Please generate a new clip.',
      });
      return;
    }

    const elapsedSec = Math.max(
      0,
      Math.floor(((job.completedAt ?? Date.now()) - job.startedAt) / 1000),
    );

    if (job.status === 'running') {
      res.json({
        jobId: job.id,
        status: 'running',
        stage: job.stage,
        elapsedSec,
        motionPreset: job.motionPreset,
        motionLabel: job.motionLabel,
        durationSec: job.durationSec,
      });
      return;
    }

    if (job.status === 'failed') {
      res.json({
        jobId: job.id,
        status: 'failed',
        stage: job.stage,
        elapsedSec,
        error: job.error || 'Animated clip generation failed.',
        errorStatusCode: job.errorStatusCode ?? 500,
      });
      return;
    }

    res.json({
      jobId: job.id,
      status: 'completed',
      stage: job.stage,
      elapsedSec,
      motionPreset: job.motionPreset,
      motionLabel: job.motionLabel,
      durationSec: job.durationSec,
      includesMusic: job.includesMusic,
      includesNarrative: job.includesNarrative,
      transcript: job.transcript,
      voiceName: job.voiceName,
      mimeType: job.mimeType,
      sizeBytes: job.videoBuffer?.length ?? 0,
      videoUrl: `/api/visualiser/video/${encodeURIComponent(job.id)}/file`,
      downloadUrl: `/api/visualiser/video/${encodeURIComponent(job.id)}/file?download=1`,
    });
  });

  app.get('/api/visualiser/video/:jobId/file', async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const { getVideoJob } = await import('./server/videoService.ts');
    const job = getVideoJob(jobId);

    if (!job || job.status !== 'completed' || !job.videoBuffer) {
      res.status(404).json({ error: 'Generated MP4 clip is not available.' });
      return;
    }

    const buffer = job.videoBuffer;
    const total = buffer.length;
    const isDownload = req.query.download === '1';
    const slugRoom = job.roomName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'room';
    const slugStyle = job.styleLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'styled';
    const filename = `${slugRoom}-${slugStyle}-${job.motionPreset}-${job.durationSec}s.mp4`;

    res.setHeader('Content-Type', job.mimeType || 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const end = Math.min(
        total - 1,
        parts[1] ? parseInt(parts[1], 10) : total - 1,
      );
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunk = buffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.send(chunk);
      return;
    }

    res.setHeader('Content-Length', String(total));
    res.send(buffer);
  });

  // Ensure unmatched /api/* routes always return JSON, never SPA index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global JSON error handler for /api/* so Express never emits HTML error pages
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Internal server error.';
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aiteiler Plan server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aiteiler Plan server:', err);
  process.exit(1);
});
