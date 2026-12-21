# HomeHub Architecture

**Stack:** Node.js v24 · Angular v21 · Ollama · MCP · SQLite · Tailscale/Headscale · Docker Compose
**Target Hardware:** Raspberry Pi 5 (8GB RAM recommended)
**Design Principle:** 100% local-first — no TP-Link cloud, no external AI APIs, no mandatory third-party accounts.

---

## System Diagram

```
                        Outside Home
                             │
                        Tailscale /
                        Headscale VPN
                             │
┌────────────────────────────┼──────────────────────────────┐
│            Raspberry Pi 5 (Docker Host)                    │
│                            │                               │
│  ┌──────────────────────────────────────────────────────┐  │
│  │                  docker-compose.yml                   │  │
│  │                                                       │  │
│  │  ┌──────────┐   ┌──────────┐   ┌──────────────────┐  │  │
│  │  │ frontend │   │ backend  │   │     ollama        │  │  │
│  │  │ Angular  │◄──│ Node.js  │──►│  Local LLM        │  │  │
│  │  │ + Nginx  │   │ Express  │   │  (llama3.2:3b or  │  │  │
│  │  │ :4200    │   │ :3000    │   │   qwen2.5:7b)     │  │  │
│  │  └──────────┘   └────┬─────┘   └──────────────────┘  │  │
│  │                      │                                  │  │
│  │          ┌───────────┼──────────────┐                  │  │
│  │          │           │              │                   │  │
│  │   ┌──────────┐  ┌──────────┐  ┌──────────┐            │  │
│  │   │scheduler │  │  mcp-    │  │tailscale │            │  │
│  │   │node-cron │  │  server  │  │ sidecar  │            │  │
│  │   │+ suncalc │  │ MCP SDK  │  │  :41641  │            │  │
│  │   └──────────┘  └──────────┘  └──────────┘            │  │
│  │                                                        │  │
│  │  Shared volume: /data  (SQLite db, Ollama models)      │  │
│  └──────────────────────────────────────────────────────┘  │
│                            │                               │
└────────────────────────────┼───────────────────────────────┘
                             │  Local LAN (TCP port 9999)
                    ┌────────┴─────────┐
                    │  TP-Link Kasa    │
                    │  Smart Plugs     │
                    │  (static IPs)    │
                    └──────────────────┘
```

---

## Services

### `frontend` — Angular v21 + Nginx

