# Shopping smarts: price memory, running low, use soon

Status: products v0.4.37, price memory v0.4.38, running low v0.4.39, use soon v0.4.40; already got it and freeze it in time v0.4.41; tonight's dinner v0.4.42–43; dishes the family likes v0.5.0; spending pace built 2026-12-09 (shows once there are three whole months of trips). What you bought (questions over the saved trips, family/purchases.ts) built 2026-12-10. Month in a sentence, cheaper at… (for the whole list) and before the holidays built 2026-12-23, worked out on the phone from what the Shopping page already loads (`features/shopping/shopping-ideas.ts`), so HomeHub Shopping has them too; no backend change.

Three things HomeHub can do with the receipts and trips it already keeps:

1. **Price memory:** "How much was milk last time?", 上次牛奶幾錢？, "sữa lần trước bao nhiêu?" HomeHub
   answers with the price, the shop and the day. The list shows what it will roughly cost, and a receipt
   shows when something costs more than usual.
2. **Running low:** "You buy rice about every 3 weeks; it's been 22 days." The list offers it, and one tap
   adds it.
3. **Use soon:** "Tofu, bought Monday: use it today." A short list of fresh food to eat before it spoils.
   Marking each one **Used** or **Thrown out** shows, over time, how much food is wasted.

All three work on the HomeHub alone, with no AI and nothing sent out. The only Claude work is reading the
receipt, which already happens. That one request now also returns a few more fields per line (below), so
no extra data leaves the house.

## The foundation: products

Everything depends on knowing that "Milk, 2%, gallon" on a Kroger receipt, "MILK WHOLE" on another, and
牛奶 said to a speaker are the same thing. Today each trip item is only a name.

### A product per thing the household buys

```sql
-- What the household buys, whatever it's called (family/products.ts).
CREATE TABLE shopping_products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,   -- plain English, singular, lower case: "milk", "tofu", "bok choy"
  name_en     TEXT NOT NULL,          -- "Milk"
  name_yue    TEXT,                   -- 牛奶 (traditional characters)
  name_zh     TEXT,                   -- 牛奶 (simplified characters)
  name_vi     TEXT,                   -- "Sữa"
  category    TEXT,                   -- as on receipts
  keeps_days  INTEGER,                -- fresh food: days it keeps once bought; null = keeps (rice, soap)
  remind      TEXT NOT NULL DEFAULT 'yes' CHECK (remind IN ('yes','never')), -- running-low suggestions
  snooze_until TEXT,                  -- "Not yet": no running-low suggestion before this day
  fixed       INTEGER NOT NULL DEFAULT 0 -- 1 once the household has edited it: receipts no longer change it
);
-- Every name the product has been seen or said by, for matching what people say and type.
CREATE TABLE shopping_product_names (
  name_key    TEXT PRIMARY KEY,       -- sameKey() of the name
  product_id  INTEGER NOT NULL REFERENCES shopping_products(id) ON DELETE CASCADE,
  source      TEXT NOT NULL           -- 'receipt' | 'list' | 'claude' | 'household'
);
ALTER TABLE shopping_trip_items ADD COLUMN product_id INTEGER REFERENCES shopping_products(id) ON DELETE SET NULL;
ALTER TABLE shopping_trip_items ADD COLUMN unit TEXT;        -- 'lb' | 'kg' | 'oz' | 'each' | null
ALTER TABLE shopping_trip_items ADD COLUMN used_at TEXT;     -- use soon: eaten / used up
ALTER TABLE shopping_trip_items ADD COLUMN wasted INTEGER;   -- 1 = thrown out
```

Backups gain `shopping_products` and `shopping_product_names` (`db/json-backup.ts`).

### Claude names the product while reading the receipt

The receipt schema gains four fields per line. They come from the same request, not a second one:

| Field | Example | Why |
|---|---|---|
| `product` | `"milk"` | The slug: the generic thing, no brand, size or fat %. "Chicken thighs" → `"chicken thigh"`. |
| `names` | `{ "yue": "牛奶", "zh": "牛奶", "vi": "Sữa" }` | Lets 上次牛奶幾錢 find it, and the list show it in each person's language. |
| `unit` | `"lb"` | From weight lines ("3.23 lb @ $2.39/lb"), so prices per pound can be compared. |
| `keeps_days` | `5` for tofu, `null` for rice | Use soon. Fridge life once bought, as a rough guide. |

