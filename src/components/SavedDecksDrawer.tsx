import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { ClassIcon } from '@/src/components/CardVisual';
import { getCardById } from '@/src/data/cardCatalog';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { validateDeck } from '@/src/engine/deckValidation';
import { Deck, DeckFolder } from '@/src/engine/types';

const UNFILED_DROP_ID = '__unfiled__';

interface SavedDecksDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  savedDecks: Deck[];
  folders: DeckFolder[];
  activeDeckId: string;
  onLoadDeck: (deck: Deck) => void;
  onRenameDeck: (deckId: string, newName: string) => void;
  onDuplicateDeck: (deck: Deck) => void;
  onDeleteDeck: (deckId: string) => void;
  onNewDeck: () => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (folderId: string, newName: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onMoveDeckToFolder: (deckId: string, folderId: string | null) => void;
  onCloneStarterDeck: (deck: Deck) => void;
}

function findDropTargetId(clientX: number, clientY: number): string | null {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null;
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const el of elements) {
    if (el instanceof HTMLElement && el.dataset.folderDropId) {
      return el.dataset.folderDropId;
    }
    const closest = el.closest?.('[data-folder-drop-id]');
    if (closest instanceof HTMLElement && closest.dataset.folderDropId) {
      return closest.dataset.folderDropId;
    }
  }
  return null;
}

