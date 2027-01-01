import React, { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CheckCircle2, Info, RotateCcw } from 'lucide-react';

export type DialogueMode = 'acknowledge' | 'instruction';
export type DialogueTone = 'default' | 'hint' | 'success';

export interface InGameDialogue {
  id: string;
  speaker: string;
  contextLabel?: string;
  text: string;
  mode: DialogueMode;
  tone?: DialogueTone;
  continueLabel?: string;
  instructionCue?: string;
}

export interface DialogueBannerProps {
  dialogue: InGameDialogue | null;
  onContinue: () => void;
  offsetTop?: boolean;
  className?: string;
}

const CoreEmblem: React.FC<{ tone: DialogueTone }> = ({ tone }) => {
  const strokeClass =
    tone === 'hint'
      ? 'stroke-amber-300'
      : tone === 'success'
        ? 'stroke-emerald-300'
        : 'stroke-sky-300';
  const fillClass =
    tone === 'hint'
      ? 'fill-amber-400/20'
      : tone === 'success'
        ? 'fill-emerald-400/20'
        : 'fill-sky-400/20';

  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0"
      aria-hidden="true"
      fill="none"
    >
      <polygon
        points="12,2.5 21.5,12 12,21.5 2.5,12"
        className={`${strokeClass} ${fillClass}`}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <polygon
        points="12,7 17,12 12,17 7,12"
        className={strokeClass}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const DialogueBanner: React.FC<DialogueBannerProps> = ({
  dialogue,
  onContinue,
  offsetTop = false,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!dialogue || dialogue.mode !== 'acknowledge') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.tagName === 'BUTTON' ||
          target.tagName === 'A')
      ) {
        return;
      }
      event.preventDefault();
      onContinue();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dialogue, onContinue]);

  const tone: DialogueTone = dialogue?.tone ?? 'default';

  const borderClass =
    tone === 'hint'
      ? 'border-amber-400/55 shadow-[0_14px_40px_rgba(0,0,0,0.72)]'
      : tone === 'success'
        ? 'border-emerald-400/55 shadow-[0_14px_40px_rgba(0,0,0,0.72)]'
        : 'border-sky-400/45 shadow-[0_14px_40px_rgba(0,0,0,0.72)]';

  const speakerColorClass =
    tone === 'hint'
      ? 'text-amber-300'
      : tone === 'success'
        ? 'text-emerald-300'
        : 'text-sky-300';

  const buttonClass =
    tone === 'hint'
      ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 focus-visible:ring-amber-300'
      : tone === 'success'
        ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300 focus-visible:ring-emerald-300'
        : 'bg-sky-500 text-slate-950 hover:bg-sky-400 focus-visible:ring-sky-300';

  const toneLabel =
    tone === 'hint' ? 'Try again' : tone === 'success' ? 'Complete' : null;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-40 flex justify-center px-3 sm:px-4 ${
        offsetTop ? 'top-44 sm:top-56' : 'top-14 sm:top-[4.25rem]'
      } ${className}`}
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {dialogue && (
          <motion.div
            key={dialogue.id}
            role="status"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -10, scale: 0.98 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -8, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0.12 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={`pointer-events-auto w-full max-w-xl rounded-2xl border bg-[#061c2a]/95 px-4 py-3 sm:px-5 sm:py-3.5 backdrop-blur-md ${borderClass}`}
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <CoreEmblem tone={tone} />
                  <span className={`font-semibold tracking-wide ${speakerColorClass}`}>
                    {dialogue.speaker}
                  </span>
                  {toneLabel && (
                    <>
                      <span className="text-slate-500" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${speakerColorClass}`}
                      >
                        {tone === 'hint' ? (
                          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        {toneLabel}
                      </span>
                    </>
                  )}
                  {dialogue.contextLabel && (
                    <>
                      <span className="text-slate-500" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-slate-300 tabular-nums">
                        {dialogue.contextLabel}
                      </span>
                    </>
                  )}
                </div>

                <p className="text-sm sm:text-[15px] leading-relaxed text-slate-100">
                  {dialogue.text}
                </p>

                {dialogue.mode === 'instruction' && dialogue.instructionCue && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300/90">
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{dialogue.instructionCue}</span>
                  </p>
                )}
              </div>

              {dialogue.mode === 'acknowledge' && (
                <div className="flex shrink-0 items-center justify-end sm:self-center">
                  <button
                    type="button"
                    data-gamepad-continue="true"
                    onClick={onContinue}
                    className={`inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#061c2a] ${buttonClass}`}
                  >
                    <span>{dialogue.continueLabel ?? 'Continue'}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
