export interface CustomMatchRules {
  startingCoreHealth: number;
  startingEnergy: number;
  energyCap: number | null; // null = Unlimited
  baseEnergyPerTurn: number;
  openingHandSize: number;
  cardsDrawnPerTurn: number;
  handSizeLimit: number | null; // null = Disabled (no hand limit)
  allowTurnOneCombat: boolean;
}

export const DEFAULT_CUSTOM_RULES: CustomMatchRules = {
  startingCoreHealth: 20,
  startingEnergy: 2,
  energyCap: 10,
  baseEnergyPerTurn: 1,
  openingHandSize: 4,
  cardsDrawnPerTurn: 1,
  handSizeLimit: 7,
  allowTurnOneCombat: false,
};

export const CUSTOM_RULE_BOUNDS = {
  startingCoreHealth: { min: 1, max: 99 },
  startingEnergy: { min: 0, max: 99 },
  energyCap: { min: 1, max: 99 },
  baseEnergyPerTurn: { min: 0, max: 20 },
  openingHandSize: { min: 0, max: 15 },
  cardsDrawnPerTurn: { min: 0, max: 10 },
  handSizeLimit: { min: 1, max: 20 },
} as const;

const CUSTOM_RULES_STORAGE_KEY = 'core_forge_custom_rules_v1';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeCustomRules(raw: unknown): CustomMatchRules {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CUSTOM_RULES };
  }
  const obj = raw as Record<string, unknown>;
  const energyCap =
    obj.energyCap === null
      ? null
      : clampInt(
          obj.energyCap,
          CUSTOM_RULE_BOUNDS.energyCap.min,
          CUSTOM_RULE_BOUNDS.energyCap.max,
          DEFAULT_CUSTOM_RULES.energyCap ?? 10
        );
  const handSizeLimit =
    obj.handSizeLimit === null
      ? null
      : clampInt(
          obj.handSizeLimit,
          CUSTOM_RULE_BOUNDS.handSizeLimit.min,
          CUSTOM_RULE_BOUNDS.handSizeLimit.max,
          DEFAULT_CUSTOM_RULES.handSizeLimit ?? 7
        );

  return {
    startingCoreHealth: clampInt(
      obj.startingCoreHealth,
      CUSTOM_RULE_BOUNDS.startingCoreHealth.min,
      CUSTOM_RULE_BOUNDS.startingCoreHealth.max,
      DEFAULT_CUSTOM_RULES.startingCoreHealth
    ),
    startingEnergy: clampInt(
      obj.startingEnergy,
      CUSTOM_RULE_BOUNDS.startingEnergy.min,
      CUSTOM_RULE_BOUNDS.startingEnergy.max,
      DEFAULT_CUSTOM_RULES.startingEnergy
    ),
    energyCap,
    baseEnergyPerTurn: clampInt(
      obj.baseEnergyPerTurn,
      CUSTOM_RULE_BOUNDS.baseEnergyPerTurn.min,
      CUSTOM_RULE_BOUNDS.baseEnergyPerTurn.max,
      DEFAULT_CUSTOM_RULES.baseEnergyPerTurn
    ),
    openingHandSize: clampInt(
      obj.openingHandSize,
      CUSTOM_RULE_BOUNDS.openingHandSize.min,
      CUSTOM_RULE_BOUNDS.openingHandSize.max,
      DEFAULT_CUSTOM_RULES.openingHandSize
    ),
    cardsDrawnPerTurn: clampInt(
      obj.cardsDrawnPerTurn,
      CUSTOM_RULE_BOUNDS.cardsDrawnPerTurn.min,
      CUSTOM_RULE_BOUNDS.cardsDrawnPerTurn.max,
      DEFAULT_CUSTOM_RULES.cardsDrawnPerTurn
    ),
    handSizeLimit,
    allowTurnOneCombat:
      typeof obj.allowTurnOneCombat === 'boolean'
        ? obj.allowTurnOneCombat
        : DEFAULT_CUSTOM_RULES.allowTurnOneCombat,
  };
}

export function getHandDiscardTarget(handSizeLimit: number): number {
  return Math.max(0, handSizeLimit - 1);
}

export function getEffectiveRules(state: { customRules?: CustomMatchRules }): CustomMatchRules {
  return state.customRules ?? DEFAULT_CUSTOM_RULES;
}

