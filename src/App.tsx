import { useEffect, useState } from 'react';
import {
  createBlankRoom,
  createFurnitureFromCatalogue,
  createSampleLivingRoom,
  loadProjectFromStorage,
  saveProjectToStorage,
} from './data/sampleRoom';
import type {
  FurnitureCategory,
  FurnitureItem,
  LifestyleIntake,
  Room,
  RoomOpening,
  ScaleCalibration,
  SpacePlanOption,
  SpaceProject,
  WizardStepId,
} from './types/space';
import type {
  AnimatedClipItem,
  DesignWalkthrough,
  RoomSoundtrack,
  StyledRenderItem,
} from './types/visualiser';
import {
  buildRectangularWalls,
  clampFurnitureToRoom,
  clampOpeningToRoom,
  getFurnitureFootprintMm,
  rescaleRoomProportionally,
  snapMm,
  toIntMm,
} from './utils/geometry';
import { detectLayoutIssues, resolveLayoutCollisions } from './utils/layoutSolver';
import {
  composeArchitecturalLayout,
  type LayoutArchetype,
} from './utils/interiorPlanner';
import {
  CaptureSpaceStep,
  type ExtractedSpaceResponse,
} from './components/steps/CaptureSpaceStep';
import { LifestyleIntakeStep } from './components/steps/LifestyleIntakeStep';
import { SpacePlan2DStep } from './components/steps/SpacePlan2DStep';
import { Visualiser3DStep } from './components/steps/Visualiser3DStep';
import { ExportStep } from './components/steps/ExportStep';

const WIZARD_STEPS: Array<{ id: WizardStepId; index: number; label: string }> = [
  { id: 'capture', index: 1, label: 'Capture Space' },
  { id: 'lifestyle', index: 2, label: 'Lifestyle Intake' },
  { id: 'plan2d', index: 3, label: 'Space Plan (2D)' },
  { id: 'visualiser3d', index: 4, label: '3D Visualiser' },
  { id: 'export', index: 5, label: 'Export' },
];

