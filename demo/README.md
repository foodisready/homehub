# HomeHub demo

A pretend kitchen that runs entirely in the browser, for showing what HomeHub does without a home to try it in:

- **Lights you can see.** Turn the ceiling lights, under-cabinet lights or island pendants on, off or dimmed, and the drawing of the kitchen lights up to match. Tap a light in the picture, or use the cards below it.
- **Chat in four languages.** “Dim the pendants to 30%”, “開吊燈十分鐘”, “关掉顶灯”, “bật đèn dưới tủ”. Replies come in the language spoken. Times work too: “for 10 minutes”, “in 15 minutes”, “dinner at 7 pm”.
- **Schedules.** A clock runs the day (fast, if you like) and the schedules fire as it passes them: breakfast, lights off at daylight, under-cabinet on at sunset, dinner, wind down, goodnight. Drag the timeline to jump to any time.
- **Motion.** “Someone walks in” turns on the under-cabinet lights when it's dark, then turns them off after five quiet minutes.
- **Energy.** Watts now and kWh so far today, from each light's wattage.

It is separate from the app. Nothing here is imported by `packages/`, and nothing in `packages/` is imported here. It has no build step and no dependencies, and it sends nothing anywhere. Reloading starts over.

## HomeHub Shopping (the shopping try-out)

