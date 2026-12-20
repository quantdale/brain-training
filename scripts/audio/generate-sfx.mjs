#!/usr/bin/env node
/**
 * Deterministic tactile marimba & wood-block SFX synthesizer.
 * Generates 7 crisp 1ch 16-bit 44.1 kHz PCM WAV cues in apps/mobile/assets/sfx/.
 *
 * Usage:
 *   node scripts/audio/generate-sfx.mjs [--check] [--help]
 *     --check   verify every emitted byte without modifying the checkout
 *     --help    print usage and exit 0
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: node scripts/audio/generate-sfx.mjs [--check] [--help]';
const args = process.argv.slice(2);
for (const a of args) {
  if (a === '--check' || a === '--help') continue;
  console.error(`${a.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${a}\n`);
  console.error(USAGE);
  process.exit(2);
}
if (args.includes('--help')) {
  console.log(USAGE);
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'apps/mobile/assets/sfx');
const check = args.includes('--check');

const SAMPLE_RATE = 44_100;
const TWO_PI = Math.PI * 2;

/** Deterministic Mulberry32 PRNG for subtle mallet-strike wood texture. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mix a warm rosewood marimba bar strike into `buffer` starting at `startSec`. */
function addMarimbaNote(buffer, {
  freq,
  startSec,
  durationSec,
  gain = 0.55,
  decaySec = 0.085,
  brightness = 0.16,
  seed = 1,
}) {
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(durationSec * SAMPLE_RATE);
  const attackSamples = Math.max(1, Math.floor(0.0022 * SAMPLE_RATE));
  const releaseSamples = Math.max(1, Math.floor(0.014 * SAMPLE_RATE));
  const rand = mulberry32(seed);

  for (let i = 0; i < length; i += 1) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= buffer.length) continue;
    const t = i / SAMPLE_RATE;

    // Smooth raised-cosine attack (zero pop) and gentle tail fade-out.
    const attack = i < attackSamples ? 0.5 * (1 - Math.cos((Math.PI * i) / attackSamples)) : 1;
    const tail = i > length - releaseSamples
      ? 0.5 * (1 + Math.cos((Math.PI * (i - (length - releaseSamples))) / releaseSamples))
      : 1;

    // Rosewood marimba partials: strong fundamental + tuned 4th harmonic (2 octaves up)
    // that decays ~3.5x faster, plus subtle 2nd/3rd warm body overtones.
    const env0 = Math.exp(-t / decaySec);
    const env2 = Math.exp(-t / (decaySec * 0.42));
    const env4 = Math.exp(-t / (decaySec * 0.28));

    const fundamental = Math.sin(TWO_PI * freq * t) * env0;
    const body2 = 0.07 * Math.sin(TWO_PI * freq * 2 * t) * env2;
    const body3 = 0.035 * Math.sin(TWO_PI * freq * 3 * t) * env2;
    const overtone4 = brightness * Math.sin(TWO_PI * freq * 4 * t) * env4;

    // Brief wooden mallet contact transient (~3 ms)
    const malletEnv = Math.exp(-t / 0.0018);
    const mallet = 0.08 * ((rand() * 2 - 1) * 0.45 + Math.sin(TWO_PI * freq * 6.2 * t) * 0.55) * malletEnv;

    buffer[idx] += gain * attack * tail * (fundamental + body2 + body3 + overtone4 + mallet);
  }
}

