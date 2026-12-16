// Languages: English + Hebrew (RTL). The choice is kept on the device (localStorage 'do:lang');
// first visit follows the browser language.
//
//   t('results.title')                    → string
//   t('results.count', { n: 3, s: 2 })    → "3 from 2 sources" / "3 מ-2 מקורות"
//   label('interests', 'food')            → "Food" / "אוכל"
//   loc(item, 'title')                    → item.he.title in Hebrew when the source gave one
//   fmt.date / fmt.time / fmt.km / fmt.min / fmt.rel / fmt.hebrewDate …
import { holidayKey } from '../../shared/rank.js';

const KEY = 'do:lang';
export const LANGS = [{ id: 'he', label: 'עברית', short: 'עב' }, { id: 'en', label: 'English', short: 'EN' }];

function initial() {
  try { const s = localStorage.getItem(KEY); if (s === 'he' || s === 'en') return s; } catch { /* private mode */ }
  return /^he|^iw/i.test(navigator.language || '') ? 'he' : 'en';
}
let lang = typeof navigator === 'undefined' ? 'en' : initial();
export const getLang = () => lang;
export const isRtl = () => lang === 'he';
export const locale = () => (lang === 'he' ? 'he-IL' : 'en-GB');

/** Switch language, remember it, update <html lang dir>. */
export function setLang(l) {
  lang = l === 'he' ? 'he' : 'en';
  try { localStorage.setItem(KEY, lang); } catch { /* ignore */ }
  applyLang();
}
export function applyLang() {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  el.lang = lang;
  el.dir = lang === 'he' ? 'rtl' : 'ltr';
  document.title = t('meta.title');
  const skip = document.querySelector('.skip');
  if (skip) skip.textContent = t('a11y.skip');
}

