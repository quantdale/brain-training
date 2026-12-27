export type TimeWindowKey = '7d' | '30d' | '90d' | 'all';

export interface Point {
  t: number;
  value: number;
}

export type Direction = 'up' | 'down' | 'flat';

export type DomainStatus = 'unseen' | 'stale' | 'fresh';
