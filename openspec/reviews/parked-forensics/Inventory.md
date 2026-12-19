# Repository inventory and coverage matrix

[Review index](README.md) · [Systems](Systems.md) · [Release](QA.md)

At cad27da3, Git listed 5330 paths and 698 files matching *.test.ts or *.test.tsx. Counts exclude this review and untracked build products. Each path belongs to one row. Directory rows count their direct files when subgroups appear below them. Tests are a subset, not passed assertions. Grouped by ownership, including non-runtime tooling.

D means deep review of the named boundaries with code tracing or probes. P means partial inspection or cross-reference. I means inventory only, NOT VERIFIED beyond presence. Neither D nor P implies every file read. Historical materials are sampled because they span superseded products. Binary art, machine settings and old command recipes were counted without executing or visually qualifying them. For peripheral services without a verified current route, no user-facing conclusion is inferred.

| Area | Files | Tests | Depth and focus |
|---|---:|---:|---|
| `.agent` | 43 | 0 | P • park vs 080 |
| `.agent/_tasks` | 80 | 0 | I |
| `.agent/checkpoints` | 23 | 0 | I |
| `.agent/history` | 8 | 0 | I |
| `.agent/modes` | 2 | 0 | I |
| `.agent/skills` | 6 | 0 | I |
| `.agent/specs` | 14 | 0 | P • baseline context |
| `.agent/tasks` | 37 | 0 | I |
| `.agent/workflows` | 7 | 0 | I |
| `.agents/skills` | 3 | 0 | I |
| `.claude/commands` | 1 | 0 | I |
| `(root)` | 8 | 0 | P • authority and hygiene |
| `.github/workflows` | 4 | 0 | D • hosted steps |
| `.kimi-code` | 1 | 0 | I |
| `.opencode/commands` | 1 | 0 | I |
| `apps/mobile (root)` | 13 | 0 | P • package, build and deploy inputs |
| `apps/mobile/.vscode` | 2 | 0 | I |
| `apps/mobile/assets` | 80 | 0 | I |
| `apps/mobile/jest` | 1 | 0 | I |
| `apps/mobile/plugins` | 7 | 4 | P • native build surfaces |
| `apps/mobile/scripts` | 1 | 0 | I |
| `apps/mobile/src/__tests__` | 21 | 21 | P • cross-cutting assertions |
| `apps/mobile/src/achievements` | 11 | 5 | I |
| `apps/mobile/src/analytics` | 35 | 12 | I |
| `apps/mobile/src/app` | 57 | 34 | P • routes and old screen tests |
| `apps/mobile/src/assistant` | 4 | 1 | I |
| `apps/mobile/src/bootstrap` | 2 | 1 | I |
| `apps/mobile/src/brio` | 12 | 0 | D • journal, dock and Blitz |
| `apps/mobile/src/components` | 170 | 70 | P • shared host and navigation |
| `apps/mobile/src/constants` | 3 | 1 | I |
| `apps/mobile/src/content` | 9 | 5 | I |
| `apps/mobile/src/cosmetics` | 12 | 4 | I |
| `apps/mobile/src/data-portability` | 43 | 26 | D • restore and merge |
| `apps/mobile/src/db` | 54 | 29 | D • adapters and migrations |
| `apps/mobile/src/entitlements` | 5 | 1 | I |
| `apps/mobile/src/games` | 1023 | 381 | D • individual review below |
| `apps/mobile/src/global.css` | 1 | 0 | I |
| `apps/mobile/src/governance` | 5 | 5 | P • contract checks |
| `apps/mobile/src/hooks` | 8 | 3 | P • read failure semantics |
| `apps/mobile/src/mastery` | 5 | 2 | I |
| `apps/mobile/src/notifications` | 5 | 1 | I |
| `apps/mobile/src/personalization` | 9 | 2 | P • selection signals |
| `apps/mobile/src/platform` | 8 | 2 | I |
| `apps/mobile/src/progression` | 8 | 4 | P • refresh and metadata |
| `apps/mobile/src/quests` | 18 | 9 | I |
| `apps/mobile/src/rating` | 11 | 6 | P • expected score and XP |
| `apps/mobile/src/registry` | 6 | 3 | D • discovery and lazy imports |
| `apps/mobile/src/rewards` | 7 | 4 | I |
| `apps/mobile/src/routing` | 6 | 2 | I |
| `apps/mobile/src/sdk` | 41 | 21 | P • RNG, difficulty and session contracts |
| `apps/mobile/src/spotlight` | 2 | 1 | I |
| `apps/mobile/src/streaks` | 13 | 6 | I |
| `apps/mobile/src/sync` | 6 | 1 | I |
| `apps/mobile/src/test-utils` | 18 | 7 | I |
| `apps/mobile/src/theme` | 7 | 3 | I |
| `apps/mobile/src/workout` | 41 | 21 | P • creation and weighting |
| `docs` | 12 | 0 | P • parking and constitution |
| `docs/adr` | 10 | 0 | P • storage, motion and scoring |
| `docs/audits` | 29 | 0 | P • prior findings |
| `docs/bugfixes` | 90 | 0 | I |
| `docs/certification` | 39 | 0 | I |
| `docs/hardening` | 8 | 0 | I |
| `docs/redesign` | 371 | 0 | I |
| `docs/release` | 1 | 0 | I |
| `docs/reviews` | 4 | 0 | I |
| `openspec` | 3 | 0 | P • workflow |
| `openspec/changes` | 2384 | 0 | P • status and drift |
| `openspec/specs` | 149 | 0 | P • baseline context |
| `scripts/android` | 14 | 0 | P • QA scope |
| `scripts/artwork` | 7 | 0 | I |
| `scripts/assets` | 1 | 0 | I |
| `scripts/audio` | 1 | 0 | I |
| `scripts/certification` | 9 | 0 | I |
| `scripts` | 12 | 0 | P • generator and validators |
| `scripts/perf` | 73 | 0 | I |
| `scripts/qa` | 85 | 0 | I |

