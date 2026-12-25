# Well-being: goals, one question a day, and experiments

Status: plan, written 2026-12-16. Part 1 (goals and targets) built 2026-12-16; part 2 in the app and by push (release 2a) released v0.8.0 2026-12-16; the speaker (2b) built 2026-12-16 (after a weigh-in; after tai chi not yet); the family ring and parts 3–4 not yet.

HomeHub already knows a lot about each person who weighs in:
- their age, sex and height;
- their 13 measures, morning and evening;
- what the house buys and what's in the kitchen;
- which dinners the family likes;
- when they do tai chi.

Today all of this is *information*. This plan turns it into *help*. Each person picks what they want, HomeHub works out what that means day to day, and it asks one small question a day. Every few weeks it shows them what changed.

It comes in four parts, in order:

1. **Goals and targets.** Each person picks a goal in plain words. HomeHub works out their protein, water, movement and strength targets, and shows where each number came from.
2. **One question a day, and the weekly ring.** One question is answered with one tap or one word. A ring shows "Protein 5 of 7 days" and never breaks a streak.
3. **Experiments and checkpoints.** "Protein at breakfast for 14 days" is shaded on the Body chart and ends with a fair before/after. Every 4 weeks there's a checkpoint (waist, a 30-second chair stand) that shows progress the scale can't.
4. **My plan, the kitchen and dinner.** Each person gets a personal guide, refreshed monthly. Breakfast ideas come from what's already in the fridge and cupboards, and dinner suggestions lean toward what the family's goals need.

Everything works on the HomeHub alone, by rules: targets, questions, ring, experiments and checkpoints (the house rule, [rules first, AI fallback](ARCHITECTURE.md)). Claude writes the words of "My plan" and the Sunday story, and only when the person has said yes.

---

## Who it's for, and what it never does

It's **education, not treatment.** Every target shows the general guidance it comes from and has a "My doctor gave me a different number" override. Symptoms that need a doctor are pointed to one, never explained away.

| Who | What they get | What they never get |
| :-- | :-- | :-- |
| Adults | Every goal, target, experiment and checkpoint | Praise for eating less; a pace of loss faster than about 0.5–1% of body weight a week (HomeHub suggests a slower one) |
| Older adults (65+) | The "Steady on my feet" goal, with balance and chair-stand checkpoints and a higher protein floor (below) | Heavy-lifting suggestions without "if your doctor agrees" |
| Under 18 | Movement, water, fruit-and-vegetable and sleep goals only | Weight goals, body-fat numbers, calorie targets, before/after weight cards |

Other guardrails:
- **Private by default.** A person's goal, answers and experiments are seen only by them, and by admins only if that person shares them. HomeHub never compares one family member with another.
- **Family goals are shared.** For example, "150 walking minutes together this week", on the This-week card.
- **Health notes stay home.** A person may write notes such as "back pain, avoid deep squats" to shape their plan. They are sent to Claude only if that person ticks "Use my notes when Claude writes my plan". Otherwise the plan is written without them.
- **Protein check.** Before showing a protein target, HomeHub asks once: "Has a doctor ever asked you to limit protein (for example, for your kidneys)?" A yes replaces the target with "Ask your doctor for your number", with a box to enter it.
- **Warning signs.** Warning words in an answer or a note, such as chest pain, fainting, a swollen hot calf, or new numbness or weakness, get a fixed message in all four languages to see a doctor or, for emergencies, call 911. Nothing else is suggested alongside it.
- **The wall display isn't touched.** Any card for the kitchen wall is shown first as a screenshot and needs an explicit yes.

---

## 1. Goals and targets

### Goals

These are chosen on the Body page, in the person's language:

| Goal | Said as | Main targets | Ages |
| :-- | :-- | :-- | :-- |
| `recomp` | "Get stronger, same weight" | Protein, strength, movement | 18+ |
| `lose_slowly` | "Lose a little, slowly" | Protein, fruit and veg, movement | 18+ |
| `gain` | "Put on a little weight" | Protein, strength | 18+ |
| `steady` | "Stay steady on my feet" | Protein, strength, balance, movement | 18+ |
| `active` | "Move more every day" | Movement, strength, water | 6+ |
| `energy` | "More energy" | Water, sleep, movement | 6+ |
| `veg` | "More vegetables and fruit" | Fruit and veg, water | 6+ |