// ---------------------------------------------------------------- strings
export const STRINGS = {
  en: {
    'meta.title': 'do — find something to do',
    'a11y.skip': 'Skip to content',
    'a11y.home': 'do — home',
    'a11y.location': 'Location: {loc}. Change',
    'a11y.context': 'Context',
    'a11y.main': 'Main',
    'nav.discover': 'Discover', 'nav.calendar': 'Calendar', 'nav.saved': 'Saved',
    'settings': 'Settings', 'close': 'Close', 'done': 'Done', 'anything': 'Anything',
    'hero.title': 'What should<br>we <em>do</em>?',
    'results.loading': 'Finding things…', 'results.title': 'Ideas for you', 'results.none': 'Nothing fits… yet',
    'results.count': '{n} from {s} sources', 'results.count1': '{n} from 1 source',
    'view.aria': 'Show as', 'view.list': 'List', 'view.map': 'Map',
    'map.aria': 'Map with {n} places', 'map.loading': 'Loading map…', 'map.error': 'The map couldn’t load. Check your connection.',
    'map.empty': 'Nothing here has a place on the map', 'map.emptyBody': 'These are ideas you can do anywhere.', 'map.showList': 'Show the list',
    'map.off': '{n} ideas without a place aren’t on the map.', 'map.off1': 'One idea without a place isn’t on the map.', 'map.here': '{n} at this spot',
    'shuffle': 'Shuffle', 'shuffle.aria': 'Shuffle suggestions',
    'empty.title': 'Loosen something up', 'empty.body': 'Try more time, another way to get there, or clear a filter.', 'empty.clear': 'Clear filters',
    'error.load': 'Could not load suggestions right now.', 'error.offline': 'You are offline.', 'error.retry': 'Pull down to try again, or check back in a bit.',
    'ctx.rain': '{p}% rain', 'ctx.shabbatNoTrains': 'Shabbat · no trains',
    'pick.when': 'When?', 'pick.duration': 'How much time?', 'pick.transport': 'Getting around',
    'pick.transport.hint': "Travel time counts against your time. Trains and buses don't run on Shabbat.",
    'pick.moods': 'Feeling…', 'pick.moods.hint': 'Pick any number, or none for anything.',
    'pick.company': "Who's coming?", 'pick.company.hint': 'With kids, bars and late-night places are hidden.',
    'pick.interests': 'Into…', 'pick.interests.hint': 'Pick a few, or none for a surprise.',
    'pick.budget': 'Budget', 'pick.date': 'Or pick a date',
    'reason.happeningNow': 'Happening now', 'reason.startsAt': 'Starts {time}', 'reason.startsOn': 'Starts {day} {time}', 'reason.onUntil': 'On until {date}',
    'reason.newRelease': 'New release', 'reason.atCinema': 'At {name}', 'reason.goodWithKids': 'Good with kids',
    'reason.outdoorsRain': 'Outdoors · {p}% rain', 'reason.indoorsRain': 'Indoors — rain likely', 'reason.coolOff': '{t}° — cool off',
    'reason.dryWarm': '{t}° and dry', 'reason.shabbatHours': 'Check Shabbat hours', 'reason.openUntil': 'Open till {time}', 'reason.opensAt': 'Opens {time}',
    'pick.passed': 'passed', 'dur.tillMidnight': 'till midnight', 'dur.adjusted': '"{label}" has passed for that day, so this searches till midnight',
    'late.title': "It's late for little ones", 'late.body': 'Places for kids are closed by now. Plan tomorrow morning instead?',
    'late.tomorrow': '☀️ Tomorrow morning', 'late.noKids': 'Without the kids',
    'card.topPick': 'Top pick', 'card.save': 'Save', 'card.unsave': 'Remove from saved',
    'toast.saved': 'Saved ♥', 'toast.removed': 'Removed from saved', 'toast.copied': 'Copied to clipboard',
    'sub.idea': 'Idea', 'sub.inCinemas': 'In cinemas', 'sub.until': 'Until {date}',
    'detail.release': 'Release {date}', 'detail.nearestCinema': 'Nearest cinema: {name}', 'detail.showtimes': 'Check showtimes at your cinema', 'show.title': 'Showtimes', 'show.dubbed': 'dubbed', 'show.book': 'Tap a time to book tickets.',
    'detail.onMap': 'On the map', 'detail.away': '{d} away', 'detail.about': 'about {m} {mode}', 'detail.untilTime': 'until {t}',
    'detail.hours': 'Opening hours', 'detail.priceUnknown': 'Price unknown', 'detail.goodFor': 'Good for {list}',
    'detail.indoors': 'Indoors', 'detail.outdoors': 'Outdoors', 'detail.maps': 'Maps', 'detail.findOnMap': 'Find on map',
    'detail.website': 'Website', 'detail.addToCal': 'Add to calendar', 'detail.share': 'Share', 'detail.save': '♡ Save', 'detail.saved': '♥ Saved',
    'detail.source': 'Source: {name}.',
    'mode.walk': 'on foot', 'mode.bike': 'by bike', 'mode.transit': 'by bus', 'mode.train': 'by train', 'mode.car': 'by car',
    'price.free': 'Free',
    'unit.min': '{n} min', 'unit.hmin': '{h} h {m} min', 'unit.h': '{h} h', 'unit.m': '{n} m', 'unit.km': '{n} km', 'unit.approx': '~{v}',
    'cal.today': 'Today', 'cal.prev': 'Previous month', 'cal.next': 'Next month', 'cal.comingUp': 'Coming up', 'cal.plan': '✨ Plan this day',
    'cal.noEvents': 'No dated events in the feeds for this day — places and ideas are still on the table.', 'cal.events': '{n} events',
    'saved.title': 'Saved', 'saved.empty': 'Nothing saved yet', 'saved.emptyBody': 'Tap ♡ on anything you like. It stays on this device.',
    'set.lang': 'Language', 'set.where': 'Where are you?', 'set.now': 'Now: <b>{loc}</b>{def}. Your location stays on this device.', 'set.default': ' (default)',
    'set.gps': '📍 Use my location', 'set.city': 'Or choose a city', 'set.look': 'Appearance', 'theme.auto': 'Auto', 'theme.light': 'Light', 'theme.dark': 'Dark',
    'set.app': 'Get the app', 'set.installed': 'Installed. 🎉', 'set.installHint': 'Add do to your home screen. It opens instantly and works offline.',
    'set.install': '⬇ Install app', 'set.ios': 'On iPhone: tap <b>Share</b> → <b>Add to Home Screen</b>.',
    'set.browser': 'Use your browser\'s "Install app" or "Add to Home Screen" menu.',
    'set.sources': 'Where suggestions come from', 'set.updated': 'Updated {rel}.', 'set.notLoaded': 'Not loaded yet.', 'set.items': '{n} items', 'set.stale': ' · showing older data',
    'set.admin': 'Admin',
    'loc.na': 'Location is not available on this device', 'loc.finding': 'Finding you…', 'loc.using': 'Using your location',
    'loc.fail': 'Could not get your location — pick a city instead', 'loc.mine': 'My location',
    'update.ready': 'A new version is ready', 'update.reload': 'Reload',
    'boot.error': 'Something went wrong loading do. Please reload.',
    'day.today': 'Today', 'day.tomorrow': 'Tomorrow',
  },
  he: {
    'meta.title': 'do — מה עושים?',
    'a11y.skip': 'דילוג לתוכן',
    'a11y.home': 'do — דף הבית',
    'a11y.location': 'מיקום: {loc}. שינוי',
    'a11y.context': 'הקשר',
    'a11y.main': 'ראשי',
    'nav.discover': 'מה עושים', 'nav.calendar': 'לוח שנה', 'nav.saved': 'שמורים',
    'settings': 'הגדרות', 'close': 'סגירה', 'done': 'סיום', 'anything': 'הכל',
    'hero.title': 'מה <em>עושים</em>?',
    'results.loading': 'מחפשים רעיונות…', 'results.title': 'רעיונות בשבילכם', 'results.none': 'שום דבר לא מתאים… עדיין',
    'results.count': '{n} הצעות מ-{s} מקורות', 'results.count1': '{n} הצעות ממקור אחד',
    'view.aria': 'תצוגה', 'view.list': 'רשימה', 'view.map': 'מפה',
    'map.aria': 'מפה עם {n} מקומות', 'map.loading': 'טוענים מפה…', 'map.error': 'המפה לא נטענה. בדקו את החיבור.',
    'map.empty': 'אין כאן שום דבר עם מיקום על המפה', 'map.emptyBody': 'אלה רעיונות שאפשר לעשות בכל מקום.', 'map.showList': 'הצגת הרשימה',
    'map.off': '{n} רעיונות בלי מיקום לא מופיעים במפה.', 'map.off1': 'רעיון אחד בלי מיקום לא מופיע במפה.', 'map.here': '{n} במקום הזה',
    'shuffle': 'ערבוב', 'shuffle.aria': 'ערבוב ההצעות',
    'empty.title': 'אולי לשחרר קצת?', 'empty.body': 'נסו יותר זמן, דרך הגעה אחרת, או נקו חלק מהסינונים.', 'empty.clear': 'ניקוי סינונים',
    'error.load': 'לא הצלחנו לטעון הצעות כרגע.', 'error.offline': 'אין חיבור לאינטרנט.', 'error.retry': 'משכו למטה לרענון, או נסו שוב בעוד רגע.',
    'ctx.rain': '{p}% גשם', 'ctx.shabbatNoTrains': 'שבת · אין רכבות',
    'pick.when': 'מתי?', 'pick.duration': 'כמה זמן יש?', 'pick.transport': 'איך מגיעים?',
    'pick.transport.hint': 'זמן הנסיעה נספר מתוך הזמן שלכם. רכבות ואוטובוסים לא פועלים בשבת.',
    'pick.moods': 'מצב רוח…', 'pick.moods.hint': 'אפשר לבחור כמה, או אף אחד – והכל פתוח.',
    'pick.company': 'מי בא?', 'pick.company.hint': 'עם ילדים – ברים ומקומות לילה לא יוצגו.',
    'pick.interests': 'בא לנו…', 'pick.interests.hint': 'בחרו כמה, או אף אחד להפתעה.',
    'pick.budget': 'תקציב', 'pick.date': 'או בחרו תאריך',
    'reason.happeningNow': 'קורה עכשיו', 'reason.startsAt': 'מתחיל ב-{time}', 'reason.startsOn': '{day} ב-{time}', 'reason.onUntil': 'עד {date}',
    'reason.newRelease': 'חדש בקולנוע', 'reason.atCinema': '{name}', 'reason.goodWithKids': 'מתאים לילדים',
    'reason.outdoorsRain': 'בחוץ · {p}% גשם', 'reason.indoorsRain': 'בפנים – צפוי גשם', 'reason.coolOff': '{t}° – להתרענן',
    'reason.dryWarm': '{t}° ויבש', 'reason.shabbatHours': 'כדאי לבדוק שעות בשבת', 'reason.openUntil': 'פתוח עד {time}', 'reason.opensAt': 'נפתח ב-{time}',
    'pick.passed': 'עבר', 'dur.tillMidnight': 'עד חצות', 'dur.adjusted': '"{label}" כבר עבר ביום הזה, אז מחפשים עד חצות',
    'late.title': 'מאוחר מדי לקטנטנים', 'late.body': 'מקומות לילדים כבר סגורים עכשיו. לתכנן למחר בבוקר?',
    'late.tomorrow': '☀️ מחר בבוקר', 'late.noKids': 'בלי הילדים',
    'card.topPick': 'הבחירה שלנו', 'card.save': 'שמירה', 'card.unsave': 'הסרה מהשמורים',
    'toast.saved': 'נשמר ♥', 'toast.removed': 'הוסר מהשמורים', 'toast.copied': 'הועתק',
    'sub.idea': 'רעיון', 'sub.inCinemas': 'בבתי הקולנוע', 'sub.until': 'עד {date}',
    'detail.release': 'עלה לאקרנים {date}', 'detail.nearestCinema': 'הקולנוע הקרוב: {name}', 'detail.showtimes': 'כדאי לבדוק שעות הקרנה', 'show.title': 'הקרנות', 'show.dubbed': 'מדובב', 'show.book': 'לחצו על שעה להזמנת כרטיסים.',
    'detail.onMap': 'על המפה', 'detail.away': 'במרחק {d}', 'detail.about': 'כ-{m} {mode}', 'detail.untilTime': 'עד {t}',
    'detail.hours': 'שעות פתיחה', 'detail.priceUnknown': 'המחיר לא ידוע', 'detail.goodFor': 'מתאים ל: {list}',
    'detail.indoors': 'בפנים', 'detail.outdoors': 'בחוץ', 'detail.maps': 'מפות', 'detail.findOnMap': 'חיפוש במפה',
    'detail.website': 'לאתר', 'detail.addToCal': 'הוספה ליומן', 'detail.share': 'שיתוף', 'detail.save': '♡ שמירה', 'detail.saved': '♥ נשמר',
    'detail.source': 'מקור: {name}.',
    'mode.walk': 'ברגל', 'mode.bike': 'באופניים', 'mode.transit': 'באוטובוס', 'mode.train': 'ברכבת', 'mode.car': 'ברכב',
    'price.free': 'חינם',
    'unit.min': '{n} דק׳', 'unit.hmin': '{h} שע׳ {m} דק׳', 'unit.h': '{h} שע׳', 'unit.m': '{n} מ׳', 'unit.km': '{n} ק״מ', 'unit.approx': '~{v}',
    'cal.today': 'היום', 'cal.prev': 'החודש הקודם', 'cal.next': 'החודש הבא', 'cal.comingUp': 'בקרוב', 'cal.plan': '✨ לתכנן את היום הזה',
    'cal.noEvents': 'אין אירועים מתוזמנים ביום הזה – אבל מקומות ורעיונות עדיין על השולחן.', 'cal.events': '{n} אירועים',
    'saved.title': 'שמורים', 'saved.empty': 'עוד לא שמרתם כלום', 'saved.emptyBody': 'לחצו ♡ על כל מה שאהבתם. זה נשמר במכשיר הזה.',
    'set.lang': 'שפה', 'set.where': 'איפה אתם?', 'set.now': 'כרגע: <b>{loc}</b>{def}. המיקום נשאר במכשיר שלכם.', 'set.default': ' (ברירת מחדל)',
    'set.gps': '📍 לפי המיקום שלי', 'set.city': 'או בחרו עיר', 'set.look': 'תצוגה', 'theme.auto': 'אוטומטי', 'theme.light': 'בהיר', 'theme.dark': 'כהה',
    'set.app': 'התקנת האפליקציה', 'set.installed': 'מותקנת. 🎉', 'set.installHint': 'הוסיפו את do למסך הבית – נפתחת מיד ועובדת גם בלי אינטרנט.',
    'set.install': '⬇ התקנה', 'set.ios': 'באייפון: לחצו <b>שיתוף</b> ← <b>הוספה למסך הבית</b>.',
    'set.browser': 'בתפריט הדפדפן: "התקנת אפליקציה" או "הוספה למסך הבית".',
    'set.sources': 'מאיפה מגיעות ההצעות', 'set.updated': 'עודכן {rel}.', 'set.notLoaded': 'עוד לא נטען.', 'set.items': '{n} פריטים', 'set.stale': ' · מוצג מידע קודם',
    'set.admin': 'ניהול',
    'loc.na': 'מיקום לא זמין במכשיר הזה', 'loc.finding': 'מאתרים אתכם…', 'loc.using': 'משתמשים במיקום שלכם',
    'loc.fail': 'לא הצלחנו לאתר אתכם – בחרו עיר', 'loc.mine': 'המיקום שלי',
    'update.ready': 'גרסה חדשה מוכנה', 'update.reload': 'רענון',
    'boot.error': 'משהו השתבש בטעינה. נסו לרענן.',
    'day.today': 'היום', 'day.tomorrow': 'מחר',
  },
};

