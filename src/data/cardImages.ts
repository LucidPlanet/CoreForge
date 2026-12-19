import { CharacterClass } from '@/src/engine/types';

export const CARD_IMAGE_MAP: Record<string, string> = {
  '001': '/assets/aistudio/001_228740e6.webp',
  '002': '/assets/aistudio/002_e18445de.webp',
  '003': '/assets/aistudio/003_21e72211.webp',
  '004': '/assets/aistudio/004_0f4d5f5d.webp',
  '005': '/assets/aistudio/005_9b02898d.webp',
  '006': '/assets/aistudio/006_8bf717c5.webp',
  '007': '/assets/aistudio/007_a8a2e8c4.webp',
  '008': '/assets/aistudio/008_935bd0d8.webp',
  '009': '/assets/aistudio/009_fccd718d.webp',
  '010': '/assets/aistudio/010_86dc1ad3.webp',
  '011': '/assets/aistudio/011_a61e0038.webp',
  '012': '/assets/aistudio/012_51092f15.webp',
  '013': '/assets/aistudio/013_4fc529a8.webp',
  '014': '/assets/aistudio/014_12ca54e9.webp',
  '015': '/assets/aistudio/015_3d3ae1a1.webp',
  '016': '/assets/aistudio/016_93945062.webp',
  '017': '/assets/aistudio/017_e72c0734.webp',
  '018': '/assets/aistudio/018_a98601c9.webp',
  '019': '/assets/aistudio/019_3b31dad3.webp',
  '020': '/assets/aistudio/020_eede941d.webp',
  '021': '/assets/aistudio/021_0112b737.webp',
  '022': '/assets/aistudio/022_9c64edd2.webp',
  '023': '/assets/aistudio/023_d72103ec.webp',
  '024': '/assets/aistudio/024_04cfe70b.webp',
  '025': '/assets/aistudio/025_018f13a2.webp',
  '026': '/assets/aistudio/026_cd3dede6.webp',
  '027': '/assets/aistudio/027_b0829572.webp',
  '028': '/assets/aistudio/028_04c57dad.webp',
  '029': '/assets/aistudio/029_b2a2a655.webp',
  '030': '/assets/aistudio/030_923310f7.webp',
  '031': '/assets/aistudio/031_9d86d3d3.webp',
  '032': '/assets/aistudio/032_2129f6f3.webp',
  '033': '/assets/aistudio/033_6b6b3ace.webp',
  '034': '/assets/aistudio/034_817d975d.webp',
  '035': '/assets/aistudio/035_cc32a439.webp',
  '036': '/assets/aistudio/036_3e704eb1.webp',
  '037': '/assets/aistudio/037_4b2ba6f5.webp',
  '038': '/assets/aistudio/038_0e0429bd.webp',
  '039': '/assets/aistudio/039_57b97e1e.webp',
  '040': '/assets/aistudio/040_a406b080.webp',
  '041': '/assets/aistudio/041_a7c74320.webp',
  '042': '/assets/aistudio/042_05c44abe.webp',
  '043': '/assets/aistudio/043_97017024.webp',
  '044': '/assets/aistudio/044_3d9815c9.webp',
  '045': '/assets/aistudio/045_87c00b35.webp',
  '046': '/assets/aistudio/046_36603f6e.webp',
  '047': '/assets/aistudio/047_3bcacd35.webp',
  '048': '/assets/aistudio/048_cf0ebd65.webp',
  '049': '/assets/aistudio/049_b7580232.webp',
  '050': '/assets/aistudio/050-Commander_Erwin_92f5f322.png',
  '051': '/assets/aistudio/051_1e0e8793.webp',
  '052': '/assets/aistudio/052_3000897e.webp',
  '053': '/assets/aistudio/053_09b9b2f4.webp',
  '054': '/assets/aistudio/054_34370397.webp',
  '055': '/assets/aistudio/055_fcd9bb82.webp',
  '056': '/assets/aistudio/056_37e736dd.webp',
  '057': '/assets/aistudio/057_8c716e4e.webp',
  '058': '/assets/aistudio/058_16fe9a68.webp',
  '059': '/assets/aistudio/059_1ee7bb9c.webp',
  '060': '/assets/aistudio/060_2ff48642.webp',
  '061': '/assets/aistudio/061_a82a34e5.webp',
  '062': '/assets/aistudio/062_19855496.webp',
  '063': '/assets/aistudio/063_0ce4a0bf.webp',
  '064': '/assets/aistudio/064_9f498f80.webp',
  '065': '/assets/aistudio/065_72aa1c66.webp',
  '066': '/assets/aistudio/066_559b2adf.webp',
  '067': '/assets/aistudio/067_75fec297.webp',
  '068': '/assets/aistudio/068_634fe01c.webp',
  '069': '/assets/aistudio/069_c4545965.webp',
  '070': '/assets/aistudio/070_4b35a512.webp',
  '071': '/assets/aistudio/071_c1de4c4f.webp',
  '072': '/assets/aistudio/072_e8f2b8c7.webp',
  '073': '/assets/aistudio/073_d41e31eb.webp',
  '074': '/assets/aistudio/074_bdcb36ec.webp',
  '075': '/assets/aistudio/075_6531057a.webp',
  '076': '/assets/aistudio/076_2d3ab87f.webp',
  '077': '/assets/aistudio/077_192577a5.webp',
  '078': '/assets/aistudio/078_61ee4395.webp',
  '079': '/assets/aistudio/079_e9dc6ec6.webp',
  '080': '/assets/aistudio/080_4e03b23d.webp',
  '081': '/assets/aistudio/081_4aa256d0.webp',
  '082': '/assets/aistudio/082_60bce213.webp',
  '083': '/assets/aistudio/083_7ac5e8ab.webp',
  '084': '/assets/aistudio/084_d5f14820.webp',
  '085': '/assets/aistudio/085_06dc5b8f.webp',
  '086': '/assets/aistudio/086_5fbe8430.webp',
  '087': '/assets/aistudio/087_bf29325c.webp',
  '088': '/assets/aistudio/088_28c5f333.webp',
  '089': '/assets/aistudio/089_b8df6179.webp',
  '090': '/assets/aistudio/090_80d32cfb.webp',
};