export const SavedDecksDrawer: React.FC<SavedDecksDrawerProps> = ({
  isOpen,
  onClose,
  savedDecks,
  folders,
  activeDeckId,
  onLoadDeck,
  onRenameDeck,
  onDuplicateDeck,
  onDeleteDeck,
  onNewDeck,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveDeckToFolder,
  onCloneStarterDeck,
}) => {
  const [renamingDeckId, setRenamingDeckId] = useState<string | null>(null);
  const [deckRenameDraft, setDeckRenameDraft] = useState('');

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderDraft, setNewFolderDraft] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [folderRenameDraft, setFolderRenameDraft] = useState('');

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [starterExpanded, setStarterExpanded] = useState<boolean>(
    () => savedDecks.length === 0
  );

  const [draggingDeckId, setDraggingDeckId] = useState<string | null>(null);
  const [isPointerDragging, setIsPointerDragging] = useState(false);
  const [dragOverTargetId, setDragOverTargetId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragPointRef = useRef<{ x: number; y: number } | null>(null);
  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const prevFolderIdsRef = useRef<Set<string>>(new Set(folders.map((f) => f.id)));
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isPointerDragging && dragGhostRef.current && dragPointRef.current) {
      const { x, y } = dragPointRef.current;
      dragGhostRef.current.style.transform = `translate3d(${Math.round(x + 12)}px, ${Math.round(y - 22)}px, 0)`;
    }
  }, [isPointerDragging]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setStarterExpanded(savedDecks.length === 0);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, savedDecks.length]);

  useEffect(() => {
    const prev = prevFolderIdsRef.current;
    const nextIds = new Set(folders.map((f) => f.id));
    const newlyAdded = folders.filter((f) => !prev.has(f.id));
    if (newlyAdded.length > 0) {
      setExpandedFolders((curr) => {
        const updated = { ...curr };
        for (const f of newlyAdded) {
          updated[f.id] = true;
        }
        return updated;
      });
    }
    prevFolderIdsRef.current = nextIds;
  }, [folders]);

  const stopPointerDrag = useCallback(() => {
    if (pointerCleanupRef.current) {
      pointerCleanupRef.current();
      pointerCleanupRef.current = null;
    }
    setDraggingDeckId(null);
    setIsPointerDragging(false);
    setDragOverTargetId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (pointerCleanupRef.current) {
        pointerCleanupRef.current();
        pointerCleanupRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopPointerDrag();
    }
  }, [isOpen, stopPointerDrag]);

  const folderIdSet = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);

  const decksByFolder = useMemo(() => {
    const map = new Map<string, Deck[]>();
    for (const folder of folders) {
      map.set(folder.id, []);
    }
    const unfiled: Deck[] = [];
    for (const deck of savedDecks) {
      if (deck.folderId && folderIdSet.has(deck.folderId)) {
        map.get(deck.folderId)!.push(deck);
      } else {
        unfiled.push(deck);
      }
    }
    return { map, unfiled };
  }, [savedDecks, folders, folderIdSet]);

  const draggingDeck = useMemo(
    () => (draggingDeckId ? savedDecks.find((d) => d.id === draggingDeckId) ?? null : null),
    [draggingDeckId, savedDecks]
  );

  const resetAllInlineForms = () => {
    setRenamingDeckId(null);
    setDeckRenameDraft('');
    setCreatingFolder(false);
    setNewFolderDraft('');
    setRenamingFolderId(null);
    setFolderRenameDraft('');
  };

  const handleClose = () => {
    resetAllInlineForms();
    stopPointerDrag();
    onClose();
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !(prev[folderId] ?? true),
    }));
  };

  const handleCommitCreateFolder = () => {
    const trimmed = newFolderDraft.trim();
    if (!trimmed) {
      setCreatingFolder(false);
      setNewFolderDraft('');
      return;
    }
    onCreateFolder(trimmed);
    setCreatingFolder(false);
    setNewFolderDraft('');
  };

  const handleCommitRenameFolder = (folderId: string) => {
    onRenameFolder(folderId, folderRenameDraft);
    setRenamingFolderId(null);
    setFolderRenameDraft('');
  };

  const handleCommitRenameDeck = (deckId: string) => {
    onRenameDeck(deckId, deckRenameDraft);
    setRenamingDeckId(null);
    setDeckRenameDraft('');
  };

  const applyDrop = useCallback(
    (deckId: string, dropId: string | null) => {
      if (!dropId) return;
      const targetFolderId = dropId === UNFILED_DROP_ID ? null : dropId;
      const deck = savedDecks.find((d) => d.id === deckId);
      if (!deck) return;
      const currentFolderId =
        deck.folderId && folderIdSet.has(deck.folderId) ? deck.folderId : null;
      if (currentFolderId === targetFolderId) return;
      onMoveDeckToFolder(deckId, targetFolderId);
      if (targetFolderId) {
        setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
      }
    },
    [savedDecks, folderIdSet, onMoveDeckToFolder]
  );

  // Desktop HTML5 Drag & Drop
  const handleHtmlDragStart = (e: React.DragEvent, deckId: string) => {
    if (renamingDeckId === deckId) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('text/plain', deckId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingDeckId(deckId);
  };

  const handleHtmlDragEnd = () => {
    setDraggingDeckId(null);
    setDragOverTargetId(null);
  };

  const handleZoneDragOver = (e: React.DragEvent, dropId: string) => {
    if (!draggingDeckId && !e.dataTransfer.types.includes('text/plain')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTargetId !== dropId) {
      setDragOverTargetId(dropId);
    }
  };

  const handleZoneDragLeave = (e: React.DragEvent, dropId: string) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && e.currentTarget.contains(nextTarget)) return;
    if (dragOverTargetId === dropId) {
      setDragOverTargetId(null);
    }
  };

  const handleZoneDrop = (e: React.DragEvent, dropId: string) => {
    e.preventDefault();
    const deckId = draggingDeckId || e.dataTransfer.getData('text/plain');
    setDraggingDeckId(null);
    setDragOverTargetId(null);
    if (deckId) {
      applyDrop(deckId, dropId);
    }
  };

  // Pointer-based Drag (supports mobile touch and stylus/mouse via grip handle)
  const handleGripPointerDown = (e: React.PointerEvent, deck: Deck) => {
    if (renamingDeckId === deck.id) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.stopPropagation();
    if (e.pointerType === 'touch') {
      e.preventDefault();
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    let active = false;
    let latestTargetId: string | null = null;

    const updateGhostPosition = (x: number, y: number) => {
      dragPointRef.current = { x, y };
      if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = `translate3d(${Math.round(x + 12)}px, ${Math.round(y - 22)}px, 0)`;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active && Math.hypot(dx, dy) < 6) return;
      if (!active) {
        active = true;
        dragPointRef.current = { x: ev.clientX, y: ev.clientY };
        setDraggingDeckId(deck.id);
        setIsPointerDragging(true);
      }
      ev.preventDefault();

      // Auto-scroll drawer list when dragging near edges
      const scroller = scrollContainerRef.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        if (ev.clientY < rect.top + 48) {
          scroller.scrollTop -= 10;
        } else if (ev.clientY > rect.bottom - 48) {
          scroller.scrollTop += 10;
        }
      }

      updateGhostPosition(ev.clientX, ev.clientY);
      const hitId = findDropTargetId(ev.clientX, ev.clientY);
      latestTargetId = hitId;
      setDragOverTargetId((prev) => (prev === hitId ? prev : hitId));
    };

    const finish = (ev: PointerEvent, commit: boolean) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (active && commit) {
        const finalTarget = findDropTargetId(ev.clientX, ev.clientY) ?? latestTargetId;
        applyDrop(deck.id, finalTarget);
      }
      setDraggingDeckId(null);
      setIsPointerDragging(false);
      setDragOverTargetId(null);
      dragPointRef.current = null;
    };

    const onUp = (ev: PointerEvent) => finish(ev, true);
    const onCancel = (ev: PointerEvent) => finish(ev, false);

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      pointerCleanupRef.current = null;
    };

    pointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  if (!isOpen) return null;

  const renderSavedDeckCard = (deck: Deck) => {
    const validation = validateDeck(deck);
    const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
    const isCurrent = deck.id === activeDeckId;
    const isRenaming = renamingDeckId === deck.id;
    const isDragging = draggingDeckId === deck.id;
    const currentFolderValue =
      deck.folderId && folderIdSet.has(deck.folderId) ? deck.folderId : '';

    return (
      <div
        key={deck.id}
        draggable={!isRenaming}
        onDragStart={(e) => handleHtmlDragStart(e, deck.id)}
        onDragEnd={handleHtmlDragEnd}
        className={`rounded-lg border p-3 transition-all ${
          isDragging
            ? 'border-sky-400/80 bg-sky-500/15 opacity-55'
            : isCurrent
            ? 'border-sky-400/70 bg-sky-500/10'
            : 'border-[#14394f] bg-[#051824]/80 hover:border-[#255573]'
        }`}
      >
        <div className="flex items-start gap-2">
          <button
            type="button"
            onPointerDown={(e) => handleGripPointerDown(e, deck)}
            aria-label={`Drag ${deck.name || 'Untitled Deck'} to a folder`}
            title="Drag to move into or out of a folder"
            className="mt-0.5 inline-flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-sky-300/45 transition-colors hover:bg-[#0f344a] hover:text-sky-200 active:cursor-grabbing active:bg-sky-500/20 active:text-sky-100"
          >
            <GripVertical className="h-4 w-4" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                {isRenaming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCommitRenameDeck(deck.id);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={deckRenameDraft}
                      onChange={(e) => setDeckRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setRenamingDeckId(null);
                          setDeckRenameDraft('');
                        }
                      }}
                      placeholder="Enter deck name..."
                      aria-label="New deck name"
                      className="min-w-0 flex-1 rounded-md border border-sky-400 bg-[#041520] px-2.5 py-1 text-sm font-semibold text-white placeholder:text-sky-200/40 focus:outline-none"
                    />
                    <button
                      type="submit"
                      title="Save name"
                      aria-label="Save deck name"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingDeckId(null);
                        setDeckRenameDraft('');
                      }}
                      title="Cancel rename"
                      aria-label="Cancel rename"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-200/80 hover:border-sky-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <h3 className="truncate text-sm font-semibold text-white">
                    {deck.name || 'Untitled Deck'}
                  </h3>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-sky-200/75">
                  {leader?.class && (
                    <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                  )}
                  <span className="truncate">{leader ? leader.name : 'No Leader'}</span>
                  {leader && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{leader.series}</span>
                    </>
                  )}
                </div>
              </div>
              <span
                className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                  validation.isValid ? 'text-emerald-400' : 'text-sky-300'
                }`}
              >
                {validation.totalCards}/30 · {validation.isValid ? 'Legal' : 'Draft'}
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#14394f] pt-2.5">
              {folders.length > 0 ? (
                <select
                  value={currentFolderValue}
                  onChange={(e) =>
                    onMoveDeckToFolder(deck.id, e.target.value ? e.target.value : null)
                  }
                  aria-label={`Move ${deck.name || 'Untitled Deck'} to folder`}
                  className="h-8 max-w-[130px] rounded-md border border-[#214f6b] bg-[#041520] px-2 text-[11px] text-sky-100 focus:border-sky-400 focus:outline-none"
                >
                  <option value="">Unfiled</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[11px] text-sky-200/50">
                  {new Date(deck.updatedAt).toLocaleDateString()}
                </span>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingDeckId(deck.id);
                    setDeckRenameDraft(deck.name || '');
                  }}
                  title="Rename deck"
                  aria-label={`Rename ${deck.name || 'Untitled Deck'}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateDeck(deck)}
                  title="Duplicate deck"
                  aria-label={`Duplicate ${deck.name || 'Untitled Deck'}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteDeck(deck.id)}
                  title="Delete deck"
                  aria-label={`Delete ${deck.name || 'Untitled Deck'}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-200/70 transition-colors hover:border-rose-500/60 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAllInlineForms();
                    stopPointerDrag();
                    onLoadDeck(deck);
                    onClose();
                  }}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Load
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const draggingIsInFolder = Boolean(
    draggingDeck?.folderId && folderIdSet.has(draggingDeck.folderId)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#031018]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Decks"
      onClick={handleClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#16425b] bg-[#082233] p-4 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-3.5">
          <div>
            <h2 className="text-xl font-bold text-white">Saved Decks</h2>
            <p className="mt-0.5 text-xs text-sky-200/75">
              Drag decks by the handle to organize into folders
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close saved decks"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action buttons */}
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              resetAllInlineForms();
              stopPointerDrag();
              onNewDeck();
              onClose();
            }}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#2a6284] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
          >
            <Plus className="h-4 w-4 shrink-0" />
            New Deck
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingFolder(true);
              setNewFolderDraft('');
            }}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#255573] bg-[#061c2a] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
          >
            <FolderPlus className="h-4 w-4 shrink-0 text-sky-400" />
            New Folder
          </button>
        </div>

        {/* Inline new folder form */}
        {creatingFolder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCommitCreateFolder();
            }}
            className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-sky-400/60 bg-[#051824] p-2"
          >
            <Folder className="ml-1 h-4 w-4 shrink-0 text-sky-400" />
            <input
              type="text"
              autoFocus
              value={newFolderDraft}
              onChange={(e) => setNewFolderDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCreatingFolder(false);
                  setNewFolderDraft('');
                }
              }}
              placeholder="Folder name..."
              aria-label="New folder name"
              className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-1 text-sm text-white placeholder:text-sky-200/40 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Create folder"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingFolder(false);
                setNewFolderDraft('');
              }}
              aria-label="Cancel creating folder"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-200/80 hover:border-sky-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        )}

        {/* Scrollable folders & decks list */}
        <div
          ref={scrollContainerRef}
          className="cf-scroll mt-4 flex-1 space-y-3 overflow-y-auto pr-1 pb-4"
        >
          {/* Custom Folders */}
          {folders.map((folder) => {
            const folderDecks = decksByFolder.map.get(folder.id) ?? [];
            const isExpanded = expandedFolders[folder.id] ?? true;
            const isRenaming = renamingFolderId === folder.id;
            const isDropTarget = dragOverTargetId === folder.id;

            return (
              <section
                key={folder.id}
                data-folder-drop-id={folder.id}
                onDragOver={(e) => handleZoneDragOver(e, folder.id)}
                onDragLeave={(e) => handleZoneDragLeave(e, folder.id)}
                onDrop={(e) => handleZoneDrop(e, folder.id)}
                className={`rounded-lg border transition-colors ${
                  isDropTarget
                    ? 'border-sky-400 bg-sky-500/15'
                    : draggingDeckId
                    ? 'border-dashed border-[#2a6284] bg-[#061c2a]/70'
                    : 'border-[#14394f] bg-[#061c2a]/60'
                }`}
              >
                <div className="flex items-center gap-1.5 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => toggleFolder(folder.id)}
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${folder.name}`}
                    className="inline-flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-sky-300/70" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-sky-300/70" />
                    )}
                    {isExpanded ? (
                      <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" />
                    ) : (
                      <Folder className="h-4 w-4 shrink-0 text-sky-400" />
                    )}
                    {!isRenaming && (
                      <>
                        <span className="truncate text-sm font-semibold text-white">
                          {folder.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-sky-200/55 tabular-nums">
                          {folderDecks.length}
                        </span>
                      </>
                    )}
                  </button>

                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleCommitRenameFolder(folder.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={folderRenameDraft}
                        onChange={(e) => setFolderRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setRenamingFolderId(null);
                            setFolderRenameDraft('');
                          }
                        }}
                        aria-label="New folder name"
                        className="min-w-0 flex-1 rounded-md border border-sky-400 bg-[#041520] px-2 py-1 text-sm font-semibold text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Save folder name"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingFolderId(null);
                          setFolderRenameDraft('');
                        }}
                        aria-label="Cancel folder rename"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#255573] text-sky-200/80 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingFolderId(folder.id);
                          setFolderRenameDraft(folder.name);
                        }}
                        title="Rename folder"
                        aria-label={`Rename folder ${folder.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sky-200/65 transition-colors hover:bg-[#0f344a] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFolder(folder.id)}
                        title="Delete folder (keeps decks)"
                        aria-label={`Delete folder ${folder.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sky-200/60 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isExpanded && (
                  <div className="space-y-2 border-t border-[#14394f]/80 p-2.5">
                    {folderDecks.length === 0 ? (
                      <div
                        className={`rounded-md border border-dashed px-3 py-3 text-center text-xs transition-colors ${
                          isDropTarget
                            ? 'border-sky-400 text-sky-100'
                            : 'border-[#1f4b66] text-sky-200/55'
                        }`}
                      >
                        Drop decks here
                      </div>
                    ) : (
                      folderDecks.map(renderSavedDeckCard)
                    )}
                  </div>
                )}
              </section>
            );
          })}

          {/* Unfiled Decks drop zone */}
          <section
            data-folder-drop-id={UNFILED_DROP_ID}
            onDragOver={(e) => handleZoneDragOver(e, UNFILED_DROP_ID)}
            onDragLeave={(e) => handleZoneDragLeave(e, UNFILED_DROP_ID)}
            onDrop={(e) => handleZoneDrop(e, UNFILED_DROP_ID)}
            className={`space-y-2 rounded-lg transition-colors ${
              dragOverTargetId === UNFILED_DROP_ID
                ? 'border border-sky-400 bg-sky-500/15 p-2.5'
                : draggingIsInFolder
                ? 'border border-dashed border-[#2a6284] bg-[#061c2a]/50 p-2.5'
                : folders.length > 0
                ? 'pt-1'
                : ''
            }`}
          >
            {(folders.length > 0 || draggingIsInFolder) && (
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-200/60">
                  Decks
                </span>
                <span className="font-mono text-[11px] text-sky-200/50 tabular-nums">
                  {decksByFolder.unfiled.length}
                </span>
              </div>
            )}

            {decksByFolder.unfiled.length === 0 ? (
              draggingIsInFolder ? (
                <div className="rounded-md border border-dashed border-[#2a6284] px-3 py-3 text-center text-xs text-sky-100">
                  Drop here to remove from folder
                </div>
              ) : savedDecks.length === 0 ? (
                <div className="rounded-lg border border-[#14394f] bg-[#051824]/70 p-5 text-center">
                  <p className="text-sm font-medium text-slate-200">No saved decks yet</p>
                  <p className="mt-1 text-xs text-sky-200/70">
                    Create a deck or clone a starter deck below.
                  </p>
                </div>
              ) : null
            ) : (
              decksByFolder.unfiled.map(renderSavedDeckCard)
            )}
          </section>

          {/* Built-in Starter Decks Folder */}
          <section className="rounded-lg border border-[#14394f] bg-[#061c2a]/60">
            <button
              type="button"
              onClick={() => setStarterExpanded((prev) => !prev)}
              aria-expanded={starterExpanded}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[#0b2a3d]/60 rounded-lg"
            >
              {starterExpanded ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-sky-300/70" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-sky-300/70" />
              )}
              <span className="text-sm font-semibold text-white">Starter Decks</span>
              <span className="font-mono text-[11px] text-sky-200/55 tabular-nums">
                {PRESET_DECKS.length}
              </span>
            </button>

            {starterExpanded && (
              <div className="space-y-2 border-t border-[#14394f]/80 p-2.5">
                {PRESET_DECKS.map((deck) => {
                  const validation = validateDeck(deck);
                  const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
                  return (
                    <div
                      key={deck.id}
                      className="flex items-center justify-between gap-2.5 rounded-lg border border-[#14394f] bg-[#051824]/80 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-semibold text-white">
                          {deck.name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-sky-200/75">
                          {leader?.class && (
                            <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                          )}
                          <span className="truncate">{leader ? leader.name : 'No Leader'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                            {validation.totalCards}/30
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          resetAllInlineForms();
                          stopPointerDrag();
                          onCloneStarterDeck(deck);
                        }}
                        aria-label={`Clone starter deck ${deck.name}`}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#255573] px-2.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                        Clone
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Pointer-drag floating preview */}
      {isPointerDragging && draggingDeck && (
        <div
          ref={dragGhostRef}
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-[60] max-w-[220px] truncate rounded-lg border border-sky-400 bg-[#082233]/95 px-3 py-2 text-xs font-semibold text-white shadow-2xl"
        >
          {draggingDeck.name || 'Untitled Deck'}
        </div>
      )}
    </div>
  );
};
