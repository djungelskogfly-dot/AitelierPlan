import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Printer,
  RotateCcw,
  Ruler,
  Star,
  Volume2,
} from 'lucide-react';
import type { SpaceProject } from '../../types/space';
import {
  VIDEO_MOTION_PRESETS,
  WALKTHROUGH_VOICES,
  type AnimatedClipItem,
  type DesignWalkthrough,
  type RoomSoundtrack,
  type StyledRenderItem,
  type VideoMotionPresetId,
  type WalkthroughVoiceId,
} from '../../types/visualiser';
import { formatMm, getRoomAreaSqM } from '../../utils/geometry';
import { downloadDataUrlAsPng } from '../../utils/imageExport';
import { DimensionedFloorPlanSvg } from '../DimensionedFloorPlanSvg';

interface ExportStepProps {
  project: SpaceProject;
  styledRenders: StyledRenderItem[];
  soundtrack: RoomSoundtrack | null;
  walkthrough: DesignWalkthrough | null;
  animatedClips: AnimatedClipItem[];
  onToggleFavouriteRender: (id: string) => void;
  onAddAnimatedClip: (clip: AnimatedClipItem) => void;
  onPrevStep: () => void;
}

const MAX_CLIENT_POLL_MS = 280_000;

function getProgressPercent(elapsedSec: number, stage: string): number {
  if (/mixing|mux/i.test(stage)) return 90;
  if (elapsedSec < 8) return 18;
  if (elapsedSec < 25) return 44;
  if (elapsedSec < 50) return 68;
  return Math.min(86, 68 + Math.floor((elapsedSec - 50) * 0.35));
}

