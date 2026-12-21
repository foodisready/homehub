# Home-screen widgets (plan)

Written 2026-12-21, after the Body page's **Today** card. The family wants the same at a glance on the phone's
home screen, without opening HomeHub, on Android and iPhone ("Both, worth it").

A web app can't do this: home-screen widgets are native on both phones (only Windows offers web-app widgets). What
HomeHub's app has today are its icon's shortcuts (`manifest.webmanifest`: +1 water, Log a meal, Dashboard, Chat),
which some Android launchers also list on their widget page: buttons that open the app, not live.

## What the widget shows

One person's Today card: each of their targets with a small bar (protein, water, fruit and veg, sleep, and this
week's moving, strength, balance), "2 of 6 reached", and when it was last updated. Sizes: small (the summary and
the two main targets), medium (all rows). One button that works without opening the app: **+1 water**. Tapping
anywhere else opens HomeHub's Body page.

Nothing private on a lock screen: the widget lives on the home screen only, and shows targets and progress, never
weight.

## HomeHub's side (shared by both)

- **A widget key per phone.** The app's sign-in lasts 15 minutes (with a 7-day refresh cookie), which a widget can't
  use. Settings → **Home-screen widget** makes a key for one person on one phone, shown as a QR code or a link the
  widget app opens; it can only read that person's Today and add a glass of water, and can be removed in Settings
  (table `widget_keys`: person, device name, hash of the key, created, last used).
- `GET /api/widget/today` (key in a header): `{ person, day, progress, summary, updated }`, the same as
  `today.progress` (`body/daily.ts` `progressFor`), worded on the phone.
- `POST /api/widget/water` adds a glass to today, as +1 does.
- Reached at home on the Wi-Fi, or anywhere over Tailscale (as the app is). With no connection the widget shows
  the last numbers and "updated 2 h ago".

## Android

- A small Kotlin app: a Trusted Web Activity that opens HomeHub's own app (so it's the same app, with the widget
  added), plus a Jetpack Glance app widget.
- Refreshed by WorkManager every 30 minutes, and at once after +1 water; Android limits how often.
- Installed from a signed APK (sideloaded) for the family first; the Play Store later ($25 once) if others want it.
- About 2–3 days of work, including the widget key.

## iPhone and iPad

- A minimal SwiftUI app with a WidgetKit extension; +1 water as an interactive button (App Intents, iOS 17+).
- iOS decides when widgets refresh (roughly every 15–60 minutes); +1 water reloads it at once.
- Needs a Mac with Xcode and an Apple Developer account ($99 a year) to put it on the family's phones through
  TestFlight; the App Store later.
- About 3–4 days of work.

## Order

1. The widget key and the two endpoints (tests and API_SPEC).
2. Android first: no yearly fee, sideloading is quick to try in the family.
3. iPhone once the Android one has been lived with for a couple of weeks.

Open questions for later: whether a widget should be able to show more than one person (a parent seeing a child's
water), and whether the Siri shortcut could answer "how am I doing today?" with the same numbers.
