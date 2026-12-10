// Israeli cities: canonical English + Hebrew names, aliases as they appear in addresses, and a centre point.
// Used to give every event a city (field + tag): from the source, else the address text, else the nearest centre.

export const CITIES = [
  ['Tel Aviv', 'תל אביב-יפו', 32.0853, 34.7818, ['tel aviv-yafo', 'tel-aviv', 'tel aviv-jaffa', 'jaffa', 'yafo', 'tlv', 'תל אביב', 'תל-אביב', 'יפו']],
  ['Jerusalem', 'ירושלים', 31.7683, 35.2137, []],
  ['Haifa', 'חיפה', 32.794, 34.9896, []],
  ["Be'er Sheva", 'באר שבע', 31.2518, 34.7913, ['beersheba', 'beer sheva', 'beersheva', "be'er-sheva"]],
  ['Ramat Gan', 'רמת גן', 32.0684, 34.8248, []],
  ['Givatayim', 'גבעתיים', 32.0722, 34.8125, []],
  ['Bnei Brak', 'בני ברק', 32.0807, 34.8338, []],
  ['Holon', 'חולון', 32.0158, 34.7874, []],
  ['Bat Yam', 'בת ים', 32.0171, 34.7454, []],
  ['Rishon LeZion', 'ראשון לציון', 31.973, 34.7925, ['rishon lezion', 'rishon le zion', 'rishon']],
  ['Petah Tikva', 'פתח תקווה', 32.0871, 34.8875, ['petach tikva', 'petah tiqva', 'פתח תקוה']],
  ['Herzliya', 'הרצליה', 32.1624, 34.8447, ['herzlia']],
  ['Ramat HaSharon', 'רמת השרון', 32.146, 34.8394, []],
  ["Ra'anana", 'רעננה', 32.1848, 34.8713, ['raanana']],
  ['Kfar Saba', 'כפר סבא', 32.175, 34.9069, []],
  ['Hod HaSharon', 'הוד השרון', 32.15, 34.888, []],
  ['Netanya', 'נתניה', 32.3215, 34.8532, []],
  ['Hadera', 'חדרה', 32.434, 34.9196, []],
  ['Caesarea', 'קיסריה', 32.5, 34.9, []],
  ["Zichron Ya'akov", 'זכרון יעקב', 32.5722, 34.9543, ['zikhron yaakov', 'zichron yaakov']],
  ['Rehovot', 'רחובות', 31.8928, 34.8113, []],
  ['Ness Ziona', 'נס ציונה', 31.9293, 34.7987, []],
  ["Modi'in", 'מודיעין', 31.8969, 35.0095, ['modiin', "modi'in-maccabim-re'ut"]],
  ['Ashdod', 'אשדוד', 31.8044, 34.6553, []],
  ['Ashkelon', 'אשקלון', 31.6688, 34.5743, []],
  ['Yavne', 'יבנה', 31.878, 34.739, []],
  ['Lod', 'לוד', 31.951, 34.895, []],
  ['Ramla', 'רמלה', 31.929, 34.866, []],
  ['Rosh HaAyin', 'ראש העין', 32.095, 34.956, []],
  ['Kiryat Ono', 'קריית אונו', 32.064, 34.855, []],
  ['Or Yehuda', 'אור יהודה', 32.03, 34.854, []],
  ['Beit Shemesh', 'בית שמש', 31.747, 34.9881, []],
  ["Ma'ale Adumim", 'מעלה אדומים', 31.777, 35.298, ['maale adumim']],
  ['Kiryat Gat', 'קריית גת', 31.61, 34.7642, []],
  ['Sderot', 'שדרות', 31.525, 34.596, []],
  ['Arad', 'ערד', 31.256, 35.213, []],
  ['Dimona', 'דימונה', 31.07, 35.033, []],
  ['Mitzpe Ramon', 'מצפה רמון', 30.61, 34.801, []],
  ['Eilat', 'אילת', 29.5577, 34.9519, []],
  ['Ein Gedi', 'עין גדי', 31.461, 35.388, []],
  ['Dead Sea', 'ים המלח', 31.2, 35.362, ['ein bokek', 'עין בוקק']],
  ['Tiberias', 'טבריה', 32.7922, 35.5312, []],
  ['Nazareth', 'נצרת', 32.6996, 35.3035, []],
  ['Afula', 'עפולה', 32.6079, 35.2897, []],
  ['Yokneam', 'יקנעם', 32.659, 35.109, []],
  ['Acre', 'עכו', 32.9281, 35.082, ['akko', 'akka']],
  ['Nahariya', 'נהריה', 33.0058, 35.095, []],
  ['Karmiel', 'כרמיאל', 32.919, 35.295, []],
  ['Safed', 'צפת', 32.9646, 35.496, ['tzfat', 'zefat']],
  ['Rosh Pina', 'ראש פינה', 32.969, 35.542, []],
  ['Kiryat Shmona', 'קריית שמונה', 33.2073, 35.5703, []],
  ['Kiryat Bialik', 'קריית ביאליק', 32.8275, 35.0858, ['kiryat bialik', 'קרית ביאליק', 'קריון']],
  ['Even Yehuda', 'אבן יהודה', 32.2696, 34.8877, []],
  ['Omer', 'עומר', 31.2647, 34.8495, []],
  ['Beit Gavriel', 'בית גבריאל', 32.7069, 35.5564, []],
].map(([en, he, lat, lon, aliases]) => ({ en, he, lat, lon, aliases: [en.toLowerCase(), he, ...aliases] }));

