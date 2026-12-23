# LoRa sensors (plan)

Written 2026-12-22, after Seeed's "Seeed LoRa Module in 2026" post (Wio-S3, Wio-SX1262-1W, Wio-LR2021). The question
was what HomeHub could do with them, and how useful that is for an ordinary household.

## What LoRa adds

LoRa sends a few bytes a long way on very little power: about 1–2 km in a suburb, through walls and into a meter pit,
from a sensor that runs for years on batteries. It's slow (a sensor reading, not a video) and it isn't for inside
the house, where Wi-Fi already reaches. It's for the places Wi-Fi doesn't: the mailbox, the detached garage, the side
gate, the garden, the water meter at the curb, someone out for a walk.

In the US it uses 915 MHz, which needs no licence or registration.

## How it connects to HomeHub

```
mailbox, garage, gate… (battery LoRa sensors)
        │  LoRa 915 MHz, encrypted
        ▼
LoRa receiver near the HomeHub computer (ESPHome, plugged in)
        │  Wi-Fi, the ESPHome web server's /events
        ▼
HomeHub: a device per sensor, door/temperature/alert rules, speakers, push
```

- **The receiver:** one small board plugged in near the HomeHub computer, running HomeHub's own ESPHome firmware
  (as `firmware/ble-relay` does for the bathroom scale). ESPHome drives the SX1262 radio (`sx126x`) and passes sensor
  states between boards over it (`packet_transport`), with no server or broker in between. HomeHub reads the states from
  the receiver as it reads a wave sensor's gestures (`wave/sse.ts`).
- **Local only.** No LoRaWAN network server and no The Things Network: nothing leaves the house, as with everything
  else in HomeHub.
- **A key per sensor.** `packet_transport` sends in the clear unless it's given a key: each sensor gets its own
  (`encryption`), with `rolling_code_enable` so a recorded message can't be replayed (the gate saying "closed" when
  it's open). HomeHub makes the key and gives it to the sensor the way relays get theirs: once, in the minutes after it
  first powers up, never typed or shown. That's the same rule as AuraFlow's per-sensor key (see the security pass).
- **In HomeHub:** each LoRa sensor is a device of a new kind in `devices/kinds.ts` (door, temperature, moisture,
  button), so the existing rules work on it: door alerts and "left open for 10 minutes", the floor map's marks, push,
  and spoken announcements. Its battery and last-heard time show on its card; "not heard for a day" is an alert.

## Ideas, most practical first

### 1. Mailbox and parcel box: first
A tilt or reed switch on the lid: "The mail's here" on the speakers and as a push, once a day; "Parcel box opened"
for a delivery. Mailboxes are usually out of Wi-Fi range, and this one is used daily.
**Practical for most homes: high.** About $15–25 a sensor, years on a battery, no wiring.

### 2. Garage, shed and gate
- The **garage freezer**: a temperature probe, "Garage freezer is at 15 °F and rising", before the food spoils. It
  fits the freezer list HomeHub already keeps (`family/freezer.ts`).
- The **side gate** or **shed door**: open/closed, with the "left open" rule.
**Practical: high.** It works the same way as the door sensors already in HomeHub.

### 3. The water meter at the curb
A camera board in the meter pit reads the utility meter's dial a few times an hour and sends the number. Water still
running at 3 a.m. becomes "Water's been running all night: is something leaking?", with no plumbing work. Seeed tested
water-meter reading with its LR2021 camera kit. It's a cheaper first step than AuraFlow's flow meter and valve, and
leads into it.
**Practical: high value, but more work.** Reading the dial reliably (dirt, condensation, the lid's shade) needs testing,
and a battery camera needs care with power.

### 4. Garden
Soil moisture ("Water the tomatoes") and a frost warning ("Cover the plants tonight"), with a weekly summary.
**Practical: medium.** Good for gardeners; most households won't need it.

### 5. A help button that works outside
A pocket LoRa button with GPS (Seeed's Wio Tracker): pressed in the yard or on a walk nearby, it reaches HomeHub, which
calls the family as the SOS button does and says where. The Bluetooth button we're waiting for (BLU Button Tough 1)
covers the house; this covers what's beyond it.
**Practical: medium, and the most important for an older person.** Range depends on hills and buildings, it's one more
thing to charge, and where someone is must be kept private: sent only with a press, only to the family.

### 6. When the power or the internet is down
HomeHub as a Meshtastic node (a free LoRa messaging network): "Power's out at home" and "I'm OK" between the family's
LoRa devices with no internet or cell signal.
**Practical: low to medium.** It's for storms and outages, and each person needs a device.

### 7. Photos from far away
The LR2021's fast mode (FLRC) can send a small photo, such as from the driveway gate.
**Practical: low for now.** It's a new chip, and published tests reached about 150–200 m in that mode. Look again in a
year.

## Parts for the first step

| Part | For | About |
|---|---|---|
| Seeed XIAO ESP32-S3 + Wio-SX1262 kit | The receiver near the HomeHub computer (USB power) | $10–15 |
| The same kit, or a XIAO nRF52840 + Wio-SX1262 for longer battery life | The mailbox sensor | $10–25 |
| Reed switch or tilt switch, 2×AA or 18650 holder, weatherproof box | The mailbox sensor | $10 |
| 915 MHz antenna (the kit's own to start) | Both | included |

The newer Wio-S3 and Wio-LR2021 modules only came out this month: by the 14-day rule, and since ESPHome's `sx126x`
covers the SX1262 but doesn't yet mention the LR1121 or LR2021, the older SX1262 kit is the one to start with.

## Order

1. The receiver's firmware, HomeHub reading it, a LoRa device kind, key setup by tap (tests, API_SPEC, USER_GUIDE).
2. The mailbox sensor, lived with for a month: how far it reaches from the house, and how long the battery lasts.
3. Garage freezer and gate, on the same receiver.
4. Then the bigger ones, each its own decision: the help button outside, and the water meter.

Open questions for later: whether HomeHub should sell a ready-made receiver and mailbox sensor (as with the wake words),
and whether a household with Home Assistant already has a LoRa setup HomeHub should read instead.
