import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Check,
  Copy,
  LayoutGrid,
  Loader2,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  DoorSwingDirection,
  FurnitureCategory,
  FurnitureItem,
  LifestyleIntake,
  Room,
  RoomOpening,
  SpacePlanOption,
  WallSide,
} from '../../types/space';
import {
  MIN_WALKWAY_CLEARANCE_MM,
  runRoomGeometryChecks,
} from '../../geometry/checks';
import { formatMm } from '../../utils/geometry';
import { FloorPlan2D } from '../FloorPlan2D';
import { RoomVisualiser3D } from '../RoomVisualiser3D';

const ADD_FURNITURE_PALETTE: Array<{
  category: FurnitureCategory;
  label: string;
  widthMm: number;
  depthMm: number;
}> = [
  { category: 'sofa', label: 'Sofa', widthMm: 2200, depthMm: 920 },
  { category: 'armchair', label: 'Armchair', widthMm: 840, depthMm: 860 },
  { category: 'coffee_table', label: 'Coffee Table', widthMm: 1200, depthMm: 650 },
  { category: 'dining_table', label: 'Dining Table', widthMm: 1600, depthMm: 900 },
  { category: 'desk', label: 'Desk', widthMm: 1400, depthMm: 700 },
  { category: 'bed', label: 'Bed', widthMm: 1600, depthMm: 2100 },
  { category: 'wardrobe', label: 'Wardrobe', widthMm: 1500, depthMm: 600 },
  { category: 'bookshelf', label: 'Bookshelf', widthMm: 1000, depthMm: 360 },
  { category: 'rug', label: 'Rug', widthMm: 2400, depthMm: 1700 },
  { category: 'plant', label: 'Plant', widthMm: 450, depthMm: 450 },
];

interface SpacePlan2DStepProps {
  rooms: Room[];
  lifestyle: LifestyleIntake;
  generatedPlans: SpacePlanOption[];
  selectedPlanId: string | null;
  isGeneratingPlans: boolean;
  generationError: string | null;
  selectedFurnitureId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBeginInteraction: () => void;
  onSelectPlanOption: (planId: string) => void;
  onGenerateSpacePlans: () => void;
  onAutoTidyLayout: () => void;
  onSelectFurniture: (id: string | null) => void;
  onMoveFurniture: (
    id: string,
    xMm: number,
    yMm: number,
    options?: { recordHistory?: boolean; allowOutOfBounds?: boolean },
  ) => void;
  onResizeFurniture: (
    id: string,
    widthMm: number,
    depthMm: number,
    xMm: number,
    yMm: number,
  ) => void;
  onUpdateFurniture: (id: string, patch: Partial<FurnitureItem>) => void;
  onDuplicateFurniture: (id: string) => void;
  onAddFurniture: (category: FurnitureCategory) => void;
  onDeleteFurniture: (id: string) => void;
  onAddOpening: (type: 'door' | 'window') => void;
  onUpdateOpening: (id: string, patch: Partial<RoomOpening>) => void;
  onDeleteOpening: (id: string) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const SpacePlan2DStep: React.FC<SpacePlan2DStepProps> = ({
  rooms,
  lifestyle,
  generatedPlans,
  selectedPlanId,
  isGeneratingPlans,
  generationError,
  selectedFurnitureId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBeginInteraction,
  onSelectPlanOption,
  onGenerateSpacePlans,
  onAutoTidyLayout,
  onSelectFurniture,
  onMoveFurniture,
  onResizeFurniture,
  onUpdateFurniture,
  onDuplicateFurniture,
  onAddFurniture,
  onDeleteFurniture,
  onAddOpening,
  onUpdateOpening,
  onDeleteOpening,
  onPrevStep,
  onNextStep,
}) => {
  const room = rooms[0];
  const [inspectorTab, setInspectorTab] = useState<'furniture' | 'openings'>('furniture');
  const [showSynced3D, setShowSynced3D] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showAddPalette, setShowAddPalette] = useState(false);
  const paletteContainerRef = useRef<HTMLDivElement | null>(null);

