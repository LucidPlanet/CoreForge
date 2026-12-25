import React from 'react';
import { motion } from 'motion/react';
import { RotateCcw, X } from 'lucide-react';
import {
  BattleScalePreferences,
  CardMoveAnimationSpeed,
  DEFAULT_ATTACK_ANIM_SPEED,
  DEFAULT_BATTLE_SCALE,
  MAX_ATTACK_ANIM_SPEED,
  MIN_ATTACK_ANIM_SPEED,
  TutorRevealDurationMs,
  UserPreferences,
} from '@/src/utils/preferencesStorage';

interface QuickPreferencesDrawerProps {
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

const BATTLE_SCALE_SLIDERS: {
  key: keyof BattleScalePreferences;
  label: string;
  min: number;
  max: number;
}[] = [
  { key: 'boardScale', label: 'Overall Playmat Width', min: 75, max: 130 },
  { key: 'handCardScale', label: 'Hand Card Size', min: 80, max: 150 },
  { key: 'characterScale', label: 'Character Zones', min: 75, max: 135 },
  { key: 'actionZoneScale', label: 'Action / Reaction Zones', min: 75, max: 135 },
  { key: 'sideZonesScale', label: 'Side Zones (HP / Energy / Deck)', min: 75, max: 135 },
  { key: 'hudScale', label: 'Top Bar & Phase HUD', min: 80, max: 125 },
];

const CARD_MOVE_OPTIONS: { id: CardMoveAnimationSpeed; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'normal', label: 'Normal' },
  { id: 'fast', label: 'Fast' },
];

const SEARCH_BANNER_OPTIONS: { ms: TutorRevealDurationMs; label: string }[] = [
  { ms: 1200, label: '1.2s' },
  { ms: 1800, label: '1.8s' },
  { ms: 2800, label: '2.8s' },
  { ms: 4000, label: '4s' },
];

const CompactToggle: React.FC<{
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  id: string;
}> = ({ label, checked, onChange, id }) => (
  <div className="flex items-center justify-between gap-3">
    <label htmlFor={id} className="cursor-pointer text-xs font-semibold text-white">
      {label}
    </label>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
        checked ? 'border-sky-400 bg-sky-500' : 'border-[#255573] bg-[#0a2333]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  </div>
);

