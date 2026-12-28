import React, { useEffect, useRef, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ExternalLink,
  Layers,
  Link2,
  Newspaper,
  Play,
  X,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { ALL_CLASSES, getCardById } from '@/src/data/cardCatalog';
import { ALT_ART_CARD_IMAGE_MAP } from '@/src/data/cardImages';
import {
  NEWS_POSTS,
  NEWS_READ_STORAGE_KEY,
  NEWS_SEEN_STORAGE_KEY,
  NewsPost,
  loadStoredNewsIds,
  saveStoredNewsIds,
} from '@/src/data/news';
import { CardId } from '@/src/engine/types';
import { HomeLogoStyle } from '@/src/utils/preferencesStorage';

interface HomePageProps {
  savedDeckCount: number;
  homeLogo?: HomeLogoStyle;
  onPlayNow: () => void;
  onPlayCpu: () => void;
  onPlayOnline: () => void;
  onOpenDeckbuilder: () => void;
  onOpenRules: () => void;
}

const FEATURED_CARD_CONFIG: { id: CardId; tilt: string; offset: string }[] = [
  { id: '014', tilt: '-rotate-10', offset: 'translate-y-5 z-0' },
  { id: '052', tilt: '-rotate-5', offset: 'translate-y-2 z-10' },
  { id: '064', tilt: 'rotate-0', offset: '-translate-y-1 z-20' },
  { id: '076', tilt: 'rotate-5', offset: 'translate-y-2 z-10' },
  { id: '081', tilt: 'rotate-10', offset: 'translate-y-5 z-0' },
];

export const HomePage: React.FC<HomePageProps> = ({
  homeLogo = 'core-forge',
  onPlayNow,
  onPlayCpu,
  onPlayOnline,
  onOpenDeckbuilder,
  onOpenRules,
}) => {
  const [inspectCardId, setInspectCardId] = useState<CardId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [newsOpen, setNewsOpen] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [seenNewsIds, setSeenNewsIds] = useState<string[]>(() =>
    loadStoredNewsIds(NEWS_SEEN_STORAGE_KEY)
  );
  const [readNewsIds, setReadNewsIds] = useState<string[]>(() =>
    loadStoredNewsIds(NEWS_READ_STORAGE_KEY)
  );
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [openDropdowns, setOpenDropdowns] = useState<Record<string, boolean>>({});
  const inspectedCard = inspectCardId ? getCardById(inspectCardId) ?? null : null;
  const selectedPost: NewsPost | null = selectedPostId
    ? NEWS_POSTS.find((p) => p.id === selectedPostId) ?? null
    : null;
  const hasUnseenNews = NEWS_POSTS.some((p) => !seenNewsIds.includes(p.id));
  const hasUnreadNews = NEWS_POSTS.some((p) => !readNewsIds.includes(p.id));

  const setNewsQueryParam = (postId: string | null) => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (postId) {
        url.searchParams.set('news', postId);
      } else {
        url.searchParams.delete('news');
      }
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history errors in restricted frames
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const paramId = new URLSearchParams(window.location.search).get('news')?.trim();
      if (!paramId) return;
      const target = NEWS_POSTS.find((p) => p.id === paramId);
      if (!target) return;
      setNewsOpen(true);
      setSelectedPostId(target.id);
      const allIds = NEWS_POSTS.map((p) => p.id);
      setSeenNewsIds((prev) => {
        const next = Array.from(new Set([...prev, ...allIds]));
        saveStoredNewsIds(NEWS_SEEN_STORAGE_KEY, next);
        return next;
      });
      setReadNewsIds((prev) => {
        if (prev.includes(target.id)) return prev;
        const next = [...prev, target.id];
        saveStoredNewsIds(NEWS_READ_STORAGE_KEY, next);
        return next;
      });
    } catch {
      // Ignore URL parsing errors
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSharePost = async (postId: string) => {
    const shareUrl = `https://playcore.here/?news=${encodeURIComponent(postId)}`;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedPostId(postId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPostId(null);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const markAllNewsSeen = () => {
    const allIds = NEWS_POSTS.map((p) => p.id);
    setSeenNewsIds((prev) => {
      const next = Array.from(new Set([...prev, ...allIds]));
      saveStoredNewsIds(NEWS_SEEN_STORAGE_KEY, next);
      return next;
    });
  };

  const markPostAsRead = (postId: string) => {
    setReadNewsIds((prev) => {
      if (prev.includes(postId)) return prev;
      const next = [...prev, postId];
      saveStoredNewsIds(NEWS_READ_STORAGE_KEY, next);
      return next;
    });
  };

  const markAllNewsRead = () => {
    const allIds = NEWS_POSTS.map((p) => p.id);
    setSeenNewsIds((prev) => {
      const next = Array.from(new Set([...prev, ...allIds]));
      saveStoredNewsIds(NEWS_SEEN_STORAGE_KEY, next);
      return next;
    });
    setReadNewsIds((prev) => {
      const next = Array.from(new Set([...prev, ...allIds]));
      saveStoredNewsIds(NEWS_READ_STORAGE_KEY, next);
      return next;
    });
  };

  const toggleDropdown = (key: string) => {
    setOpenDropdowns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (!aboutOpen && !newsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAboutOpen(false);
        setNewsOpen(false);
        setSelectedPostId(null);
        setNewsQueryParam(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aboutOpen, newsOpen]);

  const closeNewsModal = () => {
    setNewsOpen(false);
    setSelectedPostId(null);
    setCopiedPostId(null);
    setNewsQueryParam(null);
  };

  const renderNewsBanner = (post: NewsPost) => {
    if (post.image) {
      return (
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-lg border border-[#1a435c] bg-[#041520]">
          <img
            src={post.image}
            alt={post.imageAlt ?? post.title}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      );
    }

    return (
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-lg border border-[#1a435c] bg-radial-[at_50%_45%] from-[#0d3b56] via-[#061c2a] to-[#031018]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center -space-x-6 opacity-35"
        >
          {FEATURED_CARD_CONFIG.map(({ id, tilt }) => {
            const card = getCardById(id);
            if (!card) return null;
            return (
              <div key={id} className={`w-20 sm:w-24 shrink-0 ${tilt}`}>
                <CardVisual card={card} size="sm" />
              </div>
            );
          })}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#031018]/85 via-[#041520]/45 to-[#031018]/65"
        />
        <img
          src="/assets/aistudio/CoreLogo_0dad5085.webp"
          alt={post.imageAlt ?? post.title}
          referrerPolicy="no-referrer"
          className="relative z-10 h-16 w-auto object-contain select-none drop-shadow-[0_8px_24px_rgba(2,10,18,0.85)] sm:h-20"
        />
      </div>
    );
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative overflow-hidden">
      {/* Subtle radial atmosphere (navy & sky only, zero yellow) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-radial-[at_70%_20%] from-sky-500/14 via-[#072030]/40 to-transparent"
      />

      <div className="relative mx-auto max-w-[1440px] px-4 pt-6 pb-24 sm:px-6 sm:pt-10 sm:pb-14 lg:pt-14">
        {/* Hero Split */}
        <div className="grid grid-cols-1 items-center gap-6 sm:gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Left Hero Copy & Focal CTA */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32 }}
            className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left"
          >
            <h1 className="inline-block">
              <div
                className={`relative inline-block ${
                  homeLogo === 'original'
                    ? ''
                    : 'translate-x-2 sm:translate-x-3 lg:translate-x-4'
                }`}
              >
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
                {homeLogo === 'original' ? (
                  <img
                    src="/assets/aistudio/CoreLogo_0dad5085.webp"
                    alt="Core"
                    decoding="async"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    className="relative z-10 h-20 w-auto object-contain sm:h-28 lg:h-32 select-none drop-shadow-[0_10px_28px_rgba(2,10,18,0.65)]"
                  />
                ) : (
                  <img
                    src="/assets/aistudio/coreforge_cropped_265e8fd9.webp"
                    alt="Core Forge"
                    decoding="async"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    className="relative z-10 h-36 w-auto max-w-full object-contain sm:h-48 lg:h-56 select-none drop-shadow-[0_10px_24px_rgba(2,10,18,0.55)]"
                  />
                )}
              </div>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-sky-100/85 sm:mt-5 sm:max-w-xl sm:text-lg">
              Build decks and play against a friend or CPU!
            </p>

            {/* Action Row: full-width primary + balanced secondary pair on mobile */}
            <div className="mt-5 grid w-full max-w-sm grid-cols-2 gap-2.5 sm:mt-7 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap sm:items-center sm:gap-3">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onPlayNow}
                className="col-span-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-6 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition-colors hover:bg-sky-400 whitespace-nowrap sm:w-auto"
              >
                <Play className="h-4 w-4 fill-current" />
                Play Now
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onOpenDeckbuilder}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#1f4b66] bg-[#072030] px-4 text-xs font-semibold text-white transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] whitespace-nowrap sm:h-12 sm:px-5 sm:text-sm"
              >
                <Layers className="h-4 w-4 shrink-0 text-sky-400" />
                <span className="sm:hidden">Deckbuilder</span>
                <span className="hidden sm:inline">Open Deckbuilder</span>
              </motion.button>

              <button
                type="button"
                onClick={onOpenRules}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#163f57] bg-[#061c2a]/70 px-4 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400/70 hover:text-white whitespace-nowrap sm:h-12 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-3 sm:text-sm sm:underline-offset-4 sm:hover:underline"
              >
                <BookOpen className="h-4 w-4 shrink-0 text-sky-400" />
                Rulebook
              </button>
            </div>

            {/* 7 Official Class Emblems (desktop placement inside left column) */}
            <div className="mt-9 hidden w-full border-t border-[#14394f] pt-5 lg:block">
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
            <div className="relative mx-auto flex min-h-[215px] max-w-xl items-center justify-center overflow-hidden rounded-2xl border border-[#163f57] bg-radial-[at_50%_55%] from-[#0b3148] via-[#061c2a] to-[#041520] px-2 py-7 shadow-2xl sm:min-h-[370px] sm:overflow-visible sm:px-4 sm:py-10">
              {/* 5-Card Interactive Fan */}
              <div className="flex items-center justify-center -space-x-6 sm:-space-x-5">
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
                      className={`group relative w-20 sm:w-28 md:w-32 shrink-0 rounded-xl transition-transform duration-200 hover:z-30 hover:-translate-y-4 hover:rotate-0 hover:scale-105 focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-sky-400 ${tilt} ${offset}`}
                    >
                      <motion.div
                        animate={{
                          y: [0, -14, 0],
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

          {/* 7 Official Class Emblems (mobile placement below showcase so cards stay above the fold) */}
          <div className="border-t border-[#14394f] pt-4 lg:hidden">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5">
              {ALL_CLASSES.map((cls) => (
                <div
                  key={cls}
                  className="flex items-center gap-1.5 text-xs font-medium text-sky-100/85"
                >
                  <ClassIcon
                    characterClass={cls}
                    className="h-5 w-5 ring-1 ring-white/15"
                  />
                  <span>{cls}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Playbook / Quick Launch Strip */}
        <section className="mt-7 grid grid-cols-1 gap-3.5 sm:mt-12 sm:gap-5 md:grid-cols-3">
          {/* Play vs CPU — Apocalypse Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-4 sm:p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['067']}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[53%_25%] origin-[53%_25%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-base font-bold text-white drop-shadow-sm sm:text-lg">Play vs. CPU</h2>
              <p className="mt-1 text-xs leading-relaxed text-sky-100/85 drop-shadow-sm sm:mt-1.5 sm:text-sm">
                Battle against a CPU opponent.
              </p>
            </div>
            <button
              type="button"
              onClick={onPlayCpu}
              className="relative z-10 mt-3.5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200 sm:mt-5"
            >
              CPU Battle
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Play Online P2P — Ryomen Sukuna Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-4 sm:p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['044']}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[50%_33%] origin-[50%_33%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-base font-bold text-white drop-shadow-sm sm:text-lg">Play Online (P2P)</h2>
              <p className="mt-1 text-xs leading-relaxed text-sky-100/85 drop-shadow-sm sm:mt-1.5 sm:text-sm">
                Create or join a room to battle against an opponent online!
              </p>
            </div>
            <button
              type="button"
              onClick={onPlayOnline}
              className="relative z-10 mt-3.5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200 sm:mt-5"
            >
              Host or Join Room
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Deckbuilder — Power of the Ancestors Full Art */}
          <div className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[#14394f] bg-[#072030] p-4 sm:p-6 transition-colors hover:border-sky-500/50">
            <img
              src={ALT_ART_CARD_IMAGE_MAP['005']}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[53%_33%] origin-[53%_33%] scale-[1.65] opacity-28 transition-all duration-300 group-hover:scale-[1.72] group-hover:opacity-38"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041520]/90 via-[#041520]/62 to-[#041520]/30"
            />
            <div className="relative z-10">
              <h2 className="text-base font-bold text-white drop-shadow-sm sm:text-lg">Deckbuilder</h2>
              <p className="mt-1 text-xs leading-relaxed text-sky-100/85 drop-shadow-sm sm:mt-1.5 sm:text-sm">
                Build, save, or share your decks!
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenDeckbuilder}
              className="relative z-10 mt-3.5 inline-flex items-center gap-1.5 self-start text-sm font-bold text-sky-300 transition-colors hover:text-sky-200 sm:mt-5"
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

      {/* Bottom-Right Floating Discord, News & About Core Buttons */}
      <div className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-2.5 sm:right-5 sm:bottom-5">
        <a
          href="https://discord.com/invite/fvdTNwrkpB"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Join Discord"
          title="Join Discord"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030]/95 shadow-lg backdrop-blur-sm transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            className="h-5 w-5 text-sky-200"
          >
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
          </svg>
        </a>

        <button
          type="button"
          onClick={() => {
            setAboutOpen(false);
            setSelectedPostId(null);
            markAllNewsSeen();
            setNewsOpen(true);
          }}
          aria-label={hasUnseenNews ? 'News (new posts available)' : 'News'}
          title="News"
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030]/95 shadow-lg backdrop-blur-sm transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <Newspaper className="h-5 w-5 text-sky-200" />
          {hasUnseenNews && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-rose-500 ring-2 ring-[#072030]"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            closeNewsModal();
            setAboutOpen(true);
          }}
          aria-label="About Core"
          title="About Core"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030]/95 shadow-lg backdrop-blur-sm transition-colors hover:border-sky-400 hover:bg-[#0b2a3f] focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <span className="font-logo text-xl font-bold leading-none text-sky-200">
            ?
          </span>
        </button>
      </div>

      {/* News Modal */}
      {newsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="News"
          onClick={closeNewsModal}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl border border-[#1d4862] bg-[#082233] p-4 shadow-2xl sm:p-6"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#14394f] pb-3.5">
              <div className="flex items-center gap-2.5">
                {selectedPost ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPostId(null);
                      setCopiedPostId(null);
                      setNewsQueryParam(null);
                    }}
                    aria-label="Back to News"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200/80 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                ) : (
                  <Newspaper className="h-5 w-5 text-sky-300" />
                )}
                <h2 className="font-logo text-2xl font-bold tracking-wider text-white">
                  News
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {!selectedPost && (
                  <button
                    type="button"
                    disabled={!hasUnreadNews}
                    onClick={markAllNewsRead}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#061c2a] px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400/70 hover:text-white disabled:cursor-default disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                    Mark all as read
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeNewsModal}
                  aria-label="Close News"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-y-auto pr-1">
              {selectedPost ? (
                <article className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs font-medium text-sky-300/90">
                        {selectedPost.date}
                      </p>
                      <h3 className="mt-1 text-xl font-bold text-white">
                        {selectedPost.title}
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-sky-200/70">
                        Author: {selectedPost.author}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSharePost(selectedPost.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        copiedPostId === selectedPost.id
                          ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                          : 'border-[#1f4b66] bg-[#061c2a] text-sky-200 hover:border-sky-400/70 hover:text-white'
                      }`}
                    >
                      {copiedPostId === selectedPost.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Link copied!
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          Share link
                        </>
                      )}
                    </button>
                  </div>

                  {renderNewsBanner(selectedPost)}

                  <div className="space-y-3 rounded-xl border border-[#14394f] bg-[#041520]/80 p-4 text-sm leading-relaxed text-sky-100/85">
                    {selectedPost.body.map((block, idx) =>
                      block.type === 'paragraph' ? (
                        <p key={idx}>{block.text}</p>
                      ) : (
                        <div key={idx} className="space-y-1.5">
                          {block.heading && (
                            <p className="font-semibold text-white">{block.heading}</p>
                          )}
                          <ul className="list-disc space-y-1 pl-5 text-sky-100/85 marker:text-sky-400">
                            {block.items.map((item, itemIdx) => (
                              <li key={itemIdx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )
                    )}
                  </div>
                </article>
              ) : (
                <div className="space-y-4">
                  {NEWS_POSTS.map((post) => {
                    const isUnread = !readNewsIds.includes(post.id);
                    return (
                      <button
                        key={post.id}
                        type="button"
                        onClick={() => {
                          markPostAsRead(post.id);
                          setSelectedPostId(post.id);
                          setNewsQueryParam(post.id);
                        }}
                        className="group block w-full overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80 p-4 text-left transition-colors hover:border-sky-400/70 hover:bg-[#061c2a] focus-visible:outline-2 focus-visible:outline-sky-400"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-mono text-[11px] font-medium text-sky-300/90">
                                {post.date}
                              </p>
                              {isUnread && (
                                <span
                                  aria-label="Unread"
                                  className="h-2 w-2 rounded-full bg-rose-500"
                                />
                              )}
                            </div>
                            <h3 className="mt-1 text-base font-bold text-white transition-colors group-hover:text-sky-200">
                              {post.title}
                            </h3>
                            <p className="mt-0.5 text-xs font-medium text-sky-200/70">
                              Author: {post.author}
                            </p>
                          </div>
                          <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-sky-400 transition-transform duration-150 group-hover:translate-x-0.5" />
                        </div>
                        <div className="mt-3">{renderNewsBanner(post)}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}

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
            className="relative flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl border border-[#1d4862] bg-[#082233] p-4 shadow-2xl sm:p-6"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#14394f] pb-3.5">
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

            <div className="mt-4 space-y-4 overflow-y-auto pr-1">
              {/* Intro */}
              <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Intro
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-sky-100/85">
                  Core is a crossover card game based on the idea of upgrading characters to their Character Forms, generating Core Energy, and attacking your opponent to reduce their Core Health to 0 and shatter their Core!
                </p>
              </div>

              {/* About Me */}
              <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  About Me
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-sky-100/85">
                  Hi, I&apos;m Lucid! Core has been a passion project of mine since July 2026. I had always wanted to make a card game, ever since 6th grade when I made a Yu-Gi-Oh! knock off in Google Slides. For Core, I wanted to take elements from a few of my favorite card games and use them together to make something that&apos;s easy to pick up and fun to play. I&apos;m super proud of how it turned out! You can always message me for any feedback, questions, or concerns on Discord (lucidpl) :)
                </p>
              </div>

              {/* FAQ Dropdowns */}
              <div className="space-y-2 pt-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200/80">
                  FAQ
                </h3>

                {[
                  {
                    key: 'faq-0',
                    question: 'Is there a physical version of Core?',
                    answer:
                      "Not yet! I do have plans to make a few copies to share with friends locally. Due to the complications of the nature of the game, I don't think I'll be able to sell it to everyone.",
                  },
                  {
                    key: 'faq-1',
                    question: 'Will there be more cards?',
                    answer:
                      'Yes! Core will receive expansions that add new series, and add onto existing series eventually :)',
                  },
                ].map((item) => {
                  const isExpanded = Boolean(openDropdowns[item.key]);
                  return (
                    <div
                      key={item.key}
                      className="overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleDropdown(item.key)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-white transition-colors hover:bg-[#072030]"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-sky-300 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isExpanded && (
                        <div className="border-t border-[#14394f] px-4 py-3 text-xs leading-relaxed text-sky-100/85">
                          {item.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Tabletop Simulator Version */}
              <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Tabletop Simulator Version
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-sky-100/85">
                  If you want to play Core in a more traditional way, there&apos;s a TTS version on the Steam Workshop!
                </p>
                <a
                  href="https://steamcommunity.com/sharedfiles/filedetails/?id=3857771611"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 underline-offset-4 transition-colors hover:text-sky-200 hover:underline break-all"
                >
                  <span>https://steamcommunity.com/sharedfiles/filedetails/?id=3857771611</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              </div>

              {/* Disclaimers Dropdowns */}
              <div className="space-y-2 pt-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200/80">
                  Disclaimers
                </h3>

                {/* Art Credits */}
                <div className="overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80">
                  <button
                    type="button"
                    aria-expanded={Boolean(openDropdowns['art-credits'])}
                    onClick={() => toggleDropdown('art-credits')}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-white transition-colors hover:bg-[#072030]"
                  >
                    <span>Art Credits</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-sky-300 transition-transform duration-150 ${
                        openDropdowns['art-credits'] ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openDropdowns['art-credits'] && (
                    <div className="border-t border-[#14394f] px-4 py-3 text-xs leading-relaxed text-sky-100/85">
                      <p>
                        All card artwork is sourced from fan-art and such, and this spreadsheet contains credits!
                      </p>
                      <a
                        href="https://docs.google.com/spreadsheets/d/1BfkdU5TGEpqWeXoo0kvRP-oNM4KFviFdsGTbTpNtB3E/edit?usp=sharing"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 font-semibold text-sky-300 underline-offset-4 transition-colors hover:text-sky-200 hover:underline break-all"
                      >
                        <span>docs.google.com/spreadsheets/d/1BfkdU5TGEpqWeXoo0kvRP-oNM4KFviFdsGTbTpNtB3E/edit?usp=sharing</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>

                {/* Copyright Notice */}
                <div className="overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80">
                  <button
                    type="button"
                    aria-expanded={Boolean(openDropdowns['disclaimer-0'])}
                    onClick={() => toggleDropdown('disclaimer-0')}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-white transition-colors hover:bg-[#072030]"
                  >
                    <span>Copyright Notice</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-sky-300 transition-transform duration-150 ${
                        openDropdowns['disclaimer-0'] ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openDropdowns['disclaimer-0'] && (
                    <div className="border-t border-[#14394f] px-4 py-3 text-xs leading-relaxed text-sky-100/85">
                      Core is an unofficial, non-profit, 100% free-to-play fan project made for fun. We do not own the rights to any characters, franchises, or imagery used; all rights belong to their respective owners. For inquiries or removal requests, contact{' '}
                      <a
                        href="mailto:lucidplbusiness@gmail.com"
                        className="text-sky-300 underline underline-offset-2 hover:text-sky-200"
                      >
                        lucidplbusiness@gmail.com
                      </a>
                      .
                    </div>
                  )}
                </div>

                {/* AI Usage Disclaimer */}
                <div className="overflow-hidden rounded-xl border border-[#14394f] bg-[#041520]/80">
                  <button
                    type="button"
                    aria-expanded={Boolean(openDropdowns['disclaimer-1'])}
                    onClick={() => toggleDropdown('disclaimer-1')}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-white transition-colors hover:bg-[#072030]"
                  >
                    <span>AI Usage Disclaimer</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-sky-300 transition-transform duration-150 ${
                        openDropdowns['disclaimer-1'] ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openDropdowns['disclaimer-1'] && (
                    <div className="border-t border-[#14394f] px-4 py-3 text-xs leading-relaxed text-sky-100/85">
                      Google AI Studio was used to help create the game engine and website&apos;s code using Gemini 4 Hydrogen, Gemini 4 Neon, and Gemini Helium. Zero generative AI was used for the card game itself, it&apos;s assets, as well as any art, music, or sound effects on the website. All data is stored and backed up locally, and online play is p2p through WebRTC, avoiding connecting to a cloud server. No personal data is collected or shared.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
    </MotionConfig>
  );
};
