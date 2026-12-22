# narrator-claude

A web app that reads text aloud in natural German and English. The voices run on
the device: they are downloaded once and then kept in the browser.

**Status:** work in progress. The speech engine works. The user interface does not
exist yet, so there is no `index.html` and `npm run build` will fail until it is added.

## What is here

| Path | Purpose |
| --- | --- |
| `src/tts/normalize-de.ts`, `numbers-de.ts` | Turns German numbers, dates, times, prices, units and abbreviations into spoken words |
| `src/tts/normalize-en.ts` | The same for English |
| `src/tts/segment.ts` | Splits text into sentences and guesses the language |
| `src/tts/piper.worker.ts` | German voice (Piper, Thorsten) |
| `src/tts/kokoro.worker.ts` | English voices (Kokoro-82M) |
| `src/tts/voices.ts` | List of voices and the client for the workers |
| `src/tts/player.ts` | Playback, sentence position and WAV export |
| `src/glass/` | Building blocks for the glass interface: springs, refraction, light |

## Run it

```bash
npm install
```

```bash
npm test
```

```bash
npm run dev
```

Then open `/test-voices.html` and call this in the browser console:

```js
await run("de-thorsten-high", "Am 3. Mai um 14:30 Uhr.")
```

## Planned

- Library, reader, player and settings, for desktop and Android portrait
- Glass surfaces with swipe gestures, and items that squeeze when pulled
- Installable, with offline support

## Third-party parts

The voices are open models made by others:
[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) and
[Piper / Thorsten](https://huggingface.co/rhasspy/piper-voices). German
pronunciation uses eSpeak NG, which is licensed under the GPL. Models and binaries
are downloaded at install or run time and are not part of this repository.
