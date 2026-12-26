/**
 * Word Rush (`speed-category-dash`) — curated semantic category pair bank.
 *
 * 8 unambiguous opposing semantic pole pairs x 16 crisp nouns each
 * (8 left bin + 8 right bin) = 128 globally unique nouns and item IDs.
 */

export type BinSide = 'left' | 'right';

export interface CategoryWordItem {
  readonly id: string;
  readonly word: string;
  readonly side: BinSide;
}

export interface CategoryPair {
  readonly id: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
  readonly items: readonly CategoryWordItem[];
}

function buildPair(
  id: string,
  leftLabel: string,
  rightLabel: string,
  leftWords: readonly string[],
  rightWords: readonly string[],
): CategoryPair {
  const makeItems = (words: readonly string[], side: BinSide): CategoryWordItem[] =>
    words.map((word) => ({
      id: `${id}:${word.toLowerCase()}`,
      word,
      side,
    }));

  return Object.freeze({
    id,
    leftLabel,
    rightLabel,
    items: Object.freeze([
      ...makeItems(leftWords, 'left'),
      ...makeItems(rightWords, 'right'),
    ]),
  });
}

export const CATEGORY_PAIRS: readonly CategoryPair[] = Object.freeze([
  buildPair(
    'living-object',
    'LIVING',
    'OBJECT',
    ['Tiger', 'Oak', 'Falcon', 'Whale', 'Orchid', 'Fox', 'Maple', 'Owl'],
    ['Hammer', 'Kettle', 'Lantern', 'Compass', 'Mirror', 'Anchor', 'Violin', 'Teapot'],
  ),
  buildPair(
    'land-water',
    'LAND',
    'WATER',
    ['Camel', 'Canyon', 'Bison', 'Meadow', 'Cliff', 'Deer', 'Tundra', 'Prairie'],
    ['Dolphin', 'Reef', 'Kayak', 'Octopus', 'Harbor', 'Kelp', 'Anchovy', 'Lagoon'],
  ),
  buildPair(
    'edible-tool',
    'EDIBLE',
    'TOOL',
    ['Pretzel', 'Mango', 'Almond', 'Spinach', 'Waffle', 'Peach', 'Lentil', 'Biscuit'],
    ['Wrench', 'Chisel', 'Pliers', 'Trowel', 'Mallet', 'Saw', 'Drill', 'Stapler'],
  ),
  buildPair(
    'natural-manmade',
    'NATURAL',
    'MANMADE',
    ['Rainbow', 'Pebble', 'Comet', 'Lightning', 'Waterfall', 'Fern', 'Acorn', 'Geyser'],
    ['Bridge', 'Elevator', 'Bicycle', 'Skyscraper', 'Clocktower', 'Suitcase', 'Satellite', 'Submarine'],
  ),
  buildPair(
    'indoor-outdoor',
    'INDOOR',
    'OUTDOOR',
    ['Sofa', 'Bookshelf', 'Mattress', 'Chandelier', 'Toaster', 'Rug', 'Wardrobe', 'Pillow'],
    ['Tent', 'Lighthouse', 'Orchard', 'Highway', 'Campsite', 'Windmill', 'Runway', 'Vineyard'],
  ),
  buildPair(
    'warm-cool',
    'WARM / HOT',
    'COOL / COLD',
    ['Bonfire', 'Volcano', 'Sauna', 'Ember', 'Furnace', 'Oven', 'Sunbeam', 'Campfire'],
    ['Icicle', 'Snowman', 'Igloo', 'Frost', 'Blizzard', 'Glacier', 'Hailstone', 'Freezer'],
  ),
  buildPair(
    'animal-plant',
    'ANIMAL',
    'PLANT',
    ['Panda', 'Eagle', 'Otter', 'Giraffe', 'Badger', 'Cobra', 'Salmon', 'Moose'],
    ['Bamboo', 'Lavender', 'Tulip', 'Cedar', 'Clover', 'Moss', 'Cactus', 'Willow'],
  ),
  buildPair(
    'sound-visual',
    'SOUND / MUSIC',
    'VISUAL / ART',
    ['Trumpet', 'Melody', 'Drum', 'Echo', 'Chorus', 'Whisper', 'Cello', 'Bell'],
    ['Portrait', 'Mural', 'Sketch', 'Mosaic', 'Statue', 'Canvas', 'Pastel', 'Origami'],
  ),
]);

export const TUTORIAL_PAIR = CATEGORY_PAIRS[0];