It costs a few hundred more output tokens per receipt, well under a cent on the plan. Lines that aren't
things (Savings, bag fees, a department line such as "GROCERY") get `product: null`.

### HomeHub learns the family's own words

When a receipt line is matched to a list item (`list_item_id`, already returned), the list item's name
becomes another name for that product. If someone said 豉油 and the receipt read "Soy sauce, Lee Kum Kee",
豉油 now finds soy sauce. Over a few trips, HomeHub learns how this family talks.

A typed trip (no receipt) still counts: its ticked list items are matched to products by name, or become new
products with only an English or as-said name and no `keeps_days`.

### Fixing a product

In the receipt check screen and on a trip's items, tapping an item opens the **item sheet** (below), where
the household can fix it: "This is the same as…" (merges two products), its names, and "Keeps about N days".
The household's fixes are never overwritten by a later receipt.

### Old trips

A one-time step, run when the server starts, matches existing trip items to products by name
(`sameKey`). Translations and `keeps_days` stay empty for those, and fill in when the same thing turns up on
a new receipt.

## 1. Price memory

### Asking

Rules first, in `family/shopping.ts` next to the list commands, order-free:

| | Asks |
|---|---|
| English | "how much was milk (last time)?", "what did we pay for eggs?", "how much are eggs usually?", "where are eggs cheapest?" |
| Cantonese | 牛奶幾錢？ 上次牛奶幾錢？ 雞蛋通常幾錢？ 邊度買雞蛋最平？ |
| Mandarin | 牛奶多少钱？ 上次牛奶多少钱？ 鸡蛋一般多少钱？ 哪里买鸡蛋最便宜？ |
| Vietnamese | "sữa giá bao nhiêu?", "lần trước sữa bao nhiêu?", "mua trứng ở đâu rẻ nhất?" |

"How much" is close to other questions, such as how much energy something uses. A price question is only
taken when the thing asked about matches a product name. Anything else goes on as today, and the replay of
real commands must show nothing else is read differently. With Claude, a `shopping_price` tool covers
other wordings.

### Answers (message catalog, `messages/catalog/shopping.ts`, all four languages)

- **Last time:** "Milk was $3.49 at Kroger on Friday. It's usually $3.29 to $3.79."
  牛奶上次喺 Kroger 買，$3.49，星期五。平時 $3.29 至 $3.79。
- **Cheapest:** "Eggs have been cheapest at Buford Highway Farmers Market: $3.99, on 29 November. At Kroger
  they're usually $4.79."
- **Per pound:** for weighed food, prices are compared per pound: "Bok choy was $1.29 a pound…"
- **Never bought:** "I don't have a price for milk yet. It'll be there after a receipt that has it."

"Usually" is the middle half of the last six months' prices for the product (25th to 75th percentile),
said only with three prices or more.

### On screen

- **Item sheet:** tap any item on a trip, or on the list, to open it.

  ```
  ┌──────────────────────────────────────────┐
  │ Tofu                     豆腐 · Đậu phụ │
  │ Meat & fish · keeps about 5 days    Edit │
  │                                          │
  │  $2.49  last, Buford Hwy, 29 Nov         │
  │  ▁▂▂▃▂▅  usually $1.99–$2.49             │
  │                                          │
  │  Buford Hwy FM   $1.99–$2.49   4 times   │
  │  Kroger          $2.79         1 time    │
  │                                          │
  │  Bought every ~9 days · last 9 days ago  │
  │  [ Add to list ]                         │
  └──────────────────────────────────────────┘
  ```

- **The list's rough cost:** under the list, "About $38 for 11 items (3 never bought)". From each item's
  most recent price. Quiet and small: it helps with budgeting before the trip.
- **Dearer than usual:** on the receipt check screen, a small "↑ 32% vs usual" beside a line that costs
  more than the usual range's top by 20% or more. Same for much cheaper ("↓"). It also catches a misread
  price.

## 2. Running low

### When something is due

For each product bought on 3 trips or more in the last 12 months (`remind = 'yes'`, not on the list or in
the cart, not snoozed):

