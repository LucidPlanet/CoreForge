import React, { useEffect, useRef, useState } from 'react';
import { User, X } from 'lucide-react';
import { MAX_PLAYER_NAME_LENGTH } from '@/src/utils/preferencesStorage';

interface PlayerNameModalProps {
  isOpen: boolean;
  initialName: string;
  title?: string;
  description?: string;
  submitLabel?: string;
  allowClear?: boolean;
  onClose: () => void;
  onConfirm: (cleanName: string) => void;
}

export const PlayerNameModal: React.FC<PlayerNameModalProps> = ({
  isOpen,
  initialName,
  title = 'Player Name',
  description = 'Choose your display name shown in the top bar, match logs, and online rooms.',
  submitLabel = 'Save Name',
  allowClear = false,
  onClose,
  onConfirm,
}) => {
  const [draft, setDraft] = useState(initialName);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDraft(initialName);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(id);
  }, [initialName, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const trimmed = draft.trim().slice(0, MAX_PLAYER_NAME_LENGTH);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onConfirm(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-name-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#1f4b66] bg-[#072030] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-400/35 bg-sky-500/15 text-sky-300 shrink-0">
              <User className="h-4 w-4" />
            </div>
            <div>
              <h2 id="player-name-modal-title" className="text-base font-bold text-white">
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-sky-200/75">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-sky-200/70 transition-colors hover:bg-[#0c2d42] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4">
          <label
            htmlFor="player-name-modal-input"
            className="block text-xs font-semibold text-sky-200/90"
          >
            Your Name
          </label>
          <input
            ref={inputRef}
            id="player-name-modal-input"
            type="text"
            maxLength={MAX_PLAYER_NAME_LENGTH}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Enter your player name..."
            className="mt-1.5 w-full rounded-lg border border-[#1f4b66] bg-[#041520] px-3.5 py-2.5 text-sm font-medium text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
          />
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-sky-200/60 tabular-nums">
            <span>You can update this anytime in Preferences.</span>
            <span>
              {draft.length}/{MAX_PLAYER_NAME_LENGTH}
            </span>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {allowClear && initialName.trim() && (
              <button
                type="button"
                onClick={() => onConfirm('')}
                className="mr-auto rounded-lg border border-[#1f4b66] px-3 py-2 text-xs font-semibold text-sky-200/80 transition-colors hover:border-rose-400/50 hover:text-rose-200 whitespace-nowrap"
              >
                Clear Name
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#1f4b66] bg-[#041520] px-4 py-2 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!trimmed}
              className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
