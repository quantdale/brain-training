export type DiagnosticTier = 'structural' | 'row';

export const DEFAULT_TIER_LIMITS: Readonly<Record<DiagnosticTier, number>> = {
  structural: 20,
  row: 30,
};

export interface RetainedDiagnostic {
  tier: DiagnosticTier;
  message: string;
}

export interface DiagnosticsBudgetOptions {
  tierLimits?: Partial<Record<DiagnosticTier, number>>;
}

export class DiagnosticsBudget {
  private readonly limits: Readonly<Record<DiagnosticTier, number>>;
  private readonly retained: RetainedDiagnostic[] = [];
  private totalCount = 0;
  private readonly droppedByTier: Record<DiagnosticTier, number> = {
    structural: 0,
    row: 0,
  };

  constructor(options: DiagnosticsBudgetOptions = {}) {
    this.limits = { ...DEFAULT_TIER_LIMITS, ...(options.tierLimits ?? {}) };
  }

  note(tier: DiagnosticTier, message: string): void {
    this.totalCount += 1;
    if (this.retainedInTier(tier) < this.limits[tier]) {
      this.retained.push({ tier, message });
      return;
    }
    this.droppedByTier[tier] += 1;
  }

  hasRoom(tier: DiagnosticTier): boolean {
    return this.retainedInTier(tier) < this.limits[tier];
  }

  private retainedInTier(tier: DiagnosticTier): number {
    let count = 0;
    for (const entry of this.retained) if (entry.tier === tier) count += 1;
    return count;
  }

  get total(): number {
    return this.totalCount;
  }

  get dropped(): number {
    return this.droppedByTier.structural + this.droppedByTier.row;
  }

  get truncated(): boolean {
    return this.dropped > 0;
  }

  entries(): RetainedDiagnostic[] {
    return [
      ...this.retained.filter((entry) => entry.tier === 'structural'),
      ...this.retained.filter((entry) => entry.tier === 'row'),
    ];
  }

  messages(): string[] {
    return this.entries().map((entry) => entry.message);
  }

  truncationNotice(): string | null {
    if (!this.truncated) return null;
    const parts: string[] = [];
    if (this.droppedByTier.row > 0) parts.push(`${this.droppedByTier.row} more row-level`);
    if (this.droppedByTier.structural > 0) parts.push(`${this.droppedByTier.structural} more structural`);
    return (
      `${this.total} problems found in total; showing the first ${this.retained.length}. ` +
      `Not shown: ${parts.join(' and ')} problem(s).`
    );
  }

  report(): string[] {
    const messages = this.messages();
    const notice = this.truncationNotice();
    return notice ? [...messages, notice] : messages;
  }
}

export class IssueRecorder {
  constructor(private readonly budget: DiagnosticsBudget) {}

  push(message: string): void {
    this.budget.note('row', message);
  }

  pushStructural(message: string): void {
    this.budget.note('structural', message);
  }

  get hasProblems(): boolean {
    return this.budget.total > 0;
  }

  report(): string[] {
    return this.budget.report();
  }
}