- **Its rhythm:** the median number of days between trips that bought it (two buys on one day count once).
- **Steady enough:** suggested only when the gaps are fairly regular: median absolute deviation ≤ half the
  median. Something bought every 5 days, then 60 days later, isn't suggested.
- **Due:** when days since last bought ≥ 0.85 × the rhythm. **Overdue:** past 1.5 × the rhythm, and it
  drops away after 3 × (maybe they stopped buying it).

### On screen

At the top of the list, above **Often bought**, which stays as it is for things without a steady rhythm:

```
Running low?
  Rice         every ~3 weeks · 22 days ago     [＋]
  Eggs         every ~8 days · 9 days ago       [＋]
  Soy sauce    every ~2 months · 70 days ago    [＋]
```

- **＋** adds it to the list.
- Swiping left or a long press shows **Not yet**, which snoozes it for half its rhythm, and **Don't suggest**.
  **Don't suggest** can be undone in the item sheet.
- At most 6 are shown, most overdue first.

### By voice and in Chat

- "What's on the shopping list?" reads the list as now. Then, if anything is due, it adds one sentence:
  "Running low, maybe: rice and eggs."
- "What do we need?" / 要買咩？ / 要买什么？ / "cần mua gì?" reads the same.
- "Add the usual" / 加返平時嗰啲 adds everything due.

HomeHub doesn't announce running-low items on the speakers by itself. It only says them when asked.

## 3. Use soon

### What's in

Products with `keeps_days` (fresh food) bought in the last `keeps_days + 3` days, and not marked used or
thrown out. Days left = keeps_days − days since the trip.

Rough `keeps_days` guide, given to Claude in the prompt and used as a fallback per category: leafy greens 4,
herbs 5, tofu 5, fresh fish 2, fresh meat 3, berries 4, milk 10, eggs 28, bread 5, hard cheese 30,
frozen/pantry/household null.

### The freezer (2026-12-18)

The family puts most meat in the freezer the day it's bought, so it showed as "may be past its best" with no
way to say so (Froze it was only offered while still fresh, and dropped the item). Now each trip item can be in
the freezer (`frozen_at`, from the day bought unless said) and taken out (`thawed_at`: fresh again for 2 days).
Marked from the Use soon card (Freezer, or All the meat is in the freezer), a read receipt (Going in the
freezer, meat and fish ticked), or said ("I put the pork belly in the freezer", 豬腩放咗入冰格). An In the freezer
list (Shopping page, and a Freezer line in the Kitchen card) groups it by product, longest in first, with Take
out and Used, and says "use it next" after 90 days. "What's in the freezer?" by voice and Chat, and the Claude
shopping tool's `freezer`. Dinner ideas count it and say to take it out first.

### On screen

A **Use soon** card at the top of the Shopping page, shown only when something is due within 2 days:

```
Use soon
  Fish fillet   bought Sat · today              [Used] [Thrown out]
  Tofu          bought Mon · 1 day left         [Used] [Thrown out]
  Bok choy      bought Mon · 2 days left        [Used] [Thrown out]
```

- **Used** and **Thrown out** take it off. One tap; **Undo** brings it back.
- If it isn't marked, it drops off quietly 3 days after it's due.
- **Spending** gains a small line: "Thrown out this month: $6.20 (2 items)". It appears only once something
  has been thrown out. Nothing to feel bad about: a nudge, not a score.

### Reminding

- Voice and Chat: "What should we use up?" / 雪櫃有咩要食咗佢？ / 冰箱里有什么要先吃？ / "có gì cần ăn trước?"
  → "Fish fillet today, and tofu by tomorrow."
- **An afternoon reminder, off by default:** Settings → Shopping → "Remind us to use food up", at a time
  the household picks (such as 4:00 PM, before cooking). It is said on the speakers like the existing
  spoken reminders, in their language, and only when something is due that day. It uses the reminder queue
  that `family/reminders.ts` already has. It never sends push or email: it isn't urgent.

## Privacy

- Nothing new leaves the house. The extra receipt fields come back from the request already made with the
  photos.
- Products, prices, rhythms and use-soon all stay in HomeHub's database, and are in backups like the
  trips.
- Each product's names come from receipts and the family's own list, never from a lookup service.

## Building it: four releases