## Catalog reconciliation

VERIFIED as a static catalog. Enumerated 43 game.json files in `apps/mobile/src/games/<id>/`, 43 index modules and matching dynamic imports in `apps/mobile/src/registry/registry.generated.ts`. The line column locates the import. The generator's --check passed. All declare hasTutorial. A declaration is weaker evidence than completing a tutorial with assistive input. The four reports cover the rows below. Actual device playability for each is NOT VERIFIED. Blitz has separate run logic in [Systems](Systems.md). Neither that activity nor retired aliases add catalog entries.

| Realm | Game | Module ID | Loader line | Tests | Review |
|---|---|---|---:|---:|---|
| Attention | Beacon Drift | `attention-flanker-arrows` | 631 | 0 | [GA](GA.md) |
| Attention | Odd One Out | `attention-odd-one-out` | 632 | 11 | [GA](GA.md) |
| Attention | Signal Watch | `attention-sustained-vigilance` | 633 | 8 | [GA](GA.md) |
| Attention | Symbol Tracker | `attention-symbol-tracker` | 634 | 12 | [GA](GA.md) |
| Attention | Target Count | `attention-target-count` | 635 | 11 | [GA](GA.md) |
| Attention | Visual Search | `attention-visual-search` | 636 | 12 | [GA](GA.md) |
| Flexibility | Card Sort | `flexibility-card-sort` | 637 | 11 | [GA](GA.md) |
| Flexibility | Color Stroop | `flexibility-color-stroop` | 638 | 11 | [GA](GA.md) |
| Flexibility | Prism Sort | `flexibility-must-sort` | 639 | 0 | [GA](GA.md) |
| Flexibility | Task Switch | `flexibility-task-switch` | 640 | 12 | [GA](GA.md) |
| Language | Brevity Trim | `language-brevity-trim` | 641 | 0 | [GB](GB.md) |
| Language | Context Fit | `language-context-fit` | 642 | 10 | [GB](GB.md) |
| Language | Sentence Builder | `language-sentence-builder` | 643 | 13 | [GB](GB.md) |
| Language | Word Chain | `language-word-chain` | 644 | 9 | [GB](GB.md) |
| Language | Word Scramble | `language-word-scramble` | 645 | 12 | [GB](GB.md) |
| Logic & Problem Solving | Code Cracker | `logic-code-cracker` | 646 | 11 | [GB](GB.md) |
| Logic & Problem Solving | Deduction Table | `logic-deduction-table` | 647 | 13 | [GB](GB.md) |
| Logic & Problem Solving | Next in Sequence | `logic-next-sequence` | 648 | 10 | [GB](GB.md) |
| Logic & Problem Solving | Order Path | `logic-order-path` | 649 | 12 | [GB](GB.md) |
| Logic & Problem Solving | Rule Grid | `logic-rule-grid` | 650 | 12 | [GB](GB.md) |
| Logic & Problem Solving | Fourfold Links | `logic-word-connections` | 651 | 0 | [GB](GB.md) |
| Math | Deal Hunter | `math-deal-hunter` | 652 | 0 | [GC](GC.md) |
| Math | Equation Builder | `math-equation-builder` | 653 | 14 | [GC](GC.md) |
| Math | Fast Math | `math-fast-math` | 654 | 13 | [GC](GC.md) |
| Math | Missing Operator | `math-missing-operator` | 655 | 15 | [GC](GC.md) |
| Math | Number Line | `math-number-line-estimation` | 656 | 10 | [GC](GC.md) |
| Math | Value Order | `math-value-ordering` | 657 | 9 | [GC](GC.md) |
| Memory | Memory | `memory` | 658 | 12 | [GC](GC.md) |
| Memory | Grid Recall | `memory-grid-recall` | 659 | 9 | [GC](GC.md) |
| Memory | Echo Pulse | `memory-nback-pulse` | 660 | 0 | [GC](GC.md) |
| Memory | Pair Recall | `memory-pair-recall` | 661 | 9 | [GC](GC.md) |
| Memory | Cue Keeper | `memory-prospective-cue` | 662 | 11 | [GC](GC.md) |
| Memory | Running Order | `memory-running-order` | 663 | 13 | [GC](GC.md) |
| Spatial | Coordinate Turn | `spatial-coordinate-turn` | 664 | 11 | [GD](GD.md) |
| Spatial | Fold Match | `spatial-fold-match` | 665 | 8 | [GD](GD.md) |
| Spatial | Grid Navigator | `spatial-grid-nav` | 666 | 12 | [GD](GD.md) |
| Spatial | Mental Rotation | `spatial-mental-rotation` | 667 | 8 | [GD](GD.md) |
| Spatial | Mirror Mosaic | `spatial-mirror-mosaic` | 668 | 0 | [GD](GD.md) |
| Speed | Order Sweep | `speed-order-sweep` | 669 | 6 | [GD](GD.md) |
| Speed | Quick Compare | `speed-quick-compare` | 670 | 10 | [GD](GD.md) |
| Speed | Reaction Time | `speed-reaction-time` | 671 | 10 | [GD](GD.md) |
| Speed | Current Match | `speed-symbol-match` | 672 | 0 | [GD](GD.md) |
| Speed | Tap Rush | `speed-tap-rush` | 673 | 11 | [GD](GD.md) |