  const checks = useMemo(
    () =>
      room
        ? runRoomGeometryChecks(room)
        : {
            overlappingIds: new Set<string>(),
            overlapPairs: [],
            outOfBoundsIds: new Set<string>(),
            doorBlockedIds: new Set<string>(),
            deadGapIds: new Set<string>(),
            errorIds: new Set<string>(),
            tightWalkways: [],
            minWalkwayGapMm: null,
            hasWalkwayWarning: false,
            coveragePercent: 0,
            isClear: true,
          },
    [room],
  );

  const selectedFurniture =
    room?.furniture.find((item) => item.id === selectedFurnitureId) ?? null;

  // Close "+ Add Furniture" popover on outside click
  useEffect(() => {
    if (!showAddPalette) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        paletteContainerRef.current &&
        !paletteContainerRef.current.contains(e.target as Node)
      ) {
        setShowAddPalette(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [showAddPalette]);

  // Keyboard shortcuts for direct 2D studio editing
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (canRedo) onRedo();
        } else if (canUndo) {
          onUndo();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (canRedo) onRedo();
        return;
      }
      if (e.key === 'Escape') {
        setShowAddPalette(false);
        onSelectFurniture(null);
        return;
      }
      if (!selectedFurniture) return;

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        onDuplicateFurniture(selectedFurniture.id);
      } else if (!mod && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        onUpdateFurniture(selectedFurniture.id, {
          rotationDeg: (selectedFurniture.rotationDeg + 90) % 360,
        });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteFurniture(selectedFurniture.id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    selectedFurniture,
    onSelectFurniture,
    onDuplicateFurniture,
    onUpdateFurniture,
    onDeleteFurniture,
  ]);

  if (!room) return null;

  const hasAnySpatialAlert = !checks.isClear;

  const rotateSelected = () => {
    if (!selectedFurniture) return;
    onUpdateFurniture(selectedFurniture.id, {
      rotationDeg: (selectedFurniture.rotationDeg + 90) % 360,
    });
  };

