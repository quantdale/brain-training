import { SDK_VERSION } from '../version';
import type { DifficultyLevel } from './difficulty';

/** Arbitrary generator details (algorithm params, content pack ids, ...). */
export interface GeneratorInfo {
  readonly [key: string]: string | number | boolean;
}

export interface DiagnosticMetadata {
  readonly gameId: string;
  readonly sdkVersion: string;
  readonly gameVersion: string;
  readonly generatorVersion: string | null;
  readonly seed: string | null;
  readonly difficulty: DifficultyLevel;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
  readonly generatorInfo?: GeneratorInfo;
}

/**
 * Build diagnostic metadata; `sdkVersion` defaults to the current
 * `SDK_VERSION` and can be overridden (e.g. when replaying old formats).
 */
export function createDiagnosticMetadata(
  input: Omit<DiagnosticMetadata, 'sdkVersion'> & { sdkVersion?: string },
): DiagnosticMetadata {
  return { sdkVersion: SDK_VERSION, ...input };
}
