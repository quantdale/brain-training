export type QuestId = string;

export type QuestKind = 'daily' | 'weekly' | 'longterm';

export type QuestCriteria =
  | { type: 'session-count'; goal: number }
  | { type: 'domain-sessions'; domain: string; goal: number }
  | { type: 'earn-xp'; goal: number };

export interface QuestReward {
  xp: number;
  coins: number;
}

export interface QuestDefinition {
  id: QuestId;
  kind: QuestKind;
  title: string;
  description: string;
  criteria: QuestCriteria;
  reward: QuestReward;
  version: number;
}

export interface QuestEvaluation {
  questId: QuestId;
  periodKey: string;
  progress: number;
  goal: number;
  completed: boolean;
}