`shopping/` on the site is **HomeHub Shopping** (called the shopping try-out until v0.10.24, and still `tryout` in the code): HomeHub's own Shopping page (the list, Shop mode, the cart with prices, Done shopping, Spending, Recipes and a simple Kitchen), built from `packages/frontend` with `npm run build:tryout` (`src/tryout/`, `src/app/demo/`). Its calls to HomeHub are answered in the browser (`demo-api.ts`, `demo-home.ts`) and kept in its storage; it guesses aisles with the backend's own words (`packages/backend/src/family/aisle-words.ts`). It keeps its data in IndexedDB (`demo-store.ts`), asks the browser to keep it, and its Spending page says what isn't in a saved copy (**Save a copy**, **⋯ More → Open a saved copy**). 📷 in Shop mode reads a price tag on the phone (Tesseract.js, under `ocr/`), and 📷 beside Add, or "Not on the list? Scan its price tag" in Shop mode, reads a tag's name and price to add something new, with how many (or how much by weight, from a scale's sticker) to put in the cart. **⋯ More → 🏷 Price tags to practice scanning** opens `shopping/tags.html` (`src/tryout/public/tags.html`): sixteen made-up shelf tags (one for each of the sample list's eleven things, in its order, and five not on it; per pound, sale beside the regular price, two for one price, a scale's sticker) to scan at home, with how to try it in all five languages. On screen it lists the things, and tapping one shows its tag alone, as large as the screen allows (‹ › for the next), as the reader mixes up several tags in one photo; printed, it's every tag on a sheet to cut out. HomeHub Shopping's welcome card and Shop mode (under "Not on the list? Scan its price tag") link to it too. Before a release that changes the reader (`price-reader.ts`, `price-tag-text.ts`) or the tags, `npm run build:tryout && npm run check:tags` in `packages/frontend` opens each tag as a visitor does and reads the whole screen with the phone's reader set the same way (`TAG_READER_PARAMS`), on a laptop and a tablet, from further off, and tilted and blurred; each tag's `data-expect` is what it must read. **Done shopping → Read the receipt** reads a receipt on the phone (PP-OCRv6 tiny models on onnxruntime-web, under `ocr/ppocr-v6-tiny/` and `ocr/ort-1.31.1/`, about 9 MB fetched the first time): the shop, day, items, tax and total, checked against each other. From the trips saved there it works out the price book (usual range, cheapest shop, "is it a good price?" in Shop mode) and **Running low?**, as HomeHub does from receipts. A link from **Send list** (`#add=…`) offers its items on opening. Its welcome card leads with what it's for, and **▶ Show me** runs a tour on the sample list (`tryout-tour.component.ts`), tapping the real page, each of its seven steps waiting for Next, with ‹ Back undoing what a step did; after the fifth trip of the visitor's own it says once what HomeHub at home adds. Nothing in it counts visits: the site's traffic workflow does. Its screens are in English, Cantonese, Mandarin, Vietnamese and Spanish (🌐 at the top; `src/app/shared/ui-lang.ts`, words in `src/app/ui-words/`), starting in the phone's language or a link's `?lang=`; the sample list's things are named in it too. Spanish is HomeHub Shopping's only for now (`SHOPPING_LANGS`; HomeHub's own app offers the other four), written by Claude and waiting for a native speaker's read; Spanish grocery names find their aisle. How HomeHub itself gets Spanish: `docs/SPANISH_PLAN.md`. `shopping-qr.svg` is its QR code, shown beside **Try it** on a computer and in the README; the try-out's ⋯ More and HomeHub's Shopping page show one too (`shared/share-qr.component.ts`). **Save a copy** writes a file that **Open a saved copy** puts back on any phone (with the Kitchen marks, running low's choices, moved things and the store's order) and HomeHub's Shopping page brings in with **Import a saved list** (trips it already has left out). A card offers to put it on the Home Screen from the second visit (iPhone steps, Android's install), and inside WeChat, Zalo and other apps' own browsers asks for Safari or Chrome instead (`tryout-keeping.ts` `homeTip`). After three trips not in a saved copy, or one unsaved for a week, its list offers **Save a copy** too. It also keeps the last 3 weekly **backups** on the phone (**⋯ More → Backups**), and makes one before anything replaces what's there. **Can still return** on Spending (`features/shopping/returns-logic.ts`, `returns-card.component.ts`) lists what bought recently could still go back, from each shop's return window asked once, with Returned, Keeping it and Add to calendar (.ics), and a line on the list when a last day is 2 days away. **💬 Ask** (beside the Shopping title, projected into the page's head; `src/app/demo/tryout-chat.component.ts`, loaded the first time it opens, about 28 kB) answers typed questions on the phone, with rules and no AI: spending, eating out, a thing's last and usual price, the cheapest shop, a good price, when it was last bought and whether it's gone up, the list (adding asks first, then `ShoppingStore` adds them through the page), the Kitchen tab and the freezer (`demo-kitchen.ts`) and what to cook (`demo-recipes.ts` `recipeList`, loaded only when asked), read in all five languages by `chat-read.ts` and answered from the trips by `chat-answer.ts`, written for HomeHub Shopping's own data so HomeHub's Chat (`packages/backend/src/family/purchases.ts`) is untouched; anything else is a short "how do I…?" (`chat-help.ts`). As one types, `suggestFor` offers up to four questions it answers that begin the same way (with the visitor's own things in them). Its questions to tap and to suggest are read back in each language by `chat.spec.ts`. **⋯ More → 💬 Send feedback** offers an email to HomeHub Shopping's feedback address (`FEEDBACK_EMAIL` in `tryout.component.ts`; the language and kind of phone are added at the end), or the public GitHub form in `.github/ISSUE_TEMPLATE/shopping-feedback.yml`. **📦 Import Amazon orders** on Spending reads Amazon's order history file in the browser and keeps the orders there, food and drink as groceries and the rest as online orders by shop (`features/shopping/amazon-orders.ts`). **Recipes** is HomeHub's built-in book of 88 dishes in English, Cantonese, Mandarin and Vietnamese, read from the backend's own files (`packages/backend/src/family/recipes/book.ts` and `batch-*.ts`, by `src/app/demo/demo-recipes.ts`, fetched the first time the tab opens, so the workflow also rebuilds when they change): search in any language, what's on the list, tap what's already at home, add the rest to the list in one tap, and cook step by step with timers. In Spanish the recipes show in English (their own row switches language). **Kitchen** is its own simple one (`features/shopping/phone-kitchen.component.ts`, answered by `src/app/demo/demo-kitchen.ts`): fresh food from the last two weeks' trips and the freezer, marked Used, Freezer, Thrown out or Take out (kept by the trip's day and the thing's name, so they survive Save a copy), feeding Recipes' "what you have" and Spending's thrown-out total; no announcements and no guess at how long things keep. It ends with what HomeHub's Kitchen tab does more, and the upgrade card after the fifth trip leads with that. Family recipes stay HomeHub's. Until the first trip of one's own, the list shows **How it works** in three steps (`features/shopping/how-it-works.component.ts`, with the ✓ Trip saved card that opens Spending after Done shopping); after that, one tip at a time under the list suggests what hasn't been used yet (`src/app/demo/tryout-tips.ts` picks it, tested by `tryout-tips.spec.ts`; `tryout-tip.component.ts` shows it; the Shopping page and Shop mode say what's used through `SHOPPING_USED`, kept in localStorage `homehub.tryout.used` and `homehub.tryout.tips`), never more than one new a day. Eating out is made known four ways: a line on the welcome card, a tip after two grocery trips with no meal out, Ask's how-to, and on Spending a line with **🍽 Add a meal out** (Done shopping as a meal out) until the first one is kept. Cheaper at…, the month in a sentence and before the holidays come from the Shopping page itself (`features/shopping/shopping-ideas.ts`), so they work here as in HomeHub. Unlike the kitchen, it's built from the app, so it changes with it: the workflow rebuilds it when `packages/frontend/src` changes.

Shared as a link (WhatsApp, WeChat, Facebook, iMessage), it shows a preview card: the `og:` tags in `packages/frontend/src/tryout/index.html` and the picture `src/tryout/public/og.png` (1200×630, in English for every language link, since previewers don't pick a language).

To try it locally: `npm run build:tryout` in `packages/frontend`, copy `dist/tryout/browser` to a `homehub/shopping/` folder, and serve the folder above `homehub/`.

## Run it

The page uses JavaScript modules, which browsers won't load from a `file://` address, so serve the folder:

```bash
cd demo
python3 -m http.server 8765
```

Then open http://localhost:8765.

## Test it

```bash
cd demo
node --test
```

The tests cover reading commands in each language, the replies, timers, schedules, energy and motion.

## Files

| File | What it is |
|---|---|
| `index.html`, `demo.css` | The page, in HomeHub's colors |
| `demo.js` | The clock, the lights, chat, schedules and activity |
| `scene.js` | The kitchen drawing, and how the lights are drawn on it |
| `home.js` | The pretend kitchen: lights, scenes, schedules, the sun, what a command does |
| `commands.js` | Reading a command in English, Cantonese, Mandarin or Vietnamese, and the replies |
| `demo.test.mjs` | Tests for `commands.js` and `home.js` |
| `videos/` | Short screen recordings of the real app with a made-up home, and their poster frames |

`commands.js` is a small stand-in for HomeHub's real command reader (`packages/backend/src/nlp`). It knows one room and three lights, so it is much simpler. Its reply wording follows HomeHub's.

## How the lighting works

The kitchen is drawn as it looks in daylight. A night-blue layer covers it, as strong as the hour is dark. Each light cuts holes in that layer, shaped like the light it throws (a scallop on the wall, a pool on the island), and adds a warm glow. Dimming a light makes its holes shallower. The window is always cut out, so the sky shows through. To use photos of a real room instead, keep this approach: one photo with the lights off, and one glow layer per light.

## Published on GitHub Pages

`.github/workflows/demo-pages.yml` runs the tests, builds the shopping try-out, and publishes the page files to https://foodisready.github.io/homehub/ (the try-out at `shopping/`) whenever `demo/`, `packages/frontend/src` or the aisle words change on `main`. It can also be run by hand from the Actions tab.
