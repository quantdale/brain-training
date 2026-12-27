export interface PackEnvelope {
  readonly packId: string;
  readonly packVersion: string;
  readonly itemCount: number;
  readonly items: readonly unknown[];
}

export interface PackInfo {
  readonly packId: string;
  readonly packVersion: string;
  readonly itemCount: number;
  readonly sizeEstimateBytes: number;
  readonly sourceGameId: string;
  readonly source: 'bundled';
}

export interface StorageSummary {
  readonly packs: readonly PackInfo[];
  readonly totalItems: number;
  readonly totalSizeEstimateBytes: number;
}
