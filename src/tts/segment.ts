// Splits a document into narration chunks (sentences) while keeping the exact
// character offsets, so the UI can highlight what is being spoken.

export type Lang = "en" | "de";

export interface Chunk {
  index: number;
  text: string;
  start: number;
  end: number;
  paragraph: number;
  /** pause after this chunk in ms (longer after paragraphs) */
  pauseAfter: number;
  lang: Lang;
}

const ABBREV_DE = new Set([
  "z", "b", "u", "a", "d", "h", "usw", "bzw", "ca", "evtl", "ggf", "inkl", "exkl", "zzgl", "vgl", "sog",
  "bspw", "nr", "str", "dr", "prof", "hr", "fr", "abs", "abb", "kap", "tel", "mio", "mrd", "tsd", "jh",
  "jhd", "bzgl", "etc", "max", "min", "chr", "gem", "ggü", "s", "o", "v", "m", "i", "e", "t", "n",
]);
const ABBREV_EN = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "vs", "etc", "e", "g", "i", "inc", "ltd", "co",
  "dept", "fig", "no", "p", "pp", "ch", "approx", "jan", "feb", "mar", "apr", "jun", "jul", "aug",
  "sep", "sept", "oct", "nov", "dec", "ave", "gen", "col", "lt", "sgt", "capt", "gov", "sen", "rep",
]);
const MONTH_WORD = /^(Jan|Feb|Mär|Mar|Apr|Mai|May|Jun|Jul|Aug|Sep|Okt|Oct|Nov|Dez|Dec)/;

const STOP_DE = ["der", "die", "und", "ist", "nicht", "ich", "sie", "das", "ein", "eine", "zu", "mit", "auf", "für", "sich", "dem", "den", "auch", "wir", "es", "von", "wie", "aber", "wenn", "noch", "nach", "bei", "oder", "über", "nur", "wird", "sind", "war", "hat", "kann", "dass", "einen", "diese"];
const STOP_EN = ["the", "and", "is", "not", "you", "that", "it", "of", "to", "in", "for", "with", "on", "this", "are", "was", "be", "have", "but", "they", "what", "from", "will", "would", "there", "their", "which", "about", "can", "if", "an", "as", "at", "by", "we", "or", "has"];