// Longest alias first so "tel aviv-yafo" wins over "yafo", "ramat hasharon" over "hasharon"…
const ALIASES = CITIES.flatMap((c) => c.aliases.map((a) => [a.toLowerCase(), c])).sort((a, b) => b[0].length - a[0].length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RX = ALIASES.map(([a, c]) => [new RegExp(`(^|[^\\p{L}])${esc(a)}($|[^\\p{L}])`, 'iu'), c]);

/** City named in free text (address, venue), or null. */
export function cityInText(text) {
  if (!text) return null;
  for (const [rx, c] of RX) if (rx.test(text)) return c;
  return null;
}

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
const km = (a, b) => 2 * R * Math.asin(Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2));

// Big cities reach further from their centre than the small towns next to them (Yarkon Park is Tel Aviv, not Givatayim).
const SIZE = { 'Tel Aviv': 2.6, Jerusalem: 2.6, Haifa: 2.2, "Be'er Sheva": 1.8, 'Rishon LeZion': 1.6, 'Petah Tikva': 1.6, Ashdod: 1.6, Netanya: 1.6, Holon: 1.3, 'Ramat Gan': 1.3, 'Bnei Brak': 1.1, Rehovot: 1.3, Herzliya: 1.3, "Modi'in": 1.3, Ashkelon: 1.4 };

/** City whose area most likely contains the point (size-weighted nearest centre, within `maxKm`), or null. */
export function nearestCity(lat, lon, maxKm = 12) {
  if (lat == null || lon == null) return null;
  let best = null, bestScore = Infinity, bestKm = Infinity;
  for (const c of CITIES) {
    const d = km({ lat, lon }, c);
    const score = d / (SIZE[c.en] || 1);
    if (score < bestScore) { best = c; bestScore = score; bestKm = d; }
  }
  return bestKm <= maxKm ? best : null;
}

/** City for an item: its own city field, else address/venue text, else coordinates. */
export function cityFor(item) {
  return cityInText(item.city) || cityInText(item.he?.city) || cityInText(item.address) || cityInText(item.he?.address)
    || cityInText(item.subtitle) || nearestCity(item.lat, item.lon) || null;
}

export const cityTag = (c) => c.en.toLowerCase();
