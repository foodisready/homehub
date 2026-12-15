#!/bin/sh
# Builds the relay firmware for each chip and puts it where HomeHub's Sensors page installs it from
# (packages/frontend/public/relay/), with the manifest ESP Web Tools reads. Run from anywhere.
set -e
cd "$(dirname "$0")"
OUT=../../packages/frontend/public/relay
VERSION=$(sed -n 's/^ *version: "\(.*\)"/\1/p' relay.yaml)
mkdir -p "$OUT"
for chip in esp32 esp32c3 esp32s3; do
  env -u IDF_PATH -u IDF_TOOLS_PATH -u IDF_PYTHON_ENV_PATH uvx --python 3.13 --from esphome==2026.11.1 esphome compile "relay-$chip.yaml"
  cp .esphome/build/homehub-ble-relay/build/firmware.factory.bin "$OUT/relay-$chip.bin"
done
cat > "$OUT/manifest.json" <<JSON
{
  "name": "HomeHub Bluetooth relay",
  "version": "$VERSION",
  "new_install_prompt_erase": true,
  "new_install_improv_wait_time": 15,
  "builds": [
    { "chipFamily": "ESP32", "improv": true, "parts": [{ "path": "relay-esp32.bin", "offset": 0 }] },
    { "chipFamily": "ESP32-C3", "improv": true, "parts": [{ "path": "relay-esp32c3.bin", "offset": 0 }] },
    { "chipFamily": "ESP32-S3", "improv": true, "parts": [{ "path": "relay-esp32s3.bin", "offset": 0 }] }
  ]
}
JSON
ls -l "$OUT"
