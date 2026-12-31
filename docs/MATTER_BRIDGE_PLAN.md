# Sharing HomeHub devices with Apple Home, Google Home and Alexa (Matter bridge)

Status: Phase 1 built 2026-11-30 and released in v0.10.0. In use in one home: as of 2026-12-30 it shares 19 devices (Kasa, Tuya and Shelly) and is connected to Apple Home, Google Home and Alexa (fabric vendor IDs 4937/4996 Apple, 24582 Google, 4631 Amazon).

## Goal

Let a household use the assistants it already has ("Hey Siri / Hey Google / Alexa, turn on the kitchen light") for HomeHub's devices, with HomeHub staying the one place devices live. All local: the assistant's hub (Apple TV or HomePod, Nest speaker or hub, Matter-capable Echo) talks to HomeHub over the home network. No cloud skill, no public address.

HomeHub already *uses* Matter devices (it is a Matter controller). This adds the other half: HomeHub *appears as* a Matter bridge, one accessory with each shared device behind it.

## What a user sees

1. **Settings → Alexa, Google & Apple Home** (admin only). Off until turned on.
2. Tick the devices to share. Each ticked device has **Shows as: Light / Plug**, guessed from its name (light, lamp, 燈, đèn → Light) and changeable.
3. HomeHub shows a QR code and an 11-digit code. Scan it once in the Home app (Add Accessory), Google Home (Add device → Matter) or the Alexa app (Add device → Matter).
4. To add a second assistant, select **Add another app**. The code works again for 15 minutes.
5. **Connected apps** lists each one (Apple Home, Google Home, Alexa) with **Remove**.
6. Activity shows "Turned on from Apple Home" (or Google Home, or Alexa), as it does for Chat or voice.

## What it does, and doesn't do

- **Does:** turn shared lights and plugs on and off. Shows their live state and whether they're reachable. Changes made anywhere else (dashboard, scenes, a wall switch) show up in the assistant within a second.
- **Doesn't:** chat, questions ("is the garage closed?"), scenes, follow-up questions, Cantonese or Vietnamese beyond what each assistant supports. Those stay with Chat, the 老友 speaker and the Siri shortcuts, which are unchanged.

## Never shared

- Garage doors (`meross`), cameras (`wyze`), anything marked protected, water valves, and any device a leak sensor shuts off. These rules are the same `isProtectedDevice` rules Chat and voice obey. The tick box is disabled with the reason.
- Checked again when a command arrives: a device that became protected after being shared is refused, and the assistant is told its real state.
- Matter devices HomeHub controls (Phase 1). They are usually in Google Home or Apple Home already, and sharing them again would show them twice.
- TVs, Sonos, Roomba and thermostats (thermostats are Phase 3).

## Design

**Where the code lives:** new files in `packages/backend/src/matter/bridge/`. The existing controller (`controller.ts`, `service.ts`) is not changed.

- `bridge.ts`: a matter.js `ServerNode` with an `AggregatorEndpoint`; one `BridgedNodeEndpoint` per shared device (`OnOffLightDevice` or `OnOffPlugInUnitDevice`). Uses the same `@matter/main` 0.18 already installed.
- `shared.ts`: which devices may be shared (eligibility, reasons) and what each shows as.
- `routes/matter-bridge.ts`: the Settings page's API (status, turn on and off, share list, pairing code, connected apps, add another app, remove app).

**Command path:** a command from an assistant runs `applyPower(device, state)` inside `withActivity({ source: 'linked', detail: 'Apple Home' })`. That is the same function the dashboard uses, so timers, overrides, history and the dashboard's live updates all behave as if someone tapped it. The app's name comes from the Matter fabric's vendor ID (Apple, Google, Amazon), with "another app" otherwise.

**State back to the assistant:** the bridge listens for `device:state` and `device:online`, which socket/index.ts already sends to the dashboard. It sets each endpoint's on/off and `reachable`.

**Isolation:**
- Loaded with a dynamic `import()` only when sharing is on, so it costs nothing while off.
- Its own storage namespace (`homehub-bridge`) in the same SQLite store the controller uses, so pairings are kept in HomeHub's backups and survive updates.
- Its own Matter port (5541, `MATTER_BRIDGE_PORT`) and identity, separate from the controller.
- A failure to start is logged and shown on the Health page; it doesn't stop HomeHub or the controller.

## Touch points in existing code (small, additive)

1. `db/index.ts`: two new columns, `devices.matter_share INTEGER NOT NULL DEFAULT 0` and `devices.matter_kind TEXT`. A `home_settings` key turns sharing on.
2. `socket/index.ts`: a listener hook on `emitDeviceState` and `emitDeviceOnline`, without changing what they send.
3. `activity/activity.ts`: a new source, `'linked'`. The Activity page needs the matching label in all four languages.
4. `index.ts`: start and stop the bridge alongside `startMatter` and `stopMatter`.
5. Frontend: a new Settings page, plus a "Shared with Alexa / Google / Apple Home" line on the device page.

## Performance