Each person has one goal at a time, changeable any time. Changing it keeps the history. Kept as one on 2026-12-24 after multi-select was asked about: several goals would lengthen the daily question, crowd the tiles and mix protein ranges (lose with gain), and every target is counted whatever the goal. Instead the goal sheet says "Pick the one that matters most… HomeHub still counts water, sleep, moving and fruit and veg for everyone", **Also good for you** shows open, and the Today card names the goal with **Change goal**. Several goals (one weight goal at most, three in all) stays possible if the family keeps asking.

### Targets

Targets are worked out (`body/targets.ts`) from the goal, the person's age and their mean morning weight over the last 14 days (any weigh-in then if there were no mornings, else the last within 90 days), and rounded so they're easy to remember. Each has a "Why this number?" line. Protein and water have a "My doctor gave me a different number" override.

| Target | Rule | Source |
| :-- | :-- | :-- |
| Protein | g per kg by goal: recomp and gain 1.4–1.6, lose_slowly 1.6–2.0, steady 1.2–1.5, active 1.2–1.4, energy and veg 1.0–1.2; from 65, at least 1.2. Above a BMI of 30, from the weight at a BMI of 25. Rounded to 5 g, and split over three meals. Adults only. | Sports-nutrition guidance; PROT-AGE for older adults |
| Water | 30–35 ml per kg from drinks, in 250 ml glasses, capped at 4 L; 8–10 glasses before any weigh-in. Children: 5 (6–8), 7–8 (9–13), 8–11 (14–17). | Dietary reference intakes |
| Movement | Adults: 150 minutes a week (150–300 for lose_slowly and active). Children: 60 minutes a day. | Activity guidelines |
| Strength | Adults: 2 days a week (2–3 for recomp and gain). Children: 3 days a week. | Same |
| Balance | 3 days a week, for `steady` and from 65 | Same |
| Fruit and vegetables | 5 servings a day | Same |
| Sleep | 9–12 hours (6–12), 8–10 (13–17), 7–9 (adults), 7–8 (65+) | AASM / National Sleep Foundation |

A doctor's limit on protein or fluids (asked once, when the first goal is picked) shows no number of HomeHub's for it, only the person's own. Units follow the person's unit (lb or kg). Protein is always in grams.

### Data (as built)

```sql
CREATE TABLE wellbeing_profiles (            -- one per person, made on first change
  person_id          INTEGER PRIMARY KEY REFERENCES body_people(id) ON DELETE CASCADE,
  protein_limited    INTEGER NOT NULL DEFAULT 0,
  fluids_limited     INTEGER NOT NULL DEFAULT 0,
  asked_limits       INTEGER NOT NULL DEFAULT 0,
  overrides          TEXT,                    -- JSON { protein?: 120, water?: 6, ... }
  shared_with_admins INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE wellbeing_goals (               -- history; ended null = current
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
  goal      TEXT NOT NULL,
  started   TEXT NOT NULL,
  ended     TEXT
);
```

The person's own health notes, and the opt-in for sending them to Claude, come with part 4, where they're used.

A person without a HomeHub login, such as a child or a grandparent who only uses the speaker, is set up by an admin. Their answers come by speaker or from whoever holds the tablet.

---

## 2. One question a day, and the weekly ring

### The question

There is **one question a day per person.** It is never a form, and it can always be skipped. It's answered with one tap or one word.

```
 Breakfast protein today?
 [ 🥚 Eggs ]  [ 🥛 Yogurt ]  [ 🫘 Tofu ]  [ 🐟 Fish ]  [ Not really ]
```

**When it's asked:**
- **In the app:** the card waits at the top of the person's Body page all day. After an answer, "One more?" offers the next one (up to 3 a day), never more unasked.
- **After the morning weigh-in:** a push notification to that person's own phone ("Good morning! One question for today?"), never with the weight in it. Tapping opens the card, since iPhones don't show buttons on web notifications. Only when the weigh-in was matched to one person, once a day, and only for people who turned it on.
- **On the speaker (release 2b):** after a morning weigh-in, or straight after that person's tai chi time, by the rules below.

