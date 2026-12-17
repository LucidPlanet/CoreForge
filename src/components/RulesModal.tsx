import React from 'react';
import { X } from 'lucide-react';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Core Deckbuilding and Card Rules"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#1d4862] bg-[#082233] p-6 shadow-2xl cf-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-4">
          <h2 className="text-xl font-bold text-white">
            Deckbuilding Rules &amp; Controls
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-200">
          <section>
            <h3 className="text-base font-semibold text-white">Deckbuilder Controls</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-white">Left-click</strong> a card to add 1 copy to your deck (up to 2 copies).
              </li>
              <li>
                <strong className="text-white">Right-click</strong> a card to remove 1 copy from your deck.
              </li>
              <li>
                <strong className="text-white">Hover a card + press Q</strong> to open its zoomed preview (or enable <strong className="text-sky-300">Auto-Zoom</strong> in the toolbar to preview automatically on hover).
              </li>
            </ul>
          </section>

          <section className="border-t border-[#14394f] pt-4">
            <h3 className="text-base font-semibold text-white">Deckbuilding Rules</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-white">Deck Leader:</strong> Choose any Core Character or Character Form on the Leader Selection screen. Your Deck Leader <strong className="text-sky-300">must be included in your 30-card deck</strong> (1–2 copies).
              </li>
              <li>
                <strong className="text-white">Deck Size &amp; Copies:</strong> Your deck must contain exactly <strong className="text-sky-300">30 cards</strong>, with at most <strong className="text-sky-300">2 copies</strong> of any card.
              </li>
              <li>
                <strong className="text-white">Characters:</strong> Core Characters and Character Forms must share either your Deck Leader&apos;s <strong className="text-white">series</strong> or <strong className="text-white">class</strong>.
              </li>
              <li>
                <strong className="text-white">Action &amp; Reaction Cards:</strong> Must come from your Deck Leader&apos;s series, plus up to <strong className="text-sky-300">8 off-series</strong> Action/Reaction cards (including <strong className="text-white">Core</strong> series cards).
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
