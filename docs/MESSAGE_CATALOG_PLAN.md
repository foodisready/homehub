# Plan: one catalog for everything HomeHub says

Plan, 2026-12-05. **Stages 0 and 1 done (2026-12-05), not yet released:**
- The answer replay (`replay-commands.js answers` / `compare-answers`).
- `language/lang.ts`.
- `messages/catalog.ts` and `messages/say.ts`, used by switching, garage, camera, "off for a while" and
  confirmations.

Each showed the same 978 replies word for word. Waiting on the user: adopting `detectLang` for questions,
which changes 13 answers from Mandarin to Cantonese. Goal: every sentence HomeHub says, in Chat, by voice, through
Siri and in the app, comes from one catalog, in English, Cantonese, Mandarin and Vietnamese. How
devices behave (what a garage door may do by voice, what a paused camera is called) comes from one
table of device kinds. Code decides *what* happened; configuration decides *how it's said* and
*what's allowed*.

## Why

Today the words live where they're used:
- Four-language tables in 19 backend files.
- Reply tables in five voice-bridge files.
- Ten app files.

The same sentence is often written two or three times. The garage refusal had three copies: one
was missed, so "open the garage" answered 我可以幫你閂 ("I can close it") with no button
(2026-12-05). At least five functions guess a message's language: `questionLang`, `replyLang`,
`doorLang`, state-question's `languageOf`, and the voice bridge's own. Some answers are written in
English and then translated by matching their text (`response === DOOR_OPEN_REFUSED` →
`say.doorOpen`), so changing a word in one breaks the other silently.

## Design

### 1. The catalog: one entry per thing said

```json
"door.open.tap": {
  "en":  "For safety, I won't open a garage door from words alone. Tap the button below to open it, or use its tile on the dashboard.",
  "yue": "為咗安全，我唔會淨係聽講就開車房門。㩒下面個掣就開到，或者用主頁上面個掣。",
  "zh":  "为了安全，我不会只凭一句话就打开车库门。点下面的按钮就能打开，或者用主页上的按钮。",
  "vi":  "Vì an toàn, tôi không mở cửa ga-ra chỉ từ lời nói. Bấm nút bên dưới để mở, hoặc dùng nút của nó trên trang chủ.",
  "safety": true
},
"power.kept_off": {
  "en":  "Turned off {devices} for {minutes:duration}. Motion and schedules won't turn {devices:them} on before {until:time}.",
  "yue": "熄咗{devices}，{minutes:duration}內感應器同時間表都唔會再開。",
  ...
}
```

- **JSON files by area** (`devices`, `garage`, `music`, `reminders`, `vacuum`…) in
  `packages/backend/src/messages/`. Plain data, so the backend, the voice bridge and the app all read
  the same thing.
