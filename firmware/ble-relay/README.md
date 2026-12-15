# HomeHub Bluetooth relay firmware

ESPHome's Bluetooth proxy, for a small ESP32 board near a Bluetooth device the HomeHub box can't hear (the
bathroom scale). One firmware for every home: no Wi-Fi password, API key or OTA password is built in.

- **Wi-Fi** is set when it's installed, from HomeHub's **Sensors → Bluetooth relays → Set up a Bluetooth relay**
  (ESP Web Tools over USB, then Improv).
- **The API key** is made by HomeHub when someone selects **Add**, and given to the relay by the voice bridge over a
  zero-key Noise connection. The relay takes one only in the 15 minutes after it powers up (`provisioning:`).
- **Reset:** unplug it and plug it back in 5 times, a few seconds apart (`factory_reset:`). It forgets its key and
  its Wi-Fi.
- **Updates:** reinstall over USB from the same page (no updates over the network: there's no OTA password to share
  between homes). The key and Wi-Fi are kept unless the installer is told to erase.

`relay.yaml` is the firmware; `relay-esp32.yaml`, `relay-esp32c3.yaml` and `relay-esp32s3.yaml` add the chip.
`./build.sh` builds all three with ESPHome 2026.11.1 and writes them, with ESP Web Tools' `manifest.json`, to
`packages/frontend/public/relay/`, where the Sensors page installs them from. Bump `version` in `relay.yaml` when
the firmware changes.
