import type { SignalKey } from './types';

export const PERSONALIZATION_VERSION = 2;

export const SIGNAL_WEIGHTS: Readonly<Record<SignalKey, number>> = {
  'weak-domain': 1,
  'undertrained-domain': 0.6,
  'stale-domain': 0.5,
  novelty: 0.4,
  'performance-trend': 0.4,
  'personal-best-proximity': 0.3,
  'difficulty-fit': 0.3,
  overexposure: -0.8,
  'composition-fit': -0.6,
};

export const MAX_POSITIVE_SCORE = Object.values(SIGNAL_WEIGHTS)
  .filter((weight) => weight > 0)
  .reduce((sum, weight) => sum + weight, 0);

export const MAX_NEGATIVE_SCORE = Math.abs(
  Object.values(SIGNAL_WEIGHTS)
    .filter((weight) => weight < 0)
    .reduce((sum, weight) => sum + weight, 0),
);
