# HomeHub API Specification

Base URL: `http://<pi-ip>:3000`
Auth: `Authorization: Bearer <access_token>` on all routes except `/health` and `/api/auth/*`

---

## Health

### `GET /health`
Public. Returns service status.

**Response 200**
```json
{ "status": "ok", "version": "1.0.0" }
```

---

## Auth

### `POST /api/auth/login`
**Body**
```json
{ "username": "admin", "password": "secret" }
```
**Response 200**
```json
{
  "accessToken": "<jwt>",
  "user": { "id": 1, "name": "admin", "role": "admin", "uiLang": "en" }
}
```
`uiLang` is the language of their Shopping page and Shop mode (`en`, `yue`, `zh` or `vi`; see `PUT /api/users/:id/ui-lang`); setup, join and refresh send the same `user`.

Sets `httpOnly` cookie: `refreshToken=<jwt>; Path=/api/auth/refresh; SameSite=Strict`

**Response 401**
```json
{ "error": "Invalid credentials" }
```

---

### `POST /api/auth/refresh`
Reads `refreshToken` cookie. Returns new access token.

**Response 200**
```json
{ "accessToken": "<new-jwt>" }
```

---

### `POST /api/auth/logout`
Clears refresh token cookie.

**Response 204** — no body

---

### `GET /api/auth/setup`
Public. Whether HomeHub still needs its first admin account.

**Response 200**
```json
{ "needed": true }
```

---

### `POST /api/auth/setup`
Public, and works only while there are no users. Creates the first admin and signs them in, like `/login`.

**Body**
```json
{ "username": "admin", "password": "at-least-8-characters" }
```

**Response 201** — same as `/login`. **400** for a missing username or a password under 8 characters. **409** `ALREADY_SET_UP` once any user exists.

With `ADMIN_PASSWORD` set in the environment, the backend creates that admin on first start instead, so setup is never needed.

---

### `POST /api/auth/invite`
Public. Whether a family invite code still works. The code is sent in the body, never the URL, so it stays out of logs.

**Body** `{ "code": "…" }`

**Response 200** `{ "expiresAt": "2026-11-05T14:57:00.000Z" }`. **404** `INVALID_INVITE` for an unknown code; **410** once it's canceled, expired or used up. Failed checks count against the login rate limit (**429**).

---

### `POST /api/auth/join`
Public. Creates a family (member) login from an invite and signs it in, like `/login`.

**Body** `{ "code": "…", "username": "Mom", "password": "at-least-8-characters" }`