export function isHandWithinLimit(
  handLength: number,
  state: { customRules?: CustomMatchRules }
): boolean {
  const limit = getEffectiveRules(state).handSizeLimit;
  if (limit === null) return true;
  return handLength <= limit;
}

export function countModifiedCustomRules(rules: CustomMatchRules): number {
  let count = 0;
  if (rules.startingCoreHealth !== DEFAULT_CUSTOM_RULES.startingCoreHealth) count += 1;
  if (rules.startingEnergy !== DEFAULT_CUSTOM_RULES.startingEnergy) count += 1;
  if (rules.energyCap !== DEFAULT_CUSTOM_RULES.energyCap) count += 1;
  if (rules.baseEnergyPerTurn !== DEFAULT_CUSTOM_RULES.baseEnergyPerTurn) count += 1;
  if (rules.openingHandSize !== DEFAULT_CUSTOM_RULES.openingHandSize) count += 1;
  if (rules.cardsDrawnPerTurn !== DEFAULT_CUSTOM_RULES.cardsDrawnPerTurn) count += 1;
  if (rules.handSizeLimit !== DEFAULT_CUSTOM_RULES.handSizeLimit) count += 1;
  if (rules.allowTurnOneCombat !== DEFAULT_CUSTOM_RULES.allowTurnOneCombat) count += 1;
  return count;
}

export function formatCustomRulesItems(
  rules: CustomMatchRules
): { label: string; value: string; modified: boolean }[] {
  return [
    {
      label: 'Starting Health',
      value: `${rules.startingCoreHealth}`,
      modified: rules.startingCoreHealth !== DEFAULT_CUSTOM_RULES.startingCoreHealth,
    },
    {
      label: 'Starting Energy',
      value: `${rules.startingEnergy}`,
      modified: rules.startingEnergy !== DEFAULT_CUSTOM_RULES.startingEnergy,
    },
    {
      label: 'Energy Cap',
      value: rules.energyCap === null ? 'Unlimited' : `${rules.energyCap}`,
      modified: rules.energyCap !== DEFAULT_CUSTOM_RULES.energyCap,
    },
    {
      label: 'Base Energy / Turn',
      value: rules.baseEnergyPerTurn === 0 ? 'None (0)' : `+${rules.baseEnergyPerTurn}`,
      modified: rules.baseEnergyPerTurn !== DEFAULT_CUSTOM_RULES.baseEnergyPerTurn,
    },
    {
      label: 'Opening Hand',
      value: rules.openingHandSize === 0 ? 'None (0)' : `${rules.openingHandSize}`,
      modified: rules.openingHandSize !== DEFAULT_CUSTOM_RULES.openingHandSize,
    },
    {
      label: 'Draw / Turn',
      value: rules.cardsDrawnPerTurn === 0 ? 'Disabled (0)' : `${rules.cardsDrawnPerTurn}`,
      modified: rules.cardsDrawnPerTurn !== DEFAULT_CUSTOM_RULES.cardsDrawnPerTurn,
    },
    {
      label: 'Hand Size Limit',
      value:
        rules.handSizeLimit === null
          ? 'No Limit'
          : `${rules.handSizeLimit} (discard to ${getHandDiscardTarget(rules.handSizeLimit)})`,
      modified: rules.handSizeLimit !== DEFAULT_CUSTOM_RULES.handSizeLimit,
    },
    {
      label: 'Turn 1 Combat',
      value: rules.allowTurnOneCombat ? 'Enabled' : 'Disabled',
      modified: rules.allowTurnOneCombat !== DEFAULT_CUSTOM_RULES.allowTurnOneCombat,
    },
  ];
}

export function loadSavedCustomRules(): CustomMatchRules {
  if (typeof window === 'undefined') return { ...DEFAULT_CUSTOM_RULES };
  try {
    const raw = window.localStorage.getItem(CUSTOM_RULES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CUSTOM_RULES };
    return sanitizeCustomRules(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CUSTOM_RULES };
  }
}

export function persistSavedCustomRules(rules: CustomMatchRules): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CUSTOM_RULES_STORAGE_KEY,
      JSON.stringify(sanitizeCustomRules(rules))
    );
  } catch {
    // ignore storage errors
  }
}