// Labels for the shared taxonomy ids (shared/taxonomy.js keeps the English ones).
export const LABELS = {
  he: {
    interests: { food: 'אוכל', cinema: 'קולנוע', art: 'אמנות', culture: 'תרבות', events: 'אירועים', music: 'מוזיקה', nature: 'טבע', beach: 'ים', sport: 'פעילות', family: 'ילדים', nightlife: 'חיי לילה', shopping: 'שווקים', wellness: 'פינוק', home: 'בבית' },
    moods: { chill: 'רגוע', active: 'אקטיבי', social: 'חברתי', curious: 'סקרן', romantic: 'רומנטי', cozy: 'מתפנק', adventurous: 'הרפתקני', festive: 'חגיגי' },
    company: { solo: 'רק אני', partner: 'בן/בת זוג', friends: 'חברים', kids: 'ילדים' },
    transport: { walk: 'ברגל', bike: 'אופניים / קורקינט', transit: 'אוטובוס', train: 'רכבת', car: 'רכב', home: 'נשארים בבית' },
    when: { now: 'עכשיו', today: 'היום', tonight: 'הערב', tomorrow: 'מחר', weekend: 'סוף השבוע', date: 'בחירת תאריך' },
    duration: { '1h': 'שעה', '2h': 'שעתיים', '3h': 'שלוש שעות', noon: 'עד הצהריים', evening: 'עד הערב', halfday: 'חצי יום', day: 'כל היום' },
    budget: { any: 'כל תקציב', free: 'חינם', low: '₪', mid: '₪₪' },
  },
};

