/**
 * Token-efficient custom `node:test` reporter.
 *
 * - On PASS: emits one concise summary line (`PASS  <N> tests (<M> files) in <T>s`).
 * - On FAIL: emits full failure diagnostics (file, test name, error message,
 *   expected/actual diff, and compact stack) followed by the summary line.
 */
import path from 'node:path';

function formatValue(val) {
  try {
    const text = typeof val === 'string' ? JSON.stringify(val) : String(val);
    return text.length > 240 ? `${text.slice(0, 240)}...` : text;
  } catch {
    return '[unprintable]';
  }
}

function extractFailureDetail(error) {
  if (!error) return ['Unknown error'];
  const cause = error.cause instanceof Error ? error.cause : error;
  const lines = [];
  const message = cause.message || String(cause);
  lines.push(`  ${cause.name || 'Error'}: ${message}`);
  if ('actual' in cause || 'expected' in cause) {
    if ('expected' in cause) lines.push(`  expected: ${formatValue(cause.expected)}`);
    if ('actual' in cause) lines.push(`  actual:   ${formatValue(cause.actual)}`);
  }
  if (typeof cause.stack === 'string') {
    const stackLines = cause.stack
      .split('\n')
      .slice(1)
      .filter((line) => !line.includes('node:internal/test_runner'))
      .slice(0, 6);
    for (const line of stackLines) {
      lines.push(`  ${line.trim()}`);
    }
  }
  return lines;
}

export default async function* compactReporter(source) {
  const startMs = performance.now();
  const files = new Set();
  const failures = [];
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;

  for await (const event of source) {
    const data = event.data ?? {};
    if (data.file) {
      files.add(data.file);
    }

    if (event.type === 'test:pass') {
      // Only count leaf tests (subtests / non-suites). In node:test, parent
      // `describe` / file-level wrappers emit `details.type === 'suite'`.
      if (data.details?.type !== 'suite') {
        if (data.skip) {
          skipped += 1;
        } else if (data.todo) {
          todo += 1;
        } else {
          passed += 1;
        }
      }
    } else if (event.type === 'test:fail') {
      const isSuite = data.details?.type === 'suite';
      const errCode = data.details?.error?.code;
      // Record leaf failures and suite-level/uncaught crashes (skip redundant
      // outer suite wrappers whose only error is ERR_TEST_FAILURE from a child).
      if (!isSuite || (errCode && errCode !== 'ERR_TEST_FAILURE')) {
        failed += 1;
        const relFile = data.file ? path.relative(process.cwd(), data.file) : '<unknown>';
        failures.push({
          file: relFile,
          name: data.name || '<unnamed>',
          error: data.details?.error,
        });
      }
    }
  }

  const elapsedSec = ((performance.now() - startMs) / 1000).toFixed(2);
  const fileCount = files.size;
  const extras = [];
  if (skipped > 0) extras.push(`${skipped} skipped`);
  if (todo > 0) extras.push(`${todo} todo`);
  const extraText = extras.length > 0 ? `, ${extras.join(', ')}` : '';

  if (failures.length === 0) {
    yield `PASS  ${passed} tests (${fileCount} ${fileCount === 1 ? 'file' : 'files'}${extraText}) in ${elapsedSec}s\n`;
    return;
  }

  const out = [];
  for (const f of failures) {
    out.push(`FAIL  ${f.file} > ${f.name}`);
    out.push(...extractFailureDetail(f.error));
    out.push('');
  }
  out.push(
    `FAIL  ${failed} failed, ${passed} passed (${fileCount} ${fileCount === 1 ? 'file' : 'files'}${extraText}) in ${elapsedSec}s\n`,
  );
  yield out.join('\n');
}
