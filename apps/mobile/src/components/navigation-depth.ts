// INVARIANT: Top-level destinations use router.replace to bound stack depth; detail routes and /results?id=... push so back returns to the originating list.
export const TOP_LEVEL_HREFS: readonly string[] = [
  '/',
  '/games',
  '/progress',
  '/profile',
  '/results',
  '/(tabs)',
  '/(tabs)/index',
  '/(tabs)/games',
  '/(tabs)/progress',
  '/(tabs)/profile',
];

export function isTopLevelHref(href: string): boolean {
  const raw = String(href);
  const path = raw.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (path === '/results') {
    return !/[?#]id=/.test(raw);
  }
  return TOP_LEVEL_HREFS.includes(path);
}
