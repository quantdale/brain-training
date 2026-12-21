// Jest globals imported explicitly (repo has no @types/jest).
import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds } from '@/sdk/seen-items';

import {
  BREVITY_ADAPTIVE_START_STEP,
  BREVITY_ADAPTIVE_STEPS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SENTENCE_BANK,
  buildSessionDeck,
  computeBrevityAdaptiveChallengeRating,
  createAdaptiveSentencePools,
  drawNextAdaptiveSentence,
  getAllValidTrimSets,
  getCleanSentenceForTrims,
  getRemainingMissedIndices,
  isTrimSetComplete,
  isValidNextTrim,
  markBrevitySentencesSeen,
  stepBrevityAdaptiveStaircase,
  type AdaptiveSentenceCursors,
} from '../engine';
import gameJson from '../game.json';

describe('Brevity Trim content bank invariants', () => {
  it('ships >= 204 unique sentences with >= 68 per tier across T1, T2, T3', () => {
    expect(SENTENCE_BANK.length).toBeGreaterThanOrEqual(204);

    const t1 = SENTENCE_BANK.filter((s) => s.tier === 1);
    const t2 = SENTENCE_BANK.filter((s) => s.tier === 2);
    const t3 = SENTENCE_BANK.filter((s) => s.tier === 3);

    expect(t1.length).toBeGreaterThanOrEqual(68);
    expect(t2.length).toBeGreaterThanOrEqual(68);
    expect(t3.length).toBeGreaterThanOrEqual(68);
  });

  it('has zero duplicate IDs, zero duplicate raw sentences, and zero duplicate clean sentences', () => {
    const ids = new Set<string>();
    const fullSentences = new Set<string>();
    const cleanSentences = new Set<string>();

    for (const sentence of SENTENCE_BANK) {
      expect(ids.has(sentence.id)).toBe(false);
      ids.add(sentence.id);

      const full = sentence.tokens.map((t) => t.text).join(' ').toLowerCase();
      expect(fullSentences.has(full)).toBe(false);
      fullSentences.add(full);

      const clean = sentence.cleanSentence.toLowerCase();
      expect(cleanSentences.has(clean)).toBe(false);
      cleanSentences.add(clean);
    }
  });

  it('has valid in-bounds non-empty trim sets, crisp editorial notes, and clean grammar', () => {
    // Indefinite article mismatches (`a` before vowel sound or `an` before consonant sound),
    // allowing genuine English phonetic exceptions (`a unique`, `a one`, `an hour`, etc.).
    const badA = /\ba\s+(?!unique|union|unit|one|once|useful|usual|unanimous)[aeiou]/i;
    const badAn = /\ban\s+(?!hour|honest|heir|honor)[bcdfghjklmnpqrstvwxyz]/i;

    for (const sentence of SENTENCE_BANK) {
      expect(sentence.editorialNote.trim().length).toBeGreaterThanOrEqual(15);
      expect(sentence.editorialNote.toLowerCase()).not.toContain('wait —');
      expect(sentence.tokens.length).toBeGreaterThanOrEqual(5);

      const allSets = getAllValidTrimSets(sentence);
      expect(allSets.length).toBeGreaterThanOrEqual(1);

      for (const trimSet of allSets) {
        expect(trimSet.length).toBeGreaterThan(0);
        expect(new Set(trimSet).size).toBe(trimSet.length);
        for (const idx of trimSet) {
          expect(Number.isInteger(idx)).toBe(true);
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(idx).toBeLessThan(sentence.tokens.length);
        }

        const clean = getCleanSentenceForTrims(sentence, trimSet);
        expect(clean).toMatch(/^[A-Z]/);
        expect(clean).toMatch(/[.?!]$/);
        expect(clean).not.toMatch(/[\[\]]/);
        expect(clean).not.toMatch(/\s{2,}/);
        expect(clean).not.toMatch(badA);
        expect(clean).not.toMatch(badAn);
      }
    }
  });

  it('keeps engine version constants synchronized with game.json', () => {
    expect(GAME_ID).toBe(gameJson.id);
    expect(GAME_VERSION).toBe(gameJson.gameVersion);
    expect(GENERATOR_VERSION).toBe(gameJson.generatorVersion);
    expect(CONTENT_VERSION).toBe(gameJson.contentVersion);
  });
});