const LISTS = {};
export function registerLists(lists) { Object.assign(LISTS, lists); } // { interests: INTERESTS, ... }

export function label(list, id) {
  if (lang === 'he' && LABELS.he[list]?.[id]) return LABELS.he[list][id];
  return LISTS[list]?.find((x) => x.id === id)?.label ?? id;
}

export function t(key, params) {
  let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
  return s;
}

/** Localized field of an item: Hebrew from the source when we have it. */
export function loc(item, field) {
  if (lang === 'he' && item?.he?.[field]) return item.he[field];
  return item?.[field] ?? (item?.he?.[field] || '');
}

/** Holiday names (from item.holidays / Hebcal titles) in the current language. */
const HOLIDAY_HE = {
  chanukah: 'חנוכה', hanukkah: 'חנוכה', purim: 'פורים', pesach: 'פסח', passover: 'פסח', sukkot: 'סוכות', shavuot: 'שבועות',
  roshhashana: 'ראש השנה', yomkippur: 'יום כיפור', tubishvat: 'ט״ו בשבט', lagbaomer: 'ל״ג בעומר', tubav: 'ט״ו באב',
  simchattorah: 'שמחת תורה', shminiatzeret: 'שמיני עצרת', yomhaatzmaut: 'יום העצמאות', yomyerushalayim: 'יום ירושלים', familyday: 'יום המשפחה',
};
export const holidayName = (name) => (lang === 'he' ? HOLIDAY_HE[holidayKey(name)] || name : name);