export const ExportStep: React.FC<ExportStepProps> = ({
  project,
  styledRenders,
  soundtrack,
  walkthrough,
  animatedClips,
  onToggleFavouriteRender,
  onAddAnimatedClip,
  onPrevStep,
}) => {
  const room = project.rooms[0];
  const svgExportRef = useRef<SVGSVGElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const [copied, setCopied] = useState(false);

  // Prioritise starred favourite renders first
  const sortedRenders = useMemo(
    () =>
      [...styledRenders].sort(
        (a, b) => Number(b.isFavourite) - Number(a.isFavourite),
      ),
    [styledRenders],
  );

  // Animated clip studio state
  const [selectedRenderId, setSelectedRenderId] = useState<string>(
    () => sortedRenders[0]?.id ?? '',
  );
  const [motionPreset, setMotionPreset] =
    useState<VideoMotionPresetId>('slow_pan_lr');
  const [narratorVoice, setNarratorVoice] = useState<WalkthroughVoiceId>(
    () => walkthrough?.voiceName ?? 'Kore',
  );
  const [isGeneratingClip, setIsGeneratingClip] = useState(false);
  const [clipElapsedSec, setClipElapsedSec] = useState(0);
  const [clipStage, setClipStage] = useState(
    'Synthesising 15-second walkthrough video, Lyria soundtrack, and spoken narrative…',
  );
  const [clipError, setClipError] = useState<string | null>(null);
  const [activeClipId, setActiveClipId] = useState<string>(
    () => animatedClips[0]?.id ?? '',
  );
  const [showClipTranscript, setShowClipTranscript] = useState(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  // Keep selectedRenderId synced if renders change or favourite is first loaded
  useEffect(() => {
    if (sortedRenders.length === 0) {
      setSelectedRenderId('');
      return;
    }
    if (!sortedRenders.some((r) => r.id === selectedRenderId)) {
      setSelectedRenderId(sortedRenders[0].id);
    }
  }, [sortedRenders, selectedRenderId]);

  useEffect(() => {
    if (animatedClips.length > 0 && !animatedClips.some((c) => c.id === activeClipId)) {
      setActiveClipId(animatedClips[0].id);
    }
  }, [animatedClips, activeClipId]);

  if (!room) return null;

  const selectedRender =
    sortedRenders.find((r) => r.id === selectedRenderId) ?? sortedRenders[0] ?? null;
  const activeClip =
    animatedClips.find((c) => c.id === activeClipId) ?? animatedClips[0] ?? null;
  const canonicalJson = JSON.stringify(project, null, 2);

  const handleDownloadSvg = () => {
    const svgEl = svgExportRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgEl);
    const svgWithXmlns = raw.includes('xmlns=')
      ? raw
      : raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const blob = new Blob([svgWithXmlns], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${room.name.toLowerCase().replace(/\s+/g, '-')}-dimensioned-floorplan.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([canonicalJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.toLowerCase().replace(/\s+/g, '-')}-space-plan.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(canonicalJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleGenerateAnimatedClip = async () => {
    if (!selectedRender || isGeneratingClip) return;

    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setClipError(null);
    setClipElapsedSec(0);
    setClipStage(
      soundtrack && walkthrough
        ? 'Synthesising 15-second walkthrough video with Gemini Omni…'
        : 'Synthesising 15-second walkthrough video, Lyria soundtrack, and spoken narrative…',
    );
    setIsGeneratingClip(true);

    const startedAt = Date.now();
    const targetRender = selectedRender;
    const targetMotion = motionPreset;
    const targetVoice = walkthrough?.voiceName ?? narratorVoice;

    try {
      const startRes = await fetch('/api/visualiser/video/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          referenceImageDataUrl: targetRender.imageDataUrl,
          motionPreset: targetMotion,
          styleId: targetRender.styleId,
          lightingMood: targetRender.lightingMood,
          styleLabel: targetRender.styleLabel,
          lightingLabel: targetRender.lightingLabel,
          roomName: room.name,
          customNotes: targetRender.customNotes,
          room,
          voiceName: targetVoice,
          soundtrackAudioDataUrl: soundtrack?.audioDataUrl,
          walkthroughAudioDataUrl: walkthrough?.audioDataUrl,
          walkthroughTranscript: walkthrough?.transcript,
        }),
      });

      const startText = await startRes.text();
      let startPayload: {
        jobId?: string;
        stage?: string;
        motionLabel?: string;
        error?: string;
      } | null = null;
      try {
        startPayload = startText ? JSON.parse(startText) : null;
      } catch {
        startPayload = null;
      }

      if (!startRes.ok || !startPayload?.jobId) {
        throw new Error(
          startPayload?.error ||
            `Could not start animated clip generation (HTTP ${startRes.status}).`,
        );
      }

      if (startPayload.stage) {
        setClipStage(startPayload.stage);
      }

      const jobId = startPayload.jobId;
      const pollStatus = async () => {
        if (!isMountedRef.current) return;

        const clientElapsedMs = Date.now() - startedAt;
        setClipElapsedSec(Math.floor(clientElapsedMs / 1000));

        if (clientElapsedMs > MAX_CLIENT_POLL_MS) {
          setIsGeneratingClip(false);
          setClipError(
            'The animated clip took longer than expected and timed out. Click Retry to try again.',
          );
          return;
        }

        try {
          const pollRes = await fetch(
            `/api/visualiser/video/${encodeURIComponent(jobId)}`,
            { headers: { Accept: 'application/json' } },
          );
          const pollText = await pollRes.text();
          let pollData: {
            status?: 'running' | 'completed' | 'failed';
            stage?: string;
            elapsedSec?: number;
            motionLabel?: string;
            durationSec?: number;
            includesMusic?: boolean;
            includesNarrative?: boolean;
            transcript?: string;
            voiceName?: WalkthroughVoiceId;
            videoUrl?: string;
            downloadUrl?: string;
            mimeType?: string;
            error?: string;
          } | null = null;

          try {
            pollData = pollText ? JSON.parse(pollText) : null;
          } catch {
            pollData = null;
          }

          if (!pollRes.ok || !pollData) {
            throw new Error(
              pollData?.error ||
                `Could not check video progress (HTTP ${pollRes.status}).`,
            );
          }

          if (typeof pollData.elapsedSec === 'number') {
            setClipElapsedSec(pollData.elapsedSec);
          }
          if (pollData.stage) {
            setClipStage(pollData.stage);
          }

          if (pollData.status === 'running') {
            pollTimerRef.current = window.setTimeout(() => {
              void pollStatus();
            }, 2500);
            return;
          }

          if (pollData.status === 'failed') {
            setIsGeneratingClip(false);
            setClipError(
              pollData.error ||
                'Animated clip generation failed. Please click Retry to try again.',
            );
            return;
          }

          if (pollData.status === 'completed' && pollData.videoUrl) {
            const newClip: AnimatedClipItem = {
              id: jobId,
              renderId: targetRender.id,
              styleLabel: targetRender.styleLabel,
              lightingLabel: targetRender.lightingLabel,
              motionPreset: targetMotion,
              motionLabel:
                pollData.motionLabel ||
                VIDEO_MOTION_PRESETS.find((m) => m.id === targetMotion)?.label ||
                'Animated Walkthrough',
              videoUrl: pollData.videoUrl,
              downloadUrl:
                pollData.downloadUrl || `${pollData.videoUrl}?download=1`,
              mimeType: pollData.mimeType || 'video/mp4',
              durationSec: pollData.durationSec ?? 15,
              includesMusic: pollData.includesMusic ?? true,
              includesNarrative: pollData.includesNarrative ?? true,
              transcript: pollData.transcript,
              voiceName: pollData.voiceName ?? targetVoice,
              createdAt: new Date().toISOString(),
            };
            onAddAnimatedClip(newClip);
            setActiveClipId(newClip.id);
            setIsGeneratingClip(false);
            return;
          }

          throw new Error(
            'Video generation completed without a playable clip. Please click Retry.',
          );
        } catch (pollErr) {
          if (!isMountedRef.current) return;
          setIsGeneratingClip(false);
          setClipError(
            pollErr instanceof Error
              ? pollErr.message
              : 'Connection interrupted while checking video progress. Click Retry to try again.',
          );
        }
      };

      pollTimerRef.current = window.setTimeout(() => {
        void pollStatus();
      }, 2000);
    } catch (err) {
      if (!isMountedRef.current) return;
      setIsGeneratingClip(false);
      setClipError(
        err instanceof Error
          ? err.message
          : 'Animated clip generation failed. Please click Retry.',
      );
    }
  };

  const progressPercent = getProgressPercent(clipElapsedSec, clipStage);

  return (
    <div className="print-sheet mx-auto w-full max-w-[1440px] space-y-6 px-6 py-6">
      {/* Header & Top Quick Actions */}
      <div className="no-print flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E7EC] pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
            Export Deliverables
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#667085] tabular-nums">
            <span className="font-medium text-[#344054]">{room.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {formatMm(room.widthMm)} × {formatMm(room.depthMm)} (
              {getRoomAreaSqM(room).toFixed(2)} m²)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {project.lifestyle.householdMode} · {project.lifestyle.roomType}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPrevStep}
            className="rounded-md border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
          >
            Back to 3D Visualiser
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download SVG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#162C49] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save as PDF
          </button>
        </div>
      </div>

      {/* DELIVERABLE 1: Styled Render Downloads (Multi-Style Gallery) */}
      <section className="no-print overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#FAFBFC] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#1E3A5F]" />
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                1. Styled Render Downloads
              </h2>
              <p className="text-xs text-[#667085]">
                One-click PNG download for every styled render created in your
                Multi-Style Gallery.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-[#667085] tabular-nums">
            {sortedRenders.filter((r) => r.isFavourite).length} starred ·{' '}
            {sortedRenders.length}{' '}
            {sortedRenders.length === 1 ? 'render' : 'renders'}
          </span>
        </div>

        {sortedRenders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#111827]">
              No styled renders generated yet
            </p>
            <p className="mt-1 max-w-md text-xs text-[#667085]">
              Generate one or more interior styles in Step 4 (3D Visualiser) to
              download high-resolution PNG renders and create animated walkthrough
              clips here.
            </p>
            <button
              type="button"
              onClick={onPrevStep}
              className="mt-3 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#162C49]"
            >
              Open 3D Visualiser
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
            {sortedRenders.map((render) => {
              const isSelectedForVideo = selectedRender?.id === render.id;
              return (
                <article
                  key={render.id}
                  className={`flex flex-col overflow-hidden rounded-lg border transition-colors ${
                    isSelectedForVideo
                      ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]/40'
                      : 'border-[#E4E7EC]'
                  } bg-white`}
                >
                  <div className="relative aspect-video w-full bg-[#F3F4F6]">
                    <img
                      src={render.imageDataUrl}
                      alt={`${render.styleLabel} (${render.lightingLabel})`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => onToggleFavouriteRender(render.id)}
                      title={
                        render.isFavourite
                          ? 'Remove from favourites'
                          : 'Star as favourite render'
                      }
                      className={`absolute top-2.5 right-2.5 inline-flex h-8 w-8 items-center justify-center rounded-md border shadow-xs transition-colors ${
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
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#111827]">
                          {render.styleLabel}
                          {render.isFavourite && (
                            <span className="ml-1.5 font-normal text-[#B45309]">
                              · Favourite
                            </span>
                          )}
                        </h3>
                        <span className="text-[11px] text-[#667085]">
                          {render.lightingLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#667085]">
                        {render.cameraLabel}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] pt-2.5">
                      <button
                        type="button"
                        onClick={() => setSelectedRenderId(render.id)}
                        className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          isSelectedForVideo
                            ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                            : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        {isSelectedForVideo ? 'Selected for Video' : 'Use for Video'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void downloadDataUrlAsPng(
                            render.imageDataUrl,
                            `${room.name.toLowerCase().replace(/\s+/g, '-')}-${render.styleId}-${render.lightingMood}.png`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download PNG
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* DELIVERABLE 2: Lengthened Animated 3D Video Clip (15s MP4 + Soft Lyria Song + Spoken Narrative) */}
      <section className="no-print overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#FAFBFC] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-[#1E3A5F]" />
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                2. Animated 3D Video Clip (Narrated MP4)
              </h2>
              <p className="text-xs text-[#667085]">
                Combines a Gemini Omni walkthrough matched to your concise spoken
                narrative with a softer Lyria background song in one MP4 file.
              </p>
            </div>
          </div>
          {animatedClips.length > 0 && (
            <span className="font-mono text-xs text-[#667085] tabular-nums">
              {animatedClips.length}{' '}
              {animatedClips.length === 1 ? 'clip' : 'clips'} ready
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
          {/* Left Controls: Pick Styled Render + Camera Motion Preset + Audio Mix + Generate */}
          <div className="space-y-4 lg:col-span-5">
            <div>
              <span className="mb-2 block text-xs font-semibold text-[#344054]">
                Reference Styled Render
              </span>
              {sortedRenders.length === 0 ? (
                <div className="rounded-md border border-dashed border-[#D0D5DD] bg-[#F9FAFB] p-4 text-xs text-[#667085]">
                  Generate at least one styled render in Step 4 to unlock animated
                  walkthrough clips.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {sortedRenders.map((render) => {
                    const active = selectedRender?.id === render.id;
                    return (
                      <button
                        key={render.id}
                        type="button"
                        disabled={isGeneratingClip}
                        onClick={() => {
                          setSelectedRenderId(render.id);
                          setClipError(null);
                        }}
                        className={`overflow-hidden rounded-md border text-left transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-[#1E3A5F] bg-[#F3F6FA] ring-1 ring-[#1E3A5F]'
                            : 'border-[#E4E7EC] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="relative aspect-video w-full bg-[#F3F4F6]">
                          <img
                            src={render.imageDataUrl}
                            alt={render.styleLabel}
                            className="h-full w-full object-cover"
                          />
                          {render.isFavourite && (
                            <span className="absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-[#FFFBEB] text-[#D97706] shadow-xs">
                              <Star className="h-3 w-3 fill-current" />
                            </span>
                          )}
                        </div>
                        <div className="px-2 py-1.5">
                          <div className="truncate text-[11px] font-semibold text-[#111827]">
                            {render.styleLabel}
                          </div>
                          <div className="truncate text-[10px] text-[#667085]">
                            {render.lightingLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold text-[#344054]">
                Camera Motion Preset
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {VIDEO_MOTION_PRESETS.map((preset) => {
                  const active = motionPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isGeneratingClip}
                      onClick={() => setMotionPreset(preset.id)}
                      className={`rounded-md border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-[#1E3A5F] bg-[#F3F6FA] ring-1 ring-[#1E3A5F]'
                          : 'border-[#E4E7EC] bg-white hover:border-[#CBD5E1]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#111827]">
                        {preset.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#667085]">
                        {preset.shortDesc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Combined Audio Track Summary (Narrative Lead + Softer Lyria Song) */}
            <div className="space-y-2 rounded-md border border-[#E4E7EC] bg-[#F8F9FA] p-3 text-xs">
              <div className="font-semibold text-[#344054]">
                Combined MP4 Audio Mix
              </div>
              <div className="flex items-start gap-2 text-[11px] text-[#475467]">
                <Volume2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" />
                <div className="flex-1">
                  <span className="font-medium text-[#111827]">
                    Spoken Narrative (Lead Voice):{' '}
                  </span>
                  {walkthrough
                    ? `Using your Step 4 walkthrough (${walkthrough.voiceName})`
                    : 'Auto-narrated in British English'}
                </div>
                {!walkthrough && (
                  <select
                    aria-label="Narrator voice for video clip"
                    value={narratorVoice}
                    disabled={isGeneratingClip}
                    onChange={(e) =>
                      setNarratorVoice(e.target.value as WalkthroughVoiceId)
                    }
                    className="rounded border border-[#D0D5DD] bg-white px-1.5 py-0.5 text-[11px] text-[#344054] focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {WALKTHROUGH_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-start gap-2 text-[11px] text-[#475467]">
                <Music className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" />
                <div>
                  <span className="font-medium text-[#111827]">
                    Lyria Song (Soft Background):{' '}
                  </span>
                  {soundtrack
                    ? `Using your composed soundtrack (${soundtrack.styleLabel}), mixed softly beneath the narration`
                    : 'Auto-composed to match your selected style & lighting, mixed softly beneath the narration'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateAnimatedClip}
              disabled={!selectedRender || isGeneratingClip}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGeneratingClip ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating 15s Narrated MP4…
                </>
              ) : (
                <>
                  <Film className="h-4 w-4" />
                  Generate Animated Clip
                </>
              )}
            </button>

            {/* Clear Error Banner with Retry Button */}
            {clipError && (
              <div
                role="alert"
                className="space-y-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                  <p className="leading-relaxed">{clipError}</p>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateAnimatedClip}
                  disabled={!selectedRender || isGeneratingClip}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#DC2626] bg-white px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Clip Generation
                </button>
              </div>
            )}
          </div>

          {/* Right Stage: Live Progress Indicator OR Inline MP4 Player + Download */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-7">
            {isGeneratingClip ? (
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-6 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#1E3A5F]" />
                <p className="mt-3 max-w-md text-sm font-semibold text-[#111827]">
                  {clipStage}
                </p>
                <p className="mt-1 font-mono text-xs text-[#667085] tabular-nums">
                  Elapsed: {clipElapsedSec}s · 15s 720p MP4 with narrative &amp; soft
                  Lyria song
                </p>
                <div className="mt-4 h-2 w-full max-w-sm overflow-hidden rounded-full bg-[#E4E7EC]">
                  <div
                    className="h-full rounded-full bg-[#1E3A5F] transition-all duration-700"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="mt-3 max-w-md text-[11px] text-[#667085]">
                  Reference: {selectedRender?.styleLabel} ({selectedRender?.lightingLabel}) ·{' '}
                  {VIDEO_MOTION_PRESETS.find((m) => m.id === motionPreset)?.label}
                </p>
              </div>
            ) : activeClip ? (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#0F172A]">
                  <video
                    key={activeClip.id}
                    src={activeClip.videoUrl}
                    controls
                    playsInline
                    className="aspect-video w-full bg-black object-contain"
                  />
                </div>

                <div className="space-y-2.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FA] px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#111827]">
                        {activeClip.styleLabel} · {activeClip.motionLabel}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#667085]">
                        {activeClip.lightingLabel} · {activeClip.durationSec}s MP4 ·
                        Spoken narrative with soft Lyria soundtrack
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeClip.transcript && (
                        <button
                          type="button"
                          onClick={() => setShowClipTranscript((v) => !v)}
                          className="rounded-md border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                        >
                          {showClipTranscript ? 'Hide Script' : 'Read Script'}
                        </button>
                      )}
                      <a
                        href={activeClip.downloadUrl}
                        download
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download MP4
                      </a>
                    </div>
                  </div>
                  {showClipTranscript && activeClip.transcript && (
                    <p className="border-t border-[#E4E7EC] pt-2 text-[11px] leading-relaxed text-[#475467]">
                      {activeClip.transcript}
                    </p>
                  )}
                </div>

                {animatedClips.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#667085]">
                      Session clips:
                    </span>
                    {animatedClips.map((clip) => (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => setActiveClipId(clip.id)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          clip.id === activeClip.id
                            ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                            : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        {clip.styleLabel} · {clip.motionLabel} ({clip.durationSec}s)
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#D0D5DD] bg-[#F9FAFB] p-6 text-center">
                <Film className="h-7 w-7 text-[#98A2B3]" />
                <p className="mt-2.5 text-sm font-medium text-[#111827]">
                  Ready to produce your 15-second narrated walkthrough
                </p>
                <p className="mt-1 max-w-md text-xs text-[#667085]">
                  Select a styled render and camera motion preset on the left, then
                  click <span className="font-medium text-[#344054]">Generate Animated Clip</span>{' '}
                  to combine 15 seconds of architectural motion, your spoken
                  narrative, and a softer Lyria soundtrack into one downloadable MP4.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* DELIVERABLE 3: Ready-to-Use Dimensioned Floor Plan (Printable Sheet + SVG Download) */}
      <section className="print-avoid-break overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#FAFBFC] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Ruler className="h-4 w-4 text-[#1E3A5F]" />
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                3. Ready-to-Use Dimensioned Floor Plan
              </h2>
              <p className="text-xs text-[#667085]">
                Outer &amp; interior wall lengths (mm &amp; m), door swing arcs,
                labelled furniture dimensions, area, household summary, and 1:1
                calibrated scale bar.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download SVG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#162C49] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save as PDF
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          <div className="mx-auto max-w-[1160px] overflow-hidden rounded border border-[#E4E7EC] bg-white">
            <DimensionedFloorPlanSvg
              projectName={project.name}
              room={room}
              lifestyle={project.lifestyle}
              scaleCalibration={project.scaleCalibration}
              svgRef={svgExportRef}
            />
          </div>
        </div>
      </section>

      {/* Printable Dimensional Schedules (Second print sheet if needed) */}
      <div className="print-page-break grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Furniture Schedule */}
        <div className="print-avoid-break overflow-hidden rounded-lg border border-[#E4E7EC] bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#F2F4F7] px-5 py-3">
            <h2 className="text-sm font-semibold text-[#111827]">
              Furniture Schedule (Millimetres)
            </h2>
            <span className="font-mono text-xs text-[#667085] tabular-nums">
              {room.furniture.length} items
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                  <th className="px-4 py-2.5 font-medium">Ref</th>
                  <th className="px-4 py-2.5 font-medium">Item</th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Origin (X, Y)
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    W × D × H (mm)
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">Rotation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {room.furniture.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-[#667085]"
                    >
                      No furniture items in this room.
                    </td>
                  </tr>
                ) : (
                  room.furniture.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-[#F9FAFB]">
                      <td className="px-4 py-2.5 font-mono text-[#667085] tabular-nums">
                        F{idx + 1}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#111827]">
                        {item.name}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#475467] tabular-nums">
                        {item.xMm}, {item.yMm}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#111827] tabular-nums">
                        {item.widthMm} × {item.depthMm} × {item.heightMm}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#475467] tabular-nums">
                        {item.rotationDeg}°
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Openings & Household Calibration Summary */}
        <div className="print-avoid-break space-y-6 lg:col-span-4">
          <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
            <div className="border-b border-[#F2F4F7] px-5 py-3">
              <h2 className="text-sm font-semibold text-[#111827]">
                Openings Schedule
              </h2>
            </div>
            <div className="divide-y divide-[#F2F4F7] px-5 text-xs">
              {room.openings.map((op) => (
                <div
                  key={op.id}
                  className="flex items-center justify-between py-3"
                >
                  <div>
                    <div className="font-medium text-[#111827]">{op.label}</div>
                    <div className="mt-0.5 text-[#667085] capitalize">
                      {op.wallSide} wall · offset {op.offsetFromStartMm} mm
                      {op.swingDirection ? ` · ${op.swingDirection}` : ''}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[#111827] tabular-nums">
                    {op.widthMm} × {op.heightMm} mm
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 text-xs">
            <h2 className="text-sm font-semibold text-[#111827]">
              Household &amp; Scale Summary
            </h2>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085]">Household</dt>
                <dd className="font-medium text-[#111827]">
                  {project.lifestyle.householdMode} · {project.lifestyle.roomType}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085]">Floor Area</dt>
                <dd className="font-mono text-[#111827] tabular-nums">
                  {getRoomAreaSqM(room).toFixed(2)} m²
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085]">Reference Span</dt>
                <dd className="font-mono text-[#111827] tabular-nums">
                  {formatMm(project.scaleCalibration.referenceMeasureMm)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085]">Scale Status</dt>
                <dd className="font-medium text-[#111827]">
                  {project.scaleCalibration.needsUserVerification
                    ? 'Needs verification'
                    : 'Verified'}{' '}
                  ({Math.round(project.scaleCalibration.confidence * 100)}%)
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      {/* Collapsible Canonical JSON Export (Non-Print Utility) */}
      <details className="no-print rounded-lg border border-[#E4E7EC] bg-white">
        <summary className="flex cursor-pointer items-center justify-between px-5 py-3 text-xs font-semibold text-[#111827]">
          <span>Canonical Project Data (JSON)</span>
          <span className="font-normal text-[#667085]">
            rooms[] + scaleCalibration
          </span>
        </summary>
        <div className="border-t border-[#F2F4F7] p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  Copied JSON
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy JSON
                </>
              )}
            </button>
          </div>
          <pre className="max-h-[280px] overflow-auto rounded border border-[#E4E7EC] bg-[#F8F9FA] p-4 font-mono text-[11px] leading-relaxed text-[#334155]">
            {canonicalJson}
          </pre>
        </div>
      </details>
    </div>
  );
};