**On the speaker, the person always knows it's for them** (agreed 2026-12-16):
- **Only when HomeHub knows who's there:** a morning weigh-in matched to one person (never a guessed or unsure one), or the end of a tai chi time set for that person. Never from a "good morning" alone or someone walking by.
- **Name first, in their language:** 「阿嫲，琴日飲咗幾多杯水呀？」, "Bà ơi, hôm qua bà uống mấy ly nước?", "Alex, how many glasses of water yesterday?"
- **Nothing private aloud:** never a weight, a target, a goal or a doctor's limit. Only the neutral question, and replies like "Thanks, noted." A person's ring is said aloud only to them, after their own weigh-in.
- **Easy to undo:** 「唔係我」, "không phải tôi" or "not me" drops it; an answer saved for the wrong person is fixed on their Body page.
- **At most once a day per person,** asked again once 5 minutes later if unanswered, then not that day.
- **Opt-in:** only people with a goal and "Ask me on the speaker" on; for someone without an account, an admin turns it on.
- Voice can't prove who answered. That's accepted because answers are small things like glasses of water, and is why nothing private is said.

**Which question** is picked by rules, by rotation and by what the person's goal still lacks this week:

| Topic | Examples (also in Cantonese, Mandarin and Vietnamese) | Answer |
| :-- | :-- | :-- |
| Protein | "Protein at breakfast?", "Protein with dinner last night?" | Foods (each counts toward the gram total: below) or "Not really" |
| Water | "How many glasses of water yesterday?" (a whole day, to compare with the target) | 0–12 |
| Movement | "Did you walk or do tai chi yesterday? How long?" | Minutes; tai chi times already logged are filled in |
| Strength | "Any strength exercise yesterday?" | Yes / No |
| Moving, strength and balance in the app (v0.9.15) | "What did you do yesterday?" | Walk, Stretching, Tai chi, Strength, Sport or dancing (each with minutes but strength), or Rest day. Saved on all three questions the person is asked (the two not offered as filled in, so they're not one of the day's three); walk, tai chi and sport add up to moving minutes, tai chi and stretching are balance practice, strength a strength day. A speaker asks the three apart |
| Vegetables | "How many vegetable or fruit servings yesterday?" | 0–8 |
| Sleep | "How did you sleep?" | 😴 Well / OK / Badly, then hours if known (≤4 to 10+; v0.9.7) |
| Sugary drinks | "Any soda, juice or sweet coffee yesterday?" | None / 1 / 2+ |
| Fibre | "Beans, lentils, oats or berries yesterday?" | Foods, or "Not really" |
| Alcohol | "Any drinks with alcohol yesterday?" | None / 1 / 2+ (adults only, asked at most weekly, never judged) |
| Stress | "How stressed this week, 1 to 5?" | 1 None, 2 A little, 3 Some, 4 A lot, 5 Too much (weekly; words v0.9.9) |
| Energy | "Energy today, 1 to 5?" | 1 Very low, 2 Low, 3 OK, 4 Good, 5 Great |

Answering right matters more than answering fast (v0.9.9): each food's button shows one serving, How much? gives A little (½) / Normal / A lot (1½) with their grams, the running total sits beside the meal's aim, and hints use the family's own food (choy sum, congee, milk tea, cà phê sữa đá). A mixed dish counts by what's in it. Fill in a day is grouped (Meals, Drinks, Moving, Sleep and energy) with "3 of 9" on each day.

A meal from a photo (built 2026-12-17, asked for by the family): **Fill in from a photo** above the protein foods sends the photo to Claude, which says what's on the whole plate (protein grams per food, fruit and veg servings, and what it counted, so it can be checked). Dishes are shared, so the app asks **How much of it did you eat?** (All, Most ¾, Half, A little ¼) and fills in the foods and sizes for that share: a food's grams over its serving under ¾ is A little, from 1¼ A lot, under ¼ left out. Nothing is saved until Done, and the photo isn't kept. A speaker can't take photos.

Photo review (2026-12-18, asked for by the family): Claude also reads drinks (glasses of 8 oz; sweet or not; no alcohol), and counts starchy vegetables (sweet potato, taro) as vegetables. After the share, one summary shows what will be saved: each protein food with its size and grams, fruit and veg for the share, water and sweet drinks whole (a drink is one person's), only for the counts the goal asks about. Each line can be changed (sizes, − and +) or unticked; **Save** answers the meal and adds the counts to the day the meal is on (each question carries its `day`), on top of what's there, on today's card and in Fill in a day alike. "Change the foods below" finishes by hand.

Logging as it happens (2026-12-18, the user said yes): **Log a meal** above today's question (today's breakfast, lunch or dinner by the time of day; a photo or the foods; a meal logged already is added to), **Water today** with **+1 glass** and Undo, "I drank a glass of water" in Chat or on the person's own speaker in four languages (a bottle is 2), and the app icon's shortcuts **Add a glass of water** and **Log a meal**. All of it saves to today as Fill in a day does, so the next day's question doesn't ask about it. Not on the once-a-day notification: it can't sign in to save safely, and it comes only after a morning weigh-in.

