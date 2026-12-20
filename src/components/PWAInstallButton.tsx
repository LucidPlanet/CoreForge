import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install Core Forge app"
        title="Install Core Forge"
        className={
          compact
            ? 'inline-flex h-8 sm:h-auto items-center justify-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0'
            : 'inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0'
        }
      >
        <Download className={compact ? 'h-3.5 w-3.5 text-sky-400 shrink-0' : 'h-4 w-4 shrink-0'} />
        <span className={compact ? 'hidden lg:inline' : ''}>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install Core Forge on iOS"
          title="Install Core Forge on iOS"
          className={
            compact
              ? 'inline-flex h-8 sm:h-auto items-center justify-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0'
              : 'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#255573] bg-[#041520] px-4 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0'
          }
        >
          <Share className={compact ? 'h-3.5 w-3.5 text-sky-400 shrink-0' : 'h-4 w-4 text-sky-400 shrink-0'} />
          <span className={compact ? 'hidden lg:inline' : ''}>Install</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install on iPhone or iPad"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-[#16425b] bg-[#082233] p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-bold text-white">Install Core Forge</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-sky-100/90">
                <li>
                  1. Tap the <strong className="text-white">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong className="text-white">Add</strong> to launch Core Forge full-screen.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 h-9 w-full rounded-lg bg-sky-500 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
