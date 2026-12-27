import type { SignalKey } from './types';

export const SIGNAL_EXPLANATIONS: Readonly<Record<SignalKey, string>> = {
  'weak-domain':
    'Your rating in this domain has dropped below its starting value, so training it is prioritized.',
  'undertrained-domain':
    'You have played few sessions in this domain so far, so it is surfaced to build evidence.',
  'stale-domain':
    'This domain has not been trained recently; its rating is marked stale rather than decayed.',
  novelty: 'Games you have barely played get a discovery boost.',
  'performance-trend':
    'Your recent results in this game are above your lifetime average for it.',
  'personal-best-proximity':
    'A personal record for this game is within reach of your recent form.',
  'difficulty-fit':
    'Recent results sit in the productive middle band — challenging but not crushing.',
  overexposure:
    'This game took a large share of your recent sessions, so it steps aside for variety.',
  'composition-fit':
    'Each already-picked game of the same category lowers further picks from that category.',
};

export function explainSignal(key: SignalKey): string {
  return SIGNAL_EXPLANATIONS[key];
}

export function formatWeakDomainDetail(
  domain: string,
  rating: number,
): string {
  return `weak ${domain} domain (rating ${rating})`;
}

export function formatStaleDomainDetail(
  domain: string,
  rating: number,
  ageDays: number,
): string {
  return `rusty ${domain} domain (rating ${rating}, not played for ~${ageDays}d)`;
}

export function formatUndertrainedDetail(
  domain: string,
  sessions: number,
): string {
  return `undertrained ${domain} domain (${sessions} session${sessions === 1 ? '' : 's'} so far)`;
}

export function formatNoveltyDetail(lifetimeSessions: number): string {
  return lifetimeSessions === 0
    ? 'never played yet — discovery boost'
    : `barely played (${lifetimeSessions} session${lifetimeSessions === 1 ? '' : 's'} so far)`;
}

export function formatOverexposureDetail(
  recentPlays: number,
  windowSize: number,
): string {
  return `${recentPlays} of your last ${windowSize} sessions were this game`;
}

export function formatTrendDetail(
  recentForm: number,
  lifetimeAvg: number,
): string {
  const delta = Math.round((recentForm - lifetimeAvg) * 100);
  return `recent form ${Math.round(recentForm * 100)}% vs lifetime ${Math.round(
    lifetimeAvg * 100,
  )}% (+${delta}pts)`;
}

export function formatPersonalBestProximityDetail(gap: number): string {
  if (gap <= 0) {
    return 'at your personal best — one good run sets a new record';
  }
  return `within ${Math.round(gap * 100)}pts of your personal best`;
}

export function formatDifficultyFitDetail(meanNormalized: number): string {
  return `recent results average ${Math.round(meanNormalized * 100)}% — inside the productive band`;
}

export function formatCompositionFitDetail(repeats: number): string {
  return `${repeats} picked game${repeats === 1 ? '' : 's'} already share this category`;
}
