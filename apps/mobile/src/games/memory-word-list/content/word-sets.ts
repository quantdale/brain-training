/**
 * Scroll Recall (`memory-word-list`) — curated verbal recognition word bank.
 *
 * 20 distinct thematic word clusters × 8 unique crisp English nouns = 160 unique
 * words across the entire bank. Clusters implement `SeenItem` (`id`) so the
 * SDK seen-item LRU deck (`@/sdk/seen-items`) prioritizes fresh themes across
 * consecutive sessions while enabling controlled semantic-lure difficulty.
 */
import type { SeenItem } from '@/sdk/seen-items';

export type EightWordTuple = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

export interface WordCluster extends SeenItem {
  readonly id: string;
  readonly theme: string;
  readonly words: EightWordTuple;
}

export const WORD_CLUSTERS: readonly WordCluster[] = Object.freeze([
  {
    id: 'cluster-harbor',
    theme: 'Harbor',
    words: ['Anchor', 'Beacon', 'Buoy', 'Compass', 'Dock', 'Hull', 'Lantern', 'Sail'],
  },
  {
    id: 'cluster-alpine',
    theme: 'Alpine',
    words: ['Avalanche', 'Cairn', 'Cliff', 'Glacier', 'Peak', 'Ridge', 'Summit', 'Trail'],
  },
  {
    id: 'cluster-bakery',
    theme: 'Bakery',
    words: ['Apron', 'Baguette', 'Brioche', 'Crust', 'Flour', 'Muffin', 'Oven', 'Whisk'],
  },
  {
    id: 'cluster-observatory',
    theme: 'Observatory',
    words: ['Asteroid', 'Comet', 'Crater', 'Eclipse', 'Galaxy', 'Nebula', 'Orbit', 'Telescope'],
  },
  {
    id: 'cluster-workshop',
    theme: 'Workshop',
    words: ['Anvil', 'Chisel', 'Clamp', 'Hammer', 'Lathe', 'Mallet', 'Saw', 'Wrench'],
  },
  {
    id: 'cluster-orchard',
    theme: 'Orchard',
    words: ['Acorn', 'Blossom', 'Bough', 'Chestnut', 'Fig', 'Nectar', 'Pear', 'Plum'],
  },
  {
    id: 'cluster-music',
    theme: 'Music',
    words: ['Banjo', 'Cello', 'Chime', 'Fiddle', 'Flute', 'Harp', 'Lute', 'Violin'],
  },
  {
    id: 'cluster-atelier',
    theme: 'Atelier',
    words: ['Brush', 'Canvas', 'Charcoal', 'Easel', 'Gouache', 'Palette', 'Pigment', 'Sketch'],
  },
  {
    id: 'cluster-canyon',
    theme: 'Canyon',
    words: ['Arroyo', 'Butte', 'Cactus', 'Dune', 'Gorge', 'Mesa', 'Mirage', 'Oasis'],
  },
  {
    id: 'cluster-woodland',
    theme: 'Woodland',
    words: ['Birch', 'Bracken', 'Canopy', 'Cedar', 'Fern', 'Hollow', 'Moss', 'Thicket'],
  },
  {
    id: 'cluster-library',
    theme: 'Library',
    words: ['Almanac', 'Atlas', 'Chapter', 'Folio', 'Index', 'Ledger', 'Quill', 'Scroll'],
  },
  {
    id: 'cluster-meadow',
    theme: 'Meadow',
    words: ['Clover', 'Cricket', 'Daisy', 'Dewdrop', 'Firefly', 'Heather', 'Lark', 'Thistle'],
  },
  {
    id: 'cluster-foundry',
    theme: 'Foundry',
    words: ['Bellows', 'Bronze', 'Cinder', 'Crucible', 'Ember', 'Forge', 'Ingot', 'Spark'],
  },
  {
    id: 'cluster-coast',
    theme: 'Coast',
    words: ['Barnacle', 'Coral', 'Driftwood', 'Estuary', 'Kelp', 'Lagoon', 'Pebble', 'Tidepool'],
  },
  {
    id: 'cluster-market',
    theme: 'Market',
    words: ['Awning', 'Basket', 'Cinnamon', 'Crate', 'Parcel', 'Saffron', 'Satchel', 'Stall'],
  },
  {
    id: 'cluster-citadel',
    theme: 'Citadel',
    words: ['Archway', 'Banner', 'Bastion', 'Drawbridge', 'Moat', 'Parapet', 'Rampart', 'Turret'],
  },
  {
    id: 'cluster-garden',
    theme: 'Garden',
    words: ['Arbor', 'Bonsai', 'Fountain', 'Gazebo', 'Hedge', 'Lattice', 'Lotus', 'Trellis'],
  },
  {
    id: 'cluster-railway',
    theme: 'Railway',
    words: ['Boxcar', 'Caboose', 'Depot', 'Locomotive', 'Platform', 'Rail', 'Signal', 'Trestle'],
  },
  {
    id: 'cluster-teahouse',
    theme: 'Tea House',
    words: ['Carafe', 'Kettle', 'Ladle', 'Matcha', 'Pitcher', 'Saucer', 'Teapot', 'Tray'],
  },
  {
    id: 'cluster-sky',
    theme: 'Sky & Storm',
    words: ['Breeze', 'Cloud', 'Cyclone', 'Drizzle', 'Flurry', 'Gale', 'Rainbow', 'Thunder'],
  },
]);

export interface TutorialProbeItem {
  readonly word: string;
  readonly wasStudied: boolean;
}

/** Fixed 2-word mini scroll used by the interactive `<TutorialFrame>`. */
export const TUTORIAL_STUDY_WORDS: readonly [string, string] = Object.freeze([
  'Lantern',
  'Pebble',
]);

/** Fixed 2-probe tutorial classification sequence (one SEEN, one NEW). */
export const TUTORIAL_PROBES: readonly [TutorialProbeItem, TutorialProbeItem] = Object.freeze([
  { word: 'Lantern', wasStudied: true },
  { word: 'Compass', wasStudied: false },
]);
