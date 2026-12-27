#!/usr/bin/env node
'use strict';

import crypto from 'node:crypto';
import { allowsPassiveTerminal, gameMetadata, hasPassiveRoundEvent } from './gameplay-policy.mjs';

export const CONTRACT_VERSION = 'coverage-contract/2.1';

const ISO_TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

export function isIsoTimestamp(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_TIMESTAMP_RE.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (!daysInMonth || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) return false;
  if (zone !== 'Z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
}

function observedGameIdFromHierarchy(controlIds) {
  if (!Array.isArray(controlIds)) return null;
  const ids = new Set();
  for (const controlId of controlIds) {
    if (typeof controlId !== 'string') continue;
    const dot = controlId.indexOf('.');
    const candidate = dot < 0 ? controlId : controlId.slice(0, dot);
    if (gameMetadata(candidate)) ids.add(candidate);
  }
  return ids.size === 1 ? [...ids][0] : null;
}

const TUTORIAL_STATE_SQL = 'SELECT game_id, completed, replay_requested, version, updated_at FROM tutorial_state WHERE game_id = ?';

function observedSessionToken(observation, gameId) {
  const prefix = `${gameId}.session-token.`;
  const tokens = (Array.isArray(observation?.hierarchyControlIds) ? observation.hierarchyControlIds : [])
    .filter((resourceId) => typeof resourceId === 'string' && resourceId.startsWith(prefix))
    .map((resourceId) => resourceId.slice(prefix.length));
  return tokens.length === 1 && tokens[0].length > 0 &&
    observation.controls?.includes(`session-token.${tokens[0]}`) ? tokens[0] : null;
}

function observationHasCapturedHierarchy(observation) {
  const artifact = observation?.hierarchyArtifact;
  return !!(artifact && artifact.kind === ArtifactKind.HIERARCHY &&
    artifact.executionAttemptId === observation.executionAttemptId &&
    artifact.observationSeq === observation.seq &&
    artifact.observationTimestamp === observation.timestamp &&
    artifact.captureReceipt?.file && artifact.captureReceipt?.sha256);
}

function tutorialEvidenceRow(record) {
  const evidence = record?.tutorialStateEvidence;
  if (!evidence || evidence.schemaVersion !== 1 || evidence.executionAttemptId !== record.executionAttemptId ||
      evidence.gameId !== record.gameId || evidence.observationSeq !== 0 ||
      !isIsoTimestamp(evidence.observationTimestamp) || evidence.capturedAt !== evidence.observationTimestamp ||
      (Array.isArray(record.observations) && record.observations.some((observation) => observation?.seq === evidence.observationSeq))) return null;
  const query = evidence.query;
  const row = query?.row;
  if (query?.table !== 'tutorial_state' || query?.sql !== TUTORIAL_STATE_SQL || query?.where?.game_id !== record.gameId ||
      !Array.isArray(query?.columns) || query.columns.join(',') !== 'game_id,completed,replay_requested,version,updated_at') return null;
  if (row !== null && (!row || row.game_id !== record.gameId || ![0, 1].includes(row.completed) ||
      ![0, 1].includes(row.replay_requested) || (row.version !== null && typeof row.version !== 'string') ||
      !Number.isSafeInteger(row.updated_at))) return null;
  const artifact = evidence.artifact;
  if (!artifact || artifact.kind !== ArtifactKind.TUTORIAL_STATE || artifact.executionAttemptId !== record.executionAttemptId ||
      artifact.observationSeq !== evidence.observationSeq || artifact.observationTimestamp !== evidence.observationTimestamp ||
      !artifact.file || !/^[a-f0-9]{64}$/i.test(artifact.sha256 || '') ||
      artifact.captureReceipt?.file == null || !/^[a-f0-9]{64}$/i.test(artifact.captureReceipt.sha256 || '')) return null;
  const indexedArtifact = Array.isArray(record.artifacts)
    ? record.artifacts.find((item) => item?.file === artifact.file && item?.sha256 === artifact.sha256)
    : null;
  if (!indexedArtifact || indexedArtifact.kind !== ArtifactKind.TUTORIAL_STATE ||
      indexedArtifact.executionAttemptId !== artifact.executionAttemptId ||
      indexedArtifact.observationSeq !== artifact.observationSeq || indexedArtifact.observationTimestamp !== artifact.observationTimestamp ||
      indexedArtifact.captureReceipt?.file !== artifact.captureReceipt.file ||
      indexedArtifact.captureReceipt?.sha256 !== artifact.captureReceipt.sha256) return null;
  return row;
}

export function createSha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export const GameStates = Object.freeze({
  INTRO: 'intro',
  TUTORIAL: 'tutorial',
  PLAYING: 'playing',
  RESULTS: 'results',
  EXITED: 'exited',
  LAUNCHER: 'launcher',
  UNKNOWN: 'unknown',
});

export const AxisStatus = Object.freeze({
  ATTEMPTED: 'ATTEMPTED',
  OBSERVED: 'OBSERVED',
  VERIFIED: 'VERIFIED',
  FAILED: 'FAILED',
  BLOCKED: 'BLOCKED',
  NOT_EXECUTED: 'NOT EXECUTED',
});

export const LEVEL_NAME = Object.freeze({
  0: 'no proven native smoke',
  1: 'verified native smoke',
  2: 'verified actual gameplay interaction',
  3: 'verified full-session lifecycle',
  4: 'verified resilience scenario',
});

export function observeState(obs) {
  const controls = Array.isArray(obs?.controls) ? obs.controls.filter((c) => typeof c === 'string') : [];
  const markers = Array.isArray(obs?.screenMarkers) ? obs.screenMarkers : [];
  const gameId = (obs && obs.gameId) || '';
  const observedGameId = obs && obs.observedGameId;
  const hierarchyGameId = observedGameIdFromHierarchy(obs?.hierarchyControlIds);
  const identityVerified = !!gameId && observedGameId === gameId && hierarchyGameId === gameId;
  const screenKind = screenKindOf(obs);

  const has = (suffix) => controls.includes(suffix);
  const feedbackMarkers = controls.filter((c) =>
    /^(verdict|feedback|correct|incorrect|round-result|round-failed)/.test(c),
  );
  const roundControl = controls.find((c) => /^round\.\d+$/.test(c));
  const round = roundControl ? Number(roundControl.split('.')[1]) : null;
  const timeoutMarkers = controls.filter((c) => TIMEOUT_MARKER_RE.test(c));

  let state = GameStates.UNKNOWN;
  switch (screenKind) {
    case ScreenKind.HIERARCHY_FAILURE:
    case ScreenKind.ADB_FAILURE:
    case ScreenKind.CRASH:
    case ScreenKind.SYSTEM_DIALOG:
    case ScreenKind.PERMISSION_DIALOG:
    case ScreenKind.UNKNOWN:
      state = GameStates.UNKNOWN;
      break;
    case ScreenKind.LAUNCHER:
      state = GameStates.LAUNCHER;
      break;
    case ScreenKind.APP_DESTINATION:
      state = GameStates.EXITED;
      break;
    case ScreenKind.GAME_SCREEN:
    default: {
      const gamePresent = controls.length > 0 || (observedGameId != null && observedGameId === gameId);
      if (!gamePresent) { state = GameStates.UNKNOWN; break; }
      if (has('results') || has('result-facts')) state = GameStates.RESULTS;
      else if (controls.some((c) => /(^|[.-])(tutorial|demo)([.-]|$)/i.test(c))) state = GameStates.TUTORIAL;
      else if (
        has('pause') &&
        (has('stage') || has('round-result') || has('round-failed') || has('round-result-board') || feedbackMarkers.length > 0) &&
        !has('intro') && !has('start')
      )
        state = GameStates.PLAYING;
      else if (has('intro') || has('start')) state = GameStates.INTRO;
      else state = GameStates.PLAYING;
      break;
    }
  }

  return { state, round, feedbackMarkers, timeoutMarkers, identityVerified, markers, screenKind };
}

// INVARIANT: Return a canonical string fingerprint so observation equality is by value, never object reference.
export function stateFingerprint(obs) {
  const s = observeState(obs);
  return JSON.stringify({
    state: s.state,
    round: s.round,
    score: (obs && obs.score) != null ? String(obs.score) : null,
    feedback: [...s.feedbackMarkers].sort().join('|'),
    timeout: [...(s.timeoutMarkers || [])].sort().join('|'),
    board: ((obs && obs.boardValues) || []).slice().sort(),
  });
}

export function fingerprintChanged(a, b) {
  return stateFingerprint(a) !== stateFingerprint(b);
}

export const ScreenKind = Object.freeze({
  GAME_SCREEN: 'game-screen',
  APP_DESTINATION: 'app-destination',
  LAUNCHER: 'launcher',
  SYSTEM_DIALOG: 'system-dialog',
  PERMISSION_DIALOG: 'permission-dialog',
  CRASH: 'crash',
  HIERARCHY_FAILURE: 'hierarchy-failure',
  ADB_FAILURE: 'adb-failure',
  UNKNOWN: 'unknown',
});

export const DESTINATION_SCREEN_KINDS = Object.freeze([ScreenKind.APP_DESTINATION]);

const LAUNCHER_PACKAGES = new Set([
  'com.android.launcher', 'com.android.launcher3',
  'com.google.android.apps.nexuslauncher', 'com.sec.android.app.launcher',
  'com.miui.home', 'com.huawei.android.launcher', 'com.oppo.launcher',
]);
const PERMISSION_PACKAGES = new Set([
  'com.android.permissioncontroller', 'com.google.android.permissioncontroller',
]);
const SYSTEM_DIALOG_PACKAGES = new Set(['com.android.systemui', 'android', 'com.android.phone']);

export function deriveScreenKind(input) {
  const {
    expectedPackage, focusPackage, hierarchyStatus, controlCount = 0, appAlive,
  } = input || {};
  if (hierarchyStatus === 'adb-failure') return ScreenKind.ADB_FAILURE;
  if (hierarchyStatus !== 'ok') return ScreenKind.HIERARCHY_FAILURE;
  if (appAlive === false) return ScreenKind.CRASH;
  if (controlCount > 0) return ScreenKind.GAME_SCREEN;
  if (!focusPackage) return ScreenKind.UNKNOWN;
  const focusPkg = String(focusPackage).split('/')[0];
  if (expectedPackage && focusPkg === expectedPackage && appAlive === true) return ScreenKind.APP_DESTINATION;
  if (LAUNCHER_PACKAGES.has(focusPkg)) return ScreenKind.LAUNCHER;
  if (PERMISSION_PACKAGES.has(focusPkg)) return ScreenKind.PERMISSION_DIALOG;
  if (SYSTEM_DIALOG_PACKAGES.has(focusPkg)) return ScreenKind.SYSTEM_DIALOG;
  return ScreenKind.UNKNOWN;
}

function screenKindOf(obs) {
  const m = Array.isArray(obs?.screenMarkers) ? obs.screenMarkers : [];
  if (m.includes('adb-failure')) return ScreenKind.ADB_FAILURE;
  if (m.includes('hierarchy-failure') || m.includes('malformed-hierarchy')) return ScreenKind.HIERARCHY_FAILURE;
  if (m.includes('crash') || m.includes('app-crashed')) return ScreenKind.CRASH;
  if (m.includes('permission-dialog')) return ScreenKind.PERMISSION_DIALOG;
  if (m.includes('system-dialog')) return ScreenKind.SYSTEM_DIALOG;
  const controlCount = Array.isArray(obs?.controls) ? obs.controls.length : 0;
  if (obs?.rawScreen) return deriveScreenKind({ ...obs.rawScreen, controlCount });
  if (m.includes('launcher')) return ScreenKind.LAUNCHER;
  if (controlCount > 0) return ScreenKind.GAME_SCREEN;
  return ScreenKind.UNKNOWN;
}

export const CausalityVerdict = Object.freeze({
  INPUT_ACCEPTED: 'INPUT_ACCEPTED',
  AUTONOMOUS_TIMEOUT: 'AUTONOMOUS_TIMEOUT',
  AUTONOMOUS_PROGRESSION: 'AUTONOMOUS_PROGRESSION',
  AMBIGUOUS_CAUSALITY: 'AMBIGUOUS_CAUSALITY',
  NO_RESPONSE: 'NO_RESPONSE',
});

export const TIMEOUT_MARKER_RE =
  /(^|[.\-])(timeout|time-?up|times-?up|expired|expiry|countdown-zero|round-timeout|streak-expired|time-remaining-zero|missed|trial-missed|trial-timeout)([.\-]|$)/i;

export const ANSWER_FEEDBACK_RE =
  /(^|[.\-])(verdict-correct|verdict-wrong|verdict-incorrect|feedback-correct|feedback-wrong|feedback-incorrect|answer-correct|answer-incorrect|correct-answer|wrong-answer|trial-correct|trial-accepted)([.\-]|$)/i;

export const AMBIGUOUS_FEEDBACK_RE =
  /(^|[.\-])(trial-wrong|round-answer-reveal|answer-reveal|round-result-board|round-result|round-failed)([.\-]|$)/i;

const delta = (a, b) => {
  const na = Number.parseFloat(String((a && a.score) ?? ''));
  const nb = Number.parseFloat(String((b && b.score) ?? ''));
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return null;
  return nb - na;
};

export function projectHierarchyGameplayValues(controls) {
  const suffixes = Object.keys(controls).sort();
  const scoreControlId = ['score-final', 'score-live', 'score'].find((id) => controls[id]) || null;
  const scoreControl = scoreControlId ? controls[scoreControlId] : null;
  return {
    score: scoreControl ? (scoreControl.text || scoreControl.desc || null) : null,
    scoreControlId,
    boardValues: suffixes
      .filter((suffix) => /(tile|card|option|word|choice|cell|item|node|target-card|number|symbol|token|chip|key|display|board|sequence|status|problem|text|answer|label|prompt)(\.\d+)?$/.test(suffix))
      .map((suffix) => `${suffix}=${controls[suffix].text || controls[suffix].desc || ''}`),
    controlDetails: Object.fromEntries(suffixes.map((suffix) => [suffix, {
      text: controls[suffix].text || '', desc: controls[suffix].desc || '',
    }])),
  };
}

function controlIdentity(obs, suffix) {
  const c = ((obs && obs.controlDetails) || {})[suffix];
  if (!c) return null;
  return `${c.text ?? ''}|${c.desc ?? ''}`;
}

export function classifyInputCausality({ target, before, after, action, actionExecuted, actionAcknowledged } = {}) {
  const signals = [];
  if (!before || !after) {
    return { verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY, outcome: null, signals, note: 'before/after observation missing — causality unprovable' };
  }

  let targetChanged = false;
  if (target) {
    const bi = controlIdentity(before, target);
    const ai = controlIdentity(after, target);
    targetChanged = bi !== null && (ai === null || ai !== bi);
    const bval = ((before.boardValues || []).find((v) => v.startsWith(`${target}=`)) || null);
    const aval = ((after.boardValues || []).find((v) => v.startsWith(`${target}=`)) || null);
    if (bval !== aval && (bval !== null || aval !== null)) targetChanged = true;
  }

  if (!fingerprintChanged(before, after) && !targetChanged) {
    return { verdict: CausalityVerdict.NO_RESPONSE, outcome: null, signals: ['no-state-change'], note: 'application state did not change' };
  }
  signals.push('state-changed');
  if (targetChanged) signals.push('target-control-changed');
  else if (target) signals.push('target-control-unchanged');

  const sb = observeState({ ...before, gameId: before.gameId || '' });
  const sa = observeState({ ...after, gameId: after.gameId || '' });

  const timeoutBefore = (sb.feedbackMarkers || []).some((c) => TIMEOUT_MARKER_RE.test(c)) ||
    (before.controls || []).some((c) => TIMEOUT_MARKER_RE.test(c));
  const timeoutAfter = (after.controls || []).some((c) => TIMEOUT_MARKER_RE.test(c));
  const freshTimeout = timeoutAfter && !timeoutBefore;
  if (freshTimeout) signals.push('autonomous-timeout-marker');

  const scoreDelta = delta(before, after);
  if (scoreDelta) signals.push(`score-delta:${scoreDelta}`);

  const freshControls = (after.controls || []).filter((c) => !(before.controls || []).includes(c));
  const answerFb = freshControls.filter((c) => ANSWER_FEEDBACK_RE.test(c));
  const ambiguousFb = freshControls.filter((c) => AMBIGUOUS_FEEDBACK_RE.test(c));
  if (answerFb.length) signals.push(`answer-feedback:${answerFb.join(',')}`);
  if (ambiguousFb.length) signals.push(`ambiguous-feedback:${ambiguousFb.join(',')}`);

  const roundBefore = sb.round;
  const roundAfter = sa.round;
  const roundAdvanced = roundBefore != null && roundAfter != null && roundAfter > roundBefore;
  if (roundAdvanced) signals.push(`round-advance:${roundBefore}->${roundAfter}`);

  if (freshTimeout) {
    if (targetChanged || scoreDelta || answerFb.length) {
      return {
        verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY,
        outcome: null,
        signals,
        note: 'input response and autonomous timeout share one observation window — causality ambiguous',
      };
    }
    return {
      verdict: CausalityVerdict.AUTONOMOUS_TIMEOUT,
      outcome: null,
      signals,
      note: 'observed change is a timed expiry, not an input response',
    };
  }

  const attributable = targetChanged || scoreDelta || answerFb.length;
  if (attributable) {
    // INVARIANT: Action-caused milestones require actionExecuted === true and actionAcknowledged !== false (fail closed).
    const executionProven = actionExecuted === true && actionAcknowledged !== false;
    if (!executionProven) {
      return {
        verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY,
        outcome: null,
        signals: [...signals, 'command-execution-unproven'],
        note: `command not proven executed (actionExecuted=${actionExecuted === undefined ? 'missing' : String(actionExecuted)}, actionAcknowledged=${actionAcknowledged === undefined ? 'missing' : String(actionAcknowledged)}) — the observed change is autonomous/coincidental, never accepted input`,
      };
    }
    const answerFamilyAction = action == null || ['tap', 'type', 'key'].includes(action);
    if (!answerFamilyAction && !targetChanged && !scoreDelta) {
      return {
        verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY,
        outcome: null,
        signals,
        note: `non-answer action '${action}' coincident with an answer verdict surface`,
      };
    }
    let outcome = null;
    if (answerFb.some((c) => /(correct|accepted)/i.test(c))) outcome = 'correct';
    else if (answerFb.some((c) => /(wrong|incorrect)/i.test(c))) outcome = 'incorrect';
    else if (ambiguousFb.length) outcome = 'unknown';
    return {
      verdict: CausalityVerdict.INPUT_ACCEPTED,
      outcome,
      signals,
      note: 'state change is attributable to the issued input',
    };
  }

  if (answerFb.length === 0 && ambiguousFb.length) {
    return {
      verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY,
      outcome: null,
      signals,
      note: 'verdict surface is ambiguous between answered-wrong and missed stimulus',
    };
  }
  if (roundAdvanced) {
    return {
      verdict: CausalityVerdict.AUTONOMOUS_PROGRESSION,
      outcome: null,
      signals,
      note: 'round advanced without an attributable input response',
    };
  }
  return {
    verdict: CausalityVerdict.AMBIGUOUS_CAUSALITY,
    outcome: null,
    signals,
    note: 'fingerprint changed but no signal attributes the change to this input',
  };
}

export const ArtifactKind = Object.freeze({
  SCREENSHOT: 'screenshot',
  HIERARCHY: 'hierarchy',
  EVENT_TRACE: 'event-trace',
  DEVICE_STATE: 'device-state',
  FOREGROUND_IDENTITY: 'foreground-identity',
  BUILD_PROVENANCE: 'build-provenance',
  TUTORIAL_STATE: 'tutorial-state',
});

export const ARTIFACT_REQUIRED_PHASES = Object.freeze([
  'pre-launch', 'launch', 'terminal', 'exit',
]);

export const CAPABILITY_ARTIFACT_REQUIREMENTS = Object.freeze({
  launch: [ArtifactKind.SCREENSHOT, ArtifactKind.HIERARCHY],
  identity: [ArtifactKind.HIERARCHY],
  gameplayEntered: [ArtifactKind.HIERARCHY],
  sessionEnded: [ArtifactKind.SCREENSHOT, ArtifactKind.HIERARCHY],
  safeExit: [ArtifactKind.HIERARCHY],
});

export function observationRequiresArtifact(obs) {
  if (!obs) return false;
  if (obs.requireArtifact === true) return true;
  return ARTIFACT_REQUIRED_PHASES.includes(obs.phase);
}

export function verifyArtifactBytes(artifact, actualBytes) {
  const problems = [];
  const notes = [];
  if (!artifact || typeof artifact !== 'object') return { ok: false, problems: ['artifact is not an object'], notes, computedSha256: null, grade: 'none' };
  if (!Buffer.isBuffer(actualBytes)) return { ok: false, problems: ['artifact bytes unavailable'], notes, computedSha256: null, grade: 'none' };
  const computedSha256 = createSha256(actualBytes);

  if (artifact.sha256) {
    if (artifact.sha256 !== computedSha256) {
      problems.push(`artifact sha256 mismatch: recorded ${artifact.sha256} computed ${computedSha256}`);
    }
    if (artifact.bytes != null && artifact.bytes !== actualBytes.length) {
      problems.push(`artifact byte length mismatch: recorded ${artifact.bytes} actual ${actualBytes.length}`);
    }
    return { ok: problems.length === 0, problems, notes, computedSha256, grade: 'sha256' };
  }

  if (artifact.sha1) {
    const computedSha1 = crypto.createHash('sha1').update(actualBytes).digest('hex');
    if (artifact.sha1 !== computedSha1) {
      problems.push(`artifact sha1 mismatch: recorded ${artifact.sha1} computed ${computedSha1}`);
    }
    notes.push('verified against a LEGACY SHA-1 digest (pre SHA-256 artifact policy); not modern content verification');
    return { ok: problems.length === 0, problems, notes, computedSha256, computedSha1, grade: 'sha1-legacy' };
  }

  problems.push('artifact has no recorded digest (neither sha256 nor sha1) — nothing to verify against');
  return { ok: false, problems, notes, computedSha256, grade: 'none' };
}

export function exactScore(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const match = /^(?:Score\s*:?\s*)?(-?\d+(?:\.\d+)?)$/i.exec(value.trim());
  return match && Number.isFinite(Number(match[1])) ? Number(match[1]) : null;
}

const EVENT_ACTIONS = ['deeplink', 'tap', 'back', 'key', 'type', 'wait'];

export function validateEvent(e) {
  const errors = [];
  if (!e || typeof e !== 'object') return ['event is not an object'];
  if (!EVENT_ACTIONS.includes(e.action)) errors.push(`bad action: ${e.action}`);
  for (const f of ['actionRequested', 'actionExecuted', 'executionAttemptId', 'timestamp']) {
    if (e[f] === undefined || e[f] === null) errors.push(`missing ${f}`);
  }
  if (e.actionRequested !== true && e.actionRequested !== false) errors.push('actionRequested must be boolean');
  if (!Number.isInteger(e.seq) || e.seq < 0) errors.push('seq must be a nonnegative integer');
  if (!isIsoTimestamp(e.timestamp)) errors.push('timestamp must be an ISO-8601/RFC-3339 string with seconds and an explicit timezone');
  if (e.actionExecuted !== true && e.actionExecuted !== false) errors.push('actionExecuted must be boolean');
  if (e.actionRequested === false && e.actionExecuted === true) errors.push('an unrequested action cannot be executed');
  if (e.actionAcknowledged !== true && e.actionAcknowledged !== false && e.actionAcknowledged !== null) {
    errors.push('actionAcknowledged must be true/false/null');
  }
  if (e.transitionObserved !== undefined && typeof e.transitionObserved !== 'boolean') {
    errors.push('transitionObserved must be boolean when present');
  }
  if (e.transitionValid !== undefined && typeof e.transitionValid !== 'boolean') {
    errors.push('transitionValid must be boolean when present');
  }
  if (e.actionAcknowledged === true) {
    if (e.observationBeforeSeq === undefined || e.observationAfterSeq === undefined) {
      errors.push('acknowledged action must reference observationBeforeSeq/observationAfterSeq');
    } else if (!(e.observationAfterSeq > e.observationBeforeSeq)) {
      errors.push('observationAfterSeq must be greater than observationBeforeSeq');
    }
  }
  return errors;
}

const REQUIRED_BUILD_FIELDS = ['gitSha', 'packageName', 'versionName', 'versionCode', 'apkSha256'];
const REQUIRED_DEVICE_FIELDS = ['serial', 'model', 'abi', 'display', 'density'];

export function validateRunRecord(r, opts = {}) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const evidenceMode = opts.evidenceMode || 'portable';
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    return { valid: false, errors: ['run is not an object'], warnings, notes };
  }

  if (!r.executionAttemptId || typeof r.executionAttemptId !== 'string') errors.push('missing executionAttemptId');
  if (!r.gameId || typeof r.gameId !== 'string') errors.push('missing gameId');
  if (opts.knownGames) {
    const registry = opts.knownGames instanceof Set ? opts.knownGames : new Set(opts.knownGames);
    if (typeof r.gameId === 'string' && !registry.has(r.gameId)) {
      errors.push(`unknown game id '${r.gameId}' — not present in the authoritative game registry`);
    }
  } else if (r.knownGameId === false) {
    errors.push('unknown game id');
    notes.push('knownGameId was checked against a caller-supplied flag only — no authoritative registry provided');
  }
  if (!Array.isArray(r.events)) errors.push('missing events[]');
  if (!Array.isArray(r.observations)) errors.push('missing observations[]');
  if (r.artifacts !== undefined && !Array.isArray(r.artifacts)) errors.push('artifacts must be an array when present');

  const canonicalGame = gameMetadata(r.gameId);
  if (!canonicalGame) errors.push(`game id '${r.gameId}' has no authoritative game.json metadata`);
  if (r.hasTutorial !== undefined && typeof r.hasTutorial !== 'boolean') errors.push('hasTutorial must be boolean when present');
  if (canonicalGame && r.hasTutorial !== undefined && r.hasTutorial !== canonicalGame.hasTutorial) {
    errors.push(`hasTutorial contradicts authoritative game.json for '${r.gameId}'`);
  }
  if (r.tutorialState !== undefined) errors.push('legacy tutorialState booleans are unverified; use receipt-indexed tutorialStateEvidence');
  if (r.tutorialStateEvidence !== undefined && r.tutorialStateEvidence !== null && !tutorialEvidenceRow(r)) {
    errors.push('tutorialStateEvidence must bind an actual game-specific SQLite row to an attempt-bound receipt-indexed artifact');
  }
  if (Array.isArray(r.observations)) {
    for (const [i, o] of r.observations.entries()) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) { errors.push(`observations[${i}]: not an object`); continue; }
      for (const field of ['controls', 'screenMarkers', 'boardValues', 'hierarchyControlIds']) {
        if ((field === 'controls' || field === 'screenMarkers' || o[field] !== undefined) &&
            (!Array.isArray(o[field]) || o[field].some((v) => typeof v !== 'string'))) {
          errors.push(`observations[${i}]: ${field} must be a string array`);
        }
      }
      if (o.observedGameId !== undefined && o.observedGameId !== null && typeof o.observedGameId !== 'string') {
        errors.push(`observations[${i}]: observedGameId must be a string or null`);
      }
      if (o.controlDetails !== undefined && (!o.controlDetails || typeof o.controlDetails !== 'object' || Array.isArray(o.controlDetails))) errors.push(`observations[${i}]: invalid controlDetails`);
      if (o.observedGameId !== undefined && observedGameIdFromHierarchy(o.hierarchyControlIds) !== o.observedGameId) {
        errors.push(`observations[${i}]: observedGameId is not backed by the acquired hierarchy resource ids`);
      }
      if (o.observedGameId && Array.isArray(o.hierarchyControlIds)) {
        const hierarchyControls = new Set(o.hierarchyControlIds.flatMap((resourceId) => {
          const prefix = `${o.observedGameId}.`;
          return typeof resourceId === 'string' && resourceId.startsWith(prefix) ? [resourceId.slice(prefix.length)] : [];
        }));
        for (const control of o.controls || []) {
          if (!hierarchyControls.has(control)) errors.push(`observations[${i}]: control '${control}' is not backed by the acquired hierarchy resource ids`);
        }
      }
      if (o.rawScreen !== undefined) {
        const raw = o.rawScreen;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) errors.push(`observations[${i}]: invalid rawScreen`);
        else {
          if (typeof raw.expectedPackage !== 'string' || !raw.expectedPackage) errors.push(`observations[${i}]: rawScreen.expectedPackage missing`);
          if (raw.focusPackage !== undefined && typeof raw.focusPackage !== 'string') errors.push(`observations[${i}]: rawScreen.focusPackage must be a string`);
          if (!['ok', 'empty', 'malformed', 'adb-failure'].includes(raw.hierarchyStatus)) errors.push(`observations[${i}]: invalid rawScreen.hierarchyStatus`);
          if (raw.appAlive !== undefined && typeof raw.appAlive !== 'boolean') errors.push(`observations[${i}]: rawScreen.appAlive must be boolean`);
        }
      }
      if (o.hierarchyArtifact !== undefined && (!o.hierarchyArtifact || typeof o.hierarchyArtifact !== 'object' || Array.isArray(o.hierarchyArtifact))) {
        errors.push(`observations[${i}]: invalid hierarchyArtifact`);
      }
    }
  }
  if (errors.length) return { valid: false, errors, warnings, notes, boundArtifactCount: 0 };

  const parseTimestamp = (value, field) => {
    if (!isIsoTimestamp(value)) {
      errors.push(`${field} must be an ISO-8601/RFC-3339 string with seconds and an explicit timezone`);
      return null;
    }
    return Date.parse(value);
  };
  const startedMs = r.startedAt === undefined ? null : parseTimestamp(r.startedAt, 'startedAt');
  const endedMs = r.endedAt === undefined ? null : parseTimestamp(r.endedAt, 'endedAt');
  if (startedMs !== null && endedMs !== null && endedMs < startedMs) errors.push('endedAt predates startedAt');

  const build = r.buildIdentity || {};
  for (const f of REQUIRED_BUILD_FIELDS) {
    if (build[f] === undefined || build[f] === null || build[f] === '') errors.push(`missing buildIdentity.${f}`);
  }
  const dev = r.deviceProfile || {};
  for (const f of REQUIRED_DEVICE_FIELDS) {
    if (dev[f] === undefined || dev[f] === null || dev[f] === '') errors.push(`missing deviceProfile.${f}`);
  }

  if (Array.isArray(r.events)) {
    const attemptIds = new Set();
    r.events.forEach((e, i) => {
      const errs = validateEvent(e);
      for (const err of errs) errors.push(`events[${i}]: ${err}`);
      if (e && typeof e === 'object' && e.executionAttemptId) attemptIds.add(e.executionAttemptId);
    });
    if (attemptIds.size > 1) errors.push('events span multiple executionAttemptIds (not one coherent attempt)');
    if (attemptIds.size === 1 && r.executionAttemptId && !attemptIds.has(r.executionAttemptId)) {
      errors.push('event executionAttemptId does not match run executionAttemptId');
    }
  }

  const observationsBySeq = new Map(r.observations.map((o) => [o.seq, o]));
  const tutorialEvidence = r.tutorialStateEvidence;
  if (tutorialEvidence && tutorialEvidenceRow(r)) {
    const nextObservation = r.observations.filter((observation) => observation.seq > tutorialEvidence.observationSeq)
      .sort((a, b) => a.seq - b.seq)[0];
    const endTime = nextObservation?.timestamp || r.endedAt;
    const captureTime = Date.parse(tutorialEvidence.capturedAt);
    if (startedMs !== null && captureTime < startedMs) errors.push('tutorialStateEvidence.capturedAt predates attempt');
    if (endTime && captureTime > Date.parse(endTime)) errors.push('tutorialStateEvidence.capturedAt follows its bound observation interval');
    if (!endTime) errors.push('tutorialStateEvidence has no next observation or run end to bound capture time');
  }
  for (const [kind, list] of [['events', r.events], ['observations', r.observations]]) {
    let previousSeq = -1;
    let previousTime = -Infinity;
    for (const [i, item] of list.entries()) {
      if (!item || typeof item !== 'object') continue;
      if (!Number.isInteger(item.seq) || item.seq < 0 || item.seq <= previousSeq) errors.push(`${kind}[${i}]: seq must be unique and strictly ordered`);
      previousSeq = item.seq;
      const time = Date.parse(item.timestamp);
      if (!Number.isFinite(time) || time < previousTime) errors.push(`${kind}[${i}]: timestamp invalid or out of order`);
      previousTime = time;
      if (r.startedAt && time < Date.parse(r.startedAt)) errors.push(`${kind}[${i}]: timestamp predates attempt`);
      if (r.endedAt && time > Date.parse(r.endedAt)) errors.push(`${kind}[${i}]: timestamp follows attempt`);
    }
  }
  for (const [i, e] of r.events.entries()) {
    if (!e || typeof e !== 'object') continue;
    const before = observationsBySeq.get(e.observationBeforeSeq);
    const after = observationsBySeq.get(e.observationAfterSeq);
    if (e.observationBeforeSeq !== undefined || e.observationAfterSeq !== undefined || e.actionAcknowledged === true) {
      if (!before || !after || !(after.seq > before.seq)) errors.push(`events[${i}]: broken or reversed observation references`);
    }
  }

  let boundArtifactCount = 0;
  if (Array.isArray(r.observations)) {
    const seqs = r.observations.map((o) => (o && typeof o === 'object' ? o.seq : undefined));
    const seen = new Set();
    seqs.forEach((s, i) => {
      if (s === undefined || s === null) { errors.push(`observations[${i}]: missing seq`); return; }
      if (seen.has(s)) errors.push(`observations[${i}]: duplicate observation seq ${s}`);
      seen.add(s);
    });
    const acquiredArtifactOwners = new Map();
    r.observations.forEach((o, i) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) { errors.push(`observations[${i}]: not an object`); return; }
      if (!isIsoTimestamp(o.timestamp)) errors.push(`observations[${i}]: timestamp must be strict ISO-8601/RFC-3339`);
      if (!o.phase) warnings.push(`observations[${i}]: missing phase`);
      if (o.state !== undefined) {
        const derived = observeState({ ...o, gameId: r.gameId }).state;
        if (derived !== o.state) errors.push(`observations[${i}]: claimed state '${o.state}' contradicts observed controls (derived '${derived}')`);
      }
      const required = observationRequiresArtifact(o);
      const observationArtifacts = [
        ['evidenceArtifact', o.evidenceArtifact],
        ['hierarchyArtifact', o.hierarchyArtifact],
      ].filter(([, artifact]) => artifact !== undefined && artifact !== null);
      const seenObservationArtifacts = new Set();
      const seenObservationReceipts = new Map();
      for (const [field, art] of observationArtifacts) {
        if (!art || typeof art !== 'object' || Array.isArray(art)) {
          errors.push(`observations[${i}]: ${field} must be an artifact object`);
          continue;
        }
        const key = `${art.file || ''}\0${art.sha256 || art.sha1 || ''}`;
        if (!seenObservationArtifacts.has(key)) boundArtifactCount++;
        seenObservationArtifacts.add(key);
        for (const binding of [art.file, art.captureReceipt?.file].filter(Boolean)) {
          const priorSequence = acquiredArtifactOwners.get(binding);
          if (priorSequence !== undefined && priorSequence !== o.seq) {
            errors.push(`observations[${i}]: acquired artifact or receipt '${binding}' is replayed across observations`);
          } else acquiredArtifactOwners.set(binding, o.seq);
        }
        const priorReceiptArtifact = seenObservationReceipts.get(art.captureReceipt?.file);
        if (priorReceiptArtifact !== undefined && priorReceiptArtifact !== key) {
          errors.push(`observations[${i}]: distinct artifact acquisitions must have distinct capture receipts`);
        } else seenObservationReceipts.set(art.captureReceipt?.file, key);
        if (!art.sha256 && !art.sha1) errors.push(`observations[${i}]: ${field} missing digest`);
        if (typeof art.file !== 'string' || !art.file) errors.push(`observations[${i}]: ${field} missing file binding`);
        if (art.kind && !Object.values(ArtifactKind).includes(art.kind)) {
          errors.push(`observations[${i}]: unknown artifact kind '${art.kind}'`);
        }
        if (field === 'hierarchyArtifact' && art.kind !== ArtifactKind.HIERARCHY) {
          errors.push(`observations[${i}]: hierarchyArtifact must have kind '${ArtifactKind.HIERARCHY}'`);
        }
        if (art.executionAttemptId !== r.executionAttemptId) {
          errors.push(`observations[${i}]: artifact belongs to a different execution attempt`);
        }
        if (art.observationSeq !== o.seq || art.observationTimestamp !== o.timestamp) {
          errors.push(`observations[${i}]: ${field} must bind this observation sequence and timestamp`);
        }
        if (art.captureReceipt === undefined) errors.push(`observations[${i}]: ${field} must have its own capture receipt`);
        if (art.captureReceipt !== undefined &&
            (!art.captureReceipt || typeof art.captureReceipt !== 'object' || Array.isArray(art.captureReceipt) ||
             typeof art.captureReceipt.file !== 'string' || !art.captureReceipt.file ||
             !/^[a-f0-9]{64}$/i.test(art.captureReceipt.sha256 || ''))) {
          errors.push(`observations[${i}]: ${field}.captureReceipt must bind a receipt file and sha256`);
        }
        if (evidenceMode === 'local' && art.sha256 && art.verifiedSha256 && art.verifiedSha256 !== art.sha256) {
          errors.push(`observations[${i}]: artifact hash mismatch (recorded ${art.sha256} != independently computed ${art.verifiedSha256})`);
        }
      }
      if (!observationArtifacts.length && required) {
        if (evidenceMode === 'local') errors.push(`observations[${i}]: required evidence artifact missing`);
        else {
          warnings.push(`observations[${i}]: required evidence artifact missing`);
          notes.push(`observations[${i}]: artifact not verifiable in '${evidenceMode}' mode — this observation is not portable certified evidence`);
        }
      }
    });
  }

  if (Array.isArray(r.artifacts)) {
    r.artifacts.forEach((a, i) => {
      if (!a || typeof a !== 'object' || Array.isArray(a)) { errors.push(`artifacts[${i}]: not an object`); return; }
      if (!a.sha256 && !a.sha1) errors.push(`artifacts[${i}]: missing digest`);
      if (!a.file) errors.push(`artifacts[${i}]: missing file binding`);
      if (!a.captureReceipt || typeof a.captureReceipt !== 'object' || Array.isArray(a.captureReceipt) ||
          typeof a.captureReceipt.file !== 'string' || !a.captureReceipt.file ||
          !/^[a-f0-9]{64}$/i.test(a.captureReceipt.sha256 || '')) {
        errors.push(`artifacts[${i}]: captureReceipt must bind a receipt file and sha256`);
      }
      if (a.executionAttemptId !== r.executionAttemptId) {
        errors.push(`artifacts[${i}]: artifact belongs to a different execution attempt`);
      }
      if (!Number.isInteger(a.observationSeq) || !isIsoTimestamp(a.observationTimestamp)) {
        errors.push(`artifacts[${i}]: artifact must bind an observation sequence and strict timestamp`);
      }
    });
  }

  if (boundArtifactCount === 0 && (r.observations || []).length > 0) {
    if (evidenceMode === 'local') errors.push('no observation carries a verifiable evidence artifact — no certified evidence');
    else {
      warnings.push('no observation carries a verifiable evidence artifact');
      notes.push(`no portable certified evidence in '${evidenceMode}' mode`);
    }
  }

  if (!r.startedAt) warnings.push('missing startedAt');
  return { valid: errors.length === 0, errors, warnings, notes, boundArtifactCount };
}

