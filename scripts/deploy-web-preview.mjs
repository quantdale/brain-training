#!/usr/bin/env node
/**
 * Deploy the current branch's Expo web build to the dedicated
 * `quantdales-projects/brain-training` Vercel project and update the stable
 * reusable evaluation alias (`https://brain-training-mu.vercel.app`).
 *
 * Usage (from repo root):
 *   node scripts/deploy-web-preview.mjs
 *
 * Or from apps/mobile:
 *   npm run deploy:preview
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const TEAM_SCOPE = process.env.VERCEL_SCOPE || 'quantdales-projects';
const PROJECT_NAME = process.env.VERCEL_PROJECT || 'brain-training';
const STABLE_ALIAS = process.env.VERCEL_PREVIEW_ALIAS || 'brain-training-mu.vercel.app';
const VERCEL_BIN = process.platform === 'win32' ? 'vercel.cmd' : 'vercel';

function runVercel(args, { capture = false } = {}) {
  const result = spawnSync(VERCEL_BIN, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    if (capture) {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
    }
    process.exit(result.status ?? 1);
  }
  return result;
}

console.log(`[deploy-web-preview] Linking ${TEAM_SCOPE}/${PROJECT_NAME}...`);
runVercel(['link', '--project', PROJECT_NAME, '--scope', TEAM_SCOPE, '--yes']);

console.log('[deploy-web-preview] Deploying Expo web bundle to Vercel...');
const deploy = runVercel(['deploy', '--scope', TEAM_SCOPE, '--yes'], { capture: true });
const combined = `${deploy.stdout ?? ''}\n${deploy.stderr ?? ''}`;
process.stdout.write(combined);

const urlMatches = combined.match(/https:\/\/[a-z0-9-]+-[a-z0-9-]+-quantdales-projects\.vercel\.app/gi)
  ?? combined.match(/https:\/\/[a-z0-9.-]+\.vercel\.app/gi);
const deployedUrl = urlMatches?.[urlMatches.length - 1];

if (!deployedUrl) {
  console.error('[deploy-web-preview] Could not parse deployed Vercel URL from CLI output.');
  process.exit(1);
}

console.log(`[deploy-web-preview] Pointing stable alias https://${STABLE_ALIAS} -> ${deployedUrl}`);
runVercel(['alias', 'set', deployedUrl, STABLE_ALIAS, '--scope', TEAM_SCOPE]);

console.log(`\nReady! Stable protected evaluation URL:\n  https://${STABLE_ALIAS}\n`);
