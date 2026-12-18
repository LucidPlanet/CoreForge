import React, { useEffect } from 'react';
import { Flag, X } from 'lucide-react';

interface LeaveMatchConfirmModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const LeaveMatchConfirmModal: React.FC<LeaveMatchConfirmModalProps> = ({
  isOpen,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-match-modal-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-[#1f4b66] bg-[#072030] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300">
              <Flag className="h-4 w-4" />
            </div>
            <div>
              <h2 id="leave-match-modal-title" className="text-base font-bold text-white">
                Leave Match?
              </h2>
              <p className="mt-0.5 text-xs text-sky-200/80">
                You will forfeit the game.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded-lg p-1 text-sky-200/70 transition-colors hover:bg-[#0c2d42] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#1f4b66] bg-[#041520] px-4 py-2 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
          >
            Stay in Match
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-rose-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-400 whitespace-nowrap"
          >
            Leave Match
          </button>
        </div>
      </div>
    </div>
  );
};
