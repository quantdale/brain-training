export const MAX_RAW_LINK_LENGTH = 8192;
export const MAX_RAW_QUERY_ENTRIES = 32;
export const MAX_RAW_QUERY_DUPLICATES = 4;

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

export function budgetRawSystemPath(path: string): string {
  if (typeof path !== 'string' || path.length > MAX_RAW_LINK_LENGTH) return '/';
  try {
    if (CONTROL_CHARACTERS.test(decodeURIComponent(path))) return '/';
    const hashIndex = path.indexOf('#');
    const queryIndex = path.indexOf('?');
    if (queryIndex === -1 || (hashIndex !== -1 && hashIndex < queryIndex)) return path;
    const query = path.slice(queryIndex + 1, hashIndex === -1 ? undefined : hashIndex);
    if (!query) return path;
    const entries = query.split('&');
    if (entries.length > MAX_RAW_QUERY_ENTRIES) return '/';
    const counts = new Map<string, number>();
    for (const entry of entries) {
      const separator = entry.indexOf('=');
      const name = decodeURIComponent((separator === -1 ? entry : entry.slice(0, separator)).replace(/\+/g, ' '));
      const count = (counts.get(name) ?? 0) + 1;
      if (count > MAX_RAW_QUERY_DUPLICATES) return '/';
      counts.set(name, count);
    }
    return path;
  } catch {
    return '/';
  }
}