function obsBySeq(record) {
  const m = new Map();
  for (const o of record.observations || []) m.set(o.seq, o);
  return m;
}

function axis(status, runIds, note, evidence) {
  return { status, runs: runIds ? [runIds] : [], note: note || '', evidence: evidence || [] };
}

const eventSucceeded = (e) => !!e && e.actionExecuted === true && e.actionAcknowledged !== false;

export function deriveCapabilities(record) {
  const validation = validateRunRecord(record);
  if (!validation.valid) {
    return Object.fromEntries(['launch', 'identity', 'render', 'tutorialObserved', 'tutorialCompleted', 'tutorialStatus',
      'gameplayEntered', 'inputAttempted', 'inputAccepted', 'inputCausality', 'feedbackObserved',
      'roundAdvanced', 'autonomousGameplayEvent', 'sessionEnded', 'resultsCurrent', 'safeExit',
      'backgroundRelaunch', 'interruptionRecovery', 'offlineContinuity', 'a11yProfile', 'responsiveTransition']
      .map((name) => [name, axis(AxisStatus.NOT_EXECUTED, record?.executionAttemptId, `invalid record: ${validation.errors.join('; ')}`)]));
  }
  const seqObs = obsBySeq(record);
  const events = [...(record.events || [])].sort((a, b) => (a.seq || 0) - (b.seq || 0));
  const observations = [...(record.observations || [])].sort((a, b) => (a.seq || 0) - (b.seq || 0));
  const attemptId = record.executionAttemptId;

  const states = observations.map((o) => ({ o, s: observeState({ ...o, gameId: record.gameId }) }));
  const firstState = (pred) => states.find((x) => pred(x.s, x.o));

  const identityObs = firstState((s, o) => s.identityVerified && s.state !== GameStates.UNKNOWN && observationHasCapturedHierarchy(o));
  const launchVerified = !!identityObs;
  const renderVerified =
    launchVerified &&
    (identityObs.o.controls || []).some((c) =>
      ['intro', 'start', 'stage', 'tutorial', 'help', 'results'].includes(c),
    );
  const axes = {
    launch: axis(launchVerified ? AxisStatus.VERIFIED : AxisStatus.ATTEMPTED, attemptId,
      launchVerified ? 'game identity observed on device' : 'no observation verifies game identity',
      identityObs ? [`obs#${identityObs.o.seq}`] : []),
    identity: axis(identityObs && identityObs.s.identityVerified ? AxisStatus.VERIFIED : AxisStatus.FAILED,
      attemptId, identityObs ? `observedGameId matches ${record.gameId}` : 'identity never established',
      identityObs ? [`obs#${identityObs.o.seq}`] : []),
    render: axis(renderVerified ? AxisStatus.VERIFIED : AxisStatus.ATTEMPTED, attemptId,
      renderVerified ? 'entry controls rendered' : 'render not proven',
      renderVerified ? [`obs#${identityObs.o.seq}`] : []),
  };

  const tutorialObs = firstState((s) => s.state === GameStates.TUTORIAL);
  const tutorialExit = events.find((e) => {
    if (!eventSucceeded(e)) return false;
    const before = seqObs.get(e.observationBeforeSeq);
    const after = seqObs.get(e.observationAfterSeq);
    if (!before || !after || !observationHasCapturedHierarchy(before) || !observationHasCapturedHierarchy(after)) return false;
    const sb = observeState({ ...before, gameId: record.gameId }).state;
    const sa = observeState({ ...after, gameId: record.gameId }).state;
    return sb === GameStates.TUTORIAL && (sa === GameStates.INTRO || sa === GameStates.PLAYING);
  });
  axes.tutorialObserved = axis(tutorialObs ? AxisStatus.OBSERVED : AxisStatus.NOT_EXECUTED, attemptId,
    tutorialObs ? 'tutorial surface observed' : 'no tutorial observed',
    tutorialObs ? [`obs#${tutorialObs.o.seq}`] : []);
  const tutorialStatus = deriveTutorialStatus({
    metadata: gameMetadata(record.gameId), tutorialStateRow: tutorialEvidenceRow(record),
    tutorialObserved: !!tutorialObs, tutorialCleared: !!tutorialExit,
  });
  axes.tutorialStatus = { ...axis(AxisStatus.OBSERVED, attemptId, tutorialStatus), value: tutorialStatus };
  if (tutorialStatus === TutorialStatus.COMPLETED_THIS_ATTEMPT) {
    axes.tutorialCompleted = axis(AxisStatus.VERIFIED, attemptId, 'tutorial cleared during this attempt',
      tutorialExit ? [`evt#${tutorialExit.seq}`] : []);
  } else if (tutorialStatus === TutorialStatus.PREVIOUSLY_COMPLETED) {
    axes.tutorialCompleted = axis(AxisStatus.VERIFIED, attemptId, 'persisted tutorial_state confirms prior completion', ['tutorialState']);
  } else if (tutorialStatus === TutorialStatus.NOT_REQUIRED) {
    axes.tutorialCompleted = axis(AxisStatus.OBSERVED, attemptId, 'game metadata says no tutorial is required');
  } else if (tutorialStatus === TutorialStatus.REQUIRED_NOT_CLEARED) {
    axes.tutorialCompleted = axis(AxisStatus.FAILED, attemptId, tutorialObs ? 'tutorial observed but not cleared this attempt' : 'persisted tutorial_state says required tutorial is incomplete');
  } else {
    axes.tutorialCompleted = axis(AxisStatus.NOT_EXECUTED, attemptId, 'tutorial applicability or persisted state is unknown');
  }

  const gameplayEntry = events.find((e) => {
    if (!eventSucceeded(e)) return false;
    const before = seqObs.get(e.observationBeforeSeq);
    const after = seqObs.get(e.observationAfterSeq);
    if (!before || !after || !observationHasCapturedHierarchy(before) || !observationHasCapturedHierarchy(after)) return false;
    const sb = observeState({ ...before, gameId: record.gameId });
    const sa = observeState({ ...after, gameId: record.gameId });
    return sb.identityVerified && sa.identityVerified &&
      (sb.state === GameStates.INTRO || sb.state === GameStates.TUTORIAL) && sa.state === GameStates.PLAYING;
  });
  const playingObs = states.filter((x) => x.s.state === GameStates.PLAYING);
  axes.gameplayEntered = axis(gameplayEntry ? AxisStatus.VERIFIED : AxisStatus.ATTEMPTED, attemptId,
    gameplayEntry
      ? 'intro/tutorial -> playing transition observed'
      : (playingObs.length ? 'playing state observed but no entry transition captured' : 'never observed in playing state'),
    gameplayEntry ? [`evt#${gameplayEntry.seq}`] : playingObs.map((x) => `obs#${x.o.seq}`));

  const playingInputEvents = events.filter((e) => {
    if (!['tap', 'type', 'key'].includes(e.action)) return false;
    const before = seqObs.get(e.observationBeforeSeq);
    return before && observeState({ ...before, gameId: record.gameId }).state === GameStates.PLAYING;
  });
  const targetSuffix = (e) => {
    const t = String(e.target || '');
    return record.gameId && t.startsWith(`${record.gameId}.`) ? t.slice(record.gameId.length + 1) : t;
  };
  const causal = playingInputEvents.map((e) => {
    const before = seqObs.get(e.observationBeforeSeq);
    const after = seqObs.get(e.observationAfterSeq);
    return {
      e,
      before,
      after,
      c: classifyInputCausality({
        target: targetSuffix(e), before, after, action: e.action,
        actionExecuted: e.actionExecuted, actionAcknowledged: e.actionAcknowledged,
      }),
    };
  });
  const accepted = causal.filter((x) => x.c.verdict === CausalityVerdict.INPUT_ACCEPTED &&
    observationHasCapturedHierarchy(x.before) && observationHasCapturedHierarchy(x.after));
  const autonomousTimeouts = causal.filter((x) => x.c.verdict === CausalityVerdict.AUTONOMOUS_TIMEOUT);
  const ambiguousInputs = causal.filter((x) => x.c.verdict === CausalityVerdict.AMBIGUOUS_CAUSALITY);
  axes.inputAttempted = axis(playingInputEvents.length ? AxisStatus.ATTEMPTED : AxisStatus.NOT_EXECUTED, attemptId,
    playingInputEvents.length ? 'gameplay input requested+executed' : 'no gameplay input attempted',
    playingInputEvents.map((e) => `evt#${e.seq}`));
  let inputAcceptedStatus = AxisStatus.NOT_EXECUTED;
  let inputAcceptedNote = '';
  if (accepted.length) {
    inputAcceptedStatus = AxisStatus.VERIFIED;
    inputAcceptedNote = `input causally attributable to the observed change (${accepted.map((x) => `evt#${x.e.seq}:${x.c.signals.join('+')}`).join('; ')})`;
  } else if (playingInputEvents.length) {
    inputAcceptedStatus = AxisStatus.FAILED;
    const rejected = [...autonomousTimeouts, ...ambiguousInputs].map((x) => `evt#${x.e.seq}:${x.c.verdict}`).join('; ');
    inputAcceptedNote = `input executed but no causally attributable response (${rejected || 'no response observed'})`;
  }
  axes.inputAccepted = axis(inputAcceptedStatus, attemptId, inputAcceptedNote,
    accepted.map((x) => `evt#${x.e.seq}`));
  axes.inputCausality = axis(AxisStatus.OBSERVED, attemptId,
    causal.map((x) => `evt#${x.e.seq}:${x.c.verdict}`).join('; ') || 'no input events',
    causal.flatMap((x) => [`evt#${x.e.seq}:${x.c.signals.join(',')}`]));

  let feedback = null;
  for (const x of accepted) {
    const before = x.before;
    const after = x.after;
    if (!before || !after || !observationHasCapturedHierarchy(before) || !observationHasCapturedHierarchy(after)) continue;
    const fbBefore = new Set(observeState({ ...before, gameId: record.gameId }).feedbackMarkers);
    const fbAfter = observeState({ ...after, gameId: record.gameId }).feedbackMarkers;
    const fresh = fbAfter.filter((f) => !fbBefore.has(f));
    if (fresh.length) { feedback = { e: x.e, fresh, after }; break; }
  }
  axes.feedbackObserved = axis(feedback ? AxisStatus.VERIFIED : AxisStatus.NOT_EXECUTED, attemptId,
    feedback ? `new feedback after an accepted input: ${feedback.fresh.join(', ')}` : 'no post-accepted-input feedback transition observed',
    feedback ? [`evt#${feedback.e.seq}`, `obs#${feedback.after.seq}`] : []);

  let roundAdvanced = null;
  for (const e of playingInputEvents) {
    if (!eventSucceeded(e)) continue;
    const before = seqObs.get(e.observationBeforeSeq);
    const after = seqObs.get(e.observationAfterSeq);
    if (!before || !after || !observationHasCapturedHierarchy(before) || !observationHasCapturedHierarchy(after)) continue;
    const rb = observeState({ ...before, gameId: record.gameId }).round;
    const ra = observeState({ ...after, gameId: record.gameId }).round;
    if (rb != null && ra != null && ra > rb) { roundAdvanced = { from: rb, to: ra, e }; break; }
  }
  axes.roundAdvanced = axis(roundAdvanced ? AxisStatus.VERIFIED : AxisStatus.NOT_EXECUTED, attemptId,
    roundAdvanced ? `round ${roundAdvanced.from} -> ${roundAdvanced.to}` : 'no round counter increase observed',
    roundAdvanced ? [`evt#${roundAdvanced.e.seq}`] : []);

  let autonomous = null;
  for (let i = 1; i < states.length; i++) {
    const prev = states[i - 1];
    const cur = states[i];
    if (!observationHasCapturedHierarchy(prev.o) || !observationHasCapturedHierarchy(cur.o) ||
        prev.s.state !== GameStates.PLAYING || cur.s.state !== GameStates.PLAYING ||
        !prev.s.identityVerified || !cur.s.identityVerified) continue;
    const acceptedInputBetween = causal.some((x) => eventSucceeded(x.e) &&
      x.e.observationBeforeSeq >= prev.o.seq && x.e.observationAfterSeq <= cur.o.seq &&
      x.c.verdict === CausalityVerdict.INPUT_ACCEPTED);
    if (acceptedInputBetween || stateFingerprint(prev.o) === stateFingerprint(cur.o)) continue;
    if (hasPassiveRoundEvent(record.gameId, prev.o, cur.o)) {
      autonomous = { prev: prev.o, cur: cur.o, kind: 'source-allowlisted-timed-round-event' };
      break;
    }
  }
  axes.autonomousGameplayEvent = axis(autonomous ? AxisStatus.VERIFIED : AxisStatus.NOT_EXECUTED, attemptId,
    autonomous
      ? `gameplay progressed without attributable input (${autonomous.kind}; timed/passive contract)`
      : 'no input-independent progression observed',
    autonomous ? [`obs#${autonomous.prev.seq}->obs#${autonomous.cur.seq}`] : []);

  const resultsAll = states.filter((x) => x.s.state === GameStates.RESULTS);
  let resultsObs = null;
  for (let i = resultsAll.length - 1; i >= 0; i--) {
    const cand = resultsAll[i];
    const stateIndex = states.findIndex((x) => x.o.seq === cand.o.seq);
    const previousState = stateIndex > 0 ? states[stateIndex - 1] : null;
    const lastPlayingBefore = [...playingObs].filter((p) => p.o.seq < cand.o.seq).pop();
    if (!lastPlayingBefore) continue;

    const INTERRUPTING = new Set([
      GameStates.EXITED, GameStates.LAUNCHER, GameStates.UNKNOWN,
      GameStates.INTRO, GameStates.TUTORIAL,
    ]);
    const gapClean = states.every((x) => !(x.o.seq > lastPlayingBefore.o.seq && x.o.seq < cand.o.seq && INTERRUPTING.has(x.s.state)));
    if (!gapClean) continue;
    if (cand.o.observedGameId !== record.gameId || lastPlayingBefore.o.observedGameId !== record.gameId) continue;

    const beforeToken = observedSessionToken(lastPlayingBefore.o, record.gameId);
    const resultToken = observedSessionToken(cand.o, record.gameId);
    if (!beforeToken || beforeToken !== resultToken || !lastPlayingBefore.s.identityVerified || !cand.s.identityVerified ||
        !observationHasCapturedHierarchy(lastPlayingBefore.o) || !observationHasCapturedHierarchy(cand.o)) continue;

    const transitionEvents = events.filter((e) =>
      e.observationBeforeSeq === lastPlayingBefore.o.seq && e.observationAfterSeq === cand.o.seq);
    const actionWitness = transitionEvents.find((e) => eventSucceeded(e) && e.actionAcknowledged === true);
    const passiveWitness = previousState?.o.seq === lastPlayingBefore.o.seq &&
      previousState.s.state === GameStates.PLAYING && transitionEvents.length === 0 &&
      allowsPassiveTerminal(record.gameId);
    if (!actionWitness && !passiveWitness) continue;

    resultsObs = {
      ...cand,
      boundTo: lastPlayingBefore,
      terminalWitness: actionWitness ? `evt#${actionWitness.seq}` : `obs#${lastPlayingBefore.o.seq}->obs#${cand.o.seq}`,
      scoreBinding: 'matching-observed-session-token',
      passive: !!passiveWitness,
    };
    break;
  }

  let resultsCurrentStatus = AxisStatus.NOT_EXECUTED;
  let resultsCurrentNote = '';
  if (resultsObs) {
    resultsCurrentStatus = AxisStatus.VERIFIED;
    resultsCurrentNote = `results bound to this session (${resultsObs.scoreBinding}; ${resultsObs.terminalWitness}; game identity consistent)`;
  } else if (resultsAll.length) {
    resultsCurrentStatus = AxisStatus.FAILED;
    resultsCurrentNote = 'results screen observed but current session token, game identity or allowed terminal transition was not proven';
  }
  axes.resultsCurrent = axis(resultsCurrentStatus, attemptId, resultsCurrentNote,
    resultsObs ? [`obs#${resultsObs.o.seq}`, `obs#${resultsObs.boundTo.o.seq}`, resultsObs.terminalWitness] : []);

  let sessionEndedStatus = AxisStatus.NOT_EXECUTED;
  let sessionEndedNote = 'no results surface reached in-run';
  const resultsAfterGameplay = resultsAll.some((result) =>
    playingObs.some((playing) => playing.o.seq < result.o.seq && playing.o.observedGameId === record.gameId));
  if (resultsObs) {
    sessionEndedStatus = AxisStatus.VERIFIED;
    sessionEndedNote = `terminal results observed in-run with a matching session token (${resultsObs.terminalWitness})`;
  } else if (resultsAfterGameplay) {
    sessionEndedStatus = AxisStatus.ATTEMPTED;
    sessionEndedNote = 'a results surface followed this gameplay but its terminal transition was not bound to this session';
  } else if (states.at(-1)?.s.state === GameStates.PLAYING) {
    sessionEndedStatus = AxisStatus.ATTEMPTED;
    sessionEndedNote = 'run interrupted while still in gameplay — session end attempted, never proven';
  }
  axes.sessionEnded = axis(sessionEndedStatus, attemptId, sessionEndedNote,
    resultsObs ? [resultsObs.terminalWitness] : []);
  if (resultsObs?.passive) {
    autonomous = { prev: resultsObs.boundTo.o, cur: resultsObs.o, kind: 'source-allowlisted-timed-session-terminal' };
    axes.autonomousGameplayEvent = axis(AxisStatus.VERIFIED, attemptId,
      'source-allowlisted timed session reached results with the same observed session token',
      [`obs#${autonomous.prev.seq}->obs#${autonomous.cur.seq}`]);
  }

  const EXIT_TARGET_RE = /(^|[.\-])(quit|intro-back|exit|discard|end-session)([.\-]|$)/;
  const exitContract = record.exitContract || {};
  const acceptableDestinations = new Set(
    Array.isArray(exitContract.acceptableDestinations) && exitContract.acceptableDestinations.length
      ? exitContract.acceptableDestinations
      : DESTINATION_SCREEN_KINDS,
  );
  const isExitIntent = (e) => e.action === 'back' || EXIT_TARGET_RE.test(e.target || '');
  const obsIsProven = (o) => !!(o && isIsoTimestamp(o.timestamp) && o.seq !== undefined);
  const hasFreshHierarchy = (o) => !!(
    o?.rawScreen && o.rawScreen.hierarchyStatus === 'ok' &&
    o.rawScreen.expectedPackage === record.buildIdentity?.packageName &&
    o.hierarchyArtifact?.kind === ArtifactKind.HIERARCHY &&
    o.hierarchyArtifact.file && (o.hierarchyArtifact.sha256 || o.hierarchyArtifact.sha1) &&
    o.executionAttemptId === attemptId && observationHasCapturedHierarchy(o)
  );

  const exitAttempts = events.filter((e) => isExitIntent(e));
  const safeExit = exitAttempts.find((e) => {
    if (e.actionExecuted !== true) return false;
    if (e.actionAcknowledged === false) return false;
    const before = seqObs.get(e.observationBeforeSeq);
    const after = seqObs.get(e.observationAfterSeq);
    if (!obsIsProven(before) || !obsIsProven(after)) return false;
    if (!hasFreshHierarchy(before) || !hasFreshHierarchy(after)) return false;
    const sb = observeState({ ...before, gameId: record.gameId });
    const sa = observeState({ ...after, gameId: record.gameId });
    if (![GameStates.INTRO, GameStates.TUTORIAL, GameStates.PLAYING, GameStates.RESULTS].includes(sb.state) || !sb.identityVerified) return false;
    if (sb.screenKind !== ScreenKind.GAME_SCREEN || sa.state === sb.state || sb.screenKind === sa.screenKind) return false;
    if (sa.state === GameStates.UNKNOWN) return false;
    if ([ScreenKind.CRASH, ScreenKind.HIERARCHY_FAILURE, ScreenKind.ADB_FAILURE,
      ScreenKind.SYSTEM_DIALOG, ScreenKind.PERMISSION_DIALOG].includes(sa.screenKind)) return false;
    return acceptableDestinations.has(sa.screenKind);
  });
  const backAttempted = exitAttempts.some((e) => e.actionExecuted === true);
  let safeExitStatus = AxisStatus.NOT_EXECUTED;
  let safeExitNote = '';
  if (safeExit) {
    safeExitStatus = AxisStatus.VERIFIED;
    safeExitNote = `exit destination proven: '${observeState({ ...seqObs.get(safeExit.observationAfterSeq), gameId: record.gameId }).screenKind}' observed after an executed exit command`;
  } else if (backAttempted) {
    safeExitStatus = AxisStatus.FAILED;
    const lastExit = exitAttempts[exitAttempts.length - 1];
    const after = lastExit ? seqObs.get(lastExit.observationAfterSeq) : null;
    const kind = after ? observeState({ ...after, gameId: record.gameId }).screenKind : 'no-observation';
    safeExitNote = `exit command executed but destination NOT proven (observed screen kind: '${kind}'; acceptable: ${[...acceptableDestinations].join(', ')})`;
  }
  axes.safeExit = axis(safeExitStatus, attemptId, safeExitNote,
    safeExit ? [`evt#${safeExit.seq}`] : []);

  for (const key of ['backgroundRelaunch', 'interruptionRecovery', 'offlineContinuity', 'a11yProfile', 'responsiveTransition']) {
    const claimed = (record.resilience && record.resilience[key]) || null;
    if (!claimed) axes[key] = axis(AxisStatus.NOT_EXECUTED, attemptId, '', []);
    else axes[key] = axis(AxisStatus.ATTEMPTED, attemptId,
      'resilience verification unsupported: axis-specific device-state and transition evidence required',
      Array.isArray(claimed.evidence) ? claimed.evidence : []);
  }

  return axes;
}

