import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  ROUND_PASS_ACCURACY,
  SCORING_VERSION,
  SCROLL_ADAPTIVE_LEVELS,
  SCROLL_ADAPTIVE_START_LEVEL,
  TUTORIAL_PROBES,
  TUTORIAL_STUDY_WORDS,
  WORD_CLUSTERS,
  computeSessionSummary,
  createInitialScrollRecallState,
  createScrollStaircase,
  difficultyConfigFor,
  generateAdaptiveScrollRound,
  generateScrollRecallSession,
  getScrollAdaptiveLevel,
  markScrollClustersSeen,
  scrollRecallReducer,
  stepScrollAdaptiveStaircase,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Scroll Recall word bank quality invariants', () => {
  it('ships exactly 20 distinct thematic clusters × 8 unique English nouns = 160 unique words', () => {
    expect(WORD_CLUSTERS).toHaveLength(20);

    const clusterIds = new Set<string>();
    const themes = new Set<string>();
    const allWords = new Set<string>();

    for (const cluster of WORD_CLUSTERS) {
      expect(cluster.id.trim().length).toBeGreaterThan(0);
      expect(clusterIds.has(cluster.id)).toBe(false);
      clusterIds.add(cluster.id);

      const normalizedTheme = cluster.theme.trim().toLowerCase();
      expect(normalizedTheme.length).toBeGreaterThan(0);
      expect(themes.has(normalizedTheme)).toBe(false);
      themes.add(normalizedTheme);

      expect(cluster.words).toHaveLength(8);
      for (const word of cluster.words) {
        const trimmed = word.trim();
        expect(trimmed.length).toBeGreaterThan(0);
        expect(trimmed.includes(' ')).toBe(false);
        const normalized = trimmed.toLowerCase();
        expect(allWords.has(normalized)).toBe(false);
        allWords.add(normalized);
      }
    }

    expect(allWords.size).toBe(160);
  });

  it('ships valid tutorial study words and probes (1 studied, 1 new)', () => {
    expect(TUTORIAL_STUDY_WORDS).toHaveLength(2);
    expect(TUTORIAL_PROBES).toHaveLength(2);
    expect(TUTORIAL_PROBES[0].wasStudied).toBe(true);
    expect(TUTORIAL_STUDY_WORDS).toContain(TUTORIAL_PROBES[0].word);
    expect(TUTORIAL_PROBES[1].wasStudied).toBe(false);
    expect(TUTORIAL_STUDY_WORDS).not.toContain(TUTORIAL_PROBES[1].word);
  });
});

describe('Scroll Recall versions & difficulty configs', () => {
  it('exports canonical version constants and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('memory-word-list');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
  });

  it('maps all five DifficultyLevels with exact planned round counts and parameters', () => {
    expect(difficultyConfigFor('easy')).toMatchObject({ rounds: 3, studyCount: 4 });
    expect(difficultyConfigFor('normal')).toMatchObject({ rounds: 3, studyCount: 5 });
    expect(difficultyConfigFor('hard')).toMatchObject({ rounds: 4, studyCount: 6 });
    expect(difficultyConfigFor('expert')).toMatchObject({ rounds: 4, studyCount: 8 });
    expect(difficultyConfigFor('adaptive')).toMatchObject({ rounds: 4, studyCount: 5 });
  });
});

