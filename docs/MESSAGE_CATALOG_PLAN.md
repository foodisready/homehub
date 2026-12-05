# Plan: one catalog for everything HomeHub says

Plan, 2026-12-05.

**Done, each checked with the answer replay (2026-12-05):**
- **Stages 0 and 1** (released in v0.4.13, with no reply changed):
  - the answer replay;
  - `language/lang.ts`;
  - `messages/catalog/` and `say.ts`, used by switching, garage, camera, "off for a while" and
    confirmations.
- **Stage 2** (not yet released):
  - **Device kinds table** (`devices/kinds.ts`): protection, voice permissions, the Open button, Chat tags
    and tile timers all read it.
  - **Language packs** (`language/packs/`).
  - **One rule for Cantonese or Mandarin:** it replaced twelve copies. Ten replies change, all Cantonese
    now answered in Cantonese.
  - **The garage button's words** come from the catalog, in the message's language.

- **Stage 3** (not yet released): the remaining modules, with no reply changed (980 real commands
  compared word for word against v0.4.14). The catalog is now one file per area in `messages/catalog/`
  (power, doors, confirm, music, intercom, thermostat, vacuum, status, family, weather, states, setup,
  help, scenes): 455 messages, each in all four languages. Moved: music, intercom, thermostat, robot
  vacuum, batteries, doors and windows, coming home, SOS, reminders, time, date, weather and what to wear,
  device states and indoor temperatures, setup read-backs, the command list, help answers, scenes and
  Chat's fallbacks. Language names come from the packs.
  - **Left in code on purpose:** words used to *read* what people say (topic patterns, place words, the
    command list's example commands), how each language writes a clock time (`timeWords`, to move into
    the packs), and English instructions written for the AI model (tool notes, help instructions).
  - **Quirks kept in stage 3, fixed after it (v0.4.16):** "It was already gone." is said in the language
    asked; a schedule move is read back in full in each language (its time from the reminders' day and
    time words and `setup.sun.*`); several reminders use plural wording in Cantonese, Mandarin and
    Vietnamese.
  - **Spaces in Chinese:** `fill()` drops a template's own space between two Chinese characters, for
    languages whose pack has `script: 'han'`, so 喺 {room} 播緊 reads 喺廚房播緊 with a Chinese name and keeps
    its spaces for an English one. Spaces inside a value (a title) are kept.

- **Stage 4a** (not yet released): a command the voice bridge reads itself is sent with how it was heard
  (`spoken`), and HomeHub says the answer in the language heard from the catalog (`nlp/voice-words.ts`),
  as Chat does; the bridge says it as it is. Its own replies are only the fallback for an older HomeHub
  or an answer with no words in that language. Two catalog entries for speech: `scene.done` (搞掂，{scene}。)
  and `power.which.aloud` (a list of English names can't be read aloud).

- **Stage 4b** (not yet released): what the bridge says on its own (can't reach HomeHub, didn't understand,
  on or off?, which light?, the short 好，開咗, SOS, reminder and check-in answers, a question timed out)
  is in `messages/catalog/voice.ts`. The bridge has a copy built in (`homehub_voice/messages.json`, from
  `scripts/build-voice-messages.js`; `voice-messages.test.ts` fails while it's out of date) and fetches
  HomeHub's when `messagesVersion` in its config changes (`GET /internal/voice/messages`). `messages.py`
  fills the same templates. Its reply tables are gone: its fallback replies use the catalog's `power.*`,
  `scene.done` and `camera.pause.refused`, as HomeHub says them.
  - **Left:** `questions.py`'s Cantonese, Mandarin and Vietnamese time and weather wording, used only when
    HomeHub sends no words of its own (an older HomeHub): HomeHub answers those from the catalog.

- **Stage 5** (not yet released): **Settings → What HomeHub says** edits any message in any language
  (`routes/messages.ts`, `messages/overrides.ts`, kept in `settings` as `message_overrides`, apart from the
  catalog so Reset brings HomeHub's back). A change must fill: only the message's declared values, braces
  closed, known formats. `safety` messages can't be changed; English with a `moment` stays under Voice
  replies. `say()` uses the household's wording; tables of a sentence per language read it when used
  (`byLang`); the voice bridge gets it through `messagesVersion`.

**Next:**
- Stage 5: the Settings editor.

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

### 7. Onboarding another language (Spanish, and after it any other)

Asked for 2026-12-05: adding a language should be a routine, checklisted process, not code edits
scattered through HomeHub. Today the wording is one column, but two things are still code per language.

**Language packs:** `languages/<code>.ts`, one per language, holding all it needs as data:
- **Identity:** code (`es`), name in English and in itself ("Spanish", "Español"), and the voice
  bridge's recognition and voice models.
- **Grammar for the templates:**
  - the word and separator for lists ("A, B y C");
  - duration words with plurals (`1 hora 30 minutos`, `1 minuto`);
  - how clock times are written;
  - any it/them or is/are equivalents.
  `messages/say.ts` reads these instead of switching on the language.
- **Detection markers:** words, letters and punctuation that point to it (`¿ ¡ ñ`, "por favor", "luz",
  "apaga"). These are scored, not single letters (see below).
- **Yes and no words** for answers ("sí", "vale", "no"), and the words for "on", "off", "open" and
  "close", for command understanding.
- **Room and thing vocabulary** for name suggestions, from `nickname-suggest.ts`, as data.

**Scored detection:** `detectLang` scores text against the packs of the languages a household has
turned on, rather than testing one letter set. A single letter can't decide: á, é, í, ó, ú are
Vietnamese and Spanish. Words and combinations can: ơ, ư and đ only Vietnamese; ñ, ¿ and "el", "la"
only Spanish. A language that's off is never chosen. Ties fall back to the speaker's own label, then
English.

**Gaps are listed, not fatal:** a pack can be marked `partial`. Its missing catalog messages fall back to
English, and a test prints what's left to translate, so a language can go live in stages. The four
existing languages stay `complete`: their tests fail on any gap, as now.

**The onboarding checklist:**
1. **Write its pack:** copy `language/packs/vi.ts` to `language/packs/<code>.ts` and fill it in: name,
   `status: 'partial'`, list words, duration words with their plurals, and detection markers. Add it to
   `language/packs/index.ts`. `language/packs.test.ts` has a Spanish pack tried this way, told from
   Vietnamese though both write á and é.
2. **Translate the catalog column** (`messages/catalog/`). While the pack is `partial`, a missing message
   falls back to English. Marking it `complete` makes the tests fail on any gap.
3. Add command words: HomeHub's own rules where they're data, the AI for the rest.
4. Voice: a recognition model, a voice and a wake word (Oye Chispa exists for Spanish).
5. Run the answer replay and the language tests.
6. Turn it on in Settings → Voice control.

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
| 2 | Device kinds table; policies read from it; the app gets kinds and words from HomeHub. **Language packs** for the four languages, with `say.ts` and scored detection reading them, and the onboarding checklist | 1½–2 days | Medium: who may do what, and the language chosen for answers. Tests per kind and action; the answer replay |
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
