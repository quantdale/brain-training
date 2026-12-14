# CLAUDE.md

Read and follow [AGENTS.md](AGENTS.md) as the canonical guide for this repository (`quantdale/brain-training`), including the **Product First, Engineering Second** philosophy, exploration vs. hardening workflow, and essential safeguards.

Also check [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md) for the exact Expo v57 versioned docs pointer before writing Expo/RN code.

## Quick Commands

```bash
node scripts/validate-repo-state.mjs
cd apps/mobile && npm run typecheck && npm run test:ci && npm run lint
node scripts/generate-game-registry.mjs --check
```

## Critical Reminders

- **No host-input hijacking:** Automation must remain emulator-local (ADB / ARTEMIS / accessibility hierarchy), never moving the host mouse or stealing desktop focus.
- **Offline-first & secrets:** Keep core gameplay/SQLite offline-first; never commit or log credentials/tokens; strip QA controls from production builds.