export default function App() {
  const [project, setProject] = useState<SpaceProject>(() => {
    const loaded = loadProjectFromStorage();
    const primaryRoom = loaded.rooms[0];
    if (!primaryRoom) return loaded;

    const archetypes: LayoutArchetype[] = [
      'focal_wall',
      'daylight_oriented',
      'zoned_circulation',
    ];

    // Upgrade any previously persisted plans/rooms that had overlaps or dead-zone wall gaps
    const primaryIssues = detectLayoutIssues(primaryRoom);
    const cleanedPrimary: Room =
      primaryIssues.issueCount > 0 || primaryIssues.deadGapIds.size > 0
        ? {
            ...primaryRoom,
            furniture: composeArchitecturalLayout({
              rawItems: primaryRoom.furniture,
              room: primaryRoom,
              roomType: loaded.lifestyle.roomType,
              archetype: 'focal_wall',
              lifestyle: loaded.lifestyle,
            }),
          }
        : primaryRoom;

    const cleanedPlans = loaded.generatedPlans.map((plan, idx) => {
      const probeRoom: Room = { ...cleanedPrimary, furniture: plan.furniture };
      const issues = detectLayoutIssues(probeRoom);
      return issues.issueCount > 0 || issues.deadGapIds.size > 0
        ? {
            ...plan,
            furniture: composeArchitecturalLayout({
              rawItems: plan.furniture,
              room: cleanedPrimary,
              roomType: loaded.lifestyle.roomType,
              archetype: archetypes[idx] ?? 'focal_wall',
              lifestyle: loaded.lifestyle,
            }),
          }
        : plan;
    });

    return {
      ...loaded,
      rooms: [cleanedPrimary, ...loaded.rooms.slice(1)],
      generatedPlans: cleanedPlans,
    };
  });
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [isGeneratingPlans, setIsGeneratingPlans] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [historyPast, setHistoryPast] = useState<Room[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<Room[][]>([]);
  // In-session Step 4 & 5 media state (kept in memory so large PNGs/MP3s/MP4s never exceed localStorage quota)
  const [styledRenders, setStyledRenders] = useState<StyledRenderItem[]>([]);
  const [roomSoundtrack, setRoomSoundtrack] = useState<RoomSoundtrack | null>(null);
  const [designWalkthrough, setDesignWalkthrough] = useState<DesignWalkthrough | null>(
    null,
  );
  const [animatedClips, setAnimatedClips] = useState<AnimatedClipItem[]>([]);

  useEffect(() => {
    saveProjectToStorage(project);
  }, [project]);

  const activeRoom = project.rooms[0];

  const cloneRoomsSnapshot = (rooms: Room[]): Room[] =>
    rooms.map((r) => ({
      ...r,
      walls: r.walls.map((w) => ({ ...w })),
      openings: r.openings.map((o) => ({ ...o })),
      furniture: r.furniture.map((f) => ({ ...f })),
    }));

  const recordHistorySnapshot = (roomsToSave: Room[]) => {
    setHistoryPast((prev) => [...prev.slice(-49), cloneRoomsSnapshot(roomsToSave)]);
    setHistoryFuture([]);
  };

  const handleBeginInteraction = () => {
    recordHistorySnapshot(project.rooms);
  };

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const previousRooms = historyPast[historyPast.length - 1];
    setHistoryPast((prev) => prev.slice(0, -1));
    setHistoryFuture((prev) => [cloneRoomsSnapshot(project.rooms), ...prev.slice(0, 49)]);
    setProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rooms: previousRooms,
    }));
    const restoredPrimary = previousRooms[0];
    if (
      selectedFurnitureId &&
      restoredPrimary &&
      !restoredPrimary.furniture.some((f) => f.id === selectedFurnitureId)
    ) {
      setSelectedFurnitureId(null);
    }
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const nextRooms = historyFuture[0];
    setHistoryFuture((prev) => prev.slice(1));
    setHistoryPast((prev) => [...prev.slice(-49), cloneRoomsSnapshot(project.rooms)]);
    setProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rooms: nextRooms,
    }));
    const restoredPrimary = nextRooms[0];
    if (
      selectedFurnitureId &&
      restoredPrimary &&
      !restoredPrimary.furniture.some((f) => f.id === selectedFurnitureId)
    ) {
      setSelectedFurnitureId(null);
    }
  };

  const updateActiveRoom = (
    updater: (room: Room) => Room,
    options?: { recordHistory?: boolean },
  ) => {
    if (options?.recordHistory) {
      recordHistorySnapshot(project.rooms);
    }
    setProject((prev) => {
      const current = prev.rooms[0];
      if (!current) return prev;
      const updated = updater(current);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        rooms: [updated, ...prev.rooms.slice(1)],
      };
    });
  };

  const setActiveStep = (step: WizardStepId) => {
    setProject((prev) => ({
      ...prev,
      activeStep: step,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleLoadSampleLivingRoom = () => {
    const sampleRoom = createSampleLivingRoom();
    setSelectedFurnitureId(null);
    setProject((prev) => ({
      ...prev,
      name: 'Sample Living Room',
      updatedAt: new Date().toISOString(),
      scaleCalibration: {
        confidence: 0.96,
        calibrationSource: 'sample_preset',
        referenceMeasureMm: 4800,
        referenceLabel: 'North wall interior span',
        needsUserVerification: false,
      },
      rooms: [sampleRoom],
    }));
  };

  const handleStartBlankRoom = () => {
    const blank = createBlankRoom('Living Room', 4200, 3400);
    setSelectedFurnitureId(null);
    setProject((prev) => ({
      ...prev,
      name: 'Custom Space Plan',
      updatedAt: new Date().toISOString(),
      scaleCalibration: {
        confidence: 0.85,
        calibrationSource: 'manual_entry',
        referenceMeasureMm: 4200,
        referenceLabel: 'Primary wall span',
        needsUserVerification: true,
      },
      rooms: [blank],
    }));
  };

  const handleApplyExtractedSpace = (extracted: ExtractedSpaceResponse) => {
    setSelectedFurnitureId(null);
    setGenerationError(null);
    setProject((prev) => ({
      ...prev,
      name: extracted.projectName || prev.name,
      updatedAt: new Date().toISOString(),
      scaleCalibration: extracted.scaleCalibration,
      rooms: extracted.rooms,
      generatedPlans: [],
      selectedPlanId: null,
    }));
  };

  const handleApplyScaleWidth = (newWidthMm: number) => {
    setProject((prev) => {
      const current = prev.rooms[0];
      if (!current) return prev;
      const rescaledRaw = rescaleRoomProportionally(current, newWidthMm);
      const rescaled: Room = {
        ...rescaledRaw,
        furniture: resolveLayoutCollisions(rescaledRaw.furniture, rescaledRaw),
      };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        scaleCalibration: {
          ...prev.scaleCalibration,
          confidence: 0.98,
          referenceMeasureMm: rescaled.widthMm,
          referenceLabel: 'User-verified main room width',
          needsUserVerification: false,
        },
        rooms: [rescaled, ...prev.rooms.slice(1)],
      };
    });
  };

  const handleUpdateRoomDimensions = (patch: {
    name?: string;
    widthMm?: number;
    depthMm?: number;
    ceilingHeightMm?: number;
    wallThicknessMm?: number;
  }) => {
    updateActiveRoom((room) => {
      const widthMm =
        patch.widthMm !== undefined
          ? Math.min(14000, Math.max(1800, toIntMm(patch.widthMm)))
          : room.widthMm;
      const depthMm =
        patch.depthMm !== undefined
          ? Math.min(14000, Math.max(1800, toIntMm(patch.depthMm)))
          : room.depthMm;
      const ceilingHeightMm =
        patch.ceilingHeightMm !== undefined
          ? Math.min(4800, Math.max(2100, toIntMm(patch.ceilingHeightMm)))
          : room.ceilingHeightMm;
      const wallThicknessMm =
        patch.wallThicknessMm !== undefined
          ? Math.min(450, Math.max(80, toIntMm(patch.wallThicknessMm)))
          : room.wallThicknessMm;

      const resizedRoom: Room = {
        ...room,
        name: patch.name ?? room.name,
        widthMm,
        depthMm,
        ceilingHeightMm,
        wallThicknessMm,
        walls: buildRectangularWalls(widthMm, depthMm, ceilingHeightMm, wallThicknessMm),
      };

      return {
        ...resizedRoom,
        openings: resizedRoom.openings.map((op) => clampOpeningToRoom(op, resizedRoom)),
        furniture: resizedRoom.furniture.map((item) =>
          clampFurnitureToRoom(item, resizedRoom),
        ),
      };
    });
  };

  const handleUpdateCalibration = (patch: Partial<ScaleCalibration>) => {
    setProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      scaleCalibration: {
        ...prev.scaleCalibration,
        ...patch,
        referenceMeasureMm:
          patch.referenceMeasureMm !== undefined
            ? Math.max(100, toIntMm(patch.referenceMeasureMm))
            : prev.scaleCalibration.referenceMeasureMm,
      },
    }));
  };

  const handleUpdateLifestyle = (patch: Partial<LifestyleIntake>) => {
    setGenerationError(null);
    setProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      lifestyle: {
        ...prev.lifestyle,
        ...patch,
      },
    }));
  };

  const handleSelectPlanOption = (planId: string) => {
    recordHistorySnapshot(project.rooms);
    setSelectedFurnitureId(null);
    setProject((prev) => {
      const optionIdx = prev.generatedPlans.findIndex((p) => p.id === planId);
      const option = optionIdx >= 0 ? prev.generatedPlans[optionIdx] : undefined;
      const currentRoom = prev.rooms[0];
      if (!option || !currentRoom) return prev;

      const archetypes: LayoutArchetype[] = [
        'focal_wall',
        'daylight_oriented',
        'zoned_circulation',
      ];
      const probeRoom: Room = { ...currentRoom, furniture: option.furniture };
      const issues = detectLayoutIssues(probeRoom);
      const nextFurniture =
        issues.issueCount > 0 || issues.deadGapIds.size > 0
          ? composeArchitecturalLayout({
              rawItems: option.furniture,
              room: currentRoom,
              roomType: prev.lifestyle.roomType,
              archetype: archetypes[optionIdx] ?? 'focal_wall',
              lifestyle: prev.lifestyle,
            })
          : option.furniture.map((item) => clampFurnitureToRoom({ ...item }, currentRoom));

      const loadedRoom: Room = {
        ...currentRoom,
        furniture: nextFurniture,
      };

      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        selectedPlanId: option.id,
        rooms: [loadedRoom, ...prev.rooms.slice(1)],
      };
    });
  };

  const handleAutoTidyLayout = () => {
    recordHistorySnapshot(project.rooms);
    setProject((prev) => {
      const current = prev.rooms[0];
      if (!current) return prev;
      const selectedIdx = prev.generatedPlans.findIndex(
        (p) => p.id === prev.selectedPlanId,
      );
      const archetypes: LayoutArchetype[] = [
        'focal_wall',
        'daylight_oriented',
        'zoned_circulation',
      ];
      const archetype = archetypes[selectedIdx >= 0 ? selectedIdx : 0] ?? 'focal_wall';
      const tidied: Room = {
        ...current,
        furniture: composeArchitecturalLayout({
          rawItems: current.furniture,
          room: current,
          roomType: prev.lifestyle.roomType,
          archetype,
          lifestyle: prev.lifestyle,
        }),
      };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        rooms: [tidied, ...prev.rooms.slice(1)],
      };
    });
  };

  const handleGenerateSpacePlans = async () => {
    if (!activeRoom || isGeneratingPlans) return;
    setIsGeneratingPlans(true);
    setGenerationError(null);

    try {
      const sendRequest = () =>
        fetch('/api/space/generate-plans', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            room: activeRoom,
            lifestyle: project.lifestyle,
          }),
        });

      let res = await sendRequest();
      let rawText = await res.text();

      if (
        rawText.trimStart().startsWith('<') ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        res = await sendRequest();
        rawText = await res.text();
      }

      let payload: { plans?: SpacePlanOption[]; error?: string } | null = null;
      try {
        payload = rawText
          ? (JSON.parse(rawText) as { plans?: SpacePlanOption[]; error?: string })
          : null;
      } catch {
        payload = null;
      }

      if (!payload) {
        throw new Error(
          `Space plan service returned an unexpected response (HTTP ${res.status}). Please try again.`,
        );
      }

      if (!res.ok) {
        throw new Error(payload.error || 'Could not generate space plans.');
      }

      if (!Array.isArray(payload.plans) || payload.plans.length === 0) {
        throw new Error('No space plan options were returned. Please try again.');
      }

      const generated = payload.plans;
      const firstPlan = generated[0];

      setSelectedFurnitureId(null);
      setProject((prev) => {
        const currentRoom = prev.rooms[0];
        if (!currentRoom) return prev;
        const updatedRoom: Room = {
          ...currentRoom,
          name: prev.lifestyle.roomType || currentRoom.name,
          furniture: firstPlan.furniture.map((item) =>
            clampFurnitureToRoom({ ...item }, currentRoom),
          ),
        };
        return {
          ...prev,
          activeStep: 'plan2d',
          updatedAt: new Date().toISOString(),
          generatedPlans: generated,
          selectedPlanId: firstPlan.id,
          rooms: [updatedRoom, ...prev.rooms.slice(1)],
        };
      });
    } catch (err) {
      setGenerationError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while generating space plans.',
      );
    } finally {
      setIsGeneratingPlans(false);
    }
  };

  const handleMoveFurniture = (
    id: string,
    xMm: number,
    yMm: number,
    options?: { recordHistory?: boolean; allowOutOfBounds?: boolean },
  ) => {
    updateActiveRoom(
      (room) => ({
        ...room,
        furniture: room.furniture.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, xMm: toIntMm(xMm), yMm: toIntMm(yMm) };
          return options?.allowOutOfBounds ? next : clampFurnitureToRoom(next, room);
        }),
      }),
      { recordHistory: options?.recordHistory ?? false },
    );
  };

  const handleResizeFurniture = (
    id: string,
    widthMm: number,
    depthMm: number,
    xMm: number,
    yMm: number,
  ) => {
    updateActiveRoom((room) => ({
      ...room,
      furniture: room.furniture.map((item) =>
        item.id === id
          ? {
              ...item,
              widthMm: Math.min(4000, Math.max(200, toIntMm(widthMm))),
              depthMm: Math.min(4000, Math.max(200, toIntMm(depthMm))),
              xMm: toIntMm(xMm),
              yMm: toIntMm(yMm),
            }
          : item,
      ),
    }));
  };

  const handleUpdateFurniture = (id: string, patch: Partial<FurnitureItem>) => {
    updateActiveRoom(
      (room) => ({
        ...room,
        furniture: room.furniture.map((item) => {
          if (item.id !== id) return item;
          const prevFoot = getFurnitureFootprintMm(item);
          const nextWidthMm =
            patch.widthMm !== undefined
              ? Math.min(4000, Math.max(200, toIntMm(patch.widthMm)))
              : item.widthMm;
          const nextDepthMm =
            patch.depthMm !== undefined
              ? Math.min(4000, Math.max(200, toIntMm(patch.depthMm)))
              : item.depthMm;
          const nextHeightMm =
            patch.heightMm !== undefined
              ? Math.min(2600, Math.max(10, toIntMm(patch.heightMm)))
              : item.heightMm;
          const nextRot =
            patch.rotationDeg !== undefined
              ? (((Math.round(patch.rotationDeg / 90) * 90) % 360) + 360) % 360
              : item.rotationDeg;

          // Keep item centre anchored when rotating by 90° so pieces pivot smoothly in place
          let nextXMm = patch.xMm !== undefined ? toIntMm(patch.xMm) : item.xMm;
          let nextYMm = patch.yMm !== undefined ? toIntMm(patch.yMm) : item.yMm;
          if (patch.rotationDeg !== undefined && patch.xMm === undefined && patch.yMm === undefined) {
            const swapped = nextRot === 90 || nextRot === 270;
            const effW = swapped ? nextDepthMm : nextWidthMm;
            const effD = swapped ? nextWidthMm : nextDepthMm;
            nextXMm = snapMm(prevFoot.centreXMm - effW / 2, 50);
            nextYMm = snapMm(prevFoot.centreYMm - effD / 2, 50);
          }

          const merged: FurnitureItem = {
            ...item,
            ...patch,
            widthMm: nextWidthMm,
            depthMm: nextDepthMm,
            heightMm: nextHeightMm,
            rotationDeg: nextRot,
            xMm: nextXMm,
            yMm: nextYMm,
          };

          // Clamp cleanly on rotation so pivoting near a wall stays inside;
          // preserve raw coordinates on manual dimension resize so out-of-bounds checks highlight in red
          return patch.rotationDeg !== undefined
            ? clampFurnitureToRoom(merged, room)
            : merged;
        }),
      }),
      { recordHistory: true },
    );
  };

  const handleDuplicateFurniture = (id: string) => {
    if (!activeRoom) return;
    const source = activeRoom.furniture.find((item) => item.id === id);
    if (!source) return;
    const newId = `furn-${source.category}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const cloneRaw: FurnitureItem = {
      ...source,
      id: newId,
      name: source.name.endsWith('Copy') ? source.name : `${source.name} Copy`,
      xMm: snapMm(source.xMm + 150, 50),
      yMm: snapMm(source.yMm + 150, 50),
    };
    const placedClone = clampFurnitureToRoom(cloneRaw, activeRoom);
    updateActiveRoom(
      (room) => ({
        ...room,
        furniture: [...room.furniture, placedClone],
      }),
      { recordHistory: true },
    );
    setSelectedFurnitureId(newId);
  };

  const handleAddFurniture = (category: FurnitureCategory) => {
    if (!activeRoom) return;
    const item = createFurnitureFromCatalogue(category, activeRoom);
    updateActiveRoom(
      (room) => ({
        ...room,
        furniture: [...room.furniture, clampFurnitureToRoom(item, room)],
      }),
      { recordHistory: true },
    );
    setSelectedFurnitureId(item.id);
  };

  const handleDeleteFurniture = (id: string) => {
    updateActiveRoom(
      (room) => ({
        ...room,
        furniture: room.furniture.filter((item) => item.id !== id),
      }),
      { recordHistory: true },
    );
    if (selectedFurnitureId === id) {
      setSelectedFurnitureId(null);
    }
  };

  const handleAddOpening = (type: 'door' | 'window') => {
    updateActiveRoom((room) => {
      const next: RoomOpening =
        type === 'door'
          ? {
              id: `opening-door-${Date.now()}`,
              type: 'door',
              label: `Door ${room.openings.filter((o) => o.type === 'door').length + 1}`,
              wallSide: 'west',
              offsetFromStartMm: 400,
              widthMm: 860,
              heightMm: 2050,
              sillHeightMm: 0,
              swingDirection: 'inward-right',
            }
          : {
              id: `opening-window-${Date.now()}`,
              type: 'window',
              label: `Window ${room.openings.filter((o) => o.type === 'window').length + 1}`,
              wallSide: 'east',
              offsetFromStartMm: 800,
              widthMm: 1500,
              heightMm: 1400,
              sillHeightMm: 850,
            };

      return {
        ...room,
        openings: [...room.openings, clampOpeningToRoom(next, room)],
      };
    });
  };

  const handleUpdateOpening = (id: string, patch: Partial<RoomOpening>) => {
    updateActiveRoom((room) => ({
      ...room,
      openings: room.openings.map((op) =>
        op.id === id ? clampOpeningToRoom({ ...op, ...patch }, room) : op,
      ),
    }));
  };

  const handleDeleteOpening = (id: string) => {
    updateActiveRoom((room) => ({
      ...room,
      openings: room.openings.filter((op) => op.id !== id),
    }));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] text-[#111827]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E4E7EC] bg-white">
        <div className="mx-auto flex h-[60px] max-w-[1440px] items-center justify-between gap-8 px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveStep('capture')}
            className="font-display text-base font-medium tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            <span className="font-bold text-[#2563EB]">Ai</span>teiler Plan
          </button>

          {/* Zone 2: 5-step single-line architectural wizard navigation */}
          <nav
            aria-label="Space planner steps"
            className="flex items-center gap-1 overflow-x-auto sm:gap-5"
          >
            {WIZARD_STEPS.map((step) => {
              const active = project.activeStep === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveStep(step.id)}
                  aria-current={active ? 'step' : undefined}
                  className={`relative flex h-[60px] items-center gap-1.5 px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#1E3A5F]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    {step.index}.
                  </span>
                  <span>{step.label}</span>
                  {active && (
                    <span
                      className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#1E3A5F]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <button
            type="button"
            onClick={() => setActiveStep('export')}
            className="rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#162C49] whitespace-nowrap shrink-0"
          >
            Export Plan
          </button>
        </div>
      </header>

      {/* Active Wizard Step Canvas */}
      <main className="flex-1">
        {project.activeStep === 'capture' && (
          <CaptureSpaceStep
            rooms={project.rooms}
            scaleCalibration={project.scaleCalibration}
            selectedFurnitureId={selectedFurnitureId}
            onSelectFurniture={setSelectedFurnitureId}
            onLoadSampleLivingRoom={handleLoadSampleLivingRoom}
            onStartBlankRoom={handleStartBlankRoom}
            onApplyExtractedSpace={handleApplyExtractedSpace}
            onApplyScaleWidth={handleApplyScaleWidth}
            onUpdateRoomDimensions={handleUpdateRoomDimensions}
            onUpdateCalibration={handleUpdateCalibration}
            onNextStep={() => setActiveStep('lifestyle')}
          />
        )}

        {project.activeStep === 'lifestyle' && activeRoom && (
          <LifestyleIntakeStep
            room={activeRoom}
            lifestyle={project.lifestyle}
            isGeneratingPlans={isGeneratingPlans}
            generationError={generationError}
            hasGeneratedPlans={project.generatedPlans.length > 0}
            onUpdateLifestyle={handleUpdateLifestyle}
            onGenerateSpacePlans={handleGenerateSpacePlans}
            onPrevStep={() => setActiveStep('capture')}
            onNextStep={() => setActiveStep('plan2d')}
          />
        )}

        {project.activeStep === 'plan2d' && (
          <SpacePlan2DStep
            rooms={project.rooms}
            lifestyle={project.lifestyle}
            generatedPlans={project.generatedPlans}
            selectedPlanId={project.selectedPlanId}
            isGeneratingPlans={isGeneratingPlans}
            generationError={generationError}
            selectedFurnitureId={selectedFurnitureId}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onBeginInteraction={handleBeginInteraction}
            onSelectPlanOption={handleSelectPlanOption}
            onGenerateSpacePlans={handleGenerateSpacePlans}
            onAutoTidyLayout={handleAutoTidyLayout}
            onSelectFurniture={setSelectedFurnitureId}
            onMoveFurniture={handleMoveFurniture}
            onResizeFurniture={handleResizeFurniture}
            onUpdateFurniture={handleUpdateFurniture}
            onDuplicateFurniture={handleDuplicateFurniture}
            onAddFurniture={handleAddFurniture}
            onDeleteFurniture={handleDeleteFurniture}
            onAddOpening={handleAddOpening}
            onUpdateOpening={handleUpdateOpening}
            onDeleteOpening={handleDeleteOpening}
            onPrevStep={() => setActiveStep('lifestyle')}
            onNextStep={() => setActiveStep('visualiser3d')}
          />
        )}

        {project.activeStep === 'visualiser3d' && (
          <Visualiser3DStep
            rooms={project.rooms}
            selectedFurnitureId={selectedFurnitureId}
            styledRenders={styledRenders}
            soundtrack={roomSoundtrack}
            walkthrough={designWalkthrough}
            onSelectFurniture={setSelectedFurnitureId}
            onUpdateFurniture={handleUpdateFurniture}
            onAddStyledRender={(render) =>
              setStyledRenders((prev) => [render, ...prev])
            }
            onToggleFavouriteRender={(id) =>
              setStyledRenders((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? { ...item, isFavourite: !item.isFavourite }
                    : item,
                ),
              )
            }
            onDeleteStyledRender={(id) =>
              setStyledRenders((prev) => prev.filter((item) => item.id !== id))
            }
            onSetSoundtrack={setRoomSoundtrack}
            onSetWalkthrough={setDesignWalkthrough}
            onPrevStep={() => setActiveStep('plan2d')}
            onNextStep={() => setActiveStep('export')}
          />
        )}

        {project.activeStep === 'export' && (
          <ExportStep
            project={project}
            styledRenders={styledRenders}
            soundtrack={roomSoundtrack}
            walkthrough={designWalkthrough}
            animatedClips={animatedClips}
            onToggleFavouriteRender={(id) =>
              setStyledRenders((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? { ...item, isFavourite: !item.isFavourite }
                    : item,
                ),
              )
            }
            onAddAnimatedClip={(clip) =>
              setAnimatedClips((prev) => [clip, ...prev])
            }
            onPrevStep={() => setActiveStep('visualiser3d')}
          />
        )}
      </main>
    </div>
  );
}