/** Mix a crisp, organic muted wood-block tap into `buffer`. */
function addWoodTap(buffer, { startSec = 0, durationSec = 0.055, gain = 0.52, seed = 42 }) {
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(durationSec * SAMPLE_RATE);
  const attackSamples = Math.max(1, Math.floor(0.0012 * SAMPLE_RATE));
  const releaseSamples = Math.max(1, Math.floor(0.008 * SAMPLE_RATE));
  const rand = mulberry32(seed);

  for (let i = 0; i < length; i += 1) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= buffer.length) continue;
    const t = i / SAMPLE_RATE;

    const attack = i < attackSamples ? 0.5 * (1 - Math.cos((Math.PI * i) / attackSamples)) : 1;
    const tail = i > length - releaseSamples
      ? 0.5 * (1 + Math.cos((Math.PI * (i - (length - releaseSamples))) / releaseSamples))
      : 1;

    // Hollow resonant wood cavity modes (non-beepy rapid decay)
    const body = 0.72 * Math.sin(TWO_PI * 760 * t) * Math.exp(-t / 0.011)
      + 0.34 * Math.sin(TWO_PI * 1190 * t) * Math.exp(-t / 0.0075)
      + 0.14 * Math.sin(TWO_PI * 2140 * t) * Math.exp(-t / 0.003);
    const knock = 0.16 * (rand() * 2 - 1) * Math.exp(-t / 0.0014);

    buffer[idx] += gain * attack * tail * (body + knock);
  }
}

/** Encode mono float samples [-1, 1] into a standard 16-bit PCM RIFF/WAV buffer. */
function encodeWav(samples) {
  const dataBytes = samples.length * 2;
  const wav = Buffer.alloc(44 + dataBytes);

  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16); // PCM chunk size
  wav.writeUInt16LE(1, 20); // PCM format
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28); // Byte rate
  wav.writeUInt16LE(2, 32); // Block align
  wav.writeUInt16LE(16, 34); // Bits per sample
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    // Gentle soft limiter prevents any digital clipping on warm multi-note chords
    const limited = Math.tanh(samples[i] * 1.05);
    const clamped = Math.max(-1, Math.min(1, limited));
    wav.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return wav;
}

function synthesize(durationSec, compose) {
  const buffer = new Float64Array(Math.floor(durationSec * SAMPLE_RATE));
  compose(buffer);
  return encodeWav(buffer);
}

