import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Columns2,
  Download,
  Eye,
  Loader2,
  Maximize2,
  Mic,
  Music,
  RotateCw,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { FurnitureItem, Room } from '../../types/space';
import {
  getLightingPreset,
  getStylePreset,
  INTERIOR_STYLE_PRESETS,
  LIGHTING_MOOD_PRESETS,
  VISUALISER_CAMERA_PRESETS,
  WALKTHROUGH_VOICES,
  type DesignWalkthrough,
  type InteriorStyleId,
  type LightingMoodId,
  type RoomSoundtrack,
  type StyledRenderItem,
  type VisualiserCameraId,
  type WalkthroughVoiceId,
} from '../../types/visualiser';
import { formatMm, getRoomAreaSqM } from '../../utils/geometry';
import { downloadDataUrlAsPng } from '../../utils/imageExport';
import {
  RoomVisualiser3D,
  type RoomVisualiser3DHandle,
} from '../RoomVisualiser3D';

interface Visualiser3DStepProps {
  rooms: Room[];
  selectedFurnitureId: string | null;
  styledRenders: StyledRenderItem[];
  soundtrack: RoomSoundtrack | null;
  walkthrough: DesignWalkthrough | null;
  onSelectFurniture: (id: string | null) => void;
  onUpdateFurniture: (id: string, patch: Partial<FurnitureItem>) => void;
  onAddStyledRender: (render: StyledRenderItem) => void;
  onToggleFavouriteRender: (id: string) => void;
  onDeleteStyledRender: (id: string) => void;
  onSetSoundtrack: (track: RoomSoundtrack | null) => void;
  onSetWalkthrough: (narration: DesignWalkthrough | null) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

export const Visualiser3DStep: React.FC<Visualiser3DStepProps> = ({
  rooms,
  selectedFurnitureId,
  styledRenders,
  soundtrack,
  walkthrough,
  onSelectFurniture,
  onUpdateFurniture,
  onAddStyledRender,
  onToggleFavouriteRender,
  onDeleteStyledRender,
  onSetSoundtrack,
  onSetWalkthrough,
  onPrevStep,
  onNextStep,
}) => {
  const room = rooms[0];
  const visualiserRef = useRef<RoomVisualiser3DHandle | null>(null);

  // 3D viewport state
  const [cameraPreset, setCameraPreset] = useState<VisualiserCameraId>('corner');
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [cutawayWalls, setCutawayWalls] = useState(true);
  const [showFloorGrid, setShowFloorGrid] = useState(true);

  // Style customiser state
  const [selectedStyleId, setSelectedStyleId] = useState<InteriorStyleId>('japandi');
  const [lightingMood, setLightingMood] = useState<LightingMoodId>('morning_daylight');
  const [customNotes, setCustomNotes] = useState('');

  // Render generation state
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Lyria soundtrack state
  const [isComposingMusic, setIsComposingMusic] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);

