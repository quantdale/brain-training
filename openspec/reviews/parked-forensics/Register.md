# Findings register

[Review index](README.md) · [Coverage](Inventory.md)

**0 Critical · 2 High · 22 Medium · 11 Low · 2 Opportunity**. 37 unique findings. Sorted by severity then ID. Confidence concerns the stated condition, not its prevalence. Report links lead to the evidence sections. The original UX-01 is merged into SYS-01. Numbering gaps are intentional.

| ID | Severity | Confidence | Classification | Finding |
|---|---|---|---|---|
| [INT-01](Integration.md#int-01--high--high--all-five-challenge-levels-collapse-to-the-maximum-rating-input-in-eight-games) | High | High | Confirmed defect | All five challenge levels collapse to the maximum rating input in eight games |
| [QA-01](QA.md#qa-01--high--high--eight-games-fail-the-provenance-contract-and-block-all-four-required-workflows) | High | High | Assurance gap | Eight games fail the provenance contract and block all four required workflows |
| [DB-01](DB.md#db-01--medium--high--browser-commit-can-report-success-after-snapshot-storage-aborts) | Medium | High | Confirmed defect | Browser commit can report success after snapshot storage aborts |
| [DB-02](DB.md#db-02--medium--high--a-stale-browser-tab-can-supersede-newer-history) | Medium | High | Data or reliability risk | A stale browser tab can supersede newer history |
| [DB-03](DB.md#db-03--medium--medium--failed-snapshot-hydration-can-lead-to-replacement-of-recoverable-data) | Medium | Medium | Data or reliability risk | Failed snapshot hydration can lead to replacement of recoverable data |
| [GA-01](GA.md#ga-01--medium--high--a-task-switch-run-can-omit-switching-and-withhold-the-entire-switch-component) | Medium | High | Confirmed defect | A Task Switch run can omit switching and withhold the entire switch component |
| [GB-01](GB.md#gb-01--medium--high--one-partial-edit-can-outscore-several-completed-sentences) | Medium | High | Confirmed defect | One partial edit can outscore several completed sentences |
| [GB-02](GB.md#gb-02--medium--high--word-scramble-perfect-session-ceiling-depends-on-the-draw) | Medium | High | Product quality | Word Scramble perfect-session ceiling depends on the draw |
| [GC-01](GC.md#gc-01--medium--high--echo-pulse-offers-adaptive-but-fixes-the-entire-session-in-advance) | Medium | High | Confirmed defect | Echo Pulse offers Adaptive but fixes the entire session in advance |
| [GC-02](GC.md#gc-02--medium--medium--echo-pulse-can-credit-a-late-choice-if-input-wins-the-expiry-race) | Medium | Medium | Timing risk | Echo Pulse can credit a late choice if input wins the expiry race |
| [GD-01](GD.md#gd-01--medium--high--mirror-mosaic-credits-a-final-stone-after-time-expires) | Medium | High | Timing risk | Mirror Mosaic credits a final stone after time expires |
| [GD-02](GD.md#gd-02--medium--high--current-match-gives-substantial-performance-credit-without-observing-a-card) | Medium | High | Product quality | Current Match gives substantial performance credit without observing a card |
| [INT-02](Integration.md#int-02--medium--high--studio-results-drop-earned-coins-even-when-the-ledger-credits-them) | Medium | High | Confirmed defect | Studio results drop earned coins even when the ledger credits them |
| [INT-03](Integration.md#int-03--medium--high--version-columns-disagree-with-the-recorded-semantic-versions) | Medium | High | Confirmed defect | Version columns disagree with the recorded semantic versions |
| [QA-02](QA.md#qa-02--medium--high--governance-assertions-inspect-the-home-re-export-instead-of-brio-behavior) | Medium | High | Assurance gap | Governance assertions inspect the Home re-export instead of Brio behavior |
| [QA-03](QA.md#qa-03--medium--high--the-mobile-typescript-gate-fails-independently-of-provenance) | Medium | High | Assurance gap | The mobile TypeScript gate fails independently of provenance |
| [SYS-01](Systems.md#sys-01--medium--high--failed-reads-look-like-a-new-or-unchanged-player) | Medium | High | Confirmed defect | Failed reads look like a new or unchanged player |
| [SYS-02](Systems.md#sys-02--medium--high--a-degraded-read-can-lower-a-saved-blitz-record) | Medium | High | Data or reliability risk | A degraded read can lower a saved Blitz record |
| [SYS-04](Systems.md#sys-04--medium--high--every-dock-destination-pays-for-the-whole-journal) | Medium | High | Architecture | Every dock destination pays for the whole journal |
| [SYS-06](Systems.md#sys-06--medium--high--native-overlays-rely-on-a-style-available-only-in-the-web-implementation) | Medium | High | Confirmed defect | Native overlays rely on a style available only in the web implementation |
| [UX-02](UX.md#ux-02--medium--high--brio-treats-inherited-reduced-motion-as-off) | Medium | High | Product quality | Brio treats inherited reduced motion as off |
| [UX-03](UX.md#ux-03--medium--high--blitz-starts-with-a-visual-memory-task-lacking-equivalent-tile-semantics) | Medium | High | Product quality | Blitz starts with a visual memory task lacking equivalent tile semantics |
| [W-01](Assumptions.md#w-01--medium--high--neutral-workout-selection-ignores-supplied-prior-membership) | Medium | High | Confirmed defect | Neutral workout selection ignores supplied prior membership |
| [W-02](Assumptions.md#w-02--medium--high--daily-plan-generation-cost-grows-with-calendar-age) | Medium | High | Architecture | Daily plan generation cost grows with calendar age |
| [DB-04](DB.md#db-04--low--high--failed-web-begin-leaves-later-standalone-writes-outside-snapshot-flushing) | Low | High | Confirmed defect | Failed web BEGIN leaves later standalone writes outside snapshot flushing |
| [GA-02](GA.md#ga-02--low--high--prism-sort-documents-a-wider-full-speed-window-than-it-awards) | Low | High | Confirmed defect | Prism Sort documents a wider full-speed window than it awards |
| [GC-03](GC.md#gc-03--low--high--faster-wrong-answers-improve-echo-pulses-normalized-result) | Low | High | Confirmed defect | Faster wrong answers improve Echo Pulse’s normalized result |
| [GD-03](GD.md#gd-03--low--high--current-match-adaptive-decoys-follow-card-count-regardless-of-success) | Low | High | Confirmed defect | Current Match adaptive decoys follow card count regardless of success |
| [GD-04](GD.md#gd-04--low--high--tap-rush-restart-ownership-test-stops-before-checking-replay) | Low | High | Assurance gap | Tap Rush restart ownership test stops before checking replay |
| [SP-01](SP.md#sp-01--low--high--android-copies-a-selected-document-before-applying-the-backup-size-limit) | Low | High | Data or reliability risk | Android copies a selected document before applying the backup size limit |
| [SP-02](SP.md#sp-02--low--high--successful-wipe-leaves-the-import-draft-readable-in-the-same-screen) | Low | High | Confirmed defect | Successful wipe leaves the import draft readable in the same screen |
| [SP-03](SP.md#sp-03--low--high--web-privacy-screens-describe-android-backup-behavior) | Low | High | Confirmed defect | Web privacy screens describe Android backup behavior |
| [SYS-03](Systems.md#sys-03--low--high--sprint-accepts-responses-between-expiry-and-the-next-tick) | Low | High | Timing risk | Sprint accepts responses between expiry and the next tick |
| [SYS-05](Systems.md#sys-05--low--high--a-green-state-check-reports-a-campaign-the-owner-stopped) | Low | High | Architecture | A green state check reports a campaign the owner stopped |
| [UX-04](UX.md#ux-04--low--high--a-single-blitz-answer-dispatches-two-tactile-requests) | Low | High | Product quality | A single Blitz answer dispatches two tactile requests |
| [UX-05](UX.md#ux-05--opportunity--high--atlas-realm-exploration-repeatedly-selects-from-two-games) | Opportunity | High | Product hypothesis | Atlas realm exploration repeatedly selects from two games |
| [W-03](Assumptions.md#w-03--opportunity--high--domain-priority-can-dominate-variety-completely) | Opportunity | High | Product hypothesis | Domain priority can dominate variety completely |

## Priority within the same severity

The qualification failure obscures the rest of the evidence. For existing users, trustworthy persistence and honest status outrank catalog variety. DB-01 through DB-04 affect a personal browser preview. Their impact would require reassessment if it became primary storage. SYS-01 and SYS-02 share an initiating read failure but have distinct consequences, presentation versus durable overwrite. W-01 and W-02 separate selection correctness from cost. Timer findings share a pattern across independently implemented handlers, so a demonstration in one module cannot verify another.

QA-02 and GD-04 identify failing tests that do not reach their intended behavioral assertions. A different unresolved failure in the same run is not assigned the same cause. Research questions and observations without a numbered heading carry no additional severity count.
