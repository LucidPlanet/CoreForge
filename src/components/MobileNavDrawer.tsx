import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Download,
  FolderOpen,
  Home,
  Layers,
  Library,
  Plus,
  Share,
  SlidersHorizontal,
  Swords,
  User,
  X,
} from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';
import { APP_VERSION } from '@/src/utils/appVersion';

export type MobileNavPage =
  | 'home'
  | 'play'
  | 'deckbuilder'
  | 'cards'
  | 'stats'
  | 'preferences'
  | 'rules';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activePage: MobileNavPage;
  navItems: { id: MobileNavPage; label: string }[];
  onNavigate: (page: MobileNavPage) => void;
  playerName: string;
  onOpenPlayerName: () => void;
  savedDeckCount: number;
  onOpenSavedDecks: () => void;
  onNewDeck: () => void;
  onOpenVersionHistory?: () => void;
}

const NAV_ICONS: Record<MobileNavPage, React.ComponentType<{ className?: string }>> = {
  home: Home,
  play: Swords,
  deckbuilder: Layers,
  cards: Library,
  stats: BarChart3,
  preferences: SlidersHorizontal,
  rules: BookOpen,
};

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  isOpen,
  onClose,
  activePage,
  navItems,
  onNavigate,
  playerName,
  onOpenPlayerName,
  savedDeckCount,
  onOpenSavedDecks,
  onNewDeck,
  onOpenVersionHistory,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const handleViewportChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    desktopQuery.addEventListener?.('change', handleViewportChange);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      desktopQuery.removeEventListener?.('change', handleViewportChange);
    };
  }, [isOpen, onClose]);

  const trimmedName = playerName.trim();

  return (
    <>
      <div
        className={`fixed inset-0 z-50 lg:hidden transition-[visibility] duration-200 ${
          isOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        {/* Backdrop */}
        <div
          onClick={onClose}
          className={`absolute inset-0 bg-[#020c13]/75 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${
            isOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Slide-out Sidebar Panel */}
        <aside
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal={isOpen ? 'true' : undefined}
          aria-label="Navigation menu"
          className={`relative flex h-full w-[268px] max-w-[82vw] flex-col border-r border-[#16425b] bg-[#061b29] shadow-2xl pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-3 transition-transform duration-200 ease-out motion-reduce:transition-none ${
            isOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#14394f] pb-3 pl-2">
            <div className="inline-flex items-baseline gap-2 min-w-0">
              <span className="font-logo text-lg font-bold tracking-wider text-white whitespace-nowrap">
                Core Forge
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenVersionHistory?.();
                }}
                aria-label="Open version history"
                className="rounded font-mono text-[11px] font-medium text-sky-300/65 transition-colors hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-400 tabular-nums whitespace-nowrap"
              >
                v{APP_VERSION}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation menu"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sky-200/75 transition-colors hover:bg-[#0d3046] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Primary Navigation */}
          <nav
            aria-label="Primary"
            className="mt-3 flex-1 space-y-1 overflow-y-auto cf-scroll"
          >
            {navItems.map((item) => {
              const Icon = NAV_ICONS[item.id];
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    isActive
                      ? 'bg-sky-500/15 text-white ring-1 ring-inset ring-sky-400/35'
                      : 'text-sky-100/80 hover:bg-[#0b2a3e] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-sky-400' : 'text-sky-300/65'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Secondary Utilities */}
          <div className="mt-3 space-y-1 border-t border-[#14394f] pt-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPlayerName();
              }}
              className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-sky-100/85 transition-colors hover:bg-[#0b2a3e] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <User className="h-4 w-4 shrink-0 text-sky-400" />
              <span className="min-w-0 truncate">
                {trimmedName || 'Set player name'}
              </span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSavedDecks();
                }}
                className="flex min-h-[44px] flex-1 items-center justify-between gap-2 rounded-lg px-3 text-left text-sm font-medium text-sky-100/85 transition-colors hover:bg-[#0b2a3e] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-3">
                  <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>Saved Decks</span>
                </span>
                <span className="font-mono text-xs text-sky-300/70 tabular-nums">
                  {savedDeckCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNewDeck();
                }}
                title="Create Blank Deck"
                aria-label="Create Blank Deck"
                className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-300 transition-colors hover:border-sky-400 hover:bg-sky-500/15 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  void install();
                }}
                className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-sky-300"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>Install Core Forge</span>
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setShowIOSGuide(true);
                }}
                className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#255573] bg-[#072030] px-3 text-sm font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <Share className="h-4 w-4 shrink-0 text-sky-400" />
                <span>Install App</span>
              </button>
            )}
          </div>
        </aside>
      </div>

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
};