Usual meal and saying a meal (2026-12-18, the user said yes): **Your usual** (the same foods at the same sizes three times in six weeks, two at most a meal) fills in a meal in one tap, to check and save. A whole meal said in Chat or to the person's speaker, in four languages, is said back with its grams and fruit and veg and saved only on a yes (Chat's Yes button, or "yes" to the speaker), added to what's logged at that meal; the meal from its word or the time of day, "yesterday" for the day before. Rules only for now: a meal the rules don't read isn't sent to Claude yet.

The week's protein, made readable (2026-12-17, after a week showed "0 of 7" with every meal 0–25 g): the row says what a meal counts from ("30 g+"), meals two thirds of the way or more get a half-filled dot, the average sits under the count ("about 15 g a meal"), and tapping the row lists each meal with its grams. Rice or noodles are now a food at 5 g a bowl: small, but in most of the family's meals, and leaving them out undercounted every lunch and dinner.

What's learned is used: a person who always answers "Eggs" is offered eggs first, and HomeHub notices patterns ("You get protein at breakfast most days; dinner is where it dips").

**Grams without counting.** Each food answer stands for a typical serving from a short built-in table (`body/nutrition.ts`): for example, 2 eggs 12 g, Greek yogurt 15 g, firm tofu 100 g 10 g, fish 100 g 20 g, chicken 100 g 25 g, milk 1 cup 8 g, beans ½ cup 7 g, oats ½ cup dry 5 g, nuts or seeds (chia, sunflower) 7 g. It also includes Vietnamese and Cantonese staples (chả lụa, đậu hũ, 豆腐, 魚片…). The grams are an estimate, and the card says so: "about 25 g".

### The weekly ring

This replaces streaks. A missed day never resets anything.

```
 This week, Alex
 Protein   ●●●●●○○  5 of 7
 Water     ●●●○○○○  3 of 7
 Walking   112 of 150 min
 Strength  2 of 2 ✓
```

- It shows on each person's Body page, and the Sunday story (part 4) sums it up.
- Days with no answer show as grey, not red.
- Each answer counts on the day it's about ("water yesterday" on yesterday).
- **Filling in a day** (built 2026-12-17, after a "Not today" tapped by mistake): **Fill in a day** under the ring, or a day's dot, opens today, yesterday or the day before with the questions that go with the goal, about that day ("Protein at dinner?"). Not further back: nutrition surveys ask about the last 24 hours, and past two days it's a guess. Stored like the daily question would have stored it (`via` 'fill'), so it isn't asked again and isn't one of the day's three. No portions or calories: it stays the same small taps, not a food diary.
- **The family ring** on the This-week card shows only the shared goals (walking minutes together, dinners with vegetables), never anyone's own numbers.

### Data

```sql
CREATE TABLE wellbeing_answers (         -- as built (release 2a)
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
  asked_day   TEXT NOT NULL,           -- the day it was asked
  day         TEXT NOT NULL,           -- the day the answer is about (the day before for "yesterday?")
  topic       TEXT NOT NULL,           -- protein | water | movement | strength | balance | veg | sleep | sugary | fibre | alcohol | stress | energy
  question_id TEXT NOT NULL,           -- body/daily.ts QUESTIONS; words are wellbeing.q.<id>
  answer      TEXT NOT NULL,           -- JSON: { foods: ['egg'], sizes?: { egg: 'small' | 'large' } } | { none } | { n: 3 } | { minutes: 30 } | { yes } | { sleep, hours? } | { skipped: true }
  via         TEXT NOT NULL,           -- app | push | speaker | fill (filled in by hand)
  at          TEXT NOT NULL,
  UNIQUE (person_id, asked_day, question_id)
);
-- wellbeing_profiles gains ask_push (default on) and pushed_day (once a day).
```

Questions, choices and replies go in `messages/catalog/wellbeing.ts`, in English, Cantonese, Mandarin and Vietnamese. Spoken answers are read by rules (`nlp`), with numbers in all four languages already handled. The answer replay covers them.

---

## 3. Experiments and checkpoints

This part is where people see results over time.

### Experiments: two weeks, one change

A person picks one at a time, or HomeHub suggests one from what their ring is missing:

