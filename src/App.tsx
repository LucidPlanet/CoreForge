import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Menu, Plus, User } from 'lucide-react';
import { DeckImportExportModal } from '@/src/components/DeckImportExportModal';
import { HomePage } from '@/src/components/HomePage';
import { MobileNavDrawer } from '@/src/components/MobileNavDrawer';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { PlayerNameModal } from '@/src/components/PlayerNameModal';
import { PWAInstallButton } from '@/src/components/PWAInstallButton';
import { LeaveMatchConfirmModal } from '@/src/components/play/LeaveMatchConfirmModal';
import type { MatchResultPayload, PlayMode } from '@/src/components/play/PlayView';
import { RulesModal } from '@/src/components/RulesModal';
import { SavedDecksDrawer } from '@/src/components/SavedDecksDrawer';
import { VersionHistoryModal } from '@/src/components/VersionHistoryModal';
import { AltArtProvider } from '@/src/context/AltArtContext';

const CardsPage = lazy(() =>
  import('@/src/components/CardsPage').then((m) => ({ default: m.CardsPage }))
);
const DeckbuilderWorkspace = lazy(() =>
  import('@/src/components/DeckbuilderWorkspace').then((m) => ({
    default: m.DeckbuilderWorkspace,
  }))
);
const LeaderSelectionScreen = lazy(() =>
  import('@/src/components/LeaderSelectionScreen').then((m) => ({
    default: m.LeaderSelectionScreen,
  }))
);
const PlayView = lazy(() =>
  import('@/src/components/play/PlayView').then((m) => ({ default: m.PlayView }))
);
const ReplayViewer = lazy(() =>
  import('@/src/components/play/ReplayViewer').then((m) => ({ default: m.ReplayViewer }))
);
const PreferencesPage = lazy(() =>
  import('@/src/components/PreferencesPage').then((m) => ({ default: m.PreferencesPage }))
);
const RulebookPage = lazy(() =>
  import('@/src/components/RulebookPage').then((m) => ({ default: m.RulebookPage }))
);
const StatsPage = lazy(() =>
  import('@/src/components/StatsPage').then((m) => ({ default: m.StatsPage }))
);
import {
  REQUIRED_DECK_SIZE,
  addCardToEntries,
} from '@/src/engine/deckValidation';
import { CardId, Deck, DeckFolder } from '@/src/engine/types';
import { APP_VERSION, APP_VERSION_NOTES } from '@/src/utils/appVersion';
import {
  CoreForgeBackupPayload,
  mergeDecks,
  mergeStats,
} from '@/src/utils/backupSerialization';
import {
  createDeckFolder,
  createEmptyDeck,
  loadDeckFolders,
  loadSavedDecks,
  persistDeckFolders,
  persistSavedDecks,
} from '@/src/utils/deckStorage';
import {
  DEFAULT_USER_PREFERENCES,
  UserPreferences,
  loadPreferences,
  persistPreferences,
} from '@/src/utils/preferencesStorage';
import { setMusicVolume, setSfxSettings } from '@/src/utils/soundEffects';
import {
  CoreForgeReplay,
  deleteSavedReplay,
  loadSavedReplays,
  saveMatchReplay,
} from '@/src/utils/replayStorage';
import {
  PlayerStats,
  createEmptyStats,
  loadPlayerStats,
  persistPlayerStats,
  recordMatchResult,
} from '@/src/utils/statsStorage';
import { useGamepadNavigation } from '@/src/utils/useGamepadNavigation';

type AppPage = 'home' | 'play' | 'deckbuilder' | 'cards' | 'stats' | 'preferences' | 'rules';

function getInitialRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').trim();
  } catch {
    return '';
  }
}

