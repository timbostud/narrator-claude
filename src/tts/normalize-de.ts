// German text normalisation: turns written German into what a careful human
// narrator would actually say, so the voice never stumbles over numbers,
// dates, units or abbreviations.
import {
  cardinalDe, cardinalBeforeNounDe, decimalDe, ordinalDe, yearDe, type OrdinalCase,
} from "./numbers-de.ts";

const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August",
  "September", "Oktober", "November", "Dezember",
];
const MONTH_RE = `(?:Jan(?:uar)?|Feb(?:ruar)?|März|Mär|Apr(?:il)?|Mai|Juni?|Juli?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Okt(?:ober)?|Nov(?:ember)?|Dez(?:ember)?)\\.?`;

/** Words after which an ordinal takes the "-en" ending (dative / accusative). */
const EN_TRIGGERS = new Set([
  "am", "im", "vom", "zum", "beim", "dem", "den", "des", "seit", "bis", "ab", "einem",
  "einen", "eines", "ihrem", "seinem", "unserem", "diesem", "jenem", "vor", "nach", "zur",
]);
const E_TRIGGERS = new Set(["der", "die", "das", "dieser", "diese", "dieses"]);

/** Feminine nouns commonly preceded by "1" (→ "eine"). */
const FEMININE = new Set([
  "stunde", "minute", "sekunde", "woche", "million", "milliarde", "person", "seite", "frage",
  "sache", "flasche", "tasse", "nacht", "tonne", "frau", "stadt", "zeile", "folge", "runde",
  "möglichkeit", "idee", "antwort", "methode", "version", "kurve", "station", "chance", "ausgabe",
]);

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bz\.\s?B\./g, "zum Beispiel"],
  [/\bu\.\s?a\./g, "unter anderem"],
  [/\bd\.\s?h\./g, "das heißt"],
  [/\bu\.\s?U\./g, "unter Umständen"],
  [/\bo\.\s?Ä\./g, "oder Ähnliches"],
  [/\bs\.\s?o\./g, "siehe oben"],
  [/\bs\.\s?u\./g, "siehe unten"],
  [/\bv\.\s?a\./g, "vor allem"],
  [/\bz\.\s?T\./g, "zum Teil"],
  [/\bi\.\s?d\.\s?R\./g, "in der Regel"],
  [/\bm\.\s?E\./g, "meines Erachtens"],
  [/\bu\.\s?v\.\s?m\./g, "und vieles mehr"],
  [/\bn\.\s?Chr\./g, "nach Christus"],
  [/\bv\.\s?Chr\./g, "vor Christus"],
  [/\busw\./g, "und so weiter"],
  [/\bbzw\./g, "beziehungsweise"],
  [/\bca\./g, "circa"],
  [/\bevtl\./g, "eventuell"],
  [/\bggf\./g, "gegebenenfalls"],
  [/\binkl\./g, "inklusive"],
  [/\bexkl\./g, "exklusive"],
  [/\bzzgl\./g, "zuzüglich"],
  [/\bvgl\./g, "vergleiche"],
  [/\bsog\./g, "sogenannte"],
  [/\bbspw\./g, "beispielsweise"],
  [/\bgem\./g, "gemäß"],
  [/\bjmd\./g, "jemand"],
  [/\bNr\./g, "Nummer"],
  [/\bStr\./g, "Straße"],
  [/\bDr\./g, "Doktor"],
  [/\bProf\./g, "Professor"],
  [/\bHr\./g, "Herr"],
  [/\bFr\./g, "Frau"],
  [/\bAbs\./g, "Absatz"],
  [/\bAbb\./g, "Abbildung"],
  [/\bKap\./g, "Kapitel"],
  [/\bTel\./g, "Telefon"],
  [/\bMio\./g, "Millionen"],
  [/\bMrd\./g, "Milliarden"],
  [/\bTsd\./g, "Tausend"],
  [/\bJh\./g, "Jahrhundert"],
  [/\bJhd\./g, "Jahrhundert"],
  [/\bu\.\s?Ä\./g, "und Ähnliches"],
  [/\bbzgl\./g, "bezüglich"],
  [/\bzB\b/g, "zum Beispiel"],
  [/\betc\./g, "et cetera"],
  [/\bggü\./g, "gegenüber"],
  [/\bmax\./g, "maximal"],
  [/\bmin\.(?=\s+\d)/g, "mindestens"],
];

