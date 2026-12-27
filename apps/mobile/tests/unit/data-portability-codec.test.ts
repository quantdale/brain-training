import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalString,
  canonicalize,
  writeCanonicalJson,
} from '@/data-portability/canonical-json';
import { Sha256, computeChecksum, sha256Hex } from '@/data-portability/checksum';
import {
  assertBackupTextFits,
  echoId,
  parseAndValidateBackup,
} from '@/data-portability/deserialize';
import { detectUnrecognizedContent } from '@/data-portability/forward-compat';
import { DiagnosticsBudget } from '@/data-portability/diagnostics-budget';
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BackupDataValidationError,
  ChecksumMismatchError,
  MalformedBackupError,
  UnsupportedVersionError,
} from '@/data-portability/types';
import { SCHEMA_VERSION } from '@/db/schema';

function makeValidEnvelope(overrides: Record<string, unknown> = {}): string {
  const payload: Record<string, unknown> = {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: 1_750_000_000_000,
    schemaVersion: SCHEMA_VERSION,
    checksumAlgorithm: 'sha256',
    data: {
      schemaVersion: SCHEMA_VERSION,
      profile: {
        id: 'local',
        displayName: 'Player',
        settings: {},
        createdAt: 1_750_000_000_000,
        updatedAt: 1_750_000_000_000,
      },
      gameSessions: [],
      domainRatings: [],
      ratingHistory: [],
      currencyLedger: [],
      gameFavorites: [],
      xpAwards: [],
      tutorialState: [],
      workoutInstances: [],
      questDefinitions: [],
      questProgress: [],
      achievementDefinitions: [],
      achievementUnlocks: [],
    },
    ...overrides,
  };
  const checksum = computeChecksum(canonicalString(payload));
  return JSON.stringify({ ...payload, checksum });
}

describe('Canonical JSON & FIPS 180-4 SHA-256', () => {
  it('sorts object keys deterministically, matches streaming output, and resists __proto__ pollution', () => {
    const nested = { z: 1, a: { d: true, b: [3, undefined, Number.NaN, 1], c: undefined } };
    const streamed: string[] = [];
    writeCanonicalJson(nested, (chunk) => streamed.push(chunk));
    assert.equal(streamed.join(''), canonicalString(nested));
    assert.equal(canonicalString(nested), '{"a":{"b":[3,null,null,1],"d":true},"z":1}');

    const hostile = JSON.parse('{"__proto__":{"polluted":true},"a":1}');
    const safe = canonicalize(hostile) as Record<string, unknown>;
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(safe, '__proto__'), true);

    assert.throws(() => canonicalString(BigInt(1)), TypeError);
  });

  it('matches standard FIPS 180-4 SHA-256 vectors and is chunk-boundary invariant', () => {
    assert.equal(
      sha256Hex(''),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    assert.equal(
      sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    const multiBlock = 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq';
    assert.equal(
      sha256Hex(multiBlock),
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );

    // Streaming in uneven chunks + multibyte UTF-8 emoji must match single-shot hash
    const text = `brain-training-\u{1F9E0}-${'x'.repeat(130)}`;
    const inc = new Sha256();
    inc.update(text.slice(0, 7));
    inc.update(text.slice(7, 25));
    inc.update(text.slice(25));
    const firstDigest = inc.digestHex();
    // digestHex is non-destructive
    assert.equal(inc.digestHex(), firstDigest);
    assert.equal(firstDigest, sha256Hex(text));
  });
});

describe('Backup deserialization gates & forward compatibility', () => {
  it('enforces all 4 independent rejection gates before any mutation', () => {
    // 1. Malformed JSON / wrong format / non-positive version
    assert.throws(() => parseAndValidateBackup('{not-json'), MalformedBackupError);
    assert.throws(() => parseAndValidateBackup(makeValidEnvelope({ format: 'other' })), MalformedBackupError);
    assert.throws(() => parseAndValidateBackup(makeValidEnvelope({ version: 0 })), MalformedBackupError);
    assert.throws(() => assertBackupTextFits('abcdef', 5), MalformedBackupError);

    // 2. Unsupported future version
    assert.throws(
      () => parseAndValidateBackup(makeValidEnvelope({ version: BACKUP_FORMAT_VERSION + 1 })),
      UnsupportedVersionError,
    );

    // 3. Tampered checksum
    const valid = JSON.parse(makeValidEnvelope()) as Record<string, unknown>;
    valid.createdAt = 1;
    assert.throws(() => parseAndValidateBackup(JSON.stringify(valid)), ChecksumMismatchError);

    // 4. Valid checksum but invalid data section shape
    assert.throws(
      () => parseAndValidateBackup(makeValidEnvelope({ data: { gameSessions: 'not-an-array' } })),
      BackupDataValidationError,
    );
  });

  it('bounds hostile echoed ids, budgets diagnostics, and flags future content as lossy', () => {
    const megaId = 'x'.repeat(500);
    const echoed = echoId(megaId);
    assert.ok(echoed.length < 120);
    assert.match(echoed, /chars\)$/);

    const budget = new DiagnosticsBudget({ tierLimits: { structural: 2, row: 2 } });
    for (let i = 0; i < 5; i += 1) budget.note('row', `row ${i}`);
    budget.note('structural', 'missing section');
    assert.equal(budget.total, 6);
    assert.equal(budget.dropped, 3);
    // Structural messages survive truncation ahead of noisy row messages
    assert.ok(budget.messages().some((m) => m.includes('missing section')));

    const parsed = parseAndValidateBackup(
      makeValidEnvelope({
        schemaVersion: SCHEMA_VERSION + 2,
        futureEnvelopeFlag: true,
        data: {
          schemaVersion: SCHEMA_VERSION + 2,
          profile: {
            id: 'local',
            displayName: 'Player',
            settings: {},
            createdAt: 1_750_000_000_000,
            updatedAt: 1_750_000_000_000,
            futureBadge: 'gold',
          },
          gameSessions: [],
          domainRatings: [],
          ratingHistory: [],
          currencyLedger: [],
          gameFavorites: [],
          xpAwards: [],
          tutorialState: [],
          workoutInstances: [],
          questDefinitions: [],
          questProgress: [],
          achievementDefinitions: [],
          achievementUnlocks: [],
          futureSection: [{ id: 1 }],
        },
      }),
    );

    const compat = detectUnrecognizedContent(parsed.raw);
    assert.equal(compat.lossy, true);
    const kinds = new Set(compat.items.map((item) => item.kind));
    assert.ok(kinds.has('schema-version'));
    assert.ok(kinds.has('section'));
    assert.ok(kinds.has('envelope-field'));
    assert.ok(kinds.has('data-field'));
  });
});