/** Hebrew "on/in" prefix: ב + word, with a maqaf-like hyphen before Latin or digits. */
export const bPrefix = (word) => (/^[֐-׿]/.test(word) ? `ב${word}` : `ב-${word}`);

export const listJoin = (arr) => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(arr);

// ---------------------------------------------------------------- formatters
const sameDay = (a, b) => a.toDateString() === b.toDateString();
export const fmt = {
  date: (d, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(d).toLocaleDateString(locale(), opts),
  time: (d) => new Date(d).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false }),
  dateTime: (d, opts = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) => new Date(d).toLocaleString(locale(), opts),
  day(d, now = new Date()) {
    const tm = new Date(now); tm.setDate(tm.getDate() + 1);
    return sameDay(d, now) ? t('day.today') : sameDay(d, tm) ? t('day.tomorrow') : fmt.date(d);
  },
  window(w, now = new Date()) {
    if (w.multiDay) return `${fmt.day(w.start, now)} – ${fmt.day(w.end, now)}`;
    // LRI…PDI keeps "20:28–22:28" in reading order inside Hebrew text
    return `${fmt.day(w.start, now)} \u2066${fmt.time(w.start)}–${fmt.time(w.end)}\u2069`;
  },
  min(m) {
    if (m < 60) return t('unit.min', { n: m });
    const h = Math.floor(m / 60), r = m % 60;
    return r ? t('unit.hmin', { h, m: r }) : t('unit.h', { h });
  },
  approx(m) {
    if (m == null) return null;
    return t('unit.approx', { v: m < 60 ? t('unit.min', { n: m }) : t('unit.h', { h: String(Math.round(m / 30) / 2).replace('.5', '½') }) });
  },
  km: (k) => (k == null ? '' : k < 1 ? t('unit.m', { n: Math.round(k * 1000) }) : t('unit.km', { n: k < 10 ? k.toFixed(1) : Math.round(k) })),
  price: (p) => (p == null ? null : p === 0 ? t('price.free') : '₪'.repeat(p)),
  rel(iso, now = Date.now()) {
    const s = Math.round((now - new Date(iso).getTime()) / 1000);
    if (Number.isNaN(s)) return '—';
    const a = Math.abs(s);
    const [v, u] = a < 60 ? [s, 'second'] : a < 3600 ? [Math.round(s / 60), 'minute'] : a < 86400 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day'];
    return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(-v, u);
  },
  /** "כ״ט בכסלו תשפ״ז" (Hebrew) / "29 Kislev 5787" (English). monthOnly → "כסלו תשפ״ז". */
  hebrewDate(d, { year = true, monthOnly = false } = {}) {
    try {
      const parts = new Intl.DateTimeFormat(`${lang === 'he' ? 'he' : 'en'}-u-ca-hebrew`, { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date(d));
      const get = (type) => parts.find((p) => p.type === type)?.value;
      const day = Number(get('day')), month = get('month'), yr = Number(get('year'));
      if (monthOnly) return lang === 'he' ? `${month} ${gematria(yr % 1000)}` : `${month} ${yr}`;
      if (lang !== 'he') return `${day} ${month}${year ? ` ${yr}` : ''}`;
      return `${gematria(day)} ב${month}${year ? ` ${gematria(yr % 1000)}` : ''}`;
    } catch { return ''; }
  },
};

