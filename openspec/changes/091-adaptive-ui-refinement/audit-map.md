# Campaign 091 — UI audit and verification

Baseline: `2d02444e`. Chromium against local Expo production exports, using disposable browser data. Checked compact phones (320×568 and 360×640), 390×844 and a 768×1024 tablet viewport. Both Daylight and Starlight were exercised. The five-tab shell, illustrated identity, game rules, reward economy, backup format and offline persistence remain in place.

| Surface | Finding and change | Verification |
| --- | --- | --- |
| Quest and workout | Fixed misleading starter counts and disabled launch during shuffle/resize. Exit explains pack restart versus daily resume. | Switch length, shuffle, launch, cancel and confirm exit. Check that Escape dismisses the pack dialog and exit returns to Quest. |
| Blitz | The dock obscured launch on short phones. Moved it above records, enlarged pause and exit, and hid the puzzle during pause. | Select Sprint, Endless and Zen; launch, pause, resume and discard. Check the arena and lobby at 320 px. |
| Worlds | Search hits were below discovery rails. Search and favorites now prioritize matches; Surprise Me uses the same pool. Use covers instead of unrelated animation. | Check 94 tiles, realm filtering, empty recovery, single favorite plus search, disabled empty random action, info tap, long press, Escape, detail and launch. |
| Practice and play | Oversized practice space separated feedback from answers. Bound scrolling, allow explanations to wrap and clarify the still Symbol Tracker demo. | Answer Potion Ratio at 360×640 and see the next action. Retry a wrong Symbol Tracker pick, finish the demo and pause/resume play. |
| Atlas, detail and results | Average performance was mislabeled accuracy. Distinguish recent versus all-time records and align the activity period. | Finish Potion Ratio, reload and compare 58% performance with 50% accuracy. Follow Atlas → Details → game → trends → 7d → saved result. Check domain and activity screens. |
| Camp and secondary screens | Enlarge switch rows, show selection state and keep trophy content reachable. | Open trophy detail and return, persist reduced motion across reload, inspect Rewards and About, recover from an unknown URL. |
| Backup | Pre-deletion export feedback was offscreen. Report local save and download request separately, next to the trigger. Scope replacement warnings to app data. | Export, preview merge and replace, reject malformed JSON and verify import is disabled. Inject a browser storage failure and verify feedback with deletion still gated by DELETE. No actual wipe or replace. |

## Limits

The catalog-wide tests cover logic, not 94 individual rendered playthroughs. Shared UI was sampled through Classic and Studio journeys. Native bundles exported, but device behavior and assistive technologies were not qualified. Automated scans do not establish full accessibility. Atlas radar truncation on narrow phones remains in the owner-deferred scope. See `.agent/VALIDATION.md` for verification details.
