# HomeHub

## Backend tests

Never run backend tests under `tsx`. It moves imports above the test setup, so tests can run against the real database in `packages/backend/data/db.sqlite`.

Compile first and run the CommonJS output:

```bash
cd packages/backend
node_modules/.bin/tsc
node --test $(find dist -name '*.test.js')
```

### Matter tests

The Matter tests (`dist/matter/*.test.js`) need mDNS. On a Mac, the sandbox blocks it, so they fail locally. Run the rest with `! -path '*matter*'` added to the `find` above, and the Matter tests in the backend dev image:

```bash
cd packages/backend
docker build -q --target dev -t hh-backend-dev .
docker run --rm -v "$PWD/src":/app/src -v "$PWD/test-fixtures":/app/test-fixtures hh-backend-dev \
  sh -c 'node_modules/.bin/tsc && node --test --test-concurrency=1 --test-timeout=150000 dist/matter/*.test.js'
```

## Before a release: replay real commands

Changes to how Chat or voice read commands (`packages/backend/src/nlp`, `family/page.ts`) are checked against what people really said, so nothing that worked breaks:

```bash
cd packages/backend
# 1. Export the last 60 days of commands from the HomeHub box (read-only; no passwords, keys or device settings).
scp scripts/replay-commands.js homehub@homehubrpi:/tmp/ && ssh homehub@homehubrpi \
  'docker cp /tmp/replay-commands.js homehub-backend-1:/tmp/ && docker exec homehub-backend-1 node /tmp/replay-commands.js export /data/db.sqlite 60' > /tmp/commands.json
# 2. Read them with the released build (a worktree at its tag, built) and with this one, then compare.
node scripts/replay-commands.js read /tmp/commands.json <released>/packages/backend/dist > old.jsonl
node scripts/replay-commands.js read /tmp/commands.json dist > new.jsonl
node scripts/replay-commands.js compare old.jsonl new.jsonl
```

"No longer understood" must be empty, and each "Read differently" checked. Delete the exported file afterwards: it holds what the family said.

Changes to what HomeHub *says* (replies, refusals, the message catalog in `docs/MESSAGE_CATALOG_PLAN.md`) are checked the same way, comparing the replies themselves, word for word, with every device a stand-in, no AI model and a frozen clock:

```bash
node scripts/replay-commands.js answers /tmp/commands.json <released>/packages/backend/dist > old-answers.jsonl
node scripts/replay-commands.js answers /tmp/commands.json dist > new-answers.jsonl
node scripts/replay-commands.js compare-answers old-answers.jsonl new-answers.jsonl
```

Every "Answered differently" must be a change you meant.

## Frontend tests

Plain logic with no Angular (such as `features/chat/chat-suggest.ts`) is tested with `*.spec.ts` files that Node runs directly: `npm run test:unit` in `packages/frontend`. Import with the `.ts` extension in those files.

## Before a release: practice price tags

Changes to the phone's price-tag reader (`features/shopping/price-reader.ts`, `price-tag-text.ts`) or to HomeHub Shopping's practice tags (`src/tryout/public/tags.html`) are checked by reading every tag as the phone would:

```bash
cd packages/frontend
npm run build:tryout && npm run check:tags
```

It must end with no WRONG lines.

## HomeHub Shopping's version

HomeHub Shopping (the GitHub Pages app) has its own version, `SHOPPING_VERSION` in `packages/frontend/src/app/demo/version.ts`, shown in its ⋯ More, feedback email and saved copies. In a release that changes it, raise it (patch for fixes, minor for something new) and push a `shopping-vX.Y.Z` tag beside HomeHub's `vX.Y.Z`. A saved copy from any version must open in every later one: when what a copy holds changes, add a file to `src/app/demo/saved-copies/` (never change or remove one); `saved-copies.spec.ts` opens each.

## Production start

Name the compose file explicitly:

```bash
docker compose -f docker-compose.yml up -d --build
```

A plain `docker compose up` also applies `docker-compose.override.yml`, which runs the development builds.

## Docs

- Languages are always listed Cantonese, then Mandarin, then Vietnamese (after English), in docs and on screen. Spanish, in HomeHub Shopping only for now, comes after Vietnamese (`docs/SPANISH_PLAN.md`).
- `docs/USER_GUIDE.md` starts with a Contents list of its `##` and `###` headings. Adding, renaming or removing a heading means updating it.
- Chat answers "how do I…?" from `docs/USER_GUIDE.md` (`packages/backend/src/nlp/help.ts`). After changing the guide, run `node scripts/build-guide.js` in `packages/backend` to rebuild `src/nlp/guide-sections.ts`; `help.test.ts` fails until you do.

## What HomeHub says, and device kinds

- **Words on screen** in the Shopping page (HomeHub's own parts too), Shop mode and the try-out (`app/demo`) go through `t('English', {…})`
  (`packages/frontend/src/app/shared/ui-lang.ts`), with Cantonese, Mandarin and Vietnamese in `src/app/ui-words/`;
  `ui-words.spec.ts` (`npm run test:unit`) fails until each has all three, and Spanish (`es`) in every part HomeHub Shopping shows
  (all but the Kitchen tab's).
- **Words:** a new reply or message goes in `packages/backend/src/messages/catalog/` (the file for its area), in all four
  languages, with its values declared, and is said with `say(id, lang, {…})` or `answered(id, {…})`. Don't
  write user-facing sentences inline. See `docs/MESSAGE_CATALOG_PLAN.md`.
- **What a voice speaker says on its own** (can't reach HomeHub, didn't understand, SOS, reminder answers) is in
  `messages/catalog/voice.ts`, listed in `messages/voice-messages.ts`. After changing one, run
  `node_modules/.bin/tsc && node scripts/build-voice-messages.js` in `packages/backend` to rebuild the bridge's copy;
  `voice-messages.test.ts` fails until you do.
- **Which language:** use `language/lang.ts` (`detectLang`, `chineseLang`). Don't add another rule for
  Cantonese or Mandarin.
- **Answer fields:** answers that say which message they are use `message: { id, params }`. `said: { lang }`
  already means the language an answer was said in.
- **Device kinds:** a new kind of device, or what voice may do with one, goes in
  `packages/backend/src/devices/kinds.ts`, not as a driver-name check in the code.