const V = (axes, name) => axes[name] && axes[name].status === AxisStatus.VERIFIED;

const tutorialBlocksGameplay = (axes) =>
  !axes.tutorialCompleted || ![AxisStatus.VERIFIED, AxisStatus.OBSERVED].includes(axes.tutorialCompleted.status);

export const TutorialStatus = Object.freeze({
  NOT_REQUIRED: 'NOT_REQUIRED',
  COMPLETED_THIS_ATTEMPT: 'COMPLETED_THIS_ATTEMPT',
  PREVIOUSLY_COMPLETED: 'PREVIOUSLY_COMPLETED',
  REQUIRED_NOT_CLEARED: 'REQUIRED_NOT_CLEARED',
  UNKNOWN: 'UNKNOWN',
});

export function deriveTutorialStatus({ metadata, tutorialStateRow, tutorialObserved, tutorialCleared } = {}) {
  if (tutorialObserved) {
    return tutorialCleared ? TutorialStatus.COMPLETED_THIS_ATTEMPT : TutorialStatus.REQUIRED_NOT_CLEARED;
  }
  if (!metadata || typeof metadata.hasTutorial !== 'boolean') return TutorialStatus.UNKNOWN;
  if (metadata.hasTutorial === false) return TutorialStatus.NOT_REQUIRED;
  if (!tutorialStateRow) return TutorialStatus.UNKNOWN;
  return tutorialStateRow.completed === 1 && tutorialStateRow.replay_requested === 0 && tutorialStateRow.version === '1.0.0'
    ? TutorialStatus.PREVIOUSLY_COMPLETED
    : TutorialStatus.REQUIRED_NOT_CLEARED;
}

