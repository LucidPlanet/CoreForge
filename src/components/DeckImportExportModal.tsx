import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useAltArt } from '@/src/context/AltArtContext';
import { exportDeckAsText, importDeckFromText } from '@/src/engine/deckCodec';
import { Deck } from '@/src/engine/types';
import {
  RenderedDeckGridImage,
  computeDeckExportMetrics,
  downloadDecklistImage,
  renderDecklistGridImage,
} from '@/src/utils/deckImageExport';

interface DeckImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: Deck;
  playerName?: string;
  onImportDeck: (parsed: {
    name: string | null;
    leaderId: string | null;
    entries: { cardId: string; quantity: number }[];
  }) => void;
}

export const DeckImportExportModal: React.FC<DeckImportExportModalProps> = ({
  isOpen,
  onClose,
  deck,
  playerName = '',
  onImportDeck,
}) => {
  const { altArtCards } = useAltArt();
  const [activeTab, setActiveTab] = useState<'export' | 'image' | 'import'>('export');
  const [importText, setImportText] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const [renderedImage, setRenderedImage] = useState<RenderedDeckGridImage | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageCopied, setImageCopied] = useState(false);
  const [renderNonce, setRenderNonce] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const exportedText = exportDeckAsText(deck);
  const metrics = computeDeckExportMetrics(deck);

  useEffect(() => {
    if (!isOpen) return;
    setWarnings([]);
    setCopied(false);
    setImageCopied(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'image') return;
    let cancelled = false;
    setImageLoading(true);
    setImageError(null);

    renderDecklistGridImage({
      deck,
      playerName,
      altArtCards,
    })
      .then((res) => {
        if (!cancelled) {
          setRenderedImage(res);
          setImageLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setImageError(
            err instanceof Error ? err.message : 'Unable to generate decklist image.'
          );
          setImageLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, deck, playerName, altArtCards, renderNonce]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Selectable textarea fallback
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (deck.name || 'core-deck').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    link.href = url;
    link.download = `${safeName}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadImage = () => {
    if (!renderedImage) return;
    downloadDecklistImage(renderedImage.blob, deck.name);
  };

  const supportsClipboardImage =
    typeof navigator !== 'undefined' &&
    typeof ClipboardItem !== 'undefined' &&
    Boolean(navigator.clipboard?.write);

  const handleCopyImage = async () => {
    if (!renderedImage || !supportsClipboardImage) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': renderedImage.blob }),
      ]);
      setImageCopied(true);
      window.setTimeout(() => setImageCopied(false), 2000);
    } catch {
      setImageError('Clipboard image copy is blocked in this browser — use Download .png.');
    }
  };

  const handleUploadTxtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      setWarnings([]);
    } catch {
      setWarnings(['Could not read that .txt file. Please try another file or paste the list manually.']);
    }
  };

  const handleApplyImport = () => {
    const result = importDeckFromText(importText);
    if (result.warnings.length > 0 && result.entries.length === 0 && !result.leaderId) {
      setWarnings(result.warnings);
      return;
    }
    onImportDeck({
      name: result.name,
      leaderId: result.leaderId,
      entries: result.entries,
    });
    if (result.warnings.length > 0) {
      setWarnings(result.warnings);
    } else {
      setImportText('');
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Import or Export Deck"
      onClick={onClose}
    >
      <div
        className={`w-full rounded-xl border border-[#1d4862] bg-[#082233] p-4 sm:p-6 shadow-2xl transition-[max-width] duration-150 ${
          activeTab === 'image' ? 'max-w-3xl' : 'max-w-xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-4">
          <h2 className="text-xl font-bold text-white">
            Import &amp; Export Deck
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mt-4 flex w-full gap-0.5 rounded-lg bg-[#051824] p-1 sm:inline-flex sm:w-auto sm:gap-0">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`inline-flex flex-1 items-center justify-center rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap sm:flex-none sm:px-4 sm:text-xs ${
              activeTab === 'export'
                ? 'bg-[#0f344a] text-sky-300'
                : 'text-sky-200/70 hover:text-white'
            }`}
          >
            Export Text
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('image')}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap sm:flex-none sm:gap-1.5 sm:px-4 sm:text-xs ${
              activeTab === 'image'
                ? 'bg-[#0f344a] text-sky-300'
                : 'text-sky-200/70 hover:text-white'
            }`}
          >
            <ImageIcon className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
            Export Image
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`inline-flex flex-1 items-center justify-center rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap sm:flex-none sm:px-4 sm:text-xs ${
              activeTab === 'import'
                ? 'bg-[#0f344a] text-sky-300'
                : 'text-sky-200/70 hover:text-white'
            }`}
          >
            Import Text
          </button>
        </div>

        {activeTab === 'export' ? (
          <div className="mt-4">
            <p className="text-xs text-sky-200/75">
              Copy or download this text list to share or back up your deck.
            </p>
            <textarea
              readOnly
              value={exportedText}
              rows={12}
              className="mt-3 w-full rounded-lg border border-[#1d4862] bg-[#041520] p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-sky-400 focus:outline-none"
            />
            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-2 rounded-lg border border-[#255573] px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                Download .txt
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy Decklist'}
              </button>
            </div>
          </div>
        ) : activeTab === 'image' ? (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sky-200/75">
              <span>
                Stylized decklist sheet for{' '}
                <strong className="text-white">{metrics.deckName}</strong> ·{' '}
                {metrics.validation.totalCards}/30 cards · Player:{' '}
                <strong className="text-sky-200">{playerName.trim() || 'Guest'}</strong>
              </span>
              {renderedImage && (
                <span className="font-mono text-[11px] text-sky-300/80 tabular-nums">
                  {renderedImage.width} × {renderedImage.height} PNG
                </span>
              )}
            </div>

            <div className="mt-3 flex max-h-[58vh] min-h-[240px] items-center justify-center overflow-auto rounded-xl border border-[#1d4862] bg-[#041520] p-3 cf-scroll">
              {imageLoading ? (
                <div className="flex flex-col items-center gap-2 py-12 text-xs text-sky-200/75">
                  <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                  <span>Rendering high-resolution decklist grid…</span>
                </div>
              ) : imageError ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center text-xs text-rose-200">
                  <p>{imageError}</p>
                  <button
                    type="button"
                    onClick={() => setRenderNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#255573] bg-[#072030] px-3 py-1.5 font-semibold text-sky-100 hover:border-sky-400"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Render
                  </button>
                </div>
              ) : renderedImage ? (
                <img
                  src={renderedImage.dataUrl}
                  alt={`${metrics.deckName} decklist grid`}
                  className="max-h-full w-full rounded-lg object-contain shadow-lg"
                />
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={imageLoading}
                onClick={() => setRenderNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#051824] px-3 py-2 text-xs font-semibold text-sky-200/80 transition-colors hover:border-sky-400 hover:text-white disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                {supportsClipboardImage && (
                  <button
                    type="button"
                    disabled={!renderedImage || imageLoading}
                    onClick={handleCopyImage}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#255573] px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    {imageCopied ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {imageCopied ? 'Copied PNG' : 'Copy Image'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!renderedImage || imageLoading}
                  onClick={handleDownloadImage}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" />
                  Download .png
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-xs text-sky-200/75">
              Paste a decklist below. Supports lines like <code className="font-mono text-sky-200">Leader: 033 Ozpin</code> and <code className="font-mono text-sky-200">2x 029 Ruby Rose</code>.
            </p>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`Name: My Core Deck\nLeader: 033 Ozpin\n\n2x 033 Ozpin\n2x 031 Cinder Fall`}
              rows={12}
              className="mt-3 w-full rounded-lg border border-[#1d4862] bg-[#041520] p-3 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
            {warnings.length > 0 && (
              <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                <p className="font-semibold">Import notices:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,text/plain"
              onChange={handleUploadTxtFile}
              className="hidden"
            />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#255573] px-3.5 py-2 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                <FileText className="h-4 w-4 shrink-0" />
                Upload .txt
              </button>
              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#255573] px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:bg-[#0f344a] whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!importText.trim()}
                  onClick={handleApplyImport}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-[#103044] disabled:text-sky-200/40 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-4 w-4" />
                  Load Imported Deck
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