| Experiment | Daily check | Suggested for |
| :-- | :-- | :-- |
| Protein at breakfast | The breakfast protein question | recomp, steady, gain, lose |
| 20-minute walk after dinner | "Walk after dinner?" | All |
| 8 glasses of water | The water question | energy |
| A vegetable with every dinner | The vegetables question | veg, lose |
| Sit-to-stand, 3 × 10, three days a week | "Did your sit-to-stands?" | steady, recomp |
| In bed by 10:30 | The sleep question | energy |
| No sugary drinks | The sugary drinks question | lose_slowly, energy |
| Beans, lentils or oats every day | The fibre question | lose_slowly, veg |
| Alcohol-free weekdays | The alcohol question | lose_slowly (adults) |
| One interval walk a week (1 minute brisk, 2 easy, × 6) | "Did your interval walk?" | lose_slowly, recomp |

On the Body chart, the experiment's 14 days show as a shaded band with its name, so every later look at the chart shows what was tried, and when.

**At the end, a before/after card** compares the 14 days with the 14 before them:

```
 Protein at breakfast · Dec 1 – 14
 You did it 11 of 14 days (about 27 g each).
 Morning weight: 64.6 → 64.5 kg, steady.
 Energy: 3.1 → 3.8 on average.
 Muscle and body fat: too soon to tell. Two weeks is shorter than what a scale can show.
 [ Keep it going ]  [ Try another ]  [ Stop ]
```

The card is honest about noise:
- A change counts only if it's bigger than that person's own day-to-day spread. Morning readings are compared with morning readings, and a change must be more than twice the standard error of the difference.
- Below that, it says "steady" or "too small to tell".
- Body composition is only judged over the 12-week season.
- The habit counts (11 of 14) and how the person feels are the main result of a two-week experiment, and the card says so.

### Seasons and checkpoints: what the scale can't show

A **season** is 12 weeks, started when a goal is set. Every 4 weeks a checkpoint card asks for 2 or 3 things, each with a short how-to (text and a picture):

| Checkpoint | How | Why |
| :-- | :-- | :-- |
| Waist | Tape at the belly button, morning, breathe out | Waist-to-height ratio under 0.5 is a good sign; it changes when weight doesn't |
| 30-second chair stand | Arms crossed, stand up and sit down as many times as you can in 30 s | A standard leg-strength test with age norms; rises with strength training |
| Balance | Stand on one leg, eyes open, up to 30 s each side (near a counter) | For `steady`; age norms exist |
| How things feel | Energy, sleep and aches, 1–5 | So the person's own experience counts |

At week 12 the **season card** sets the first checkpoint beside the last: the four-week morning averages of weight, muscle and body fat, the waist and the chair stand, plus which experiments the person kept. This is where body composition is judged, because 12 weeks is long enough for a scale's estimate to mean something.

### Data

```sql
CREATE TABLE wellbeing_experiments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  starts      TEXT NOT NULL,
  ends        TEXT NOT NULL,
  outcome     TEXT                    -- JSON, written at the end: { done: 11, of: 14, weight: {...}, energy: {...} }
);
CREATE TABLE wellbeing_checkpoints (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
  day         TEXT NOT NULL,
  waist_cm    REAL, chair_stands INTEGER, balance_s_left INTEGER, balance_s_right INTEGER,
  feel        TEXT                    -- JSON { energy, sleep, aches }
);
```

---

## 4. My plan, the kitchen and dinner

### My plan

Each person gets a personal guide on the Body page: what their goal means, their targets and why, a weekly activity outline, what to track, and the warning signs to see a doctor for.

- **With Claude**, if the person agreed, Claude writes it from their goal, targets, latest readings, checkpoints, the experiments they kept and, only if they ticked the box, their notes.
- **Without Claude**, it's built from templates and the same numbers, with no notes used.
- It's refreshed on the first of each month and after each season. Older versions are kept, so a person can see how their plan grew.

### The Sunday story

This is four sentences per person, Sunday morning, as a push notification and on the Body page. For example: "You hit protein 5 of 7 days and walked 160 minutes, your best week this month. Your morning weight held at 64.5 kg. One idea for next week: dinner is where protein dipped; tofu's in the fridge." Claude writes it if the person agreed; otherwise a rules template does.

### The kitchen

HomeHub already works out what's likely at home (`dinner.ts`, from each product's fridge life). This part uses it:

