import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeGerman } from "../src/tts/normalize-de.ts";
import { normalizeEnglish, ordinalEn } from "../src/tts/normalize-en.ts";
import { cardinalDe, ordinalDe, yearDe } from "../src/tts/numbers-de.ts";
import { segment, detectLanguage } from "../src/tts/segment.ts";

test("German cardinals", () => {
  assert.equal(cardinalDe(1), "eins");
  assert.equal(cardinalDe(21), "einundzwanzig");
  assert.equal(cardinalDe(101), "einhunderteins");
  assert.equal(cardinalDe(1999), "eintausendneunhundertneunundneunzig");
  assert.equal(cardinalDe(2026), "zweitausendsechsundzwanzig");
  assert.equal(cardinalDe(1_000_000), "eine Million");
  assert.equal(cardinalDe(3_500_000), "drei Millionen fünfhunderttausend");
});

test("German ordinals and years", () => {
  assert.equal(ordinalDe(1, "en"), "ersten");
  assert.equal(ordinalDe(3, "er"), "dritter");
  assert.equal(ordinalDe(7, "e"), "siebte");
  assert.equal(ordinalDe(20, "en"), "zwanzigsten");
  assert.equal(ordinalDe(12, "er"), "zwölfter");
  assert.equal(ordinalDe(101, "e"), "einhunderterste");
  assert.equal(yearDe(1989), "neunzehnhundertneunundachtzig");
});

test("German sentences", () => {
  const n = normalizeGerman;
  assert.equal(n("Am 3. Mai 2025 um 14:30 Uhr."), "Am dritten Mai zweitausendfünfundzwanzig um vierzehn Uhr dreißig.");
  assert.equal(n("Das kostet 5,99 €."), "Das kostet fünf Euro neunundneunzig.");
  assert.equal(n("z.B. 30 % mehr"), "zum Beispiel dreißig Prozent mehr");
  assert.equal(n("Es dauert 1 Stunde."), "Es dauert eine Stunde.");
  assert.equal(n("Heute ist der 12.11.2026"), "Heute ist der zwölfte November zweitausendsechsundzwanzig");
  assert.equal(n("Pi ist ca. 3,14."), "Pi ist circa drei Komma eins vier.");
  assert.equal(n("Die EU hat 27 Länder."), "Die e u hat siebenundzwanzig Länder.");
  assert.equal(n("Im 20. Jahrhundert"), "Im zwanzigsten Jahrhundert");
  assert.equal(n("1989 fiel die Mauer."), "neunzehnhundertneunundachtzig fiel die Mauer.");
  assert.equal(n("10-20 km"), "zehn bis zwanzig Kilometer");
  assert.equal(n("Er wurde 1. bei der WM."), "Er wurde erster bei der we emm.");
});

test("English", () => {
  assert.equal(ordinalEn(21), "twenty-first");
  assert.equal(ordinalEn(112), "one hundred and twelfth");
  assert.equal(normalizeEnglish("e.g. the 3rd item"), "for example, the third item");
  assert.equal(normalizeEnglish("It costs €5."), "It costs five euros.");
  assert.equal(normalizeEnglish("It costs 5 € today."), "It costs 5 euros today.");
  assert.equal(normalizeEnglish("Speed: 50 km/h"), "Speed: 50 kilometers per hour");
});

test("segmentation keeps abbreviations and ordinals together", () => {
  const de = segment("Am 3. Mai kam Dr. Müller, z. B. mit dem Zug. Danach ging er heim!\n\nNeuer Absatz.", { lang: "de" });
  assert.deepEqual(de.map((c) => c.text), ["Am 3. Mai kam Dr. Müller, z. B. mit dem Zug.", "Danach ging er heim!", "Neuer Absatz."]);
  assert.equal(de[1].paragraph, 0);
  assert.equal(de[2].paragraph, 1);
  const en = segment("Mr. Smith arrived at 3.30 p.m. today. He said hi.", { lang: "en" });
  assert.equal(en.length, 2);
  const doc = "Hello there. How are you?";
  const s = segment(doc, { lang: "en" });
  assert.equal(doc.slice(s[1].start, s[1].end), "How are you?");
});

test("language detection", () => {
  assert.equal(detectLanguage("Das ist ein schöner Tag und wir gehen nach draußen."), "de");
  assert.equal(detectLanguage("This is a beautiful day and we are going outside."), "en");
});