function emit(file, bytes) {
  if (check) {
    if (!fs.existsSync(file) || !Buffer.from(fs.readFileSync(file)).equals(Buffer.from(bytes))) {
      throw new Error(`SFX drift: ${path.relative(root, file)}`);
    }
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

// Pentatonic & warm major pitches (Hz)
const C4 = 261.63;
const E4 = 329.63;
const G4 = 392.00;
const C5 = 523.25;
const D5 = 587.33;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880.00;
const C6 = 1046.50;
const D6 = 1174.66;

const CUES = {
  // Soft muted wood-block tactile click
  tap: () => synthesize(0.055, (buf) => {
    addWoodTap(buf, { startSec: 0, durationSec: 0.055, gain: 0.54, seed: 101 });
  }),

  // Warm ascending two-note pentatonic marimba chime (C5 -> G5)
  correct: () => synthesize(0.16, (buf) => {
    addMarimbaNote(buf, { freq: C5, startSec: 0.0, durationSec: 0.11, gain: 0.48, decaySec: 0.048, brightness: 0.16, seed: 201 });
    addMarimbaNote(buf, { freq: G5, startSec: 0.046, durationSec: 0.114, gain: 0.54, decaySec: 0.058, brightness: 0.18, seed: 202 });
  }),

  // Gentle low muted dual-tone wood marimba (E4 -> C4)
  wrong: () => synthesize(0.17, (buf) => {
    addMarimbaNote(buf, { freq: E4, startSec: 0.0, durationSec: 0.095, gain: 0.44, decaySec: 0.042, brightness: 0.07, seed: 301 });
    addMarimbaNote(buf, { freq: C4, startSec: 0.055, durationSec: 0.115, gain: 0.48, decaySec: 0.052, brightness: 0.05, seed: 302 });
  }),

  // Ascending pentatonic marimba arpeggio (C5 -> E5 -> G5 -> C6)
  success: () => synthesize(0.275, (buf) => {
    addMarimbaNote(buf, { freq: C5, startSec: 0.0, durationSec: 0.13, gain: 0.40, decaySec: 0.055, brightness: 0.14, seed: 401 });
    addMarimbaNote(buf, { freq: E5, startSec: 0.048, durationSec: 0.14, gain: 0.44, decaySec: 0.06, brightness: 0.16, seed: 402 });
    addMarimbaNote(buf, { freq: G5, startSec: 0.096, durationSec: 0.15, gain: 0.48, decaySec: 0.068, brightness: 0.18, seed: 403 });
    addMarimbaNote(buf, { freq: C6, startSec: 0.145, durationSec: 0.13, gain: 0.50, decaySec: 0.078, brightness: 0.2, seed: 404 });
  }),

  // Gentle descending soft wood-marimba cadence (G4 -> E4 -> C4)
  failure: () => synthesize(0.255, (buf) => {
    addMarimbaNote(buf, { freq: G4, startSec: 0.0, durationSec: 0.10, gain: 0.40, decaySec: 0.045, brightness: 0.08, seed: 501 });
    addMarimbaNote(buf, { freq: E4, startSec: 0.068, durationSec: 0.11, gain: 0.42, decaySec: 0.05, brightness: 0.07, seed: 502 });
    addMarimbaNote(buf, { freq: C4, startSec: 0.136, durationSec: 0.119, gain: 0.44, decaySec: 0.058, brightness: 0.05, seed: 503 });
  }),

  // Crisp sparkling high pentatonic double-chime (G5 -> A5 -> C6)
  record: () => synthesize(0.195, (buf) => {
    addMarimbaNote(buf, { freq: G5, startSec: 0.0, durationSec: 0.10, gain: 0.42, decaySec: 0.05, brightness: 0.18, seed: 601 });
    addMarimbaNote(buf, { freq: A5, startSec: 0.042, durationSec: 0.11, gain: 0.46, decaySec: 0.055, brightness: 0.2, seed: 602 });
    addMarimbaNote(buf, { freq: C6, startSec: 0.084, durationSec: 0.111, gain: 0.52, decaySec: 0.068, brightness: 0.22, seed: 603 });
  }),

  // Warm celebratory marimba major-9th chord bloom (C5 + D5 + E5 + G5 + D6)
  reward: () => synthesize(0.295, (buf) => {
    addMarimbaNote(buf, { freq: C5, startSec: 0.0, durationSec: 0.295, gain: 0.34, decaySec: 0.11, brightness: 0.14, seed: 701 });
    addMarimbaNote(buf, { freq: E5, startSec: 0.022, durationSec: 0.273, gain: 0.34, decaySec: 0.105, brightness: 0.16, seed: 702 });
    addMarimbaNote(buf, { freq: G5, startSec: 0.044, durationSec: 0.251, gain: 0.36, decaySec: 0.10, brightness: 0.18, seed: 703 });
    addMarimbaNote(buf, { freq: D5, startSec: 0.062, durationSec: 0.233, gain: 0.22, decaySec: 0.095, brightness: 0.14, seed: 704 });
    addMarimbaNote(buf, { freq: D6, startSec: 0.086, durationSec: 0.209, gain: 0.34, decaySec: 0.095, brightness: 0.20, seed: 705 });
  }),
};

let totalBytes = 0;
for (const [name, build] of Object.entries(CUES)) {
  const bytes = build();
  if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF' || bytes.subarray(8, 12).toString('ascii') !== 'WAVE') {
    throw new Error(`Invalid WAV header: ${name}`);
  }
  emit(path.join(outDir, `${name}.wav`), bytes);
  totalBytes += bytes.length;
}

if (totalBytes > 150 * 1024) {
  throw new Error(`Total SFX size ${totalBytes} bytes exceeds 150 KB budget`);
}

console.log(`${check ? 'Verified' : 'Generated'} ${Object.keys(CUES).length} SFX cues; ${totalBytes} bytes (${(totalBytes / 1024).toFixed(1)} KB).`);
