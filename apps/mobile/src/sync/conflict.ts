import type { SyncDto } from './types';
import { canonicalString } from '../data-portability/canonical-json';

export interface LastWriteWinsDescriptor {
  readonly kind: 'last-write-wins';
}

export type FieldMergeRule = 'last-write-wins' | 'max' | 'min' | 'sum';

export interface FieldMergeDescriptor<T> {
  readonly kind: 'field-merge';
  readonly fields: { [K in keyof T]?: FieldMergeRule };
  readonly defaultRule: FieldMergeRule;
}

export type ConflictPolicyDescriptor<T> =
  | LastWriteWinsDescriptor
  | FieldMergeDescriptor<T>;

export interface FieldResolution {
  readonly field: string;
  readonly rule: FieldMergeRule;
  readonly localValue: unknown;
  readonly remoteValue: unknown;
  readonly resolvedValue: unknown;
}

export interface MergeResult<T> {
  readonly merged: T;
  readonly resolutions: readonly FieldResolution[];
}

export function resolveLastWriteWins<T extends SyncDto>(local: T, remote: T): T {
  if (local.updatedAt !== remote.updatedAt) {
    return local.updatedAt > remote.updatedAt ? local : remote;
  }
  if (local.id !== remote.id) {
    return local.id > remote.id ? local : remote;
  }

  // INVARIANT: Break equal-timestamp same-id ties via canonical JSON so resolution is symmetric and device-independent.
  return canonicalString(local) >= canonicalString(remote) ? local : remote;
}

function pickByRule(
  rule: FieldMergeRule,
  field: string,
  localValue: unknown,
  remoteValue: unknown,
  winner: SyncDto,
): { value: unknown; effectiveRule: FieldMergeRule } {
  const numeric =
    typeof localValue === 'number' && typeof remoteValue === 'number'
      ? { a: localValue, b: remoteValue }
      : null;

  switch (rule) {
    case 'max':
      if (numeric) return { value: Math.max(numeric.a, numeric.b), effectiveRule: rule };
      break;
    case 'min':
      if (numeric) return { value: Math.min(numeric.a, numeric.b), effectiveRule: rule };
      break;
    case 'sum':
      if (numeric) return { value: numeric.a + numeric.b, effectiveRule: rule };
      break;
    case 'last-write-wins':
      return {
        value: (winner as unknown as Record<string, unknown>)[field],
        effectiveRule: rule,
      };
  }
  return {
    value: (winner as unknown as Record<string, unknown>)[field],
    effectiveRule: 'last-write-wins',
  };
}

export function resolveFieldMerge<
  T extends SyncDto & Record<string, unknown>,
>(
  local: T,
  remote: T,
  descriptor: FieldMergeDescriptor<T>,
): MergeResult<T> {
  const winner = resolveLastWriteWins(local, remote);

  if (local.deleted || remote.deleted) {
    return { merged: winner, resolutions: [] };
  }

  const merged: Record<string, unknown> = { ...winner };
  const resolutions: FieldResolution[] = [];

  const keys = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort();
  for (const key of keys) {
    const localValue = local[key];
    const remoteValue = remote[key];
    if (localValue === remoteValue) continue;

    const rule =
      key === 'id'
        ? 'last-write-wins'
        : (descriptor.fields[key as keyof T] ?? descriptor.defaultRule);
    const { value: resolvedValue, effectiveRule } = pickByRule(
      rule,
      key,
      localValue,
      remoteValue,
      winner,
    );
    merged[key] = resolvedValue;
    resolutions.push({
      field: key,
      rule: effectiveRule,
      localValue,
      remoteValue,
      resolvedValue,
    });
  }

  merged['updatedAt'] = Math.max(local.updatedAt, remote.updatedAt);
  merged['deleted'] = false;

  return {
    merged: merged as unknown as T,
    resolutions,
  };
}
