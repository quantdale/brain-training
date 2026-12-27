import { SCHEMA_VERSION } from '@/db/schema';

export type UnrecognizedKind = 'section' | 'envelope-field' | 'data-field' | 'schema-version';

export interface UnrecognizedItem {
  kind: UnrecognizedKind;
  path: string;
}

export interface ForwardCompatibilityReport {
  lossy: boolean;
  items: UnrecognizedItem[];
  summary: string;
}

export const KNOWN_DATA_SECTIONS: readonly string[] = [
  'schemaVersion',
  'profile',
  'gameSessions',
  'domainRatings',
  'ratingHistory',
  'currencyLedger',
  'gameFavorites',
  'xpAwards',
  'tutorialState',
  'workoutInstances',
  'questDefinitions',
  'questProgress',
  'achievementDefinitions',
  'achievementUnlocks',
];

export const KNOWN_ENVELOPE_FIELDS: readonly string[] = [
  'format',
  'version',
  'createdAt',
  'schemaVersion',
  'checksumAlgorithm',
  'checksum',
  'data',
  'appVersion',
  'engineVersion',
  'manifest',
];

const KNOWN_PROFILE_FIELDS: readonly string[] = [
  'id',
  'displayName',
  'settings',
  'createdAt',
  'updatedAt',
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MAX_REPORTED_ITEMS = 20;
const MAX_PATH_LENGTH = 80;

function describePath(path: string): string {
  return path.length > MAX_PATH_LENGTH ? `${path.slice(0, MAX_PATH_LENGTH)}…` : path;
}

export function detectUnrecognizedContent(parsed: {
  envelope: Record<string, unknown>;
  data: Record<string, unknown>;
}): ForwardCompatibilityReport {
  const items: UnrecognizedItem[] = [];
  const seen = new Set<string>();

  const add = (kind: UnrecognizedKind, path: string): void => {
    const key = `${kind}:${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ kind, path: describePath(path) });
  };

  for (const key of Object.keys(parsed.envelope)) {
    if (!KNOWN_ENVELOPE_FIELDS.includes(key)) add('envelope-field', key);
  }

  for (const key of Object.keys(parsed.data)) {
    if (!KNOWN_DATA_SECTIONS.includes(key)) add('section', `data.${key}`);
  }

  const profile = parsed.data.profile;
  if (isObject(profile)) {
    for (const key of Object.keys(profile)) {
      if (!KNOWN_PROFILE_FIELDS.includes(key)) add('data-field', `data.profile.${key}`);
    }
  }

  const dataSchema =
    typeof parsed.data.schemaVersion === 'number' && Number.isFinite(parsed.data.schemaVersion)
      ? parsed.data.schemaVersion
      : null;
  const envelopeSchema =
    typeof parsed.envelope.schemaVersion === 'number' && Number.isFinite(parsed.envelope.schemaVersion)
      ? parsed.envelope.schemaVersion
      : null;
  const declaredSchema =
    dataSchema !== null && envelopeSchema !== null
      ? Math.max(dataSchema, envelopeSchema)
      : (dataSchema ?? envelopeSchema);
  if (declaredSchema !== null && declaredSchema > SCHEMA_VERSION) {
    add(
      'schema-version',
      `data.schemaVersion=${declaredSchema} (this app supports ${SCHEMA_VERSION})`,
    );
  }

  const sorted = items.sort((a, b) => a.path.localeCompare(b.path));
  const lossy = sorted.length > 0;
  if (!lossy) {
    return { lossy: false, items: [], summary: 'This backup uses only data this version of the app understands.' };
  }

  const shown = sorted.slice(0, MAX_REPORTED_ITEMS);
  const remainder = sorted.length - shown.length;
  const list = shown.map((item) => item.path).join(', ');
  const more = remainder > 0 ? `, and ${remainder} more` : '';
  return {
    lossy: true,
    items: sorted,
    summary:
      `This backup was written by a newer version of the app: ${sorted.length} ` +
      `item${sorted.length === 1 ? '' : 's'} (${list}${more}) ` +
      `cannot be restored by this version and will be lost. ` +
      `Update the app first if you can, or continue to restore anyway.`,
  };
}