## How to read the gaps

Test totals are local to directories. Shared suites may cover a game with zero local tests. Native projects are generated from Expo inputs, so absence of checked-in platform trees cannot establish native build quality. Neither development dependencies on disk nor the deployed preview identify a signed binary. See [QA](QA.md) for the first failing boundary and [the register](Register.md) for separate severity and confidence.

## Route dependency cross-check

Parsed 940 tracked TS and TSX files under apps/mobile/src outside __tests__ and *.test.* with the installed TypeScript AST. Starting from all 21 app modules, followed literal local relative and @/ imports, exports, require and dynamic import calls. Included platform alternatives and index modules, skipped whole type-only declarations. 881 files were in this conservative closure. No unresolved extensionless local specifiers in this scan. Mixed type exports, dead branches and barrel imports can overstate use. Computed paths and build plugins can escape this graph. This is a structural screen, not bundle analysis.

| Source group | In route closure | Files parsed |
|---|---:|---:|
| achievements | 6 | 6 |
| analytics | 23 | 23 |
| app | 21 | 21 |
| assistant | 0 | 3 |
| bootstrap | 1 | 1 |
| brio | 12 | 12 |
| components | 90 | 99 |
| constants | 1 | 2 |
| content | 1 | 4 |
| cosmetics | 8 | 8 |
| data-portability | 16 | 16 |
| db | 23 | 24 |
| entitlements | 0 | 4 |
| games | 587 | 597 |
| hooks | 5 | 5 |
| mastery | 2 | 3 |
| notifications | 0 | 4 |
| personalization | 7 | 7 |
| platform | 3 | 6 |
| progression | 4 | 4 |
| quests | 9 | 9 |
| rating | 5 | 5 |
| registry | 3 | 3 |
| rewards | 3 | 3 |
| routing | 4 | 4 |
| sdk | 20 | 20 |
| spotlight | 0 | 1 |
| streaks | 7 | 7 |
| sync | 0 | 5 |
| test-utils | 0 | 11 |
| theme | 3 | 3 |
| workout | 17 | 20 |

The gap includes components/discovery/suggested-next.tsx, components/mastery/mastery-card.tsx and components/spotlight/spotlight-card.tsx. Tests of those components cannot establish the current tab experience without another entry point. Conversely the disconnected sync and notification surfaces describe future contracts (sync/index.ts:5–16, notifications/index.ts:4–10). Assistant context and entitlement resolution also have no detected app edge. Counting those modules as shipped online services would overstate the product. No deletion or dead-code conclusion follows.
