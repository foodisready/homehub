# Return windows and warranties from receipts

Plan, 2026-12-31. Step 1 built 2026-12-31 in HomeHub Shopping (`returns-logic.ts`, `returns-card.component.ts`): the question is asked on Spending, at the top under Trip saved, rather than inside the Trip saved card, and the List's line shows from 2 days left. Step 2 (Ask's two questions) built 2026-12-31. Steps 3–4 not built. The reason for it is in homehub-business/docs/HOUSEHOLD_APPS.md.

## The idea

HomeHub Shopping already reads receipts on the phone (`receipt-ocr.ts`, `receipt-text.ts`) and imports Amazon
orders, and each trip keeps its store, day and items. From that, it can also remember:

- **"You can still return it"**: things bought recently that could go back, with the last day, said before that
  day passes.
- **Warranties**: for the few things worth it (a TV, a vacuum, a kettle), when the warranty runs out, with the
  receipt photo kept as proof.

No extra photo or typing for returns. The receipt the family already scans does it. A chat with Gemini can't
remember this for them, and missing a return window or losing a receipt costs real money.

In HomeHub Shopping (the Pages app) first, then HomeHub, sharing the logic in `shopping-logic.ts`.

## Returns

**Which purchases count.** Groceries are rarely returned, so not food. A line counts when it's in Household,
Personal care or Other (the existing `Category`) and costs $15 or more, or when the whole trip is an online order
(`kind: 'online'`, such as Amazon). Dining trips never count.

**How long the window is.** Shops' policies differ and change, so HomeHub doesn't build in a list it would have
to keep correct. The first time a shop's receipt has something that counts, the Trip saved card asks once:
"How long does Target give for returns?" with **14 days**, **30 days**, **90 days** and **Don't track**. The
answer is remembered for that shop (by its name, as aisles are), and changeable in the shop's settings. Amazon
orders start at 30 days, changeable the same way.

**Where it shows.**
- A **Can still return** card, at the top of Spending, only while something's in its window: each item, its
  shop, its price and "until Fri, Jan 29". Most urgent first.
- Under 3 days left, it also shows on the List tab when the app opens: "Return by tomorrow: lamp, Target $34.99".
- Each item has **Returned** (takes it off; the trip's total and the spending lower by its price) and
  **Keeping it** (takes it off and says nothing more).
- Ask (the local chat): "what can I still return?" and "when do I have to return the lamp?".

**Reminders.** A Pages app can't send notifications without a server. The card shows when the app is opened, and
each item has **Add to calendar**: an .ics file with an alert the day before, so the phone's own calendar
reminds. HomeHub, which has a server, sends a push the day before instead.

## Warranties

**Opt in per item.** On any trip line: **Keep the warranty**, with **1 year** (the usual), **2 years**,
**3 years** or a date. Nothing is assumed: most things bought don't need it.

**The receipt photo is kept** for those items only, on the phone (IndexedDB, as `tag-photos.ts` keeps price
photos), because a warranty claim needs the receipt. Removing the warranty removes the photo. The saved copy
includes it, so a new phone keeps it.

**Where it shows.** A **Warranties** list in Spending's menu: item, shop, bought on, until. Under 30 days left,
it moves to the top with "Ends soon". **Add to calendar** as for returns.

## Words and languages

Every new line through `t()` in Cantonese, Mandarin, Vietnamese and Spanish (`ui-words/`). The guide's Shopping
section, HomeHub Shopping's how-it-works and the tour's tips get a line each.

## Order of building

1. Returns in HomeHub Shopping: the shop's window question, the card, Returned and Keeping it, Add to calendar.
2. Ask's two questions.
3. Warranties with the kept photo.
4. HomeHub: the same from its own receipts (`family/receipts.ts`) and a push the day before.

## Checks before release

- Walked in a phone-sized browser: a receipt with a $34.99 lamp and groceries, the question asked once for that
  shop, the card, Returned lowering the total, a second receipt from the same shop not asking again.
- Unit tests for which lines count, the date (the window counted from the trip's day, in home time), and the
  card's order.
- Normal-size layout unchanged elsewhere; checked with iPhone large text, as Shop mode was in v0.10.32.
