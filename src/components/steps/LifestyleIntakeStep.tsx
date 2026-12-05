import React from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import {
  HOUSEHOLD_MODES,
  LIFESTYLE_HABITS,
  ROOM_TYPE_OPTIONS,
} from '../../data/sampleRoom';
import type {
  LifestyleHabit,
  LifestyleIntake,
  Room,
} from '../../types/space';
import { formatMm, getRoomAreaSqM } from '../../utils/geometry';
import { FloorPlan2D } from '../FloorPlan2D';

interface LifestyleIntakeStepProps {
  room: Room;
  lifestyle: LifestyleIntake;
  isGeneratingPlans: boolean;
  generationError: string | null;
  hasGeneratedPlans: boolean;
  onUpdateLifestyle: (patch: Partial<LifestyleIntake>) => void;
  onGenerateSpacePlans: () => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const LifestyleIntakeStep: React.FC<LifestyleIntakeStepProps> = ({
  room,
  lifestyle,
  isGeneratingPlans,
  generationError,
  hasGeneratedPlans,
  onUpdateLifestyle,
  onGenerateSpacePlans,
  onPrevStep,
  onNextStep,
}) => {
  const toggleHabit = (habit: LifestyleHabit) => {
    const exists = lifestyle.habits.includes(habit);
    const next = exists
      ? lifestyle.habits.filter((h) => h !== habit)
      : [...lifestyle.habits, habit];
    onUpdateLifestyle({ habits: next });
  };

  const doorCount = room.openings.filter((o) => o.type === 'door').length;
  const windowCount = room.openings.filter((o) => o.type === 'window').length;

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12">
      {/* Fast Lifestyle Intake Form */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 lg:col-span-7">
        <div className="border-b border-[#F2F4F7] pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
            Lifestyle Intake
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4B5563]">
            Tell us who uses this space and what matters most day to day. We will generate 3
            distinct black-and-white architectural 2D layouts tailored to your room dimensions and
            door swings.
          </p>
        </div>

        <div className="mt-6 space-y-6">
          {/* Household mode selector */}
          <div>
            <span className="block text-xs font-semibold text-[#111827]">
              Household Mode
            </span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {HOUSEHOLD_MODES.map((mode) => {
                const active = lifestyle.householdMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateLifestyle({ householdMode: mode })}
                    aria-pressed={active}
                    className={`rounded-md border px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                        : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Room type selector */}
          <div>
            <span className="block text-xs font-semibold text-[#111827]">
              Room Type
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ROOM_TYPE_OPTIONS.map((typeOption) => {
                const active = lifestyle.roomType === typeOption;
                return (
                  <button
                    key={typeOption}
                    type="button"
                    onClick={() => onUpdateLifestyle({ roomType: typeOption })}
                    aria-pressed={active}
                    className={`rounded-md border px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                        : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {typeOption}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick-select habit buttons */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[#111827]">
                Everyday Habits & Priorities
              </span>
              <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                {lifestyle.habits.length} selected
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {LIFESTYLE_HABITS.map((habit) => {
                const selected = lifestyle.habits.includes(habit);
                return (
                  <button
                    key={habit}
                    type="button"
                    onClick={() => toggleHabit(habit)}
                    aria-pressed={selected}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? 'border-[#1E3A5F] bg-[#EEF3F8] text-[#1E3A5F]'
                        : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span>{habit}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Free-text wishlist & must-have notes */}
          <div>
            <label
              htmlFor="wishlist-notes"
              className="block text-xs font-semibold text-[#111827]"
            >
              Wishlist & Must-Have Notes
            </label>
            <textarea
              id="wishlist-notes"
              rows={4}
              maxLength={600}
              value={lifestyle.wishlistNotes}
              onChange={(e) => onUpdateLifestyle({ wishlistNotes: e.target.value })}
              placeholder="e.g. Must fit a 2200 mm sofa facing away from window glare, keep a clear desk spot near daylight, and preserve a wide walkway from the hallway door."
              className="mt-2 w-full rounded-md border border-[#D0D5DD] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#98A2B3] focus:border-[#1E3A5F] focus:outline-none"
            />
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
        </div>

        {/* Footer Actions */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#F2F4F7] pt-5">
          <button
            type="button"
            onClick={onPrevStep}
            className="rounded-md border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
          >
            Back to Capture Space
          </button>

          <div className="flex items-center gap-2.5">
            {hasGeneratedPlans && (
              <button
                type="button"
                onClick={onNextStep}
                className="rounded-md border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] whitespace-nowrap"
              >
                View Current Plans
              </button>
            )}
            <button
              type="button"
              disabled={isGeneratingPlans}
              onClick={onGenerateSpacePlans}
              className="inline-flex items-center gap-2 rounded-md bg-[#1E3A5F] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#162C49] disabled:cursor-not-allowed disabled:bg-[#94A3B8] whitespace-nowrap"
            >
              {isGeneratingPlans ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>Generating 3 Space Plans…</span>
                </>
              ) : (
                <span>Generate 3 Space Plans</span>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Right column: Room geometry brief passed to Gemini */}
      <aside className="flex flex-col gap-5 lg:col-span-5">
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">
            Room Geometry for Planning
          </h2>
          <dl className="mt-3 divide-y divide-[#F2F4F7] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#667085]">Captured Envelope</dt>
              <dd className="font-mono text-[#111827] tabular-nums">
                {formatMm(room.widthMm)} × {formatMm(room.depthMm)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#667085]">Ceiling Height</dt>
              <dd className="font-mono text-[#111827] tabular-nums">
                {formatMm(room.ceilingHeightMm)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#667085]">Floor Area</dt>
              <dd className="font-mono text-[#111827] tabular-nums">
                {getRoomAreaSqM(room).toFixed(2)} m²
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#667085]">Fixed Openings</dt>
              <dd className="font-medium text-[#111827] tabular-nums">
                {doorCount} {doorCount === 1 ? 'door' : 'doors'} · {windowCount}{' '}
                {windowCount === 1 ? 'window' : 'windows'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#667085]">Brief Target</dt>
              <dd className="font-medium text-[#111827]">
                {lifestyle.householdMode} · {lifestyle.roomType}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
          <div className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-2.5">
            <span className="text-xs font-semibold text-[#111827]">
              Architectural Shell Reference
            </span>
            <span className="font-mono text-[11px] text-[#667085]">
              Origin (0, 0) mm
            </span>
          </div>
          <div className="min-h-[300px] flex-1 p-3">
            <FloorPlan2D
              room={room}
              selectedFurnitureId={null}
              showDimensions
              showGrid={false}
              compact
              monochrome
            />
          </div>
        </div>
      </aside>
    </div>
  );
};