export const QuickPreferencesDrawer: React.FC<QuickPreferencesDrawerProps> = ({
  preferences,
  onUpdatePreferences,
  onClose,
}) => {
  const isDefaultBattleScale = (
    Object.keys(DEFAULT_BATTLE_SCALE) as (keyof BattleScalePreferences)[]
  ).every((k) => preferences.battleScale[k] === DEFAULT_BATTLE_SCALE[k]);

  const attackSpeedDisabled =
    !preferences.showAttackAnimations || preferences.reduceAnimations === 'always';

  const updateBattleScale = (patch: Partial<BattleScalePreferences>) => {
    onUpdatePreferences({
      battleScale: {
        ...preferences.battleScale,
        ...patch,
      },
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.14 }}
      role="dialog"
      aria-modal="false"
      aria-label="Quick Preferences"
      className="fixed inset-x-2 top-14 z-40 flex max-h-[min(78vh,680px)] flex-col rounded-xl border border-[#1b4965] bg-[#041520]/98 shadow-2xl backdrop-blur-md sm:inset-x-auto sm:absolute sm:right-5 sm:top-12 sm:w-96"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#14394f] px-3.5 py-2.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
          Quick Preferences
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-[36px] w-[36px] sm:h-6 sm:w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[#0c2d42] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          aria-label="Close quick preferences"
        >
          <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
      </div>

      <div className="overflow-y-auto cf-scroll divide-y divide-[#14394f] px-3.5 py-1">
        {/* Audio */}
        <section className="space-y-3 py-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-sky-300/90">
            Audio
          </h3>

          <div
            className={`space-y-1 transition-opacity ${
              !preferences.soundEffectsEnabled ? 'opacity-45' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="qp-sfx-volume" className="text-xs font-semibold text-white">
                SFX Volume
              </label>
              <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                {preferences.sfxVolume}%
              </span>
            </div>
            <input
              id="qp-sfx-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              disabled={!preferences.soundEffectsEnabled}
              value={preferences.sfxVolume}
              onChange={(e) => onUpdatePreferences({ sfxVolume: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400 disabled:cursor-not-allowed"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="qp-music-volume" className="text-xs font-semibold text-white">
                Music Volume
              </label>
              <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                {preferences.musicVolume}%
              </span>
            </div>
            <input
              id="qp-music-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={preferences.musicVolume}
              onChange={(e) => onUpdatePreferences({ musicVolume: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400"
            />
          </div>
        </section>

        {/* Motion & Combat */}
        <section className="space-y-3 py-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-sky-300/90">
            Motion &amp; Combat
          </h3>

          {/* Attack Animations toggle + speed grouped together */}
          <div className="space-y-2.5 rounded-lg border border-[#14394f] bg-[#061c2a]/70 p-2.5">
            <CompactToggle
              id="qp-attack-anims"
              label="Attack Animations"
              checked={preferences.showAttackAnimations}
              onChange={(next) => onUpdatePreferences({ showAttackAnimations: next })}
            />
            <div className={`space-y-1 transition-opacity ${attackSpeedDisabled ? 'opacity-45' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="qp-attack-speed" className="text-xs font-medium text-sky-100/90">
                  Attack Animation Speed
                </label>
                <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                  {(preferences.attackAnimationSpeed / 100).toFixed(1)}×
                </span>
              </div>
              <input
                id="qp-attack-speed"
                type="range"
                min={MIN_ATTACK_ANIM_SPEED}
                max={MAX_ATTACK_ANIM_SPEED}
                step={10}
                disabled={attackSpeedDisabled}
                value={preferences.attackAnimationSpeed}
                onChange={(e) =>
                  onUpdatePreferences({ attackAnimationSpeed: Number(e.target.value) })
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400 disabled:cursor-not-allowed"
              />
              <div className="flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                <span>{(MIN_ATTACK_ANIM_SPEED / 100).toFixed(1)}×</span>
                <span>Default {(DEFAULT_ATTACK_ANIM_SPEED / 100).toFixed(1)}×</span>
                <span>{(MAX_ATTACK_ANIM_SPEED / 100).toFixed(1)}×</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Card Movement Speed</span>
            <div className="inline-flex shrink-0 rounded-lg border border-[#1f4b66] bg-[#061c2a] p-0.5 text-[11px]">
              {CARD_MOVE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ cardMoveSpeed: opt.id })}
                  className={`rounded-md px-2 py-0.5 font-semibold whitespace-nowrap transition-colors ${
                    preferences.cardMoveSpeed === opt.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-sky-200/75 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <CompactToggle
            id="qp-screen-shake"
            label="Screen Shake"
            checked={preferences.screenShakeEnabled}
            onChange={(next) => onUpdatePreferences({ screenShakeEnabled: next })}
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Search Banner Duration</span>
            <div className="inline-flex shrink-0 rounded-lg border border-[#1f4b66] bg-[#061c2a] p-0.5 text-[11px] tabular-nums">
              {SEARCH_BANNER_OPTIONS.map((opt) => (
                <button
                  key={opt.ms}
                  type="button"
                  onClick={() => onUpdatePreferences({ tutorRevealDurationMs: opt.ms })}
                  className={`rounded-md px-2 py-0.5 font-semibold whitespace-nowrap transition-colors ${
                    preferences.tutorRevealDurationMs === opt.ms
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-sky-200/75 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Interface */}
        <section className="space-y-3 py-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-sky-300/90">
            Interface
          </h3>
          <CompactToggle
            id="qp-auto-zoom"
            label="Auto-Zoom Cards on Hover"
            checked={preferences.autoZoomOnHover}
            onChange={(next) => onUpdatePreferences({ autoZoomOnHover: next })}
          />
        </section>

        {/* Battle Screen Layout & Sizing */}
        <section className="space-y-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-sky-300/90">
              Battle Screen Layout &amp; Sizing
            </h3>
            <button
              type="button"
              disabled={isDefaultBattleScale}
              onClick={() => updateBattleScale({ ...DEFAULT_BATTLE_SCALE })}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#1f4b66] bg-[#061c2a] px-2 py-1 text-[11px] font-semibold text-sky-200 whitespace-nowrap transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="space-y-2.5">
            {BATTLE_SCALE_SLIDERS.map((slider) => {
              const val = preferences.battleScale[slider.key];
              return (
                <div key={slider.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`qp-slider-${slider.key}`}
                      className="text-xs font-semibold text-white"
                    >
                      {slider.label}
                    </label>
                    <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                      {val}%
                    </span>
                  </div>
                  <input
                    id={`qp-slider-${slider.key}`}
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={5}
                    value={val}
                    onChange={(e) =>
                      updateBattleScale({ [slider.key]: Number(e.target.value) })
                    }
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400"
                  />
                  <div className="flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                    <span>{slider.min}%</span>
                    <span>Default {DEFAULT_BATTLE_SCALE[slider.key]}%</span>
                    <span>{slider.max}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </motion.div>
  );
};