export function deriveLevelFromAxes(axes) {
  const reasons = [];
  const tutorialBlocked = tutorialBlocksGameplay(axes);
  const resilienceVerified = ['backgroundRelaunch', 'interruptionRecovery', 'offlineContinuity', 'a11yProfile', 'responsiveTransition']
    .filter((k) => V(axes, k));
  const l3 = V(axes, 'identity') && V(axes, 'gameplayEntered') && V(axes, 'sessionEnded') && V(axes, 'resultsCurrent') && !tutorialBlocked;
  const l2input = V(axes, 'inputAccepted') || V(axes, 'autonomousGameplayEvent');
  const l2response = V(axes, 'feedbackObserved') || V(axes, 'roundAdvanced') || V(axes, 'sessionEnded');
  const l2 = V(axes, 'identity') && V(axes, 'gameplayEntered') && l2input && l2response && !tutorialBlocked;
  const l1 = V(axes, 'launch') && V(axes, 'identity') && V(axes, 'render') && V(axes, 'safeExit');

  if (resilienceVerified.length && l3) {
    reasons.push(`resilience verified: ${resilienceVerified.join(', ')}`);
    return { level: 4, status: 'VERIFIED', reasons };
  }
  if (l3) {
    reasons.push('gameplay entered, session terminated, results attributable to this session');
    return { level: 3, status: 'VERIFIED', reasons };
  }
  if (l2) {
    reasons.push('gameplay entered and an accepted input or autonomous event produced observable progression');
    return { level: 2, status: 'VERIFIED', reasons };
  }
  if (tutorialBlocked) {
    reasons.push('tutorial shown this attempt but never cleared — L2/L3 blocked (tutorial required and not completed)');
    if (l1) {
      reasons.push('launch, identity, render and verified safe exit');
      return { level: 1, status: 'PARTIAL', reasons };
    }
  }
  if (l1) {
    reasons.push('launch, identity, render and verified safe exit');
    return { level: 1, status: 'VERIFIED', reasons };
  }
  if (V(axes, 'launch') && V(axes, 'identity') && V(axes, 'render')) {
    reasons.push('smoke INCOMPLETE: safe exit not verified — L1 requires a proven post-exit destination');
    return { level: 0, status: 'PARTIAL', reasons };
  }
  if (V(axes, 'launch')) {
    reasons.push('launched but render/identity not proven');
    return { level: 0, status: 'PARTIAL', reasons };
  }
  reasons.push('no trustworthy native smoke evidence');
  return { level: 0, status: 'FAILED', reasons };
}