/** Hebrew numerals: 29 → כ״ט, 787 → תשפ״ז (15/16 → ט״ו/ט״ז). */
export function gematria(n) {
  const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hundreds = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'];
  let s = hundreds[Math.floor(n / 100)] || '';
  const rest = n % 100;
  if (rest === 15) s += 'טו';
  else if (rest === 16) s += 'טז';
  else s += tens[Math.floor(rest / 10)] + ones[rest % 10];
  return s.length > 1 ? `${s.slice(0, -1)}״${s.slice(-1)}` : `${s}׳`;
}

// Common OSM cuisine values.
const CUISINE_HE = {
  israeli: 'ישראלי', hummus: 'חומוס', falafel: 'פלאפל', shawarma: 'שווארמה', sabich: 'סביח', breakfast: 'ארוחות בוקר', pizza: 'פיצה', burger: 'המבורגר',
  sushi: 'סושי', italian: 'איטלקי', asian: 'אסייתי', japanese: 'יפני', chinese: 'סיני', thai: 'תאילנדי', indian: 'הודי', mexican: 'מקסיקני', french: 'צרפתי',
  georgian: 'גאורגי', middle_eastern: 'מזרח תיכוני', 'middle eastern': 'מזרח תיכוני', mediterranean: 'ים תיכוני', vegan: 'טבעוני', vegetarian: 'צמחוני',
  coffee_shop: 'בית קפה', 'coffee shop': 'בית קפה', ice_cream: 'גלידה', 'ice cream': 'גלידה', bakery: 'מאפייה', steak_house: 'סטקייה', 'steak house': 'סטקייה',
  seafood: 'פירות ים', fish: 'דגים', sandwich: 'כריכים', kosher: 'כשר', 'light rail': 'רכבת קלה', wheelchair: 'נגיש',
};
export const tagLabel = (tag) => (lang === 'he' ? CUISINE_HE[tag] || tag : tag);
