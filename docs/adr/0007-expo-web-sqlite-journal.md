# ADR 0007 — Use a rollback journal for Expo web SQLite

**Status:** Accepted

**Date:** 2026-12-04

## Context

The Expo web export rendered “Storage Unavailable” in Chromium even on a
secure, cross-origin-isolated origin. A synchronous cold open timed out waiting
for the SQLite worker. Once the worker was ready, SQLite still reported
`journal_mode=delete`: the SDK 57 origin-private file-system backend does not
support the shared-memory locking needed by WAL. Mobile devices are not subject
to this restriction.

## Decision

Open the same persistent SQLite file asynchronously on Expo web. Require and
verify `journal_mode=DELETE`, `synchronous=FULL`, foreign keys, and nonzero busy
timeout before migration. Do not substitute memory storage, change the database
name, or relax Android/iOS WAL and synchronous-mode checks. Exported previews
need a secure context, origin-private file storage, and the isolation headers
required by Expo SQLite. Android and iOS remain the product targets; this is
not a web deployment decision.

## Alternatives and consequences

Keeping a universal WAL requirement makes the browser preview unusable.
Skipping journal verification or falling back to memory would make lost
progress look like a successful save. The rollback journal preserves SQLite
transactions with potentially higher write costs; no browser throughput or
power-loss guarantee is asserted. A future SDK with WAL support can be
re-evaluated without changing the stored schema.

## Validation

File-backed SQLite tests verify the browser policy and reject a memory-only
fallback; they also verify the native policy still restores WAL. In a local
Chromium build, Home loaded and a normal workout skip persisted across a full
page reload. See the [audit record](../audits/2026-12-04-repository-audit.md) for
scope, native blockers, and remaining web limits.
