// English text normalisation. Kokoro already expands money, years and times;
// this layer adds what it misses so the narration sounds natural.

const ORD_SMALL = [
  "zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
  "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth",
  "seventeenth", "eighteenth", "nineteenth",
];
const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const TENS_ORD = ["", "", "twentieth", "thirtieth", "fortieth", "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth"];

export function cardinalEn(n: number): string {
  if (n < 0) return "minus " + cardinalEn(-n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " and " + cardinalEn(n % 100) : "");
  const scales: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
  for (const [v, name] of scales) {
    if (n >= v) {
      const rest = n % v;
      return `${cardinalEn(Math.floor(n / v))} ${name}${rest ? (rest < 100 ? " and " : " ") + cardinalEn(rest) : ""}`;
    }
  }
  return String(n);
}

export function ordinalEn(n: number): string {
  if (n < 20) return ORD_SMALL[n];
  if (n < 100) return n % 10 ? `${TENS[Math.floor(n / 10)]}-${ORD_SMALL[n % 10]}` : TENS_ORD[n / 10];
  const card = cardinalEn(n);
  const rest = n % 100;
  if (rest === 0) return card + "th";
  const head = card.slice(0, card.length - cardinalEn(rest).length);
  return head + ordinalEn(rest);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const ABBREVIATIONS: [RegExp, string][] = [
  [/\be\.\s?g\.,?/gi, "for example,"],
  [/\bi\.\s?e\.,?/gi, "that is,"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\betc\.(?=\s+[a-z])/g, "et cetera"],
  [/\betc\./g, "et cetera."],
  [/\bapprox\./gi, "approximately"],
  [/\bno\.(?=\s?\d)/gi, "number"],
  [/\bSt\.(?=\s[A-Z])/g, "Saint"],
  [/\bAve\./g, "Avenue"],
  [/\bProf\./g, "Professor"],
  [/\bJr\./g, "Junior"],
  [/\bSr\./g, "Senior"],
  [/\bDept\./g, "Department"],
  [/\bfig\./gi, "figure"],
  [/\bch\.(?=\s?\d)/gi, "chapter"],
  [/\bp\.(?=\s?\d)/g, "page"],
  [/\bpp\.(?=\s?\d)/g, "pages"],
  [/\bw\/o\b/gi, "without"],
  [/\bw\/(?=\s)/gi, "with"],
];

const UNITS: Record<string, [string, string]> = {
  "km/h": ["kilometer per hour", "kilometers per hour"], mph: ["mile per hour", "miles per hour"],
  km: ["kilometer", "kilometers"], cm: ["centimeter", "centimeters"], mm: ["millimeter", "millimeters"],
  kg: ["kilogram", "kilograms"], mg: ["milligram", "milligrams"], lb: ["pound", "pounds"], lbs: ["pound", "pounds"],
  ml: ["milliliter", "milliliters"], ft: ["foot", "feet"], mi: ["mile", "miles"],
  "°C": ["degree Celsius", "degrees Celsius"], "°F": ["degree Fahrenheit", "degrees Fahrenheit"], "°": ["degree", "degrees"],
  "%": ["percent", "percent"], GB: ["gigabyte", "gigabytes"], MB: ["megabyte", "megabytes"],
  TB: ["terabyte", "terabytes"], kWh: ["kilowatt hour", "kilowatt hours"], GHz: ["gigahertz", "gigahertz"],
  hrs: ["hour", "hours"], hr: ["hour", "hours"], min: ["minute", "minutes"], sec: ["second", "seconds"], ms: ["millisecond", "milliseconds"],
};

export function normalizeEnglish(input: string): string {
  let t = input
    .replace(/[\u00AD\u200B]/g, "")
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ");

  for (const [re, rep] of ABBREVIATIONS) t = t.replace(re, rep);

  t = t.replace(/\bhttps?:\/\/(www\.)?([^\s/]+)[^\s]*/g, (_m, _w, host: string) => host.replace(/\./g, " dot "));
  t = t.replace(/\b([\w.+-]+)@([\w-]+)\.([a-z]{2,})\b/gi, (_m, u: string, d, tld) => `${u.replace(/\./g, " dot ")} at ${d} dot ${tld}`);

  // ISO dates 2026-11-12 → November twelfth, 2026 (year left for Kokoro)
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) =>
    +mo >= 1 && +mo <= 12 ? `${MONTHS[+mo - 1]} ${ordinalEn(+d)}, ${y}` : m);
  // "March 3" / "3 March" → ordinal
  const month = `(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\\.?`;
  t = t.replace(new RegExp(`\\b${month}\\s(\\d{1,2})(st|nd|rd|th)?\\b`, "g"), (_m, mo, d) => `${mo} ${ordinalEn(+d)}`);
  t = t.replace(new RegExp(`\\b(\\d{1,2})(st|nd|rd|th)?\\s(?:of\\s)?${month}`, "g"), (_m, d, _s, mo) => `the ${ordinalEn(+d)} of ${mo}`);

  // Ordinals 1st, 22nd, 103rd
  t = t.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_m, n) => ordinalEn(+n));

  // Euro amounts (Kokoro handles $ and £)
  t = t.replace(/€\s?(\d[\d,]*)(?:\.(\d{2}))?/g, (_m, i: string, c) => {
    const v = +i.replace(/,/g, "");
    return `${cardinalEn(v)} euro${v === 1 ? "" : "s"}${c && +c ? ` and ${cardinalEn(+c)} cent${+c === 1 ? "" : "s"}` : ""}`;
  });
  t = t.replace(/(\d[\d,]*(?:\.\d+)?)\s?(?:€|EUR\b)/g, (_m, n) => `${n} euros`);

  // Ranges 10-20 → 10 to 20
  t = t.replace(/\b(\d+)\s?[-–]\s?(\d+)\b(?!-)/g, "$1 to $2");

  // Units
  const unitKeys = Object.keys(UNITS).sort((a, b) => b.length - a.length)
    .map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");
  t = t.replace(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s?(${unitKeys})(?![A-Za-z])`, "g"), (_m, n: string, u: string) =>
    `${n} ${n === "1" ? UNITS[u][0] : UNITS[u][1]}`);

  t = t
    .replace(/\s&\s/g, " and ")
    .replace(/\s\+\s/g, " plus ")
    .replace(/\s=\s/g, " equals ")
    .replace(/#(\w)/g, "hashtag $1")
    .replace(/\s[-–—]\s/g, ", ")
    .replace(/\*/g, "");

  return t.replace(/\s+/g, " ").trim();
}