export default function App() {
  useGamepadNavigation();
  const [initialRoomCode] = useState<string>(() => getInitialRoomCodeFromUrl());
  const [savedDecks, setSavedDecks] = useState<Deck[]>(() => loadSavedDecks());
  const [deckFolders, setDeckFolders] = useState<DeckFolder[]>(() => loadDeckFolders());
  const [activeDeck, setActiveDeck] = useState<Deck>(() => {
    const existing = loadSavedDecks();
    return existing.length > 0 ? existing[0] : createEmptyDeck('Starter Deck');
  });

  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());
  const [stats, setStats] = useState<PlayerStats>(() => loadPlayerStats());
  const [savedReplays, setSavedReplays] = useState<CoreForgeReplay[]>(() => loadSavedReplays());
  const [activeReplay, setActiveReplay] = useState<CoreForgeReplay | null>(null);

  const [activePage, setActivePage] = useState<AppPage>(() =>
    initialRoomCode ? 'play' : 'home'
  );
  const [playMode, setPlayMode] = useState<PlayMode>(() =>
    initialRoomCode ? 'online' : 'cpu'
  );
  const [leaderSelectOpen, setLeaderSelectOpen] = useState<boolean>(
    () => !activeDeck.leaderId
  );
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [playerNameModalOpen, setPlayerNameModalOpen] = useState(false);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [matchInProgress, setMatchInProgress] = useState(false);
  const exitActiveMatchRef = useRef<(() => void) | null>(null);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{
    onConfirm: () => void;
  } | null>(null);

  const registerExitMatch = useCallback((fn: (() => void) | null) => {
    exitActiveMatchRef.current = fn;
  }, []);

  useEffect(() => {
    persistPreferences(preferences);
    setSfxSettings(preferences.soundEffectsEnabled, preferences.sfxVolume);
    setMusicVolume(preferences.musicVolume);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.perfOpt = preferences.performanceOptimization ? 'true' : 'false';
    }
  }, [preferences]);

  useEffect(() => {
    persistPlayerStats(stats);
  }, [stats]);

  useEffect(() => {
    persistSavedDecks(savedDecks);
  }, [savedDecks]);

  useEffect(() => {
    persistDeckFolders(deckFolders);
  }, [deckFolders]);

  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.content = canonicalUrl;
  }, []);

  const showNotice = useCallback((message: string) => {
    setSaveNotice(message);
    window.setTimeout(() => {
      setSaveNotice((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  const handleUpdatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetPreferences = useCallback(() => {
    setPreferences({
      ...DEFAULT_USER_PREFERENCES,
      battleScale: { ...DEFAULT_USER_PREFERENCES.battleScale },
      altArtCards: {},
      foilCards: {},
    });
    showNotice('Preferences reset to defaults');
  }, [showNotice]);

  const handleClearAllData = useCallback(() => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('core_forge_')) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Ignore storage access errors
    }

    setSavedDecks([]);
    setDeckFolders([]);
    setActiveDeck(createEmptyDeck('Starter Deck'));
    setLeaderSelectOpen(true);
    setStats(createEmptyStats());
    setSavedReplays([]);
    setActiveReplay(null);
    setPreferences({
      ...DEFAULT_USER_PREFERENCES,
      battleScale: { ...DEFAULT_USER_PREFERENCES.battleScale },
      altArtCards: {},
      foilCards: {},
    });
    showNotice('All local data cleared');
  }, [showNotice]);

  const handleRecordMatchResult = useCallback((result: MatchResultPayload) => {
    setStats((prev) => recordMatchResult(prev, result));
  }, []);

  const handleSaveReplay = useCallback((replay: CoreForgeReplay) => {
    setSavedReplays((prev) => saveMatchReplay(prev, replay));
  }, []);

  const handleDeleteReplay = useCallback(
    (replayId: string) => {
      setSavedReplays((prev) => deleteSavedReplay(prev, replayId));
      setActiveReplay((prev) => (prev?.id === replayId ? null : prev));
      showNotice('Replay deleted');
    },
    [showNotice]
  );

  const handleWatchReplay = useCallback((replay: CoreForgeReplay) => {
    setSavedDrawerOpen(false);
    setImportExportOpen(false);
    setRulesModalOpen(false);
    setActiveReplay(replay);
  }, []);

  const handleResetStats = useCallback(() => {
    setStats(createEmptyStats());
    showNotice('Match statistics cleared');
  }, [showNotice]);

  const handleImportBackup = useCallback(
    (payload: CoreForgeBackupPayload, mode: 'merge' | 'replace') => {
      if (mode === 'replace') {
        setSavedDecks(payload.savedDecks);
        setStats(payload.stats);
        setPreferences(payload.preferences);
        if (payload.savedDecks.length > 0) {
          setActiveDeck(payload.savedDecks[0]);
          setLeaderSelectOpen(!payload.savedDecks[0].leaderId);
        }
        showNotice('Restored full backup');
      } else {
        setSavedDecks((prev) => mergeDecks(prev, payload.savedDecks));
        setStats((prev) => mergeStats(prev, payload.stats));
        setPreferences(payload.preferences);
        showNotice('Merged backup data');
      }
    },
    [showNotice]
  );

  const handleSelectLeader = (cardId: CardId) => {
    setActiveDeck((prev) => {
      const hasLeaderCopy = prev.entries.some(
        (e) => e.cardId === cardId && e.quantity > 0
      );
      const totalCards = prev.entries.reduce((sum, e) => sum + e.quantity, 0);
      const nextEntries =
        !hasLeaderCopy && totalCards < REQUIRED_DECK_SIZE
          ? addCardToEntries(prev.entries, cardId)
          : prev.entries;

      return {
        ...prev,
        leaderId: cardId,
        entries: nextEntries,
        updatedAt: new Date().toISOString(),
      };
    });
    setLeaderSelectOpen(false);
  };

  const handleSaveDeck = () => {
    const deckToSave: Deck = {
      ...activeDeck,
      name: activeDeck.name.trim() || 'Untitled Deck',
      updatedAt: new Date().toISOString(),
    };
    setActiveDeck(deckToSave);
    setSavedDecks((prev) => {
      const exists = prev.some((d) => d.id === deckToSave.id);
      if (exists) {
        return prev.map((d) => (d.id === deckToSave.id ? deckToSave : d));
      }
      return [deckToSave, ...prev];
    });
    showNotice(`Saved "${deckToSave.name}"`);
  };

  const isLeavingActiveMatch = activePage === 'play' && !activeReplay && matchInProgress;

  const confirmOrRunLeaveMatch = (action: () => void) => {
    if (isLeavingActiveMatch) {
      setPendingLeaveAction({ onConfirm: action });
      return;
    }
    action();
  };

  const handleConfirmLeaveMatch = () => {
    const action = pendingLeaveAction?.onConfirm;
    setPendingLeaveAction(null);
    exitActiveMatchRef.current?.();
    setMatchInProgress(false);
    action?.();
  };

  const handleNewDeck = () => {
    setSavedDrawerOpen(false);
    confirmOrRunLeaveMatch(() => {
      const blank = createEmptyDeck('New Core Deck');
      setActiveDeck(blank);
      setLeaderSelectOpen(true);
      setActiveReplay(null);
      setActivePage('deckbuilder');
    });
  };

  const handleDuplicateDeck = (deck: Deck) => {
    setSavedDrawerOpen(false);
    confirmOrRunLeaveMatch(() => {
      const copy: Deck = {
        ...deck,
        id: `deck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `${deck.name} (Copy)`,
        updatedAt: new Date().toISOString(),
      };
      setSavedDecks((prev) => [copy, ...prev]);
      setActiveDeck(copy);
      setLeaderSelectOpen(!copy.leaderId);
      setActivePage('deckbuilder');
      showNotice(`Duplicated "${deck.name}"`);
    });
  };

  const handleRenameDeck = (deckId: string, newName: string) => {
    const trimmed = newName.trim() || 'Untitled Deck';
    const updatedAt = new Date().toISOString();
    setSavedDecks((prev) =>
      prev.map((d) => (d.id === deckId ? { ...d, name: trimmed, updatedAt } : d))
    );
    setActiveDeck((prev) =>
      prev.id === deckId ? { ...prev, name: trimmed, updatedAt } : prev
    );
    showNotice(`Renamed deck to "${trimmed}"`);
  };

  const handleDeleteDeck = (deckId: string) => {
    setSavedDecks((prev) => prev.filter((d) => d.id !== deckId));
    if (activeDeck.id === deckId) {
      setActiveDeck(createEmptyDeck('Untitled Deck'));
      setLeaderSelectOpen(true);
    }
  };

  const handleCreateFolder = (name: string) => {
    const folder = createDeckFolder(name);
    setDeckFolders((prev) => [...prev, folder]);
    showNotice(`Created folder "${folder.name}"`);
  };

  const handleRenameFolder = (folderId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setDeckFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, name: trimmed } : f))
    );
    showNotice(`Renamed folder to "${trimmed}"`);
  };

  const handleDeleteFolder = (folderId: string) => {
    const target = deckFolders.find((f) => f.id === folderId);
    setDeckFolders((prev) => prev.filter((f) => f.id !== folderId));
    setSavedDecks((prev) =>
      prev.map((d) => (d.folderId === folderId ? { ...d, folderId: null } : d))
    );
    setActiveDeck((prev) =>
      prev.folderId === folderId ? { ...prev, folderId: null } : prev
    );
    if (target) {
      showNotice(`Deleted folder "${target.name}"`);
    }
  };

  const handleMoveDeckToFolder = (deckId: string, folderId: string | null) => {
    const updatedAt = new Date().toISOString();
    setSavedDecks((prev) =>
      prev.map((d) => (d.id === deckId ? { ...d, folderId, updatedAt } : d))
    );
    setActiveDeck((prev) =>
      prev.id === deckId ? { ...prev, folderId, updatedAt } : prev
    );
    if (folderId) {
      const folder = deckFolders.find((f) => f.id === folderId);
      if (folder) showNotice(`Moved deck to "${folder.name}"`);
    } else {
      showNotice('Moved deck out of folder');
    }
  };

  const handleCloneStarterDeck = (deck: Deck) => {
    setSavedDrawerOpen(false);
    confirmOrRunLeaveMatch(() => {
      const clone: Deck = {
        ...deck,
        id: `deck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `${deck.name} (Clone)`,
        folderId: null,
        entries: deck.entries.map((entry) => ({ ...entry })),
        updatedAt: new Date().toISOString(),
      };
      setSavedDecks((prev) => [clone, ...prev]);
      setActiveDeck(clone);
      setLeaderSelectOpen(!clone.leaderId);
      setActiveReplay(null);
      setActivePage('deckbuilder');
      showNotice(`Cloned starter deck "${deck.name}"`);
    });
  };

  const handleImportDeck = (parsed: {
    name: string | null;
    leaderId: string | null;
    entries: { cardId: string; quantity: number }[];
  }) => {
    confirmOrRunLeaveMatch(() => {
      const nextLeaderId = parsed.leaderId ?? activeDeck.leaderId;
      setActiveDeck((prev) => ({
        ...prev,
        name: parsed.name ?? prev.name,
        leaderId: nextLeaderId,
        entries: parsed.entries,
        updatedAt: new Date().toISOString(),
      }));
      if (nextLeaderId) {
        setLeaderSelectOpen(false);
      }
      setActivePage('deckbuilder');
      showNotice('Imported decklist');
    });
  };

  const navigateTo = (page: AppPage, mode?: PlayMode) => {
    setMobileNavOpen(false);
    setSavedDrawerOpen(false);
    setImportExportOpen(false);
    setRulesModalOpen(false);

    if (page === activePage && !mode && !activeReplay) {
      return;
    }

    const executeNavigation = () => {
      setActiveReplay(null);
      if (mode) {
        setPlayMode(mode);
      }
      if (page === 'deckbuilder' && activeDeck.leaderId) {
        setLeaderSelectOpen(false);
      }
      setActivePage(page);
    };

    if (page !== 'play') {
      confirmOrRunLeaveMatch(executeNavigation);
    } else {
      executeNavigation();
    }
  };

  const showingLeaderSelection = !activeDeck.leaderId || leaderSelectOpen;

  const navItems: { id: AppPage; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'play', label: 'Play' },
    { id: 'deckbuilder', label: 'Deckbuilder' },
    { id: 'cards', label: 'Cards' },
    { id: 'stats', label: 'Stats' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'rules', label: 'Rules' },
  ];

  return (
    <AltArtProvider
      altArtCards={preferences.altArtCards}
      onChangeAltArtCards={(altArtCards) => handleUpdatePreferences({ altArtCards })}
      foilCards={preferences.foilCards}
      onChangeFoilCards={(foilCards) => handleUpdatePreferences({ foilCards })}
      totalWins={stats.wins}
    >
    <div className="min-h-screen bg-[#041520] text-slate-100">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#14394f] bg-[#041520]/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-[44px] sm:h-[52px] [@media(max-height:520px)]:h-[40px] max-w-[1440px] items-center justify-between gap-2 sm:gap-4 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] sm:px-6">
          {/* Zone 1: Mobile Menu Trigger + Brand Wordmark in Firlest */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-nav-drawer"
              className="inline-flex h-9 w-9 [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8 items-center justify-center rounded-lg border border-transparent text-sky-100 transition-colors hover:border-[#1f4b66] hover:bg-[#072030] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap shrink-0">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('home');
                }}
                className="font-logo text-base sm:text-xl [@media(max-height:520px)]:text-base font-bold tracking-wider text-white whitespace-nowrap shrink-0"
              >
                Core Forge
              </a>
              <button
                type="button"
                onClick={() => setVersionModalOpen(true)}
                aria-label={`${APP_VERSION_NOTES}. Click for version history.`}
                className="group/ver relative hidden sm:inline-flex items-baseline rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <span className="font-mono text-[11px] font-medium tracking-normal text-sky-300/65 transition-colors group-hover/ver:text-sky-200 tabular-nums">
                  v{APP_VERSION}
                </span>
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute left-0 top-full z-50 mt-2 w-max max-w-[260px] rounded-lg border border-[#1f4b66] bg-[#072030] px-2.5 py-1.5 text-left font-sans text-[11px] font-medium leading-snug tracking-normal text-sky-100 opacity-0 shadow-xl transition-opacity duration-150 group-hover/ver:visible group-hover/ver:opacity-100 group-focus-visible/ver:visible group-focus-visible/ver:opacity-100 whitespace-normal"
                >
                  {APP_VERSION_NOTES}
                </span>
              </button>
            </div>
          </div>

          {/* Zone 2: Concise Single-Line Navigation Links (Desktop) */}
          <nav
            aria-label="Primary"
            className="hidden lg:flex min-w-0 items-center gap-5 text-sm font-medium text-sky-100/80"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                aria-current={activePage === item.id ? 'page' : undefined}
                className={`transition-colors whitespace-nowrap shrink-0 ${
                  activePage === item.id
                    ? 'text-sky-300 underline decoration-sky-400/60 underline-offset-4'
                    : 'hover:text-white hover:underline underline-offset-4'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Install App, Player Name, Decks Drawer & Save Deck */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline-flex">
              <PWAInstallButton compact />
            </span>
            <button
              type="button"
              onClick={() => setPlayerNameModalOpen(true)}
              aria-label={
                preferences.playerName.trim()
                  ? `Player name: ${preferences.playerName.trim()}`
                  : 'Set your player name'
              }
              title={
                preferences.playerName.trim()
                  ? `Player name: ${preferences.playerName.trim()} (click to change)`
                  : 'Set your player name'
              }
              className="hidden sm:inline-flex h-8 sm:h-auto items-center justify-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <User className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="hidden xl:inline max-w-[110px] truncate">
                {preferences.playerName.trim() || 'Set Name'}
              </span>
            </button>

            <div className="inline-flex items-center shrink-0">
              <button
                type="button"
                onClick={() => setSavedDrawerOpen(true)}
                aria-label={`Saved decks (${savedDecks.length})`}
                className="inline-flex h-8 sm:h-auto items-center gap-1 rounded-l-lg border border-[#1f4b66] bg-[#072030] px-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0 tabular-nums"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden sm:inline">Decks</span> ({savedDecks.length})
              </button>
              <button
                type="button"
                onClick={handleNewDeck}
                title="Create Blank Deck"
                aria-label="Create Blank Deck"
                className="inline-flex h-8 sm:h-auto items-center justify-center rounded-r-lg border border-l-0 border-[#1f4b66] bg-[#072030] px-1.5 sm:px-2 sm:py-1.5 text-sky-300 transition-colors hover:border-sky-400 hover:bg-sky-500/15 hover:text-white shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {activePage === 'deckbuilder' && (
              <button
                type="button"
                onClick={handleSaveDeck}
                className="inline-flex h-8 sm:h-auto items-center rounded-lg bg-sky-500 px-2.5 sm:px-3.5 sm:py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
              >
                <span className="sm:hidden">Save</span>
                <span className="hidden sm:inline">Save Deck</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Non-intrusive Save Confirmation */}
      {saveNotice && (
        <div
          role="status"
          className="fixed right-[max(1.25rem,env(safe-area-inset-right))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40 inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-[#082233] px-4 py-2.5 text-xs font-medium text-emerald-300 shadow-lg"
        >
          <Check className="h-4 w-4" />
          {saveNotice}
        </div>
      )}

      <OfflineIndicator />

      {/* Main Content */}
      <main id="top" className="pb-[env(safe-area-inset-bottom)]">
        <Suspense
          fallback={
            <div className="flex min-h-[60vh] items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#1f4b66] border-t-sky-400" />
            </div>
          }
        >
        {activeReplay ? (
          <ReplayViewer
            replay={activeReplay}
            preferences={preferences}
            onClose={() => setActiveReplay(null)}
          />
        ) : activePage === 'home' ? (
          <HomePage
            savedDeckCount={savedDecks.length}
            homeLogo={preferences.homeLogo}
            onPlayNow={() => navigateTo('play')}
            onPlayCpu={() => navigateTo('play', 'cpu')}
            onPlayOnline={() => navigateTo('play', 'online')}
            onOpenDeckbuilder={() => navigateTo('deckbuilder')}
            onOpenRules={() => navigateTo('rules')}
          />
        ) : activePage === 'play' ? (
          <PlayView
            savedDecks={savedDecks}
            playMode={playMode}
            onChangePlayMode={setPlayMode}
            initialRoomCode={initialRoomCode}
            preferences={preferences}
            onUpdatePreferences={handleUpdatePreferences}
            onRecordMatchResult={handleRecordMatchResult}
            onSaveReplay={handleSaveReplay}
            onWatchReplay={handleWatchReplay}
            onMatchInProgressChange={setMatchInProgress}
            onRegisterExitMatch={registerExitMatch}
          />
        ) : activePage === 'cards' ? (
          <CardsPage />
        ) : activePage === 'stats' ? (
          <StatsPage
            stats={stats}
            savedReplays={savedReplays}
            onWatchReplay={handleWatchReplay}
            onImportReplay={(replay) => {
              handleSaveReplay(replay);
              handleWatchReplay(replay);
            }}
            onDeleteReplay={handleDeleteReplay}
            onResetStats={handleResetStats}
            onPlayCpu={() => navigateTo('play', 'cpu')}
            onPlayOnline={() => navigateTo('play', 'online')}
          />
        ) : activePage === 'preferences' ? (
          <PreferencesPage
            preferences={preferences}
            onUpdatePreferences={handleUpdatePreferences}
            onResetPreferences={handleResetPreferences}
            savedDecks={savedDecks}
            stats={stats}
            onImportBackup={handleImportBackup}
            onClearAllData={handleClearAllData}
          />
        ) : activePage === 'rules' ? (
          <RulebookPage onBackToDeckbuilder={() => setActivePage('deckbuilder')} />
        ) : showingLeaderSelection ? (
          <LeaderSelectionScreen
            currentLeaderId={activeDeck.leaderId}
            deckName={activeDeck.name}
            onChangeDeckName={(name) =>
              setActiveDeck((prev) => ({
                ...prev,
                name,
                updatedAt: new Date().toISOString(),
              }))
            }
            onSelectLeader={handleSelectLeader}
            onCancel={
              activeDeck.leaderId
                ? () => setLeaderSelectOpen(false)
                : undefined
            }
            onOpenImportExport={() => setImportExportOpen(true)}
            onOpenRulesModal={() => setRulesModalOpen(true)}
          />
        ) : (
          <DeckbuilderWorkspace
            deck={activeDeck}
            onChangeDeck={setActiveDeck}
            onSelectLeader={handleSelectLeader}
            onChangeLeaderScreen={() => setLeaderSelectOpen(true)}
            onOpenImportExport={() => setImportExportOpen(true)}
            onOpenRulesModal={() => setRulesModalOpen(true)}
            onSaveDeck={handleSaveDeck}
            defaultLegalOnly={preferences.defaultLegalOnly}
            gridDensity={preferences.gridDensity}
          />
        )}
        </Suspense>
      </main>

      <MobileNavDrawer
        isOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        activePage={activePage}
        navItems={navItems}
        onNavigate={(page) => navigateTo(page)}
        playerName={preferences.playerName}
        onOpenPlayerName={() => setPlayerNameModalOpen(true)}
        savedDeckCount={savedDecks.length}
        onOpenSavedDecks={() => setSavedDrawerOpen(true)}
        onNewDeck={handleNewDeck}
        onOpenVersionHistory={() => setVersionModalOpen(true)}
      />

      <VersionHistoryModal
        isOpen={versionModalOpen}
        onClose={() => setVersionModalOpen(false)}
      />

      <SavedDecksDrawer
        isOpen={savedDrawerOpen}
        onClose={() => setSavedDrawerOpen(false)}
        savedDecks={savedDecks}
        folders={deckFolders}
        activeDeckId={activeDeck.id}
        onLoadDeck={(deck) => {
          setSavedDrawerOpen(false);
          confirmOrRunLeaveMatch(() => {
            setActiveDeck(deck);
            setLeaderSelectOpen(!deck.leaderId);
            setActivePage('deckbuilder');
          });
        }}
        onRenameDeck={handleRenameDeck}
        onDuplicateDeck={handleDuplicateDeck}
        onDeleteDeck={handleDeleteDeck}
        onNewDeck={handleNewDeck}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        onMoveDeckToFolder={handleMoveDeckToFolder}
        onCloneStarterDeck={handleCloneStarterDeck}
      />

      <DeckImportExportModal
        isOpen={importExportOpen}
        onClose={() => setImportExportOpen(false)}
        deck={activeDeck}
        playerName={preferences.playerName}
        onImportDeck={handleImportDeck}
      />

      <RulesModal
        isOpen={rulesModalOpen}
        onClose={() => setRulesModalOpen(false)}
      />

      <PlayerNameModal
        isOpen={playerNameModalOpen}
        initialName={preferences.playerName}
        allowClear
        onClose={() => setPlayerNameModalOpen(false)}
        onConfirm={(cleanName) => {
          handleUpdatePreferences({ playerName: cleanName });
          setPlayerNameModalOpen(false);
          showNotice(cleanName ? `Player name set to "${cleanName}"` : 'Player name cleared');
        }}
      />

      <LeaveMatchConfirmModal
        isOpen={Boolean(pendingLeaveAction)}
        onCancel={() => setPendingLeaveAction(null)}
        onConfirm={handleConfirmLeaveMatch}
      />
    </div>
    </AltArtProvider>
  );
}
