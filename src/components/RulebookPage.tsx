import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';

interface RulebookPageInfo {
  pageNumber: number;
  title: string;
  imageUrl: string;
}

const RULEBOOK_PAGES: RulebookPageInfo[] = [
  {
    pageNumber: 1,
    title: 'Cover',
    imageUrl: '/rulebook/page-1.png',
  },
  {
    pageNumber: 2,
    title: 'Card Types & Classes',
    imageUrl: '/rulebook/page-2.png',
  },
  {
    pageNumber: 3,
    title: 'Gameplay & Turn Structure',
    imageUrl: '/rulebook/page-3.png',
  },
  {
    pageNumber: 4,
    title: 'Deckbuilding',
    imageUrl: '/rulebook/page-4.png',
  },
  {
    pageNumber: 5,
    title: 'Character Card Breakdown',
    imageUrl: '/rulebook/page-5.png',
  },
  {
    pageNumber: 6,
    title: 'Terminology',
    imageUrl: '/rulebook/page-6.png',
  },
  {
    pageNumber: 7,
    title: 'Rule Clarifications',
    imageUrl: '/rulebook/page-7.png',
  },
];

interface RulebookPageProps {
  onBackToDeckbuilder: () => void;
}

export const RulebookPage: React.FC<RulebookPageProps> = ({
  onBackToDeckbuilder,
}) => {
  const [activePage, setActivePage] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const currentPageObj =
    RULEBOOK_PAGES.find((p) => p.pageNumber === activePage) ?? RULEBOOK_PAGES[0];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
      } else if (e.key === 'ArrowLeft') {
        setActivePage((p) => Math.max(1, p - 1));
      } else if (e.key === 'ArrowRight') {
        setActivePage((p) => Math.min(RULEBOOK_PAGES.length, p + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6">
      {/* Header & Controls */}
      <div className="rounded-xl border border-[#16425b] bg-[#082233] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-2xl font-bold text-white">
            Core Rulebook &amp; How to Play
          </h1>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#041520] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <Maximize2 className="h-3.5 w-3.5 text-sky-300" />
              Fullscreen
            </button>

            <a
              href="/assets/aistudio/Core_Rulebook_8b6eebf6.pdf"
              download="Core_Rulebook.pdf"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              PDF
            </a>

            <button
              type="button"
              onClick={onBackToDeckbuilder}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Deckbuilder
            </button>
          </div>
        </div>

        {/* Page Jump Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#14394f] pt-3">
          {RULEBOOK_PAGES.map((p) => (
            <button
              key={p.pageNumber}
              type="button"
              onClick={() => setActivePage(p.pageNumber)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activePage === p.pageNumber
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'bg-[#041520] text-sky-100/80 hover:bg-[#0f344a] hover:text-white'
              }`}
            >
              <span className="font-mono tabular-nums mr-1 opacity-75">{p.pageNumber}.</span>
              {p.title}
            </button>
          ))}
        </div>
      </div>

      {/* Single-Page Rulebook Display */}
      <div className="mt-6">
        <section
          aria-label={`Rulebook Page ${currentPageObj.pageNumber}: ${currentPageObj.title}`}
          className="overflow-hidden rounded-xl border border-[#16425b] bg-[#082233] shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#14394f] px-4 py-2.5 text-xs">
            <button
              type="button"
              disabled={activePage <= 1}
              onClick={() => setActivePage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-[#255573] px-2.5 py-1 text-xs font-medium text-sky-100 hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>

            <div className="text-center">
              <span className="font-semibold text-white">
                {currentPageObj.title}
              </span>
              <span className="ml-2 font-mono text-sky-300 tabular-nums">
                ({currentPageObj.pageNumber} / {RULEBOOK_PAGES.length})
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activePage >= RULEBOOK_PAGES.length}
                onClick={() =>
                  setActivePage((p) => Math.min(RULEBOOK_PAGES.length, p + 1))
                }
                className="inline-flex items-center gap-1 rounded-md border border-[#255573] px-2.5 py-1 text-xs font-medium text-sky-100 hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                title="View page in fullscreen"
                aria-label="View page in fullscreen"
                className="inline-flex items-center justify-center rounded-md border border-[#255573] p-1 text-sky-200 hover:border-sky-400 hover:text-white"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="bg-white">
            <img
              src={currentPageObj.imageUrl}
              alt={`Core Rulebook Page ${currentPageObj.pageNumber}: ${currentPageObj.title}`}
              className="mx-auto block w-full max-w-[850px]"
            />
          </div>
        </section>
      </div>

      {/* Fullscreen Reader Overlay */}
      {isFullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fullscreen Rulebook Page ${currentPageObj.pageNumber}: ${currentPageObj.title}`}
          className="fixed inset-0 z-50 flex flex-col bg-[#031018]/96 backdrop-blur-md"
          onClick={() => setIsFullscreen(false)}
        >
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[#16425b] bg-[#061c2a] px-4 py-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activePage <= 1}
                onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#255573] bg-[#041520] px-2.5 text-xs font-medium text-sky-100 hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={activePage >= RULEBOOK_PAGES.length}
                onClick={() =>
                  setActivePage((p) => Math.min(RULEBOOK_PAGES.length, p + 1))
                }
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#255573] bg-[#041520] px-2.5 text-xs font-medium text-sky-100 hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="text-center text-xs sm:text-sm">
              <span className="font-semibold text-white">{currentPageObj.title}</span>
              <span className="ml-2 font-mono text-sky-300 tabular-nums">
                ({currentPageObj.pageNumber} / {RULEBOOK_PAGES.length})
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#255573] bg-[#041520] px-3 text-xs font-semibold text-sky-100 hover:border-sky-400 hover:text-white"
              >
                <Minimize2 className="h-3.5 w-3.5 text-sky-300" />
                Exit Fullscreen
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                aria-label="Close fullscreen"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sky-200/75 hover:bg-[#0f344a] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="flex min-h-0 flex-1 items-center justify-center p-3 sm:p-5"
            onClick={() => setIsFullscreen(false)}
          >
            <img
              src={currentPageObj.imageUrl}
              alt={`Core Rulebook Page ${currentPageObj.pageNumber}: ${currentPageObj.title}`}
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