  // Gemini TTS walkthrough state
  const [selectedVoice, setSelectedVoice] = useState<WalkthroughVoiceId>('Kore');
  const [isGeneratingWalkthrough, setIsGeneratingWalkthrough] = useState(false);
  const [walkthroughError, setWalkthroughError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  // Voice-to-style notes dictation state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [isTranscribingVoice, setIsTranscribingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // Gallery comparison & preview state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showComparePanel, setShowComparePanel] = useState(false);
  const [showClayInCompare, setShowClayInCompare] = useState(false);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [clayPeekIds, setClayPeekIds] = useState<Record<string, boolean>>({});
  const [lightboxRenderId, setLightboxRenderId] = useState<string | null>(null);

  useEffect(() => {
    if (!isRecordingVoice) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecordingVoice]);

  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Keep compareIds pruned if a render is removed
  useEffect(() => {
    const validIds = new Set(styledRenders.map((r) => r.id));
    setCompareIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      if (next.length < 2 && showComparePanel) {
        setShowComparePanel(false);
      }
      return next;
    });
  }, [styledRenders, showComparePanel]);

  if (!room) return null;

  const selectedFurniture =
    room.furniture.find((item) => item.id === selectedFurnitureId) ?? null;
  const activeStyle = getStylePreset(selectedStyleId);
  const activeLighting = getLightingPreset(lightingMood);
  const activeCameraMeta =
    VISUALISER_CAMERA_PRESETS.find((c) => c.id === cameraPreset) ??
    VISUALISER_CAMERA_PRESETS[0];

  const handleSelectCameraPreset = (presetId: VisualiserCameraId) => {
    if (presetId === cameraPreset) {
      setCameraResetNonce((n) => n + 1);
    } else {
      setCameraPreset(presetId);
      setCameraResetNonce((n) => n + 1);
    }
    // Use full enclosed walls for Eye-Level Entry and cutaway walls for overview angles
    if (presetId === 'eye_level') {
      setCutawayWalls(false);
    } else {
      setCutawayWalls(true);
    }
  };

  const captureCleanClaySnapshot = async (): Promise<string | null> => {
    if (selectedFurnitureId) {
      onSelectFurniture(null);
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      });
    }
    return visualiserRef.current?.captureSnapshotPng() ?? null;
  };

  const handleSaveClaySnapshot = async () => {
    const dataUrl = await captureCleanClaySnapshot();
    if (!dataUrl) {
      setRenderError('Could not capture a snapshot from the 3D viewport.');
      return;
    }
    const slug = room.name.toLowerCase().replace(/\s+/g, '-');
    downloadDataUrl(dataUrl, `${slug}-3d-clay-${cameraPreset}.png`);
  };

  const handleGenerateStyledRender = async () => {
    if (isRendering) return;
    setRenderError(null);
    setIsRendering(true);

    try {
      const claySnapshotDataUrl = await captureCleanClaySnapshot();
      if (!claySnapshotDataUrl) {
        throw new Error(
          'Unable to capture a PNG snapshot from the 3D clay canvas. Please ensure the 3D viewport is visible and try again.',
        );
      }

      const res = await fetch('/api/visualiser/render', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          snapshotDataUrl: claySnapshotDataUrl,
          styleId: selectedStyleId,
          lightingMood,
          customNotes,
          cameraLabel: activeCameraMeta.label,
          room,
        }),
      });

      const payload = await parseJsonSafe<{
        imageDataUrl?: string;
        styleLabel?: string;
        lightingLabel?: string;
        error?: string;
      }>(res);

      if (!res.ok || !payload?.imageDataUrl) {
        throw new Error(
          payload?.error ||
            `Styled render request failed (HTTP ${res.status}). Please try again.`,
        );
      }

      const newRender: StyledRenderItem = {
        id: `render-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        imageDataUrl: payload.imageDataUrl,
        claySnapshotDataUrl,
        styleId: selectedStyleId,
        styleLabel: payload.styleLabel || activeStyle.name,
        lightingMood,
        lightingLabel: payload.lightingLabel || activeLighting.label,
        cameraId: cameraPreset,
        cameraLabel: activeCameraMeta.label,
        customNotes: customNotes.trim(),
        createdAt: new Date().toISOString(),
        isFavourite: false,
      };

      onAddStyledRender(newRender);
    } catch (err) {
      setRenderError(
        err instanceof Error
          ? err.message
          : 'Could not generate a styled render. Please try again.',
      );
    } finally {
      setIsRendering(false);
    }
  };

  const handleGenerateSoundtrack = async () => {
    if (isComposingMusic) return;
    setMusicError(null);
    setIsComposingMusic(true);

    try {
      // Use the newest styled render in the current style if available, otherwise text-only Lyria direction
      const matchingRender = styledRenders.find((r) => r.styleId === selectedStyleId);
      const res = await fetch('/api/visualiser/soundtrack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          styleId: selectedStyleId,
          lightingMood,
          roomName: room.name,
          customNotes,
          referenceImageDataUrl: matchingRender?.imageDataUrl,
        }),
      });

      const payload = await parseJsonSafe<{
        audioDataUrl?: string;
        styleLabel?: string;
        lightingLabel?: string;
        promptSummary?: string;
        lyriaNotes?: string;
        error?: string;
      }>(res);

      if (!res.ok || !payload?.audioDataUrl) {
        throw new Error(
          payload?.error ||
            `Could not compose Lyria soundtrack (HTTP ${res.status}).`,
        );
      }

      onSetSoundtrack({
        id: `track-${Date.now()}`,
        audioDataUrl: payload.audioDataUrl,
        styleId: selectedStyleId,
        styleLabel: payload.styleLabel || activeStyle.name,
        lightingMood,
        lightingLabel: payload.lightingLabel || activeLighting.label,
        promptSummary:
          payload.promptSummary || `${activeStyle.name} · ${activeLighting.label}`,
        lyriaNotes: payload.lyriaNotes,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setMusicError(
        err instanceof Error
          ? err.message
          : 'Could not compose the room soundtrack.',
      );
    } finally {
      setIsComposingMusic(false);
    }
  };

  const handleGenerateWalkthrough = async () => {
    if (isGeneratingWalkthrough) return;
    setWalkthroughError(null);
    setIsGeneratingWalkthrough(true);

    try {
      const res = await fetch('/api/visualiser/walkthrough', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          room,
          styleId: selectedStyleId,
          lightingMood,
          customNotes,
          voiceName: selectedVoice,
        }),
      });

      const payload = await parseJsonSafe<{
        audioDataUrl?: string;
        transcript?: string;
        styleLabel?: string;
        lightingLabel?: string;
        voiceName?: WalkthroughVoiceId;
        error?: string;
      }>(res);

      if (!res.ok || !payload?.audioDataUrl) {
        throw new Error(
          payload?.error ||
            `Could not generate spoken walkthrough (HTTP ${res.status}).`,
        );
      }

      onSetWalkthrough({
        id: `walkthrough-${Date.now()}`,
        audioDataUrl: payload.audioDataUrl,
        transcript: payload.transcript || '',
        styleLabel: payload.styleLabel || activeStyle.name,
        lightingLabel: payload.lightingLabel || activeLighting.label,
        voiceName: payload.voiceName || selectedVoice,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setWalkthroughError(
        err instanceof Error
          ? err.message
          : 'Could not generate spoken design walkthrough.',
      );
    } finally {
      setIsGeneratingWalkthrough(false);
    }
  };

  const handleToggleVoiceDictation = async () => {
    setVoiceError(null);

    if (isRecordingVoice) {
      mediaRecorderRef.current?.stop();
      setIsRecordingVoice(false);
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('Microphone dictation is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;

        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setVoiceError('Recording was too short. Please speak for a second or two.');
          return;
        }

        setIsTranscribingVoice(true);
        try {
          const formData = new FormData();
          const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
          formData.append('audio', blob, `style-note.${ext}`);

          const res = await fetch('/api/visualiser/transcribe', {
            method: 'POST',
            body: formData,
          });
          const payload = await parseJsonSafe<{
            transcript?: string;
            error?: string;
          }>(res);

          if (!res.ok || !payload?.transcript) {
            throw new Error(
              payload?.error || 'Could not transcribe voice note.',
            );
          }

          setCustomNotes((prev) =>
            prev.trim()
              ? `${prev.trim()} ${payload.transcript}`
              : payload.transcript || '',
          );
        } catch (err) {
          setVoiceError(
            err instanceof Error
              ? err.message
              : 'Voice transcription failed. Please try again.',
          );
        } finally {
          setIsTranscribingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setVoiceError(
        'Microphone access was denied or unavailable. Please type your style notes below.',
      );
    }
  };

  const handleToggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((item) => item !== id);
        if (next.length < 2) setShowComparePanel(false);
        return next;
      }
      if (prev.length >= 2) {
        const next = [prev[1], id];
        setShowComparePanel(true);
        return next;
      }
      const next = [...prev, id];
      if (next.length === 2) setShowComparePanel(true);
      return next;
    });
  };

  const handleQuickCompareLatest = () => {
    if (showComparePanel) {
      setShowComparePanel(false);
      return;
    }
    if (compareIds.length === 2) {
      setShowComparePanel(true);
      return;
    }
    if (styledRenders.length >= 2) {
      setCompareIds([styledRenders[0].id, styledRenders[1].id]);
      setShowComparePanel(true);
    }
  };

  const favouriteCount = styledRenders.filter((r) => r.isFavourite).length;
  const displayedRenders = favouritesOnly
    ? styledRenders.filter((r) => r.isFavourite)
    : styledRenders;

  const comparedRenders = compareIds
    .map((id) => styledRenders.find((r) => r.id === id))
    .filter((item): item is StyledRenderItem => Boolean(item));

  const lightboxRender = lightboxRenderId
    ? styledRenders.find((r) => r.id === lightboxRenderId) ?? null
    : null;

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-6 py-6">
      {/* Studio Step Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E7EC] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
            3D Visualiser &amp; Style Customiser
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#667085] tabular-nums">
            <span className="font-medium text-[#344054]">{room.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {formatMm(room.widthMm)} × {formatMm(room.depthMm)} ×{' '}
              {formatMm(room.ceilingHeightMm)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{getRoomAreaSqM(room).toFixed(2)} m²</span>
            <span aria-hidden="true">·</span>
            <span>{room.furniture.length} furniture pieces synced from 2D plan</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrevStep}
            className="rounded-md border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap"
          >
            Back to 2D Plan
          </button>
          <button
            type="button"
            onClick={onNextStep}
            className="rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
          >
            Continue to Export
          </button>
        </div>
      </div>

      {/* Primary Two-Column Visualiser & Style Customiser */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: 3D Clay Viewport + Lyria & Gemini Audio Studio */}
        <div className="space-y-4 lg:col-span-7 xl:col-span-8">
          <section className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
            {/* Viewport Control Strip: 3 Quick Camera Presets + Display Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#FAFBFC] px-4 py-2.5">
              <div
                className="flex flex-wrap items-center gap-1 rounded-md bg-[#EEF1F5] p-1"
                role="group"
                aria-label="3D camera presets"
              >
                {VISUALISER_CAMERA_PRESETS.map((preset) => {
                  const active = cameraPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectCameraPreset(preset.id)}
                      title={preset.description}
                      className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#475467] hover:text-[#111827]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCutawayWalls((v) => !v)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    cutawayWalls
                      ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  }`}
                >
                  {cutawayWalls ? 'Cutaway Walls' : 'Full Walls'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowFloorGrid((g) => !g)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    showFloorGrid
                      ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  }`}
                >
                  Grid
                </button>
                <button
                  type="button"
                  onClick={handleSaveClaySnapshot}
                  title="Download raw 3D clay PNG snapshot"
                  className="inline-flex items-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Clay PNG
                </button>
              </div>
            </div>

            {/* Interactive Three.js White-Clay Viewport */}
            <div className="relative h-[440px] w-full bg-[#F3F5F8] sm:h-[500px]">
              <RoomVisualiser3D
                ref={visualiserRef}
                rooms={rooms}
                selectedFurnitureId={selectedFurnitureId}
                onSelectFurniture={onSelectFurniture}
                cutawayFrontWalls={cutawayWalls}
                showFloorGrid={showFloorGrid}
                cameraPreset={cameraPreset}
                cameraResetNonce={cameraResetNonce}
                lightingPreset={lightingMood}
              />

              {/* Subtle selected item inspector (only if user clicks a piece in 3D) */}
              {selectedFurniture && (
                <div className="absolute top-3 right-3 z-10 flex items-center gap-3 rounded-md border border-[#E4E7EC] bg-white/95 px-3 py-2 shadow-xs">
                  <div className="text-xs">
                    <div className="font-semibold text-[#111827]">
                      {selectedFurniture.name}
                    </div>
                    <div className="font-mono text-[11px] text-[#667085] tabular-nums">
                      {selectedFurniture.widthMm} × {selectedFurniture.depthMm} ×{' '}
                      {selectedFurniture.heightMm} mm
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateFurniture(selectedFurniture.id, {
                        rotationDeg: (selectedFurniture.rotationDeg + 90) % 360,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#D0D5DD] bg-white px-2 py-1 text-[11px] font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                  >
                    <RotateCw className="h-3 w-3" />
                    Rotate
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectFurniture(null)}
                    aria-label="Clear selection"
                    className="rounded p-1 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Minimal unobtrusive orbit instruction */}
              <div className="pointer-events-none absolute bottom-3 left-3 rounded border border-[#E4E7EC] bg-white/90 px-2.5 py-1 text-[11px] text-[#475467]">
                Drag to orbit · Scroll to zoom · Right-drag to pan
              </div>
            </div>
          </section>

          {/* Room Ambience & Audio Studio (Lyria Music + Gemini TTS Walkthrough) */}
          <section className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
            <div className="grid grid-cols-1 divide-y divide-[#E4E7EC] md:grid-cols-2 md:divide-x md:divide-y-0">
              {/* Lyria Ambient Room Soundtrack */}
              <div className="flex flex-col justify-between gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <Music className="h-3.5 w-3.5 text-[#1E3A5F]" />
                      <span>Lyria Room Soundtrack</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#667085]">
                      Compose a 30-second instrumental ambience matched to{' '}
                      <span className="font-medium text-[#344054]">
                        {activeStyle.name}
                      </span>{' '}
                      in {activeLighting.label}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateSoundtrack}
                    disabled={isComposingMusic}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#1E3A5F] bg-[#EEF3F8] px-3 py-1.5 text-xs font-medium text-[#1E3A5F] transition-colors hover:bg-[#E1EBF5] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                  >
                    {isComposingMusic ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Composing…
                      </>
                    ) : soundtrack ? (
                      'Recompose'
                    ) : (
                      'Compose Song'
                    )}
                  </button>
                </div>

                {musicError && (
                  <p className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] text-[#B91C1C]">
                    {musicError}
                  </p>
                )}

                {soundtrack ? (
                  <div className="space-y-2 rounded-md border border-[#E4E7EC] bg-[#F8F9FA] p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#344054]">
                        {soundtrack.promptSummary}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadDataUrl(
                            soundtrack.audioDataUrl,
                            `${room.name.toLowerCase().replace(/\s+/g, '-')}-${soundtrack.styleId}-soundtrack.mp3`,
                          )
                        }
                        className="inline-flex items-center gap-1 text-[#1E3A5F] hover:underline whitespace-nowrap"
                      >
                        <Download className="h-3 w-3" />
                        MP3
                      </button>
                    </div>
                    <audio
                      controls
                      loop
                      src={soundtrack.audioDataUrl}
                      className="h-8 w-full"
                    />
                  </div>
                ) : (
                  <div className="rounded-md border border-dashed border-[#D0D5DD] bg-[#F9FAFB] px-3 py-2.5 text-[11px] text-[#667085]">
                    Press <span className="font-medium text-[#344054]">Compose Song</span> to
                    score your 3D walkthrough with Lyria.
                  </div>
                )}
              </div>

              {/* Gemini Spoken Interior Design Walkthrough */}
              <div className="flex flex-col justify-between gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <Volume2 className="h-3.5 w-3.5 text-[#1E3A5F]" />
                      <span>Spoken Design Walkthrough</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#667085]">
                      Listen to an architectural tour of your layout, materials, and
                      lighting mood.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <select
                      aria-label="Narrator voice"
                      value={selectedVoice}
                      onChange={(e) =>
                        setSelectedVoice(e.target.value as WalkthroughVoiceId)
                      }
                      className="rounded-md border border-[#D0D5DD] bg-white px-2 py-1.5 text-xs text-[#344054] focus:border-[#1E3A5F] focus:outline-none"
                    >
                      {WALKTHROUGH_VOICES.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleGenerateWalkthrough}
                      disabled={isGeneratingWalkthrough}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                    >
                      {isGeneratingWalkthrough ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Narrating…
                        </>
                      ) : walkthrough ? (
                        'Regenerate'
                      ) : (
                        'Narrate Space'
                      )}
                    </button>
                  </div>
                </div>

                {walkthroughError && (
                  <p className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] text-[#B91C1C]">
                    {walkthroughError}
                  </p>
                )}

                {walkthrough ? (
                  <div className="space-y-2 rounded-md border border-[#E4E7EC] bg-[#F8F9FA] p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#344054]">
                        {walkthrough.styleLabel} · {walkthrough.lightingLabel} (
                        {walkthrough.voiceName})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowTranscript((v) => !v)}
                        className="text-[#1E3A5F] hover:underline whitespace-nowrap"
                      >
                        {showTranscript ? 'Hide script' : 'Read script'}
                      </button>
                    </div>
                    <audio
                      controls
                      src={walkthrough.audioDataUrl}
                      className="h-8 w-full"
                    />
                    {showTranscript && walkthrough.transcript && (
                      <p className="border-t border-[#E4E7EC] pt-2 text-[11px] leading-relaxed text-[#475467]">
                        {walkthrough.transcript}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-md border border-dashed border-[#D0D5DD] bg-[#F9FAFB] px-3 py-2.5 text-[11px] text-[#667085]">
                    Press <span className="font-medium text-[#344054]">Narrate Space</span>{' '}
                    for a spoken British-English tour while exploring the 3D view.
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Style Customiser Panel */}
        <aside className="lg:col-span-5 xl:col-span-4">
          <div className="space-y-5 rounded-lg border border-[#E4E7EC] bg-white p-5">
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                Style Customiser
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Preserves your exact walls, doors, windows, and furniture placement
                while rendering photorealistic materials and lighting.
              </p>
            </div>

            {/* 6 Preset Style Cards */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#344054]">
                  Interior Style Preset
                </span>
                <span className="text-[11px] text-[#667085]">
                  {activeStyle.name}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {INTERIOR_STYLE_PRESETS.map((style) => {
                  const selected = selectedStyleId === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setSelectedStyleId(style.id)}
                      className={`flex flex-col rounded-md border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#1E3A5F] bg-[#F3F6FA] ring-1 ring-[#1E3A5F]'
                          : 'border-[#E4E7EC] bg-white hover:border-[#CBD5E1] hover:bg-[#FAFBFC]'
                      }`}
                    >
                      <div className="flex w-full overflow-hidden rounded-xs border border-black/5">
                        {style.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="h-2.5 flex-1"
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                      <span className="mt-2 text-xs font-semibold text-[#111827]">
                        {style.name}
                      </span>
                      <span className="mt-0.5 line-clamp-1 text-[11px] text-[#667085]">
                        {style.tagline}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3-Way Lighting Mood Toggle */}
            <div>
              <span className="mb-2 block text-xs font-semibold text-[#344054]">
                Lighting Mood
              </span>
              <div
                className="grid grid-cols-3 gap-1.5 rounded-md bg-[#F2F4F7] p-1"
                role="radiogroup"
                aria-label="Lighting mood"
              >
                {LIGHTING_MOOD_PRESETS.map((mood) => {
                  const active = lightingMood === mood.id;
                  return (
                    <button
                      key={mood.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setLightingMood(mood.id)}
                      className={`rounded px-2 py-2 text-center text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#475467] hover:text-[#111827]'
                      }`}
                    >
                      {mood.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-[#667085]">
                {activeLighting.shortDesc}
              </p>
            </div>

            {/* Custom Style Notes + Voice Dictation */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="custom-style-notes"
                  className="text-xs font-semibold text-[#344054]"
                >
                  Custom Style Notes
                </label>
                <button
                  type="button"
                  onClick={handleToggleVoiceDictation}
                  disabled={isTranscribingVoice}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isRecordingVoice
                      ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  } disabled:opacity-60`}
                >
                  {isTranscribingVoice ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Transcribing…
                    </>
                  ) : isRecordingVoice ? (
                    <>
                      <Square className="h-3 w-3 fill-current" />
                      Stop ({formatTimer(recordingSeconds)})
                    </>
                  ) : (
                    <>
                      <Mic className="h-3 w-3" />
                      Dictate Notes
                    </>
                  )}
                </button>
              </div>
              <textarea
                id="custom-style-notes"
                rows={3}
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
                maxLength={500}
                placeholder="e.g. Smoked oak parquet flooring, oatmeal bouclé sofa, sheer linen curtains, brushed brass floor lamp..."
                className="w-full resize-none rounded-md border border-[#D0D5DD] bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-[#98A2B3] focus:border-[#1E3A5F] focus:outline-none"
              />
              {voiceError && (
                <p className="mt-1 text-[11px] text-[#B91C1C]">{voiceError}</p>
              )}
            </div>

            {/* Primary Render CTA */}
            <div className="space-y-2.5 border-t border-[#F2F4F7] pt-4">
              <button
                type="button"
                onClick={handleGenerateStyledRender}
                disabled={isRendering}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isRendering ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Rendering {activeStyle.name}…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Styled Render
                  </>
                )}
              </button>

              <p className="text-center text-[11px] text-[#667085]">
                Captures the current <span className="font-medium">{activeCameraMeta.label}</span>{' '}
                camera angle and saves to your comparison gallery below.
              </p>

              {renderError && (
                <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                  {renderError}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* In-Session Multi-Style Gallery */}
      <section className="space-y-4 rounded-lg border border-[#E4E7EC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F4F7] pb-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">
              Multi-Style Gallery
              <span className="ml-2 font-mono text-xs font-normal text-[#667085] tabular-nums">
                {styledRenders.length}{' '}
                {styledRenders.length === 1 ? 'render' : 'renders'} in session
              </span>
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Generate 2 to 4 styles of the same layout, compare any two side by
              side, and star your favourite render.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {favouriteCount > 0 && (
              <button
                type="button"
                onClick={() => setFavouritesOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  favouritesOnly
                    ? 'border-[#B45309] bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    favouritesOnly ? 'fill-[#D97706] text-[#D97706]' : ''
                  }`}
                />
                Favourites ({favouriteCount})
              </button>
            )}

            <button
              type="button"
              onClick={handleQuickCompareLatest}
              disabled={styledRenders.length < 2}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${
                showComparePanel
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                  : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              {showComparePanel
                ? 'Close Side-by-Side'
                : `Compare Side by Side${compareIds.length > 0 ? ` (${compareIds.length}/2)` : ''}`}
            </button>
          </div>
        </div>

        {/* Side-by-Side Comparison Workspace */}
        {showComparePanel && comparedRenders.length === 2 && (
          <div className="space-y-3 rounded-lg border border-[#1E3A5F]/25 bg-[#F8FAFC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#111827]">
                Side-by-Side Style Comparison
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowClayInCompare((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    showClayInCompare
                      ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  {showClayInCompare ? 'Showing 3D Clay Reference' : 'Verify 3D Clay Reference'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowComparePanel(false)}
                  className="rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475467] hover:bg-[#F9FAFB]"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {comparedRenders.map((item, idx) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-md border border-[#E4E7EC] bg-white"
                >
                  <div className="flex items-center justify-between border-b border-[#F2F4F7] px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono text-[11px] text-[#667085]">
                        Option {idx === 0 ? 'A' : 'B'} ·{' '}
                      </span>
                      <span className="font-semibold text-[#111827]">
                        {item.styleLabel}
                      </span>
                      <span className="ml-1.5 text-[11px] text-[#667085]">
                        {item.lightingLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFavouriteRender(item.id)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[#344054] hover:bg-[#F2F4F7]"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          item.isFavourite
                            ? 'fill-[#D97706] text-[#D97706]'
                            : 'text-[#667085]'
                        }`}
                      />
                      {item.isFavourite ? 'Favourite' : 'Star'}
                    </button>
                  </div>
                  <div className="aspect-video w-full bg-[#F3F4F6]">
                    <img
                      src={
                        showClayInCompare
                          ? item.claySnapshotDataUrl
                          : item.imageDataUrl
                      }
                      alt={`${item.styleLabel} in ${item.lightingLabel}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 text-[11px] text-[#667085]">
                    <span>{item.cameraLabel}</span>
                    {item.customNotes && (
                      <span className="max-w-[65%] truncate italic">
                        “{item.customNotes}”
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Gallery Cards Grid */}
        {displayedRenders.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#D0D5DD] bg-[#F9FAFB] px-6 py-12 text-center">
            <Sparkles className="h-6 w-6 text-[#98A2B3]" />
            <p className="mt-2.5 text-sm font-medium text-[#111827]">
              {favouritesOnly
                ? 'No starred favourite renders yet'
                : 'Your Multi-Style Gallery is ready'}
            </p>
            <p className="mt-1 max-w-md text-xs text-[#667085]">
              {favouritesOnly
                ? 'Star your preferred render cards to filter them here.'
                : 'Select an interior style and lighting mood on the right, frame your 3D clay camera angle, then click Generate Styled Render to compare styles of this exact layout.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {displayedRenders.map((render) => {
              const isSelectedForCompare = compareIds.includes(render.id);
              const showingClay = Boolean(clayPeekIds[render.id]);

              return (
                <article
                  key={render.id}
                  className={`flex flex-col overflow-hidden rounded-lg border transition-colors ${
                    isSelectedForCompare
                      ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]'
                      : 'border-[#E4E7EC]'
                  } bg-white`}
                >
                  <div className="group relative aspect-video w-full overflow-hidden bg-[#F3F4F6]">
                    <img
                      src={
                        showingClay
                          ? render.claySnapshotDataUrl
                          : render.imageDataUrl
                      }
                      alt={`${render.styleLabel} styled render (${render.lightingLabel})`}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleFavouriteRender(render.id)}
                        title={
                          render.isFavourite
                            ? 'Remove from favourites'
                            : 'Star as favourite render'
                        }
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-md border shadow-xs transition-colors ${
                          render.isFavourite
                            ? 'border-[#F59E0B] bg-[#FFFBEB] text-[#D97706]'
                            : 'border-[#E4E7EC] bg-white/95 text-[#475467] hover:text-[#111827]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${
                            render.isFavourite ? 'fill-current' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => setLightboxRenderId(render.id)}
                        title="Expand render"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E4E7EC] bg-white/95 text-[#475467] shadow-xs transition-colors hover:text-[#111827]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {showingClay && (
                      <div className="absolute bottom-2 left-2 rounded bg-[#111827]/80 px-2 py-0.5 text-[10px] font-medium text-white">
                        3D Clay Reference
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#111827]">
                          {render.styleLabel}
                        </h3>
                        <span className="text-[11px] text-[#667085]">
                          {render.lightingLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#667085]">
                        {render.cameraLabel}
                      </div>
                      {render.customNotes && (
                        <p className="mt-1.5 line-clamp-2 text-[11px] text-[#475467]">
                          “{render.customNotes}”
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#F2F4F7] pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleCompare(render.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isSelectedForCompare
                              ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                              : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                          }`}
                        >
                          <Columns2 className="h-3 w-3" />
                          {isSelectedForCompare ? 'Comparing' : 'Compare'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setClayPeekIds((prev) => ({
                              ...prev,
                              [render.id]: !prev[render.id],
                            }))
                          }
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            showingClay
                              ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                              : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                          }`}
                        >
                          <Eye className="h-3 w-3" />
                          {showingClay ? 'Render' : 'Clay Ref'}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void downloadDataUrlAsPng(
                              render.imageDataUrl,
                              `${room.name.toLowerCase().replace(/\s+/g, '-')}-${render.styleId}-${render.lightingMood}.png`,
                            )
                          }
                          title="Download styled render as PNG"
                          className="inline-flex items-center gap-1 rounded border border-[#1E3A5F] bg-[#EEF3F8] px-2 py-1 text-[11px] font-medium text-[#1E3A5F] transition-colors hover:bg-[#E1EBF5] whitespace-nowrap"
                        >
                          <Download className="h-3 w-3" />
                          PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteStyledRender(render.id)}
                          title="Remove from gallery"
                          className="rounded p-1.5 text-[#667085] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Enlarged Lightbox Modal */}
      {lightboxRender && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${lightboxRender.styleLabel} preview`}
          onClick={() => setLightboxRenderId(null)}
        >
          <div
            className="w-full max-w-5xl overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4E7EC] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-[#111827]">
                  {lightboxRender.styleLabel} · {lightboxRender.lightingLabel}
                </h3>
                <p className="text-xs text-[#667085]">
                  {lightboxRender.cameraLabel}
                  {lightboxRender.customNotes
                    ? ` · ${lightboxRender.customNotes}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleFavouriteRender(lightboxRender.id)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      lightboxRender.isFavourite
                        ? 'fill-[#D97706] text-[#D97706]'
                        : ''
                    }`}
                  />
                  {lightboxRender.isFavourite ? 'Favourite' : 'Star Favourite'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadDataUrlAsPng(
                      lightboxRender.imageDataUrl,
                      `${room.name.toLowerCase().replace(/\s+/g, '-')}-${lightboxRender.styleId}.png`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#162C49]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxRenderId(null)}
                  aria-label="Close preview"
                  className="rounded-md p-1.5 text-[#475467] hover:bg-[#F2F4F7] hover:text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="aspect-video w-full bg-[#111827]">
              <img
                src={lightboxRender.imageDataUrl}
                alt={`${lightboxRender.styleLabel} render`}
                className="h-full w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