const UNITS: Record<string, [string, string]> = {
  // unit: [singular, plural]
  "km/h": ["Kilometer pro Stunde", "Kilometer pro Stunde"],
  "m/s": ["Meter pro Sekunde", "Meter pro Sekunde"],
  km: ["Kilometer", "Kilometer"], m: ["Meter", "Meter"], cm: ["Zentimeter", "Zentimeter"],
  mm: ["Millimeter", "Millimeter"], kg: ["Kilogramm", "Kilogramm"], g: ["Gramm", "Gramm"],
  mg: ["Milligramm", "Milligramm"], t: ["Tonne", "Tonnen"], l: ["Liter", "Liter"],
  ml: ["Milliliter", "Milliliter"], h: ["Stunde", "Stunden"], min: ["Minute", "Minuten"],
  s: ["Sekunde", "Sekunden"], ms: ["Millisekunde", "Millisekunden"],
  "°C": ["Grad Celsius", "Grad Celsius"], "°": ["Grad", "Grad"],
  "%": ["Prozent", "Prozent"], "‰": ["Promille", "Promille"],
  GB: ["Gigabyte", "Gigabyte"], MB: ["Megabyte", "Megabyte"], KB: ["Kilobyte", "Kilobyte"],
  TB: ["Terabyte", "Terabyte"], kB: ["Kilobyte", "Kilobyte"],
  kW: ["Kilowatt", "Kilowatt"], kWh: ["Kilowattstunde", "Kilowattstunden"], W: ["Watt", "Watt"],
  V: ["Volt", "Volt"], Hz: ["Hertz", "Hertz"], GHz: ["Gigahertz", "Gigahertz"], MHz: ["Megahertz", "Megahertz"],
  "m²": ["Quadratmeter", "Quadratmeter"], qm: ["Quadratmeter", "Quadratmeter"],
  "m³": ["Kubikmeter", "Kubikmeter"], "km²": ["Quadratkilometer", "Quadratkilometer"],
  PS: ["PS", "PS"],
};

const CURRENCY: Record<string, [string, string, string]> = {
  // symbol: [main unit, sub unit singular, sub unit plural]
  "€": ["Euro", "Cent", "Cent"], EUR: ["Euro", "Cent", "Cent"],
  "$": ["Dollar", "Cent", "Cent"], USD: ["Dollar", "Cent", "Cent"],
  "£": ["Pfund", "Penny", "Pence"], GBP: ["Pfund", "Penny", "Pence"],
  CHF: ["Franken", "Rappen", "Rappen"], "¥": ["Yen", "", ""],
};

/** Acronyms that are spoken as words, not spelled. */
const SPOKEN_ACRONYMS = new Set([
  "NATO", "UNO", "UNESCO", "DAX", "AIDS", "LED", "PIN", "TÜV", "ADAC", "NASA", "DIN", "ISO",
  "FIFA", "UEFA", "GIF", "JPEG", "WLAN", "BAföG", "OK", "PS", "CHF", "KITA", "STOP", "SOS",
]);

const LETTER_NAMES: Record<string, string> = {
  A: "a", B: "be", C: "ze", D: "de", E: "e", F: "eff", G: "ge", H: "ha", I: "i", J: "jott",
  K: "ka", L: "ell", M: "emm", N: "enn", O: "o", P: "pe", Q: "ku", R: "err", S: "ess",
  T: "te", U: "u", V: "fau", W: "we", X: "iks", Y: "üpsilon", Z: "zett", Ä: "ä", Ö: "ö", Ü: "ü",
};

function num(s: string): number {
  return parseInt(s.replace(/\./g, ""), 10);
}

function previousWord(text: string, index: number): string {
  const m = /([A-Za-zÄÖÜäöüß]+)\W*$/.exec(text.slice(Math.max(0, index - 30), index));
  return m ? m[1].toLowerCase() : "";
}

function ordinalEndingFor(text: string, index: number, fallback: OrdinalCase): OrdinalCase {
  const w = previousWord(text, index);
  if (EN_TRIGGERS.has(w)) return "en";
  if (E_TRIGGERS.has(w)) return "e";
  return fallback;
}

function amount(n: string): string {
  // "1.250" (thousands separator) or plain digits
  return cardinalDe(num(n));
}