- **Placeholders with formats:** `{devices}` is a list, joined as the language joins one ("A, B and
  C", 「A、B同C」, "A, B và C"). `{minutes:duration}` is said as people say it: 半個鐘, 30分鐘,
  nửa tiếng, "half an hour". `{until:time}` uses the home's time zone. `{devices:them}` is "it" or
  "them". Grammar lives in one formatter per language, not in each sentence's code.
- **Spoken variants** where a voice can't read something written: a Cantonese voice can't say English
  device names, so an entry can carry an `aloud` form ("2個警報感應器" instead of the names), as the
  battery answer does today by hand.
- **Style variants** (plain, friendly, funny) for the replies people choose today in Settings
  (`replies.ts`), which become catalog entries too.
- **Typed in code:** a build step generates the list of ids and each one's placeholders, so
  `say('door.open.tap', lang)` with a wrong id or a missing `{device}` fails to compile.
- **Checked by tests:** every entry has all four languages, the same placeholders in each, no stray
  braces, and every id is used. Adding a language means filling in one column, and the tests list
  what's missing.

### 2. Answers carry what was said, not finished text

Handlers return `{ say: { id: 'door.open.tap', params: { devices } }, lang }`. The text is made once,
at the edge, for where it's going:
- **Chat:** written.
- **The voice speaker:** spoken, using the `aloud` form.
- **Siri:** spoken.

This ends translating English answers by matching their text, and the language is decided once.

### 3. One language module

`detectLang(text, hint)` replaces the five guessers: the backend uses it, the app's copy is
generated from it, and the bridge reads the same rules. Buttons and tags arrive in the app already
in the conversation's language, so `door-words.ts` and the app's word tables go away.

### 4. Device kinds: behaviour as configuration

`devices/kinds.json`: each kind (light, plug, garage door, camera, speaker, robot vacuum, thermostat,
TV) with:
- **how it's matched** (driver type);
- **its verbs** (on = open / resume / start / play; off = close / pause / send home), which give the
  replies and the green tags their words;
- **what Chat, voice and Siri may do with each action**: `allow`, `ask` (a "Should I…?"), `tap`
  (offer a button in the app, refuse elsewhere) or `refuse`. A garage door is `on: tap, off: allow`.
  A camera is `off: refuse, unless a scene allows it`;
- **its timer choices** and whether it takes "off for a while".

The scattered checks (`isGarageDoor`, `isCamera`, `isVacuum`, `assistantMaySwitch`, the offer rules,
`kindTag`, the app's timer lists) all read this one table. A new kind of device is a new entry, not
edits in a dozen places. Hard safety rules stay in code, such as a water valve protected by its name
even if nobody marked it. The table can make a kind stricter, never looser than those rules.

### 5. Changing the words (later)

**Settings → Words HomeHub says:**
- Search any sentence, edit it per language, and reset it to the default.
- Edits are checked like reply templates are today: the placeholders must stay.
- Saved edits override the defaults and reach the voice bridge with its config.
- Entries marked `safety` (the garage, the alarm, SOS) can't be edited, so they can't be made to
  say something misleading.

### 6. The voice bridge

- **Gets the catalog with its config** (`/internal/voice/config`, versioned like names), so it says
  exactly what HomeHub says, including edits made in Settings.
- **Keeps a bundled copy** as a fallback while HomeHub is unreachable. That copy is generated at
  build time, with a test that fails when it's out of date, as `guide-sections.ts` does for the guide.
- **Its own reply tables go away:** `cantonese.py`, `mandarin.py` and `vietnamese.py`'s `reply()`,
  `ask.py` and `sos.py`.

## Safety net: answer replay

`scripts/replay-commands.js` today compares how commands are *read*. A new `answers` mode runs the
last 60 days of real commands through the whole answering path, old build and new, with stubbed
devices and a frozen clock, and compares the *replies*, word for word, per language. Every stage
must show no differences except the intended ones, listed in the release.

## Stages

Each stage is its own release, checked with the answer replay.

| Stage | What | Size | Risk |
|---|---|---|---|
| 0 | Answer replay harness; one language module | ½ day | Low: nothing users see |
| 1 | Catalog, formatters, typed ids, tests; structured answers; move device on/off, garage, camera, "off for a while" and refusals; drop text-matching translation | 1–2 days | Medium: the most used replies. The replay must show no change |
| 2 | Device kinds table; policies read from it; the app gets kinds and words from HomeHub | 1 day | Medium: who may do what. Tests per kind and action |
| 3 | Move the rest: music, intercom, thermostat, questions, reminders, check-ins, SOS, vacuum, setup, command list, help answers | 2 days | Low to medium, module by module |
| 4 | Voice bridge reads the catalog; its reply tables go | 1 day | Medium: what the speaker says. Bundled fallback |
| 5 | Settings editor and overrides, folding in today's reply templates | 1–2 days | Low |

Not moved: the vocabulary for naming rooms and things in each language (`nickname-suggest.ts`). It's
a dictionary, not things HomeHub says. It can become its own data file later.

## Open decisions

1. Catalog format: JSON (proposed; the bridge and the app read it as is) or YAML (easier to edit by
   hand; needs a build step).
2. Which messages count as `safety` and can't be edited?
3. Should Settings let a household add a language later (a fifth column), or keep to the four?
