# Floor map

A third way to see the dashboard, beside **Rooms** and **List**: a picture of the home with each room
marked on it. Tap a room on the picture to go into it. Made for people who find their way by where
things are rather than by reading names, such as elders and family who don't read English.

## What it does

- **Any picture of the home.** An admin uploads a photo or screenshot: the iRobot app's map, the
  house's floor plan, or a sketch on paper photographed with the phone. One picture per floor, each
  with a name (Main floor, Upstairs).
- **Rooms placed by hand.** In **Edit map**, the rooms HomeHub knows (from its devices' rooms) are
  listed. Tap one, then tap where it is on the picture. Drag a marker to move it, or remove it.
- **The picture shows what's on.** A room's marker glows warm when its lights are on, and says how
  many things are on. A garage door left open puts an orange ring and an **Open** tag on its room's
  marker. A thermostat's temperature and offline devices show as on the room tiles.
- **The alarm's doors and windows** (2026-12-18, the user asked): in **Edit map**, **Doors and windows** lists the
  alarm's door and window sensors (not motion, not a garage door with an opener); choose one, then tap where it is.
  On the map each is a small mark: grey when closed, orange with **Open**, red with "Open 22 min" once it's been open
  10 minutes; a yellow dot for a low battery or bypassed. Tap one for its name. Under the map, "Bsmt door and Workshop
  window are open". **Hide doors & windows** turns them off on that device. Live from the alarm (`alarm:state`).
  Not on the wall display or the kitchen tablet until that's agreed (`showSensors`). Locks aren't on Alarm.com here.
- **Tap a room** and it opens just as in the Rooms view: its devices as large bubbles, tap to switch,
  press and hold for controls, **All off**. **Back** returns to the map.
- **Names people can read.** A marker shows the room's name as the room is called in HomeHub, so a
  room named 廚房 reads 廚房.
- **Each phone remembers its view**, as it does for Rooms and List, so a grandparent's phone can
  always open on the map.
- **Zoom** with + and − for a wide map on a phone; the picture scrolls.
- Everyone sees the map; only admins change it. Members with no map see that an admin can add one.

## How it's built

### Backend

- Table `floor_maps`: `id`, `name`, `position`, `image` (BLOB), `mime`, `updated_at`.
- Table `floor_pins`: `floor_id` (cascade on delete), `room`, `x`, `y` (0–1, a share of the picture's
  width and height, so a marker stays put however large the picture is shown). One marker per room per
  floor.
- The picture is kept in the database, so the daily backup and a restore include it with nothing more.
  The JSON settings backup leaves pictures out, as it does history.
- The phone shrinks the picture before sending it (longest side 2,000 px, JPEG): a phone photo is
  several MB; the shrunk one is a few hundred KB. The backend accepts JPEG, PNG and WebP up to 4 MB,
  checked by their first bytes, not the name.
- `/api/floors` (signed in):
  - `GET /` floors in order, with their markers, without pictures
  - `GET /:id/image` the picture, cached by the browser until it changes
  - `POST /` (admin) a new floor: multipart `image` and `name`
  - `PUT /:id` (admin) `{ name }`
  - `PUT /:id/image` (admin) a new picture; the markers stay
  - `PUT /:id/pins` (admin) `{ pins: [{ room, x, y }] }`, replacing the floor's markers
  - `DELETE /:id` (admin)
- A backup Pi refuses changes, as for every other setting (`backupReadOnly`).

### Frontend

- `FloorsService`: the floors, and the calls above.
- `FloorMapComponent` (dashboard): floor tabs when there's more than one, the picture with its markers,
  zoom, and the empty state. For admins, **Edit map**: add or replace a picture, name the floor, place,
  move and remove markers, delete the floor.
- The dashboard's view switch gets **Map**. Tapping a marker shows `RoomsViewComponent` opened on that
  room (a new `startRoom` input); its back button returns to the map.
- A marker whose room no longer has devices (renamed or emptied) isn't shown on the map; **Edit map**
  lists it so it can be moved to the new name or removed.

## Not in this version

- Drawing a floor plan by hand in HomeHub. A sketch on paper, photographed, does the same job, and
  **Make a clean plan** (below) tidies it.
- Reading the robot's map automatically: the robot keeps only room numbers; the map is in iRobot's
  cloud.
- Room outlines (tapping anywhere in a room's area). Markers are easier to place and to hit with a
  finger.
- The wall display keeps its rooms view.

## Make a clean plan (built 2026-12-09)

A floor's picture is often a rough pencil sketch or a speckled robot-vacuum map. **Make a clean plan**, in
**Edit map**, turns it into a tidy drawing: straight walls, each room a labelled box, in soft colours by kind
(bedrooms, bathrooms, kitchen, halls and stairs), with the front of the house marked when the sketch shows it.

- **How:** the floor's picture, shrunk to what Claude reads as it is (1,568 px a side, about 1.15 megapixels),
  goes to Claude with its size, through the HomeHub plan's relay or the household's own key, as receipts do, at
  medium effort. Claude answers with each room as a rectangle in the picture's pixels, its label as written, its
  kind, and which of HomeHub's rooms it is, if any (HomeHub sends the room names it knows). The backend snaps walls
  drawn within 2% of each other together and turns the rooms into shares of the floor's outline, whose shape gives
  the aspect. Shares asked of Claude directly left rooms out and apart; pixels and medium effort found them (tried
  on the household's robot map, 2026-12-09: about 14 s). The picture isn't kept by Claude or the relay.
- **Drawn on the phone:** the boxes become an SVG and then a PNG in the browser, so the backend needs no image
  library. The preview shows first; nothing changes until **Use this plan**.
- **Rooms placed for you:** every room Claude matched to one of HomeHub's rooms gets its marker in the middle of
  its box, with the room's name drawn near the top so the marker doesn't hide it. Rooms already placed that Claude
  didn't match keep their marker, and are named to check. The picture and the markers are saved together on
  **Use this plan**, so leaving Edit map can't keep markers from the old picture.
- **Turn:** **↻ Turn** in the preview turns the plan's boxes a quarter clockwise and draws it again, so the
  names stay upright (`turnPlan`). **↻ Turn picture** in Edit map turns any floor's picture on the phone (a
  canvas, same size, a PNG kept a PNG) and its markers with it (`turnPins`), saving both at once.
- **Undo:** **Put my picture back** restores the picture and markers it replaced, until Edit map is closed.
- **Only with Claude:** the button shows when the HomeHub plan or the household's own Claude key is set up.
  An admin's tool; at most 10 an hour.
- `POST /api/floors/sketch` (admin) `{ photo: { data, type, width, height } }` → `{ aspect, front, rooms: [{ label, room,
  kind, x, y, w, h }] }`; `GET /api/floors/sketch` → `{ available }` (docs/API_SPEC.md). Backend
  `home/floor-sketch.ts`; frontend `features/dashboard/clean-plan.ts` (drawing, tested in its spec) and
  `clean-plan.component.ts`.