Each release is its own patch, with tests. Releases 0 and 1 change how commands are read, so the replay of
real commands is run before each. All new words go in the message catalog in all four languages.

| Release | What | Main files |
|---|---|---|
| **0. Products** | Tables, receipt fields, learning names from the list, the old-trip step, the item sheet (names, merge, keeps), backups | `family/products.ts` (new), `family/receipts.ts`, `db/index.ts`, `db/json-backup.ts`, `routes/shopping.ts`, `features/shopping/item-sheet.component.ts` (new) |
| **1. Price memory** | Price asks by voice and Chat, the `shopping_price` tool, the item sheet's prices, the list's rough cost, ↑/↓ on the receipt check | `family/prices.ts` (new), `family/shopping.ts`, `messages/catalog/shopping.ts`, `done-shopping.component.ts`, `shopping.component.ts` |
| **2. Running low** | Rhythm, due, the list section, Not yet / Don't suggest, "what do we need?", "add the usual" | `family/restock.ts` (new), `family/shopping.ts`, `shopping.component.ts` |
| **3. Use soon** | The card, Used / Thrown out, thrown-out spending, the voice question, the optional afternoon reminder | `family/use-soon.ts` (new), `family/reminders.ts`, `settings` |

The new logic in each of `prices.ts`, `restock.ts` and `use-soon.ts` is plain functions over rows (no
database), tested with made-up purchase histories. That includes rhythms with gaps, one-off buys, the same
day twice, units, and a merge.

Docs with each release: USER_GUIDE (Shopping list, Done shopping, Spending, and a new **Price memory,
running low and use soon** section, with Contents), API_SPEC, ARCHITECTURE (the products tables), and
`node scripts/build-guide.js`.

## Decided (2026-12-08)

1. **Use soon from typed trips:** only products already known from a receipt, so their fridge life is known.
2. **Where Use soon shows:** on the Shopping page, and as a card on the Dashboard. The tablet's own setup
   isn't changed; it shows the card only if it shows the Dashboard.
3. **Who sees Thrown out:** everyone in the household.

## More, with nothing to do (after release 3)

The household doesn't set anything up or think about it: HomeHub notices, and says so where they already
look. All of it runs on the HomeHub, from the same records.

| Idea | What the household sees | Built from |
|---|---|---|
| **Tonight's dinner** | On the Use soon card: "Tofu and minced pork need using: 麻婆豆腐?" Asking "what's for dinner?", 今晚食咩好？, 今晚吃什么？, "tối nay ăn gì?" gets two or three dishes that use what needs eating first. | A built-in recipe book of about 60 everyday home dishes (Cantonese, Mandarin, Vietnamese and American family cooking: 番茄炒蛋, 蒸魚, 麻婆豆腐, canh chua, phở, chili…), each listing its main products. It works with no AI, and nothing is sent. Later, with the household's OK, Claude can suggest more, sent only the product names. |
| **Dishes the family likes** | "We made it" on a suggestion. Dishes made often are suggested first, and their missing ingredients can go on the list in one tap. | What's tapped. |
| **Freeze it in time** | Meat or fish due tomorrow: "Freeze the chicken thighs today and they'll keep for months." | Category and fridge life. |
| **Already got it** | Adding soy sauce to the list 3 days after buying it: "Bought Monday at H Mart. Add anyway?" A gentle note, not a block. | Last bought and its rhythm. |
| **Cheaper at…** | Under the list's rough cost: "About $6 less at Buford Highway Farmers Market", when the list's items have been bought at more than one shop. | Prices by shop. |
| **Spending pace** | On Spending: "On pace for about $450 this month, a little more than usual ($410)." No budget to set: "usual" is the middle of the last three months. | Monthly totals. |
| **Month in a sentence** | At the top of Spending in a new month: "November: $412 on food and home, $38 less than October. Eggs cost more; nothing thrown out." | All of the above. |
| **Before the holidays** | A week before Lunar New Year, Thanksgiving or Tết: "Last year before New Year you bought: glutinous rice, dried shiitake, mandarins…" One tap adds them. | Last year's trips. |

Each idea gets its own release after release 3, smallest and most useful first: already got it, freeze it
in time, tonight's dinner, spending pace, cheaper at…, month in a sentence, before the holidays.
