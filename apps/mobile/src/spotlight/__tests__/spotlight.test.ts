import { describe, expect, it } from "@jest/globals";

import {
  dailySpotlight,
  eligibleSpotlightGameIds,
  formatSpotlightDifficulty,
  localDayWindow,
  SPOTLIGHT_VERSION,
  spotlightLaunchHref,
} from "../spotlight";
import type { GameDefinition } from "@/sdk";

const IDS = ["memory", "speed-tap-rush", "logic-code-cracker", "math-fast-math"];

describe("dailySpotlight", () => {
  it.each(["2026-11-16", "2026-03-08", "2026-03-09", "2026-11-01", "2028-02-29"])("rotates by civil date, not local-midnight offset: %s", (date) => {
    const [y, m, d] = date.split("-").map(Number);
    const ordinal = Date.UTC(y, m - 1, d) / 86_400_000;
    const rotation = ["normal", "hard", "expert", "easy"];
    expect(dailySpotlight(IDS, date)?.difficulty).toBe(rotation[ordinal % 4]);
  });

  it("is versioned", () => {
    expect(SPOTLIGHT_VERSION).toBe(1);
  });

  it("is deterministic per date and varies across dates", () => {
    const a1 = dailySpotlight(IDS, "2026-08-26");
    const a2 = dailySpotlight(IDS, "2026-08-26");
    expect(a2).toEqual(a1);
    const variety = new Set(
      Array.from({ length: 14 }, (_, i) => {
        const day = `2026-09-${String(i + 1).padStart(2, "0")}`;
        return dailySpotlight(IDS, day)?.gameId;
      }),
    );
    expect(variety.size).toBeGreaterThan(1);
  });

  it("always selects from the catalog and rotates every difficulty level", () => {
    for (let i = 1; i <= 28; i += 1) {
      const day = `2026-07-${String(i).padStart(2, "0")}`;
      const spot = dailySpotlight(IDS, day);
      expect(spot).not.toBeNull();
      expect(IDS).toContain(spot!.gameId);
    }
    const difficulties = new Set(
      Array.from({ length: 8 }, (_, i) => {
        const day = `2027-01-${String(i + 1).padStart(2, "0")}`;
        return dailySpotlight(IDS, day)!.difficulty;
      }),
    );
    expect(difficulties.size).toBe(4);
  });

  it("handles empty catalogs and day-boundary edges", () => {
    expect(dailySpotlight([], "2026-08-26")).toBeNull();
    // Leap-day and month-end must not throw or go out of rotation.
    expect(dailySpotlight(IDS, "2028-02-29")).not.toBeNull();
    expect(dailySpotlight(IDS, "2026-12-31")).not.toBeNull();
  });

  it("builds an inclusive local-day window", () => {
    const w = localDayWindow("2026-08-26");
    expect(w.toMs - w.fromMs).toBe(86_399_999);
    expect(w.fromMs).toBe(Date.parse("2026-08-26T00:00:00"));
  });
});

describe('localDayWindow across daylight saving', () => {
  // Fails under TZ=America/New_York if the window assumes a 24-hour day.
  it('ends at the next local midnight on a 23-hour day', () => {
    const { fromMs, toMs } = localDayWindow('2026-03-08');
    expect(fromMs).toBe(new Date(2026, 2, 8).getTime());
    expect(toMs + 1).toBe(new Date(2026, 2, 9).getTime());
  });

  it('ends at the next local midnight on a 25-hour day', () => {
    const { toMs } = localDayWindow('2026-11-01');
    expect(toMs + 1).toBe(new Date(2026, 10, 2).getTime());
  });
});

describe('spotlight eligibility and difficulty launch (AT-14, PR-21)', () => {
  const sampleGame = (id: string): GameDefinition => ({
    id,
    name: id,
    primaryCategory: 'Memory',
    sdkVersion: '0.1.0',
    gameVersion: '1.0.0',
    generatorVersion: '1.0.0',
    contentVersion: null,
    hasTutorial: true,
  });

  it('excludes frozen/ineligible games such as language-word-match from spotlight selection', () => {
    const playable = [
      sampleGame('memory'),
      sampleGame('language-word-match'),
      sampleGame('math-fast-math'),
    ];
    expect(eligibleSpotlightGameIds(playable)).toEqual([
      'memory',
      'math-fast-math',
    ]);
  });

  it('passes the featured difficulty in spotlightLaunchHref and formats human labels', () => {
    expect(
      spotlightLaunchHref({ gameId: 'memory', difficulty: 'expert' }),
    ).toBe('/game-detail/memory?difficulty=expert');
    expect(formatSpotlightDifficulty('hard')).toBe('Hard');
    expect(formatSpotlightDifficulty('easy')).toBe('Easy');
  });
});
