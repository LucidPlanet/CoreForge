import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { APP_PREVIOUS_VERSIONS, APP_VERSION_NOTES } from '@/src/utils/appVersion';

interface VersionHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Version history"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-[#16425b] bg-[#082233] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-sky-300/80">Current version:</h3>
            <p className="mt-1 text-sm font-medium leading-snug text-white">
              {APP_VERSION_NOTES}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close version history"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 border-t border-[#14394f] pt-3.5">
          <h4 className="text-xs font-semibold text-sky-300/80">Previous versions:</h4>
          <ul className="mt-1.5 space-y-1.5 text-xs leading-snug text-sky-100/85">
            {APP_PREVIOUS_VERSIONS.map((entry) => (
              <li key={entry.version} className="tabular-nums">
                v{entry.version} - {entry.summary}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
