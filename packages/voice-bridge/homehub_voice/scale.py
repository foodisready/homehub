"""The bathroom scale: a Renpho ES-CS20M (Elis 1), read through a Bluetooth relay near it.

The relay is an ESPHome Bluetooth proxy (HomeHub's firmware/ble-relay on a small ESP32 board): HomeHub's box is
too far from the scale to hear it. The bridge also finds relays with that firmware on the network (mDNS), for
"Found: … Add" on the Sensors page, and gives a new one the key HomeHub made for it (ESPHome's zero-PSK
provisioning, so the key isn't sent in the clear), which it takes only in the 15 minutes after it powers up. HomeHub lists the relays (GET /internal/voice/scales); the bridge keeps an ESPHome API
connection to each, watches the Bluetooth around it, and when the scale wakes (someone steps on), connects to it
through the relay, reads one weigh-in and posts it (POST /internal/voice/weigh-ins). HomeHub works out the body
measures and whose weigh-in it was; the bridge sends only the weight and the resistance (bioimpedance).

Wire protocol (the "0x55aa" LeFu flavor, frames 55 AA cmd len(u16 BE) payload sum) per renpho-escs20m
(MIT, © 2026 Ron, https://github.com/ronnnnnnnnnnnnn/renpho-escs20m), written again here for the ESPHome proxy.
What the bridge may write is kept to what that library found safe, and checked before every write
(allowed_write): the clock (0x97 set-time), a GUEST profile (0x96, slot 9: a registered slot would create or
overwrite a user the scale keeps for the Renpho app), and the display unit with the mode left alone (0x90).
Stored offline records (0x15, 0x19) are never acknowledged (0x95/0x99 may delete them from the scale): a guest
session isn't sent them anyway.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

log = logging.getLogger('homehub-voice')

# How often HomeHub's list of relays is fetched again, and the relays' state reported at the latest.
POLL_S = 60
# ESPHome devices announce themselves as this; HomeHub's relays carry this project name.
ESPHOME_SERVICE = '_esphomelib._tcp.local.'
RELAY_PROJECT = 'homehub.ble_relay'
# How often what's found on the network is reported again even if nothing changed (HomeHub forgets it after 3 min).
FOUND_REPORT_S = 60
# The scale's manufacturer id in its advertisement (company 0x1A10, little-endian on the air).
COMPANY_ID = 0x1A10
SERVICE = 0x1A10
NOTIFY_CHAR = 0x2A10
WRITE_CHAR = 0x2A11
CCCD = 0x2902
# A weigh-in, from the scale waking to its final measurement, takes about 30 s; give up after this.
SESSION_S = 60
# The scale goes on advertising for a while after a weigh-in: don't connect again for this long.
COOLDOWN_S = 30
# After the scale says it's switching off with no final, how long a late final may still come.
FALLBACK_S = 1.0
# Settling weight frames in a row at the same weight that count as settled (no wire signal for it).
SETTLED_RUN = 3

MAGIC = b'\x55\xaa'
HEADER = 5
MAX_PAYLOAD = 64
FRAGMENT_MARKERS = (0xAD, 0xAE, 0xAF)
FRAGMENT_HEADER = 3

CMD_STATUS = 0x11
CMD_MEASUREMENT = 0x14
CMD_STORED = 0x15
CMD_FINAL = 0x18
CMD_STORED_EXT = 0x19
CMD_DISPLAY_UNIT = 0x90
CMD_PROFILE = 0x96
CMD_SETTINGS = 0x97

GUEST_SLOT = 9
GUEST_MASK = 0xFF
PROFILE_FLAGS = 0xA8 | 1     # algorithm 0x03, not athlete
PROFILE_TRAILER = 0x05       # with the impedance pass (0x06 would skip it)
UNIT_CODES = {'kg': 1, 'lb': 2}
# The guest profile: nobody's. Its numbers only start the scale's impedance pass; HomeHub works out body
# composition from the resistance and the right person's profile, and the scale's own figures are ignored.
PLACEHOLDER_BIRTH = dt.date(1990, 1, 1)
PLACEHOLDER_HEIGHT_CM = 170
PLACEHOLDER_WEIGHT_KG = 70.0


class ForbiddenWrite(Exception):
    pass


# ── Frames ────────────────────────────────────────────────────────────────────

def checksum(data: bytes) -> int:
    return sum(data) & 0xFF


def frame(cmd: int, payload: bytes) -> bytes:
    body = MAGIC + bytes([cmd]) + len(payload).to_bytes(2, 'big') + payload
    return body + bytes([checksum(body)])


def set_time(unix_seconds: int, utc_offset_minutes: int) -> bytes:
    """0x97 sub-op 1: the scale's clock. Unix seconds (6 bytes), then 0 ahead of UTC / 1 behind, whole hours."""
    hours = min(abs(int(utc_offset_minutes)) // 60, 14)
    payload = b'\x01' + int(unix_seconds).to_bytes(6, 'big') + bytes([0 if utc_offset_minutes >= 0 else 1, hours])
    return frame(CMD_SETTINGS, payload)


def guest_profile(last_weight_kg: float | None) -> bytes:
    """0x96 in its guest form: male (1) in the high nibble, slot 9 in the low; birth date; height ×10 cm;
    last known weight ×100 kg (u32); flags; 0xFF (guest); trailer."""
    weight = last_weight_kg if last_weight_kg and 2 <= last_weight_kg <= 300 else PLACEHOLDER_WEIGHT_KG
    payload = (bytes([(1 << 4) | GUEST_SLOT]) + PLACEHOLDER_BIRTH.year.to_bytes(2, 'big')
               + bytes([PLACEHOLDER_BIRTH.month, PLACEHOLDER_BIRTH.day])
               + (PLACEHOLDER_HEIGHT_CM * 10).to_bytes(2, 'big') + int(round(weight * 100)).to_bytes(4, 'big')
               + bytes([PROFILE_FLAGS, GUEST_MASK, PROFILE_TRAILER]))
    return frame(CMD_PROFILE, payload)


def display_unit(unit: str) -> bytes:
    """0x90 [unit, 0, mode 0, 0]: mode 0 leaves the scale's stored zero-current setting alone."""
    return frame(CMD_DISPLAY_UNIT, bytes([UNIT_CODES.get(unit, UNIT_CODES['lb']), 0, 0, 0]))


def allowed_write(data: bytes) -> None:
    """Raises ForbiddenWrite unless `data` is one frame the bridge may send (see the module's notes)."""
    if len(data) < HEADER + 1 or data[:2] != MAGIC:
        raise ForbiddenWrite('not a 0x55aa frame')
    if len(data) != HEADER + int.from_bytes(data[3:5], 'big') + 1 or checksum(data[:-1]) != data[-1]:
        raise ForbiddenWrite('length or checksum wrong')
    cmd, payload = data[2], data[HEADER:-1]
    if cmd == CMD_DISPLAY_UNIT:
        if len(payload) != 4 or payload[2] != 0 or payload[0] not in UNIT_CODES.values():
            raise ForbiddenWrite('0x90 must be a unit with mode 0')
    elif cmd == CMD_SETTINGS:
        if len(payload) != 9 or payload[0] != 1:
            raise ForbiddenWrite('0x97: only the set-time form')
    elif cmd == CMD_PROFILE:
        if len(payload) != 14 or payload[0] & 0x0F != GUEST_SLOT or payload[12] != GUEST_MASK or payload[13] != PROFILE_TRAILER:
            raise ForbiddenWrite('0x96 must be the guest profile (slot 9, 0xFF, trailer 0x05)')
    else:
        raise ForbiddenWrite(f'command 0x{cmd:02x} is not allowed')


@dataclass
class Frame:
    cmd: int
    payload: bytes


class Reader:
    """Notifications in, whole checked frames out. A long frame comes in pieces behind a 3-byte header
    (0xAD first, 0xAF after); a frame with a bad checksum is skipped by looking for the next 55 AA."""

    def __init__(self) -> None:
        self.buffer = bytearray()

    def feed(self, data: bytes) -> list[Frame]:
        data = bytes(data)
        if len(data) >= FRAGMENT_HEADER and data[0] in FRAGMENT_MARKERS:
            data = data[FRAGMENT_HEADER:]
        self.buffer.extend(data)
        out: list[Frame] = []
        buf = self.buffer
        while True:
            start = buf.find(MAGIC)
            if start == -1:
                del buf[:max(0, len(buf) - 1)]
                return out
            del buf[:start]
            if len(buf) < HEADER:
                return out
            length = int.from_bytes(buf[3:5], 'big')
            if length > MAX_PAYLOAD:
                del buf[:2]
                continue
            total = HEADER + length + 1
            if len(buf) < total:
                return out
            raw = bytes(buf[:total])
            if checksum(raw[:-1]) != raw[-1]:
                del buf[:2]
                continue
            del buf[:total]
            out.append(Frame(raw[2], raw[HEADER:-1]))


def final_of(f: Frame) -> tuple[float, int] | None:
    """A 0x18 final: (kg, ohms). Its on-device BMI and body fat are for the guest profile, so they're ignored."""
    if f.cmd != CMD_FINAL or len(f.payload) < 13:
        return None
    return round(int.from_bytes(f.payload[3:7], 'big') / 100, 2), int.from_bytes(f.payload[7:9], 'big')


def weight_of(f: Frame) -> float | None:
    """A 0x14 measurement's weight in kg (0 while nobody's on)."""
    if f.cmd != CMD_MEASUREMENT or len(f.payload) < 7:
        return None
    return round(int.from_bytes(f.payload[1:5], 'big') / 100, 2)


def powering_off(f: Frame) -> bool:
    """A 0x11 status saying the scale is switching off."""
    return f.cmd == CMD_STATUS and len(f.payload) >= 1 and f.payload[0] == 0


def is_scale(adv_data: bytes) -> bool:
    """Whether an advertisement (raw AD records) is the scale's: manufacturer 0x1A10, or a name with ES-CS20M."""
    i, data = 0, bytes(adv_data)
    while i + 1 < len(data):
        n = data[i]
        if n == 0 or i + 1 + n > len(data):
            break
        kind, value = data[i + 1], data[i + 2:i + 1 + n]
        if kind == 0xFF and len(value) >= 2 and int.from_bytes(value[:2], 'little') == COMPANY_ID:
            return True
        if kind in (0x08, 0x09) and b'ES-CS20M' in value.upper():
            return True
        i += 1 + n
    return False


def mac(address: int) -> str:
    h = f'{address:012X}'
    return ':'.join(h[k:k + 2] for k in range(0, 12, 2))


# ── One weigh-in ──────────────────────────────────────────────────────────────

@dataclass
class Settings:
    unit: str = 'lb'
    utc_offset_minutes: int = 0
    last_weight_kg: float | None = None


@dataclass
class WeighIn:
    weight_kg: float
    resistance: int | None
    at: str


def _is16(uuid: str, short: int) -> bool:
    u = str(uuid).lower()
    return u == f'{short:04x}' or u.startswith(f'0000{short:04x}-')


class Gatt:
    """What a session needs of the relay, so tests can stand in for it. Wraps aioesphomeapi's Bluetooth proxy calls."""

    def __init__(self, client: Any, address: int, address_type: int, flags: int) -> None:
        self.client, self.address, self.address_type, self.flags = client, address, address_type, flags
        self.gone = asyncio.Event()

    async def connect(self) -> None:
        connected = asyncio.get_running_loop().create_future()

        def on_state(ok: bool, mtu: int, error: int) -> None:
            if ok and not connected.done():
                connected.set_result(True)
            elif not ok:
                if not connected.done():
                    connected.set_exception(ConnectionError(f'scale connection failed ({error})'))
                self.gone.set()

        await self.client.bluetooth_device_connect(self.address, on_state, timeout=20, feature_flags=self.flags,
                                                   has_cache=False, address_type=self.address_type)
        await asyncio.wait_for(connected, 20)

    async def handles(self) -> tuple[int, int, int | None]:
        """The notify and write characteristics' handles, and the notify one's CCCD."""
        services = await self.client.bluetooth_gatt_get_services(self.address)
        for s in services.services:
            if not _is16(s.uuid, SERVICE):
                continue
            notify = write = cccd = None
            for ch in s.characteristics:
                if _is16(ch.uuid, NOTIFY_CHAR):
                    notify = ch.handle
                    cccd = next((d.handle for d in ch.descriptors if _is16(d.uuid, CCCD)), None)
                elif _is16(ch.uuid, WRITE_CHAR):
                    write = ch.handle
            if notify is not None and write is not None:
                return notify, write, cccd
        raise ConnectionError('not the scale this bridge knows (no 0x1A10 service)')

    async def notify(self, handle: int, cccd: int | None, on_data: Callable[[bytes], None]) -> None:
        await self.client.bluetooth_gatt_start_notify(self.address, handle, lambda _h, data: on_data(bytes(data)))
        # Through a proxy that caches services, the client turns notifications on itself.
        if cccd is not None:
            await self.client.bluetooth_gatt_write_descriptor(self.address, cccd, b'\x01\x00')

    async def write(self, handle: int, data: bytes) -> None:
        await self.client.bluetooth_gatt_write(self.address, handle, data, response=True)

    async def disconnect(self) -> None:
        try:
            await self.client.bluetooth_device_disconnect(self.address)
        except Exception:  # noqa: BLE001 — it may already be gone
            pass


async def weigh(gatt: Gatt, settings: Settings, now: Callable[[], float] = time.time,
                session_s: float = SESSION_S, fallback_s: float = FALLBACK_S) -> WeighIn | None:
    """Connects to the scale, starts a guest weigh-in and waits for its final measurement. None when it
    ended with no weight (stepped off, a second connection after the weigh-in). Always disconnects."""
    frames: asyncio.Queue[Frame | None] = asyncio.Queue()
    reader = Reader()

    def on_data(data: bytes) -> None:
        for f in reader.feed(data):
            frames.put_nowait(f)

    async def send(data: bytes) -> None:
        allowed_write(data)
        await gatt.write(write_handle, data)

    try:
        await gatt.connect()
        notify_handle, write_handle, cccd = await gatt.handles()
        await gatt.notify(notify_handle, cccd, on_data)
        await send(set_time(int(now()), settings.utc_offset_minutes))
        await send(guest_profile(settings.last_weight_kg))
        await send(display_unit(settings.unit))

        watch = asyncio.ensure_future(gatt.gone.wait())
        loop = asyncio.get_running_loop()
        end = loop.time() + session_s
        settled: float | None = None
        last, run = 0.0, 0
        off_at: float | None = None
        try:
            while True:
                limit = end if off_at is None else min(end, off_at + fallback_s)
                left = limit - loop.time()
                if left <= 0:
                    break
                get = asyncio.ensure_future(frames.get())
                done, _ = await asyncio.wait({get, watch}, timeout=left, return_when=asyncio.FIRST_COMPLETED)
                if get not in done:
                    get.cancel()
                    if watch in done:
                        break
                    continue
                f = get.result()
                final = final_of(f)
                if final and final[0] > 0:
                    return WeighIn(final[0], final[1] or None, _iso(now()))
                w = weight_of(f)
                if w is not None:
                    run = run + 1 if w > 0 and w == last else (1 if w > 0 else 0)
                    last = w
                    if run >= SETTLED_RUN:
                        settled = w
                elif powering_off(f):
                    off_at = loop.time()
                elif f.cmd in (CMD_STORED, CMD_STORED_EXT):
                    log.debug('scale: a stored record, left on the scale')
        finally:
            watch.cancel()
        # No final: the scale switched off, the link dropped or time ran out. The settled weight, alone.
        if settled:
            return WeighIn(settled, None, _iso(now()))
        return None
    finally:
        await gatt.disconnect()


def _iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


# ── Relays ────────────────────────────────────────────────────────────────────

@dataclass
class Relay:
    id: int
    name: str
    host: str
    key: str
    # HomeHub made the key and the relay hasn't been given it yet: given only to the relay found at `address`
    # whose hardware address is `mac`, never to whatever answers to its name.
    set_key: bool = False
    mac: str | None = None
    address: str | None = None


class SetupProblem(Exception):
    """Why a relay couldn't be given its key, in words for the Sensors page."""


WINDOW_CLOSED = ('It takes its key only in the 15 minutes after it’s plugged in. Unplug it and plug it back in, '
                 'and HomeHub sets it up again.')
NOT_THAT_RELAY = ('A different device answered where this relay was, so HomeHub didn’t give it the key. Unplug the '
                  'relay and plug it back in; if this keeps happening, something on your Wi-Fi is pretending to be it.')
NOT_SEEN = 'HomeHub can’t see this relay on the network right now. Check it’s plugged in.'
HAS_OTHER_KEY = ('It already has a key from somewhere else. Reset it: unplug it and plug it back in 5 times, a few '
                 'seconds apart. Then set it up again from this page.')


def _wrong_key(e: BaseException) -> bool:
    """The relay refused the connection's key (aioesphomeapi's HandshakeAPIError family)."""
    return any(c.__name__ in ('HandshakeAPIError', 'InvalidEncryptionKeyAPIError', 'RequiresEncryptionAPIError')
               for c in type(e).__mro__)


@dataclass
class RelayState:
    connected: bool = False
    error: str | None = None
    scale_seen_at: str | None = None
    key_set: bool = False

    def report(self, relay_id: int) -> dict:
        return {'id': relay_id, 'connected': self.connected, **({'error': self.error} if self.error else {}),
                **({'scaleSeenAt': self.scale_seen_at} if self.scale_seen_at else {}),
                **({'keySet': True} if self.key_set else {})}


class RelayLink:
    """One relay: stays connected (reconnecting with a growing wait), and reads the scale when it wakes."""

    def __init__(self, relay: Relay, settings: Callable[[], Settings], post: Callable[[int, str, WeighIn], Awaitable[None]],
                 changed: asyncio.Event, make_client: Callable[[Relay], Any] | None = None) -> None:
        self.relay = relay
        self.settings = settings
        self.post = post
        self.changed = changed
        self.state = RelayState()
        self.make_client = make_client or _api_client
        self.task: asyncio.Task | None = None
        self.busy = False
        self.quiet_until: dict[int, float] = {}

    def start(self) -> None:
        self.task = asyncio.create_task(self._run())

    def stop(self) -> None:
        if self.task:
            self.task.cancel()

    def _set(self, connected: bool, error: str | None = None) -> None:
        if (self.state.connected, self.state.error) != (connected, error):
            self.state.connected, self.state.error = connected, error
            self.changed.set()

    async def _run(self) -> None:
        delay = 5
        while True:
            try:
                await self._session()
                delay = 5
            except asyncio.CancelledError:
                raise
            except SetupProblem as e:
                msg = str(e)
                if msg != self.state.error:
                    log.warning('scale relay %s: %s', self.relay.name, msg)
                self._set(False, msg)
                delay = 15   # it may be plugged back in any moment
            except Exception as e:  # noqa: BLE001 — a relay unplugged or off Wi-Fi is normal
                msg = f'{type(e).__name__} {e}'.strip()
                if msg != self.state.error:
                    log.warning('scale relay %s unreachable: %s', self.relay.name, msg)
                self._set(False, msg[:200])
                delay = min(delay * 2, 120)
            await asyncio.sleep(delay)

    async def _give_key(self) -> None:
        """Gives a new relay the key HomeHub made for it, over a zero-key encrypted connection. A relay that
        already has a key refuses that connection: it may be this key, given before (the session finds out)."""
        from aioesphomeapi import ZERO_NOISE_PSK
        if not self.relay.address or not self.relay.mac:
            raise SetupProblem(NOT_SEEN)
        # The address it was found at, not its name looked up again, which anything on the network could answer.
        c = self.make_client(Relay(self.relay.id, self.relay.name, self.relay.address, ZERO_NOISE_PSK))
        try:
            await asyncio.wait_for(c.connect(login=True), 15)
        except Exception as e:  # noqa: BLE001
            if _wrong_key(e):
                return
            raise
        try:
            info = await c.device_info()
            if not getattr(info, 'api_encryption_provisionable', False):
                return
            if _bare_mac(getattr(info, 'mac_address', '')) != _bare_mac(self.relay.mac):
                raise SetupProblem(NOT_THAT_RELAY)
            if not await c.noise_encryption_set_key(self.relay.key.encode()):
                raise SetupProblem(WINDOW_CLOSED)
            log.info('scale relay %s: gave it its key', self.relay.name)
        finally:
            try:
                await c.disconnect()
            except Exception:  # noqa: BLE001
                pass
        await asyncio.sleep(2)   # it starts using the key

    async def _session(self) -> None:
        gone = asyncio.Event()

        async def on_stop(expected: bool) -> None:
            gone.set()

        if self.relay.set_key and not self.state.key_set:
            await self._give_key()
        c = self.make_client(self.relay)
        try:
            await asyncio.wait_for(c.connect(on_stop=on_stop, login=True), 15)
        except Exception as e:  # noqa: BLE001
            if self.relay.set_key and not self.state.key_set and _wrong_key(e):
                raise SetupProblem(HAS_OTHER_KEY) from e
            raise
        if self.relay.set_key and not self.state.key_set:
            self.state.key_set = True
            self.changed.set()
        try:
            info = await c.device_info()
            flags = getattr(info, 'bluetooth_proxy_feature_flags', 0) or 0
            if not flags:
                raise ConnectionError('not a Bluetooth relay (no Bluetooth proxy on it)')
            loop = asyncio.get_running_loop()

            def on_adverts(resp: Any) -> None:
                for a in getattr(resp, 'advertisements', resp):
                    if not is_scale(bytes(a.data)):
                        continue
                    seen = _iso(time.time())
                    first = self.state.scale_seen_at is None
                    self.state.scale_seen_at = seen
                    if first:
                        self.changed.set()
                    if self.busy or loop.time() < self.quiet_until.get(a.address, 0):
                        continue
                    self.busy = True
                    asyncio.ensure_future(self._weigh(c, a.address, getattr(a, 'address_type', 0), flags))

            unsub = c.subscribe_bluetooth_le_raw_advertisements(on_adverts)
            log.info('scale relay %s connected (%s)', self.relay.name, self.relay.host)
            self._set(True)
            try:
                await gone.wait()
            finally:
                try:
                    unsub()
                except Exception:  # noqa: BLE001
                    pass
            raise ConnectionError('disconnected')
        finally:
            self._set(False, self.state.error)
            try:
                await c.disconnect()
            except Exception:  # noqa: BLE001
                pass

    async def _weigh(self, client: Any, address: int, address_type: int, flags: int) -> None:
        loop = asyncio.get_running_loop()
        try:
            got = await weigh(Gatt(client, address, address_type, flags), self.settings())
            if got:
                log.info('scale: %.2f kg%s', got.weight_kg, f', {got.resistance} Ω' if got.resistance else ', no resistance')
                await self.post(self.relay.id, mac(address), got)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 — a weigh-in that fails is logged, the relay stays up
            log.warning('scale: weigh-in failed: %s %s', type(e).__name__, e)
        finally:
            self.quiet_until[address] = loop.time() + COOLDOWN_S
            self.busy = False


def _bare_mac(m: str | None) -> str:
    return ''.join(ch for ch in (m or '').lower() if ch in '0123456789abcdef')


def _txt(txt: dict, key: str) -> str | None:
    v = txt.get(key.encode(), txt.get(key))
    return v.decode(errors='replace') if isinstance(v, bytes) else v


def found_relay(name: str, txt: dict, addresses: list[str]) -> dict | None:
    """One of HomeHub's relays from its mDNS announcement, or None for any other ESPHome device. provisionable:
    it has no key yet (ESPHome announces api_provisioning=zero-psk until it's given one)."""
    if _txt(txt, 'project_name') != RELAY_PROJECT:
        return None
    mac_ = (_txt(txt, 'mac') or '').lower()
    device = name.split('.', 1)[0].lower()
    if len(mac_) != 12 or not device:
        return None
    return {'mac': mac_, 'device': device, 'address': addresses[0] if addresses else None,
            'provisionable': _txt(txt, 'api_provisioning') == 'zero-psk'}


def _api_client(relay: Relay) -> Any:
    from aioesphomeapi import APIClient
    host, _, port = relay.host.partition(':')
    return APIClient(host, int(port) if port else 6053, None, client_info='homehub-scale', noise_psk=relay.key)


class Scales:
    """Every relay HomeHub lists, kept in step with it, and their state reported back."""

    def __init__(self, homehub: Any, make_client: Callable[[Relay], Any] | None = None) -> None:
        self.homehub = homehub
        self.make_client = make_client
        self.links: dict[int, RelayLink] = {}
        self.settings = Settings()
        self.changed = asyncio.Event()
        self.poll_s = POLL_S
        # HomeHub relays announced on the network, by mDNS name: {'mac', 'device', 'address', 'provisionable'}.
        self.found: dict[str, dict] = {}
        self.found_changed = asyncio.Event()

    async def _call(self, fn: Callable, *args: Any) -> Any:
        return await asyncio.get_running_loop().run_in_executor(None, fn, *args)

    async def refresh(self) -> None:
        res = await self._call(self.homehub.scales)
        unit = res.get('unit') if res.get('unit') in UNIT_CODES else 'lb'
        offset = res.get('utcOffsetMinutes') if isinstance(res.get('utcOffsetMinutes'), (int, float)) else 0
        last = res.get('lastWeightKg') if isinstance(res.get('lastWeightKg'), (int, float)) else None
        self.settings = Settings(unit, int(offset), last)
        poll = res.get('pollSeconds')
        self.poll_s = max(5, min(int(poll), POLL_S)) if isinstance(poll, (int, float)) else POLL_S
        relays = {}
        for r in res.get('relays') or []:
            try:
                relays[int(r['id'])] = Relay(int(r['id']), str(r.get('name') or r['host']), str(r['host']), str(r['key']),
                                             r.get('setKey') is True, r.get('mac') or None, r.get('address') or None)
            except (KeyError, TypeError, ValueError):
                continue
        for rid in list(self.links):
            link = self.links[rid]
            # Given its key since HomeHub last said: HomeHub no longer asks, and there's nothing to restart for.
            same = rid in relays and (relays[rid] == link.relay or (
                link.state.key_set and relays[rid] == Relay(**{**link.relay.__dict__, 'set_key': False, 'mac': None, 'address': None})))
            if not same:
                self.links.pop(rid).stop()
                self.changed.set()
        for rid, relay in relays.items():
            if rid not in self.links:
                link = RelayLink(relay, lambda: self.settings, self.post, self.changed, self.make_client)
                self.links[rid] = link
                link.start()

    async def post(self, relay_id: int, address: str, w: WeighIn) -> None:
        for attempt in range(3):
            try:
                await self._call(self.homehub.weigh_in, relay_id, 'ES-CS20M', address, w.weight_kg, w.resistance, w.at)
                return
            except Exception as e:  # noqa: BLE001 — HomeHub restarting: try again shortly
                if attempt == 2:
                    log.warning('scale: HomeHub didn\'t take the weigh-in: %s', e)
                await asyncio.sleep(5 * (attempt + 1))

    def announced(self, name: str, txt: dict, addresses: list[str]) -> None:
        """An ESPHome device announced itself: noted if it's one of HomeHub's relays."""
        relay = found_relay(name, txt, addresses)
        if relay and self.found.get(name) != relay:
            self.found[name] = relay
            self.found_changed.set()

    def gone(self, name: str) -> None:
        if self.found.pop(name, None):
            self.found_changed.set()

    async def report_found(self) -> None:
        await self._call(self.homehub.scale_relays_found, list(self.found.values()))

    async def discover(self) -> None:
        """Watches the network for HomeHub's relays, for "Found: … Add" on the Sensors page."""
        from zeroconf import IPVersion, ServiceStateChange
        from zeroconf.asyncio import AsyncServiceBrowser, AsyncServiceInfo, AsyncZeroconf

        zc = AsyncZeroconf()

        async def look(name: str) -> None:
            info = AsyncServiceInfo(ESPHOME_SERVICE, name)
            if await info.async_request(zc.zeroconf, 3000):
                self.announced(name, info.properties or {}, info.parsed_addresses(version=IPVersion.V4Only))

        def changed(zeroconf, service_type, name, state_change) -> None:
            if not name.lower().startswith('homehub-ble-relay'):
                return
            if state_change in (ServiceStateChange.Added, ServiceStateChange.Updated):
                asyncio.ensure_future(look(name))
            elif state_change is ServiceStateChange.Removed:
                self.gone(name)

        browser = AsyncServiceBrowser(zc.zeroconf, ESPHOME_SERVICE, handlers=[changed])
        try:
            while True:
                await asyncio.sleep(FOUND_REPORT_S)
                # Announcements can be missed: ask each one again now and then (a relay just given its key
                # stops offering to take one).
                await asyncio.gather(*(look(n) for n in list(self.found)), return_exceptions=True)
                self.found_changed.set()
        finally:
            await browser.async_cancel()
            await zc.async_close()

    async def report(self) -> None:
        if not self.links:
            return
        await self._call(self.homehub.scale_status, [l.state.report(rid) for rid, l in self.links.items()])

    async def run(self) -> None:
        loop = asyncio.get_running_loop()
        last_poll = last_report = -POLL_S
        failing = False
        discovering = asyncio.ensure_future(self.discover())
        try:
            while True:
                if self.found_changed.is_set():
                    self.found_changed.clear()
                    try:
                        await self.report_found()
                    except Exception as e:  # noqa: BLE001 — HomeHub starting, or older than finding relays
                        log.debug('scale relays found: %s', e)
                if loop.time() - last_poll >= self.poll_s:
                    last_poll = loop.time()
                    try:
                        await self.refresh()
                        failing = False
                    except Exception as e:  # noqa: BLE001 — HomeHub starting, or older than the scale
                        if not failing:
                            log.debug('scale relays: %s', e)
                        failing = True
                if self.changed.is_set() or loop.time() - last_report >= POLL_S:
                    self.changed.clear()
                    last_report = loop.time()
                    try:
                        await self.report()
                    except Exception as e:  # noqa: BLE001
                        log.debug('scale relays status: %s', e)
                try:
                    await asyncio.wait_for(self.changed.wait(), 5)
                    await asyncio.sleep(1)   # let a burst settle
                except asyncio.TimeoutError:
                    pass
        finally:
            discovering.cancel()
            for link in self.links.values():
                link.stop()