- Serves the Angular SPA from an Nginx container
- Communicates with backend via REST and Socket.io
- Auth: JWT stored in `httpOnly` cookie via Angular `HttpInterceptor`
- Views: Dashboard · Chat · Schedules · Energy · Settings
- Opens with no connection to HomeHub (2026-12-20), for Shop mode in a store: the service worker (`public/sw.js`) keeps the page as one shell (`/`, fetched fresh but given up on after 4 seconds) and the build's content-named files (used from the cache at once, the oldest past 250 dropped), and never keeps `/api` or Socket.io. The app loads the Shopping page's files 8 seconds after opening so they're kept. At start, if `POST /api/auth/refresh` can't reach HomeHub (no answer, 502–504, or 8 seconds; not on a wall display, which waits as before), the app signs in as the login last used on this phone (`homehub.signedIn` in localStorage: id, name and role, no token) with `AuthService.offline`, and tries the refresh again every 20 seconds and when the phone comes back online, then connects Socket.io. A refresh that fails for no connection doesn't sign out. The Shopping page's list is `features/shopping/shopping-store.ts`: HomeHub's last list and a queue of changes (`shopping-offline.ts`: add, an item's new values, remove; changes to one item merge, and an item added and removed here is never sent), both in localStorage (`homehub.shopping.offline`, for one login, cleared on Sign out), shown as the list with the queue applied, sent one at a time in order (15 seconds each; no answer leaves it queued, and each says what the item becomes, so sending it twice is harmless), an item added offline having a stand-in id below zero until HomeHub's answer names it. The lock screen's PIN is still checked by HomeHub, so a locked phone stays locked offline. So the away lock works without HomeHub, whether each login has a PIN is kept on the phone (`homehub.lock.pin`, from `GET /api/lock`); opened offline with that unknown and the away lock on, the screen stays locked until HomeHub answers (fails closed), and the lock is checked again when HomeHub is reached (`LockService`, on `AuthService.offline`).
- The shopping try-out (2026-12-20), https://foodisready.github.io/homehub/shopping/: the same Shopping page built a second way (`angular.json` configuration `tryout`, `src/tryout/main.ts`, `tsconfig.tryout.json`, base href `/homehub/shopping/`), with `SHOPPING_TRYOUT` set (no Recipes, kitchen cards or voice lines; Done shopping without receipts) and an interceptor (`app/demo/demo-api.ts`) answering the shopping API in the browser from `app/demo/demo-home.ts` (list, cart, typed trips, last prices from them, Spending; kept in localStorage `homehub.tryout`). Aisles are guessed with the backend's own `family/aisle-words.ts`, imported by path. It has its own manifest and service worker (`src/tryout/public/`) so it installs and opens with no signal. Save my list writes `{ homehub: 'shopping-list', version: 1, items, trips }` (the sample list's trips left out); HomeHub's Shopping page reads it with `features/shopping/shopping-import.ts` (**Import a saved list**) and adds it through `POST /api/shopping/items`, `PATCH /api/shopping/items/:id` and `POST /api/shopping/trips` (typed trips with their lines). Published by `.github/workflows/demo-pages.yml` beside the kitchen demo (`demo/`).
- Pinch zooms the page content only (`core/content-zoom.ts`, CSS `zoom` on the routed content, 100–175%, kept per device): the browser's own pinch-zoom is off (viewport `maximum-scale=1`, Safari's gesture events), so the bottom tab bar stays put. Areas with their own pinch are marked `data-own-pinch` (the floor map, room tiles, cameras, the snapshot viewer, and the lyrics, which pinch to size their own text). The snapshot viewer (`features/cameras/snapshot-swiper.component.ts`, math in `snapshot-zoom.ts`) zooms the picture showing up to 5×: pinch, double tap or double-click, trackpad pinch; zoomed, one finger or the mouse moves around it instead of swiping, and each picture starts at 1×.
- The tai chi figure (Family page, `features/family/movement-figure*.ts`): each move is a few key poses (hands, feet, waist, sinking), elbows and knees solved from them, flowing through the poses, with steps that lift, weight shifted first, the head following the leading hand, palms and feet turned as a class teaches. Drawn in 3D with three.js (MIT, `movement-figure-3d.ts`, a separate chunk loaded only when a figure is shown) as a pencil sketch on grid paper (`movement-sketch.ts`: graphite shading hatched in the shade, ink outlines), with a shadow: a muscular man in shorts (`movement-body.ts`, Quaternius's Superhero Male, CC0, packed by `scripts/pack-figure-body.py` into `public/figure/`, about 670 KB fetched once), his skeleton turned each frame to the move's joints (hips and chest turned as the move's, limbs aimed at the elbows, knees, hands and feet and twisted so they bend the way they can, palms facing as asked). Until it loads, or where it can't, the same figure from simple shapes; flat SVG lines where a device has no WebGL. In the player it can be dragged round, such as to follow it from behind. It only draws while on screen.

### `backend` — Node.js v24 / Express

The central hub. Owns all business logic and hardware communication.

Responsibilities:
- Kasa device control via `tplink-smarthome-api` (local TCP, no TP-Link cloud)
- Device state cache + energy history in SQLite
- JWT authentication (access 15min / refresh 7 days)
- WebSocket via Socket.io for real-time plug state push
- REST API consumed by frontend, scheduler, and MCP server
- Ollama HTTP client for natural language processing with tool calling
- What HomeHub says, and in which language (`docs/MESSAGE_CATALOG_PLAN.md`):
  - `messages/catalog/`: every message once, one file per area (power, doors, music, weather, help…), in English, Cantonese, Mandarin and Vietnamese, with its declared values; `catalog.test.ts` checks every entry.
  - `messages/say.ts`: fills templates (`{devices:and}`, `{minutes:duration}`, `{minutes:until}`, `{x? …}` optional parts), with each language's grammar from its pack.
  - `messages/overrides.ts`: the household's own wording for any message, from Settings → What HomeHub says (`/api/messages`), checked to fill as HomeHub's does; `say()` uses it, safety messages excepted.
  - `devices/follow-move.ts`: a device that stops answering (the poller, `kasa/device.cache.ts`) is looked for at most every 10 minutes where its noted hardware address (`net_mac`, else `mac`) answers now, in the ARP table (after a sweep of the home network when it isn't there: a one-byte packet to the discard port of every address, at most every 10 minutes, `findHardware` in `cameras/picture-status.ts`), or, for a Tuya plug, where it announces its id (tuyapi `find`); an address saved with a port keeps it; when that's a new address no other device is saved at, and the device answers there through its driver, its `ip` is updated. Active HomeHub only; cameras follow through the bridge (`cameras/watch.ts`), Matter and cloud devices have no address to follow. Wave sensors note their hardware address (`wave_sensors.net_mac`) on connecting and are followed the same way when they stop answering (`followWaveSensor`); a motion sensor calling its action URL from a new address on HomeHub's own network has its `sensor_ip` updated (`followMotionSensor`), only when the caller's hardware address (ARP) is the one noted when it called from `sensor_ip` (`sensor_mac`), since the sensor's password is sent to `sensor_ip` and the token alone mustn't move it; voice speakers are found by name over mDNS by the bridge.
  - `system/device-help.ts`: what to check for a device that isn't answering, by its kind; `system/health.ts` adds how long it's been silent and a new address seen in the ARP table. Health lists every offline device with it, and `GET /api/devices/:id/help` gives one, for the device sheet that opens when an offline device is tapped (a room, the map).
  - `lyrics/`: the lyrics of what's playing (Sonos, or the asker's own Spotify) from LRCLIB, looked up only when asked (`/api/lyrics/now`, Chat's "show the lyrics" in `nlp/lyrics-question.ts`); the recording picked by its length, timed lines first, the artist's own (by name, the album playing, or their Chinese name in its title) over others, and words no other singer has over a copied-in version; kept in memory, never stored. `lyrics/sounds.ts` gives each Chinese character's Jyutping or pinyin, worked out on the box (to-jyutping, pinyin-pro); `lyrics/explain.ts` explains a tapped line with Claude Haiku (the household's key, structured output, only words really in the line kept; the line taken from what's playing, never sent text; 60 new lines a person an hour; `POST /api/lyrics/explain`). `POST /api/lyrics/replay` takes the person's own Spotify back to a line, only when it's playing on a phone; saying a line aloud is the phone's own speech synthesis (frontend `shared/sonos/lyrics-speak.ts`); the ⓘ tones guide (`shared/sonos/sound-guide.component.ts`) is frontend only.
  - `messages/voice-messages.ts`: what a voice speaker says on its own, served to the bridge (`/internal/voice/messages`) and built into it (`homehub_voice/messages.json`).
  - `language/packs/`: one pack per language (list and duration grammar, detection markers).
  - `language/lang.ts`: which language a text is in, scored among the household's languages, with one rule for Cantonese or Mandarin: a Cantonese word, then the speaker's label, then simplified characters (`language/simplified.ts`, from OpenCC) or Mandarin words.
  - Answers carry the message they are (`message: { id, params }`), so the Cantonese, Mandarin and Vietnamese layer says them by id. `scripts/replay-commands.js answers` compares replies word for word between builds.
- Device kinds (`devices/kinds.ts`): each kind (garage door, camera, speaker, robot vacuum, thermostat, TV, switch) with how it's recognised, whether it's always protected, what Chat, voice and Siri may do with on and off (allow, tap for a button in the app's Chat, refuse), its Chat tag word and its tile's timer choices. Protection (`devices/power.ts`), the Open button (`nlp/offers.ts`) and the app's timers read it; safety rules that don't depend on the kind (water valves by name, shutoff links, marked by hand) stay in `devices/power.ts`.
- Alarm.com (`alarmcom/`): arm state and sensors; arming and disarming from the app only (`/api/alarm`, refused for the AI assistant server). The one exception: a scene an admin set to arm (`alarmcom/scene-alarm.ts`) arms Stay however it's run, and Away only when tapped in the app; never disarms, never bypasses an open door or window, and never for the AI assistant server (`fromAssistant` in the Activity context, kept through nesting)
- Scenes (`routes/scenes.ts` for a tap, `nlp/commands.ts` runScene for Chat, voice and Siri): each device's action; a Sonos Play action's favorite, 🔀 Something random or a mood (Energetic, Inspirational, Coffee & breakfast, Cooking, Sleep, the sounds Ocean waves, Rain, Waterfall & stream, Thunderstorm, Forest & birds and Fireplace, whose playlists must be named for the sound and not music, and Nature sounds, a different one of those each run: `drivers/SonosDriver.ts` playRandom and playMood, from Sonos Favorites and the saving admin's Spotify saved albums and playlists or a Spotify playlist search, cached); a volume; a "Turn off after" timer (`devices/power.ts` setSceneTimer, the timer_off_at sweep, never cameras, garage doors or thermostats; a Sonos timer notes Spotify playing on other speakers first and plays again any that stopped with its pause, `sonos/spotify-elsewhere.ts`); and the alarm (above). Names in any language match (`nlp/fold.ts`: accents and simplified characters folded). A person HomeHub knows (their Siri key, their Chat login) gets their own version of a house scene (`nlp/personal-scenes.ts`, users.personal_scenes, set by an admin); the voice speakers can't tell voices apart, so they run the house scene. The wall display leaves out personal scenes and ones that pause cameras by voice
- Matter controller (`matter/controller.ts`): uses Matter devices shared with HomeHub
- Matter bridge (`matter/bridge/`): shares chosen lights and plugs with Apple Home, Google Home and Alexa. A separate matter.js `ServerNode` (storage namespace `homehub-bridge`, port 5541), started only when turned on in Settings. Commands from those apps run `applyPower` with Activity source `linked`; the OnOff cluster has the Lighting feature, and its OnWithTimedOff ("on for 35 minutes") becomes a HomeHub timer (`applyPower(device, true, minutes)`), not matter.js's in-memory countdown; HomeHub's `device:state` and `device:online` changes are mirrored back through `onDeviceChange` in `socket/index.ts`. Garage doors, cameras and protected devices are never shared, and are checked again on every command. Loading matter.js costs about 210 MB of memory, and the bridge about 20 MB more with 30 devices (measured on the Pi 5)
- Wave sensors (`wave/wave.ts`, `routes/wave.ts`): an APDS-9960 gesture sensor on an ESP32 running ESPHome (firmware `homehub-wave.yaml` in the business repo). The firmware turns the chip's bursts of direction readings into one `swipe_right`, `swipe_left` or `hold` (a hold is the chip going quiet for 1.5 s while a hand stays, as it stops measuring nearness then) and says it as an ESPHome event on its web server's `/events` stream. HomeHub keeps that stream open per sensor (basic auth, reconnecting with backoff, `wave/sse.ts` reads it) and runs the gesture's action (wave_gestures with its scene and power, and wave_gesture_devices for its devices; `wave_gestures.device_id` is the one device of a gesture set before several and in older backups: the scene through `runScheduledScene` first, so never the alarm, then the devices together through `applyPower`, "over" being off when any is on) with Activity source `wave`. A person's own action, so it runs while automations are paused, but only on the active server
- The bathroom scale (`body/`, `routes/body.ts`, `routes/ble-relays.ts`): a Renpho ES-CS20M too far from the HomeHub computer is read through a Bluetooth relay, a small ESP32 board running HomeHub's relay firmware (`firmware/ble-relay`: ESPHome's Bluetooth proxy with no Wi-Fi or key built in, built per chip by `build.sh` into `packages/frontend/public/relay/`). Sensors installs it over USB with ESP Web Tools (Improv sets the Wi-Fi); the bridge finds it by mDNS and reports it (`/internal/voice/scales/found`); **Add** makes a random key (straight away for the board the install dialog just named; any other only when the admin says it's theirs), which the bridge gives the relay at the address it was found at, after checking its MAC, over a zero-key Noise connection in the 15 minutes after it powers up (ESPHome's provisioning window), so the relay then talks only to this HomeHub. The voice bridge (`homehub_voice/scale.py`, voice on or off) gets the relays and their API keys from `/internal/voice/scales`, keeps an ESPHome API connection to each, and when the scale advertises (manufacturer 0x1A10) connects to it through the relay: it sets the scale's clock, puts a guest profile on it (slot 9, never a saved user's), sets its display unit, reads the final weight and resistance (frame 0x18), and posts the weigh-in. It never acknowledges the scale's stored records, so the Renpho app's stay. HomeHub gives each weigh-in to a person by weight (`body/body.ts`), and works out the 13 measures when read (`body/composition.ts`, coefficients from renpho-escs20m, MIT, fitted to Renpho's app; subcutaneous and visceral fat and metabolic age are HomeHub's rough estimates), so a corrected birthday or height changes past readings too. Under 18 nothing is worked out but BMI (`ADULT_AGE`): the formulas are fitted to adults, so the Body page, Chat and Claude's tool have weight only for children, and the tool tells Claude not to estimate or compare with adult ranges. "How much do I weigh?", "show all my measurements" (a `show_table` answer) and "… in kg" in four languages are `body/question.ts`; anything else about the asker's own weigh-ins goes to Claude, which reads them with `get_body_measurements` (`body/tool.ts`: each measure now and a week, a month and three months before, healthy ranges, weekly averages; the signed-in person's only, or on a speaker whoever weighed in during the last 15 minutes). With Claude in use, progress questions ("how am I doing…?") skip the rules and go to it. Changes over a week or a month compare morning with morning (3 am–noon, home time) and evening with evening when one is within a day and a half (`isMorning` in `body/body.ts`, `readingAgo` in the frontend's `body-logic.ts`), as evenings run 0.5–1.5 kg heavier. With both kinds of weigh-in, averages (the tool's weekly ones, the Body page's rows) and the Body chart use the mornings only. The Body page folds its list in `historyGroups` (`body-logic.ts`): the last 8 weeks by week, the last 12 months by month, older by year. A date bar pinned at the top (`body.component.ts`, ‹ › by `step`) says which weigh-in the page shows; picking one never scrolls. The measures list (`body-measures.component.ts`) compares the one shown with the weigh-in before, about a week or a month before (`compareReading`), in a short column (`shortChange`, green or amber by `BETTER_WAY`), with each measure's month as a line (`sparkline`). The tool is not in `READ_TOOLS`, so the MCP server doesn't offer it: MCP clients share one secret and HomeHub can't tell whose weigh-ins they may read. Each person may have a well-being goal (`body/wellbeing.ts`, tables `wellbeing_goals` with its history and `wellbeing_profiles` with the doctor-limit answers, their own numbers and sharing; docs/WELLBEING_PLAN.md): `body/targets.ts` works out protein (g/kg by goal, at least 1.2 from 65, from the weight at BMI 25 above BMI 30), water (30–35 ml/kg in 250 ml glasses, capped at 4 L; by age for children), movement, strength, balance, fruit and vegetables and sleep from the goal, age and the mean of the last 14 days' morning weigh-ins. A doctor's limit hides HomeHub's number. Goals are private: the person's own, admins only when shared (read-only), and admins look after people without an account; children get no weight-based goals or protein numbers. The Body page shows it in `body-goal.component.ts`, worded by `wellbeing-logic.ts`. One question a day (`body/daily.ts`, table `wellbeing_answers`, foods and their protein grams in `body/nutrition.ts`, words in `messages/catalog/wellbeing.ts` in four languages): picked by rules from the goal's targets and extras (lowering visceral fat adds sugary drinks, fibre, alcohol and stress), the topic asked least this week first, never the same question two days running, up to three a day; protein and fluids aren't asked about under a doctor's limit. Moving, strength and balance carry `activity`: the app asks them as one "What did you do yesterday?" (`activityQuestion`, `body-question.component.ts`), answered `{ activity }` and saved on each of the three the person is asked (`activityAnswer`; the two not offered with `via` 'fill'), each answer keeping the activity for its words. Each question may carry a `hint` (what one counts as) and each food a `serving` (the amount its protein grams are for), which a protein answer may change per food with `sizes` (`small` ½, `large` 1½: `SIZE_TIMES` in `body/nutrition.ts`, `body-food-sizes.component.ts`), a protein question its `aim` for one meal, a meal photo read by Claude (`body/meal-photo.ts`, through the relay with the plan, JSON schema, not kept; the whole plate's protein grams per food, fruit and veg servings and drinks, turned into foods and sizes for the share eaten by `fromPhoto` and a summary to change by `reviewRows` in `wellbeing-logic.ts`, `body-meal-photo.component.ts`; Save sends the meal's answer and adds the counts to the question's `day` through the Fill in a day API, nothing saved before), and each 1-to-5 point words (`wellbeing.scale.<topic>.<one…five>`); Fill in a day groups its rows (`fillGroups`) and counts each day's answers; a sleep answer may carry hours (`{ sleep, hours? }`), added after it's answered, and read from speech with it (`sleepHoursIn`). The weekly ring (Monday to Sunday) counts each answer against its target, on the day it's about; its protein row also carries each meal's grams, those close to the aim (two thirds or more, a half-filled dot) and their average (`ringFor`, listed by `mealLines` in `wellbeing-logic.ts`). Rice or noodles count 5 g a bowl (`rice`), heard by a speaker as 飯, 麵, 河粉, cơm, phở, bún, rice or noodles, and brown rice stays whole grains on the fibre question. Logging as it happens: **Log a meal** (`body-log-meal.component.ts`, the meal by time of day, `mealNow`) and **Water today** with +1 (`body-today.component.ts`) save to `today.day` through the Fill in a day API; "I drank a glass of water", 飲咗一杯水 in Chat or on a speaker (`body/drank.ts`, after the weight question in `nlp.service.ts` and `routes/internal.ts`) adds to today's water with `addWaterToday`, for the signed-in person or the one whose daily-question speaker it is (`personOfSpeaker`); usual meals (`usualMeals` in `body/daily.ts`, the same foods at the same sizes 3+ times in 42 days, on protein questions as `usual`) fill the foods in one tap (`withUsual`); a whole meal said in Chat or on a speaker (`body/said-meal.ts`: an eating verb, protein foods by `foodsNamed` in `body/spoken.ts`, vegetables, the meal by its word or `mealAt`, "yesterday") becomes a `Proposal` with `meal` (nlp/confirm.ts), asked first and saved on a yes by `logMeal`, added to what's logged; the app icon's shortcuts (`manifest.webmanifest`, `/body?do=water|meal`, `BodyQuickAction`, through `launchQueue` when a window is open) do the same. Today and the two days before can be filled in by hand (`fillDayFor` and `fillAnswer`, `via` 'fill', `body-fill.component.ts`): stored against the day asked as if the daily question had asked it, so one row per question and day whichever way it came, and never counted as asked. After a fresh morning weigh-in matched to one person with an account, `askAfterWeighIn` pushes the question to their own phones once a day, never with the weight. Answers are only for whoever can change the goal, never an admin through a shared goal (`body-question.component.ts`, `body-ring.component.ts`). With a speaker chosen (`ask_speaker`, a key as Speakers for pages has: `voice:`, `cast:` or `sonos:`; `speaker_lang`), the same weigh-in has that one speaker ask. A Google or Sonos speaker only says it (`sayOnSpeakerKey` in `family/page.ts`), with the push still sent; a HomeHub Voice asks instead of the push (`body/speaker-ask.ts`, table `wellbeing_asks`): the person's name first, in their language, nothing private aloud, asked once more after 5 minutes, then closed. The bridge lists it in `asking` (kind `wellbeing`), sends a short answer heard straight after, or later in the window, to `/internal/voice/wellbeing/:id` (`ask.run_wellbeing` from `special` in `pipeline.py`), and HomeHub reads it by rules (`body/spoken.ts`); anything it doesn't take as an answer goes on as a command, and words straight after the question that aren't one get no reply, as after a reminder.
- Daily check-ins (`family/checkin.ts`, `routes/family.ts`): each minute the active server checks each check-in's morning window for a sign someone is up (a person's switch, an understood voice command, water, motion, a wave), asks at home first if chosen (a `checkin_asks` row the voice bridge answers), then tells the family by push and email. After the morning's check, `quietCheck` watches the rest of the day for a quiet spell (no sign for 3, 4 or 6 hours between two times, HomeHub running): it asks and tells the same way, once a spell (`quiet_state` on the check-in), and resets at the next sign.
- The week (`family/week.ts`): reads each check-in's morning signs for the last 7 days and the 21 before (`signsBetween`, as the check-in does), the `checkin_asks`, `reminder_asks` and `movement_invites` rows, and `sos_alerts`, for the Family page's **This week**. Nothing new is stored but the note's settings (`family_week_note`) and the day it was last sent; a minute timer on the active server sends the weekly note by push and email when it's on.
- Tai chi, seated stretches, standing stretch and balance with a chair, and a bodyweight workout (`family/movement/`): the routines are built in, in four languages (`routines.ts`), each `gentle` or a `workout` (younger family: 40 s moves with a `rest` step between, said on the speaker too; left off the wall display). A voice speaker leads one (`session.ts`: "start tai chi" to it, or `POST /api/family/movement/start`) by putting each step's words in the reminders' announcement queue for that speaker only, waiting until it's said, then for the move's seconds, then the next; one session at a time, in memory. The app's player (`features/family/movement*.ts`) draws each move as a figure from a few key poses, with elbows and knees worked out from where the hands and feet are, seen from a three-quarter view; a pose can bend forward from the hips (`lean`), put the hands on the floor (`handsInRoom`, `hipY`) and turn side-on (`facing`), for the workout's floor moves; bend sideways (`tilt`) and let a knee hang (`kneeDown`); and a move's chair can be at the side to hold (`chairSide` keeps it there), in front (`'front'`) or behind to sit on (`'seat'`).
- Floor map (`routes/floors.ts`, docs/FLOOR_MAP.md): tables `floor_maps` (each floor's picture as a BLOB), `floor_pins` (each room's marker, 0–1 of the picture) and `floor_sensor_pins` (where each of the alarm's doors and windows is, by Alarm.com sensor id; drawn by `floor-sensors.component.ts` from `GET /api/alarm` and `alarm:state`, `floor-sensors-logic.ts`; not on the wall). **Make a clean plan** (`home/floor-sketch.ts`): the phone sends the floor's picture, shrunk to what Claude reads, with its size; Claude (the plan's relay or the household's own key, medium effort, a JSON schema with the household's room names) answers each room as a rectangle in pixels; the backend snaps near walls together and returns the rooms as shares of the floor. The phone draws the plan (`features/dashboard/clean-plan.ts`, SVG to PNG) and, on **Use this plan**, saves it as the picture with markers for the rooms Claude matched. The picture isn't kept by Claude or the relay. **↻ Turn** turns the preview's rooms and redraws them (`turnPlan`); **↻ Turn picture** turns any floor's picture on the phone's canvas and its markers with it (`turnPins`), saving both.
- Google speakers for pages (`cast/`): `speakers.ts` finds Google Home, Nest and Nest Hub speakers by multicast DNS (`_googlecast._tcp`, every minute; `multicast-dns`), kept in `cast_known` so they're known straight after a restart, leaving out TVs, Chromecasts and groups,  only a device on the home network itself, on port 8009, is taken, 40 at most, and a speaker's name never takes a household member's page; `castv2.ts` speaks just enough Cast (protobuf over TLS on 8009, no package) to check a speaker is idle (a message over 64 KB closes the connection), launch the Default Media Receiver, play the voice bridge's `/speech` clip at volume 30 or more, then stop and put the volume back. A speaker playing something is left alone. Used by `family/page.ts` with the Sonos and voice speakers; which speakers a page uses, and their quiet hours, is `family/page-speakers.ts` (setting `page_speakers`, keyed `sonos:<id>`, `voice:<name>`, `cast:<id>`; Settings → Voice control → Speakers for pages).
- Recipes (`family/recipes/`): a card for each of `dinner.ts`'s dishes, in English, Cantonese (Traditional), Mandarin (Simplified) and Vietnamese, built in (`batch-a.ts`…`batch-j.ts`, typed by `types.ts`): ingredients with amounts and the products they match, steps with a timer's minutes where a step waits, and a tip; `index.ts` `recipeView` says what the household has for each, and links a dish Wikibooks Cookbook has (CC BY-SA). `recipes.test.ts` checks every dish has one, every language says every step, Cantonese is in Traditional and Mandarin in Simplified, and what the dish is suggested for is in it. Family recipes (`own.ts`, table `household_recipes`: names and card as JSON in four languages, `source_lang`, `original`, `added_by`): read by Claude from photos or text into a draft in one language, checked by a person, then translated by Claude into the other three on saving, one language a call, kept only where every ingredient and step lines up; in `dinner.ts`'s `allRecipes()` as favourites from the start. `recipeList` gives the whole book, the family's first, for the Shopping page's Recipes tab (`features/shopping/recipe-book.component.ts`: search in any language, by kitchen, what you have first). On the wall display, `dinner-ideas.component.ts` (`wall`) shows tonight's ideas with All recipes (the book without adding); an open recipe or a running timer holds `core/awake.ts` (on a wall display only, and only while it's been touched in the last hour; a rung timer goes after 5 minutes), which keeps a wall tablet from going home (`wall-return.service.ts`), dimming (`wall-frame.component.ts`) or locking itself (`lock.service.ts`). The recipe card, the editor and the wall's All recipes are moved to `<body>` (`shared/to-body.directive.ts`), so a sheet opened inside the wall's enlarged rooms (`zoom`) isn't enlarged off the screen. A family recipe is added or changed in `features/shopping/recipe-editor.component.ts` (photos shrunk by `photo.ts`, shared with Done shopping). A recipe is shown by the frontend's `features/shopping/recipe-sheet.component.ts` (cooking mode, timers and read-aloud on the phone; its styles are in `styles.css`, past a component's budget).
- Shopping list (`family/shopping.ts`, `family/receipts.ts`, `routes/shopping.ts`; Shop mode's aisles and last prices in `family/aisles.ts`, shown by `shop-mode.component.ts` grouped by `aisleGroups` in `shopping-logic.ts`, with the screen kept on by the Wake Lock API; the cart a sheet over the list, latest first by `ticked_at` (`cartItems`); its typed quantity and price in `shopping_items.cart_quantity`, `cart_price_cents`, `cart_unit` (each, lb, oz or kg), kept by a typed trip as its lines; a price can be typed before it goes in, in a panel opened from the row's price (`priceFor`), or read from a photo of the shelf tag by Claude, `family/price-tag.ts`; a receipt read afterwards is checked against the typed prices in the browser, `cartCheck`): tables `shopping_items` (the list; `ticked_at` while in the cart), `shopping_trips` (day, shop, total and tax in cents, `typed` or `receipt`), `shopping_trip_items` (each with its `product_id` and `unit`), and `shopping_products` with `shopping_product_names` (`family/products.ts`: what's bought, whatever each receipt calls it; its names in the four languages, kind and fridge life, and every name it's been read or said by, with a short list of names for the same thing (`SAME_THING`: scallion is green onion) tried when a name isn't known, and names taught or matched by Claude (`family/same-names.ts`: "scallions are green onions" in Chat or by voice; or, when the shopping tool is asked about a name with no product, Claude is given the product names once and may ask again with `same_as`, which keeps the word), so price memory, running low and use soon count by product: docs/SHOPPING_SMARTS_PLAN.md), all in the JSON backup. Claude names each receipt line's product in the same request that reads it; a typed trip's items are matched by name. Trip items from before products are matched once at start and after a restore (`linkOldItems`). Price memory (`family/prices.ts`) works from a product's priced trip items of the last year: by the pound for weighed food, the usual range as the middle half of six months; it answers price questions after the list commands, roughly costs the list, and flags receipt lines far from usual. What was bought (`family/purchases.ts`) answers questions over the saved trips in a period (whether, when, how often, where, spending in all or by shop, thing or kind, a trip's items, the most, a price's trend or a good price), read by rules before the price questions and asked by Claude through the shopping tool's `history`; a trip with only a total counts as one it can't tell about. Running low (`family/restock.ts`) finds each product's steady rhythm from its buying days, lists what's due under the list, adds a sentence after the list is read aloud, and adds what's due on "add the usual"; the Dashboard's Kitchen card shows only what's at or past its usual gap (`runningOut`); it never speaks by itself. Use soon (`family/use-soon.ts`) lists trip items whose product has a fridge life, due within two days, with Used and Thrown out (`used_at`, `wasted`), on the Shopping page and in the Dashboard's Kitchen card (one line each for use soon, running low and dinner, opening to the Shopping page's own pieces); an afternoon reminder, off by default, goes through the spoken reminders' queue (`checkReminders`). The freezer is kept on the trip items too (`frozen_at`: the day it went in, the day bought unless said; `thawed_at`: taken out, after which it has 2 days on Use soon): `freezer()` lists it a line a product, a receipt's `frozen` items go in as they're saved, the kitchen for dinner counts it (`frozen`), and `family/freezer.ts` reads "what's in the freezer?", "I put … in the freezer" and "I took … out" in the four languages before the other shopping commands, marking straight away (Undo is on the cards). Tonight's dinner (`family/dinner.ts`) matches a built-in recipe book against what's likely in the kitchen, by product slug (a kind of a thing counts: "firm tofu" is tofu, "green onion" isn't onion); "We made it" is kept in `dinner_made`, and a dish made twice in 180 days is a favourite, put first with one place kept for food due within two days, and a dish made in the last 3 days rests. A voice command the rules don't read with shopping words in it (`SHOPPING_WORDS`) goes to Claude with the shopping tool, alongside music and the intercom (`musicOrPageForVoice`); it may add or take off only items that were said (`itemsNotSaid`). Voice and Chat read list commands in the four languages after the intercom (`readShopping`, also in `voice-clean.ts`'s command readers); Claude in Chat has a `shopping_list` tool. A receipt's photos (shrunk in the browser to what Claude reads, at most 1568 pixels a side) go to Claude, through the relay with the plan, with a JSON schema for the answer; the draft is checked (`draftFrom`: real list ids only, a sensible day, cents) and shown to the household, and nothing is saved until they save it. Photos aren't kept. Every change emits `shopping:changed`.
- Undo and follow-ups (`nlp/undo.ts`, `activity/undo-journal.ts`): work run with an `undo` key in its Activity context (a speaker, `voice:<name>`, or `chat:<user id>`, with a command id per request) has each switch noted in memory as it's recorded. Within 2 minutes, "undo that" puts back what the last command switched, if its Activity row is still the device's last; a length of time, "…too" or "not that one, …" follow it up. Checked in the voice route before music and in Chat's rules before lyrics.
- The HomeHub plan (`nlp/ai-choice.ts`, `routes/ai.ts`): with `mode: plan`, every Claude call (`understand.ts`, `claude-chat.ts`, `question-reader.ts`, `lyrics/explain.ts`) uses the Anthropic SDK with `baseURL` set to the relay (`HOMEHUB_RELAY_URL`) and the box's plan code as its key (`anthropicOptions`). The relay, a private Lambda on AWS (homehub-relay), checks the code's hash, keeps per-home and whole-service monthly caps and rate limits in DynamoDB, passes only the request fields HomeHub sends (and only the box's own tools, no server tools) to Claude Haiku 5.5, from Anthropic's API with the relay's own key (Amazon Bedrock is a switchable alternative), and answers in Anthropic's format, so failures fall back to the Pi's model exactly as with an own key. Signing up (`nlp/plan-signup.ts`): the box asks the relay for a one-time link and keeps its claim secret; Settings opens the relay's sign-up page (yearly or monthly, Stripe Checkout); Stripe's webhook tells the relay it's paid, which makes the home tied to the subscription; the box, asking every 15 seconds with the claim secret, gets its plan code once. Stripe's notices keep the plan on or off afterwards (cancelled at the end of the paid period, off at once on a chargeback), and its customer portal handles the card and cancelling.

### `mcp-server` — @modelcontextprotocol/sdk

- Exposes plug controls as MCP tools over StreamableHTTP transport
- Allows external AI agents (Claude Desktop, Cursor, custom bots) to control the hub
- Tool registry: `list_devices`, `set_power_state`, `play_music` and `page` (music and the intercom said in a way the rules don't read, such as 廚房喇叭唱沉默是金; done at once, the same way as when the rules read them, with HomeHub's own answer as the reply; only with a message or a song from the user's own words, nlp/grounded.ts, so the AI never announces or plays something made up), `set_thermostat` (the target temperature, inside the thermostat's allowed range; with Claude it becomes a "Should I set …?" question, done on a yes), `get_energy_metrics`, `get_openings` (read only: garage doors and the alarm's doors and windows, from `home/openings.ts`, which also tells everyone when a garage door is left open after dark), `get_low_batteries` (read only: alarm sensors and Ring battery cameras, from `devices/batteries.ts`, which also tells everyone by notification once when a battery goes low and a week later if it still is), `get_all_states`, `create_schedule`, `get_sunrise_sunset`, `get_weather` (Open-Meteo, `home/weather.ts`). The robot vacuum's learnt rooms and what it's doing are answered by rules in `nlp/vacuum-question.ts` (read only), by voice and in Chat, before any model. The time, the date and the weather are also answered by rules in `nlp/questions.ts`, before any model

### `scheduler` — Node.js v24

- Two trigger types:
  - **Cron**: `node-cron` for fixed time schedules
  - **Solar**: `suncalc` computes sunrise/sunset/dusk/dawn from lat/lon, re-scheduled daily at midnight
- Persists all schedules to SQLite
- Posts to backend REST API to execute plug actions at trigger time (`/internal/devices/:id/execute`), or to run a scene (`/internal/scenes/:id/run`) for a schedule that runs one. A schedule has a `device_id` or a `scene_id`, never both; the backend runs a scheduled scene with the voice speaker's rules, leaves held devices alone and never arms the alarm

### `ollama` — Local LLM

- Only with the `local-ai` compose profile (`COMPOSE_PROFILES=local-ai` in `.env`, set by the installer on a new HomeHub), for Chat's **This HomeHub** mode. A HomeHub using Claude leaves it out for about 3 GB more memory; the backend doesn't wait for it, and loads its model and checks it on the Health page only in that mode (`aiMode() === 'local'`)
- Runs entirely on-device, no external API calls
- Exposes OpenAI-compatible API at `:11434`
- Used for natural language commands with native tool calling
- Recommended models for Raspberry Pi 5:
  - `llama3.2:3b` — fast, good tool calling, low RAM
  - `qwen2.5:7b` — better reasoning, ~5GB RAM
- Model weights persisted to `/data/ollama` volume

### `tailscale` — Remote Access Sidecar

- WireGuard-based mesh VPN — no port forwarding, works behind CGNAT
- Option A: **Tailscale** free tier (up to 20 devices, minimal metadata to Tailscale Inc.)
- Option B: **Headscale** — fully self-hosted coordination server, zero external dependency
- The frontend and backend are accessed over the tailnet IP from outside the home

---

## Data Flow

### Manual Toggle (UI → Plug)

```
User clicks toggle
  → Angular POST /api/devices/:id/on
  → backend: tplink-smarthome-api.setPowerState()
  → Kasa plug (TCP)
  → backend: Socket.io broadcast new state
  → All connected Angular clients update live
```

### Natural Language Command

```
User types (Chat), or says to Siri (POST /api/siri with a Siri key; or POST /api/siri/audio with a
recording, heard first by the voice bridge on 127.0.0.1:39501 in the language the Shortcut names)
  → Angular POST /api/nlp/stream { message, history }
  → backend (nlp.service.ts), first that answers:
      1. a yes/no to the question HomeHub just asked
      2. HomeHub's own rules (first, for speed; a doubtful answer gives way to the AI: nlp/doubt.ts, so far the weather or a room's temperature now, answering what names a room with a thermostat and a number, when Claude is in use): commands, timers, scenes, the time, weather, temperatures, what's on, whether a garage door is open or a light on (asked in any of the four languages, before the commands so a question is never read as one); a thermostat's temperature (nlp/thermostat-command.ts: "set the kitchen to 69", 廚房調到69度, "make it warmer upstairs", through changeThermostat, so never beyond the thermostat's allowed range and never off); music on the Sonos speakers (nlp/music.ts: "play … in the kitchen", next, louder, volume, pause), found in Sonos Favorites, then the asker's Spotify library, then a Spotify search, and played through Sonos (sonos/play.ts), or, for a room no Sonos is in, on a Spotify Connect speaker such as a Google or Echo speaker (spotify/connect.ts: Spotify's Web API player, which needs Premium; the Music page's Google & Echo card uses the same, through /api/spotify/speakers, with the signed-in person's own Spotify only); the intercom (family/page.ts: "tell the kitchen dinner is ready", "reply …"); the shopping list (family/shopping.ts: "add milk to the shopping list", 加牛奶落購物清單, "what's on the shopping list?"), said on the voice speakers as an announcement and on Sonos (sonos/clip.ts: speech from the voice bridge, then what was playing put back), and to a paged person's phone
      3. a question about using HomeHub ("how does SOS work?"): help.ts, from the user guide. Before the rules, "show me music commands" or "what can I say?" is answered by command-list.ts: grouped examples with this home's names, each one checked against the rules in its tests
         (src/nlp/guide-sections.ts) and this home's setup, with buttons to screens;
         with Claude, Claude answers from the guide's sections and can set it up
      4. the AI model fills in a form: "Should I turn on …?", done on a yes
      5. Claude Haiku (household key) or Ollama with tools: schedules, reminders, check-ins, lookups
  → answer streamed back to the Chat UI (Siri gets it as plain text to speak)
```

### Solar Schedule (daily)

```
Scheduler: midnight cron fires
  → suncalc.getTimes(tomorrow, lat, lon)
  → computes sunset time (e.g. 19:42)
  → node-cron.schedule('42 19 * * *', () => POST /api/devices/porch/on)
  → next day at 19:42 → plug turns on
```

### Remote Access

```
User on mobile (outside home)
  → connects via Tailscale app
  → traffic routes peer-to-peer over WireGuard to Pi tailnet IP
  → hits frontend :4200 or backend :3000 directly on tailnet
  → JWT auth still required (defense in depth)
```

On this HomeHub, `tailscale serve` on the Pi gives `https://….ts.net` and passes requests to the frontend's nginx on :4200, adding the phone's tailnet address to `X-Forwarded-For`. nginx sets `X-Real-IP` to whoever connected to it (192.168… on home Wi-Fi). The backend's `auth/where.ts` reads these, but only from nginx or the Pi itself, to tell `home` from `tailscale`. A request that reached nginx through Docker's port forwarder (`tailscale serve`, or anything over IPv6) is never `home`, since its forwarded address could be written by the phone. Ticking Home Wi-Fi only also closes that person's open Socket.io connections that aren't at home. Settings → People shows each person's last use and place, and **Home Wi-Fi only** (`users.home_only`, `auth/home-only.ts`) refuses a member's `/api`, sign-in, refresh, Socket.io and Siri away from home. Admins are never limited.

---

## Authentication

- No external identity provider — fully self-hosted
- Accounts stored in SQLite with `bcrypt`-hashed passwords
- **Roles:**
  - `admin` — full access: manage users, devices, schedules, settings
  - `member` — can toggle plugs, use chat, view schedules/energy
- Token strategy: short-lived JWT access token + rotating refresh token in `httpOnly` cookie
- Admin creates household member accounts from the Settings UI (no self-registration)
- A forgotten password is reset on the HomeHub computer: `docker exec -it homehub-backend-1 node dist/cli/reset-password.js <name>` (`src/cli/reset-password.ts`). There's no emailed reset link, since that would let anyone with the email account in. The command writes the setting `password_reset_at`, and the next sign-in clears the in-memory login limiter when it sees it change (`auth/password-reset.ts`)
- Siri keys (`hhs_…`, one per iPhone or iPad) sign a Shortcut in to `POST /api/siri` and `POST /api/siri/audio` only, as their owner with a family login; only a hash is stored, and wrong keys are rate-limited

---

## Storage

Single SQLite file at `/data/db.sqlite` (mounted volume, survives container restarts).

Tables:
- `users` — id, name, hashed_password, role, created_at
- `devices` — id, alias, ip, model, icon
- `schedules` — id, device_id, trigger_type (cron|solar), trigger_value, state (on|off), enabled, label
- `energy_readings` — id, device_id, wattage, voltage, current, recorded_at

---

## Port Map

| Service | Internal Port | Exposed to Host |
|---|---|---|
| frontend | 80 | 4200 |
| backend | 3000 | 3000 |
| mcp-server | 3001 | 3001 (tailnet only) |
| ollama | 11434 | 11434 (internal only) |
| tailscale | 41641 | host network |
| backend: Matter bridge | 5541 (UDP), when sharing is on | host network |
| voice-bridge: spoken replies for the speakers | 39500 | host network |
| voice-bridge: Siri recordings, speech for pages on Sonos (`/speech`, with the chosen chime) chimes to hear in Settings (`/chime`), false wakes kept for training (`/false-wakes`, `/false-wakes/clip`, `/false-wakes.zip`, `/false-wakes/delete`, `/false-wakes/clear`), and wake word recordings made through a speaker (`/wake-recordings`, `/wake-recordings/start`, `/wake-recordings/stop`, `/wake-recordings/clip`, `/wake-recordings.zip`, `/wake-recordings/delete`, `/wake-recordings/clear`), from the backend | 39501 | 127.0.0.1 only |

Ollama is **not** exposed outside the Pi — only the backend calls it internally.
MCP server is accessible on the tailnet for external AI agent use.

---

## Technology Versions

| Technology | Version |
|---|---|
| Node.js | v24 LTS |
| Angular | v21 |
| TypeScript | v5.7+ |
| SQLite driver | `better-sqlite3` |
| tplink-smarthome-api | latest |
| suncalc | latest |
| @modelcontextprotocol/sdk | latest |
| Docker Compose | v2 |
| Ollama | latest |
| Tailscale | latest |