/** Very fast stop-word based language guess. Returns null when unsure. */
export function detectLanguage(text: string): Lang | null {
  const words = text.toLowerCase().match(/[a-zäöüß']+/g) ?? [];
  if (!words.length) return null;
  let de = 0, en = 0;
  const sde = new Set(STOP_DE), sen = new Set(STOP_EN);
  for (const w of words) {
    if (sde.has(w)) de++;
    if (sen.has(w)) en++;
  }
  de += (text.match(/[äöüßÄÖÜ]/g) ?? []).length * 0.5;
  if (de === en) return null;
  const total = de + en;
  if (total < 2) return null;
  return de > en ? "de" : "en";
}

function isSentenceEnd(text: string, i: number, lang: Lang): boolean {
  const ch = text[i];
  if (!".!?…".includes(ch)) return false;
  // consume closing quotes / brackets / repeated punctuation
  let j = i + 1;
  while (j < text.length && /[.!?…"'”’»)\]]/.test(text[j])) j++;
  if (j < text.length && !/\s/.test(text[j])) return false; // "3.14", "e.g.x"
  if (ch !== ".") return true;

  // Find the word before the dot
  let k = i - 1;
  while (k >= 0 && /[\p{L}\p{N}]/u.test(text[k])) k--;
  const word = text.slice(k + 1, i);
  const next = text.slice(j).trimStart();
  if (!next) return true;
  const abbrev = lang === "de" ? ABBREV_DE : ABBREV_EN;
  if (abbrev.has(word.toLowerCase()) && word.length <= 6) {
    // "usw." at the true end of a sentence is followed by a capital — still we
    // only split if a new sentence clearly starts AND the abbrev is a typical end word.
    if (/^(usw|etc|bzw|ca)$/i.test(word) && /^[A-ZÄÖÜ"„]/.test(next)) return true;
    return false;
  }
  // Single capital initial ("J. K. Rowling")
  if (/^\p{Lu}$/u.test(word)) return false;
  // German ordinals: "am 3. Mai", "der 2. Weltkrieg", "im 20. Jahrhundert"
  if (/^\d{1,4}$/.test(word)) {
    if (MONTH_WORD.test(next)) return false;
    if (/^[a-zäöü]/.test(next)) return false;
    if (lang === "de") {
      const before = text.slice(Math.max(0, k - 12), k + 1).toLowerCase();
      if (/\b(am|im|vom|zum|beim|der|die|das|dem|den|des|seit|bis|ab)\s*$/.test(before)) return false;
    }
  }
  // Lower-case continuation means it wasn't a sentence end
  if (/^[a-zäöü]/.test(next)) return false;
  return true;
}

const MAX_CHUNK = 260;

/** Split overly long sentences at natural pauses so the voice keeps good prosody. */
function splitLong(text: string, start: number): { text: string; start: number }[] {
  if (text.length <= MAX_CHUNK) return [{ text, start }];
  const breakers = [/[;:]\s/g, /,\s/g, /\s[–—-]\s/g, /\s(und|oder|aber|denn|weil|and|but|or|because|which|while)\s/g, /\s/g];
  for (const re of breakers) {
    const candidates: number[] = [];
    for (const m of text.matchAll(re)) candidates.push(m.index! + (m[0].startsWith(" ") && m[0].length > 2 ? 0 : m[0].length - 1));
    const target = text.length / 2;
    const good = candidates.filter((c) => c > 40 && c < text.length - 40);
    if (!good.length) continue;
    const cut = good.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    const left = text.slice(0, cut + 1).trimEnd();
    const rightRaw = text.slice(cut + 1);
    const lead = rightRaw.length - rightRaw.trimStart().length;
    return [...splitLong(left, start), ...splitLong(rightRaw.trimStart(), start + cut + 1 + lead)];
  }
  return [{ text, start }];
}

export interface SegmentOptions {
  lang: Lang | "auto";
  /** narrate paragraphs in their own detected language */
  perParagraphLanguage?: boolean;
}

export function segment(doc: string, opts: SegmentOptions): Chunk[] {
  const docLang: Lang = opts.lang === "auto" ? detectLanguage(doc) ?? "en" : opts.lang;
  const chunks: Chunk[] = [];
  const paraRe = /[^\n]+(?:\n(?!\s*\n)[^\n]+)*/g; // paragraphs separated by blank lines; single newlines kept
  let paragraph = 0;
  for (const pm of doc.matchAll(paraRe)) {
    const para = pm[0];
    const pStart = pm.index!;
    if (!para.trim()) continue;
    let lang = docLang;
    if (opts.perParagraphLanguage && para.length > 30) lang = detectLanguage(para) ?? docLang;

    const push = (raw: string, at: number) => {
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
      for (const part of splitLong(text, at + lead)) {
        const last = part.text.at(-1) ?? "";
        const pause = /[?!]/.test(last) ? 380 : /[.…]/.test(last) ? 320 : /[,;:]/.test(last) ? 160 : 260;
        chunks.push({
          index: chunks.length, text: part.text, start: part.start, end: part.start + part.text.length,
          paragraph, pauseAfter: pause, lang,
        });
      }
    };

    // A single newline inside a paragraph (e.g. headings, verse) acts as a soft sentence break
    const lines = [...para.matchAll(/[^\n]+/g)];
    for (const lm of lines) {
      const line = lm[0];
      const lStart = pStart + lm.index!;
      let s = 0;
      for (let i = 0; i < line.length; i++) {
        if (isSentenceEnd(line, i, lang)) {
          let e = i + 1;
          while (e < line.length && /[.!?…"'”’»)\]]/.test(line[e])) e++;
          push(line.slice(s, e), lStart + s);
          s = e;
          i = e - 1;
        }
      }
      push(line.slice(s), lStart + s);
    }
    if (chunks.length) chunks[chunks.length - 1].pauseAfter = 650;
    paragraph++;
  }
  return chunks;
}