- **Breakfast ideas from what's there:** "Eggs and Greek yogurt are in the fridge: 2 eggs and a yogurt is about 27 g of protein."
- **Where food is, said correctly.** Fresh food with a fridge life (eggs, tofu, yogurt, milk, fish, meat) is "in the fridge". Frozen food is "in the freezer". Food that keeps (rice, dried beans, canned fish, oats) is "in the cupboard". This follows each product's `keeps_days` and category. Eggs count as fridge food: US eggs are washed and must stay cold. The word "pantry" is never used for fridge food.
- **The shopping list** offers protein foods when the household's breakfasts keep coming up short, and vegetables when the `veg` goal is behind. It uses the existing offer pills and is never added without a tap.
- **Dinner suggestions** lean toward protein and vegetables when the people eating have those goals. It's a gentle weight on the existing ranking, never a filter.

Receipts show what the house **bought**, not who **ate** it. So kitchen-based ideas are for the household, and what each person ate comes only from their own answers.

### Claude's tool

Chat's Claude gets read-only `get_my_wellbeing`: the asker's own goal, targets, this week's ring, experiments and checkpoints. Like `get_body_measurements`, it's the asker's own only, and it's not offered to MCP clients. With it, Claude can answer questions like "how am I doing on protein?", 「我呢個禮拜飲夠水未？」 ("Have I drunk enough water this week?") or "what should I eat for breakfast?" Rules answer the plain ones first.

---

## Releases

| Release | What | Size |
| :-- | :-- | :-- |
| 1 | Goals, targets with "Why this number?", overrides, the protein-limit question, the under-18 rules, settings for privacy and Claude | Medium |
| 2a | The daily question in the app and by push after a weigh-in, the protein food table, the weekly ring | Large |
| 2b | The question on the speaker (a new kind of question for the bridge: numbers and foods, in four languages), the family ring on This week once the first family goal is picked (the wall card only with an explicit yes) | Medium |
| 3 | Experiments with chart bands and before/after cards, checkpoints, the 12-week season card | Large |
| 4 | My plan, the Sunday story, kitchen ideas, list and dinner leaning, `get_my_wellbeing` | Medium |

Each release updates USER_GUIDE (and rebuilds the guide sections), API_SPEC and ARCHITECTURE. Every new line goes in the message catalog in all four languages.

## Lowering visceral fat (reference, 2026-12-16)

The user shared a guide on lowering visceral fat. How it fits:

- **It's a `lose_slowly` focus, judged by the waist.** The scale's visceral fat number is HomeHub's own rough estimate (from fat mass for height, age and sex; a foot-to-foot scale can't see around the organs). So progress is shown by the waist checkpoint and the four-week averages, never by one visceral fat reading.
- **A modest deficit, as behaviours, not calories.** 250–400 kcal a day below maintenance is about 0.25–0.4 kg a week, inside the plan's guardrail (no faster than about 0.5–1% of body weight a week). HomeHub doesn't count calories. The deficit comes from the questions and experiments above: sugary drinks, fibre, alcohol and walking.
- **Higher protein while losing.** The guide says 0.7–1.0 g per lb (1.5–2.2 g/kg). Research supports 1.6–2.2 g/kg to keep muscle in a deficit, so `lose_slowly` moved from 1.2–1.6 to 1.6–2.0 g/kg (2026-12-16, with the user's yes). The protein-limit question still comes first.
- **Strength 2–4 days, cardio 150+ minutes, intervals 1–2 times a week.** This matches the targets, with an interval experiment added. Intervals help, but no more than the same amount of steady exercise: total movement is what counts, and there's no spot reduction.
- **Sleep 7–9 hours and stress.** There's already a sleep target. The weekly stress question is added for the Sunday story to set beside the trend, never as a score.
- **Not for everyone.** For someone whose visceral fat and waist are already in the healthy range, or whose goal is `recomp` (same weight, more muscle), a deficit works against the goal. HomeHub suggests this focus only with `lose_slowly`, or when the waist-to-height ratio is 0.5 or more.

## Open questions

1. **Does it come with HomeHub or with the plan?** Goals, questions, the ring, experiments and checkpoints cost nothing to run, so they fit in HomeHub itself. My plan and the Sunday story use Claude, so they'd use the household's own Claude key or the $2.88 plan's relay, like Chat does today.
2. **Speaker questions:** answered 2026-12-16: a speaker can hear the scale's room. Speaker questions follow the rules in part 2.
3. **The first family goal:** walking minutes together, or dinners with a vegetable?
4. **Grandparents:** not decided (2026-12-16). Options: the speaker after a weigh-in or after their tai chi time (recommended), the wall card (needs a yes), or someone answering for them in the app.
