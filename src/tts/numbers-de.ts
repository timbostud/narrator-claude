// German number → words. Covers cardinals, ordinals (with case endings),
// years, decimals and the "ein / eine / eins" distinction.

const ONES = [
  "null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun",
  "zehn", "elf", "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn",
  "achtzehn", "neunzehn",
];
const TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];

/** 0–99, "eins" form at the end (101 → hunderteins). */
function under100(n: number, compound: boolean): string {
  if (n < 20) return n === 1 && compound ? "ein" : ONES[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (u === 0) return TENS[t];
  return (u === 1 ? "ein" : ONES[u]) + "und" + TENS[t];
}

/** 0–999. `compound` = a larger unit follows (→ "ein" instead of "eins"). */
function under1000(n: number, compound: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  let s = "";
  if (h > 0) s += (h === 1 ? "ein" : ONES[h]) + "hundert";
  if (r > 0) s += under100(r, compound);
  else if (h === 0) s += compound ? "" : "null";
  return s;
}

/** Cardinal number as it is spoken on its own ("eins", "einundzwanzig", "eine Million"). */
export function cardinalDe(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return "minus " + cardinalDe(-n);
  n = Math.floor(n);
  if (n === 0) return "null";
  const parts: string[] = [];
  const big: [number, string, string][] = [
    [1e12, "Billion", "Billionen"],
    [1e9, "Milliarde", "Milliarden"],
    [1e6, "Million", "Millionen"],
  ];
  let rest = n;
  for (const [value, one, many] of big) {
    if (rest >= value) {
      const q = Math.floor(rest / value);
      rest = rest % value;
      parts.push(q === 1 ? `eine ${one}` : `${cardinalDe(q)} ${many}`);
    }
  }
  let tail = "";
  if (rest >= 1000) {
    const q = Math.floor(rest / 1000);
    rest = rest % 1000;
    tail += under1000(q, true) + "tausend";
  }
  if (rest > 0) tail += under1000(rest, false);
  if (tail) parts.push(tail);
  return parts.join(" ");
}

/** Cardinal used directly before a noun: 1 → "ein"/"eine" depending on gender hint. */
export function cardinalBeforeNounDe(n: number, feminine: boolean): string {
  if (n === 1) return feminine ? "eine" : "ein";
  const s = cardinalDe(n);
  return s.endsWith("eins") ? s.slice(0, -4) + "ein" : s;
}

/** Year reading: 1998 → neunzehnhundertachtundneunzig, 2026 → zweitausendsechsundzwanzig. */
export function yearDe(n: number): string {
  if (n >= 1100 && n < 2000) {
    const hi = Math.floor(n / 100);
    const lo = n % 100;
    return under100(hi, false) + "hundert" + (lo ? under100(lo, false) : "");
  }
  return cardinalDe(n);
}

export type OrdinalCase = "e" | "en" | "er" | "es" | "em";

/** Ordinal stem without ending: 1 → "erst", 3 → "dritt", 20 → "zwanzigst". */
const SMALL_ORDINAL: Record<number, string> = { 1: "erst", 3: "dritt", 7: "siebt", 8: "acht" };

function ordinalStem(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 1 && lastTwo < 20) {
    // 1–19 take "-t"; for 101, 1003 … only the last part changes (hunderterste).
    const small = SMALL_ORDINAL[lastTwo] ?? ONES[lastTwo] + "t";
    return n === lastTwo ? small : cardinalDe(n - lastTwo).replace(/ /g, "") + small;
  }
  return cardinalDe(n).replace(/ /g, "") + "st";
}

export function ordinalDe(n: number, ending: OrdinalCase = "e"): string {
  return ordinalStem(n) + ending;
}

/** Digits read one by one: "0815" → "null acht eins fünf". */
export function digitsDe(s: string): string {
  return s.split("").filter((c) => /\d/.test(c)).map((d) => ONES[+d]).join(" ");
}

/** "3,75" → "drei Komma sieben fünf". */
export function decimalDe(intPart: string, frac: string): string {
  return `${cardinalDe(parseInt(intPart, 10))} Komma ${digitsDe(frac)}`;
}
