function sanitizeXp(xp: number): number {
  if (!Number.isFinite(xp)) {
    return 0;
  }
  return Math.max(0, Math.floor(xp));
}

export function xpForLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1) {
    throw new Error(`xpForLevel: level must be an integer >= 1, got ${level}`);
  }
  return 50 * level * (level - 1);
}

export function levelForXp(xp: number): number {
  const total = sanitizeXp(xp);
  return Math.floor((1 + Math.sqrt(1 + 0.08 * total)) / 2);
}

export function xpIntoLevel(xp: number): number {
  const total = sanitizeXp(xp);
  const level = levelForXp(total);
  return total - xpForLevel(level);
}

export function xpForNextLevel(xp: number): number {
  const level = levelForXp(xp);
  return xpForLevel(level + 1) - xpForLevel(level);
}

export function levelProgress(xp: number): number {
  const into = xpIntoLevel(xp);
  const next = xpForNextLevel(xp);
  if (next <= 0) {
    return 0;
  }
  return Math.min(1, into / next);
}
