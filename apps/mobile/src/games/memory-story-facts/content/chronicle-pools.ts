/**
 * Curated Blossom Lanterns travel chronicle pools for Chronicle Recall (`memory-story-facts`).
 *
 * Every pool contains crisp, distinct, high-imagery proper nouns and artifacts so
 * episodic fact-binding cards stay scannable at a glance without prose clutter.
 */

export const CHRONICLE_TRAVELERS: readonly string[] = Object.freeze([
  'Elena',
  'Marcus',
  'Priya',
  'Kenji',
  'Nora',
  'Mateo',
  'Amara',
  'Henrik',
  'Chloe',
  'Tariq',
  'Mei',
  'Jonas',
  'Lucia',
  'Devon',
  'Soren',
  'Layla',
  'Clara',
  'Hugo',
]);

export const CHRONICLE_CITIES: readonly string[] = Object.freeze([
  'Kyoto',
  'Lisbon',
  'Oslo',
  'Cusco',
  'Prague',
  'Fez',
  'Vienna',
  'Reykjavik',
  'Siena',
  'Petra',
  'Antwerp',
  'Hobart',
  'Oaxaca',
  'Bergen',
  'Galle',
  'Bruges',
  'Nara',
  'Ronda',
]);

export const CHRONICLE_ITEMS: readonly string[] = Object.freeze([
  'Brass Compass',
  'Jade Flute',
  'Copper Key',
  'Velvet Map',
  'Silver Locket',
  'Glass Prism',
  'Ivory Quill',
  'Amber Seal',
  'Cedar Box',
  'Onyx Ring',
  'Coral Vial',
  'Pewter Bell',
  'Silk Scroll',
  'Garnet Brooch',
  'Iron Astrolabe',
  'Quartz Lens',
  'Opal Comb',
  'Wax Lantern',
]);

export const CHRONICLE_DAYS_SEASONS: readonly string[] = Object.freeze([
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
  'Dawn',
  'Noon',
  'Dusk',
  'Equinox',
  'Solstice',
]);

export const CHRONICLE_VESSELS: readonly string[] = Object.freeze([
  'Ferry',
  'Airship',
  'Tram',
  'Schooner',
  'Caravan',
  'Express',
  'Gondola',
  'Sloop',
  'Balloon',
  'Clipper',
  'Coach',
  'Barge',
]);

export type ChronicleAttributeKey = 'city' | 'item' | 'when' | 'vessel';

export const ATTRIBUTE_LABELS: Readonly<Record<ChronicleAttributeKey, string>> = Object.freeze({
  city: 'City',
  item: 'Relic',
  when: 'Time',
  vessel: 'Vessel',
});

export function questionForAttribute(
  attribute: ChronicleAttributeKey,
  traveler: string,
): string {
  switch (attribute) {
    case 'city':
      return `Which city did ${traveler} visit?`;
    case 'item':
      return `Which item did ${traveler} carry?`;
    case 'when':
      return `When did ${traveler} travel?`;
    case 'vessel':
      return `Which vessel did ${traveler} board?`;
  }
}

export function poolForAttribute(attribute: ChronicleAttributeKey): readonly string[] {
  switch (attribute) {
    case 'city':
      return CHRONICLE_CITIES;
    case 'item':
      return CHRONICLE_ITEMS;
    case 'when':
      return CHRONICLE_DAYS_SEASONS;
    case 'vessel':
      return CHRONICLE_VESSELS;
  }
}

export interface TutorialStepSpec {
  readonly id: 'single-traveler' | 'source-binding';
  readonly entries: readonly {
    readonly traveler: string;
    readonly city: string;
    readonly item: string;
    readonly when: string;
  }[];
  readonly targetTraveler: string;
  readonly targetAttribute: ChronicleAttributeKey;
  readonly question: string;
  readonly choices: readonly {
    readonly label: string;
    readonly isCorrect: boolean;
    readonly isSourceLure: boolean;
    readonly lureOwner?: string;
  }[];
}

/**
 * Guided 2-step interactive tutorial:
 * - Step 0: 1-traveler card (Elena / Kyoto / Brass Compass / Dawn) -> recall item.
 * - Step 1: 2-traveler binding card (Kenji / Oslo vs Nora / Lisbon) -> pick Kenji's city.
 */
export const TUTORIAL_STEPS: readonly TutorialStepSpec[] = Object.freeze([
  {
    id: 'single-traveler',
    entries: [
      {
        traveler: 'Elena',
        city: 'Kyoto',
        item: 'Brass Compass',
        when: 'Dawn',
      },
    ],
    targetTraveler: 'Elena',
    targetAttribute: 'item',
    question: 'Which item did Elena carry?',
    choices: [
      { label: 'Brass Compass', isCorrect: true, isSourceLure: false },
      { label: 'Jade Flute', isCorrect: false, isSourceLure: false },
      { label: 'Copper Key', isCorrect: false, isSourceLure: false },
      { label: 'Velvet Map', isCorrect: false, isSourceLure: false },
    ],
  },
  {
    id: 'source-binding',
    entries: [
      {
        traveler: 'Kenji',
        city: 'Oslo',
        item: 'Jade Flute',
        when: 'Dusk',
      },
      {
        traveler: 'Nora',
        city: 'Lisbon',
        item: 'Silver Locket',
        when: 'Noon',
      },
    ],
    targetTraveler: 'Kenji',
    targetAttribute: 'city',
    question: 'Which city did Kenji visit?',
    choices: [
      { label: 'Lisbon', isCorrect: false, isSourceLure: true, lureOwner: 'Nora' },
      { label: 'Oslo', isCorrect: true, isSourceLure: false },
      { label: 'Prague', isCorrect: false, isSourceLure: false },
      { label: 'Vienna', isCorrect: false, isSourceLure: false },
    ],
  },
]);
