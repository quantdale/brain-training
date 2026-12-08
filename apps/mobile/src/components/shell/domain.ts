/**
 * Canonical domain identity key and testID slug helpers.
 *
 * Registry/rating domains are display-cased (`Memory`, `Logic & Problem Solving`)
 * while palette keys are lowercase single words (`memory`, `logic`).
 */
import { DomainColors, type DomainName } from '@/theme/tokens';

/** Domain identity key for a display domain name (folds casing and the long logic label). */
export function domainKeyFor(domain: string): DomainName | null {
  const normalized = domain.trim().toLowerCase();
  if (normalized.startsWith('logic')) return 'logic';
  return normalized in DomainColors.light ? (normalized as DomainName) : null;
}

/** testID slug for a domain (`Logic & Problem Solving` → `logicproblemsolving`). */
export function domainSlug(domain: string): string {
  return domain.replace(/[^a-z]/gi, '').toLowerCase();
}
