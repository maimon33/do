// Vocabulary shared by the fetcher (normalizing sources) and the client (filters + ranking).
// Keep ids stable: they are stored in users' saved preferences and in published data.

export const INTERESTS = [
  { id: 'food', label: 'Food', icon: '🍜' },
  { id: 'cinema', label: 'Cinema', icon: '🎬' },
  { id: 'art', label: 'Art', icon: '🎨' },
  { id: 'culture', label: 'Culture', icon: '🏛️' },
  { id: 'events', label: 'Events', icon: '🎟️' },
  { id: 'music', label: 'Music', icon: '🎶' },
  { id: 'nature', label: 'Nature', icon: '🌿' },
  { id: 'beach', label: 'Beach', icon: '🏖️' },
  { id: 'sport', label: 'Active', icon: '🚴' },
  { id: 'family', label: 'Kids', icon: '🧸' },
  { id: 'nightlife', label: 'Nightlife', icon: '🍸' },
  { id: 'shopping', label: 'Markets', icon: '🛍️' },
  { id: 'wellness', label: 'Wellness', icon: '🧘' },
  { id: 'home', label: 'At home', icon: '🏠' },
];

export const MOODS = [
  { id: 'chill', label: 'Chill', icon: '😌' },
  { id: 'active', label: 'Active', icon: '⚡' },
  { id: 'social', label: 'Social', icon: '🥳' },
  { id: 'curious', label: 'Curious', icon: '🧐' },
  { id: 'romantic', label: 'Romantic', icon: '💞' },
  { id: 'cozy', label: 'Cozy', icon: '☕' },
  { id: 'adventurous', label: 'Adventurous', icon: '🧭' },
  { id: 'festive', label: 'Festive', icon: '✨' },
];

export const COMPANY = [
  { id: 'solo', label: 'Just me', icon: '🙋' },
  { id: 'partner', label: 'Partner', icon: '💑' },
  { id: 'friends', label: 'Friends', icon: '👯' },
  { id: 'kids', label: 'Kids', icon: '👨‍👩‍👧' },
];

// speedKmh: door-to-door average; overheadMin: parking, waiting, walking to the platform...
// maxOneWayMin caps how far a mode is worth going, before the time budget is applied.
export const TRANSPORT = [
  { id: 'walk', label: 'Walking', icon: '🚶', speedKmh: 4.5, overheadMin: 0, maxOneWayMin: 35 },
  { id: 'bike', label: 'Bike / scooter', icon: '🛴', speedKmh: 14, overheadMin: 3, maxOneWayMin: 40 },
  { id: 'transit', label: 'Bus', icon: '🚌', speedKmh: 18, overheadMin: 12, maxOneWayMin: 60 },
  { id: 'train', label: 'Train', icon: '🚆', speedKmh: 80, overheadMin: 10, maxOneWayMin: 120, needsStation: true },
  { id: 'car', label: 'Car', icon: '🚗', speedKmh: 45, overheadMin: 8, maxOneWayMin: 120 },
  { id: 'home', label: 'Staying in', icon: '🛋️', speedKmh: 0, overheadMin: 0, maxOneWayMin: 0 },
];

export const WHEN = [
  { id: 'now', label: 'Now' },
  { id: 'today', label: 'Today' },
  { id: 'tonight', label: 'Tonight' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'weekend', label: 'Weekend' },
  { id: 'date', label: 'Pick a date' },
];

export const DURATION = [
  { id: '1h', label: '1 hour', minutes: 60 },
  { id: '2h', label: '2 hours', minutes: 120 },
  { id: '3h', label: '3 hours', minutes: 180 },
  { id: 'noon', label: 'Till noon', until: 12 },
  { id: 'evening', label: 'Till evening', until: 18 },
  { id: 'halfday', label: 'Half a day', minutes: 300 },
  { id: 'day', label: 'All day', until: 23 },
];

export const BUDGET = [
  { id: 'any', label: 'Any budget', max: 3 },
  { id: 'free', label: 'Free', max: 0 },
  { id: 'low', label: '₪', max: 1 },
  { id: 'mid', label: '₪₪', max: 2 },
];

