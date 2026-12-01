# Hand gestures for lights: research (2026-12-01)

The idea: in the kitchen, an open palm turns on all the lights, one finger the ceiling, two fingers the ceiling and pendants, and a fist turns them off. Nothing is built yet. This is what was found, to decide on a first prototype.

**Bottom line:** no ready-made camera board counts fingers out of the box. Espressif's ESP-DL example comes closest: it recognises one, two, three, four and five fingers, but not a fist. Close-range gesture sensors only work within about 15–40 cm, so they can't do this from across a kitchen.

## Options

| Option | Gestures (finger count?) | Range | How it reports | Effort | Price |
|---|---|---|---|---|---|
| ESP32-S3-EYE + ESP-DL `hand_gesture_recognition` | one–five, like, ok, call, dislike. **Fingers 1–5: yes. Fist: no** | Not published | Own ESP-IDF firmware posting to HomeHub. No ESPHome | Medium–high | ~$49 |
| DFRobot SEN0626 | Thumbs-up, OK, palm, victory, call-me. No finger count | Claims 0.5–3 m | I2C or UART to an ESP32 | Low | ~$15 |
| Grove Vision AI V2 (Himax) | Rock / paper / scissors community model. No finger count unless you train one | Not published | UART/I2C to a XIAO ESP32 | Medium | ~$16–27 |
| Sipeed MaixCAM | Hand landmarks and a classifier for 1–10, OK, thumbs-up. **Finger count: yes** | Not published | Python on the device, Wi-Fi | Medium | ~$69–108 |
| Pi 5 + MediaPipe Hand Landmarker | Landmarks, so **any finger count, fist included** | Likely to fall off beyond about 2 m | Runs inside HomeHub | Low to try | $0–25 camera |
| PAJ7620 / APDS-9960 / PAJ7660 | Swipes; the PAJ7660 counts 0–5 fingers | 5–35 cm | I2C (ESPHome supports the APDS-9960) | Low | $5–15 |

## Things that matter for any camera

- **Dark kitchen:** these cameras see nothing in the dark. Turning the lights on needs an IR (NoIR) camera with an IR LED, or the motion sensor bringing up a light first.
- **False triggers:** people who built this hold a gesture about 1 second (5 frames that agree) and add a cooldown. Some deliberately use only two gestures.
- **Pi load:** there's no published CPU-only Pi 5 benchmark for MediaPipe; expect roughly 10–20 fps on one or two cores (estimate). Arm it only while the kitchen motion sensor reports someone, at about 5 fps, and stop after 60 s without motion.
- **Privacy:** pictures stay on the Pi and are never saved.

## Recommendation

1. **First prototype: Pi 5 + MediaPipe on a cheap NoIR camera with an IR LED,** armed by the kitchen Shelly Motion. It is the only option that does the exact mapping, fist included. It also shows quickly whether 1–3 m works in this kitchen.
2. **If the Pi can't spare the CPU: ESP32-S3-EYE with ESP-DL,** posting to HomeHub like Shelly Motion does. Use thumbs-down for off, or retrain it with a fist class. It has no IR.
3. **Cheapest test: DFRobot SEN0626 (~$15)** with different gestures: palm for all, victory for ceiling and pendants, thumbs-up for the ceiling, call-me for off.

**Not verified:** range or accuracy at 1–3 m for any camera option, MediaPipe fps on the Pi 5 CPU, and the SEN0626's range in low light.

## Sources

- https://components.espressif.com/components/espressif/esp-dl/versions/3.3.15/examples/hand_gesture_recognition
- https://github.com/espressif/esp-dl/tree/master/models/hand_gesture_recognition
- https://wiki.dfrobot.com/SKU_SEN0626_Gesture_and_Face_Detection_Module
- https://wiki.seeedstudio.com/grove_vision_ai_v2_sscma/
- https://wiki.sipeed.com/maixpy/doc/en/vision/hand_landmarks.html
- https://hackster.io/AlbertaBeef/accelerating-the-mediapipe-models-on-raspberry-pi-5-ai-kit-1698fe
- https://docs.sunfounder.com/projects/ai-lab-kit/en/latest/mediapipe/mp_13_hand_count_auto_tts.html
- https://community.home-assistant.io/t/superhome-control-your-home-with-hand-gestures/1000911
- https://wiki.seeedstudio.com/grove_gesture_paj7660/

## First test at home (2026-12-01)

The Kitchen Island camera (Wyze Pan V3, 1920×1080, on the breakfast-area counter), daylight, MediaPipe on the Pi 4 (one core, in a throwaway container).

- **The Pi 4:** the newest MediaPipe (0.10.3x) won't run: it needs the AES instructions the Pi 4's processor lacks. 0.10.18 runs: about 0.3 s a picture for the hand landmarker, about 0.15 s on a 1000×650 crop.
- **From the back counter, about 5 m:** the hand is about 20–25 pixels across. Found in the whole picture: never. In a crop around the person: found almost every time, but the gesture wasn't told reliably (a fist right; one finger read as 2–4; the trained recogniser got one finger half the time and never the fist).
- **About 3 m, beside the stools, in a 300–500 px crop around the person:** the trained gesture recogniser's own gestures, which match the plan, read right: open palm, pointing up 0.95, victory 0.86–0.89, closed fist in one crop of three. Between gestures it reads nothing.
- **Pictures:** single snapshots come every 4–17 s; a real version reads the live stream (go2rtc) at 2–3 a second.
- **Not tested:** the dark (the camera's IR night vision), and finding the person automatically (the crops were placed by hand).

**So:** gestures can work within about 3 m of this camera, with a person found first (a pose or person detector) and the picture cropped around them, then MediaPipe's gesture recogniser (Open_Palm, Pointing_Up, Victory, Closed_Fist), held about a second. Beyond that, arm signals (pose) instead of fingers, or a camera nearer.
