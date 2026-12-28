import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, RotateCcw } from 'lucide-react';

export type AdditionalModeKind = 'solo' | 'cpu' | 'online';

export interface AdditionalModeAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}

export interface AdditionalModeEntry {
  id: string;
  title: string;
  description: string;
  details?: string;
  kind: AdditionalModeKind;
  kinds?: AdditionalModeKind[];
  metaLabel: string;
  completed?: boolean;
  actionLabel?: string;
  onLaunch?: () => void;
  actions?: AdditionalModeAction[];
  backgroundImage?: string;
  backgroundPositionClass?: string;
  backgroundScaleClass?: string;
}

interface AdditionalModesViewProps {
  modes: AdditionalModeEntry[];
}

const KIND_LABELS: Record<'all' | AdditionalModeKind, string> = {
  all: 'All Modes',
  solo: 'Solo',
  cpu: 'CPU',
  online: 'Online',
};

export const AdditionalModesView: React.FC<AdditionalModesViewProps> = ({ modes }) => {
  const [selectedKind, setSelectedKind] = useState<'all' | AdditionalModeKind>('all');

  const availableKinds = useMemo(() => {
    const kinds = new Set<AdditionalModeKind>();
    for (const mode of modes) {
      for (const k of mode.kinds ?? [mode.kind]) {
        kinds.add(k);
      }
    }
    return kinds;
  }, [modes]);

  const showFilterTabs = availableKinds.size > 1;

  const filteredModes = useMemo(() => {
    if (!showFilterTabs || selectedKind === 'all') return modes;
    return modes.filter((mode) => (mode.kinds ?? [mode.kind]).includes(selectedKind));
  }, [modes, selectedKind, showFilterTabs]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Other Modes
          </h1>
          <p className="text-sm sm:text-[15px] leading-relaxed text-slate-300">
            Additional gamemodes, solo challenges, and rulesets.
          </p>
        </div>

        {showFilterTabs && (
          <div
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#14394f] bg-[#041520] p-1"
            role="tablist"
            aria-label="Filter other modes"
          >
            {(['all', 'solo', 'cpu', 'online'] as const)
              .filter((k) => k === 'all' || availableKinds.has(k))
              .map((kind) => {
                const isActive = selectedKind === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setSelectedKind(kind)}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/80 hover:text-white'
                    }`}
                  >
                    {KIND_LABELS[kind]}
                  </button>
                );
              })}
          </div>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {filteredModes.map((mode) => (
          <article
            key={mode.id}
            className="group relative flex h-full flex-col justify-between gap-6 overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-6 transition-colors hover:border-sky-500/50"
          >
            {mode.backgroundImage && (
              <>
                <img
                  src={mode.backgroundImage}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className={`pointer-events-none absolute inset-0 h-full w-full select-none object-cover ${
                    mode.backgroundPositionClass ?? 'object-center'
                  } ${
                    mode.backgroundScaleClass ??
                    'scale-[1.03] group-hover:scale-[1.08]'
                  } opacity-28 transition-all duration-300 group-hover:opacity-38`}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
                />
              </>
            )}

            <div className="relative z-10 space-y-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-sky-100/75 tabular-nums drop-shadow-sm">
                <span>{mode.metaLabel}</span>
                {mode.completed && (
                  <>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Completed
                    </span>
                  </>
                )}
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-bold tracking-tight text-white drop-shadow-sm">
                  {mode.title}
                </h2>
                <p className="text-sm leading-relaxed text-sky-100/85 drop-shadow-sm">
                  {mode.description}
                </p>
              </div>

              {mode.details && (
                <p className="text-xs leading-relaxed text-sky-100/70 drop-shadow-sm">
                  {mode.details}
                </p>
              )}
            </div>

            <div className="relative z-10 flex flex-wrap items-center justify-start gap-2.5 pt-1">
              {mode.actions && mode.actions.length > 0 ? (
                mode.actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className={`inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#072030] ${
                      action.variant === 'secondary'
                        ? 'border border-sky-400/50 bg-[#041520]/85 text-sky-100 hover:border-sky-300 hover:bg-[#0b2a3f] hover:text-white'
                        : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                    }`}
                  >
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{action.label}</span>
                  </button>
                ))
              ) : (
                mode.onLaunch && (
                  <button
                    type="button"
                    onClick={mode.onLaunch}
                    className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#072030]"
                  >
                    {mode.completed ? (
                      <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{mode.actionLabel}</span>
                  </button>
                )
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
