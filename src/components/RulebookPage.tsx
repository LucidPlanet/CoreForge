import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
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
  const [viewMode, setViewMode] = useState<'all' | 'single'>('all');
  const [activePage, setActivePage] = useState<number>(1);

  const currentPageObj =
    RULEBOOK_PAGES.find((p) => p.pageNumber === activePage) ?? RULEBOOK_PAGES[0];

  const handleSelectPage = (pageNum: number) => {
    setActivePage(pageNum);
    if (viewMode === 'all') {
      const el = document.getElementById(`rulebook-page-${pageNum}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6">
      {/* Header & Controls */}
      <div className="rounded-xl border border-[#16425b] bg-[#082233] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-sky-300 uppercase">
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Official Core Rulebook</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold text-white">
              Core Rulebook &amp; How to Play
            </h1>
            <p className="mt-1 text-xs text-sky-100/75">
              All 7 pages from the official rulebook by LucidPlanet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex rounded-lg bg-[#041520] p-1">
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'all'
                    ? 'bg-[#0f344a] text-sky-300'
                    : 'text-sky-200/70 hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                All Pages
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'single'
                    ? 'bg-[#0f344a] text-sky-300'
                    : 'text-sky-200/70 hover:text-white'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Single Page
              </button>
            </div>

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
              onClick={() => handleSelectPage(p.pageNumber)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'single' && activePage === p.pageNumber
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

      {/* Rulebook Pages Display */}
      {viewMode === 'all' ? (
        <div className="mt-6 space-y-8">
          {RULEBOOK_PAGES.map((page) => (
            <section
              key={page.pageNumber}
              id={`rulebook-page-${page.pageNumber}`}
              aria-label={`Rulebook Page ${page.pageNumber}: ${page.title}`}
              className="scroll-mt-24 overflow-hidden rounded-xl border border-[#16425b] bg-[#082233] shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#14394f] px-4 py-2.5 text-xs">
                <span className="font-semibold text-white">{page.title}</span>
                <span className="font-mono text-sky-300 tabular-nums">
                  Page {page.pageNumber} of {RULEBOOK_PAGES.length}
                </span>
              </div>
              <div className="bg-white">
                <img
                  src={page.imageUrl}
                  alt={`Core Rulebook Page ${page.pageNumber}: ${page.title}`}
                  className="mx-auto block w-full max-w-[850px]"
                  loading={page.pageNumber <= 2 ? 'eager' : 'lazy'}
                />
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-6">
          <section
            aria-label={`Rulebook Page ${currentPageObj.pageNumber}: ${currentPageObj.title}`}
            className="overflow-hidden rounded-xl border border-[#16425b] bg-[#082233] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#14394f] px-4 py-2.5 text-xs">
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
      )}
    </div>
  );
};