describe('Brevity Trim alternateValidTrimSets support', () => {
  it('accepts either [each, and] or [and, every] for bt-t3-04 without penalizing the player', () => {
    const item = SENTENCE_BANK.find((s) => s.id === 'bt-t3-04');
    expect(item).toBeDefined();
    if (!item) return;

    const eachIdx = item.tokens.findIndex((t) => t.text === 'each');
    const andIdx = item.tokens.findIndex((t) => t.text === 'and');
    const everyIdx = item.tokens.findIndex((t) => t.text === 'every');

    expect(eachIdx).toBeGreaterThanOrEqual(0);
    expect(andIdx).toBe(eachIdx + 1);
    expect(everyIdx).toBe(andIdx + 1);

    // Path A: trim [each, and] -> keeps "every"
    expect(isValidNextTrim(item, [], eachIdx)).toBe(true);
    expect(isValidNextTrim(item, [eachIdx], andIdx)).toBe(true);
    expect(isValidNextTrim(item, [eachIdx], everyIdx)).toBe(false);
    expect(isTrimSetComplete(item, [eachIdx, andIdx])).toBe(true);
    expect(getCleanSentenceForTrims(item, [eachIdx, andIdx])).toBe(
      'The harbor watch spotted every vessel at dawn.',
    );

    // Path B: trim [every, and] -> keeps "each"
    expect(isValidNextTrim(item, [], everyIdx)).toBe(true);
    expect(isValidNextTrim(item, [everyIdx], andIdx)).toBe(true);
    expect(isValidNextTrim(item, [everyIdx], eachIdx)).toBe(false);
    expect(isTrimSetComplete(item, [everyIdx, andIdx])).toBe(true);
    expect(getCleanSentenceForTrims(item, [everyIdx, andIdx])).toBe(
      'The harbor watch spotted each vessel at dawn.',
    );

    // Path C: trim [and] first -> either [each] or [every] completes cleanly
    expect(isValidNextTrim(item, [andIdx], eachIdx)).toBe(true);
    expect(isValidNextTrim(item, [andIdx], everyIdx)).toBe(true);

    // Timeout after trimming [every] should highlight [and], not [each]
    expect(getRemainingMissedIndices(item, [everyIdx])).toEqual([andIdx]);
  });
});

describe('Brevity Trim adaptive staircase & LRU anti-repeat behavior', () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('implements 2-up / 1-down staircase clamping and blended challenge rating', () => {
    const afterOneClean = stepBrevityAdaptiveStaircase(BREVITY_ADAPTIVE_START_STEP, 0, true);
    expect(afterOneClean).toEqual({ nextStep: BREVITY_ADAPTIVE_START_STEP, nextCleanRun: 1 });

    const afterTwoClean = stepBrevityAdaptiveStaircase(
      afterOneClean.nextStep,
      afterOneClean.nextCleanRun,
      true,
    );
    expect(afterTwoClean).toEqual({ nextStep: BREVITY_ADAPTIVE_START_STEP + 1, nextCleanRun: 0 });

    const afterMiss = stepBrevityAdaptiveStaircase(afterTwoClean.nextStep, 1, false);
    expect(afterMiss).toEqual({ nextStep: BREVITY_ADAPTIVE_START_STEP, nextCleanRun: 0 });

    // Clamps cleanly at floor and ceiling
    expect(stepBrevityAdaptiveStaircase(0, 0, false).nextStep).toBe(0);
    const maxStep = BREVITY_ADAPTIVE_STEPS.length - 1;
    expect(stepBrevityAdaptiveStaircase(maxStep, 1, true).nextStep).toBe(maxStep);

    const rating = computeBrevityAdaptiveChallengeRating(4, [2, 3, 4]);
    expect(rating).toBeGreaterThan(0.5);
    expect(rating).toBeLessThanOrEqual(1);
  });

  it('draws zero repeated sentences across 6 consecutive Normal sessions (60 rounds)', () => {
    const seenAcrossRuns = new Set<string>();

    for (let run = 0; run < 6; run += 1) {
      const deck = buildSessionDeck('normal', `daily-run-${run}`);
      expect(deck).toHaveLength(10);
      for (const sentence of deck) {
        expect(seenAcrossRuns.has(sentence.id)).toBe(false);
        seenAcrossRuns.add(sentence.id);
      }
      markBrevitySentencesSeen(deck.map((s) => s.id));
    }

    expect(seenAcrossRuns.size).toBe(60);
  });

  it('prioritizes unseen sentences across consecutive adaptive sessions', () => {
    const poolsA = createAdaptiveSentencePools('adaptive-a');
    const cursorsA: AdaptiveSentenceCursors = { 1: 0, 2: 0, 3: 0 };
    const firstBatch = Array.from({ length: 10 }, () =>
      drawNextAdaptiveSentence(poolsA, cursorsA, 2),
    );
    const firstIds = firstBatch.map((s) => s.id);
    markBrevitySentencesSeen(firstIds);

    const poolsB = createAdaptiveSentencePools('adaptive-b');
    const cursorsB: AdaptiveSentenceCursors = { 1: 0, 2: 0, 3: 0 };
    const secondBatch = Array.from({ length: 10 }, () =>
      drawNextAdaptiveSentence(poolsB, cursorsB, 2),
    );
    for (const sentence of secondBatch) {
      expect(firstIds).not.toContain(sentence.id);
    }
  });
});
