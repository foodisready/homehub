/**
 * What to do about a device that isn't answering, by its kind: a few plain steps, and the part of the
 * user guide that covers it. Health lists each offline device with these, so nobody has to work out
 * which device it is and then how that brand comes back (2026-12-10).
 *
 * The steps are what anyone can check at home, in order: power first, then Wi-Fi, then the maker's app,
 * which tells whether it's the device or HomeHub. A new address is said apart, in Health, when HomeHub
 * has seen where the device answers now.
 */

export interface DeviceHelp {
  /** What it is, as people say it: "Kasa plug". */
  kind: string;
  /** What to check, in order. */
  steps: string[];
  /** The heading's anchor in docs/USER_GUIDE.md. */
  guide: string;
}

/** Where the user guide is read: on GitHub, so it opens on any phone. */
export const GUIDE_URL = 'https://github.com/foodisready/homehub/blob/main/docs/USER_GUIDE.md';

const POWER = 'Check it has power: unplug it, or switch it off at the wall, for 10 seconds, then back on.';
const MAKER_APP = (app: string) => `Look for it in the ${app}. If it's offline there too, the device or its Wi-Fi is the problem, not HomeHub.`;
const DISCOVER = 'Once it\'s back on Wi-Fi, run Discover on network in Settings → Devices.';

const HELP: Record<string, DeviceHelp> = {
  kasa: {
    kind: 'Kasa plug',
    steps: [POWER, MAKER_APP('Kasa app'), 'If the Kasa app can\'t reach it either, set it up again in the Kasa app on the same Wi-Fi as HomeHub. ' + DISCOVER],
    guide: 'kasa-plugs',
  },
  shelly: {
    kind: 'Shelly',
    steps: [
      'Check it has power. A Shelly behind a wall switch needs the circuit on: check the breaker.',
      'If it lost your Wi-Fi, it starts its own network, named shelly…: join it from a phone, open http://192.168.33.1 and enter your Wi-Fi again.',
      DISCOVER,
    ],
    guide: 'shelly-devices',
  },
  tuya: {
    kind: 'Tuya plug',
    steps: [
      POWER,
      MAKER_APP('Smart Life or Tuya app'),
      'If it was paired again in that app, its Local Key changed: run Discover on network and select Auto-fill from Tuya Cloud.',
    ],
    guide: 'tuya-plugs',
  },
  meross: {
    kind: 'Meross garage opener',
    steps: [POWER, MAKER_APP('Meross app'), DISCOVER],
    guide: 'meross-garage-door-openers',
  },
  roomba: {
    kind: 'Roomba',
    steps: [
      'Put it on its dock. A Roomba left off the dock goes to sleep and stops answering.',
      MAKER_APP('iRobot app'),
      'If it was reset or set up again, pair it again in Settings → Devices, with it on its dock.',
    ],
    guide: 'robot-vacuums-roomba',
  },
  lgtv: {
    kind: 'LG TV',
    steps: [
      'A TV switched off at the wall doesn\'t answer. Leave it plugged in.',
      'In the TV\'s settings, turn on Turn on via Wi-Fi (Mobile TV On on some models; Wake on LAN on 2025 models), so it answers while it\'s off.',
      'Check the TV is on the same Wi-Fi as HomeHub.',
    ],
    guide: 'lg-tvs',
  },
  sonos: {
    kind: 'Sonos speaker',
    steps: [POWER, MAKER_APP('Sonos app'), DISCOVER],
    guide: 'sonos-speakers',
  },
  matter: {
    kind: 'Matter device',
    steps: [
      POWER,
      'Look for it in the app you added it from (Google Home, Apple Home, Alexa or SmartThings). If it\'s offline there too, the device or its Wi-Fi is the problem, not HomeHub.',
      'If it was reset, add it in that app again, then share it with HomeHub with a new pairing code.',
    ],
    guide: 'matter-devices',
  },
  honeywell: {
    kind: 'Honeywell thermostat',
    steps: [
      'HomeHub reaches it through Honeywell\'s Total Connect Comfort: check the thermostat shows there, or in the Honeywell app.',
      'Check the RedLINK gateway has power and its lights are on.',
      'If the password was changed in the Total Connect Comfort app, sign in again in Settings → Integrations → Honeywell.',
    ],
    guide: 'honeywell-thermostats-redlink',
  },
  wyze: {
    kind: 'Wyze camera',
    steps: [POWER, MAKER_APP('Wyze app'), 'It has to be on the same Wi-Fi as HomeHub: check under Settings → Device Info in the Wyze app.'],
    guide: 'cameras',
  },
};

const OTHER: DeviceHelp = {
  kind: 'Device',
  steps: [POWER, 'Check it\'s on the same Wi-Fi as HomeHub, in its maker\'s app.', DISCOVER],
  guide: 'troubleshooting',
};

export function deviceHelp(driverType: string | null | undefined): DeviceHelp {
  return (driverType && HELP[driverType]) || OTHER;
}

/** The guide, opened at a heading. */
export const guideLink = (anchor: string) => `${GUIDE_URL}#${anchor}`;
