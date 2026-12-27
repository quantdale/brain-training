/**
 * Letter Surge (`speed-vowel-sprint`) — curated orthographic rune pool and
 * 120-item Meyer & Schvaneveldt Lexical Decision bank.
 *
 * - Letter mode: 5 crisp vowels (`A, E, I, O, U`) and 20 unambiguous consonants
 *   (explicitly excluding ambiguous `Y`).
 * - Lexical mode: 60 indisputable common English 4–5 letter uppercase words +
 *   60 pronounceable non-English 4–5 letter uppercase pseudowords (120 unique
 *   tokens, 100% disjoint).
 */

export type SprintMode = 'letter' | 'lexical';
export type SprintSide = 'left' | 'right';

export interface LexicalItem {
  readonly id: string;
  readonly token: string;
  readonly isRealWord: boolean;
  readonly side: SprintSide;
}

/** Five unambiguous English vowels. */
export const VOWEL_LETTERS: readonly string[] = Object.freeze([
  'A',
  'E',
  'I',
  'O',
  'U',
]);

/** Twenty unambiguous consonants (never includes ambiguous `Y`). */
export const CONSONANT_LETTERS: readonly string[] = Object.freeze([
  'B',
  'C',
  'D',
  'F',
  'G',
  'H',
  'J',
  'K',
  'L',
  'M',
  'N',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'V',
  'W',
  'X',
  'Z',
]);

/** 60 indisputable everyday English 4–5 letter uppercase words. */
export const REAL_WORD_TOKENS: readonly string[] = Object.freeze([
  'CRISP',
  'FLAME',
  'BRISK',
  'HARP',
  'MINT',
  'GLEAM',
  'STORM',
  'FROST',
  'PLANK',
  'CLOCK',
  'BRICK',
  'SPARK',
  'CLOUD',
  'TRAIL',
  'SHELL',
  'GRAIN',
  'CROWN',
  'DRIFT',
  'STONE',
  'BLOOM',
  'CREST',
  'GLASS',
  'SWIFT',
  'SHORE',
  'THORN',
  'PEARL',
  'VAULT',
  'BENCH',
  'CHALK',
  'QUILL',
  'STOVE',
  'GLOBE',
  'PATCH',
  'SCOUT',
  'WHEEL',
  'BRUSH',
  'FLUTE',
  'PRISM',
  'MARCH',
  'SHADE',
  'BARK',
  'CAMP',
  'DUSK',
  'FERN',
  'GALE',
  'HIVE',
  'JADE',
  'KNOT',
  'LAMP',
  'MOSS',
  'NEST',
  'POND',
  'RAFT',
  'SILK',
  'TIDE',
  'VINE',
  'WAVE',
  'WREN',
  'ZEST',
  'BOLT',
]);

/** 60 pronounceable non-English 4–5 letter uppercase pseudowords. */
export const PSEUDOWORD_TOKENS: readonly string[] = Object.freeze([
  'BLORN',
  'TRASK',
  'PLIME',
  'DREST',
  'SMALE',
  'GRINT',
  'VROPE',
  'FLIND',
  'PRANT',
  'SKELM',
  'BROND',
  'CLORP',
  'DRALK',
  'FLURK',
  'GLIMP',
  'KREST',
  'PLOND',
  'SKORB',
  'SNELF',
  'SPOLK',
  'STOLK',
  'SWIRK',
  'THOLK',
  'TRILK',
  'TWOND',
  'VLINK',
  'WRALK',
  'ZORPH',
  'BLURK',
  'CRALK',
  'DRISP',
  'FRULK',
  'GLORN',
  'GRULK',
  'KLORN',
  'PLERK',
  'PRILK',
  'SKULM',
  'SLORP',
  'SMOLK',
  'BLIK',
  'CROL',
  'DREN',
  'FLOM',
  'GRON',
  'KLEM',
  'PLOB',
  'PREN',
  'SKOB',
  'SLUK',
  'SMEL',
  'SNOK',
  'SPON',
  'STOK',
  'TREL',
  'VREN',
  'WRON',
  'ZULK',
  'BROL',
  'KLOP',
]);

export const REAL_WORD_ITEMS: readonly LexicalItem[] = Object.freeze(
  REAL_WORD_TOKENS.map((token) =>
    Object.freeze({
      id: `real:${token.toLowerCase()}`,
      token,
      isRealWord: true,
      side: 'left' as const,
    }),
  ),
);

export const PSEUDOWORD_ITEMS: readonly LexicalItem[] = Object.freeze(
  PSEUDOWORD_TOKENS.map((token) =>
    Object.freeze({
      id: `fake:${token.toLowerCase()}`,
      token,
      isRealWord: false,
      side: 'right' as const,
    }),
  ),
);

/** Full 120-item lexical decision bank (60 real words + 60 pseudowords). */
export const LEXICAL_BANK: readonly LexicalItem[] = Object.freeze([
  ...REAL_WORD_ITEMS,
  ...PSEUDOWORD_ITEMS,
]);

/** Anchor stimuli used in the interactive 2-step tutorial. */
export const TUTORIAL_LETTER = 'E' as const;
export const TUTORIAL_PSEUDOWORD = 'BLORN' as const;
