# NFC tags: one tap to say it's done

Status: **a plan, not built** (2027-01-01). Brainstormed with the user. Nothing here is decided until they pick what
to build.

## The idea

A sticker tag goes where a job happens: the dog food bin, the pill box, the furnace. After doing the job, someone taps
a phone on the tag. HomeHub records who did it and when. There's no app to open and no typing.

The family can then ask "Has the dog been fed?" on a speaker, in Chat or in the app, and get "Yes, Mom fed him at
7:40". HomeHub speaks up only when something was **missed**: "The dog hasn't had dinner yet."

This is the Zero-Nag Chore Loop from homehub-business/docs/HOUSEHOLD_APPS.md, with tags as the fastest way to tick a
job. Saying "I fed the dog" to a speaker should tick it too, as "I drank a glass of water" already does.

**Tags:** NTAG215 (or NTAG213) stickers, about 30¢ each, with a web link written on them. Tapping the phone on a tag
opens its link, with no app:
- iPhone XS and later read tags in the background while the screen is on and unlocked.
- Most Android phones read them whenever NFC is on and the screen is unlocked.

## What could be tracked

### Did someone do it? (stops a job being done twice, or not at all)

| Tag on | What it records | When HomeHub speaks up |
|---|---|---|
| 🐕 Dog food bin | Fed, morning or evening (by the time of day) | No dinner tapped by a set time; a second breakfast tapped says "already fed at 7:40" |
| 💊 Pill box | Medicine taken | Not tapped by a set time |
| 🗑️ Trash can | Bins out | The night before pickup, until someone taps |
| 🍽️ Dishwasher | Started | Shows "clean" until someone taps again to say it's empty |
| 🧺 Washer | Load started | Not moved to the dryer within about an hour |

### When did we last do it? (long gaps nobody remembers)

| Tag on | What it records | Reminder |
|---|---|---|
| 🌬️ Furnace, fridge water filter, water pitcher | Filter changed | After 3 or 6 months (set per tag) |
| 🪴 A plant | Watered | "The fern was watered 9 days ago", on asking, or after a set number of days |
| 🔥 Smoke alarms | Tested, batteries changed | Once a year |

### Tap to do something (what HomeHub already does)

- 🛏️ **Bedside tag:** runs a scene, such as good night.
- 🧊 **Fridge tag:** opens the shopping list, or what's in the kitchen.
- 👵 **"I'm up" tag for an older family member:** if it's not tapped by a set time, someone gets a quiet ping. This
  sits beside the SOS button (project memory: SOS help button), not in place of it.
- **Not an SOS tag.** A tag only works with a phone in hand, unlocked and held against it. Someone who has fallen may
  not have the phone or be able to reach the tag. Calling for help stays with the SOS button (pressed from wherever
  the person is) and the speakers. The "I'm up" tag covers the other case: no tap by the usual time means someone
  checks in.

**First three, if the user picks:** dog fed, medicine taken, filters. They're the ones where a missed or doubled job
matters.

## Rules

- **Only harmless actions.** A tag never unlocks a door or disarms the alarm: anyone holding a phone near it could
  trigger it. Tags follow the scenes rule: they may arm, never disarm.
- **Speak up only when something's missed.** No "well done" on the speakers.
- **Nothing on the wall display** without the user's yes and screenshots.
- Words on screen go through `t()` and the message catalog, in English, Cantonese, Mandarin and Vietnamese.

## How it would work

- **Each tag is a job.** Set up in HomeHub: a name ("Dog fed"), an icon, what counts as done (once a day, morning
  and evening, or every N months), and when to remind. HomeHub gives each job a link to write on its tag.
- **The link carries a random key for that job**, so a tap is accepted without signing in. The key can only tick
  that one job, nothing else. If a tag is lost or copied, making a new key for the job stops the old tag working.
- **Who tapped:** the phone opens the link in the browser. If that browser is signed in to HomeHub, the tap is
  recorded under that person; otherwise as "someone". For "has the dog been fed?", "someone" is enough.
  - On iPhone, a tapped link always opens in **Safari**, even when HomeHub is on the Home Screen. Each person signs in
    to HomeHub in Safari once to get their name on taps.
- **What the tap shows:** a small page, "✓ Dog fed, 7:40 am", with Undo for a tap by mistake. If it was already done
  today: "Already fed at 7:40 by Mom. Tap again to count another."
- **Reachable at home:** tags are tapped in the house, so the link uses the address the phones already reach HomeHub
  at. Outside the home (a tag in the car), remote access applies as usual.
- **Asking:** "Has the dog been fed?", "When did we change the furnace filter?" in Chat and on the speakers, answered
  by rules first (the rules-first pattern), with a read-only Claude tool like every data feature.
- **Writing tags:**
  - **Android:** Chrome can write a tag from a web page (Web NFC), so the job's screen could have "Write to a tag".
    Web NFC needs HTTPS, so this works only if HomeHub is opened over HTTPS (for example through Tailscale). Check
    before building.
  - **iPhone:** Safari has no Web NFC. The job's screen shows the link with a Copy button, to write with a free app
    such as NFC Tools.
- **History:** each job keeps its taps, so "the fern was watered 9 days ago" and "fed at 7:40 by Mom" come from the
  same record.

## HomeHub Shopping (the GitHub Pages app) and other Pages apps

A Pages app keeps everything on one phone, with no server, so it can't answer "did someone *else* do it?". The shared
jobs above belong on HomeHub. What does fit one phone:

- **HomeHub Shopping, restock tags:** a tag on the coffee canister or paper towel holder. Tapping it means "we're
  out", and the item goes on the list (the link would say which item; the app adds it and shows Undo).
  - **On Android** an installed app can receive the link, so the tap reaches the real list.
  - **On iPhone** the link opens in Safari, which keeps its own storage apart from the Home Screen app. For someone
    who added HomeHub Shopping to the Home Screen, the tap would add to an empty list in Safari. It works only for
    people who use HomeHub Shopping in Safari itself. Apple doesn't offer a way around this.
  - Running low already guesses what's running out from the receipts. Restock tags would suit the few things that run
    out unpredictably.
- **The medicine helper (candidate second Pages app, HOUSEHOLD_APPS.md):** a tag on the grandparent's pill box opens
  today's checklist and ticks the dose for the time of day. This is a real fit: one person, one phone, a daily
  repeated action made one tap. It has the same iPhone Safari catch, so the helper should be used in Safari on an
  iPhone, or on an Android phone or tablet.
- **Not a Pages app of its own:** a "last done" log on one phone loses the main value (the whole family seeing it) and
  would fail the Gemini test in HOUSEHOLD_APPS.md for anything done only a few times a year. NFC is a way to tap, not
  an app.

## Steps, when picked up

1. **A real test first:** one tag, written by hand with a link to a test page on HomeHub. Check it on the family's
   iPhones and Android phones: does it open, with the phone locked or unlocked, and in which browser?
2. Jobs and tap links on HomeHub: the setup screen, the tap page with Undo, history. Start with dog fed.
3. Asking, in Chat and on the speakers, in four languages.
4. Reminders when a job is missed (the speaker rules already agreed in WELLBEING_PLAN.md: the person's own speaker,
   quiet hours).
5. "Write to a tag" on Android, if HTTPS allows it.
6. Later, only if wanted: restock tags in HomeHub Shopping; tags in the medicine helper when it's built.
