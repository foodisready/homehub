# Spanish

Asked for 2026-12-26: Spanish in HomeHub Shopping now, and a plan for HomeHub itself. Spanish comes after
the four languages HomeHub already speaks: English, Cantonese, Mandarin, Vietnamese, then Spanish.

The general method for any new language is in `MESSAGE_CATALOG_PLAN.md`, section 7 ("Onboarding another
language"): a language pack, the catalog column, command words, voice, the replay, then switching it on.
This file is the Spanish order of work and what each stage costs.

## Stage 0: HomeHub Shopping (built 2026-12-26)

HomeHub Shopping is the standalone shopping list on GitHub Pages (`demo/README.md`). It has Spanish beside
the other four:

- **Choosing it:** it's under 🌐 and on the welcome card. A phone set to Spanish starts in it, and so does a
  link with `?lang=es`.
- **The words:** each phrase it shows has an `es` beside `yue`, `zh` and `vi` in
  `packages/frontend/src/app/ui-words/`. `ui-words.spec.ts` fails on a gap in any part HomeHub Shopping
  shows. The Kitchen tab is exempt, as only HomeHub has it.
- **Dates:** they're written es-US. Money stays in dollars.
- **Listen and the practice tags:** 🔊 Listen uses a Spanish voice when the phone has one. The practice
  price tags page (`tags.html`) has Spanish too.
- **Aisles:** Spanish grocery names find their aisle (`family/aisle-words.ts`, shared with HomeHub): leche,
  pollo, aguacates, arroz, pan dulce…
- **Price tags and receipts:** the phone's tag reader reads English print. Spanish names come through
  without accents (it reads "jalapeno" for "jalapeño"). Bilingual tags at Latin American markets read in
  English.
- **Recipes:** the built-in recipes (HomeHub Shopping's Recipes tab, since 2026-12-26) are in English,
  Cantonese, Mandarin and Vietnamese only; in Spanish they show in English. A Spanish column for the 88
  cards (`family/recipes/batch-*.ts`) belongs with Stage 1, after the native-speaker review.
- **Not in HomeHub yet:** `SHOPPING_LANGS` (shared/ui-lang.ts) is HomeHub's `UI_LANGS` plus Spanish, so
  HomeHub's own Settings → Preferences doesn't offer it.

**The translation was written by Claude.** It should be read by a native speaker, ideally a Mexican or
Central American shopper in the US, before it's promoted to Spanish speakers.

## Stage 1: HomeHub's Shopping page in Spanish (small)

- **Offer it:** add `es` to `UI_LANGS`, and the backend's `users.ui_lang` check, so Settings → Preferences
  offers it. That makes `SHOPPING_LANGS` the same list.
- **The Kitchen tab's words:** about 60 phrases need `es`. The spec's Kitchen exemption then goes.
- **Words HomeHub sends:** dinner ideas and recipe names come in four languages from the backend, so they
  need Spanish or fall back to English. The same goes for reasons ("running low…") and errors.
- **Mostly reuse:** Stage 0's words carry over unchanged.

## Stage 2: what HomeHub says (medium)

- **A Spanish pack:** write `language/packs/es.ts` with `status: 'partial'`:
  - its list words ("A, B y C")
  - duration words with plurals (1 hora 30 minutos)
  - detection markers (¿ ¡ ñ, "por favor", "apaga", "luz")

  `language/packs.test.ts` already tells a Spanish pack from Vietnamese.
- **The catalog column:** about 840 messages in `messages/catalog/` get `es`. Missing ones fall back to
  English while the pack is partial.
- **Scored detection:** `detectLang` scores text against the languages a household has turned on (section 7),
  since á and é are shared by Vietnamese and Spanish. A household without Spanish is never answered in it.
- **Check:** run the answer replay. No other language's replies may change.

## Stage 3: commands in Spanish (large; rules first, Claude for the rest)

HomeHub reads commands with its own rules first, for speed, and asks Claude for the rest. That's how it
works today, and it lets Spanish start with very little:

- **Claude first:** Claude already understands Spanish, so with the pack and catalog in place, a Spanish
  command reaches Claude and is answered in Spanish.
- **Rules for the most-said commands,** added as data where the rules allow it:
  - lights and plugs on and off ("prende/apaga la luz de la cocina")
  - scenes
  - adding to the shopping list ("agrega leche a la lista")
  - timers and reminders
  - yes and no ("sí", "no")
- **How to choose them:** each command rule today is a per-language pattern spread over about 40 files in
  `nlp/`, so the rules follow what Spanish speakers actually say, taken from the command log. They're not
  translated all at once.
- **Check:** run the command replay after each batch.

## Stage 4: voice (medium)

- **Hearing it:** the voice bridge's recognition (Whisper) already hears Spanish.
- **Speaking it:** a Spanish voice for the bridge (a Piper `es_MX` voice).
- **What the speaker says on its own:** add Spanish to `messages/catalog/voice.ts`, then rebuild the bridge's
  copy (`build-voice-messages.js`).
- **A wake word:** "Oye Chispa" exists. A HomeHub-trained one can follow, as with Bạn hiền ơi.
- **Switching it on:** Settings → Voice control gets Spanish.

## Stage 5: the rest of HomeHub's screens (separate project)

- **Today:** only the Shopping page is translated. Dashboard, Scenes, Settings and the others are in English
  for everyone, whatever their language.
- **Translating them** is the same work for Cantonese, Mandarin and Vietnamese as for Spanish (`t()` and
  `ui-words/`), so it should be planned for all of them together, not as part of Spanish.

## Before going live

- **People:** a Spanish-speaking household that uses it for 2–3 weeks, as criterion 1 of the 1.0 readiness
  asks for the other languages.
- **Review:** a native speaker reads the screens and the catalog.
- **Promotion:** Spanish flyers or posts for HomeHub Shopping (`?lang=es`) only after the review.
