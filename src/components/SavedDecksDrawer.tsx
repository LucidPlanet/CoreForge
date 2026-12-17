import React, { useState } from 'react';
import { Check, CopyPlus, FolderOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ClassIcon } from '@/src/components/CardVisual';
import { getCardById } from '@/src/data/cardCatalog';
import { validateDeck } from '@/src/engine/deckValidation';
import { Deck } from '@/src/engine/types';

interface SavedDecksDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  savedDecks: Deck[];
  activeDeckId: string;
  onLoadDeck: (deck: Deck) => void;
  onRenameDeck: (deckId: string, newName: string) => void;
  onDuplicateDeck: (deck: Deck) => void;
  onDeleteDeck: (deckId: string) => void;
  onNewDeck: () => void;
}

export const SavedDecksDrawer: React.FC<SavedDecksDrawerProps> = ({
  isOpen,
  onClose,
  savedDecks,
  activeDeckId,
  onLoadDeck,
  onRenameDeck,
  onDuplicateDeck,
  onDeleteDeck,
  onNewDeck,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  if (!isOpen) return null;

  const startRename = (deck: Deck) => {
    setRenamingId(deck.id);
    setRenameDraft(deck.name || '');
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = (deckId: string) => {
    onRenameDeck(deckId, renameDraft);
    setRenamingId(null);
    setRenameDraft('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#031018]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Decks"
      onClick={() => {
        cancelRename();
        onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#16425b] bg-[#082233] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-4">
          <div>
            <h2 className="text-xl font-bold text-white">Saved Decks</h2>
            <p className="mt-0.5 text-xs text-sky-200/75">
              Stored locally in your browser
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelRename();
              onClose();
            }}
            aria-label="Close saved decks"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => {
              cancelRename();
              onNewDeck();
              onClose();
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#2a6284] px-4 py-2.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
          >
            <Plus className="h-4 w-4" />
            Create Blank Deck
          </button>
        </div>

        <div className="cf-scroll mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
          {savedDecks.length === 0 ? (
            <div className="rounded-lg border border-[#14394f] bg-[#051824]/70 p-6 text-center">
              <p className="text-sm font-medium text-slate-200">No saved decks yet</p>
              <p className="mt-1 text-xs text-sky-200/70">
                Build a deck and click Save Deck to store it here.
              </p>
            </div>
          ) : (
            savedDecks.map((deck) => {
              const validation = validateDeck(deck);
              const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
              const isCurrent = deck.id === activeDeckId;
              const isRenaming = renamingId === deck.id;

              return (
                <div
                  key={deck.id}
                  className={`rounded-lg border p-4 transition-colors ${
                    isCurrent
                      ? 'border-sky-400/70 bg-sky-500/10'
                      : 'border-[#14394f] bg-[#051824]/70 hover:border-[#255573]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitRename(deck.id);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                cancelRename();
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
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 shrink-0"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            title="Cancel rename"
                            aria-label="Cancel rename"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#255573] text-sky-200/80 hover:border-sky-400 hover:text-white shrink-0"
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
                        <span>{leader ? leader.name : 'No Leader'}</span>
                        {leader && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{leader.series}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        validation.isValid ? 'text-emerald-400' : 'text-sky-300'
                      }`}
                    >
                      {validation.totalCards}/30 · {validation.isValid ? 'Legal' : 'Draft'}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#14394f] pt-3">
                    <span className="text-[11px] text-sky-200/50">
                      {new Date(deck.updatedAt).toLocaleDateString()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startRename(deck)}
                        title="Rename deck"
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#255573] px-2.5 text-xs text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateDeck(deck)}
                        title="Duplicate deck"
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#255573] px-2.5 text-xs text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDeck(deck.id)}
                        title="Delete deck"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#255573] text-sky-200/70 transition-colors hover:border-rose-500/60 hover:text-rose-300 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cancelRename();
                          onLoadDeck(deck);
                          onClose();
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Load
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