Off: nothing loaded. On, measured on the Pi 5: loading matter.js itself is about 210 MB (this Pi doesn't load it today, as it has no Matter devices), and the bridge with 30 shared devices about 20 MB more, so about 230 MB in all. Idle CPU is about 1% of one core. A command through the bridge took 70–95 ms in the test, the same path as the dashboard.

## Tests

- Unit tests: eligibility and reasons, guessing what a device shows as, a command reaching `applyPower` with the right activity, a protected device refused at command time, state and reachable following HomeHub.
- End to end, in the backend dev image (mDNS, as for the existing Matter tests): HomeHub's own Matter controller pairs with the bridge, switches a shared device, and sees a dashboard change come back.
- Regression: the full backend suite, the existing Matter tests, voice and Chat.
- By hand: Apple Home on the iPad through the Apple TV first, then Google Home and Alexa if available.

## Phases

1. **Lights and plugs, Apple Home.** Everything above, verified with the Home app and Siri on the iPad.
2. **Google Home and Alexa.** Verify pairing and control with each, plus several apps at once. Fix anything specific to one of them.
3. **Thermostats** (heat, cool and target), if wanted.

## Docs to update when built

USER_GUIDE (new section and Contents entry, then rebuild guide sections), API_SPEC (new routes), ARCHITECTURE (bridge beside the controller, port 5540), and the Health page description.

## Learned while building

- An app is added while the bridge's commissioning window is open: always, until the first app pairs; then for 15 minutes after "Add another app". matter.js only lets a paired app open that window through the cluster command, so HomeHub opens it through matter.js's `DeviceCommissioner` directly, and disconnects an app through its `Fabric.leave()`.
- HomeHub isn't Matter-certified, so it uses the test vendor ID 0xFFF1 and product 0x8000. Apple Home warns "Uncertified Accessory" and adds it anyway. Google Home only adds it if the Google account has a Developer Console project with a Matter integration for that vendor and product. Alexa adds it too (confirmed 2026-11-30).
- A device renamed or deleted in HomeHub reaches the bridge within a minute (it rechecks its list every minute).

## Decided (2026-11-30)

- All three assistants will be used: Apple Home (Apple TV hub), Google Home and Alexa. Phase 2 is required, not optional.
- The Settings page is called **Alexa, Google & Apple Home**.

## Certification (looked into 2026-12-01; not now)

Being Matter-certified would remove Apple's "Uncertified Accessory" warning and Google's Developer Console step, allow the Matter logo, and open the separate **Works with Google Home**, **Works with Alexa** and **Works with Apple Home** programmes (each needs Matter certification first). Until then, say "use it with Alexa, Google Home and Apple Home" in plain words: no logos or "Works with" badges.

What it takes:

1. **Join the Connectivity Standards Alliance (CSA)** at Adopter level, the lowest that can certify. Usually quoted at about $7,000 a year; one source gives $20,000, so check CSA's current price list. Members get their own **Vendor ID**, replacing the test 0xFFF1 / 0x8000.
2. **Test at an Authorised Test Lab (ATL).** Labs quote their own prices. Then CSA's certification fee per product (about $2,000 in 2023).
3. **Device attestation.** Each certified device carries its own Device Attestation Certificate, from a CSA-approved certificate provider, listed on CSA's Distributed Compliance Ledger, with a private key that must stay secret on that device. This fits HomeHub boxes made and provisioned before they ship. It doesn't fit a free download installed on anyone's Pi, since the same key can't be handed to everyone.
4. **Recertify after changes.** FastTrack makes later versions cheaper once the first certification is done.

There's also a **software component** certification, for software running on a supported operating environment: a Linux Matter bridge (Becker-Antriebe, 2026) and the Open Home Foundation Matter Server (Home Assistant) are certified that way. It's the same membership and testing, and attestation still applies to the product.

**Decided:** not now. For one household, uncertified works fully: one warning in Apple, one 10-minute Google step. Revisit when HomeHub is sold as a box (see the homehub-business plans). Before paying anything, get an ATL quote and CSA's current fees, and check whether matter.js (HomeHub's Matter library) is certified as a component, which could shorten testing.

Sources: [AWS Matter FAQs](https://docs.aws.amazon.com/prescriptive-guidance/latest/strategy-matter-standard/fa-qs.html), [How Matter certification works](https://matter-smarthome.de/en/development/how-the-matter-certification-works/), [Future Electronics](https://www.futureelectronics.com/ftm/power-management/future-electronics-understanding-matter-certification), [FastTrack FAQ](https://handbook.buildwithmatter.com/certification/fast-track-recertification-faq/), [Nordic: Matter certification](https://nrfconnectdocs.nordicsemi.com/ncs/latest/nrf/protocols/matter/end_product/certification.html), [CSA: Matter Compliant Platform Certification](https://csa-iot.org/newsroom/matter-compliant-platform-certification-building-on-proven-foundations-for-faster-trusted-smart-home-innovation/), [Home Assistant: Matter certification](https://www.home-assistant.io/blog/2025/03/10/matter-certification/).
