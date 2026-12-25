# Online orders: Amazon and Temu beside groceries and eating out

Status: researched and planned 2026-12-24; step 1 built 12-24 (Import Amazon orders on Spending, in HomeHub and HomeHub Shopping), not yet released. Step 2 only if step 1 gets used.

The family's spending on **Shopping → Spending** already has groceries (from receipts, read line by line) and
eating out. This adds a third kind, **Online**, for orders from Amazon and Temu, so there is one place that shows
what the household bought, item by item.

It is **"what we bought, in one place"**, not a budget that matches the bank. HomeHub only knows what it's given
(receipts, an import, forwarded emails) and never sees card transactions, so it must not say "all your spending".
Budgeting apps that link the bank (Monarch, Copilot) already do that well.

## Why build it (research, 2026-12-24)

No survey asks for this directly. The signs are indirect but consistent:

- **People track food spending more.** 83% say the cost of living has them tracking spending more closely in 2026,
  with dining out among the most named categories (NerdWallet/Harris, May 2026). Households average about $133 a
  week on groceries and $72 eating out (Purdue Consumer Food Insights). About 16% of US adults use a budgeting app,
  34% of 25–34-year-olds (YouGov 2026); most use their bank or card app.
- **The big budgeting apps all built item-level Amazon, with no API.** A card statement says only "AMAZON $87.42",
  and people want to know what it was:
  - Monarch: a browser extension for Amazon (May 2025), then Target (Aug 2025); Amazon US in English only, one
    account; Walmart and Costco only "planned".
  - Copilot, Quicken and Origin: Amazon only, with limits (no older history, or about 3 months; US only).
  - YNAB: none built in; users add lineitem, a paid extension that matches Amazon and Target orders.
  - **Temu: no budgeting app supports it.**

What HomeHub would add that those apps don't: grocery receipts line by line (they see "H Mart $112"), eating out,
no bank login (nothing leaves the box), the family together, four languages, Chat answers ("how much did we spend
on Amazon this month?"), and Temu.

Sources: [YouGov](https://yougov.com/en-us/articles/54197-us-consumer-spending-and-budgeting-trends-in-2026),
[NerdWallet](https://www.nerdwallet.com/finance/studies/millennials-tracking-spending-survey),
[Purdue](https://ag.purdue.edu/news/2026/01/consumer-food-insights-survey-assesses-2025-grocery-spending.html),
[Monarch](https://www.monarch.com/blog/monarch-extension-and-more),
[Monarch Retail Sync help](https://help.monarch.com/hc/en-us/articles/36463599367188-Using-the-Retail-Sync-Extension),
[Copilot](https://help.copilot.money/en/articles/5569639-amazon-integration),
[Quicken](https://info.quicken.com/win/using-retail-purchase-categorization),
[Origin](https://support.useorigin.com/hc/en-us/articles/46434492320781),
[lineitem](https://addons.mozilla.org/sl/firefox/addon/lineitem/).

## What's ruled out

- **Signing in to Amazon or Temu** with the family's password, or reading their pages. Neither has an API for
  this; it breaks their terms and stops working with two-step sign-in or a new page layout.
- **Bank or card linking (Plaid).** Against local-first, and budgeting apps already do it.
- **HomeHub reading the family's own inbox.** It never gets a main email password (step 2 uses a separate inbox).

## Step 1: the Online kind and Amazon's order file

Small, low risk, no credentials. It also brings in years of history at once.

### Online, a third kind of trip

- A trip's kind is `groceries` or `dining` today (`TripKind`, `family/receipts.ts`). Add `online`, with the shop
  ("Amazon", "Temu") as its store.
- **Spending** shows Online as its own line under the total, like eating out, and its own total; groceries stay
  groceries, so a $40 phone case doesn't make the month's groceries look high.
- **Groceries bought online** (Amazon Fresh, pantry items) can be marked to count as groceries. By default an
  online order counts as Online.
- The month in a sentence (`monthSentence`, `features/shopping/shopping-ideas.ts`) adds "$120 online." beside
  eating out. Spending pace and cheaper at… stay groceries only.
- Online items don't go into price memory, running low or use soon: those are about food the household keeps.
- Chat: what-you-bought questions (`family/purchases.ts`) answer about online orders too ("how much on Amazon this
  month?", "when did we order the printer ink?"), with new messages in the catalog in all four languages.
- HomeHub Shopping (the try-out) gets the same kind, its words through `t()` in Cantonese, Mandarin and
  Vietnamese.

### Importing Amazon's file

- Amazon: Account → *Request your data* (Privacy Central) → *Your Orders*. Amazon emails a file within a few days;
  the old Order History Report was removed in March 2023.
- **Shopping → Spending → ⋯ → Import Amazon orders**: pick the file (or the zip). HomeHub reads it on the box, with
  rules, not Claude: one trip per order, with its day, items, prices, total and tax.
- **Before anything is saved**, a list shows what will be added by month, with the count and total, and orders
  already imported are left out (matched by Amazon's order number). Cancelled orders and refunds are taken off.
  Tap **Save**.
- Importing the same file again adds nothing. Each imported trip can be deleted like any trip.
- Only Amazon has such a file; Temu doesn't (step 2).

### Risks in step 1

- Existing data: none; only new trips.
- The file's columns change: the importer checks them first and says plainly when it can't read the file,
  saving nothing.
- Privacy: the file never leaves the box.

## Step 2 (only if step 1 is used): forwarded order emails

For Amazon and Temu, ongoing, with nothing to do after setup. About 2–3 times the work of step 1.

- A **separate inbox** only for this (such as a new Gmail address), which HomeHub reads with an app password. The
  family sets a filter in their own email that forwards Amazon and Temu order emails to it. HomeHub never sees
  their main inbox.
- **One order, many emails:** ordered, shipped, split shipments, delivered, cancelled, refunded, returned. Matched
  by order number so each order counts once, and cancellations and refunds come off.
- **Reading:** rules for the usual layouts first; Claude for the rest, as for receipts (rules first, AI fallback).
  An email is outside input: the reader may only pull out the order (items, prices, total, day) and can't do
  anything else, so an email can't instruct it.
- **Upkeep:** when Amazon or Temu change their emails, the rules may need a fix; Claude covers the gap meanwhile.
- New orders appear on Spending with a note ("From an email · Amazon, Dec 22") and can be changed or deleted.

## Decided (2026-12-24)

- **Groceries ordered online count as groceries.** Food and household groceries in an online order go to
  groceries; the rest of the order is Online.
- **One line per shop** on Spending (Amazon, Temu), not a single Online line.
- **Accounts:** this family uses one Amazon account. Others may have two (Amazon Household gives each adult their
  own login and orders), so each person's file can be imported; orders already in are left out by order number.