export const CARD_BACK_IMAGE_URL = '/assets/aistudio/back_6d32db75.webp';

export const CLASS_ICON_IMAGE_MAP: Record<CharacterClass, string> = {
  Brave: '/assets/aistudio/Brave_bbd4df07.png',
  Fast: '/assets/aistudio/Fast_0703394a.png',
  Smart: '/assets/aistudio/Smart_ff7050e7.png',
  Strong: '/assets/aistudio/Strong_51278b8b.png',
  Tough: '/assets/aistudio/Tough_0c2ac1ad.png',
  Cowardly: '/assets/aistudio/Cowardly_a5a9d717.png',
  Cunning: '/assets/aistudio/Cunning_8515aa15.png',
};

export type StatTokenKey = '+0/+1' | '+1/+0' | '+1/+1' | '-0/-1' | '-1/-0' | '-1/-1';

export const STAT_TOKEN_IMAGE_MAP: Record<StatTokenKey, string> = {
  '+0/+1': '/assets/aistudio/_0_1_5c8f503b.png',
  '+1/+0': '/assets/aistudio/_1_0_d1c2e973.png',
  '+1/+1': '/assets/aistudio/_1_1_b2cc4d36.png',
  '-0/-1': '/assets/aistudio/-0-1_885ca9c0.png',
  '-1/-0': '/assets/aistudio/-1-0_0ddae2ff.png',
  '-1/-1': '/assets/aistudio/-1-1_e4080e24.png',
};

export function decomposeStatTokens(powerDelta: number, defenseDelta: number): StatTokenKey[] {
  const tokens: StatTokenKey[] = [];
  let p = powerDelta;
  let d = defenseDelta;

  while (p > 0 && d > 0) {
    tokens.push('+1/+1');
    p -= 1;
    d -= 1;
  }
  while (p > 0) {
    tokens.push('+1/+0');
    p -= 1;
  }
  while (d > 0) {
    tokens.push('+0/+1');
    d -= 1;
  }

  while (p < 0 && d < 0) {
    tokens.push('-1/-1');
    p += 1;
    d += 1;
  }
  while (p < 0) {
    tokens.push('-1/-0');
    p += 1;
  }
  while (d < 0) {
    tokens.push('-0/-1');
    d += 1;
  }

  return tokens;
}

export interface AltArtVariantMeta {
  url: string;
  label: string;
  idSuffix: string;
}

export const ALT_ART_CARD_META: Record<string, AltArtVariantMeta> = {
  '002': {
    url: '/assets/aistudio/002FA-Reanimation_08ed077d.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '005': {
    url: '/assets/aistudio/005FA-Power_of_the_Ancestors_97ec4acd.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '022': {
    url: '/assets/aistudio/022FA-Light_Yagami_6ea67a9e.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '032': {
    url: '/assets/aistudio/032AA-Neopolitan_33bdcda7.png',
    label: 'Noir Neo Alt-Art',
    idSuffix: '-AA',
  },
  '044': {
    url: '/assets/aistudio/044FA-Ryomen_Sukuna__Vessel__08c53b0e.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '056': {
    url: '/assets/aistudio/056FA-Erica_Slaughter_280d7df7.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '067': {
    url: '/assets/aistudio/067FA-Apocalypse_49ba5164.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
  '077': {
    url: '/assets/aistudio/077FA-Undyne__True_Hero__279f4e51.webp',
    label: 'Full Art',
    idSuffix: '-FA',
  },
};

export const ALT_ART_CARD_IMAGE_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(ALT_ART_CARD_META).map(([id, meta]) => [id, meta.url])
);

export const ALT_ART_CARD_IDS: string[] = Object.keys(ALT_ART_CARD_IMAGE_MAP);

export function hasAltArt(cardId: string): boolean {
  return Boolean(ALT_ART_CARD_META[cardId]);
}

export function getAltArtMeta(cardId: string): AltArtVariantMeta | null {
  return ALT_ART_CARD_META[cardId] ?? null;
}

export function getCardImageUrl(cardId: string, useAltArt = false): string {
  if (useAltArt && ALT_ART_CARD_IMAGE_MAP[cardId]) {
    return ALT_ART_CARD_IMAGE_MAP[cardId];
  }
  return CARD_IMAGE_MAP[cardId] ?? `/cards/${cardId}.webp`;
}