function money(intPart: string, frac: string | undefined, cur: string): string {
  const [main, subOne, subMany] = CURRENCY[cur];
  const i = num(intPart);
  let s = `${i === 1 ? "ein" : cardinalDe(i)} ${main}`;
  if (frac && frac !== "00" && frac !== "-" && frac !== "–") {
    const f = parseInt(frac.padEnd(2, "0"), 10);
    s += i === 0 ? "" : " ";
    if (i === 0) s = `${f === 1 ? "ein" : cardinalDe(f)} ${f === 1 ? subOne : subMany}`;
    else s += cardinalDe(f); // "fünf Euro neunundneunzig"
  }
  return s;
}

export function normalizeGerman(input: string): string {
  let t = input;

  // Typography first
  t = t
    .replace(/[\u00AD\u200B]/g, "")
    .replace(/[„“”]/g, '"')
    .replace(/[‚‘’]/g, "'")
    .replace(/[«»]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/(\w)\s*–\s*(\w)/g, "$1 – $2");

  for (const [re, rep] of ABBREVIATIONS) t = t.replace(re, rep);

  // URLs & e-mail addresses: read the readable part
  t = t.replace(/\bhttps?:\/\/(www\.)?([^\s/]+)[^\s]*/g, (_m, _w, host) => host.replace(/\./g, " Punkt "));
  t = t.replace(/\b([\w.+-]+)@([\w-]+)\.([a-z]{2,})\b/gi, (_m, u, d, tld) =>
    `${u.replace(/\./g, " Punkt ")} at ${d} Punkt ${tld}`);

  // Dates: 12.11.2026 / 12.11.26 / 12.11.
  t = t.replace(/\b(\d{1,2})\.\s?(\d{1,2})\.(\d{4}|\d{2})?(?!\d)/g, (m, d, mo, y, offset: number, full: string) => {
    const day = +d, month = +mo;
    if (day < 1 || day > 31 || month < 1 || month > 12) return m;
    const ending = ordinalEndingFor(full, offset, "er");
    let s = `${ordinalDe(day, ending)} ${MONTHS[month - 1]}`;
    if (y) s += " " + yearDe(y.length === 2 ? 2000 + +y : +y);
    return s;
  });

  // "3. Mai 2025", "am 1. April"
  t = t.replace(new RegExp(`\\b(\\d{1,2})\\.\\s?(${MONTH_RE})(\\s+(\\d{4}))?`, "g"),
    (m, d, month: string, _ys, y, offset: number, full: string) => {
      const idx = MONTHS.findIndex((name) => name.toLowerCase().startsWith(month.replace(".", "").toLowerCase().slice(0, 3)));
      if (idx < 0) return m;
      const ending = ordinalEndingFor(full, offset, "er");
      return `${ordinalDe(+d, ending)} ${MONTHS[idx]}${y ? " " + yearDe(+y) : ""}`;
    });

  // Times: 14:30 Uhr, 9:05, 18 Uhr
  t = t.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s?(Uhr|h)\b/g, (_m, h, mi) =>
    `${cardinalBeforeNounDe(+h, true).replace(/^eine$/, "ein")} Uhr${+mi ? " " + cardinalDe(+mi) : ""}`);
  t = t.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, h, mi) =>
    `${cardinalDe(+h).replace(/^eins$/, "ein")} Uhr${+mi ? " " + cardinalDe(+mi) : ""}`);
  t = t.replace(/\b(\d{1,2})\s?Uhr\b/g, (_m, h) => `${+h === 1 ? "ein" : cardinalDe(+h)} Uhr`);

  // Money: 5,99 €  /  €5  /  1.200 EUR  /  5,- €
  t = t.replace(/(€|\$|£|¥)\s?(\d[\d.]*)(?:,(\d{1,2}|-|–))?/g, (_m, cur, i, f) => money(i, f, cur));
  t = t.replace(/\b(\d[\d.]*)(?:,(\d{1,2}|-|–))?\s?(€|EUR|USD|\$|£|GBP|CHF|¥)(?![A-Za-z])/g, (_m, i, f, cur) => money(i, f, cur));

  const unitKeys = Object.keys(UNITS).sort((a, b) => b.length - a.length)
    .map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");

  // Ranges: 10-20 → zehn bis zwanzig (also "10-20 km")
  t = t.replace(new RegExp(`\\b(\\d+)\\s?[-–]\\s?(\\d+)\\b(?:\\s?(${unitKeys})(?![A-Za-zÄÖÜäöüß²³]))?`, "g"),
    (_m, a, b, u?: string) => `${cardinalDe(+a)} bis ${cardinalDe(+b)}${u ? " " + UNITS[u][1] : ""}`);

  // Numbers with units: 5 km, 30 %, 1 kg
  t = t.replace(new RegExp(`(-?\\d[\\d.]*(?:,\\d+)?)\\s?(${unitKeys})(?![A-Za-zÄÖÜäöüß²³])`, "g"), (_m, n: string, u: string) => {
    const [one, many] = UNITS[u];
    const [i, f] = n.split(",");
    if (f) return `${decimalDe(i.replace(/\./g, ""), f)} ${many}`;
    const v = num(i);
    if (v === 1) return `${FEMININE.has(one.toLowerCase()) ? "eine" : "ein"} ${one}`;
    return `${cardinalDe(v)} ${many}`;
  });

  // Ordinals before nouns/lowercase words: "der 3. Platz", "im 20. Jahrhundert"
  t = t.replace(/\b(\d{1,4})\.(?=\s+(?:[a-zäöü]|[A-ZÄÖÜ][a-zäöüß]+))/g, (m, n, offset: number, full: string) => {
    const after = full.slice(offset + m.length).trimStart();
    const prev = previousWord(full, offset);
    // A capitalised word after "3." only counts as an ordinal if an article precedes it.
    if (/^[A-ZÄÖÜ]/.test(after) && !EN_TRIGGERS.has(prev) && !E_TRIGGERS.has(prev)) return m;
    return ordinalDe(+n, ordinalEndingFor(full, offset, "er"));
  });

  // Decimals: 3,14
  t = t.replace(/\b(\d+),(\d+)\b/g, (_m, i, f) => decimalDe(i, f));

  // Thousands separators: 1.000.000
  t = t.replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (m) => amount(m));

  // Years (standalone 4-digit numbers 1100–1999 read as years)
  t = t.replace(/\b(1[1-9]\d\d)\b/g, (_m, y) => yearDe(+y));

  // "1 Stunde" → "eine Stunde"
  t = t.replace(/\b1\s+([A-ZÄÖÜ][a-zäöüß]+)/g, (_m, noun: string) =>
    `${FEMININE.has(noun.toLowerCase()) ? "eine" : "ein"} ${noun}`);

  // Remaining integers
  t = t.replace(/\b\d+\b/g, (m) => (m.length > 1 && m.startsWith("0") ? m.split("").map((d) => cardinalDe(+d)).join(" ") : cardinalDe(+m)));

  // Symbols
  t = t
    .replace(/\s&\s/g, " und ")
    .replace(/§§\s?/g, "Paragrafen ")
    .replace(/§\s?/g, "Paragraf ")
    .replace(/\s\+\s/g, " plus ")
    .replace(/\s=\s/g, " gleich ")
    .replace(/\s[x×]\s/g, " mal ")
    .replace(/\bund\/oder\b/g, "und oder")
    .replace(/([a-zäöüß])\/([A-Za-zÄÖÜäöüß])/g, "$1 oder $2")
    .replace(/#(\w)/g, "Hashtag $1")
    .replace(/\s[-–—]\s/g, ", ")
    .replace(/\*/g, "");

  // Spell out acronyms such as "EU", "ARD", "PDF" (unless they are pronounced as words)
  // (skipped when the text is mostly written in capitals, i.e. shouting / headlines)
  const words = t.match(/\p{L}+/gu) ?? [];
  const capsRatio = words.filter((w) => w.length > 1 && w === w.toUpperCase()).length / Math.max(1, words.length);
  if (capsRatio < 0.4) {
    t = t.replace(/(?<!\p{L})\p{Lu}{2,5}(?!\p{L})/gu, (m) => {
      if (m === "OK") return "okay";
      if (SPOKEN_ACRONYMS.has(m)) return m.charAt(0) + m.slice(1).toLowerCase();
      return m.split("").map((c) => LETTER_NAMES[c] ?? c).join(" ");
    });
  }

  return t.replace(/\s+/g, " ").trim();
}
