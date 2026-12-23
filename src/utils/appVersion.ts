export interface AppVersionEntry {
  version: string;
  summary: string;
}

export const APP_VERSION = '0.1.3';
export const APP_VERSION_NOTES = 'v0.1.3 - Animation & SFX overhaul, music';

export const APP_PREVIOUS_VERSIONS: AppVersionEntry[] = [
  { version: '0.1.21', summary: 'Online fix, various optimizations.' },
  { version: '0.1.2', summary: 'Bugfixes, QOL updates, smarter CPU, and mobile update' },
  { version: '0.1.1', summary: 'Mobile optimization, block rules fix' },
  { version: '0.1.0', summary: 'Public release' },
];