export function deriveLevel(record, opts = {}) {
  const checks = validateRunRecord(record, opts);
  const axes = deriveCapabilities(record);
  if (!checks.valid) {
    return { level: 0, status: 'FAILED', axes, reasons: [`run record invalid: ${checks.errors.join('; ')}`] };
  }
  return { ...deriveLevelFromAxes(axes), axes };
}

export function classifyRun(record, opts = {}) {
  const d = deriveLevel(record, opts);
  return { ...d, validation: validateRunRecord(record, opts) };
}

export function or3(a, b) {
  const norm = (v) => (v === true ? true : v === false ? false : null);
  const [x, y] = [norm(a), norm(b)];
  if (x === true || y === true) return true;
  if (x === false && y === false) return false;
  return null;
}

const ADVANCE_VERB_RE = /(^|[.\-])(next|continue|advance|submit|confirm|check|done|skip|reveal)([.\-]|$)/i;

const DECORATIVE_SUFFIX_RE = /-lip$/;

export function isAdvanceControl(key) {
  if (typeof key !== 'string' || key === '') return false;
  if (DECORATIVE_SUFFIX_RE.test(key)) return false;
  return ADVANCE_VERB_RE.test(key);
}

export function pickAdvanceControl(controls) {
  const keys = Array.isArray(controls)
    ? controls.filter((k) => isAdvanceControl(k))
    : Object.keys(controls || {}).filter((k) => isAdvanceControl(k));
  if (!keys.length) return null;
  const score = (k) => {
    if (/next-round|next-problem|next-trial/.test(k)) return 0;
    if (/^submit|submit-/.test(k)) return 1;
    if (/confirm|check/.test(k)) return 2;
    if (/next|continue|advance/.test(k)) return 3;
    return 4;
  };
  return keys.slice().sort((a, b) => score(a) - score(b) || a.length - b.length)[0];
}
