import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Ruler,
  Upload,
  X,
} from 'lucide-react';
import type { CalibrationSource, Room, ScaleCalibration } from '../../types/space';
import { formatMm, getRoomAreaSqM } from '../../utils/geometry';
import { FloorPlan2D } from '../FloorPlan2D';
import { RoomVisualiser3D } from '../RoomVisualiser3D';

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const ACCEPTED_MIME_SET = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export interface ExtractedSpaceResponse {
  projectName: string;
  extractionNotes: string;
  scaleCalibration: ScaleCalibration;
  rooms: Room[];
}

interface CaptureSpaceStepProps {
  rooms: Room[];
  scaleCalibration: ScaleCalibration;
  selectedFurnitureId: string | null;
  onSelectFurniture: (id: string | null) => void;
  onLoadSampleLivingRoom: () => void;
  onStartBlankRoom: () => void;
  onApplyExtractedSpace: (extracted: ExtractedSpaceResponse) => void;
  onApplyScaleWidth: (newWidthMm: number) => void;
  onUpdateRoomDimensions: (patch: {
    name?: string;
    widthMm?: number;
    depthMm?: number;
    ceilingHeightMm?: number;
    wallThicknessMm?: number;
  }) => void;
  onUpdateCalibration: (patch: Partial<ScaleCalibration>) => void;
  onNextStep: () => void;
}