**Response 201** — same as `/login`. **400** for a missing name or a short password, **409** `CONFLICT` when the name is taken (ignoring case), **404**/**410** as above.

---

### `/api/lock` — the signed-in person's own PIN
The PIN that locks their phones and the wall display, and that turning a thermostat off asks for (`auth/lock-pin.ts`, `routes/lock.ts`). Kept hashed in `users.lock_pin` as `<digits>:<bcrypt hash>`.
- `GET /api/lock` → `{ set, length }`: whether they have one, and how many digits.
- `PUT /api/lock` `{ pin, current?, password? }` → `{ set: true, length }`: set one (4 to 8 digits, not repeated or consecutive digits), or change it with the PIN now (`current`) or, when it's forgotten, the account's password (`password`).
- `POST /api/lock/check` `{ pin }` → `{ ok: true }`: opens a locked screen.
- `DELETE /api/lock` `{ current?, password? }` → `{ set: false }`: remove it, proved the same way.

A wrong PIN or password is **403** with `code: "LOCK_PIN"` and `retryAfterSeconds` (never 401, which the app reads as a lapsed sign-in). Wrong PINs and wrong passwords are counted apart, each try counted before it's checked so tries sent together can't slip past: after 5 of either, a wait of a minute, doubling up to 15 minutes, answered with **429** until it's over; a right PIN clears only the PIN's count, and a right password only the password's.

### `/internal/*`
Every route requires `X-Internal-Key` (compared in constant time; **401** when wrong). After 10 wrong keys from one address within an hour, that address gets **429** `RATE_LIMITED` with `Retry-After` for 1 minute, doubling with each further miss up to 15 minutes, whatever key it sends (`middleware/internal.ts`, 2026-12-25). This machine (127.0.0.1, ::1) and Docker networks (172.16.0.0/12), where HomeHub's own services run, are never held back.

### `POST /internal/service-token`
Requires `X-Internal-Key`. Returns `{ accessToken }` for the first admin account; the MCP server signs in with it. **503** `NOT_SET_UP` before any admin exists.

---

## Devices

Any signed-in user can list devices, switch them, and set or cancel timers. Adding, editing, deleting, probing and discovering devices is `admin` only.

Passwords and keys in `driverConfig`, such as a Shelly's `auth.pass` or a Tuya `key`, are never returned. `savedSecrets` lists which are saved, for example `["auth.pass"]`. A `PATCH` whose `driverConfig` leaves a saved secret out, or blank, keeps it. Removing the object that holds it, such as `auth`, removes it.

### `GET /api/devices`
Returns all configured devices with current state.

**Response 200**
```json
[
  {
    "id": 1,
    "alias": "living-room-lamp",
    "ip": "192.168.1.101",
    "model": "HS103",
    "state": true,
    "online": true,
    "wattage": 42.3,
    "kind": "switch",
    "timers": { "on": [60, 120, 240], "off": [15, 30, 60, 120, 240] }
  }
]
```

`kind` is the device's kind from the device kinds table (`devices/kinds.ts`): `switch` (lights, plugs and switches), `door` (a garage door opener), `camera`, `speaker`, `vacuum`, `thermostat` or `tv`. `timers` are the minutes its tile offers while on ("Turn off after", "Close after", "Send home after") and while off ("Keep off for"); both are empty for a thermostat.

---

### `GET /api/devices/nickname-suggestions`
Cantonese, Mandarin and Vietnamese nicknames HomeHub suggests for each device, in the languages ticked in Settings → Voice control, made from the device's English names with a built-in word list. Names a device already has are left out. Nothing is saved: add them with `PATCH /api/devices/:id`.

`needsName` marks a Cantonese one that needs a person's Chinese name in front of `text`. A person's Chinese name is learned from nicknames already given (卓希房燈 on "Brenden's room lights").

**Response 200**
```json
{
  "languages": ["yue", "vi"],
  "suggestions": {
    "4": [
      { "text": "đèn bếp", "lang": "vi", "from": "Kitchen lights" },
      { "text": "đèn nhà bếp", "lang": "vi", "from": "Kitchen lights" }
    ],
    "6": [{ "text": "床頭燈", "lang": "yue", "from": "Ethan's bedside lamp", "needsName": "Ethan" }]
  }
}
```

---

### `GET /api/devices/:id`
`:id` is device alias (e.g. `living-room-lamp`) or numeric id.

**Response 200**
```json
{
  "id": 1,
  "alias": "living-room-lamp",
  "ip": "192.168.1.101",
  "model": "HS103",
  "state": true,
  "online": true,
  "wattage": 42.3
}
```
**Response 404**
```json
{ "error": "Device not found" }
```

---

### `GET /api/devices/:id/help`
What to check when the device isn't answering: the steps Health lists for it (backend `system/device-help.ts`), for anyone signed in. The app shows them when an offline device is tapped (not on the wall display). `:id` is the numeric id.

**Response 200**
```json
{
  "id": 2, "alias": "Porch", "kind": "Kasa plug", "online": false,
  "silentFor": "5 hours",
  "movedTo": "10.0.0.61",
  "steps": ["Check it has power: …", "Look for it in the Kasa app. …", "…"],
  "guide": "https://github.com/foodisready/homehub/blob/main/docs/USER_GUIDE.md#kasa-plugs"
}
```
`silentFor` is null under an hour; `movedTo` is null unless the device's hardware address answers at another address now. **404** `DEVICE_NOT_FOUND`.

---

### `POST /api/devices/:id/on`
Turns device on.

**Response 200**
```json
{ "alias": "living-room-lamp", "state": true }
```

---

### `POST /api/devices/:id/off`
Turns device off.

**Response 200**
```json
{ "alias": "living-room-lamp", "state": false }
```

Turning a device on or off by hand cancels any timer on it.

---

### `POST /api/devices/:id/override`
Sets a timer and blocks schedules until it ends. With `state: true`, the device turns off when the timer ends, even if the backend restarted in between. With `state: false`, it's only protected from schedules.

**Request**
```json
{ "state": true, "durationMinutes": 60 }
```

**Response 200:** the updated device, including `overrideState` and `overrideUntil`.

---

### `DELETE /api/devices/:id/override`
Cancels the timer and leaves the device as it is.

**Response 204**

---

### `GET /api/nlp/stats`
Shows how many of the last 1,000 Chat messages the rules answered, and the latest messages they passed to the model. `voice` covers the last 1,000 spoken commands and lists the latest misses as speech recognition heard them.

**Response 200**
```json
{
  "total": 12, "rules": 9, "model": 3,
  "recentModel": [{ "text": "lights out", "createdAt": "2026-11-01T01:00:00Z" }],
  "voice": {
    "total": 8, "understood": 7, "missed": 1,
    "recentMissed": [{ "text": "office lamp", "createdAt": "2026-11-01T13:05:46Z" }]
  }
}
```

---

### `GET /api/nlp/misses` — `admin` only
Commands neither the rules nor anyone has dealt with yet, newest first, one per wording: voice commands that weren't understood, Chat messages the rules passed to the model, and Chat answers marked 👎. Each has `source` (`voice`, `chat` or `feedback`), `id`, `text`, `createdAt`, the suggested `phrase` to teach and its `kind` (`device` or `scene`). A `feedback` one also has `answer`, `meant` and `userName`, and is listed in place of a plain miss with the same wording. `POST /api/nlp/teach` and `POST /api/nlp/misses/dismiss` take any of the three sources; a taught or dismissed 👎 stays in `GET /api/nlp/feedback`.

### `POST /api/nlp/teach` — `admin` only
Body: `{ source, id, phrase, deviceIds }` or `{ source, id, phrase, sceneId }`. Saves `phrase` as a nickname on each device, or as another name for the scene, then checks HomeHub now reads it that way. If it wouldn't, for example because the phrase is another device's or a room's name, nothing is saved and the response is `400` with the reason. On success the miss, and any with the same wording, leave the list. Returns `{ phrase, devices }` or `{ phrase, scene }`.

### `POST /api/nlp/misses/dismiss` — `admin` only
Body: `{ source, id }`. Leaves that miss, and any with the same wording, out of the list. **Response 204**

### `POST /api/nlp/feedback` — anyone signed in
👎 on a Chat answer. Body: `{ said, answer, by?, meant? }`: what was said (up to 500 characters), HomeHub's answer (2,000), who answered (`rules` or `model`; anything else is dropped) and, optionally, what they meant (500). **Response 201** `{ id }`; `400` without `said` and `answer`. Only that an answer was marked is logged, not the words.

### `GET /api/nlp/feedback` — `admin` only
The answers marked wrong, newest first, up to 50: `[{ id, said, answer, handledBy, meant, createdAt, userName }]`.

### `GET /api/nlp/replies` — `admin` only
What voice and Chat say after a command. Returns `{ moments, builtIn, chosen, maxCustom, maxLength }`:
- `moments`: `on`, `off`, `timer`, `scene` and `not_understood`, each with its fill-ins (`{device}`, `{minutes}`, `{scene}`) and the one every reply must include.
- `builtIn`: the built-in lines, each `{ id, moment, style, text }`, where `style` is `plain`, `friendly` or `funny`.
- `chosen`: for each moment, `{ builtIn: [ids], custom: [text] }`. Until an admin saves, only the plain line is chosen.

HomeHub picks one chosen line at random each time; with none chosen it uses the plain line. Protected devices, failures and "which one?" questions always use plain wording.

### `PUT /api/nlp/replies` — `admin` only
Body: the `chosen` object. Up to `maxCustom` of your own lines per moment, each under `maxLength` characters, using only that moment's fill-ins and including its required one. Otherwise `400` with code `REPLY_ERROR`, and nothing is saved. Returns `{ chosen }`.

---

### `GET /api/devices/:id/energy`
Live energy metrics. Only available on HS110, KP115 models. Returns `null` values for non-energy models.

**Response 200**
```json
{
  "alias": "office-lamp",
  "wattage": 8.5,
  "voltage": 121.2,
  "current": 0.07,
  "totalKwh": 12.4,
  "recordedAt": "2026-03-12T18:00:00Z"
}
```

---

### `GET /api/devices/:id/energy/history`
**Query params:** `range=24h|7d|30d` (default: `24h`)

**Response 200**
```json
{
  "alias": "office-lamp",
  "range": "24h",
  "readings": [
    { "wattage": 8.5, "voltage": 121.2, "current": 0.07, "recordedAt": "2026-03-12T17:00:00Z" },
    { "wattage": 0.0, "voltage": 0.0, "current": 0.0, "recordedAt": "2026-03-12T18:00:00Z" }
  ]
}
```

---

### `POST /api/devices` — `admin` only
Register a device manually (for when discovery is not used).

**Body**
```json
{ "alias": "office-lamp", "ip": "192.168.1.102", "model": "KP115" }
```
**Response 201**
```json
{ "id": 2, "alias": "office-lamp", "ip": "192.168.1.102", "model": "KP115" }
```

---

### `PATCH /api/devices/:id` — `admin` only
Update alias, IP or MAC address.

**Body** (all fields optional)
```json
{ "alias": "new-alias", "ip": "192.168.1.103", "mac": "74FECE3576FD" }
```
**Response 200** — updated device object

**Response 409** — another device already uses that alias or IP

---

### `DELETE /api/devices/:id` — `admin` only
**Response 204** — no body

---

Devices also have a `room`, a name or `null`, which can be set on `POST /api/devices` and `PATCH /api/devices/:id`. An empty value clears it.

### `POST /api/devices/discover` — `admin` only
Triggers subnet broadcast discovery. Returns found devices (not yet saved). Kasa results include `mac`. A result for a registered device now at a different IP includes `moved`; apply it with `PATCH /api/devices/:id`. Registered Kasa devices found at their stored IP under the same name have their MAC saved automatically.

A device HomeHub found but can't log in to includes `needsLogin: true`. Newer Kasa plugs need the TP-Link account they were set up with, saved with `PUT /api/kasa/login`. Their results include `driverConfig: { "protocol": "klap" }`, which must be sent when registering them. Until the login works they're listed as `Kasa plug` plus the last four MAC characters. A Shelly login is stored per device in `driverConfig.auth`.

### `POST /api/matter/pair` — `admin` only
Pairs a Matter device that another Matter app has just shared, and adds each part that switches on and off as a device with `driverType: "matter"`.

**Body** `{ "code": "3497-011-2332" }`: the 11-digit manual code (spaces and dashes allowed), or QR code text starting `MT:`.

**Response 201** `{ "devices": [{ "id": 12, "alias": "Eve Energy" }] }`. Errors use code `MATTER_PAIRING_FAILED`: **400** for a malformed code or one the device refused, **404** when no device is waiting with that code, **409** while another pairing is running, **422** when the device has nothing HomeHub can switch (it's unpaired again), **502** for other failures. Pairing can take up to a minute.

Matter devices store `ip` as `matter:<node>:<endpoint>`, and `driverConfig` as `{ nodeId, endpoint, vendor, product }`. Deleting the last device of a node unpairs the node.

### Sharing with Alexa, Google & Apple Home (Matter bridge) — `admin` only

HomeHub appears as a Matter bridge, with each shared device behind it. Every route below answers with the same view:

```json
{
  "enabled": true, "running": true, "error": null,
  "pairing": { "qr": "MT:…", "manual": "34970112332" },
  "apps": [{ "index": 1, "name": "Apple Home" }],
  "port": 5541,
  "devices": [{ "id": 3, "alias": "Kitchen ceiling lights", "shared": true, "kind": "light", "guessedKind": "light", "block": null }]
}
```

`pairing` is present only while an app can pair: before any has, or for 15 minutes after `POST /pairing`. `apps[].name` is Apple Home, Google Home, Alexa or SmartThings from the app's Matter vendor ID, else its own label. `block` says why a device can't be shared: `garage`, `camera`, `protected` (marked protected, a water valve, or a leak sensor's shutoff), `matter` (already a Matter device) or `unsupported` (not a plain on/off light or plug). Failures from the bridge itself are **503** `BRIDGE_FAILED`.

- `GET /api/matter-bridge`: the view. Doesn't load matter.js while sharing is off.
- `PUT /api/matter-bridge` `{ "enabled": boolean }`: turn sharing on (starts the bridge) or off (stops it, keeping pairings).
- `PUT /api/matter-bridge/devices/:id` `{ "shared"?: boolean, "kind"?: "light" | "plug" | null, "name"?: string | null }`: share a device or not, what it shows as (`null` goes back to the guess), and its name in the other apps (`name`: at most 32 bytes, Matter's limit; empty, `null` or the device's own name clears it). Each device in the view has `appName`, `null` when the apps get its own name. **400** for a longer name; **409** `NOT_SHAREABLE` with `block` for a blocked device. Connected apps are named from their vendor ID: Apple Home (0x1349), Apple Home (iCloud Keychain) (0x1384, Apple's own second pairing), Google Home, Alexa, SmartThings.
- `PUT /api/matter-bridge/devices` `{ "shared": boolean }`: share every device that may be shared, or none. Blocked devices are left as they are. Each device in the view also has `unnamed`: true when it's still named by its IP address.
- `POST /api/matter-bridge/pairing`: "Add another app": the code works again for 15 minutes. **409** `SHARING_OFF` while off.
- `DELETE /api/matter-bridge/apps/:index`: disconnect one app.
- `POST /api/matter-bridge/reset`: disconnect every app and make a new code.

A command from an app goes through `applyPower`, as the dashboard's does, and is recorded in Activity with `source: "linked"` and `detail` the app's name. It's refused (Matter status UnsupportedAccess) when the device is no longer shared or has become protected.

---

### `GET /api/kasa/login` — `admin` only
Returns `{ "username": string | null, "count": number }`: the newest login's email, and how many logins are kept. The password is never returned.

### `PUT /api/kasa/login` — `admin` only
Body: `{ "username": string, "password": string, "ip"?: string }`. Checks the login on the plug at `ip` (only an address HomeHub knows as a plug that needs a login), or else on each such plug until one accepts it, then saves it as the newest. Up to four older logins are kept and still tried, newest first, because plugs keep the account password they last synced and can disagree. Returns `{ username, verified }`, where `verified` is false if no plug answered. Returns `422` with `KASA_LOGIN_REJECTED` if the plug (or every plug that answered) refuses it, and nothing is saved. HomeHub stores hashes of the logins, not the passwords. When connecting, it also tries the logins a plug not yet linked to an account uses.

### `DELETE /api/kasa/login` — `admin` only
Forgets every saved login.

### `/api/motion` — `admin` only
Motion rules turn a light off after a room has had no motion for `offAfterMinutes`, and turn it on when motion starts if `turnOnWithMotion` is true. A rule does nothing until its sensor first reports.

- `GET /api/motion` lists rules.
- `POST /api/motion` takes `{ name, deviceId, offAfterMinutes, turnOnWithMotion }`. Protected devices are refused.
- `PATCH /api/motion/:id` takes any of `{ name, deviceId, offAfterMinutes, turnOnWithMotion, turnOnWhen, darkBelowLux, sunOffsetMinutes, hoursFrom, hoursTo }`. The sensor doesn't need reconnecting.
  - `turnOnWhen` is when motion may turn the light on: `always` (default), `dark` (the sensor's light reading is below `darkBelowLux`, 1–10000, default 100; needs a connected sensor), `sun` (from `sunOffsetMinutes`, 0–180, before sunset until that long after sunrise) or `hours` (from `hoursFrom` until `hoursTo`, `HH:MM`, running past midnight when the end is earlier).
  - Each rule in `GET` also has `lastLux` and `lastLuxAt` (the sensor's last reading), `skipped` (`{ at, reason }` when the last motion left the light off), and `sunToday` (`{ darkFrom, darkUntil, located }`, or null where the sun doesn't set).
- `DELETE /api/motion/:id` removes a rule.
- `POST /api/motion/:id/connect` takes `{ sensorIp, username, password }` and sets a Gen 1 Shelly Motion's `motion_on` and `motion_off` actions. The login is saved unless the sensor rejects it, a blank password reuses the saved one, and the password is never returned.

### `POST /api/motion/discover` — `admin` only
Searches the network for Shelly Motion sensors. **200** `[{ "ip": "192.168.1.60", "name": "shellymotionsensor-60A423", "model": "SHMOS-01", "needsLogin": true, "usedBy": "Kitchen" }]`, where `usedBy` is the rule already using that sensor, or `null`. Sleeping sensors answer only after their button is pressed.

`POST /api/devices/discover` leaves out Shelly sensor-only models (motion, H&T, door/window, flood, smoke, button) and any address a motion rule uses as its sensor.

### `GET /motion/:token/on` and `GET /motion/:token/off`
Called by the sensor. The token is the auth, so these need no login. Returns `204`, or `404` for an unknown token.

### `/api/wave` — `admin` only
Wave sensors: a gesture sensor that says `swipe_right`, `swipe_left`, `hold` or `push` (the time-of-flight sensor only), and what each gesture does. HomeHub keeps the sensor's event stream (`GET http://<host>/events`, user `homehub` and the sensor's password) open, and runs the gesture's action on the active HomeHub only.

- `GET /api/wave` lists sensors: `[{ "id": 1, "name": "Kitchen island", "host": "192.168.1.50", "hasPassword": true, "status": "connected", "lastGesture": "swipe_right", "lastGestureAt": "2026-12-06T21:04:57.000Z", "gestures": { "swipe_right": { "deviceIds": [4], "power": "on", "sceneId": null }, "swipe_left": { "deviceIds": [4, 7], "power": "off", "sceneId": 2 }, "hold": null, "push": null } }]`. `status` is `connecting`, `connected`, `unreachable` or `wrong-password`. The password is never returned.
- `GET /api/wave/found` lists wave sensors on the home network that aren't added yet: `[{ "name": "homehub-wave-2c2d64", "address": "192.168.86.248", "mac": "B81F3F2C2D64" }]`. HomeHub asks the network (multicast DNS, `_esphomelib._tcp`) when this is called, at most every 20 seconds, and the first call waits 1.5 s for answers. Only names starting `homehub-wave`, at addresses on the home network, not already added by address, name or hardware address (`mac`, or `null`), and heard within 10 minutes.
- `POST /api/wave` takes `{ name, host, password }`; `host` is an address or name, with an optional port. **201** with the sensor.
- `PATCH /api/wave/:id` takes any of `{ name, host, password }`. A blank password keeps the saved one. A new address or password reconnects.
- `PUT /api/wave/:id/gestures/:gesture` takes `{ deviceIds, power, sceneId }`: up to 20 devices switched together (`power` is `on`, `off` or `toggle`; `toggle` turns them all off when any is on) and a scene run first, either or both; no devices and no scene, or `{}`, for nothing. `{ deviceId, power }` and `{ sceneId }` alone are still taken. Each gesture in a sensor's `gestures` is `{ deviceIds, power, sceneId }` or `null`. Protected devices are refused (`DEVICE_PROTECTED`). A scene runs as a schedule runs it: it never arms the alarm.
- `DELETE /api/wave/:id` removes a sensor and its gestures.

A gesture is sent to the app as the socket event `wave` `{ sensorId, gesture, at }`, and its switches are in Activity with source `wave` and the sensor's name as `detail`.

### `/api/body` — everyone in the household
The bathroom scale (`body/`): who steps on it, their weigh-ins and the 13 measures. An admin sees every person; anyone else sees themself and people linked to no account (children). `canEdit` is true for an admin and for the person's own account. Errors are `{ error, code }`: 400 `VALIDATION_ERROR`, 403 `FORBIDDEN`, 404 `NOT_FOUND` (also for a person you can't see).

- `GET /api/body` gives `{ unit, people, unclaimed, canAddAnyone, me: { userId, personId }, relays }`. `unit` is the household's (`lb` where temperatures are in °F, else `kg`). `unclaimed`: weigh-ins of the last 30 days nobody has been given, newest first, at most 20. `relays`: how many Bluetooth relays are set up.
- A person is `{ id, name, userId, sex, birthDate, heightCm, athlete, unit, canEdit, age, latest, ranges }`; `latest` is a reading or `null`; `ranges` are healthy bands `{ bmi, bodyFatPct, waterPct, visceralFat, skeletalMusclePct, proteinPct, subcutaneousFatPct, weightKg? }`, each `[low, high]`, for their age and sex; `weightKg` is BMI 18.5–25 at their height, for adults only. Claude's body tool gets the same as `healthyRanges`.
- A reading is `{ id, at, weightKg, resistance, guessed, personId, metrics }`. `resistance` is ohms between the feet, `null` with shoes on. `guessed`: given by weight, not by someone. `metrics` (`null` for an unclaimed one) is `{ bmi, bodyFatPct, fatFreeKg, waterPct, skeletalMusclePct, muscleKg, boneKg, proteinPct, subcutaneousFatPct, visceralFat, bmr, metabolicAge }`, worked out when read from the person's profile today; all but `bmi` are `null` without resistance.
- `GET /api/body/people/:id` gives one person. `GET /api/body/people/:id/readings?days=365` gives `{ readings }`, oldest first (`days` 0 for all, up to 3650). Each reading's `metrics` has every measure null but `bmi` for a person under 18, and for a weigh-in in shoes.
- `POST /api/body/people` takes `{ name, userId?, sex, birthDate, heightCm, athlete?, unit? }` (**201**). `sex` is `male` or `female`; `birthDate` `YYYY-MM-DD` (age 6 to 120); `heightCm` 90–250. Anyone but an admin can only make their own (`userId` left out or theirs); an admin may link any account without one, or none. One profile per account.
- `PATCH /api/body/people/:id` takes any of those; `DELETE /api/body/people/:id` (**204**) removes the person and their weigh-ins.
- `PATCH /api/body/weigh-ins/:id` takes `{ personId }` (a person, or `null` for "not me"): it's then no longer `guessed`. `DELETE /api/body/weigh-ins/:id` (**204**). Anyone may give or delete an unclaimed weigh-in; a person's own, only they or an admin.

- `GET /api/body/people/:id/wellbeing` gives the person's well-being goal (`body/wellbeing.ts`, `body/targets.ts`): `{ personId, canEdit, age, choices, goal: { goal, started } | null, past: [{ goal, started, ended }], targets, hasAccount }`, plus `limits: { protein, fluids, asked }`, `overrides`, `sharedWithAdmins`, `askPush`, `askSpeaker: { speaker, lang } | null` (`speaker` a key: `voice:<name>`, `cast:<Cast id>` or `sonos:<device id>`), `speakerChoices: [{ key, label, kind, listens }]` (the speakers there are now, labelled by room; only a `voice` one `listens`), `voiceLanguages` (voice control's, empty when it's off), `today` and `week` for whoever can change it. `goal` is one of `recomp`, `lose_slowly`, `gain`, `steady` (adults only), `active`, `energy`, `veg`; `choices` are those allowed at the person's age (none under 6). Each target is `{ key, lo, hi, unit, per, main, perMeal?, basis }`: `key` is `protein`, `water`, `movement`, `strength`, `balance`, `veg` or `sleep`; `lo`/`hi` are null when there's no number (`basis.kind` `ask-doctor` or `need-weigh-in`); `basis` is `per-kg` (`perKg`, `weightKg`, `adjusted`, `older`), `guide` (`guide`), or `own`. The person sees their own; admins see it only when `sharedWithAdmins`, and look after people without an account; anyone else gets **404**. An admin looking at a shared goal never gets the `protein` or `water` targets, which a doctor's limit or the person's own number can change. Changing a profile's `userId` (or deleting its account) deletes its goal, well-being profile and answers (database triggers).
- `today` (with a goal): `{ question: { id, topic, kind, text, choices: [{ key, label, serving?, grams? }], max?, hint?, aim?, day } | null, answered: [{ questionId, topic, text, answer, value, reply }], skipped, day, water: { n, max } | null }` (`hint`: what one counts as, such as "A glass is 8 oz (250 ml)…", for protein, water, fruit and veg, moving, strength, balance, sleep, sugary drinks and alcohol; `serving`: one serving of a food, as its `grams` count it, such as "palm-sized piece"; `value`: the answer itself, so hours can be added to a sleep answer by answering again; `aim`: for protein at a meal, the person's own `[lo, hi]` grams for one meal; `day`: the day the answer is about, yesterday for lunch, dinner, water and the rest asked about yesterday; `today.day`: home's today, where Log a meal and +1 a glass save; `today.water`: glasses of water today so far (`n`, up to `max`), null when the goal doesn't ask about water; `today.progress`: `[{ key, now, of, unit, per, today?, sleep? }]`, each of the person's targets (the goal's own first) as far as today has gone, or this week from Monday for a weekly one: `now` is protein grams from today's meals, glasses of water, servings of fruit and veg, last night's sleep hours (or only `sleep` when said without hours), minutes moving or days of strength or balance this week (null when nothing's been said); `of` the target's low end; `today` (weekly ones) whether today counts yet; `usual` (protein at a meal, here and in Fill in a day's items): `[{ foods, sizes?, text, grams }]`, what the person has had at that meal three times or more in six weeks, at the same sizes, most often first, two at most; a `scale` question's choices name each point, "4 · Good" for energy, "4 · A lot" for stress), one question a day picked by `body/daily.ts` (`question` null after 3 answers or "Skip today"). `kind` is `foods` (answer `{ foods: [keys], sizes? }` or `{ none: true }`; `sizes`, protein foods only, gives any food that wasn't one serving as `small` (½) or `large` (1½), such as `{ meat: 'small' }`), `count` (`{ n }`, 0 to `max`), `minutes` (`{ minutes }`, 0–600), `yesno` (`{ yes }`), `sleep` (`{ sleep: 'well' | 'ok' | 'badly', hours? }`, hours 0–14 to the half hour, if known; the reply compares them with what's suggested for the age), `amount` (`{ n }`, 0, 1 or 2 for 2+) or `scale` (`{ n }`, 1–5). `week`: `{ from, to, days: [{ day, answered }], rows: [{ topic, marks, met, asked, total?: { n, of, unit }, average?, aim?, near?, meals?, averageGrams? }] }`, Monday to Sunday, by the day each answer is about; `answered` is null for days still to come, and each mark is whether that answer reached its target (null where there's none). The protein row, with a meal aim, also has `aim` (the grams a meal counts from), `meals: [{ day, questionId, grams }]` in the same order as `marks` ("Not really" is 0), `near` (beside `marks`: under `aim` but two thirds of it or more) and `averageGrams` (rounded to 5). The foods include `rice` (rice or noodles, a bowl, 5 g). Neither is given to an admin looking at a shared goal.
- `POST /internal/voice/wellbeing/:id` `{ text, lang?, speaker }` (voice bridge): what a speaker heard while today's well-being question waited, listed in `/internal/voice/config`'s `asking` with `kind: 'wellbeing'` and the `speaker` that asked. Only an answer heard on that speaker is taken (otherwise **422**), so nobody in another room answers for the person; the bridge skips it while a check-in waits. HomeHub reads it (`body/spoken.ts`: numbers, minutes, foods, yes or no, sleep, "not me", in four languages, in `lang` when given, else the question's): `{ ok, say }` with what to say back in the question's language ("Thanks, noted.", nothing private), **422** when it isn't an answer (the bridge goes on as usual), **404** when it isn't asking any more. Asked once more after 5 minutes with no answer.
- `POST /api/body/people/:id/wellbeing/answers` `{ questionId, answer, via?: 'app' | 'push' }` answers today's question, or `answer: { skipped: true }` stops them for the day. Moving, strength and balance questions carry `activity` (`{ text, hint, choices: [{ key, label, ask? }], rest }`) and also take `answer: { activity: { walk?, stretch?, taichi?, strength?, sport? } }`, minutes each (strength 0; `{}` is a rest day), saved on all three the person is asked about (the other two as filled in); it gives the well-being back with the next question. Only the question being asked, or one already answered today (answering again changes it): otherwise **409**. **400** for an answer that doesn't fit, **403** for anyone but the person (or an admin, for someone without an account), **409** with no goal.
- `GET /api/body/people/:id/wellbeing/days/:day` a day to fill in by hand, today or one of the two before (`YYYY-MM-DD`, home time; otherwise **400**): `{ day, days: [today, yesterday, day before], counts: [{ day, answered, of }], items: [{ id, topic, kind, text, choices, max?, hint?, aim?, answer: answer | null, answerText }] }` (`counts`: how many of the day's questions each of the three days has answered; a meal's `answerText` ends with its grams, "· about 20 g"), the questions that go with the goal (not the weekly stress one), the goal's own first, each about that day ("Protein at dinner?").
- `GET /api/body/people/:id/wellbeing/progress/:day` the Today card for an earlier day (`YYYY-MM-DD`, up to today, home time; otherwise **400**): `{ day, progress }`, `progress` as in `today.progress`, each target as that day ended and the weekly ones from its Monday up to it, against today's targets. The Body page asks for it when the date bar shows a weigh-in from before today. Only for whoever can answer (the same **403**, **404** and **409**).
- `PUT /api/body/people/:id/wellbeing/days/:day/:questionId` `{ answer }` fills one in or changes it, in the same shapes as above; `answer: null` clears it. Stored with `via: 'fill'` against the day it's about, so it counts there in `week`, isn't one of the day's three questions, and the daily question doesn't ask it again. Gives `{ day, wellbeing }` back. **400** for another day, question or answer, and the same **403**, **404** and **409** as answering.
- `POST /api/body/people/:id/wellbeing/meal-photo` `{ photos: [{ data: base64, type: 'image/jpeg' | 'image/png' | 'image/webp' }] }` (1 or 2 of one dish) reads a meal with Claude: `{ dish, seen, foods: [{ food, grams }], veg, fruit, drinks: [{ drink, glasses, sweet }] }` for the whole plate (`food` a protein food key, `grams` of protein; `veg` and `fruit` servings, in halves, starchy vegetables included; `drinks` up to 4, `glasses` of 8 oz in halves up to 4, `sweet` for soda, juice, milk tea or sweetened coffee; no alcohol). Nothing is saved and the photo isn't kept: the app asks how much of it the person ate, shows what it will save, and on Save sends the meal's answer and adds fruit and veg, water and sweet drinks to the day with `PUT …/wellbeing/days/:day/:questionId`, each to what's there. Only for whoever can answer (the same **403**, **404** and **409**); **400** `BAD_PHOTO` or `NOT_FOOD`, **409** `NO_CLAUDE` without the plan or a key, **429** `TOO_MANY` (20 an hour each) or `OVER_LIMIT`, **502** `FAILED`.
- `POST /api/body/people/:id/wellbeing/meal-text` `{ text }` (up to 200 characters) reads a meal described in words, as the person's own portion: the same shape as `meal-photo`, plus `by`: `"claude"` when Claude read it, or `"words"` when HomeHub's own food words did (without Claude, or when Claude couldn't be asked): each protein food named at one usual serving, the vegetables named, no drinks. Nothing is saved, and the words aren't logged. **400** `BAD_TEXT` or `NOT_FOOD`, **409** `NO_CLAUDE` when there's no Claude and no food word in it, **429** or **502** when Claude couldn't read it and no food word was found. A protein answer may carry `note` (the meal in the person's words, up to 120 characters), kept with it and shown after its foods in `answerText`.
- `DELETE /api/body/people/:id/wellbeing/skip` takes back today's "Skip today" ("Ask me after all") and gives the well-being back, with today's question again. Same **403**, **404** and **409** as answering.
- `PATCH /api/body/people/:id/wellbeing` takes any of `{ goal (or null to stop), limits: { protein, fluids }, overrides: { protein?: 120, water?: null, ... }, sharedWithAdmins, askPush, askSpeaker: { speaker, lang } | null }` and gives the same. `askSpeaker`: the speaker that asks today's question after a fresh morning weigh-in matched to the person, with their name first, in `lang` (one of voice control's languages, else **400**; a bare name, as saved by v0.9.0, is a `voice:` key); for anyone the goal is for, account or not. A voice speaker listens for the answer, and no push is sent; a Google or Sonos speaker only says it (once, through the bridge's speech as pages are), and the push is still sent when `askPush` is on. `askPush` (on unless turned off, only for a profile with an account): after a fresh morning weigh-in matched to the person, a push to their own phones once a day with a question waiting, never with the weight (`askAfterWeighIn`, from `POST /internal/voice/weigh-ins`). A goal changed on the day it started replaces it; otherwise the old one is kept as `past`. `overrides` are 1 up to a sanity maximum per target (`null` removes one). Only the person (or an admin, for someone without an account) may change it: **403** for an admin looking at a shared goal.

The socket event `body:changed` (no payload) follows any weigh-in, profile, goal or change to one.

### `/api/ble-relays` — `admin` only
Bluetooth relays (`body/relays.ts`): ESPHome Bluetooth proxies the voice bridge reads the bathroom scale through, with their ESPHome API encryption key.

- `GET /api/ble-relays` lists `[{ id, name, host, hasKey, settingUp, keyByHomeHub, connected, error, reportedAt, scaleSeenAt, lastWeighInAt }]`. `connected` is what the voice bridge last reported (`null` until it does); `scaleSeenAt`, when the relay last heard the scale. `settingUp`: HomeHub made its key and the bridge hasn't given it to the relay yet (`error` then says why, such as the 15 minutes being over). `keyByHomeHub`: it was added from the network, with a key HomeHub made. The key is never returned.
- `GET /api/ble-relays/found` lists relays with HomeHub's firmware (`firmware/ble-relay`) the voice bridge heard on the network and not added yet: `[{ mac, device, address, provisionable, installedHere }]`. `device` is its network name (reached as `<device>.local`); `provisionable` is `false` when it already has a key; `installedHere`, it's the board installed from the Sensors page in the last hour. One whose name doesn't end with the end of its hardware address isn't listed, nor two that claim the same hardware address or name.
- `POST /api/ble-relays/installed` takes `{ device }` when the install dialog closes (the board's name from Improv, `homehub-ble-relay-xxxxxx`); **400** for any other name.
- `POST /api/ble-relays/adopt` takes `{ mac, name, mine? }` and adds a found relay with a random key HomeHub makes (**201**, as listed). **404** if it isn't on the network now; **409** `HAS_KEY` if it already has a key and must be reset first, or `NOT_INSTALLED_HERE` if it wasn't installed here and `mine: true` wasn't sent.
- `POST /api/ble-relays` takes `{ name, host, key }` (**201**), for a relay with its own firmware; `key` is its `api_key`, 44 characters of base64 ending in `=`. `PATCH /api/ble-relays/:id` takes any of them; a blank key keeps the saved one. `DELETE /api/ble-relays/:id` (**204**).

### `/api/ai` — `admin` only
Which AI reads what the rules don't. `GET /api/ai` gives `{ mode, keyHint, plan: { offered, linked, hint, signingUp, legal }, model, price, usage, monthlyLimitUsd, overLimit }`; `usage` is `{ month, requests, inputTokens, outputTokens, fallbacks, costUsd, lastError?, lastErrorAt?, lastOkAt?, problemNow }`, where `problemNow` says whether the last problem is still current (from the last 24 hours, with no answer from Claude since), the only time Settings shows it and `fallbacks`; `mode` is `local`, `plan` (the HomeHub plan: Claude Haiku through the relay, with the box's plan code) or `claude` (the household's own Anthropic key). `plan.offered` is true when the backend has `HOMEHUB_RELAY_URL` (HTTPS); `plan.legal` is then `{ terms, privacy }`, the plan's terms and privacy policy on the relay (`/terms`, `/privacy`), linked from Settings.

- `PUT /api/ai` takes any of `{ mode, apiKey, planCode, monthlyLimitUsd }`. `planCode` (`hhp_…`) is checked with the relay's `GET /v1/plan` before it's saved (`PLAN_REJECTED` with the reason); `mode: 'plan'` needs a saved code (`NO_PLAN`). Neither the code nor the key is ever sent back, only `…` and the last four characters.
- `GET /api/ai/plan` gives this month's use from the relay: `{ active, month, requests, costUsd, capUsd, billed }` (502 `PLAN_UNAVAILABLE` if it can't be asked). `billed` is true for a plan paid through the sign-up page.
- `POST /api/ai/plan/signup` asks the relay for a one-time sign-up link (relay `POST /v1/link`) and gives `{ url }`, the relay's sign-up page, for Settings to open (502 `SIGNUP_UNAVAILABLE` with the reason: not open yet, too many links, or unreachable; a `url` that isn't the relay's own `/link/` page is refused). The link's claim secret stays on this HomeHub (setting `homehub_plan_link_key`, hidden in backups). While it waits, `plan.signingUp` is true and HomeHub asks the relay every 15 seconds (relay `POST /v1/link/claim`, also after a restart) whether it's paid; once it is, the plan's code is saved and `mode` becomes `plan`.
- `POST /api/ai/plan/collect` asks once now and gives `{ status, view }`: `status` is `waiting`, `ready` (saved and chosen), `gone` (expired or collected already; the link is forgotten), `none` (nothing waiting) or `unreachable`; `view` is `GET /api/ai`'s. `DELETE /api/ai/plan/signup` stops waiting.
- `POST /api/ai/plan/billing` gives `{ url }`, Stripe's billing page (`https://billing.stripe.com/…`) for the card and cancelling (relay `POST /v1/plan/portal`; 502 `BILLING_UNAVAILABLE`, such as for a plan not paid through the sign-up page).
- `DELETE /api/ai/plan` forgets the code (with the plan chosen, back to `local`); `DELETE /api/ai/key` forgets the own key (with it chosen, back to `local`). `POST /api/ai/check` asks Anthropic about the own key.
- With the plan, Claude requests go to the relay exactly as they would to Anthropic (its `POST /v1/messages`, the plan code as `x-api-key`). The relay's errors read as Anthropic's: 401 unknown code, 403 plan not active, 429 `plan_limit` (this month's use reached) or `rate`, 503 paused. On any error, this HomeHub's model answers, as with an own key. The own key's monthly limit doesn't apply to the plan; the relay keeps the plan's.

### Undo and follow-ups (voice and Chat)
Within 2 minutes of a command, `POST /internal/voice/command` (by `speaker`) and `POST /api/nlp` (by the signed-in person) read "undo that", 唔係呀，返返轉頭, 不对，恢复, "không phải, trả lại", a length of time alone ("for 20 minutes", 半個鐘), "and the porch light too" and "not that one, the porch light" as about the last command from the same speaker or person (`nlp/undo.ts`). Undo puts back only devices nothing else has switched since, never a scene that armed the alarm, and answers `undo.done`, `undo.changed`, `undo.nothing` or `undo.alarm`. A yes to a question asked at a speaker (`/internal/voice/confirm/:id`) counts as that speaker's command. Undone switches are in Activity with `detail` `undo`.

### `/api/family/checkins` — `admin` only to change
Daily check-ins. `GET /api/family` lists them as `checkins`; `POST /api/family/checkins` adds one, `PUT /api/family/checkins/:id` changes any of its fields, `DELETE` removes it, and `POST /api/family/checkins/preview` shows the last two weeks for settings not yet saved.

- Fields: `{ name, enabled, from, by, days, devices, motion, appUsers, voice, water, askFirst, askLang, pausedUntil, quietHours, quietFrom, quietTo }`. Times are local `HH:MM`; `days` are weekdays, 0 = Sunday.
- **Quiet spell:** `quietHours` is `3`, `4` or `6`, or `null` for off (the default); `quietFrom` and `quietTo` (default `08:00` and `21:00`) must be at least that many hours apart. With no sign for that long, all between those times and after the morning's check, the family is told (after asking at home with `askFirst`), once a spell.
- Read only: `lastDay`, `lastResult`, `lastSignAt`, `lastSign`, `alertedAt`, `lastAsk`, and for the quiet spell `quietState` (`asking`, `alerted` or `null`), `quietSpell` (when it began) and `quietAlertedAt`.
- A wave at a wave sensor (Activity source `wave`), or a scene one started, counts as a sign, like a wall switch.

### `/api/family/movement` — tai chi, seated stretches and the workout

Everyone signed in. The routines are built in (`family/movement/routines.ts`), in all four languages.

- **The week** (`family/week.ts`): `GET /api/family/week` → `{ from, to, people: [{ checkinId, name, by, mornings: [{ day, weekday, firstAt, what, homehubOff, offDay, late }], usual, lateDays, noSign, asked: { days, ok, notOk, noAnswer } }], reminders: [{ id, text, asked, yes, no, noAnswer }], movement: [{ id, name, routine, routineName, asked, yes, done }], sos, note: { enabled, day, at } }`. The last 7 days, ending today once today's check time has passed. `usual`: the middle first sign of the 21 days before, `HH:MM`, or `null` with fewer than 7. `late`: an hour or more after `usual`, or no sign by the check time. Admin: `PUT /api/family/week/note` `{ enabled?, day? (0 = Sunday), at? "HH:MM" }`; `POST /api/family/week/note/send` → `{ sent }` (`false` with nothing to say). The note (`week.*` messages) goes to the check-ins' phones and email, once on its day, up to 3 hours late.
- `GET /api/family/movement` → `{ routines: [{ id, name, about, seated, kind, rest?, start, end, minutes, moves: [{ id, name, cue, seconds, pose, balance?, rest? }] }], speakers: [names], now }`. `name`, `about`, `cue`, `start`, `end`: `{ en, yue, zh, vi }`. `kind`: `gentle` or `workout` (the bodyweight workout, for younger family, not shown on the wall display); a workout's `rest` is `{ seconds, words }`, taken after each move with `rest: true` (a step of its own for the speaker, with `now.step` counting it). `pose`: the app's drawing of the move. `speakers`: the voice speakers connected that can say announcements. `now`: the routine being led, `{ routine, step, startedAt, speaker }`, or `null`.
- `POST /api/family/movement/start` `{ routine, lang, speaker }` → `{ now }`: that voice speaker says it step by step (`family/movement/session.ts`), stopping one already going. 400 for an unknown routine or a speaker that isn't connected.
- `POST /api/family/movement/stop` → `{ stopped }`.
- `GET /api/family/movement` also has `times` (below) and `languages`, the voice languages that are on.
- **Tai chi times** (`family/movement/times.ts`), anyone in the family: `POST /api/family/movement/times` `{ name?, at, days?, routine, speaker, lang, enabled? }` → `201` the time; `PUT /api/family/movement/times/:id` with any of those; `DELETE /api/family/movement/times/:id` → `204`. A time is `{ id, name, at, days, routine, speaker, lang, enabled, today }`: `at` `HH:MM`, `days` 0 (Sunday) to 6, `lang` one that's on in Voice control; up to 12. `today`: `null` until it's asked today, then `{ askedAt, answer: 'yes' | 'no' | null, started, note }`, where `note` says why it wasn't asked: `late` (HomeHub was off), `away`, `voice` (off), `busy` (a routine was going) or `speaker` (not connected). At the time, that speaker alone is asked (`movement.invite`), with the answer listened for as kind `movement`; a yes starts the routine there; no answer asks once more after 10 minutes, then stops, telling nobody.
- `GET /api/family/movement/speech/:routine/:step/:lang` → audio (`audio/wav`), a step's words in HomeHub's own voice for the app's player, with `X-Seconds`: `step` is `start`, `end`, a move's `id`, or a breath, `in` or `out`. Only a routine's own words (`family/movement/speech.ts`); made by the voice bridge without the announcement chime and passed on, kept in memory (60 at most). 404 for an unknown step; 503 when the voice isn't available (the app then uses the phone's voice). Every step is made ahead 20 minutes after HomeHub starts, in the languages voice is on in.
- By voice: "start tai chi", 開始打太極, "tập thái cực quyền", "start seated stretches", "stop tai chi" (`readMovementCommand`), on the speaker heard; in Chat, where to follow it on the screen (`movement.on_screen`).

### `/api/floors` — the dashboard's map

Everyone signed in reads; admins change. See docs/FLOOR_MAP.md.

- `GET /api/floors` → `[{ id, name, updatedAt, pins: [{ room, x, y }], sensors: [{ sensorId, x, y }] }]` (`sensors`: the alarm's doors and windows placed on it, by Alarm.com sensor id; their state is in `GET /api/alarm`), in order, without pictures. `GET /api/floors/:id/image` → the picture, with an ETag.
- Admin: `POST /api/floors` (multipart `image`, `name`), `PUT /api/floors/:id` `{ name }`, `PUT /api/floors/:id/image` (multipart `image`; the markers stay), `PUT /api/floors/:id/pins` `{ pins: [{ room, x, y }] }` (replaces them; x and y 0–1), `PUT /api/floors/:id/sensors` `{ sensors: [{ sensorId, x, y }] }` (replaces the floor's doors and windows; a sensor placed here leaves any other floor), `DELETE /api/floors/:id`. Pictures are JPEG, PNG or WebP, up to 4 MB, checked by their first bytes.
- **Make a clean plan:** `GET /api/floors/sketch` → `{ available }` (Claude is set up: the HomeHub plan or the household's own key). Admin: `POST /api/floors/sketch` `{ photo: { data, type, width, height } }` (base64 JPEG, PNG or WebP up to 1.2 MB, as Claude reads it: at most 1,568 px a side and about 1.15 megapixels) → `{ aspect, front, rooms: [{ label, room, kind, x, y, w, h }] }`: Claude's reading of the floor (`home/floor-sketch.ts`), each room a box as shares of the floor's outline (all the rooms together), whose width over height is `aspect`; `room` is the HomeHub room it is, or null; `kind` one of bedroom, bathroom, closet, kitchen, dining, living, media, office, laundry, hall, stairs, entry, garage, outdoor, other; `front` top, bottom, left, right or null. Walls Claude drew a little apart are snapped together. Nothing is saved; the phone draws the plan and saves it with the calls above. 409 without Claude, 429 past 10 an hour or the month's limit, 400 `NOT_PLAN` when no rooms are found, 502 when Claude fails.

### `/api/shopping` — everyone in the household
The shopping list and what shopping cost (`family/shopping.ts`, `family/receipts.ts`). Each change is sent to every open app as the Socket.io event `shopping:changed` (no payload): load again.

- `GET /api/shopping` → `{ items, estimate, due, useSoon, freezer, usual, stores, categories, receipts: { canRead, plan, privacy } }`. `due`: `[{ productId, name, every, since }]`, at most 6, most overdue first: products bought at a steady pace and about due again (`family/restock.ts`: three buys or more in a year, gaps between 0.4 and 2.2 times their middle `every` days; due from 0.85 times it, dropped at 3 times; not on the list, snoozed or `remind: "never"`). `usual` leaves those out. `useSoon`: as `GET /api/shopping/use-soon`'s `items`. Each of `items` also has `aisle` (a category: the product's own from receipts, or guessed from the name in any of the four languages, `other` when not; `family/aisles.ts`) `lastCents` (what its receipt line last cost, or null) and `last` (`{ cents, per, lineCents, store, day, unit }` or null: `cents` a pound's when it's weighed (`per: 'lb'`), one's when several were bought (`each`), or the line's (`line`); `unit` the receipt line's own (`lb`, `oz`, `kg`, `each` or null), which the cart starts in), for Shop mode, and `book` (`{ low, times, usual: { low, high } | null, cheapest: { store, cents } | null }` or null, in the unit of `last.cents`: the lowest paid and how many prices in the last year, the usual range from `prices.ts`, and the shop with the lowest middle price when there are two or more), for Shop mode's "is it a good price?".
- `GET /api/shopping/running-low` → `{ items: [{ productId, name, every, since }] }`: the Dashboard's Kitchen card, `due` narrowed to what's at or past its usual gap (`since` ≥ `every`; `family/restock.ts` `runningOut`).
- `GET /api/shopping/dinner` → `{ ideas: [{ id, en, yue, zh, vi, uses: [{ productId, name, daysLeft }], missing: [string], made, favourite, madeToday }] }`, up to 3, best first: dishes from the built-in recipe book (`family/dinner.ts`) that use what's in the kitchen (fresh food within its fridge life and not used, or what keeps, bought in 60 days; not on the list), needing at least one fresh thing and half of what they need; due-soon food counts most. `missing`: the recipe's word for each thing still needed. `onList`: those of `missing` already on the shopping list. `made`: times the family made it in 180 days; `favourite` (made twice or more) comes first and needs only one thing from the kitchen, with one place kept for a dish using food due within two days; a dish made in the last 3 days is left out, except one made today, shown with `madeToday` (the id to undo).
- `GET /api/shopping/recipes` → `{ recipes: [{ id, names: { en, yue, zh, vi }, cuisine: 'chinese' | 'vietnamese' | 'american' | 'other', minutes, have, of, useSoon, words, own }], canRead, me, admin }`: the whole recipe book (`family/recipes` `recipeList`), the family's own first (newest first, `id` `own-N`, `own: { label, addedBy }`), then `dinner.ts`'s order. `canRead`: Claude can read and translate a family recipe; `me` (user id) and `admin` say which family recipes this person may change.
- `POST /api/shopping/recipes/read` `{ lang, text? , photos? }` (photos as for a receipt, at most 4; not kept) → `{ draft }`: a family recipe read by Claude into a draft in `lang` (`{ lang, name, label, cuisine, serves, prepMin, cookMin, ingredients: [{ name, amount, match, pantry, optional }], steps: [{ text, min }], tip, original }`), to check before saving. 409 `NO_CLAUDE`, 422 `NOT_RECIPE`, 429 `TOO_MANY` (30 an hour) or `OVER_LIMIT`, 502 `FAILED`.
- `POST /api/shopping/recipes` `{ draft }` → `{ id }`: keeps a family recipe (`household_recipes`, in the JSON backup), written by Claude in the other three languages from the draft (each language asked separately; one that doesn't come back with every ingredient and step, one for one, is left as written), or as written without Claude. Saving asks Claude three times, so it counts toward the same 30 an hour as reading (429 `TOO_MANY`); a change that leaves every word as it was (only the label, times, servings or kind) keeps the translations it has and asks Claude nothing. At most 500. `PUT /api/shopping/recipes/:id` `{ draft }` changes one, translated again from the draft's language; `DELETE /api/shopping/recipes/:id` deletes one: both only by whoever added it or an administrator (403 `NOT_YOURS`). `GET /api/shopping/recipes/:id/draft?lang=` → `{ draft }`: one as written in a language (the one it was written in by default), to change it. Each emits `shopping:changed`. A family recipe's card is `GET /api/shopping/dinner/own-N/recipe`, with `own: { label, addedBy, sourceLang, original }`; an ingredient naming no product has `have: 'plain'`. `have` of `of`: what's bought for it (not the pantry or optional) that's in the kitchen; `useSoon`: something for it is due within two days; `words`: its ingredients in the four languages, for searching.
- `GET /api/shopping/dinner/:recipeId/recipe` → `{ id, names: { en, yue, zh, vi }, card: { serves, prepMin, cookMin, steps: [{ en, yue, zh, vi, min? }], tip? }, ingredients: [{ en, yue, zh, vi, amount: { en, yue, zh, vi }, match?, pantry?, optional?, have, daysLeft }], wikibooks: { title, url } | null, madeToday }`: how to make the dish, built in (`family/recipes/`). `have`: `kitchen` (with `daysLeft` for fresh food), `list`, `pantry` (always there, or a sauce or dried thing that keeps) or `need`; an ingredient is matched as `dinner.ts` matches dishes, each by its own name where the dish splits a group ("ginger" and "green onion"). 404 for a dish with no recipe.
- `POST /api/shopping/dinner/:recipeId/made` → `{ id }`: "We made it", once a dish a day (`dinner_made`, in the JSON backup). `DELETE /api/shopping/dinner/made/:id` undoes it. Both emit `shopping:changed`; an unknown dish or id is 400.
- `GET /api/shopping/use-soon` → `{ items: [{ id, productId, name, day, keepsDays, daysLeft, priceCents, freezable, thawed }], freezer }`, soonest first: trip items whose product has `keepsDays`, not used, thrown out or in the freezer, due within 2 days and up to 3 days past (`family/use-soon.ts`). `id` is the trip item's. `freezable`: meat, fish, tofu (suggested for the freezer; anything can go in). `thawed`: the day it was taken out of the freezer, after which it has 2 days. `freezer`: as `GET /api/shopping/freezer`.
- `GET /api/shopping/freezer` → `{ freezer: [{ productId, name, ids, count, since, days, long }] }`: what's in the freezer, one line a product, the longest in first. `ids`: its trip items, the longest in first (the one Take out and Used act on). `since`: the day the first went in; `long`: in 90 days or more.
- `POST /api/shopping/fresh/:id` `{ done: "used" | "wasted" | "frozen" | "thawed" | null, day? }` → `{ items, freezer }`: Used, Thrown out, In the freezer (from the day it was bought, or `day`, not after today), Taken out of the freezer (only what's in it), or Undo (back to fresh; for what came out of the freezer, Undo is `frozen`, which keeps the day it first went in).
- `POST /api/shopping/fresh/freeze` `{ ids }` → `{ items, freezer }`: several into the freezer at once, each from the day it was bought.
- `GET /api/shopping/reminder` → `{ on, at: "HH:MM", lang: "en" | "yue" | "zh" | "vi" | null }`; `PUT` with any of them → the same. Off by default. When on, said on the speakers once a day at `at`, only when something is due that day, not in Away mode or with voice off; `lang` null is the first voice language on besides English. `estimate`: `{ cents, priced, unpriced }`, what the items not yet in the cart last cost (`family/prices.ts`). `items`: `{ id, name, addedBy, addedAt, ticked, tickedBy }`, in the order added; `addedBy` is a person's name, `"voice"`, or `null`. `usual`: names bought on two trips or more in six months, not on the list. `stores`: shops used, latest first. `receipts.canRead`: Claude is in use (the plan or the household's own key); `privacy`: the plan's privacy page, with the plan.
- `POST /api/shopping/items` `{ names: string[] }` or `{ text: "milk, eggs and bread" }` → `{ added, already, recent, ...view }`. `text` is split as voice and Chat split a list (`family/shopping.ts` `splitItems`): on commas, "and", 、, 同, "và"…, and a run with nothing between the things by the grocery words (`family/aisle-words.ts` `splitRun`: Chinese always, English only into three or more). Optional `dish` (a dinner idea's id, from its Add to list) or `low: true` (from Running low) is kept with each item added (`added_for`: `dinner:<id>` or `low`; an unknown dish is 400); the view's items carry `addedFor` and `reason`, in words ("for Beef pho", "running low"); "add the usual" by voice or Chat marks them `low` too. `recent`: `[{ name, productId, day, store, since }]`, what was just added but bought within half its rhythm, half its fridge life, or else 3 days (`family/restock.ts` `boughtRecently`); it's added all the same. A name already on the list (case and plural aside) isn't added again.
- `PATCH /api/shopping/items/:id` `{ ticked?: boolean, name?: string, quantity?, priceCents?, unit?, aisle?, held? }` → the view. `held` `{ store, day: YYYY-MM-DD }` sets an item in the cart aside at a shop while going on to another (only what's ticked; `400` otherwise), and `null` puts it back in the cart; items carry it as `held` (`null` when not set aside), and unticking clears it. Done shopping saves a set-aside cart as that shop's trip with its ids in `bought`. `aisle` (a category) moves the thing to that part of the store from then on, kept by its name (`shopping_aisles`), and becomes its product's kind when it has one. `PUT /api/shopping/aisle-order` `{ order: [all 10 categories] | null }` → the view: the household's store's order of its parts, or null for the usual one; the view carries it as `aisleOrder` (null when not set). `quantity` (0.1–99), `priceCents` (one's price, or a pound's, ounce's or kilogram's with `unit` `lb`, `oz` or `kg`; 0–100000, kept to a hundredth of a cent so a deal's line comes out exact: 3 for $2 is 66.67 each, a line of 200) and `unit` (`each`, `lb`, `oz` or `kg`) are what was typed in the cart in Shop mode, null to clear; the items carry them as `cartQuantity`, `cartPriceCents` and `cartUnit`, and `tickedAt` (when it went in the cart). A trip saved without a receipt (`source: 'typed'`, no `items`) keeps them as its lines: price × quantity, with `unit` `lb`, `oz` or `kg` when weighed, or `each` for several. `DELETE /api/shopping/items/:id` → the view.
- `POST /api/shopping/price-tag` `{ photo: { data: base64, type } }` (one photo, as for a receipt) → `{ priceCents, unit, quantity, name }`: the price on a shelf tag, sign or scale sticker read by Claude (`family/price-tag.ts`), for Shop mode's cart and for scanning a tag to add something not on the list: one's price (`unit: "each"`, a deal's price for one, the sale price when there is one) or a pound's, ounce's or kilogram's; `quantity` the weight a scale's sticker prints, else `null`; `name` what the thing is, from the tag's words, as written on a list ("Organic bananas"), at most 60 letters, else `null`. Nothing is saved; the photo isn't kept. Errors as for a receipt (`429 TOO_MANY` past 60 an hour a person; `400 NOT_RECEIPT` when no price could be read).
- `POST /api/shopping/receipt` `{ photos: [{ data: base64, type: "image/jpeg" | "image/png" | "image/webp" }] }`, 1 to 4 photos, 1.2 MB each and 3.2 MB in all → a draft to check: `{ kind, store, day, totalCents, taxCents, tipCents, items: [{ name, priceCents, quantity, category, listItemId, product, unit }], bought: [list item ids] }`. `product`: what the thing is, `{ slug, yue, zh, vi, keepsDays }` (`slug` plain English, singular: `"milk"`; `keepsDays` for fresh food, else `null`), or `null` for savings and fees; `unit`: `"lb"`, `"kg"`, `"oz"`, `"each"` or `null`. `priceFlag`: `{ dir: "up" | "down", pct }` when the line costs 20% past its usual range, else `null`. `kind`: `"groceries"`, or `"dining"` for a restaurant's bill, which has `tipCents` (or `null`), no `items` and no `bought`. Read by Claude; nothing is saved. Errors: `409 NO_CLAUDE`, `429 TOO_MANY` (20 an hour a person) or `OVER_LIMIT`, `400 NOT_RECEIPT` or `BAD_PHOTO`, `502 FAILED`.
- `POST /api/shopping/trips` `{ day: "YYYY-MM-DD", store, totalCents, taxCents?, source: "typed" | "receipt", items?, bought?, kind?, tipCents? }` → `201 { trip, ...view }`. `kind: "dining"`: a meal out, kept for spending only: its `items` and `bought` are ignored (nothing for prices, the kitchen or the list), and `tipCents` is kept; trips have `kind` (`"groceries"` unless saved as dining) and `tipCents`. `items`: `[{ name, priceCents, quantity, category, unit?, product?, listItemId?, frozen? }]` (a saving has a negative price; `frozen: true` puts it in the freezer from the trip's day), with `product` as the receipt draft gave it, left out for a line renamed or added by hand; left out, the list items in `bought`, without prices. The list items in `bought` come off the list. Each item is matched to a product (`family/products.ts`): by the draft's `product`, else by its name; a `listItemId` that is in `bought` makes the list item's name another name for that product. A trip's items have `productId` (`null` for savings and fees) and `unit`.
- `GET /api/shopping/spending?month=YYYY-MM` (default this month) → `{ month, totalCents, thrownOut: { cents, items }, trips, byStore: [{ store, cents, trips }], byCategory: [{ category, cents }], taxCents, notItemizedCents, months: [{ month, totalCents, trips, diningCents, onlineCents }], dining: { cents, trips, tipCents }, online: [{ store, cents, orders }] }`. Totals, `byStore`, `months[].totalCents` and `pace` are groceries only; meals out are in `dining` and `months[].diningCents`, and listed in `trips` with `kind: "dining"`; online orders that aren't groceries are in `online` by shop (the most first) and `months[].onlineCents`, and listed in `trips` with `kind: "online"`. `byCategory` is from receipts' items; trips without priced items are in `notItemizedCents`. `months`: up to 12, oldest first, from the first with a trip. `pace`: for this month only, `{ paceCents, usualCents, compared: 'much-less'|'less'|'same'|'more'|'much-more' }`: the month at the rate so far against the middle of the three months before (within 10% is `same`, beyond 25% `much-`); `null` before the 8th, or until the first trip is no later than the 7th of the third month back and each of those three months has a trip.
- `POST /api/shopping/trips/import` `{ trips: [{ day: "YYYY-MM-DD", store, totalCents, taxCents?, kind: "groceries" | "dining", tipCents?, items: [{ name, priceCents, quantity, category, unit }] }] }` → `{ added, already }` (2026-12-27). Trips from HomeHub Shopping's saved copy (the Shopping page's Import a saved list). One already saved with the same day, shop (any case), kind, total, tax, tip and lines (names as `sameKey`, with their prices, in any order) is left out (`already`), so the same file can be imported again; two alike in one call are both added when neither was there. At most 500 a call; all or none.
- `POST /api/shopping/orders/import` `{ orders: [{ orderRef, day: "YYYY-MM-DD", store, totalCents, taxCents?, kind: "groceries" | "online", items: [{ name, priceCents, quantity, category }] }] }` → `{ added, already }` (2026-12-24). Online orders read on the phone from a shop's file (Amazon's order history: `features/shopping/amazon-orders.ts`); an order's food and drink is a `groceries` trip and the rest an `online` one, both with the order number. One with the same `orderRef` and `kind` already saved is left out (`already`), so the same file can be imported again. At most 500 a call; all or none. `online` trips have no products (not in prices, the kitchen or the list). Trips have `orderRef` (`null` unless imported).
- `DELETE /api/shopping/trips/:id` → `204`.
- `GET /api/shopping/products` → `{ products: [{ id, name }] }`, by name.
- `GET /api/shopping/products/:id` → `{ product: { id, slug, name, yue, zh, vi, category, keepsDays, remind, snoozeUntil, fixed }, history: { trips, lastDay, lastStore }, prices, rhythm }`, or `404`. `prices` (`null` without any in the last year): `{ basis: "lb" | "item", last: { day, store, priceCents, quantity, unit, value }, usual: { low, high, median } | null, stores: [{ store, low, high, median, times, lastDay }], recent: [{ day, value }] }`, in cents (a pound's, for `"lb"`); `usual` is the middle half of the last six months, with three prices or more; `stores` cheapest first. `rhythm`: `{ every, since, lastDay, steady, ratio }`, or `null` with fewer than three buys.
- `PATCH /api/shopping/products/:id` `{ name?, yue?, zh?, vi?, category?, keepsDays?, remind?: "yes" | "never" }` → the same. Each name becomes another name for it, and `fixed` becomes `true`: receipts no longer change it.
- `POST /api/shopping/products/:id/snooze` → the view: "Not yet", not due again for half its rhythm. `POST /api/shopping/products/:id/remind` `{ remind: "yes" | "never" }` → the view ("Don't suggest", or suggest again; clears a snooze).
- `POST /api/shopping/products/:id/merge` `{ into }` → the same, for `into`: its trip items and names move to `into`, and the product is removed.
- Categories: `produce`, `meat`, `dairy`, `bakery`, `pantry`, `frozen`, `snacks`, `household`, `personal`, `other`. Money is in cents.
- By voice (`POST /internal/voice/command`) and in Chat (`POST /api/nlp`), the rules read adding, taking off and reading the list in English, Cantonese, Mandarin and Vietnamese, answering ("what's for dinner?" with `shopping.dinner` or, for a family favorite, `shopping.dinner_favourite`, `shopping.dinner_needs`, `shopping.dinner_or` or `shopping.dinner_none`; adding something just bought ends with `shopping.bought_recently` or `shopping.bought_recently_nostore`; with `shopping.use_soon` or `shopping.use_none` for "what should we use up?", built from `shopping.use.today`, `.tomorrow`, `.days` and `.late`; with `shopping.running_low` after the list read, when something is due, and the `usual` op, "add the usual", answering `shopping.added` or `shopping.nothing_low`) `shopping.added`, `shopping.already`, `shopping.added_already`, `shopping.removed`, `shopping.not_on`, `shopping.list`, `shopping.list_more` or `shopping.empty`, with the action tool `shopping_list`. They also read price questions (`family/prices.ts` `readPriceAsk`: last time, usually, cheapest; an open "how much is X?" only for a known product; time phrases such as "in the last trip" or "previously" aren't part of the thing; in Chat with Claude, a price question about a thing the rules can't name is left to Claude, which asks through the tool's `price`), answering `shopping.price_last`, `shopping.price_last_nostore`, `shopping.price_usual`, `shopping.price_usual_one`, `shopping.price_cheapest` with `shopping.price_other`, `shopping.price_one_store` or `shopping.price_none`. Before the price questions, they read questions about what was bought (`family/purchases.ts` `readPurchaseAsk`, for a known product or a shop been to; in Chat with Claude, anything else is left to Claude): whether and when (`purchases.bought`, `purchases.bought_many`, `purchases.not_bought`, `purchases.not_bought_one`, `purchases.no_trips`, `purchases.never`, with `purchases.untold` or `purchases.untold_one` for trips saved with only a total), `purchases.last` (with `purchases.days_ago`), `purchases.often`, `purchases.often_few`, `purchases.amount_weight`, `purchases.where`, spending (`purchases.spent`, `purchases.spent_store`, `purchases.spent_item`, `purchases.spent_category`, `purchases.spent_none`, `purchases.spent_store_none`, `purchases.tax`), a trip (`purchases.trip`, `purchases.trip_more`, `purchases.trip_noitems`, `purchases.last_visit`, `purchases.never_store`), the most (`purchases.top_items`, `purchases.dearest`, `purchases.top_stores`, `purchases.biggest`) and prices over time (`purchases.trend_up`, `purchases.trend_down`, `purchases.trend_same`, `purchases.trend_few`, `purchases.good_low`, `purchases.good_usual`, `purchases.good_high` with `purchases.good_cheapest`, `purchases.good_last`); several things each bought once in the period are said by trip (`purchases.bought_together`, `purchases.bought_together_nostore`, `purchases.also_bought`, `purchases.also_bought_nostore`, then `purchases.not_these`); periods are said with `purchases.period.*`. With Claude, Chat also has the `shopping_list` tool (`add`, `remove`, `read`, `usual`, `use_soon`, `dinner`, `price` with `mode` `last`, `usual` or `cheapest`, and `history` with `question` (`bought`, `last`, `often`, `amount`, `cost`, `spent`, `trip`, `where`, `last_visit`, `top_items`, `dearest`, `top_stores`, `biggest`, `tax`, `trend` or `good_price`), `items` (each answered in turn, at most 6; the rules split "beets and limes" too), `store`, `category`, `from` and `to` (YYYY-MM-DD) and `price` in dollars). The first `price` or `history` call in a turn about a name with no product isn't answered yet: it returns `{ notKnown, knownItems, note }` (the household's product names, at most 400), and Claude may ask once more with a known name and `same_as: [{ said, known }]`, which keeps the word said as another name for it (`family/same-names.ts`: only a word that was said, not yet known, and neither name part of the other); if it doesn't, HomeHub's first answer is the reply. The rules also read another name taught ("scallions are green onions", 蔥即係青蔥, "X là Y"; a plain "X is Y" only with the unknown word first), answering `shopping.taught`, `shopping.taught_already` or `shopping.taught_both`.

**Response 200**
```json
[
  { "ip": "192.168.1.105", "alias": "TP-LINK_PLUG_A2B3", "model": "HS103", "mac": "74FECE3576FD" },
  {
    "ip": "192.168.1.106", "alias": "office-lamp", "model": "KP115", "mac": "4822542F336F",
    "moved": { "deviceId": 2, "alias": "office-lamp", "previousIp": "192.168.1.102" }
  }
]
```

### AuraFlow water sensors: each one's own key
An AuraFlow board posts its readings with a key of its own (`sensors/sensor-key.ts`, 2026-12-23), never HomeHub's internal key, so a copy taken from a board on the Wi-Fi can do nothing else.

- `POST /sensors/flow/readings` (called by the board, header `X-Sensor-Key`): the reading `{ sensorId, rateM3h, totalM3?, signalQuality?, rssi?, uptimeSec?, firmwareVersion?, mac?, tOffsetMs?, meterReachable? }`, answered with the poll cadence `{ pollIntervalMs, flowingPollIntervalMs, idlePollIntervalMs, configVersion }`. **401** `UNAUTHORIZED` for a wrong key, no key, or a sensor that isn't there, alike; the key is checked before the per-sensor limit of 10 a second (**429**).
- `POST /internal/sensors/flow/readings` (internal key) takes the same, only from a board not yet given a key: **403** `SENSOR_KEY_REQUIRED` for a sensor that has one.
- `POST /api/sensors/:id/key` (admin) gives the sensor a new key. A board HomeHub has heard from is sent it (`POST http://<board>/config { sensorKey }`, with the old key in `X-Sensor-Key` when it had one), and it's saved once the board answers `sensorKey: true`: `{ sent: true }`. The board reboots, erases the internal key, and asks for the key before `/config` or `/ota`. A sensor never heard from gets `{ sent: false, key }`, to type in when the board is set up. **409** `FIRMWARE_TOO_OLD` (before 0.4.0-c) or `NO_DEVICE_IP`; **502** `DEVICE_KEY_MISMATCH` when the board has a key HomeHub doesn't know, `DEVICE_REJECTED` or `DEVICE_UNREACHABLE`.
- `GET /api/sensors/:id/key` (admin) is `{ key }`, for the board's own settings page; **404** `NO_KEY`. A sensor in `GET /api/sensors` has `hasOwnKey`, never the key.
- `POST /api/sensors/:id/ota` sends the sensor's key to the board's `/ota` in `X-Sensor-Key`.


---

## Schedules

### `GET /api/schedules`
**Response 200**
```json
[
  {
    "id": 1,
    "deviceAlias": "porch-light",
    "label": "Porch on at sunset",
    "triggerType": "solar",
    "solarEvent": "sunset",
    "solarOffsetMinutes": 0,
    "stayOnMinutes": 180,
    "state": true,
    "enabled": true,
    "nextRun": "2026-03-12T19:42:00Z"
  },
  {
    "id": 2,
    "deviceAlias": "porch-light",
    "label": "Porch off at midnight",
    "triggerType": "cron",
    "cronExpression": "0 0 * * *",
    "state": false,
    "enabled": true,
    "nextRun": "2026-03-13T00:00:00Z",
    "problem": null
  }
]
```

`problem` is set, in words, on a cron schedule the scheduler can't read, such as `0 30 * * *` (hour 30). Such a schedule never runs.

A schedule that runs a scene has `sceneId` and `sceneName` set, and `deviceId` and `deviceAlias` `null`; a device's schedule has `sceneId: null`.

---

### `POST /api/schedules` — `admin` only
**Body (cron type)**
```json
{
  "deviceAlias": "office-lamp",
  "label": "Office off at 11pm",
  "triggerType": "cron",
  "cronExpression": "0 23 * * *",
  "state": false
}
```

The minute comes first. An expression the scheduler can't run is refused with `400` and code `INVALID_CRON`, with the reason in `error`. `PUT /api/schedules/:id` checks the same way.

**Body (solar type)**
```json
{
  "deviceAlias": "porch-light",
  "label": "Porch on at sunset",
  "triggerType": "solar",
  "solarEvent": "sunset",
  "solarOffsetMinutes": -15,
  "state": true
}
```

Valid `solarEvent` values: `sunrise` · `sunset` · `dawn` · `dusk` · `goldenHour` · `solarNoon`

`stayOnMinutes` (optional, on a cron or solar schedule with `state: true`): a whole number of minutes from 1 to 1440. When the schedule runs, the device's timer is set to turn it off that much later, named after the schedule, so `GET /api/devices/auto-off` reports it with `cause: "schedule"` and Activity records the turn-off as the schedule. It doesn't hold off the device's other schedules. Switching the device by hand, in Chat or by voice cancels it, and a Turn OFF schedule clears it. `null` or left out: the device stays on. It's ignored on Turn OFF and `auto_off` schedules, and anything else is refused with `400`.

**Body (a scene)**
```json
{
  "sceneId": 6,
  "label": "Weekday mornings",
  "triggerType": "cron",
  "cronExpression": "0 7 * * 1-5"
}
```

Runs scene 6 at that time, instead of switching a device. `triggerType` is `cron` or `solar` (with `solarEvent` and `solarOffsetMinutes`, up to 720 either way); `auto_off` is refused with `400`, and so is a body with both `deviceId` and `sceneId`. `state`, `stayOnMinutes`, `rooms` and `play` are ignored. An unknown scene is `404` with code `SCENE_NOT_FOUND`. `PUT /api/schedules/:id` with `sceneId` turns a device's schedule into a scene's, and with `deviceId` back. Deleting the scene deletes its schedules.

When it runs, the scheduler calls `POST /internal/scenes/:id/run` (`{ label }`, with the internal key). The scene runs as the voice speaker runs it: the house scene (no one's own version), protected devices left alone, and also devices with a manual override, and the alarm never armed. It answers `{ scene, response, failed }`, or `{ skipped: true, paused: true }` while automations are paused. Activity records each device as source `scene` with `via: "schedule"`.

**Response 201** — created schedule object

---

### `PATCH /api/schedules/:id/toggle` — `admin` only
Enable or disable a schedule.

**Body**
```json
{ "enabled": false }
```
**Response 200** — updated schedule object

---

### `DELETE /api/schedules/:id` — `admin` only
**Response 204** — no body

---

## Scenes

### `GET /api/scenes`
Every scene, by name: `{ id, name, icon, nicknames, voiceMayPause, alarm, actions: [{ id, deviceId, alias, state, camera }] }`. `alarm` is `"stay"`, `"away"` or null (see `POST /api/scenes/:id/run`). `personal` is true for someone's own version of a house scene (a `runSceneId` in any person's `personal_scenes`), which the wall display leaves out, as it does a scene with `voiceMayPause`. `camera` is true for a camera, whose `state` false means paused.

### `POST /api/scenes` — `admin` only
**Body** `{ "name": "Pineapple time", "icon": "🌙", "actions": [{ "deviceId": 4, "state": false }], "voiceMayPause": true }`. `voiceMayPause` is optional, default false. A Sonos Play action may have `play` (a favorite or Sonos playlist `{ id, title }` from `GET /api/sonos/:id/library`, or `{ "id": "random", "title": "Something random" }`: a different one each run, from Sonos Favorites and playlists and the Spotify saved albums and playlists of the admin who saved the scene, kept as `from`, their user id, whatever the request says; or a mood, `mood:energetic`, `mood:inspirational`, `mood:coffee`, `mood:cooking`, `mood:sleep`, or a sound, `mood:ocean`, `mood:rain`, `mood:waterfall`, `mood:thunderstorm`, `mood:forest` or `mood:fireplace` (only playlists named for the sound, not music), or `mood:nature` (one of those sounds, a different one each run): a different Spotify playlist found for it each run, or one of `from`'s saved ones named for it, which needs `from`'s Spotify) and `volume` (0–100, set before it plays). Any On action may have `offAfter`: whole minutes, 1–1440, after which the device is turned off again, as a timer named after the scene (not for cameras, garage doors or thermostats; switching the device by hand cancels it); it's kept only on an On action, and anything else is **400**. `alarm` is optional: `"stay"`, `"away"` or null (default). A scene needs at least one action, or an `alarm`. **201** with the scene, **400** for any other `alarm`, **409** if the name is taken.

### `PATCH /api/scenes/:id` — `admin` only
**Body** `{ "voiceMayPause": true }`. Whether running this scene by voice or Chat may pause its cameras. Without it, voice and Chat leave cameras on, since anyone who says the wake word could otherwise turn them off. When voice or Chat does pause cameras, everyone with notifications on gets one. **200** with the scene, **400** for anything but true or false, **404** for an unknown scene. Also takes `name`, `icon`, `actions` (replacing them all) and `alarm` (`"stay"`, `"away"` or null); **400** if that would leave a scene with no actions and no `alarm`.

### `DELETE /api/scenes/:id` — `admin` only
Deletes the scene, keeping a copy for 30 days (`activity/deleted-scenes.ts`, table `deleted_scenes`, not in JSON backups) with its actions, its schedules and the wave-sensor gestures that ran it. **Response 200** `{ id, sceneId, name, icon, devices, schedules, by, at }`: `id` is the deleted copy's, for restoring. **404** when there's no such scene.

### `GET /api/scenes/deleted`
Anyone signed in. Scenes deleted in the last 30 days, newest first, in the shape above (`by`: who deleted it; `devices` and `schedules`: how many it had). Shown on Activity.

### `POST /api/scenes/deleted/:id/restore` — `admin` only
Puts the scene back as it was, with its own id (and its actions' and schedules' ids, unless taken), so pages, schedules and taught names that knew it still do. Actions for devices removed since are left out (`missingDevices` counts them); a gesture given something else since keeps it. **Response 200**: the scene as in `GET /api/scenes`, plus `missingDevices`. **404** when it's no longer kept, **409** `CONFLICT` when a scene with its name exists now.

### `POST /api/scenes/:id/run`
Runs it from the app, switching every device in it. Returns `{ scene, actions: [{ alias, state }], failed, alarm? }`. With the scene's `alarm` set, `alarm` is `{ armed, said }`: the alarm is armed (`"stay"` or `"away"`) unless a door or window on it is open (never bypassed), it's already armed or arming (left as it is), or HomeHub isn't connected to Alarm.com; `said` is the sentence to show, such as "Arming the alarm: Stay." or "I didn't arm the alarm: Back Dr is open." A request from the AI assistant server (`x-homehub-client`) never arms. Run by Chat, voice or Siri (`nlp/commands.ts`), a scene arms `"stay"` the same way and never `"away"`; nothing disarms. The rules are in `alarmcom/scene-alarm.ts`.

---

## Natural Language (NLP)

### `POST /api/nlp`
A Chat message, answered whole. Each signed-in person has their own pending "Should I…?" question, which a following `yes` or `no` answers.

**Body**
```json
{
  "message": "How does SOS work?",
  "history": [
    { "role": "user", "content": "What lights are on?" },
    { "role": "assistant", "content": "The office lamp and living room lamp are on." }
  ]
}
```

**Response** `200`: `{ "response": "…", "lang": "en" | "yue" | "zh" | "vi", "actions": [{ "tool", "args", "result" }], "help"?: { "links", "suggestions", "hint"? }, "offers"?: [{ "kind": "open-garage", "deviceId", "name" } | { "kind": "answer", "yes", "no" } | { "kind": "choices", "choices" }] }`. `help` is there for a question about using HomeHub (see below); `offers` when asked to open a garage door, or with Yes and No when Chat asks "Should I…?" (see `offers` below). `503` with `chatModelDown` text if nothing could answer. `lang` is the language the question was asked in (or the one HomeHub chose, such as a page's), for the green tags under the answer; a switched device's `result.shown` is its name in that language (its nickname, such as 左邊車房門), when it has one.

### `GET /api/nlp/names`
Signed in. What Chat suggests while someone types, matched in the app: `{ devices: [{ name, nicknames, room, on, mayOn, mayOff, kind }], scenes: [{ name, nicknames }], rooms }`. `on` is null when not known; `mayOn` and `mayOff` follow what Chat may do (protected devices are left out, a garage door is `mayOn: false`); `kind` is `light`, `door` or `other`. `rooms` are those with something listed.

### `POST /api/nlp/stream`
The same, as Server-Sent Events, which is what Chat uses. The answer goes through HomeHub's rules first, then a question about using HomeHub, then the AI model (Claude Haiku with the household's key, or the model on this HomeHub).

```
data: {"type":"meta","by":"rules"}
data: {"type":"help","links":[{"label":"Open Family","path":"/family"},{"label":"Notifications on this phone","path":"/settings","query":{"section":"notifications"}}],"suggestions":["What can I do with schedules?"]}
data: {"type":"token","content":"Someone at home can call for help by saying…"}
data: {"type":"done"}
```

- `meta`: sent first. `by` is `rules` or `model`, with `model` naming it (such as `Claude Haiku`).
- `action`: something done, `{ tool, args, result }`. A switch's `result` also has `kind` (`door`, `camera`, `speaker` or `vacuum`) for those devices, so the app words it as closed, paused or sent home. `show_table` isn't something done but a table to show in place of the answer's sentences, `result: { columns, rows, note?, title? }` (all strings: `title` above the table, `note` under it; a price question about several things, or two meals out or more). `show_list` is likewise a list to show as bullets, `result: { items, title?, note?, ids? }` (`ids`: the shopping list items, one each, ticked with `PATCH /api/shopping/items/:id`) ("what's on the shopping list?" with two or more). The sentences are still sent as tokens, for reading aloud.
- `help`: under the answer. `links` are buttons to screens (`path`, and `query` such as `{ section: "ai" }` or `{ view: "map" }`); `suggestions` are questions to tap next; `hint` (`admin` or `member`) means Claude could have done more here. It's sent for questions about using HomeHub ("how do I add a second floor to the map?", "what can HomeHub do?", in English, Cantonese, Mandarin and Vietnamese, from `nlp/help.ts`), and with only `hint`, at most once a day per person, under an answer the model on this HomeHub gave.
- `tags`: `{ lang, names }`, sent just before `done`: the language for the tags under the answer, and each switched device's name in it by its alias (`{ "Garage Left": "左邊車房門" }`), as `lang` and `shown` above.
- `offers`: buttons under the answer, sent just before `done`: `{ kind: "answer", yes, no }` when Chat asked "Should I…?" (the yes and no in the question's language, such as `係` / `唔係`, sent back as the next message when tapped), `{ kind: "choices", choices }` when Chat (or Claude, about music) asked which speaker (each speaker named as the question's language names it, such as `廚房`, sent back as the next message when tapped, at most 8), and for what Chat won't do from words alone, `{ offers: [{ kind: "open-garage", deviceId, name }] }` when asked to open a garage door (or "turn on" one, or a room with one in it), one for each door it could mean. The app shows **Open Garage Left**, asks once more, then calls `POST /api/devices/:id/on` as the tile does. Only Chat's own routes send them: the voice speakers and Siri get the plain refusal. The answer's text then says to tap the button.
- `token`: the answer's text. `done` ends it; `error` ends it with a message to show instead.

---

## Siri

### `POST /api/siri`
Public: the Siri key is the sign-in. For a Shortcut on an iPhone or iPad. Header `Authorization: Bearer hhs_…`; body `{ "text": "turn on the kitchen lights" }`. Answered as Chat answers it, as the key's owner with a family login.

**Response** `200`: `{ "say": "…", "asking": false, "listen": "no", "heard": "turn on the kitchen lights" }`. `say` is plain text for Siri to speak; `asking` (and `listen: "yes"`) when HomeHub asked a yes/no question, so the Shortcut can listen for the answer and send it as the next `text`. `401` for a wrong or removed key and `429` after too many wrong keys (10 from one address, or 100 from all, in 15 minutes); both carry `say` too. `503` with `say` if nothing could answer.

### `POST /api/siri/audio?lang=yue`
Not shown on the Siri setup page since 2026-12-01: a Record Audio shortcut didn't work on iPadOS 27.2.1, so Cantonese, Mandarin and Vietnamese shortcuts dictate and are started by tapping. The endpoint stays for when it does.

As `POST /api/siri`, with a recording instead of words: the Shortcut's **Record Audio**, sent as the body (any audio format: m4a, wav…; up to 5 MB, and only the first 30 seconds are heard). `lang` is `en`, `yue`, `zh` or `vi`. HomeHub's voice bridge hears it set to that language (`POST http://127.0.0.1:39501/recording`, with the internal key, from the backend only), and the words are answered as for `POST /api/siri`; `heard` says what they were. For Cantonese and Vietnamese, a command the bridge is sure of is sent with the device's name as HomeHub knows it, and Cantonese in traditional characters.

`409 LANGUAGE_OFF` when that language isn't ticked in Settings → Voice control; `503 VOICE_OFF` when the bridge isn't listening (voice control off, still loading its models, or installed on another computer); `503 BUSY` while it hears another recording (one at a time, so the speakers aren't held up); `504 TOO_SLOW` after 45 seconds; `400 BAD_RECORDING` for audio that isn't m4a, wav or caf, or can't be read; `400 VALIDATION_ERROR` for another `lang`; `413 TOO_LARGE` over 5 MB. All carry `say`. English is cut at 12 seconds, since Whisper is slower. An empty recording, or one with no words, is `200` with "I didn’t hear anything."

### `GET /api/siri-keys`, `POST /api/siri-keys`, `DELETE /api/siri-keys/:id`
Signed in. Your Siri keys (an admin sees everyone's, with the owner): `{ id, name, hint, createdAt, lastUsedAt }`. `POST { name }` makes one and returns it with `key`, shown only then; only its hash is kept. At most 20 per person. `DELETE` removes one of yours (an admin, anyone's), `204`.

---

## Spotify

Each person connects their own Spotify, through the household's Spotify app (Development Mode). Errors: `409` `NOT_CONNECTED`, `403` `RECONNECT` (sign in again: the permission is newer than their sign-in), `502` when Spotify didn't answer as expected.

| Method | Path | Who | What |
|---|---|---|---|
| `GET` | `/api/spotify` | signed in | Whether Spotify is set up and this person connected; admins also get `clientId`. |
| `PUT` | `/api/spotify/client` | admin | `{ clientId }`: the household's Spotify app. Empty removes it. |
| `POST` | `/api/spotify/sign-in` | signed in | `{ origin }` → `{ url }` to sign in at. `400` `NEEDS_HTTPS` on an http:// address. |
| `POST` | `/api/spotify/callback` | signed in | `{ code, state }` from Spotify → `{ connected, name }`. |
| `DELETE` | `/api/spotify` | signed in | Disconnects this person's Spotify. |
| `GET` | `/api/spotify/search?q=` | signed in | Songs, albums and playlists (10 of each). |
| `GET` | `/api/spotify/library/:what?offset=` | signed in | `recent` (played lately, one per station, playlist or album), `playlists`, `liked` or `albums`, 50 at a time. |
| `GET` | `/api/spotify/speakers` | signed in | `{ speakers: [{ id, name, type, active, volume }], now: { deviceId, playing, item: { title, artist, art, uri? } } \| null }` (`uri`: a song's `spotify:track:`, for ♡): the home's speakers (Google, Echo, TVs) in this person's own Spotify. Not phones or computers, not a Sonos (Spotify's device named exactly like a Sonos room), never one named like a protected device. `now` only when it's on one of them. `started: { deviceId, at }`: music HomeHub started on a speaker from this page in the last 5 minutes that Spotify doesn't yet say is playing there (Spotify can lose track of a Google speaker); gone once it does. |
| `POST` | `/api/spotify/speakers/:id/play` | signed in | `{ uri }`: a `spotify:track/album/playlist/artist:` address on that speaker. 404 if it isn't in the list above now. Answers as `GET /speakers`. |
| `POST` | `/api/spotify/speakers/:id/control` | signed in | `{ op, level? }`: `resume`, `pause`, `next`, `previous`, or `volume` with `level` 0–100 (409 when Spotify can't change its volume). 404 as above. Answers as `GET /speakers`. |
| `POST` | `/api/spotify/speakers/:id/wake` | signed in | The Music card's ↻. When nothing is playing, moves this person's Spotify to that speaker without playing (`PUT /me/player` with `play: false`), which unsticks Spotify's record of where they're playing; while something plays, or while `started` is there, moves nothing (`held: true` then). 404 as above. Answers as `GET /speakers`, plus `woke`. |
| `POST` | `/api/spotify/save` | signed in | `{ uri }`: a song (Liked songs), album or playlist into their library. |
| `GET` | `/api/spotify/saved?uri=` | signed in | `{ saved }`: whether the song, album or playlist is in their library already (a song: in Liked songs). Used by the ♡ beside a Spotify song playing, whose address is the group's `nowPlaying.spotify` (`spotify:track:…`). |
| `GET` | `/api/spotify/own-playlists` | signed in | Playlists they can add a song to. |
| `POST` | `/api/spotify/playlist-add` | signed in | `{ playlist, uri }`: a song onto the end of one. |

---

## Energy Summary

### `GET /api/energy/summary`
Total live wattage across all online devices.

**Response 200**
```json
{
  "totalWattage": 127.4,
  "deviceCount": 5,
  "onlineCount": 4,
  "readings": [
    { "alias": "office-lamp", "wattage": 8.5 },
    { "alias": "living-room-lamp", "wattage": 42.3 }
  ]
}
```

---

## Users — `admin` only

### `GET /api/users`
**Response 200**
```json
[
  { "id": 1, "name": "admin", "role": "admin", "created_at": "2026-03-01 00:00:00", "home_only": false, "last_seen_at": "2026-11-29T22:10:00.000Z", "last_seen_where": "tailscale", "nicknames": [], "ui_lang": "en" },
  { "id": 2, "name": "jeff", "role": "member", "created_at": "2026-03-10 00:00:00", "home_only": true, "last_seen_at": null, "last_seen_where": null, "nicknames": ["卓羲"], "ui_lang": "yue" }
]
```
Each person also has `personal_scenes`: `[{ sceneId, runSceneId }]` (see `PUT /api/users/:id/personal-scenes`). `last_seen_where`: `home` (the home network), `tailscale` (through Tailscale), `internet`, or `local` (HomeHub itself). Written at most once a minute per person, and at once when the place changes. Worked out from the connection and the headers HomeHub's nginx and `tailscale serve` add (backend `auth/where.ts`), never from what the browser sends.

### `PATCH /api/users/:id/home-only` — `admin` only
**Body** `{ "homeOnly": true }` — **Response 200** `{ "id": 2, "homeOnly": true }`. `400` for an admin (they can't be limited) or a value that isn't true or false; `404` for no such person.

With it on, that person's requests from anywhere but home (`/api/*`, sign-in, refresh, live updates, Siri) answer **403** `{ "error": "This account works only on the home Wi-Fi, at http://…", "code": "HOME_ONLY" }`. The app signs them out and the sign-in page says why.

### `PUT /api/users/:id/nicknames` — own account or `admin`
**Body** `{ "nicknames": ["卓羲", "Little E"] }` — **Response 200** `{ "id": 2, "nicknames": ["卓羲", "Little E"] }`, trimmed and each once. What the family calls them: the intercom pages them by these too (`叫卓羲落嚟食飯`, on the speakers and their phone), said back by the nickname used. `400` for more than 10, one over 30 characters, one under 2 letters, one that's a room or speaker, everyone (大家, everyone) or a word like "me", or one that's another person's name or nickname, compared as the intercom compares names (`"“卓羲” is already Ethan’s."`); `403` for someone else's, not as an admin; `404` for no such person. An empty list removes them all.

### `PUT /api/users/:id/ui-lang` — own account or `admin`
**Body** `{ "lang": "yue" }` — **Response 200** `{ "id": 2, "uiLang": "yue" }`. The language of their Shopping page, Shop mode and Done shopping: `en`, `yue` (Cantonese), `zh` (Mandarin) or `vi` (Vietnamese). Sent as `uiLang` at sign-in, setup, join and refresh, and the app loads its words (`app/ui-words`) for it; a wall display stays in English. Kept as `users.ui_lang` (null for English), and in JSON backups with the person. `400` for any other language; `403` for someone else's, not as an admin; `404` for no such person.

### `PUT /api/users/:id/personal-scenes` — `admin` only
**Body** `{ "personalScenes": [{ "sceneId": 4, "runSceneId": 9 }] }` — **Response 200** `{ "id": 2, "personalScenes": [...] }`, replacing what they had. When this person asks for scene 4 through their own Siri (their Siri key) or in Chat signed in as themselves, scene 9 runs instead, by its own rules (its alarm setting, its protections); the answer names it. The voice speakers, which can't tell voices apart, and everyone else run scene 4; a tap runs the scene tapped; a person's scene is never swapped again. A swap to a scene since deleted is ignored. `400` for a scene that doesn't exist, a scene swapped for itself, the same scene twice, or more than 10; `403` for a member; `404` for no such person. Kept in JSON backups with the person (`users.personal_scenes`), and copied for accounts that already exist, like nicknames.

---

### `POST /api/users`
**Body**
```json
{ "name": "jeff", "password": "secure-password", "role": "member" }
```
**Response 201**
```json
{ "id": 2, "name": "jeff", "role": "member" }
```

---

### `PATCH /api/users/:id/password`
User can change their own password. Admin can change any user's password.

**Body**
```json
{ "currentPassword": "old", "newPassword": "new-secure" }
```
**Response 204** — no body

---

### `DELETE /api/users/:id` — `admin` only
Cannot delete your own account.

**Response 204** — no body

---

## Home settings

The home's location and time zone. Saved in the `settings` table (`home_latitude`, `home_longitude`, `home_timezone`); until then, `LATITUDE`, `LONGITUDE` and `TIMEZONE` or `TZ` from the environment apply. `.env.example`'s San Francisco location and a `TZ` of `UTC` count as unset.

### `GET /api/home-settings`
Any signed-in user.

**Response 200**
```json
{
  "latitude": 40.7128,
  "longitude": -74.006,
  "timezone": "America/New_York",
  "located": true,
  "source": { "location": "settings", "timezone": "settings" },
  "today": { "sunrise": "2026-11-02T11:28:00.000Z", "sunset": "2026-11-02T21:53:00.000Z" }
}
```
`latitude` and `longitude` are `null`, and `today` is `null`, until a location is known. `source` is `settings`, `env`, or `none` / `default`.

---

### `PUT /api/home-settings` — `admin` only
**Body** (each part optional; latitude and longitude go together)
```json
{ "latitude": 40.7128, "longitude": -74.006, "timezone": "America/New_York" }
```
**Response 200** — the settings, as for `GET`. **400** for a latitude outside -90 to 90, a longitude outside -180 to 180, or an unknown IANA time zone. The backend switches its own time zone straight away and tells the scheduler to reload.

---

### `GET /api/home-settings/mcp` — `admin` only
**Response 200** — `{ "secret": "<MCP_SECRET>", "port": 3001 }`, for connecting an AI app.

---

## What's open

| Method | Path | Who | What |
|---|---|---|---|
| `GET` | `/api/openings` | any | `{ items, alarm, garagesCheckedAt, garageAlert }`. `garagesCheckedAt`: when the garage openers were last read, the longest ago of them (ISO), or null with none. `alarm` also has `live`: Alarm.com is sending changes as they happen. `items`: each garage door (Meross openers) and alarm door and window sensor, `{ key, name, kind: 'garage' \| 'door' \| 'window', state: 'open' \| 'closed' \| 'unknown' \| 'unwatched', openSince, deviceId?, bypassed? }`, garage doors first. `unknown`: not answering; `unwatched`: Alarm.com's "Not Monitored": it doesn't report open or closed (the panel still uses it when armed), so whether it's open isn't known. `alarm`: `{ connection, updatedAt, armed }`, or null with no alarm. `garageAlert`: `{ on, minutes, when: 'dark' \| 'always' }`. |
| `POST` | `/api/openings/check` | any | Reads the garage openers and Alarm.com again now, waiting up to 6 s, then answers as `GET /api/openings`. At most every 30 s for the whole HomeHub: a call sooner answers what HomeHub already has. |
| `PUT` | `/api/openings/garage-alert` | admin | `{ on?, minutes?, when? }`: the notification when a garage door is left open (minutes 5–240). Answers the saved settings; **400** for a bad value. |

## Away mode

Anyone signed in starts and ends it; admins choose what it does. Temperatures are °C.

### `GET /api/away`

`{ active, phase, since, until, endsAt, by, settings, unit, timezone, thermostats, has, lamps, alarm }`. `phase` is `away`, `warm` (past `endsAt`: thermostats back to normal for your return, everything else still on until someone is home) or `null` when off. `alarm` is `null` unless HomeHub is connected to Alarm.com; otherwise `{ armed: 'away' | 'stay' | 'night' | null, choice: 'none' | 'away' | 'stay', canDisarm }`, where `choice` is the last one made when starting, offered again, and `canDisarm` says an alarm PIN is set.

### `POST /api/away/start`

```json
{ "until": "2026-12-04T23:00:00.000Z", "arm": "stay", "bypass": false }
```

Starts Away mode, or while it's on changes only the day back (`until`, optional). While warming up, a later day back goes back to `away` (away temperatures until the new `endsAt`). `arm` (optional): `none`, `away` (doors, windows and motion) or `stay` (doors and windows: for a pet at home) arms every part of the alarm not already armed that way, first, and only when starting. **409** `{ code: "ALARM_OPEN_SENSORS", open: ["Back door"] }` when doors or windows are open: nothing is started; send again with `bypass: true` to arm anyway (the panel bypasses them). If the alarm can't be armed for another reason, Away mode starts anyway and the answer's `armNote` says why. **403** for `arm` from the AI assistant server: arming is for people in the app. Away mode never disarms the alarm by itself.

### `POST /api/away/end`

```json
{ "pin": "1234" }
```

Someone is home: ends it now. Lamps it turned on go off, cameras it resumed are paused again, thermostats still at away temperatures go back. With `pin` (optional), every part of the alarm armed or arming is disarmed first, as on the Alarm card. If the first can't be (a wrong PIN answers **403** `ALARM_PIN`, with `retryAfterSeconds` after too many; Alarm.com unreachable **503**), nothing ends. If a later part can't be, Away mode ends anyway and the answer's `disarmNote` names it. `pin` from the AI assistant server: **403**.

Away mode also ends when the alarm goes from armed to disarmed any other way (keypad, Alarm.com app, the Alarm card), and when "I'm home" (我返嚟喇, 我回来了, "Tôi về rồi") is said to Chat or a voice speaker while it's on, which never disarms and notifies everyone. A disarm in its first 2 minutes doesn't count (a panel changing Stay to Away). Doors opening in its first 10 minutes aren't asked about. A garage door (Meross) or an alarm door sensor opening while it's on sends a "Is that you?" notification (urgent, `tag: homehub-away-door`), at most every 15 minutes, and ends nothing. Three hours after the day back, still warming up, it asks once if you're still away.

### `PUT /api/away/settings` — `admin` only

`{ water?, cameras?, family?, lights?, warmUpMinutes?, thermostats?, pauseCameras? }`. `pauseCameras`: Wyze camera ids paused when Away mode ends by a disarm or I'm back, however they were turned on (`400` for a device that isn't one); not when it ends by voice. `GET /api/away` lists them as `cameras: [{ id, alias }]`.

## First-run setup — `admin` only

The guided setup after the first admin account is made. Mounted at `/api/setup`.

### `GET /api/setup`
```json
{ "finished": false, "step": "devices", "starters": [{ "id": "evening", "title": "Evening lights", "description": "…" }] }
```
`step` is one of `home`, `devices`, `rooms`, `starters`, `family`, `done`. A home with devices but no saved progress (set up before the wizard existed) reports `finished: true`.

### `PUT /api/setup`
Body `{ "step"?: "rooms", "finished"?: true }`. **400** for an unknown step.

### `GET /api/setup/places?q=springfield, il&tz=America/Chicago`
Up to 8 towns, best first: whole-name matches, then towns in `tz`, then bigger towns. Text after a comma narrows by region or country; US state abbreviations work. The town list ships with HomeHub (GeoNames, CC BY 4.0), so nothing leaves the house.
```json
[{ "name": "Springfield", "region": "Illinois", "country": "United States", "latitude": 39.8, "longitude": -89.64, "timezone": "America/Chicago", "label": "Springfield, Illinois, United States" }]
```

### `GET /api/setup/places/guess?tz=America/New_York`
The biggest town in that time zone, or `null`.

### `POST /api/setup/starters`
Creates starter automations, all or none.
```json
{ "starters": [
  { "id": "evening", "deviceIds": [3, 4], "offTime": "22:30" },
  { "id": "outdoor", "deviceIds": [5] },
  { "id": "goodnight", "deviceIds": [3, 4, 5] }
] }
```
`evening`: on at sunset, off at `offTime` (24-hour, default `23:00`). `outdoor`: on at sunset, off at sunrise. `goodnight`: a scene named Goodnight (or Goodnight 2, …) that turns the devices off.

**Response 201** `{ "schedules": 6, "scenes": ["Goodnight"] }`. **400** for an unknown starter, no devices, a bad time, or a protected device.

### `GET /api/setup/invites`
Invites that still work: `[{ "id": 1, "expiresAt": "…", "uses": 2, "maxUses": 10 }]`.

### `POST /api/setup/invites`
A new invite for up to 10 people, valid 24 hours. **201** with the same fields plus `code`, returned only this once; only its hash is stored. The join link is `<HomeHub address>/join#<code>`.

### `DELETE /api/setup/invites/:id`
Cancels an invite. **204**, or **404**.

---

## Activity

Every device change and its cause. Anyone signed in can read it.

| Method | Path | Does |
|---|---|---|
| `GET` | `/api/activity` | Newest first. Query: `deviceId`, `room` (empty for no room), `source`, `kind` (`power` or `online`), `before` (an id, for paging), `limit` (max 200). Each entry: `{ id, deviceId, deviceName, driverType, room, kind, state, source, detail, via, userName, at, onForSeconds }`. `onForSeconds` is set on a power-off that followed a power-on. |
| `GET` / `PUT` | `/api/activity/settings` | `{ keepDays }`, 7–730, default 90. `PUT` is admin only. |

`source` is one of `app`, `scene`, `schedule`, `timer`, `motion`, `chat`, `voice`, `assistant`, `shutoff`, `outside` or `homehub`. `detail` names the scene, schedule or motion rule. `via` says what started a scene, such as `chat`. Repeating a device's current state isn't recorded.

`GET /api/devices` also includes `autoOff`: when a device that's on will turn itself off, as `{ at, cause, detail, afterMinutes? }`. `cause` is `timer`, `motion` or `schedule`; `detail` names the motion rule or schedule. `at` is null while a motion rule waits for the room to empty, with `afterMinutes` set. The earliest applies. `GET /api/devices/auto-off` returns just these, keyed by device id, and a `motion` socket event (`{ deviceId, occupied }`) signals that one may have moved.

`GET /api/devices` includes `lastChange`: each device's latest on/off entry. Requests with the header `x-homehub-client: mcp` are recorded as `assistant`; the MCP server sends it. The scheduler sends the schedule's `label` to `/internal/devices/:id/execute`.

---

## Cameras (Wyze)

Cameras are devices with `driverType: "wyze"` and `driverConfig: { cam: "<bridge name>" }`. `POST /api/devices/:id/on` resumes one and `/off` pauses it, through the Wyze cloud (`run_action` `power_on`/`power_off`); its state is Wyze's property `P3`, cached for 5 minutes. A Wyze problem answers with its status and `code: "CAMERA_ERROR"`, such as `409` when signed out. A camera the bridge lacks reads as offline. They're always protected; Chat and voice may resume them but not pause them. Cameras added under another bridge name are relinked by `mac`.

| Method | Path | Who | Does |
|---|---|---|---|
| `GET` | `/api/cameras/bridge` | any | `{ state }`: `off` (turned off in Settings), `not-configured` (`HOMEHUB_CAMERA_BRIDGE=0`), `signed-out`, `starting` (restarting with a new sign-in), `sign-in-failed` (with `detail`), `unreachable`, `unauthorized` or `ready` (with `cameras`) |
| `POST` | `/api/cameras/bridge/login` | admin | Body: `{ email, password, keyId, apiKey }`. Saved in the data volume's `wyze` folder (mode 0600) for the bridge, which restarts with it. HomeHub uses it too, for pausing, keeping its Wyze token there as `homehub-auth.json`. Waits up to 90 s, then returns the new state; `422` if Wyze turns it down. |
| `DELETE` | `/api/cameras/bridge/login` | admin | Signs out: deletes the saved sign-in and HomeHub's Wyze token, and the bridge stops. Returns the new state. |
| `GET` | `/api/cameras/bridge/cameras` | admin | Cameras on the Wyze account: `[{ cam, name, model, ip, mac, streaming, added }]` |
| `GET` | `/api/cameras` | any | Added cameras: `{ bridgeError, cameras: [{ deviceId, name, room, cam, model, canPan, watching, online, streaming, picture, lastPictureAt, noPictureSince, noPictureHint, lastMotionAt, latestSnapshot }] }`. `picture` is `ok`, `failing` (two failed pictures in a row) or `unknown`, from every picture HomeHub asks the bridge for, plus one every 5 minutes for a camera nobody is watching; `streaming` is the bridge's own claim, which it makes for every camera. `canPan` is true for Pan cameras (`HL_PAN2`, `HL_PAN3`, `HL_PANP`, `WYZECP1_JEF`). `noPictureHint` says whether the camera's hardware address is on HomeHub's network (`/proc/net/arp`). A failing camera that is on the network gets its bridge stream restarted, at most every 10 minutes (one answering at another address than the bridge has is dialled there through go2rtc's `PUT /api/streams` when Wyze doesn't list the new address yet), and a resumed camera from 8 s after resuming, every 6 s until it sends a picture, for up to 2 minutes (one that sends a picture is left alone). |
| `GET` | `/api/cameras/:deviceId/live.jpg` | any | A picture now, tried twice. `?cached=1` (for thumbnails) tries once. `404` when the camera gives none. |
| `POST` | `/api/cameras/:deviceId/snapshots` | any | Saves a picture now. Returns the snapshot. |
| `POST` | `/api/cameras/:deviceId/ptz` | any | Turns a Pan camera. Body: `{ action }`, one of `left`, `right`, `up`, `down` or `stop`. A move keeps going until `stop`, another move, or the end of the camera's range; repeat it at least once a second while the arrow is held, or HomeHub sends `stop` after 1.5 s (`WYZE_PTZ_HOLD_MS`). Repeats of the move under way don't reach the camera. `204` when sent; `409` for a camera that doesn't turn; `501` when the bridge image predates pan and tilt; `502` when the camera doesn't answer. |
| `GET` | `/api/cameras/:deviceId/hls/<file>` | any | Live HLS video relayed from the bridge's go2rtc, starting at `index.m3u8`, then `hls/playlist.m3u8` and `hls/segment.ts` |
| `POST` | `/api/cameras/:deviceId/talk` | any | Hold to talk. Body: `{ offer }`, a WebRTC offer with a microphone track (sendonly) and an audio track to receive (recvonly), which go2rtc needs to treat it as a viewer. Returns `{ answer }`; the sound then goes from the browser to the bridge's go2rtc directly, which plays it on the camera. `409` when the camera has no speaker go2rtc can use; `502` when the camera can't be reached. `POST /api/ip-cameras/:id/talk` does the same through the camera relay, and a Ring camera talks on its live video connection after `POST /api/ring/live/:sessionId/speaker` turns its speaker on. |
| `GET` | `/api/cameras/summary` | any | For the Dashboard: `{ enabled, wyze, ring, ip, latest }`, the number of cameras of each kind and the newest snapshot (`null` when there is none or cameras are off) |
| `GET` | `/api/cameras/snapshots` | any | Newest first. Query: `deviceId`, `camera` (a key such as `ring-123`), `brand` (`wyze`, `ring` or `ip`), `before` (an id, for paging), `limit` (max 200) |
| `GET` | `/api/cameras/snapshots/:id/image` | any | The JPEG |
| `DELETE` | `/api/cameras/snapshots/:id` | admin | Deletes it. Returns `204`. |
| `GET` / `PUT` | `/api/cameras/settings` | any / admin | `{ enabled, motionSnapshots, notify, keepDays (1–365), cooldownSeconds (5–3600) }`. `enabled: false` hides Cameras from the menu and stops the motion watch. The motion watch asks the Wyze cloud for new events (`/v4/device/get_event_list`, signed) every 10 s, looking back 3 minutes, and saves a frame from the bridge for each motion event (Wyze's own picture is tried first, but its links need a login HomeHub doesn't have). Sound-only events are skipped. Wyze allows an account 300 of these per 5 minutes, shared with the Wyze app; the watch checks every 30 s when fewer than 100 are left, and waits 5 minutes after a `429`. `lastMotionAt` on `GET /api/cameras` is the last motion Wyze reported since HomeHub started. Responses add `bridgeInstalled` (false with `HOMEHUB_CAMERA_BRIDGE=0`). |

A `camera:snapshot` socket event announces each new snapshot. The backend reaches the bridge's API at `WYZE_BRIDGE_URL` (default `http://127.0.0.1:5080`), sending `WYZE_BRIDGE_API_KEY` as a Bearer token, and its go2rtc at `WYZE_GO2RTC_URL` (default `http://127.0.0.1:1984`). Pan and tilt use `POST /api/wyze/ptz?src=<cam>&action=…` on that go2rtc, which HomeHub's bridge image adds ([packages/wyze-bridge](../packages/wyze-bridge/README.md)).

---

## Discovery networks

| Method | Path | Does |
|---|---|---|
| `GET` | `/api/devices/discover/networks` | `{ own, extra, suggested, max }`, each a list like `"192.168.1.x"` |
| `PUT` | `/api/devices/discover/networks` | `admin` only. Body: `{ networks: ["192.168.1.x"] }`. Accepts `192.168.1.x`, `192.168.1.0/24` or `192.168.1`. Private /24s only, up to `max`. HomeHub's own networks are dropped. |

`POST /api/devices/discover` searches HomeHub's own networks and these. Kasa, Shelly, Tuya and Meross devices are found there by asking each address directly, since broadcasts don't cross routers.

---

## Meross — `admin` only

| Method | Path | Does |
|---|---|---|
| `GET` | `/api/meross/login` | `{ email, signedIn }` |
| `PUT` | `/api/meross/login` | Body: `{ email, password, code? }`. Signs in to the Meross cloud and stores only the account key (`settings.meross_key`). Returns `{ email, signedIn, rejectedBy }`, where `rejectedBy` lists registered Meross devices that refused the key. `422` with code `MEROSS_CODE_REQUIRED` when Meross wants a verification code, or `MEROSS_LOGIN_REJECTED`. `502` if Meross can't be reached. |
| `DELETE` | `/api/meross/login` | Forgets the key and token. Returns `204`. |
| `GET` | `/api/meross/devices` | Garage door openers on the Meross account: `[{ uuid, name, type, online, registered }]`. Empty without a token from a recent sign-in. |

`GET /api/meross/login` and `PUT` also return `hasNames`, which is true when HomeHub has the token it uses to read device names.

Meross garage doors use `driverType: "meross"`. `state: true` means open. They're always protected.

---

## Backups — `admin` only

JSON backups of settings tables (users, devices, thermostats, thermostat_schedule, sensors, scenes, scene_actions, schedules, motion_rules, motion_rule_devices, ip_cameras, settings, notification_preferences, push_subscriptions, checkins, reminders, sos_buttons, floor_maps, floor_pins), stored in `data/backups`. History tables aren't included. `floor_maps.image` is the picture as base64 text, shown as `<hidden>` by View / Edit and put back on save. Request bodies under `/api/backups` may be up to 40 MB (5 MB elsewhere), read only after the admin check. The hourly backup sync (`GET /sync/snapshot`) carries the same tables; the active HomeHub's `GET /api/backups/sync` gives `serving.last.address`, the backup that last copied it.

| Method | Path | Does |
|---|---|---|
| `GET` | `/api/backups` | Lists backups, newest first: `{ name, createdAt, note, size, counts }` |
| `POST` | `/api/backups` | Creates one. Body: `{ note? }`. Returns `201` with the entry. |
| `POST` | `/api/backups/upload` | Adds a backup file from another HomeHub. Body: `{ content }`. It's checked with a test restore, and refused if it has `"<hidden>"` values. Returns `201` with the entry, named `uploaded-*.json`. Restoring is a separate call. |
| `GET` | `/api/backups/:name/download` | The whole file as an attachment, passwords and keys included |
| `GET` | `/api/backups/:name` | `{ name, content }`, where secrets in `content` are `"<hidden>"` |
| `PUT` | `/api/backups/:name` | Saves edited text. Body: `{ content }`. `"<hidden>"` values are filled back in from the saved file by row id. The edit is test-restored and rolled back first; a failure returns `400` with the reason. |
| `POST` | `/api/backups/:name/restore` | Saves the current state as `before-restore-*.json`, then replaces each table present in the file, except that `users` are merged: accounts already here are kept as they are, and backup accounts with a new name are added (with their `push_subscriptions` and `notification_preferences`). `home_latitude`, `home_longitude` and `home_timezone` stay if set here. Returns `{ counts, removed, accounts: { added, kept }, safetyBackup }`. |
| `DELETE` | `/api/backups/:name` | Deletes it. Returns `204`. |
| `GET` | `/api/backups/email` | Emailing backups: `{ emailReady, recipients, passphraseSet, hint, auto, every, paused, last }`. `every`: days between automatic emails, 7, 14 or 30 (7 to start). |
| `PUT` | `/api/backups/email` | Body: `{ passphrase?, hint?, auto?, every? }`. Turning `auto` on sends the first one straight away. An automatic email is due the chosen `every` days after the last, or after an update if none went in 7 days; it's sent only if the backup's fingerprint (what people set, leaving out timestamps and what changes by itself) differs from the last one sent, or that was 90 days ago. All of these settings stay on this HomeHub, out of backups. |
| `POST` | `/api/backups/:name/email` | Emails that backup, encrypted with the passphrase, to the alert addresses. |

Names must match `^[A-Za-z0-9][A-Za-z0-9._-]*\.json$`. A restore removes history rows whose device, sensor or user isn't in the backup.

---

## Pausing automations

| Method | Path | Who | Notes |
|---|---|---|---|
| `GET` | `/api/system/automations` | any | `{ paused }` |
| `PUT` | `/api/system/automations` | admin | Body: `{ paused }`. While paused, this HomeHub runs no schedules (`/internal/devices/:id/execute` and `/internal/scenes/:id/run` answer `{ skipped: true, paused: true }`), motion rules, timers, camera motion snapshots or automatic water shutoff. Resuming drops timers that ran out while paused, without switching anything. The setting is left out of backups, and a restore keeps this HomeHub's value. |

## Health and versions

| Method | Path | Who | Notes |
|---|---|---|---|
| `GET` | `/api/system/health` | any | `{ status: 'ok' \| 'attention' \| 'problem', checkedAt, version, items }`. Each item is `{ id, group, label, level: 'ok' \| 'warn' \| 'error' \| 'info', detail, link?, action? }`, where `detail` says what to do in plain words and `action: 'restart-voice-bridge'` offers admins the button below. Services are probed at their health or root addresses only. The `batteries` item (group Devices) is `warn` with the low ones named when an alarm sensor or a Ring battery camera (20% or less) reports a low battery, `ok` when none does, and absent when neither can be read. The `devices` item names devices that aren't responding, longest silent first, with how long when it's an hour or more ("Porch (5 hours)"); one whose hardware address now answers at another address is named with it, and the item links to `/settings`. It also carries `offline: [{ id, alias, kind, silentFor, movedTo, steps, guide }]`, one per device not answering: `kind` such as "Kasa plug", `silentFor` such as "5 hours" (null under an hour), `movedTo` the address it answers at now or null, `steps` what to check for that kind of device in order (power, Wi-Fi, the maker's app; `system/device-help.ts`), and `guide` the user guide on GitHub at that kind's heading. The hardware address is noted in `devices.net_mac` whenever the device answers. The `disk-wear` item (group Computer, label "SD card wear" or "Disk writes") averages the bytes written a day to the disk holding the data folder since the computer started (`/proc/diskstats`); on an SD card it estimates the years a card of that size lasts (300 × its size in writes), `warn` under 2 years, `info` until it has run a day, and absent where `/proc` can't be read. |
| `GET` | `/api/system/version` | any | Also returns `canSwitch` (the updater service answers) and `previous`, the older release that ran before this one, or `null`. |
| `POST` | `/api/system/switch` | admin | Body: `{ version }`. Only `previous` or the latest release. Saves `backups/before-version-<from>-to-<to>.sqlite`, then asks the updater; **202** once it has started. `400` `VERSION_NOT_OFFERED` or `ALREADY_RUNNING`; `409` `BUSY`; `503` `UPDATER_OFFLINE`. |
| `GET` | `/api/system/switch-status` | admin | The updater's last switch: `{ busy, current, last: { version, from, ok, step, finished } }`, where a failed `step` of `download` means nothing changed. `null` without the updater. |
| `GET` `PUT` | `/api/nlp/voice` | admin | Settings → Voice control: `{ enabled, languages }`, where `languages` is `en` plus optionally `yue` (Cantonese) and `vi` (Vietnamese). GET also returns `languagesOffered` and `bridge: { state: 'off' \| 'starting' \| 'running', kind: 'docker' \| 'service', version, languages, detail, applying } \| null`: `languages` the bridge runs with (null before v0.1.60), `detail` what it's doing while starting ("Downloading the Vietnamese voice: 45% of 60 MB"), and `applying` true while it still runs with other languages than the saved ones. `bridge.speakers` lists each speaker `{ name, connected }`, and for a Voice PE also `wakeWords: [{ id, name, on }]`, `sensitivity`, `sensitivities`, `applying` (chosen, not on the speaker yet), and `volume` (its own, 0–100) with `announceVolume` (chosen for reminders and pages, or `null`). GET also returns `maxWakeWords` (default 3) and `wakeWordLimits: { min, max, default }`. |
| `PUT` | `/api/nlp/voice/chime` | admin | `{ chime }`: the sound before a page, a spoken reminder or a check-in, one of `dingdong` (the default), `rising`, `bell`, `marimba`, `beep`, `none`. GET `/api/nlp/voice` returns it as `chime`, with `chimesOffered`. Applies to the next announcement; the bridge doesn't restart. |
| `GET` | `/api/nlp/voice/chime/:name` | admin | The chime alone as `audio/wav`, made by the voice bridge (`GET 127.0.0.1:39501/chime?name=`), to hear in Settings. 404 for a name not offered, 502 or 503 when the bridge can't make it. |
| `GET` | `/api/nlp/voice/page-speakers` | admin | `{ speakers: [{ key, kind: 'sonos' \| 'voice' \| 'google', name, model, use, quietFrom, quietTo }] }`: every speaker pages can be said on, Google ones found on the network (`cast/speakers.ts`; not TVs, Chromecasts or groups). `key`: `sonos:<device id>`, `voice:<name>` or `cast:<id>`. A page leaves out those not used and those in their quiet hours (the answer adds `page.quiet`), and a Google speaker playing something (`page.google_busy`). |
| `PUT` | `/api/nlp/voice/page-speakers` | admin | `{ key, use, quietFrom, quietTo }`: one speaker's choice; quiet hours `HH:MM` on the home's clock, past midnight allowed, or null for none (`family/page-speakers.ts`, setting `page_speakers`). 400 for anything else. |
| `PUT` | `/api/nlp/voice/false-wakes` | admin | `{ days }`: keep wakes that came to nothing (talk, a TV, a filler sound, a miss) for `7`, `14` or `30` days, on this computer only, to retrain the wake words; `0` (the default) is off and has the bridge delete every clip. Real commands and listening again after a question are never kept. `GET /api/nlp/voice` returns `falseWakeDays` and `falseWakeDaysOffered`. The bridge has it within 10 seconds, without restarting. |
| `GET` | `/api/nlp/voice/false-wakes` | admin | How many are kept: `{ days, count, wakeWords: { [wake word]: count }, oldest, newest, recent }` (times in seconds since 1970), `recent` being the newest 50, `[{ file, at, wake, why, heard, seconds, speaker }]`, from the bridge (`GET 127.0.0.1:39501/false-wakes`). 503 while voice control isn't running, 502 from a bridge too old to keep them. |
| `GET` | `/api/nlp/voice/false-wakes.zip` | admin | Every clip as one zip: a folder per wake word of 16 kHz mono WAVs (at most 10 s each), `false-wakes.csv` with what each was heard as and why it came to nothing, and a README for the training notebook's "not the wake word" step. |
| `GET` `DELETE` | `/api/nlp/voice/false-wakes/clip?file=` | admin | One clip, by its `file` from `recent`: GET plays it (`audio/wav`), DELETE deletes it (`{ deleted: 1 }`). 404 for one that isn't kept: the bridge reads and deletes only clips in its own list. |
| `DELETE` | `/api/nlp/voice/false-wakes` | admin | Deletes every clip kept: `{ deleted }`. Keeping carries on if it's on. |
| `GET` | `/api/nlp/voice/wake-recordings` | admin | Wake word recordings, made by a speaker itself to retrain a wake word: `{ count, wakeWords: { [wake word]: { [who]: count } }, counts, session, recent, speakers }`. `counts`: how many one session can record (`10`, `25`, `50`, `100`); `session`: the latest, `{ speaker, wake, who, want, count, state, message, started, ended }`, `state` being `starting`, `listening`, `done`, `stopped` or `failed`; `recent`: the newest 50, `[{ file, at, wake, who, seconds, peak }]` (`peak` 0–1, the loudest sample); `speakers`: those that can record now (connected, and able to listen without a wake word). From the bridge (`GET 127.0.0.1:39501/wake-recordings`). 503 while voice control isn't running, 502 from a bridge too old to record. |
| `POST` | `/api/nlp/voice/wake-recordings/start` | admin | `{ speaker?, wake, who?, count }`: the speaker beeps and listens with no wake word; each time someone speaks it keeps what was said, beeps and listens again, until `count` are kept, nobody speaks twice in a row, 20 minutes pass, or it's stopped, then plays a different sound. Nothing heard meanwhile is a command. It keeps the speaker's second microphone channel, the one its wake word engine listens to, trimmed to the speech (at most 4 s, 16 kHz mono). `speaker` may be left out when only one can record. Answers `{ session }`; 409 with `{ error }` when one is already recording, the speaker isn't connected or can't listen without a wake word, or 2,000 clips are kept. |
| `POST` | `/api/nlp/voice/wake-recordings/stop` | admin | Stops after the clip it's listening for: `{ stopping }`. |
| `GET` | `/api/nlp/voice/wake-recordings.zip` | admin | Every clip as one zip: a folder per wake word of WAVs named after who said them, `wake-recordings.csv` (who, when, speaker, channel, seconds, peak) and a README for the training notebook's "your own recordings" step. |
| `GET` `DELETE` | `/api/nlp/voice/wake-recordings/clip?file=` | admin | One clip, by its `file` from `recent`: GET plays it (`audio/wav`), DELETE deletes it (`{ deleted: 1 }`). 404 for one that isn't kept. |
| `DELETE` | `/api/nlp/voice/wake-recordings` | admin | Deletes every clip: `{ deleted }`. |
| `PUT` | `/api/nlp/voice/wake-word-limit` | admin | `{ max }`: the most wake words a speaker may have on at once, 1 to 5. Speakers with more on keep them until one is changed. |
| `PUT` | `/api/nlp/voice/speakers` | admin | A speaker's wake words, sensitivity and volume for announcements: `{ name, wakeWords?: string[], sensitivity?: string, announceVolume?: number \| null, room?: string \| null }`, `wakeWords` being the ids to have on (at least one, at most `maxWakeWords`). `room` is one of the rooms devices are in (each speaker in `GET` has `room` and `rooms`), or `null` for not set: "turn on the light" said to the speaker then means that room's lights. `announceVolume` (30–100, or `null` for the speaker's own) is the volume reminders, check-ins and pages are said at when it's louder than the speaker's, which comes back afterwards; only for a speaker that reports its `volume` and can announce. 404 for a speaker that hasn't checked in, 400 for what it can't do. The voice bridge sets it on the speaker within about 10 seconds. |
| `GET` | `/internal/voice/config` | internal key | `{ enabled, languages, version }`, for the voice bridge that comes with HomeHub: it waits until `enabled`, and restarts when `version` changes. Also `announcements` to say and `asking`: questions waiting for a yes or no, `{ id, lang, kind? }`, kind `checkin` or `movement` (none for a reminder). Also `falseWakeDays` (0 off, or 7, 14 or 30), not part of `version`, and `messagesVersion`: the bridge fetches `/internal/voice/messages` when it differs from its own. |
| `GET` | `/api/lyrics/now?device=<id>` or `?spotify=1` | any | The lyrics of what's playing on that Sonos speaker's group (the first playing without `device`), or on the signed-in person's own Spotify: `{ song: { where, title, artist, album, durationS, positionMs, playing }, lyrics: { title, artist, synced: [{ at, text, words?: [{ at, text }] }] \| null, plain, instrumental, source } \| null, script, convertible, at, now }`. `at` is when `positionMs` was true and `now` HomeHub's clock as it answered, both HomeHub's time (a playing Sonos is followed to the moment its second turns over). `words` when LRCLIB has word timing. `script=original\|traditional` picks how lyrics in simplified characters are shown (default: traditional when the song is named in traditional, or the household speaks Cantonese and not Mandarin); `convertible` says whether there's a choice. `sounds=jyutping\|pinyin\|off` asks for how each Chinese character is said (`lyrics/sounds.ts`; default: Jyutping for a household with Cantonese, pinyin for one with Mandarin): `sounds: { kind, synced: [[sound \| null, …one per character of the line's text]] \| null, plain: [[…]] \| null } \| null`, and `soundsOffered` says whether the lyrics have Chinese in them. `explain` says whether a line can be explained (a Claude key is saved), and `languages` lists the household's languages to explain in. `replay` says whether a line can be played again (`POST /api/lyrics/replay`: the person's own Spotify, playing on a phone, with timed lyrics); `song.onPhone` is set for Spotify. From LRCLIB (`lyrics/lrclib.ts`), looked up only when asked, kept in memory a day. `404` when nothing is playing there; `503` when LRCLIB can't be reached. |
| `POST` | `/api/lyrics/explain` | any | `{ device? \| spotify?, script?, title, index, lang, sounds? }`: line `index` of what's playing there (as `GET /api/lyrics/now` lists its lines, in `script`) explained by Claude in `lang` (`en`, `yue`, `zh` or `vi`) for someone learning it: `{ line, lang, translation, words: [{ text, sound, meaning }], note }`. The line and the lines beside it are taken from the song's own lyrics here, so only song lines reach Claude; `title` must match what's playing. `words` are only words really in the line (at most 4), with their sounds worked out by HomeHub when `sounds` is `jyutping` or `pinyin`; `note` is slang, an idiom or a reference, or null. Uses the household's Anthropic key and counts toward its monthly limit (`lyrics/explain.ts`); answers are kept in memory, and each person may have 60 new lines explained an hour. `409` `NO_CLAUDE`, `OVER_LIMIT` or `SONG_CHANGED`, `429` `TOO_MANY`, `503` `FAILED` when Claude doesn't answer, each with a message in `lang`. |
| `POST` | `/api/lyrics/replay` | any | `{ title, index, script?, lang? }`: takes the signed-in person's own Spotify back to the start of timed line `index` (300 ms early) of what's playing: `{ positionMs }`. Only when that Spotify is playing on a phone (Spotify's device type `Smartphone`), checked again just before the jump, so it never moves a speaker in the house; `GET /api/lyrics/now?spotify=1` says `replay: true` when it can. `409` `NOT_ON_PHONE` or `SONG_CHANGED`, `503` `FAILED`, each with a message in `lang`. Saying a line aloud is done by the phone itself (the browser's speech synthesis), not HomeHub. |
| `GET` | `/api/messages` | admin | Settings → What HomeHub says: every message, `{ maxLength, messages: [{ id, params, note?, moment?, safety?, text: { en, yue, zh, vi }, own: { [lang]: text } }] }`. `own` is the household's wording. |
| `PUT` | `/api/messages/:id` | admin | `{ lang, text }` saves the household's wording for the message in that language (`text: null` resets it to HomeHub's). `400` with why when it can't be saved: a value the message doesn't have, a brace left open, a safety message, or English chosen under Voice replies. Said from then on everywhere, and the voice bridge fetches it with `messagesVersion`. |
| `POST` | `/api/messages/preview` | admin | `{ id, lang, text }` → `{ preview }`, the wording filled with example values in that language. |
| `GET` | `/internal/voice/messages` | internal key | What a voice speaker says on its own, from the message catalog (`messages/voice-messages.ts`): `{ version, messages: { [id]: { en, yue, zh, vi } }, lists: { [lang]: { sep, and } } }`. The bridge has the same built in (`homehub_voice/messages.json`, from `scripts/build-voice-messages.js`) for when HomeHub can't be reached. |
| `POST` | `/api/system/voice-bridge/restart` | admin | Asks the voice bridge to restart at its next check-in, within a minute. **202**; **409** if it isn't checking in. |
| `POST` | `/internal/voice/status` | internal key | The voice bridge checks in every minute, and every 5 seconds while starting: `{ version, speakers: [{ name, address, connected, volume? }], state, id, kind, languages?, detail? }`, where `volume` is a Voice PE's own (0–100), and `languages` are the ones it runs with and `detail` says what it's doing while starting. Between check-ins it reads `/internal/voice/config` every 10 seconds, and restarts when its version changes. Answers `{ ok, namesVersion, configVersion, restart }`: the bridge fetches names again when `namesVersion` changes, and restarts when `restart` is true. |
| `POST` | `/internal/voice/command` | internal key | What a speaker heard: `{ text, lang?, ask?, questions?, retry?, heard?, wake?, nameAlone?, spoken? }`. `spoken`: a command the bridge read itself in Cantonese, Mandarin or Vietnamese and sent as English (`{ name, action: 'on' | 'off' | 'scene', minutes?, verb? }`, the name as said); the answer then comes in `say`, in `lang`, from the message catalog (`nlp/voice-words.ts`), or without `say` when HomeHub has no words for it in that language. Answers `{ handled, response, say?, lang?, actions, confirmId?, listen? }`. A scene that arms the alarm, picked out of longer talk ("Good night. Thank you."), isn't run: `say` asks "Should I run Good night? It arms the alarm." with a `confirmId`, and a yes to `/internal/voice/confirm/:id` runs it; a bridge that can't ask gets `handled: false`. `listen: true` means `say` asks something other than yes or no ("Which speaker?" for a song with no room said): the speaker listens for the answer without the wake word and sends it as the next `text`; a speaker's room alone, within a minute, plays the song asked for there. A question about a device ("is the garage closed?", 車房門閂咗未？, "Đèn bếp bật chưa?") is answered from device states before any command is read, in the language asked; a garage door found open is offered to be closed: `say` ends with "Should I close …?" and `confirmId` is set, for bridges that send `ask` or `questions`. A question about the robot vacuum ("what rooms does the vacuum know?", 掃地機做緊咩？, "Robot hút bụi đang làm gì?") is answered from its learned rooms and status, read only, before any command is read; said in Cantonese, Mandarin or Vietnamese, a room name with no words in that language is counted, not said. A music command ("play Good Riddance in the kitchen", 下一首, "âm lượng 30") is done on the Sonos speakers as in Chat, and said back in the language heard; so is a page ("tell the kitchen dinner is ready", 廣播食飯喇, "reply I'm coming"). `speaker` is the speaker's name: when its room is set (Settings → Voice control), a command whose name is no particular light ("turn on the light", 開燈, "lights" with `spoken.name` "đèn") switches that room's lights only. `roomOnly: true` asks for only that, and is `handled: false` when the room isn't set (the bridge then asks which light). `nameAlone: true` means `text` is a device's name heard with no on or off word: `say` asks about the change it most likely needs (off if any is on, on if all are off), with a `confirmId`; a name it can't guess (a camera, a garage door, a thermostat, the vacuum, or a state it doesn't know) gets `handled: false` with no `say`, so the speaker asks on or off. A known name with a word or two misheard around it ("turn on đèn bếp sầu riêng") is switched by that name, unless the other words say when, whether or how long, name another device, or join two things. `wake`, the wake word the speaker was woken with, is kept with what was heard (`voice_commands.wake`), so false wakes can be counted per word; bridges after v0.4.9 send none when the speaker listened again after a question. |
| `POST` | `/internal/voice/asks/:id` | internal key | The answer heard to a question listed in `asking` (`/internal/voice/config`): `{ answer: 'yes' \| 'no', kind? }`. No `kind`: a reminder's "done yet?"; `checkin`: a check-in's "are you OK?"; `movement`: a tai chi time's "shall we?", whose yes starts the routine on that speaker. **404** once it isn't asking. |
| `POST` | `/internal/voice/confirm/:id` | internal key | The yes or no to a question with a `confirmId`: `{ answer: 'yes' \| 'no', heard? }`. Answers `{ handled, response, lang, actions }`; **404** once it isn't asking (answered, or after 2 minutes). |
| `GET` | `/internal/voice/device-names` | internal key | `{ names, scenes, groups, version }`: every device name, nickname, room and scene name; the scenes' names among them; and `groups`, each device's alias with its nicknames (devices with at least one nickname). |
| `GET` | `/internal/voice/scales` | internal key | For reading the bathroom scale (`body/relays.ts`; the bridge's `homehub_voice/scale.py`, every 60 s, voice on or off): `{ relays: [{ id, name, host, key, setKey? }], unit, utcOffsetMinutes, lastWeightKg, pollSeconds }`. `setKey`: give the relay this key first (ESPHome zero-key provisioning), only at `address`, where it was when the admin added it, and only if its `mac` matches. `unit` (`lb` or `kg`) is shown on the scale; `utcOffsetMinutes` sets its clock; `lastWeightKg` (or `null`) goes in its guest profile; `pollSeconds` is when to ask again (5 while a key is waiting to be given, else 60). |
| `POST` | `/internal/voice/scales/status` | internal key | How each relay is doing: `{ relays: [{ id, connected, error?, scaleSeenAt?, keySet? }] }`, on a change and every 60 s. `keySet: true`: the relay took the key HomeHub made. Answers `{ ok: true }`. |
| `POST` | `/internal/voice/scales/found` | internal key | HomeHub's relays announced on the network now (mDNS, project `homehub.ble_relay`): `{ relays: [{ mac, device, address?, provisionable? }] }`, on a change and every 60 s; forgotten after 3 minutes without one. Answers `{ ok: true }`. |
| `POST` | `/internal/voice/weigh-ins` | internal key | One weigh-in: `{ relayId, scale, address, weightKg, resistance, at? }` (`resistance` in ohms, `null` with shoes on). **201** `{ id, personId }`: given to the person whose last weight in 90 days it's within 2 kg (or 3%) of and clearly closest to, or to the only profile unless it's far from their last; else `personId: null`, asked in the app. The same scale, within 0.05 kg and 2 minutes of the last, is the same weigh-in: **200** with its id. |

`POST /api/system/update` uses the updater when it answers, switching to the latest release, and Watchtower otherwise.

## WebSocket Events (Socket.io)

Connect to `ws://<pi-ip>:3000` with a valid JWT:
```js
const socket = io('http://pi-ip:3000', {
  auth: { token: accessToken }
});
```

### Events from server → client

| Event | Payload | Description |
|---|---|---|
| `device:state` | `{ id, alias, state, wattage }` | A plug was toggled |
| `device:energy` | `{ id, alias, wattage, voltage, current }` | Periodic energy poll |
| `device:online` | `{ id, alias, online }` | Device came online or went offline |
| `schedule:fired` | `{ scheduleId, label, deviceAlias, state }` | A schedule just executed |
| `nlp:action` | `{ summary, deviceAlias, state }` | NLP command took an action |

---

## Error Format

All error responses use a consistent shape:

```json
{
  "error": "Human-readable message",
  "code": "DEVICE_NOT_FOUND"
}
```

Common HTTP status codes:
- `400` — bad request / validation error
- `401` — missing or invalid JWT
- `403` — valid JWT but insufficient role
- `404` — resource not found
- `409` — conflict (e.g. alias already exists)
- `503` — device unreachable / Kasa TCP timeout