describe('Scroll Recall deterministic generation, semantic lures & seen-items LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions for identical seed, difficulty, and seenClusterIds', () => {
    const a = generateScrollRecallSession('lantern-seed-1', 'hard', []);
    const b = generateScrollRecallSession('lantern-seed-1', 'hard', []);

    expect(a.rounds).toHaveLength(4);
    expect(a.rounds.map((r) => r.studyWords)).toEqual(b.rounds.map((r) => r.studyWords));
    expect(a.rounds.map((r) => r.probes)).toEqual(b.rounds.map((r) => r.probes));
  });

  it('keeps every word unique across all rounds of a session and enforces 50/50 target-to-lure balance', () => {
    const { rounds } = generateScrollRecallSession('expert-clean', 'expert', []);
    expect(rounds).toHaveLength(4);

    const sessionWords = new Set<string>();
    for (const round of rounds) {
      expect(round.studyWords).toHaveLength(8);
      expect(round.probes).toHaveLength(16);

      const studiedSet = new Set(round.studyWords);
      const targets = round.probes.filter((p) => p.wasStudied);
      const semanticLures = round.probes.filter((p) => p.lureKind === 'semantic');
      const unrelatedLures = round.probes.filter((p) => p.lureKind === 'unrelated');

      expect(targets).toHaveLength(8);
      expect(semanticLures.length + unrelatedLures.length).toBe(8);
      // 90% of 8 lures = 7 semantic lures from the same clusters as studied words.
      expect(semanticLures).toHaveLength(7);
      expect(unrelatedLures).toHaveLength(1);

      for (const target of targets) {
        expect(studiedSet.has(target.word)).toBe(true);
        expect(round.clusterIds).toContain(target.clusterId);
      }
      for (const sem of semanticLures) {
        expect(studiedSet.has(sem.word)).toBe(false);
        expect(round.clusterIds).toContain(sem.clusterId);
      }
      for (const unrel of unrelatedLures) {
        expect(studiedSet.has(unrel.word)).toBe(false);
        expect(round.clusterIds).not.toContain(unrel.clusterId);
      }
      for (const probe of round.probes) {
        expect(sessionWords.has(probe.word)).toBe(false);
        sessionWords.add(probe.word);
      }
    }
  });

  it('exhausts unseen word clusters first via seen-items LRU before recycling', () => {
    const first = generateScrollRecallSession('lru-scroll', 'easy', []);
    const firstClusterIds = first.rounds.flatMap((r) => [...r.clusterIds]);
    expect(new Set(firstClusterIds).size).toBe(6);

    markScrollClustersSeen(firstClusterIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstClusterIds);

    // 20 clusters total, 6 seen -> next 6 clusters in session 2 must all be unseen!
    const second = generateScrollRecallSession('lru-scroll', 'easy');
    const secondClusterIds = second.rounds.flatMap((r) => [...r.clusterIds]);
    const overlap = secondClusterIds.filter((id) => firstClusterIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Scroll Recall 6-level 2-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive levels (0..5) matching the design table', () => {
    expect(SCROLL_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(SCROLL_ADAPTIVE_START_LEVEL).toBe(2);
    expect(ROUND_PASS_ACCURACY).toBe(0.75);

    expect(getScrollAdaptiveLevel(0)).toMatchObject({
      studyCount: 4,
      studyMs: 4_500,
      semanticLureRatio: 0,
      challengeRating: 0.16,
    });
    expect(getScrollAdaptiveLevel(2)).toMatchObject({
      studyCount: 5,
      studyMs: 4_400,
      semanticLureRatio: 0.4,
      challengeRating: 0.48,
    });
    expect(getScrollAdaptiveLevel(5)).toMatchObject({
      studyCount: 8,
      studyMs: 4_800,
      semanticLureRatio: 0.9,
      challengeRating: 1.0,
    });

    for (let i = 1; i < SCROLL_ADAPTIVE_LEVELS.length; i += 1) {
      expect(SCROLL_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        SCROLL_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
    }
  });

  it('climbs +1 after 2 consecutive passed rounds and drops -1 immediately on a fail', () => {
    let sc = createScrollStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepScrollAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepScrollAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    sc = stepScrollAdaptiveStaircase(sc, true);
    sc = stepScrollAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(4);

    sc = stepScrollAdaptiveStaircase(sc, true);
    sc = stepScrollAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(5);
    // Clamped at 5.
    sc = stepScrollAdaptiveStaircase(sc, true);
    sc = stepScrollAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(5);

    // 1 fail drops immediately.
    sc = stepScrollAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(4);

    let low = createScrollStaircase(1);
    low = stepScrollAdaptiveStaircase(low, false);
    expect(low.level).toBe(0);
    // Clamped at 0.
    low = stepScrollAdaptiveStaircase(low, false);
    expect(low.level).toBe(0);
  });

  it('drives a full 4-round Adaptive session from study -> probe -> round-feedback -> results', () => {
    let state = createInitialScrollRecallState();
    state = scrollRecallReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = scrollRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'scroll-climb',
      seenClusterIds: [],
    });

    expect(state.phase).toBe('study');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.studyWords).toHaveLength(5);

    let nowMs = 0;
    for (let r = 0; r < state.config.rounds; r += 1) {
      expect(state.phase).toBe('study');
      nowMs += 1_500;
      state = scrollRecallReducer(state, { type: 'study-complete', nowMs });
      expect(state.phase).toBe('probe');

      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      for (const probe of round.probes) {
        nowMs += 650;
        state = scrollRecallReducer(state, {
          type: 'judge-probe',
          judgment: probe.wasStudied ? 'seen' : 'new',
          nowMs,
        });
      }

      expect(state.phase).toBe('round-feedback');
      expect(state.lastRoundSummary?.passed).toBe(true);
      expect(state.lastRoundSummary?.accuracy).toBe(1);

      nowMs += 1_350;
      state = scrollRecallReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(4);
    expect(state.config.challengeRating).toBeGreaterThan(0.65);
    expect(state.stats.roundsCompleted).toBe(4);
    expect(state.stats.misses).toBe(0);
    expect(state.stats.falseAlarms).toBe(0);
    expect(new Set(state.usedWords).size).toBe(state.stats.probesPlayed);

    const summary = computeSessionSummary(state.stats);
    expect(summary.accuracy).toBe(1);
    expect(summary.discriminability).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes study countdown and probe reaction clock cleanly across pause and resume', () => {
    let state = createInitialScrollRecallState();
    state = scrollRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-seed',
    });

    const initialStudyMs = state.rounds[0].studyMs;
    state = scrollRecallReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.studyRemainingMs).toBe(initialStudyMs - 1_000);

    state = scrollRecallReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.studyRemainingMs).toBe(initialStudyMs - 1_500);

    // Ticks while paused are ignored.
    expect(scrollRecallReducer(state, { type: 'tick', nowMs: 9_999 })).toBe(state);

    state = scrollRecallReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.studyDeadlineMs).toBe(10_000 + (initialStudyMs - 1_500));

    // Enter probe phase and verify pause excludes paused time from RT.
    state = scrollRecallReducer(state, { type: 'study-complete', nowMs: 10_500 });
    state = scrollRecallReducer(state, { type: 'pause', nowMs: 11_000 });
    state = scrollRecallReducer(state, { type: 'resume', nowMs: 25_000 });
    const firstProbe = state.rounds[0].probes[0];
    state = scrollRecallReducer(state, {
      type: 'judge-probe',
      judgment: firstProbe.wasStudied ? 'seen' : 'new',
      nowMs: 25_400,
    });
    expect(state.lastProbeFeedback?.reactionMs).toBe(900);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialScrollRecallState();
    state = scrollRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-seed',
    });

    const won = scrollRecallReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = scrollRecallReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = scrollRecallReducer(started, { type: 'persist-succeeded', xp: 52, coins: 14 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(52);
    expect(saved.persistedCoins).toBe(14);

    const failed = scrollRecallReducer(started, {
      type: 'persist-failed',
      xp: 52,
      error: 'storage full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('storage full');

    const lost = scrollRecallReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.16);
  });

  it('generates valid adaptive rounds even when all clusters are marked seen', () => {
    const allClusterIds = WORD_CLUSTERS.map((c) => c.id);
    const round = generateAdaptiveScrollRound('recycled-seed', 0, 5, allClusterIds, [], []);
    expect(round.studyWords).toHaveLength(8);
    expect(round.probes).toHaveLength(16);
  });
});
