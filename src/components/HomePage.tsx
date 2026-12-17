import React, { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Layers,
  Play,
  X,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { ALL_CLASSES, getCardById } from '@/src/data/cardCatalog';
import { ALT_ART_CARD_IMAGE_MAP } from '@/src/data/cardImages';
import { CardId } from '@/src/engine/types';

interface HomePageProps {
  savedDeckCount: number;
  onPlayNow: () => void;
  onPlayCpu: () => void;
  onPlayOnline: () => void;
  onOpenDeckbuilder: () => void;
  onOpenRules: () => void;
}

const FEATURED_CARD_CONFIG: { id: CardId; tilt: string; offset: string }[] = [
  { id: '014', tilt: '-rotate-10', offset: 'translate-y-5' },
  { id: '052', tilt: '-rotate-5', offset: 'translate-y-2' },
  { id: '064', tilt: 'rotate-0', offset: '-translate-y-1 z-10' },
  { id: '076', tilt: 'rotate-5', offset: 'translate-y-2' },
  { id: '081', tilt: 'rotate-10', offset: 'translate-y-5' },
];

export const HomePage: React.FC<HomePageProps> = ({
  onPlayNow,
  onPlayCpu,
  onPlayOnline,
  onOpenDeckbuilder,
  onOpenRules,
}) => {
  const [inspectCardId, setInspectCardId] = useState<CardId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({ 0: false, 1: false });
  const inspectedCard = inspectCardId ? getCardById(inspectCardId) ?? null : null;

  useEffect(() => {
    if (!aboutOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAboutOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aboutOpen]);

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative overflow-hidden">
      {/* Subtle radial atmosphere (navy & sky only, zero yellow) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-radial-[at_70%_20%] from-sky-500/14 via-[#072030]/40 to-transparent"
      />

      <div className="relative mx-auto max-w-[1440px] px-4 pt-10 pb-14 sm:px-6 lg:pt-14">
        {/* Hero Split */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Left Hero Copy & Focal CTA */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32 }}
            className="lg:col-span-6"
          >
            <h1 className="inline-block">
              <div className="relative inline-block">
                <motion.div
                  aria-hidden="true"
                  animate={{
                    x: [-22, 24, -22],
                    y: [-3, 4, -3],
                    opacity: [0.45, 0.78, 0.45],
                    scale: [0.96, 1.05, 0.96],
                  }}
                  transition={{
                    duration: 9,
                    ease: 'easeInOut',
                    repeat: Infinity,
                  }}
                  className="pointer-events-none absolute -inset-x-6 inset-y-1 rounded-full bg-radial from-sky-400/24 via-cyan-300/10 to-transparent blur-2xl"
                />
                <img
                  src="/assets/aistudio/CoreLogo_0dad5085.webp"
                  alt="Core"
                  referrerPolicy="no-referrer"
                  className="relative z-10 h-24 w-auto object-contain sm:h-28 lg:h-32 select-none drop-shadow-[0_10px_28px_rgba(2,10,18,0.65)]"
                />
              </div>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-sky-100/85 sm:text-lg">
              Build decks and play against a friend or CPU!
            </p>

            {/* Action Row */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onPlayNow}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-sky-500 px-6 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition-colors hover:bg-sky-400 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                Play Now
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onOpenDeckbuilder}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[#1f4b66] bg-[#072030] px-5 text-sm font-semibold text-white transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] whitespace-nowrap"
              >
                <Layers className="h-4 w-4 text-sky-400" />
                Open Deckbuilder
              </motion.button>

              <button
                type="button"
                onClick={onOpenRules}
                className="inline-flex h-12 items-center gap-1.5 px-3 text-sm font-semibold text-sky-200/85 underline-offset-4 transition-colors hover:text-white hover:underline whitespace-nowrap"
              >
                <BookOpen className="h-4 w-4 text-sky-400" />
                Rulebook
              </button>
            </div>

            {/* 7 Official Class Emblems */}
            <div className="mt-9 border-t border-[#14394f] pt-5">
              <div className="flex flex-wrap items-center gap-4">
                {ALL_CLASSES.map((cls) => (
                  <div
                    key={cls}
                    className="group flex items-center gap-2 text-xs font-medium text-sky-100/85"
                  >
                    <ClassIcon
                      characterClass={cls}
                      className="h-6 w-6 ring-1 ring-white/15 transition-transform duration-150 group-hover:scale-110"
                    />
                    <span>{cls}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>

          {/* Right Hero: Playful Fanned Card Showcase */}
          <div className="relative lg:col-span-6">
            <div className="relative mx-auto flex min-h-[320px] max-w-xl items-center justify-center rounded-2xl border border-[#163f57] bg-radial-[at_50%_55%] from-[#0b3148] via-[#061c2a] to-[#041520] px-4 py-10 shadow-2xl sm:min-h-[370px]">
              {/* 5-Card Interactive Fan */}
              <div className="flex items-center justify-center -space-x-7 sm:-space-x-5">
                {FEATURED_CARD_CONFIG.map(({ id, tilt, offset }, index) => {
                  const card = getCardById(id);
                  if (!card) return null;
                  return (
                    <motion.button
                      key={id}
                      type="button"
                      onClick={() => setInspectCardId(id)}
                      aria-label={`Inspect ${card.name}`}
                      initial={{ opacity: 0, y: 28, scale: 0.85 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        delay: 0.08 + index * 0.055,
                        type: 'spring',
                        stiffness: 380,
                        damping: 26,
                      }}
                      className={`group relative w-24 sm:w-28 md:w-32 shrink-0 rounded-xl transition-transform duration-200 hover:z-30 hover:-translate-y-4 hover:rotate-0 hover:scale-105 focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-sky-400 ${tilt} ${offset}`}
                    >
                      <motion.div
                        animate={{
                          y: [0, -16, 0],
                          scale: [1, 1.035, 1],
                        }}
                        transition={{
                          duration: 1.6,
                          times: [0, 0.45, 1],
                          ease: 'easeInOut',
                          delay: 0.45 + index * 0.18,
                          repeat: Infinity,
                          repeatDelay: 8.4,
                        }}
                      >
                        <CardVisual
                          card={card}
                          size="md"
                          className="shadow-[0_14px_30px_rgba(2,10,18,0.75)] ring-1 ring-white/15 group-hover:ring-2 group-hover:ring-sky-400"
                        />
                      </motion.div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Playbook / Quick Launch Strip */}
        <section className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* Play vs CPU — Apocalypse Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['067']}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[53%_25%] origin-[53%_25%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-lg font-bold text-white drop-shadow-sm">Play vs. CPU</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-sky-100/85 drop-shadow-sm">
                Battle against a CPU opponent.
              </p>
            </div>
            <button
              type="button"
              onClick={onPlayCpu}
              className="relative z-10 mt-5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200"
            >
              CPU Battle
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Play Online P2P — Ryomen Sukuna Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['044']}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[50%_33%] origin-[50%_33%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-lg font-bold text-white drop-shadow-sm">Play Online (P2P)</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-sky-100/85 drop-shadow-sm">
                Create or join a room to battle against an opponent online!
              </p>
            </div>
            <button
              type="button"
              onClick={onPlayOnline}
              className="relative z-10 mt-5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200"
            >
              Host or Join Room
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Deckbuilder — Power of the Ancestors Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['005']}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[53%_33%] origin-[53%_33%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-lg font-bold text-white drop-shadow-sm">Deckbuilder</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-sky-100/85 drop-shadow-sm">
                Build, save, or share your decks!
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenDeckbuilder}
              className="relative z-10 mt-5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200"
            >
              Build Your Deck
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      </div>

      <CardZoomModal
        card={inspectedCard}
        mode="play"
        onClose={() => setInspectCardId(null)}
        quantityInDeck={0}
        isLeader={false}
        canAdd={false}
        onAdd={() => {}}
        onRemove={() => {}}
        onSetLeader={() => {}}
      />

      {/* Bottom-Right Firlest '?' Button -> About Core Modal */}
      <button
        type="button"
        onClick={() => setAboutOpen(true)}
        aria-label="About Core"
        title="About Core"
        className="fixed right-5 bottom-5 z-20 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030]/95 shadow-lg backdrop-blur-sm transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <span className="font-logo text-xl font-bold leading-none text-sky-200">
          ?
        </span>
      </button>

      {/* About Core Modal */}
      {aboutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="About Core"
          onClick={() => setAboutOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-xl rounded-xl border border-[#1d4862] bg-[#082233] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-3.5">
              <h2 className="font-logo text-2xl font-bold tracking-wider text-white">
                About Core
              </h2>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                aria-label="Close About Core"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Text Box 1 */}
              <div className="min-h-[88px] rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  About the Game
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-sky-100/75">
                  Core description coming soon.
                </p>
              </div>

              {/* Text Box 2 */}
              <div className="min-h-[88px] rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  About Core Forge
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-sky-100/75">
                  More information coming soon.
                </p>
              </div>

              {/* 2 FAQ Dropdowns */}
              <div className="space-y-2 pt-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200/80">
                  FAQ
                </h3>

                {[0, 1].map((idx) => {
                  const isExpanded = Boolean(openFaq[idx]);
                  return (
                    <div
                      key={idx}
                      className="overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setOpenFaq((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-white transition-colors hover:bg-[#072030]"
                      >
                        <span>FAQ Question {idx + 1}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-sky-300 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isExpanded && (
                        <div className="border-t border-[#14394f] px-4 py-3 text-xs leading-relaxed text-sky-100/75">
                          Answer {idx + 1} coming soon.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
    </MotionConfig>
  );
};
