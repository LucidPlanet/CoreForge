import React from 'react';
import { Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  CUSTOM_RULE_BOUNDS,
  CustomMatchRules,
  DEFAULT_CUSTOM_RULES,
  countModifiedCustomRules,
  formatCustomRulesItems,
  getHandDiscardTarget,
} from '@/src/engine/customRules';

interface NumericStepperProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  helper?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  onDisabledToggle?: {
    isDisabled: boolean;
    disabledLabel: string;
    toggleLabel: string;
    onToggle: () => void;
  };
}

const RuleStepperCard: React.FC<NumericStepperProps> = ({
  id,
  label,
  value,
  min,
  max,
  defaultValue,
  helper,
  onChange,
  onDisabledToggle,
}) => {
  const isDisabled = onDisabledToggle?.isDisabled ?? false;
  const isModified = isDisabled ? true : value !== defaultValue;

  const clampAndSet = (next: number) => {
    if (!Number.isFinite(next)) return;
    onChange(Math.max(min, Math.min(max, Math.round(next))));
  };

  return (
    <div
      className={`flex flex-col justify-between gap-2.5 rounded-lg border px-3.5 py-3 transition-colors ${
        isModified
          ? 'border-sky-400/55 bg-[#051a28]'
          : 'border-[#14394f] bg-[#041520]/80'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <label
            htmlFor={id}
            className="block text-xs font-semibold text-white leading-tight"
          >
            {label}
          </label>
          {helper && (
            <p className="mt-0.5 text-[11px] text-sky-200/60 leading-tight">{helper}</p>
          )}
        </div>

        {onDisabledToggle && (
          <button
            type="button"
            role="switch"
            aria-checked={isDisabled}
            aria-label={onDisabledToggle.toggleLabel}
            onClick={onDisabledToggle.onToggle}
            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors whitespace-nowrap ${
              isDisabled
                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                : 'border-[#1f4b66] bg-[#072030] text-sky-200/70 hover:text-white'
            }`}
          >
            {onDisabledToggle.toggleLabel}
          </button>
        )}
      </div>

      {isDisabled ? (
        <div className="flex h-8 items-center justify-center rounded-md border border-dashed border-sky-400/35 bg-sky-500/10 font-mono text-xs font-bold text-sky-200">
          {onDisabledToggle?.disabledLabel}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-1 rounded-md border border-[#1f4b66] bg-[#072030] p-0.5">
          <button
            type="button"
            disabled={value <= min}
            onClick={() => clampAndSet(value - 1)}
            aria-label={`Decrease ${label}`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-sky-200 transition-colors hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={value}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') return;
              clampAndSet(Number(raw));
            }}
            onBlur={(e) => {
              if (e.target.value === '') clampAndSet(defaultValue);
            }}
            className="w-full min-w-0 bg-transparent text-center font-mono text-sm font-bold text-white tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <button
            type="button"
            disabled={value >= max}
            onClick={() => clampAndSet(value + 1)}
            aria-label={`Increase ${label}`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-sky-200 transition-colors hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

interface CustomRulesPanelProps {
  rules: CustomMatchRules;
  onChange: (next: CustomMatchRules) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export const CustomRulesPanel: React.FC<CustomRulesPanelProps> = ({
  rules,
  onChange,
  title = 'Custom Rules',
  subtitle = 'Changes apply to both players. Custom matches cannot be sent to Discord.',
  compact = false,
}) => {
  const modifiedCount = countModifiedCustomRules(rules);

  const patch = (partial: Partial<CustomMatchRules>) => {
    const next: CustomMatchRules = { ...rules, ...partial };
    // Keep startingEnergy display intuitive when lowering energy cap
    if (
      partial.energyCap !== undefined &&
      partial.energyCap !== null &&
      next.startingEnergy > partial.energyCap
    ) {
      next.startingEnergy = partial.energyCap;
    }
    onChange(next);
  };

  return (
    <section className="rounded-xl border border-[#14394f] bg-[#072030] p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-bold text-white">{title}</h2>
          </div>
          {subtitle && (
            <p className="mt-0.5 text-xs text-sky-200/65">{subtitle}</p>
          )}
        </div>

        <button
          type="button"
          disabled={modifiedCount === 0}
          onClick={() => onChange({ ...DEFAULT_CUSTOM_RULES })}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Reset Defaults
        </button>
      </div>

      <div
        className={`grid grid-cols-1 gap-3 ${
          compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        <RuleStepperCard
          id="rule-start-health"
          label="Starting Core Health"
          value={rules.startingCoreHealth}
          min={CUSTOM_RULE_BOUNDS.startingCoreHealth.min}
          max={CUSTOM_RULE_BOUNDS.startingCoreHealth.max}
          defaultValue={DEFAULT_CUSTOM_RULES.startingCoreHealth}
          helper={`Standard: ${DEFAULT_CUSTOM_RULES.startingCoreHealth}`}
          onChange={(v) => patch({ startingCoreHealth: v })}
        />

        <RuleStepperCard
          id="rule-start-energy"
          label="Starting Energy"
          value={rules.startingEnergy}
          min={CUSTOM_RULE_BOUNDS.startingEnergy.min}
          max={
            rules.energyCap !== null
              ? rules.energyCap
              : CUSTOM_RULE_BOUNDS.startingEnergy.max
          }
          defaultValue={DEFAULT_CUSTOM_RULES.startingEnergy}
          helper={
            rules.startingEnergy === 0
              ? 'Start empty (0)'
              : `Standard: ${DEFAULT_CUSTOM_RULES.startingEnergy}`
          }
          onChange={(v) => patch({ startingEnergy: v })}
        />

        <RuleStepperCard
          id="rule-energy-cap"
          label="Energy Cap"
          value={rules.energyCap ?? DEFAULT_CUSTOM_RULES.energyCap ?? 10}
          min={CUSTOM_RULE_BOUNDS.energyCap.min}
          max={CUSTOM_RULE_BOUNDS.energyCap.max}
          defaultValue={DEFAULT_CUSTOM_RULES.energyCap ?? 10}
          helper={
            rules.energyCap === null
              ? 'No maximum cap'
              : `Standard: ${DEFAULT_CUSTOM_RULES.energyCap}`
          }
          onChange={(v) => patch({ energyCap: v })}
          onDisabledToggle={{
            isDisabled: rules.energyCap === null,
            disabledLabel: 'Unlimited',
            toggleLabel: 'Unlimited',
            onToggle: () =>
              patch({
                energyCap:
                  rules.energyCap === null ? (DEFAULT_CUSTOM_RULES.energyCap ?? 10) : null,
              }),
          }}
        />

        <RuleStepperCard
          id="rule-base-energy"
          label="Base Energy / Turn"
          value={rules.baseEnergyPerTurn}
          min={CUSTOM_RULE_BOUNDS.baseEnergyPerTurn.min}
          max={CUSTOM_RULE_BOUNDS.baseEnergyPerTurn.max}
          defaultValue={DEFAULT_CUSTOM_RULES.baseEnergyPerTurn}
          helper={
            rules.baseEnergyPerTurn === 0
              ? 'Character generation only'
              : `Standard: +${DEFAULT_CUSTOM_RULES.baseEnergyPerTurn}`
          }
          onChange={(v) => patch({ baseEnergyPerTurn: v })}
        />

        <RuleStepperCard
          id="rule-opening-hand"
          label="Opening Hand Size"
          value={rules.openingHandSize}
          min={CUSTOM_RULE_BOUNDS.openingHandSize.min}
          max={CUSTOM_RULE_BOUNDS.openingHandSize.max}
          defaultValue={DEFAULT_CUSTOM_RULES.openingHandSize}
          helper={
            rules.openingHandSize === 0
              ? 'No opening cards drawn'
              : `Standard: ${DEFAULT_CUSTOM_RULES.openingHandSize}`
          }
          onChange={(v) => patch({ openingHandSize: v })}
        />

        <RuleStepperCard
          id="rule-draw-per-turn"
          label="Cards Drawn / Turn"
          value={rules.cardsDrawnPerTurn}
          min={CUSTOM_RULE_BOUNDS.cardsDrawnPerTurn.min}
          max={CUSTOM_RULE_BOUNDS.cardsDrawnPerTurn.max}
          defaultValue={DEFAULT_CUSTOM_RULES.cardsDrawnPerTurn}
          helper={
            rules.cardsDrawnPerTurn === 0
              ? 'Draw step disabled'
              : `Standard: ${DEFAULT_CUSTOM_RULES.cardsDrawnPerTurn}`
          }
          onChange={(v) => patch({ cardsDrawnPerTurn: v })}
        />

        <RuleStepperCard
          id="rule-hand-limit"
          label="Hand Size Limit"
          value={rules.handSizeLimit ?? DEFAULT_CUSTOM_RULES.handSizeLimit ?? 7}
          min={CUSTOM_RULE_BOUNDS.handSizeLimit.min}
          max={CUSTOM_RULE_BOUNDS.handSizeLimit.max}
          defaultValue={DEFAULT_CUSTOM_RULES.handSizeLimit ?? 7}
          helper={
            rules.handSizeLimit === null
              ? 'Hand limit disabled'
              : `Discard down to ${getHandDiscardTarget(rules.handSizeLimit)}`
          }
          onChange={(v) => patch({ handSizeLimit: v })}
          onDisabledToggle={{
            isDisabled: rules.handSizeLimit === null,
            disabledLabel: 'No Limit',
            toggleLabel: 'Off',
            onToggle: () =>
              patch({
                handSizeLimit:
                  rules.handSizeLimit === null
                    ? (DEFAULT_CUSTOM_RULES.handSizeLimit ?? 7)
                    : null,
              }),
          }}
        />

        <div
          className={`flex flex-col justify-between gap-2.5 rounded-lg border px-3.5 py-3 transition-colors ${
            rules.allowTurnOneCombat !== DEFAULT_CUSTOM_RULES.allowTurnOneCombat
              ? 'border-sky-400/55 bg-[#051a28]'
              : 'border-[#14394f] bg-[#041520]/80'
          }`}
        >
          <div>
            <div className="text-xs font-semibold text-white leading-tight">
              Combat on Turn 1
            </div>
            <p className="mt-0.5 text-[11px] text-sky-200/60 leading-tight">
              {rules.allowTurnOneCombat
                ? 'First player can attack'
                : 'Standard: skipped on Turn 1'}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={rules.allowTurnOneCombat}
            onClick={() => patch({ allowTurnOneCombat: !rules.allowTurnOneCombat })}
            className="flex h-8 w-full items-center justify-between rounded-md border border-[#1f4b66] bg-[#072030] px-2.5 text-xs font-bold transition-colors hover:border-sky-400/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <span className={rules.allowTurnOneCombat ? 'text-sky-300' : 'text-sky-200/70'}>
              {rules.allowTurnOneCombat ? 'Enabled' : 'Disabled'}
            </span>
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
                rules.allowTurnOneCombat
                  ? 'border-sky-400 bg-sky-500'
                  : 'border-[#255573] bg-[#041520]'
              }`}
            >
              <span
                className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white shadow transition-transform ${
                  rules.allowTurnOneCombat ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
};

export const CustomRulesSummaryCard: React.FC<{
  rules: CustomMatchRules;
  title?: string;
}> = ({ rules, title = 'Host Custom Rules' }) => {
  const items = formatCustomRulesItems(rules);

  return (
    <div className="rounded-lg border border-sky-500/35 bg-[#072030] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
          <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400 shrink-0" aria-hidden="true" />
          {title}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-2 min-w-0">
            <dt className="truncate text-sky-200/65">{item.label}</dt>
            <dd
              className={`font-mono font-bold tabular-nums shrink-0 ${
                item.modified ? 'text-sky-300' : 'text-white/90'
              }`}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
};