const CALIBRATION_SOURCE_LABELS: Record<CalibrationSource, string> = {
  sample_preset: 'Sample architectural preset',
  manual_entry: 'Manual tape measure',
  reference_object: 'Known reference object',
  floorplan_upload: 'Uploaded floor plan',
  lidar_scan: 'LiDAR room scan',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const CaptureSpaceStep: React.FC<CaptureSpaceStepProps> = ({
  rooms,
  scaleCalibration,
  selectedFurnitureId,
  onSelectFurniture,
  onLoadSampleLivingRoom,
  onStartBlankRoom,
  onApplyExtractedSpace,
  onApplyScaleWidth,
  onUpdateRoomDimensions,
  onUpdateCalibration,
  onNextStep,
}) => {
  const room = rooms[0];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cutawayWalls, setCutawayWalls] = useState(true);
  const [loadedNotice, setLoadedNotice] = useState(false);

  // Media upload & Gemini extraction state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'floorplan' | 'photo' | 'video'>('floorplan');
  const [uploadNotes, setUploadNotes] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractionNotes, setExtractionNotes] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Scale Verification bar state (mm or m)
  const [scaleUnit, setScaleUnit] = useState<'mm' | 'm'>('mm');
  const [scaleInput, setScaleInput] = useState<string>(() =>
    room ? String(room.widthMm) : '4800',
  );
  const [scaleAppliedNotice, setScaleAppliedNotice] = useState(false);

  // Keep Scale Verification input synced when room width changes externally (e.g. extraction or sample load)
  useEffect(() => {
    if (!room) return;
    setScaleInput(
      scaleUnit === 'mm' ? String(room.widthMm) : (room.widthMm / 1000).toFixed(2),
    );
  }, [room?.widthMm, room?.id, scaleUnit]);

  // Clean up local object URLs
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectFile = (file: File | null) => {
    setExtractError(null);
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const allowedExt = new Set(['png', 'jpg', 'jpeg', 'webp', 'pdf', 'mp4', 'webm', 'mov']);
    const mimeOk = ACCEPTED_MIME_SET.has(file.type) || file.type === 'image/jpg';
    if (!mimeOk && !allowedExt.has(ext)) {
      setExtractError(
        'Unsupported format. Please upload a PNG, JPG, WebP, PDF floor plan, or an MP4/WebM/MOV clip.',
      );
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setExtractError(
        `This file is ${formatFileSize(file.size)}, which exceeds the 15 MB limit. Please upload a smaller image, PDF, or shorter walkthrough clip.`,
      );
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedFile(file);
    if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) {
      setMediaKind('video');
      setPreviewUrl(URL.createObjectURL(file));
    } else if (file.type === 'application/pdf' || ext === 'pdf') {
      setMediaKind('floorplan');
      setPreviewUrl(null);
    } else {
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleClearFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setExtractError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleExtractMedia = async () => {
    if (!selectedFile || isExtracting) return;
    setIsExtracting(true);
    setExtractError(null);

    try {
      const sendRequest = async () => {
        const formData = new FormData();
        formData.append('media', selectedFile);
        formData.append('mediaKind', mediaKind);
        if (uploadNotes.trim()) {
          formData.append('notes', uploadNotes.trim());
        }

        return fetch('/api/space/extract', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
          },
          body: formData,
        });
      };

      let res = await sendRequest();
      let rawText = await res.text();

      // Retry once if the server/proxy was warming up or returned a transient HTML gateway error
      const looksHtml = rawText.trimStart().startsWith('<');
      if (looksHtml || res.status === 502 || res.status === 503 || res.status === 504) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        res = await sendRequest();
        rawText = await res.text();
      }

      let payload: (Partial<ExtractedSpaceResponse> & { error?: string }) | null = null;
      try {
        payload = rawText
          ? (JSON.parse(rawText) as Partial<ExtractedSpaceResponse> & { error?: string })
          : null;
      } catch {
        payload = null;
      }

      if (!payload) {
        if (res.status === 413) {
          throw new Error(
            'The uploaded file is too large for the request limit. Please try an image or clip under 10 MB.',
          );
        }
        throw new Error(
          `The extraction service returned an unexpected response (HTTP ${res.status}). Please refresh the preview and try again.`,
        );
      }

      if (!res.ok) {
        throw new Error(payload.error || 'Could not extract room geometry from this file.');
      }

      if (!payload.rooms || payload.rooms.length === 0 || !payload.scaleCalibration) {
        throw new Error('The extraction response was incomplete. Please try another image.');
      }

      onApplyExtractedSpace(payload as ExtractedSpaceResponse);
      setExtractionNotes(payload.extractionNotes ?? null);
    } catch (err) {
      setExtractError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while analysing your space.',
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const handleLoadSample = () => {
    setExtractError(null);
    setExtractionNotes(null);
    onLoadSampleLivingRoom();
    setLoadedNotice(true);
    window.setTimeout(() => setLoadedNotice(false), 2200);
  };

  const handleSwitchScaleUnit = (nextUnit: 'mm' | 'm') => {
    if (nextUnit === scaleUnit) return;
    const numeric = parseFloat(scaleInput);
    if (Number.isFinite(numeric) && numeric > 0) {
      if (nextUnit === 'm') {
        setScaleInput((numeric / 1000).toFixed(2));
      } else {
        setScaleInput(String(Math.round(numeric * 1000)));
      }
    } else if (room) {
      setScaleInput(
        nextUnit === 'mm' ? String(room.widthMm) : (room.widthMm / 1000).toFixed(2),
      );
    }
    setScaleUnit(nextUnit);
  };

  const parsedTargetWidthMm = (() => {
    const val = parseFloat(scaleInput);
    if (!Number.isFinite(val) || val <= 0) return null;
    const mm = scaleUnit === 'mm' ? Math.round(val) : Math.round(val * 1000);
    if (mm < 1200 || mm > 20000) return null;
    return mm;
  })();

  const handleApplyScaleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedTargetWidthMm) return;
    onApplyScaleWidth(parsedTargetWidthMm);
    setScaleAppliedNotice(true);
    window.setTimeout(() => setScaleAppliedNotice(false), 2200);
  };

  if (!room) return null;

  const areaSqM = getRoomAreaSqM(room);
  const confidencePct = Math.round(scaleCalibration.confidence * 100);
  const scaleFactorPreview =
    parsedTargetWidthMm && room.widthMm > 0
      ? parsedTargetWidthMm / room.widthMm
      : 1;

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12">
      {/* Left column: Upload extraction, sample fallback & room envelope */}
      <section className="flex flex-col gap-5 lg:col-span-4">
        {/* Upload & Extract Card */}
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
            Capture Space
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4B5563]">
            Upload a floor plan (PNG, JPG, PDF), room photograph, or short walkthrough clip
            under 15 MB to extract walls, doors, windows, and millimetre scale automatically.
          </p>

          {/* Media type selector */}
          <div className="mt-4 grid grid-cols-3 gap-1 rounded-md bg-[#F2F4F7] p-1">
            {(
              [
                { id: 'floorplan', label: 'Floor Plan' },
                { id: 'photo', label: 'Room Photo' },
                { id: 'video', label: 'Video Clip' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMediaKind(opt.id)}
                className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  mediaKind === opt.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#475467] hover:text-[#111827]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Dropzone or selected file preview */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.pdf,.mp4,.webm,.mov,image/png,image/jpeg,image/webp,application/pdf,video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
          />

          {!selectedFile ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                handleSelectFile(e.dataTransfer.files?.[0] ?? null);
              }}
              className={`mt-3.5 flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 py-6 text-center transition-colors ${
                isDragOver
                  ? 'border-[#1E3A5F] bg-[#EEF3F8]'
                  : 'border-[#CBD5E1] bg-[#F9FAFB] hover:border-[#94A3B8] hover:bg-[#F3F4F6]'
              }`}
            >
              <Upload className="h-5 w-5 text-[#475467]" />
              <span className="mt-2 text-xs font-medium text-[#111827]">
                Choose file or drag and drop
              </span>
              <span className="mt-1 text-[11px] text-[#667085]">
                PNG, JPG, PDF or MP4/WebM/MOV · Max 15 MB
              </span>
            </div>
          ) : (
            <div className="mt-3.5 overflow-hidden rounded-md border border-[#E4E7EC] bg-[#F9FAFB]">
              <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] bg-white px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {selectedFile.type === 'application/pdf' ? (
                    <FileText className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                  ) : selectedFile.type.startsWith('video/') ? (
                    <Film className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                  ) : (
                    <ImageIcon className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                  )}
                  <span className="truncate text-xs font-medium text-[#111827]">
                    {selectedFile.name}
                  </span>
                  <span className="font-mono text-[11px] text-[#667085] shrink-0">
                    {formatFileSize(selectedFile.size)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearFile}
                  aria-label="Remove selected file"
                  className="rounded p-1 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#111827]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {previewUrl && selectedFile.type.startsWith('image/') && (
                <div className="flex max-h-40 items-center justify-center bg-[#F3F4F6] p-2">
                  <img
                    src={previewUrl}
                    alt="Uploaded room media preview"
                    className="max-h-36 rounded object-contain"
                  />
                </div>
              )}

              {previewUrl && selectedFile.type.startsWith('video/') && (
                <div className="flex max-h-40 items-center justify-center bg-[#111827] p-1">
                  <video
                    src={previewUrl}
                    controls
                    muted
                    className="max-h-36 w-full rounded object-contain"
                  />
                </div>
              )}
            </div>
          )}

          {/* Optional survey note */}
          <div className="mt-3">
            <label
              htmlFor="upload-notes"
              className="block text-[11px] font-medium text-[#475467]"
            >
              Optional context (e.g. known doorway or window wall)
            </label>
            <input
              id="upload-notes"
              type="text"
              maxLength={300}
              value={uploadNotes}
              onChange={(e) => setUploadNotes(e.target.value)}
              placeholder="e.g. Ceiling is 2700 mm; bay window is on the north wall"
              className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#98A2B3] focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          {/* Extract CTA */}
          <button
            type="button"
            disabled={!selectedFile || isExtracting}
            onClick={handleExtractMedia}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#162C49] disabled:cursor-not-allowed disabled:bg-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
          >
            {isExtracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span className="whitespace-nowrap">Extracting Room Geometry…</span>
              </>
            ) : (
              <span className="whitespace-nowrap">Extract Space from Upload</span>
            )}
          </button>

          {extractError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] p-3 text-xs text-[#B42318]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{extractError}</span>
            </div>
          )}

          {extractionNotes && !extractError && (
            <div className="mt-3 rounded-md border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
              <div className="font-medium text-[#111827]">Extraction Summary</div>
              <p className="mt-1 leading-relaxed">{extractionNotes}</p>
            </div>
          )}

          {/* Fallback sample & blank room actions */}
          <div className="mt-4 flex flex-col gap-2 border-t border-[#F2F4F7] pt-4">
            <span className="text-[11px] font-medium text-[#667085]">
              Or start with a ready-made room
            </span>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#1E3A5F] bg-white px-4 py-2 text-xs font-medium text-[#1E3A5F] transition-colors hover:bg-[#EEF3F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              {loadedNotice ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">Sample Living Room Loaded</span>
                </>
              ) : (
                <span className="truncate">Load Sample Living Room (4800 x 3600 mm)</span>
              )}
            </button>

            <button
              type="button"
              onClick={onStartBlankRoom}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB]"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
              <span className="whitespace-nowrap">Start Blank Room</span>
            </button>
          </div>
        </div>

        {/* Room envelope manual fine-tuning */}
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#F2F4F7] pb-3">
            <h2 className="text-sm font-semibold text-[#111827]">Room Envelope</h2>
            <span className="font-mono text-xs text-[#667085] tabular-nums">
              {areaSqM.toFixed(2)} m²
            </span>
          </div>

          <div className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="room-name"
                className="block text-xs font-medium text-[#344054]"
              >
                Room Name
              </label>
              <input
                id="room-name"
                type="text"
                value={room.name}
                onChange={(e) => onUpdateRoomDimensions({ name: e.target.value })}
                className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-sm text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="room-width"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Width (mm)
                </label>
                <input
                  id="room-width"
                  type="number"
                  min={1800}
                  max={14000}
                  step={50}
                  value={room.widthMm}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) onUpdateRoomDimensions({ widthMm: v });
                  }}
                  className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 font-mono text-sm text-[#111827] tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="room-depth"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Depth (mm)
                </label>
                <input
                  id="room-depth"
                  type="number"
                  min={1800}
                  max={14000}
                  step={50}
                  value={room.depthMm}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) onUpdateRoomDimensions({ depthMm: v });
                  }}
                  className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 font-mono text-sm text-[#111827] tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="room-ceiling"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Ceiling Height (mm)
                </label>
                <input
                  id="room-ceiling"
                  type="number"
                  min={2100}
                  max={4800}
                  step={50}
                  value={room.ceilingHeightMm}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) onUpdateRoomDimensions({ ceilingHeightMm: v });
                  }}
                  className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 font-mono text-sm text-[#111827] tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="room-wall-t"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Wall Thickness (mm)
                </label>
                <input
                  id="room-wall-t"
                  type="number"
                  min={80}
                  max={450}
                  step={10}
                  value={room.wallThicknessMm}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) onUpdateRoomDimensions({ wallThicknessMm: v });
                  }}
                  className="mt-1 w-full rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 font-mono text-sm text-[#111827] tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Calibration provenance summary */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2F4F7] pt-3 text-xs text-[#667085]">
            <span>{CALIBRATION_SOURCE_LABELS[scaleCalibration.calibrationSource]}</span>
            <span className="font-mono tabular-nums">
              Confidence {confidencePct}% · Ref {formatMm(scaleCalibration.referenceMeasureMm)}
            </span>
          </div>
        </div>
      </section>

      {/* Right column: Synced 2D SVG + 3D White-Clay Preview + Scale Verification Bar */}
      <section className="flex flex-col gap-4 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">
              Synced Architectural Preview
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#667085] tabular-nums">
              <span>{room.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {formatMm(room.widthMm)} × {formatMm(room.depthMm)} ×{' '}
                {formatMm(room.ceilingHeightMm)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {room.openings.length} {room.openings.length === 1 ? 'opening' : 'openings'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{room.furniture.length} items</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCutawayWalls((v) => !v)}
              className="rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
            >
              {cutawayWalls ? '3D: Cutaway Walls' : '3D: Full Walls'}
            </button>
            <button
              type="button"
              onClick={onNextStep}
              className="rounded-md bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#162C49] whitespace-nowrap shrink-0"
            >
              Continue to Lifestyle Intake
            </button>
          </div>
        </div>

        {/* Dual synced viewport grid */}
        <div className="grid flex-1 grid-cols-1 gap-4 xl:grid-cols-2">
          {/* 2D Top-Down Architectural SVG */}
          <div className="flex min-h-[380px] flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white xl:min-h-[500px]">
            <div className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-2.5">
              <span className="text-xs font-semibold text-[#111827]">
                Top-Down 2D Plan (SVG)
              </span>
              <span className="font-mono text-[11px] text-[#667085]">
                Origin (0, 0) · 200 mm grid
              </span>
            </div>
            <div className="relative flex-1 p-2">
              <FloorPlan2D
                room={room}
                selectedFurnitureId={selectedFurnitureId}
                onSelectFurniture={onSelectFurniture}
                showDimensions
                showGrid
              />
            </div>
          </div>

          {/* Synced White-Clay 3D Model */}
          <div className="flex min-h-[380px] flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white xl:min-h-[500px]">
            <div className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-2.5">
              <span className="text-xs font-semibold text-[#111827]">
                White-Clay 3D Visualiser
              </span>
              <span className="font-mono text-[11px] text-[#667085]">
                mm ÷ 1000 · Drag to orbit
              </span>
            </div>
            <div className="relative flex-1">
              <RoomVisualiser3D
                rooms={rooms}
                selectedFurnitureId={selectedFurnitureId}
                onSelectFurniture={onSelectFurniture}
                cutawayFrontWalls={cutawayWalls}
                showFloorGrid
                cameraPreset="isometric"
                compact
              />
            </div>
          </div>
        </div>

        {/* Scale Verification Bar directly below the synced preview */}
        <form
          onSubmit={handleApplyScaleSubmit}
          className="rounded-lg border border-[#E4E7EC] bg-white p-4"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Ruler className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                <span className="font-semibold text-[#111827]">Scale Verification</span>
                <span aria-hidden="true" className="text-[#98A2B3]">
                  ·
                </span>
                <span
                  className={
                    scaleCalibration.needsUserVerification
                      ? 'font-medium text-[#B45309]'
                      : 'font-medium text-[#15803D]'
                  }
                >
                  {scaleCalibration.needsUserVerification
                    ? 'Needs user verification'
                    : 'Scale verified'}
                </span>
                <span aria-hidden="true" className="text-[#98A2B3]">
                  ·
                </span>
                <span className="font-mono text-[#667085] tabular-nums">
                  Confidence {confidencePct}%
                </span>
              </div>
              <p className="mt-1 text-xs text-[#667085]">
                Confirm or enter the main room width to rescale all extracted walls, openings, and
                furniture proportionally across both views.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {/* Segmented unit toggle (mm | m) */}
              <div className="flex items-center rounded-md bg-[#F2F4F7] p-0.5">
                <button
                  type="button"
                  onClick={() => handleSwitchScaleUnit('mm')}
                  className={`rounded px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                    scaleUnit === 'mm'
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#475467] hover:text-[#111827]'
                  }`}
                >
                  mm
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchScaleUnit('m')}
                  className={`rounded px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                    scaleUnit === 'm'
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#475467] hover:text-[#111827]'
                  }`}
                >
                  m
                </button>
              </div>

              <div className="relative">
                <label htmlFor="scale-width-input" className="sr-only">
                  Main room width in {scaleUnit === 'mm' ? 'millimetres' : 'metres'}
                </label>
                <input
                  id="scale-width-input"
                  type="number"
                  step={scaleUnit === 'mm' ? 10 : 0.05}
                  min={scaleUnit === 'mm' ? 1200 : 1.2}
                  max={scaleUnit === 'mm' ? 20000 : 20}
                  value={scaleInput}
                  onChange={(e) => setScaleInput(e.target.value)}
                  className="w-32 rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 pr-9 font-mono text-sm text-[#111827] tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
                <span className="pointer-events-none absolute top-2 right-2.5 font-mono text-xs text-[#667085]">
                  {scaleUnit}
                </span>
              </div>

              <button
                type="submit"
                disabled={!parsedTargetWidthMm}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#162C49] disabled:cursor-not-allowed disabled:bg-[#94A3B8] whitespace-nowrap shrink-0"
              >
                {scaleAppliedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Scale Applied
                  </>
                ) : (
                  'Apply Scale'
                )}
              </button>
            </div>
          </div>

          {/* Proportional rescale feedback line */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2F4F7] pt-2.5 text-[11px] text-[#667085]">
            <span className="font-mono tabular-nums">
              {parsedTargetWidthMm && parsedTargetWidthMm !== room.widthMm
                ? `Rescale ratio ×${scaleFactorPreview.toFixed(3)} → ${formatMm(
                    parsedTargetWidthMm,
                  )} × ${formatMm(Math.round(room.depthMm * scaleFactorPreview))}`
                : `Current room width: ${formatMm(room.widthMm)} (${(room.widthMm / 1000).toFixed(
                    2,
                  )} m)`}
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateCalibration({
                  needsUserVerification: !scaleCalibration.needsUserVerification,
                })
              }
              className="font-medium text-[#1E3A5F] hover:underline whitespace-nowrap"
            >
              {scaleCalibration.needsUserVerification
                ? 'Confirm without rescaling'
                : 'Mark for re-verification'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