  const errorSummaryParts: string[] = [];
  if (checks.overlappingIds.size > 0) {
    errorSummaryParts.push(`${checks.overlapPairs.length} overlap${checks.overlapPairs.length === 1 ? '' : 's'}`);
  }
  if (checks.outOfBoundsIds.size > 0) {
    errorSummaryParts.push(`${checks.outOfBoundsIds.size} out of bounds`);
  }
  if (checks.doorBlockedIds.size > 0) {
    errorSummaryParts.push('door blocked');
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-6 py-6">
      {/* Top Section: 3 Selectable Minimal Black-and-White Architectural 2D Space Plan Cards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E4E7EC] pb-3.5">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
              Space Plan (2D)
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#667085]">
              <span>
                {lifestyle.householdMode} · {lifestyle.roomType}
              </span>
              {lifestyle.habits.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{lifestyle.habits.join(', ')}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPrevStep}
              className="rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
            >
              Edit Intake
            </button>
            <button
              type="button"
              disabled={isGeneratingPlans}
              onClick={onGenerateSpacePlans}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#162C49] disabled:cursor-not-allowed disabled:bg-[#94A3B8] whitespace-nowrap shrink-0"
            >
              {isGeneratingPlans ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>Generating 3 Plans…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {generatedPlans.length > 0
                      ? 'Regenerate 3 Space Plans'
                      : 'Generate 3 Space Plans'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {generationError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] p-3 text-xs text-[#B42318]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{generationError}</span>
          </div>
        )}

        {isGeneratingPlans ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white"
              >
                <div className="flex h-[240px] items-center justify-center bg-[#FAFAFA]">
                  <div className="flex items-center gap-2 text-xs text-[#667085]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#111827]" />
                    <span>Drafting Option 0{idx}…</span>
                  </div>
                </div>
                <div className="space-y-2 border-t border-[#F2F4F7] p-4">
                  <div className="h-4 w-36 rounded bg-[#F2F4F7]" />
                  <div className="h-3 w-full rounded bg-[#F2F4F7]" />
                  <div className="h-3 w-4/5 rounded bg-[#F2F4F7]" />
                </div>
              </div>
            ))}
          </div>
        ) : generatedPlans.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {generatedPlans.map((option, idx) => {
              const isSelected = selectedPlanId === option.id;
              const previewRoom: Room = {
                ...room,
                furniture: option.furniture,
              };
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onSelectPlanOption(option.id)}
                  aria-pressed={isSelected}
                  className={`group flex flex-col overflow-hidden rounded-lg border bg-white text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827] ${
                    isSelected
                      ? 'border-[#111827] ring-1 ring-[#111827]'
                      : 'border-[#E4E7EC] hover:border-[#94A3B8]'
                  }`}
                >
                  {/* Minimal black-and-white architectural 2D preview */}
                  <div className="relative h-[240px] w-full border-b border-[#F2F4F7] bg-white p-3">
                    <FloorPlan2D
                      room={previewRoom}
                      selectedFurnitureId={null}
                      showDimensions={false}
                      showGrid={false}
                      compact
                      monochrome
                    />
                  </div>

                  {/* Option copy: short name, item count, 2-sentence habit rationale */}
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-sm font-semibold text-[#111827]">
                          0{idx + 1}. {option.name}
                        </h2>
                        <span className="font-mono text-[11px] text-[#667085] tabular-nums shrink-0">
                          {option.furniture.length} items
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#4B5563]">
                        {option.rationale}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#F2F4F7] pt-3 text-xs">
                      <span
                        className={
                          isSelected
                            ? 'inline-flex items-center gap-1 font-semibold text-[#111827]'
                            : 'font-medium text-[#667085] group-hover:text-[#111827]'
                        }
                      >
                        {isSelected ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Active Layout
                          </>
                        ) : (
                          'Load into Active Plan'
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-[#98A2B3]">
                        {idx === 0
                          ? 'Focal Wall'
                          : idx === 1
                            ? 'Daylight Flow'
                            : 'Dual Zone'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-5 py-4">
            <div>
              <p className="text-sm font-medium text-[#111827]">
                No generated layout options yet
              </p>
              <p className="mt-0.5 text-xs text-[#667085]">
                Generate 3 distinct minimal black-and-white 2D architectural plans based on your{' '}
                {lifestyle.householdMode.toLowerCase()} {lifestyle.roomType.toLowerCase()} brief,
                or customise the active floor plan manually below.
              </p>
            </div>
            <button
              type="button"
              onClick={onGenerateSpacePlans}
              className="rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162C49] whitespace-nowrap shrink-0"
            >
              Generate 3 Space Plans
            </button>
          </div>
        )}
      </section>

      {/* Bottom Section: Active Interactive 2D Plan Editor + Synced 3D Clay + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main 2D Canvas + optional synced 3D pane */}
        <section className="flex flex-col gap-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#111827]">
                Active Layout Workspace
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Click any piece to drag on a 50 mm grid, pull blue handles to resize, or rotate and duplicate.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Undo / Redo group */}
              <div className="inline-flex items-center overflow-hidden rounded-md border border-[#D0D5DD] bg-white">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  title="Undo (Ctrl+Z)"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                >
                  <Undo2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Undo</span>
                </button>
                <div className="h-4 w-px bg-[#E4E7EC]" aria-hidden="true" />
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={onRedo}
                  title="Redo (Ctrl+Shift+Z)"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                >
                  <Redo2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Redo</span>
                </button>
              </div>

              {/* Compact "+ Add Furniture" Palette trigger & popover */}
              <div className="relative" ref={paletteContainerRef}>
                <button
                  type="button"
                  onClick={() => setShowAddPalette((open) => !open)}
                  aria-expanded={showAddPalette}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    showAddPalette
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-[#1E3A5F] bg-white text-[#1E3A5F] hover:bg-[#EEF3F8]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>Add Furniture</span>
                </button>

                {showAddPalette && (
                  <div className="absolute right-0 z-20 mt-2 w-[310px] rounded-lg border border-[#D0D5DD] bg-white p-3 shadow-lg">
                    <div className="mb-2.5 flex items-center justify-between border-b border-[#F2F4F7] pb-2">
                      <span className="text-xs font-semibold text-[#111827]">
                        Add Furniture (mm)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddPalette(false)}
                        aria-label="Close furniture palette"
                        className="rounded p-0.5 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#111827]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ADD_FURNITURE_PALETTE.map((item) => (
                        <button
                          key={item.category}
                          type="button"
                          onClick={() => {
                            onAddFurniture(item.category);
                            setShowAddPalette(false);
                          }}
                          className="flex flex-col items-start rounded-md border border-[#E4E7EC] bg-[#FAFAFA] px-2.5 py-2 text-left transition-colors hover:border-[#1E3A5F] hover:bg-[#EEF3F8]"
                        >
                          <span className="text-xs font-medium text-[#111827]">
                            {item.label}
                          </span>
                          <span className="mt-0.5 font-mono text-[10px] text-[#667085] tabular-nums">
                            {item.widthMm} × {item.depthMm}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onAutoTidyLayout}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  checks.errorIds.size > 0
                    ? 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] hover:bg-[#FEE4E2]'
                    : checks.hasWalkwayWarning || checks.deadGapIds.size > 0
                      ? 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708] hover:bg-[#FEF0C7]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {hasAnySpatialAlert ? 'Optimise Zoning' : 'Auto-Tidy'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowGrid((g) => !g)}
                className="rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
              >
                {showGrid ? 'Grid On' : 'Grid Off'}
              </button>

              <button
                type="button"
                onClick={() => setShowSynced3D((s) => !s)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showSynced3D
                    ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                    : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                <Box className="h-3.5 w-3.5 shrink-0" />
                <span>{showSynced3D ? '3D Clay On' : '3D Clay Off'}</span>
              </button>
            </div>
          </div>

          <div
            className={`grid gap-4 ${
              showSynced3D ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
            }`}
          >
            <div
              className={`flex min-h-[460px] flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white lg:min-h-[540px] ${
                showSynced3D ? 'xl:col-span-7' : 'col-span-1'
              }`}
            >
              {/* Canvas Header + Deterministic Clearance Badge */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2F4F7] px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-medium text-[#111827]">
                    {room.name} — 2D Canvas
                  </span>
                  <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                    {formatMm(room.widthMm)} × {formatMm(room.depthMm)}
                  </span>
                </div>

                {/* Live deterministic geometry & clearance badge */}
                <div className="flex items-center gap-2">
                  {checks.errorIds.size > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#FECDCA] bg-[#FEF3F2] px-2 py-0.5 text-[11px] font-medium text-[#B42318]">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{errorSummaryParts.join(' · ')}</span>
                    </span>
                  ) : checks.hasWalkwayWarning ? (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[11px] font-medium text-[#B54708]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Walkway &lt; {MIN_WALKWAY_CLEARANCE_MM} mm (
                        <span className="font-mono tabular-nums">
                          {checks.minWalkwayGapMm} mm
                        </span>
                        )
                      </span>
                    </span>
                  ) : checks.deadGapIds.size > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[11px] font-medium text-[#B54708]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>Unusable wall gap</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded border border-[#D1FADF] bg-[#F6FEF9] px-2 py-0.5 text-[11px] font-medium text-[#067647]">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Clearance OK
                        {checks.minWalkwayGapMm !== null && (
                          <>
                            {' '}
                            ·{' '}
                            <span className="font-mono tabular-nums">
                              {checks.minWalkwayGapMm} mm
                            </span>{' '}
                            min
                          </>
                        )}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Contextual Quick-Action Strip for Selected Furniture */}
              {selectedFurniture && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F8FAFC] px-4 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-semibold text-[#1E3A5F]">
                      {selectedFurniture.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#475467] tabular-nums shrink-0">
                      {selectedFurniture.widthMm} × {selectedFurniture.depthMm} mm ·{' '}
                      {selectedFurniture.rotationDeg}°
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={rotateSelected}
                      title="Rotate 90° (R)"
                      className="inline-flex items-center gap-1 rounded border border-[#D0D5DD] bg-white px-2 py-1 text-[11px] font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                    >
                      <RotateCw className="h-3 w-3 shrink-0" />
                      <span>Rotate 90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateFurniture(selectedFurniture.id)}
                      title="Duplicate (Ctrl+D)"
                      className="inline-flex items-center gap-1 rounded border border-[#D0D5DD] bg-white px-2 py-1 text-[11px] font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                    >
                      <Copy className="h-3 w-3 shrink-0" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteFurniture(selectedFurniture.id)}
                      title="Delete (Del)"
                      className="inline-flex items-center gap-1 rounded border border-[#FECDCA] bg-white px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-[#FEF3F2] whitespace-nowrap"
                    >
                      <Trash2 className="h-3 w-3 shrink-0" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="relative flex-1 p-2">
                <FloorPlan2D
                  room={room}
                  selectedFurnitureId={selectedFurnitureId}
                  conflictIds={checks.errorIds}
                  deadGapIds={checks.deadGapIds}
                  tightWalkways={checks.tightWalkways}
                  onSelectFurniture={onSelectFurniture}
                  onBeginInteraction={onBeginInteraction}
                  onMoveFurniture={(id, xMm, yMm) =>
                    onMoveFurniture(id, xMm, yMm, { recordHistory: false })
                  }
                  onResizeFurniture={onResizeFurniture}
                  interactive
                  showDimensions
                  showGrid={showGrid}
                />
              </div>
            </div>

            {showSynced3D && (
              <div className="flex min-h-[340px] flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white xl:col-span-5 xl:min-h-[540px]">
                <div className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-2.5 text-xs">
                  <span className="font-medium text-[#111827]">Live 3D Clay Preview</span>
                  <span className="font-mono text-[11px] text-[#667085]">
                    Real-time sync
                  </span>
                </div>
                <div className="relative flex-1">
                  <RoomVisualiser3D
                    rooms={rooms}
                    selectedFurnitureId={selectedFurnitureId}
                    onSelectFurniture={onSelectFurniture}
                    cutawayFrontWalls
                    showFloorGrid
                    cameraPreset="isometric"
                    compact
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer step controls */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={onPrevStep}
              className="rounded-md border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
            >
              Back to Lifestyle Intake
            </button>
            <button
              type="button"
              onClick={onNextStep}
              className="rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162C49] whitespace-nowrap"
            >
              Open Full 3D Visualiser
            </button>
          </div>
        </section>

        {/* Right Inspector Sidebar */}
        <aside className="flex flex-col gap-4 lg:col-span-4">
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
            {/* Segmented inspector tabs */}
            <div className="grid grid-cols-2 gap-1 rounded-md bg-[#F2F4F7] p-1">
              <button
                type="button"
                onClick={() => setInspectorTab('furniture')}
                className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'furniture'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#475467] hover:text-[#111827]'
                }`}
              >
                Furniture ({room.furniture.length})
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('openings')}
                className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'openings'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#475467] hover:text-[#111827]'
                }`}
              >
                Doors & Windows ({room.openings.length})
              </button>
            </div>

            {inspectorTab === 'furniture' ? (
              <div className="mt-4 space-y-4">
                {/* Compact "+ Add Furniture" Quick Palette */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475467]">
                      + Add Furniture
                    </span>
                    <span className="font-mono text-[10px] text-[#98A2B3]">
                      Default mm
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ADD_FURNITURE_PALETTE.map((cat) => (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() => onAddFurniture(cat.category)}
                        className="flex items-center justify-between gap-1 rounded-md border border-[#E4E7EC] bg-[#FAFAFA] px-2.5 py-1.5 text-left transition-colors hover:border-[#1E3A5F] hover:bg-[#EEF3F8]"
                      >
                        <span className="truncate text-xs font-medium text-[#111827]">
                          {cat.label}
                        </span>
                        <span className="font-mono text-[10px] text-[#667085] tabular-nums shrink-0">
                          {cat.widthMm}×{cat.depthMm}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected furniture inspector */}
                {selectedFurniture ? (
                  <div className="border-t border-[#F2F4F7] pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-[#111827]">
                        {selectedFurniture.name}
                      </h3>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateFurniture(selectedFurniture.id, {
                              isFavourite: !selectedFurniture.isFavourite,
                            })
                          }
                          title={
                            selectedFurniture.isFavourite
                              ? 'Remove from favourites'
                              : 'Mark as favourite'
                          }
                          className={`rounded-md border p-1.5 transition-colors ${
                            selectedFurniture.isFavourite
                              ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                              : 'border-[#D0D5DD] text-[#667085] hover:text-[#111827]'
                          }`}
                        >
                          <Star
                            className="h-3.5 w-3.5"
                            fill={selectedFurniture.isFavourite ? 'currentColor' : 'none'}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={rotateSelected}
                          title="Rotate 90 degrees clockwise (R)"
                          className="rounded-md border border-[#D0D5DD] p-1.5 text-[#344054] hover:bg-[#F9FAFB]"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateFurniture(selectedFurniture.id)}
                          title="Duplicate item (Ctrl+D)"
                          className="rounded-md border border-[#D0D5DD] p-1.5 text-[#344054] hover:bg-[#F9FAFB]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFurniture(selectedFurniture.id)}
                          title="Remove furniture item (Del)"
                          className="rounded-md border border-[#D0D5DD] p-1.5 text-[#B42318] hover:bg-[#FEF3F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {checks.errorIds.has(selectedFurniture.id) && (
                      <div className="mt-2.5 flex items-center gap-1.5 rounded border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-1.5 text-[11px] font-medium text-[#B42318]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {checks.outOfBoundsIds.has(selectedFurniture.id)
                            ? 'Extends outside room walls.'
                            : checks.doorBlockedIds.has(selectedFurniture.id)
                              ? 'Blocks door swing or archway.'
                              : 'Overlaps another furniture piece.'}
                        </span>
                      </div>
                    )}

                    <div className="mt-3 space-y-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#475467]">
                          Item Label
                        </label>
                        <input
                          type="text"
                          value={selectedFurniture.name}
                          onChange={(e) =>
                            onUpdateFurniture(selectedFurniture.id, { name: e.target.value })
                          }
                          className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            X Position (mm)
                          </label>
                          <input
                            type="number"
                            step={50}
                            value={selectedFurniture.xMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onMoveFurniture(
                                  selectedFurniture.id,
                                  v,
                                  selectedFurniture.yMm,
                                  { recordHistory: true, allowOutOfBounds: true },
                                );
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            Y Position (mm)
                          </label>
                          <input
                            type="number"
                            step={50}
                            value={selectedFurniture.yMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onMoveFurniture(
                                  selectedFurniture.id,
                                  selectedFurniture.xMm,
                                  v,
                                  { recordHistory: true, allowOutOfBounds: true },
                                );
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            Width (mm)
                          </label>
                          <input
                            type="number"
                            min={200}
                            max={4000}
                            step={50}
                            value={selectedFurniture.widthMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateFurniture(selectedFurniture.id, { widthMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            Depth (mm)
                          </label>
                          <input
                            type="number"
                            min={200}
                            max={4000}
                            step={50}
                            value={selectedFurniture.depthMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateFurniture(selectedFurniture.id, { depthMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            Height (mm)
                          </label>
                          <input
                            type="number"
                            min={10}
                            max={2600}
                            step={20}
                            value={selectedFurniture.heightMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateFurniture(selectedFurniture.id, { heightMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#475467]">
                            Rotation
                          </label>
                          <div className="mt-1 flex items-center justify-between rounded-md border border-[#E4E7EC] bg-[#F9FAFB] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#344054]">
                            <span>{selectedFurniture.rotationDeg}°</span>
                            <button
                              type="button"
                              onClick={rotateSelected}
                              className="font-sans text-[11px] font-medium text-[#1E3A5F] hover:underline"
                            >
                              +90°
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="border-t border-[#F2F4F7] pt-3 text-xs text-[#667085]">
                    Select any piece on the 2D canvas or below to drag, resize its width or depth in
                    millimetres, rotate by 90°, duplicate, or delete.
                  </p>
                )}

                {/* Compact item list */}
                <div className="border-t border-[#F2F4F7] pt-3">
                  <div className="max-h-[220px] divide-y divide-[#F2F4F7] overflow-y-auto">
                    {room.furniture.length === 0 ? (
                      <p className="py-4 text-center text-xs text-[#667085]">
                        No furniture placed yet. Click any preset above or generate 3 space plans.
                      </p>
                    ) : (
                      room.furniture.map((item) => {
                        const active = item.id === selectedFurnitureId;
                        const hasConflict = checks.errorIds.has(item.id);
                        const hasDeadGap =
                          !hasConflict && checks.deadGapIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelectFurniture(item.id)}
                            className={`flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-xs transition-colors ${
                              hasConflict
                                ? 'bg-[#FEF3F2] font-medium text-[#B42318]'
                                : hasDeadGap
                                  ? 'bg-[#FFFAEB] font-medium text-[#B54708]'
                                  : active
                                    ? 'bg-[#EEF3F8] font-medium text-[#1E3A5F]'
                                    : 'text-[#344054] hover:bg-[#F9FAFB]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1.5 truncate">
                              {hasConflict && (
                                <AlertCircle className="h-3 w-3 shrink-0 text-[#B42318]" />
                              )}
                              {hasDeadGap && (
                                <AlertCircle className="h-3 w-3 shrink-0 text-[#B54708]" />
                              )}
                              {item.isFavourite && !hasConflict && !hasDeadGap && (
                                <Star className="h-3 w-3 shrink-0 fill-[#1E3A5F] text-[#1E3A5F]" />
                              )}
                              <span className="truncate">{item.name}</span>
                            </span>
                            <span className="font-mono text-[11px] text-[#667085] tabular-nums shrink-0">
                              {item.widthMm}×{item.depthMm}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Openings editor */
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onAddOpening('door')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Door
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddOpening('window')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Window
                  </button>
                </div>

                <div className="max-h-[430px] divide-y divide-[#E4E7EC] overflow-y-auto">
                  {room.openings.map((opening) => (
                    <div key={opening.id} className="space-y-2.5 py-3.5 first:pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#111827]">
                          {opening.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteOpening(opening.id)}
                          className="rounded p-1 text-[#B42318] hover:bg-[#FEF3F2]"
                          title="Remove opening"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#667085]">Wall</label>
                          <select
                            value={opening.wallSide}
                            onChange={(e) =>
                              onUpdateOpening(opening.id, {
                                wallSide: e.target.value as WallSide,
                              })
                            }
                            className="mt-1 w-full rounded border border-[#D0D5DD] bg-white px-2 py-1 text-xs capitalize"
                          >
                            <option value="north">North</option>
                            <option value="east">East</option>
                            <option value="south">South</option>
                            <option value="west">West</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] text-[#667085]">
                            Offset (mm)
                          </label>
                          <input
                            type="number"
                            step={50}
                            value={opening.offsetFromStartMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateOpening(opening.id, { offsetFromStartMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded border border-[#D0D5DD] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] text-[#667085]">
                            Width (mm)
                          </label>
                          <input
                            type="number"
                            step={50}
                            value={opening.widthMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateOpening(opening.id, { widthMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded border border-[#D0D5DD] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] text-[#667085]">
                            Height (mm)
                          </label>
                          <input
                            type="number"
                            step={50}
                            value={opening.heightMm}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!Number.isNaN(v)) {
                                onUpdateOpening(opening.id, { heightMm: v });
                              }
                            }}
                            className="mt-1 w-full rounded border border-[#D0D5DD] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>

                        {opening.type === 'window' && (
                          <div className="col-span-2">
                            <label className="block text-[11px] text-[#667085]">
                              Sill Height (mm)
                            </label>
                            <input
                              type="number"
                              step={50}
                              value={opening.sillHeightMm}
                              onChange={(e) => {
                                const v = parseInt(e.target.value, 10);
                                if (!Number.isNaN(v)) {
                                  onUpdateOpening(opening.id, { sillHeightMm: v });
                                }
                              }}
                              className="mt-1 w-full rounded border border-[#D0D5DD] px-2 py-1 font-mono text-xs tabular-nums"
                            />
                          </div>
                        )}

                        {opening.type === 'door' && (
                          <div className="col-span-2">
                            <label className="block text-[11px] text-[#667085]">
                              Swing Direction
                            </label>
                            <select
                              value={opening.swingDirection ?? 'inward-right'}
                              onChange={(e) =>
                                onUpdateOpening(opening.id, {
                                  swingDirection: e.target.value as DoorSwingDirection,
                                })
                              }
                              className="mt-1 w-full rounded border border-[#D0D5DD] bg-white px-2 py-1 text-xs"
                            >
                              <option value="inward-right">Inward (hinge right)</option>
                              <option value="inward-left">Inward (hinge left)</option>
                              <option value="outward-right">Outward (hinge right)</option>
                              <option value="outward-left">Outward (hinge left)</option>
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