export const KINDS = ['event', 'place', 'food', 'movie', 'idea', 'holiday', 'station'];

export const byId = (list, id) => list.find((x) => x.id === id);

// OpenStreetMap tag -> item traits. First match wins; `k=v` or `k=*`.
// duration = typical visit in minutes; price 0..3; indoor true/false/null (both).
// slot = typical opening hours [from, to] (to may pass 24); real OSM opening_hours win when present (shared/hours.js).
export const OSM_RULES = [
  ['amenity=cinema', { kind: 'place', categories: ['cinema'], moods: ['chill', 'cozy', 'romantic'], indoor: true, duration: 150, price: 2, icon: '🎬', slot: [10, 24] }],
  ['amenity=theatre', { kind: 'place', categories: ['culture', 'events'], moods: ['curious', 'romantic'], indoor: true, duration: 150, price: 2, icon: '🎭', slot: [11, 23] }],
  ['amenity=arts_centre', { kind: 'place', categories: ['art', 'culture'], moods: ['curious', 'chill'], indoor: true, duration: 90, price: 1, icon: '🎨', slot: [10, 22] }],
  ['tourism=gallery', { kind: 'place', categories: ['art'], moods: ['curious', 'chill', 'romantic'], indoor: true, duration: 60, price: 0, icon: '🖼️', slot: [10, 19] }],
  ['tourism=museum', { kind: 'place', categories: ['culture', 'art'], moods: ['curious', 'chill'], indoor: true, duration: 120, price: 2, icon: '🏛️', audience: ['kids', 'partner', 'solo', 'friends'], slot: [10, 18] }],
  ['tourism=zoo', { kind: 'place', categories: ['family', 'nature'], moods: ['active', 'curious'], indoor: false, duration: 180, price: 2, icon: '🦒', audience: ['kids'], slot: [9, 17] }],
  ['tourism=aquarium', { kind: 'place', categories: ['family'], moods: ['curious', 'chill'], indoor: true, duration: 120, price: 2, icon: '🐠', audience: ['kids'], slot: [10, 18] }],
  ['tourism=theme_park', { kind: 'place', categories: ['family'], moods: ['active', 'adventurous', 'festive'], indoor: false, duration: 300, price: 3, icon: '🎢', audience: ['kids', 'friends'], slot: [10, 18] }],
  ['tourism=viewpoint', { kind: 'place', categories: ['nature'], moods: ['romantic', 'chill', 'adventurous'], indoor: false, duration: 40, price: 0, icon: '🌄', slot: [5, 24] }],
  ['tourism=attraction', { kind: 'place', categories: ['culture'], moods: ['curious', 'adventurous'], indoor: null, duration: 90, price: 1, icon: '📍', slot: [9, 18] }],
  ['historic=*', { kind: 'place', categories: ['culture'], moods: ['curious'], indoor: false, duration: 60, price: 0, icon: '🏺', slot: [8, 18] }],
  ['natural=beach', { kind: 'place', categories: ['beach', 'nature'], moods: ['chill', 'romantic', 'active'], indoor: false, duration: 150, price: 0, icon: '🏖️', weather: 'sun', slot: [6, 19] }],
  ['leisure=beach_resort', { kind: 'place', categories: ['beach'], moods: ['chill', 'social'], indoor: false, duration: 180, price: 1, icon: '🏖️', weather: 'sun', slot: [8, 18] }],
  ['leisure=nature_reserve', { kind: 'place', categories: ['nature', 'sport'], moods: ['adventurous', 'active'], indoor: false, duration: 180, price: 1, icon: '🥾', slot: [8, 16] }],
  ['leisure=park', { kind: 'place', categories: ['nature', 'family'], moods: ['chill', 'active'], indoor: false, duration: 60, price: 0, icon: '🌳', slot: [6, 22] }],
  ['leisure=playground', { kind: 'place', categories: ['family'], moods: ['active'], indoor: false, duration: 60, price: 0, icon: '🛝', audience: ['kids'], slot: [7, 20] }],
  ['leisure=water_park', { kind: 'place', categories: ['family', 'sport'], moods: ['active', 'festive'], indoor: false, duration: 300, price: 3, icon: '💦', audience: ['kids', 'friends'], weather: 'hot', slot: [9, 17] }],
  ['leisure=escape_game', { kind: 'place', categories: ['events'], moods: ['social', 'adventurous'], indoor: true, duration: 90, price: 2, icon: '🔐', audience: ['friends', 'partner'], slot: [10, 23] }],
  ['leisure=bowling_alley', { kind: 'place', categories: ['sport'], moods: ['social', 'active'], indoor: true, duration: 90, price: 2, icon: '🎳', slot: [10, 24] }],
  ['leisure=sports_centre', { kind: 'place', categories: ['sport'], moods: ['active'], indoor: true, duration: 90, price: 2, icon: '🏋️', slot: [6, 23] }],
  ['leisure=ice_rink', { kind: 'place', categories: ['sport', 'family'], moods: ['active', 'festive'], indoor: true, duration: 90, price: 2, icon: '⛸️', slot: [10, 22] }],
  ['leisure=swimming_pool', { kind: 'place', categories: ['sport'], moods: ['active', 'chill'], indoor: null, duration: 90, price: 1, icon: '🏊', slot: [6, 21] }],
  ['amenity=spa', { kind: 'place', categories: ['wellness'], moods: ['chill', 'romantic'], indoor: true, duration: 120, price: 3, icon: '🧖', slot: [9, 21] }],
  ['amenity=library', { kind: 'place', categories: ['culture'], moods: ['chill', 'curious', 'cozy'], indoor: true, duration: 90, price: 0, icon: '📚', slot: [9, 19] }],
  ['amenity=marketplace', { kind: 'place', categories: ['shopping', 'food'], moods: ['social', 'curious'], indoor: false, duration: 90, price: 1, icon: '🧺', slot: [8, 19] }],
  ['amenity=nightclub', { kind: 'place', categories: ['nightlife', 'music'], moods: ['social', 'festive'], indoor: true, duration: 180, price: 2, icon: '🪩', audience: ['friends', 'partner', 'solo'], adult: true, slot: [23, 29] }],
  ['amenity=bar', { kind: 'food', categories: ['nightlife'], moods: ['social', 'romantic'], indoor: true, duration: 90, price: 2, icon: '🍸', audience: ['friends', 'partner', 'solo'], adult: true, slot: [18, 26] }],
  ['amenity=pub', { kind: 'food', categories: ['nightlife', 'food'], moods: ['social'], indoor: true, duration: 90, price: 2, icon: '🍺', audience: ['friends', 'partner', 'solo'], adult: true, slot: [17, 26] }],
  ['amenity=restaurant', { kind: 'food', categories: ['food'], moods: ['social', 'romantic', 'cozy'], indoor: true, duration: 75, price: 2, icon: '🍽️', slot: [12, 23] }],
  ['amenity=cafe', { kind: 'food', categories: ['food'], moods: ['chill', 'cozy'], indoor: true, duration: 45, price: 1, icon: '☕', slot: [7, 20] }],
  ['amenity=ice_cream', { kind: 'food', categories: ['food', 'family'], moods: ['chill', 'festive'], indoor: null, duration: 20, price: 1, icon: '🍦', weather: 'hot', slot: [11, 23] }],
  ['amenity=fast_food', { kind: 'food', categories: ['food'], moods: ['chill'], indoor: true, duration: 30, price: 1, icon: '🥙', slot: [11, 24] }],
  ['railway=station', { kind: 'station', categories: [], moods: [], indoor: null, duration: 0, price: 0, icon: '🚉' }],
];

export function osmTraits(tags) {
  for (const [rule, traits] of OSM_RULES) {
    const [k, v] = rule.split('=');
    if (tags[k] != null && (v === '*' || tags[k] === v)) return { ...traits, rule };
  }
  return null;
}

export const CATEGORY_ICON = Object.fromEntries(INTERESTS.map((i) => [i.id, i.icon]));
export const KIND_ICON = { event: '🎟️', place: '📍', food: '🍽️', movie: '🎬', idea: '💡', holiday: '🕎', station: '🚉' };
