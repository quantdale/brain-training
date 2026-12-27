/**
 * Assert a reducer handled every declared action, and fail loudly on input
 * outside the union.
 *
 * @param action The residual action, which the switch has narrowed to the
 *   members with no `case` above. Its type must be `never` — that IS the
 *   assertion, and the compiler is what enforces it.
 * @param context Game/phase prefix, so a failure names WHICH reducer lost
 *   coverage rather than just "unreachable".
 */
export function assertExhaustive(action: never, context: string): never {
  // INVARIANT: Reachable only for untyped runtime input outside the union; throw loudly instead of silently dropping transitions.
  const seen: unknown = action;
  throw new Error(
    `Unknown action reached the reducer fallback in ${context}: ${JSON.stringify(seen)}. ` +
      `This action is not part of the declared union, so a caller is constructing ` +
      `actions outside the reducer's type — a bug at the call site, not a missing case.`,
  );
}
