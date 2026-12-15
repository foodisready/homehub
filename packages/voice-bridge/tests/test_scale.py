"""The bathroom scale's protocol and one weigh-in through a stand-in relay (no Bluetooth)."""
import asyncio
import types
import unittest

from homehub_voice import scale as sc

FINAL = bytes.fromhex('55aa18000d010101000019b9019800e400a51b')


def svc(uuid, chars):
    return types.SimpleNamespace(uuid=uuid, characteristics=chars)


def char(uuid, handle, descriptors=()):
    return types.SimpleNamespace(uuid=uuid, handle=handle, properties=0, descriptors=list(descriptors))


class FakeClient:
    """A relay's Bluetooth proxy calls, with the scale's notifications played back after the display-unit write."""

    def __init__(self, replies):
        self.replies = replies
        self.writes, self.descriptors, self.connected, self.disconnected = [], [], False, False
        self.on_data = None

    async def bluetooth_device_connect(self, address, on_state, **kw):
        self.kw = kw
        self.connected = True
        on_state(True, 23, 0)

    async def bluetooth_gatt_get_services(self, address):
        return types.SimpleNamespace(services=[
            svc('00001800-0000-1000-8000-00805f9b34fb', [char('00002a00-0000-1000-8000-00805f9b34fb', 3)]),
            svc('00001a10-0000-1000-8000-00805f9b34fb', [
                char('00002a10-0000-1000-8000-00805f9b34fb', 18,
                     [types.SimpleNamespace(uuid='00002902-0000-1000-8000-00805f9b34fb', handle=19)]),
                char('00002a11-0000-1000-8000-00805f9b34fb', 21)]),
        ])

    async def bluetooth_gatt_start_notify(self, address, handle, cb):
        self.notify_handle = handle
        self.on_data = cb

    async def bluetooth_gatt_write_descriptor(self, address, handle, data):
        self.descriptors.append((handle, data))

    async def bluetooth_gatt_write(self, address, handle, data, response=True):
        self.writes.append((handle, bytes(data)))
        if data[2] == sc.CMD_DISPLAY_UNIT:
            for r in self.replies:
                self.on_data(self.notify_handle, bytearray(r))

    async def bluetooth_device_disconnect(self, address):
        self.disconnected = True


def run(client, settings=None, **kw):
    gatt = sc.Gatt(client, 0xFB0100264CF7, 1, 255)
    return asyncio.run(sc.weigh(gatt, settings or sc.Settings('lb', -300, 65.8), now=lambda: 1797303000, **kw))


class FrameTest(unittest.TestCase):
    def test_a_frame_ends_with_the_sum_of_its_bytes(self):
        f = sc.frame(0x90, bytes([2, 0, 0, 0]))
        self.assertEqual(f[:5], bytes.fromhex('55aa900004'))
        self.assertEqual(f[-1], sum(f[:-1]) & 0xFF)

    def test_the_guest_profile_never_names_a_saved_user(self):
        p = sc.guest_profile(65.85)
        payload = p[5:-1]
        self.assertEqual(p[2], 0x96)
        self.assertEqual(len(payload), 14)
        self.assertEqual(payload[0], 0x19, 'male, slot 9')
        self.assertEqual(payload[11], 0xA9, 'algorithm 0x03')
        self.assertEqual(payload[12], 0xFF, 'guest')
        self.assertEqual(payload[13], 0x05, 'with the impedance pass')
        self.assertEqual(int.from_bytes(payload[7:11], 'big'), 6585)
        self.assertEqual(int.from_bytes(sc.guest_profile(None)[12:16], 'big'), 7000, 'no weight yet: 70 kg')

    def test_set_time_is_unix_seconds_then_hours_behind(self):
        f = sc.set_time(1797303000, -300)
        payload = f[5:-1]
        self.assertEqual(payload[0], 1)
        self.assertEqual(int.from_bytes(payload[1:7], 'big'), 1797303000)
        self.assertEqual(payload[7:], bytes([1, 5]), 'behind UTC by 5 hours')
        self.assertEqual(sc.set_time(0, 480)[5:-1][7:], bytes([0, 8]))

    def test_display_unit_leaves_the_mode_alone(self):
        self.assertEqual(sc.display_unit('lb')[5:-1], bytes([2, 0, 0, 0]))
        self.assertEqual(sc.display_unit('kg')[5:-1], bytes([1, 0, 0, 0]))

    def test_the_write_guard_lets_only_the_safe_frames_through(self):
        for ok in (sc.set_time(1, -300), sc.guest_profile(70), sc.display_unit('lb')):
            sc.allowed_write(ok)
        registered = bytearray(sc.guest_profile(70))
        registered[5] = 0x11   # slot 1: a user the Renpho app keeps
        registered[-1] = sum(registered[:-1]) & 0xFF
        for bad in (sc.frame(0x99, b'\x01'), bytes(registered), sc.frame(0x90, bytes([1, 0, 1, 0])),
                    sc.frame(0x97, bytes(9)), sc.frame(0x95, b'\x01'), b'\x00\x01'):
            with self.assertRaises(sc.ForbiddenWrite, msg=bad.hex()):
                sc.allowed_write(bad)

    def test_the_final_gives_weight_and_resistance(self):
        frames = sc.Reader().feed(FINAL)
        self.assertEqual(sc.final_of(frames[0]), (65.85, 408))

    def test_a_long_frame_is_put_back_together(self):
        stored = sc.frame(0x19, bytes(20))
        r = sc.Reader()
        self.assertEqual(r.feed(b'\xad\x00\x00' + stored[:12]), [])
        got = r.feed(b'\xaf\x00\x00' + stored[12:])
        self.assertEqual([(f.cmd, len(f.payload)) for f in got], [(0x19, 20)])

    def test_a_bad_checksum_is_skipped(self):
        bad = bytearray(FINAL)
        bad[-1] ^= 1
        self.assertEqual(sc.Reader().feed(bytes(bad) + FINAL)[0].cmd, 0x18)

    def test_the_scale_is_known_by_its_advertisement(self):
        self.assertTrue(sc.is_scale(bytes.fromhex('0201060fff101a0008003efb0100264cf70109')))
        self.assertTrue(sc.is_scale(b'\x09\x09ES-CS20M'))
        self.assertFalse(sc.is_scale(bytes.fromhex('0201061aff4c000215')))
        self.assertEqual(sc.mac(0xFB0100264CF7), 'FB:01:00:26:4C:F7')


class WeighTest(unittest.TestCase):
    def test_one_weigh_in_from_the_final(self):
        status_on = sc.frame(0x11, bytes([1, 2, 1, 0, 0]))
        client = FakeClient([status_on, sc.frame(0x17, b'\x01\x01'), sc.frame(0x16, b'\x01'), FINAL])
        got = run(client)
        self.assertEqual((got.weight_kg, got.resistance), (65.85, 408))
        self.assertEqual(got.at, '2026-12-15T02:50:00Z')
        self.assertEqual([w[1][2] for w in client.writes], [0x97, 0x96, 0x90])
        self.assertTrue(all(h == 21 for h, _ in client.writes))
        self.assertEqual(client.descriptors, [(19, b'\x01\x00')], 'notifications turned on through the proxy')
        self.assertEqual(client.kw['has_cache'], False)
        self.assertTrue(client.disconnected)

    def test_shoes_on_gives_the_weight_alone(self):
        no_ohms = bytearray(FINAL)
        no_ohms[12:14] = b'\x00\x00'
        no_ohms[-1] = sum(no_ohms[:-1]) & 0xFF
        got = run(FakeClient([bytes(no_ohms)]))
        self.assertEqual((got.weight_kg, got.resistance), (65.85, None))

    def test_switched_off_with_no_final_gives_the_settled_weight(self):
        w = sc.frame(0x14, bytes([0]) + (6585).to_bytes(4, 'big') + b'\x00\x00')
        off = sc.frame(0x11, bytes([0, 2, 1, 0, 0]))
        got = run(FakeClient([w, w, w, off]), fallback_s=0.01)
        self.assertEqual((got.weight_kg, got.resistance), (65.85, None))

    def test_nobody_on_gives_nothing(self):
        zero = sc.frame(0x14, bytes(7))
        off = sc.frame(0x11, bytes([0, 2, 1, 0, 0]))
        client = FakeClient([zero, off])
        self.assertIsNone(run(client, fallback_s=0.01))
        self.assertTrue(client.disconnected)

    def test_stored_records_are_left_alone(self):
        client = FakeClient([sc.frame(0x19, bytes(20)), FINAL])
        run(client)
        self.assertNotIn(0x99, [w[1][2] for w in client.writes])


class ScalesTest(unittest.TestCase):
    def test_relays_follow_homehub_and_a_weigh_in_is_posted(self):
        posted = []

        class Hub:
            def scales(self):
                return {'relays': [{'id': 1, 'name': 'Bathroom', 'host': '192.168.86.69', 'key': 'k'}],
                        'unit': 'kg', 'utcOffsetMinutes': -300, 'lastWeightKg': 66.0}

            def weigh_in(self, *a):
                posted.append(a)

            def scale_status(self, relays):
                posted.append(('status', relays))

        async def go():
            s = sc.Scales(Hub(), make_client=lambda r: None)
            started = []
            real = sc.RelayLink.start
            sc.RelayLink.start = lambda self: started.append(self.relay.id)
            try:
                await s.refresh()
            finally:
                sc.RelayLink.start = real
            self.assertEqual(started, [1])
            self.assertEqual((s.settings.unit, s.settings.utc_offset_minutes, s.settings.last_weight_kg), ('kg', -300, 66.0))
            await s.post(1, 'FB:01:00:26:4C:F7', sc.WeighIn(65.85, 408, '2026-12-15T02:50:00Z'))
            await s.report()

        asyncio.run(go())
        self.assertEqual(posted[0], (1, 'ES-CS20M', 'FB:01:00:26:4C:F7', 65.85, 408, '2026-12-15T02:50:00Z'))
        self.assertEqual(posted[1], ('status', [{'id': 1, 'connected': False}]))


class KeyClient:
    """A relay's API as seen by RelayLink: what key it has, and whether it still takes one."""

    def __init__(self, relay_state: dict, psk: str, host: str = '') -> None:
        self.r, self.psk, self.host = relay_state, psk, host

    async def connect(self, on_stop=None, login=False):
        have = self.r['key']
        zero = self.psk == ZERO
        if (have is None and not zero) or (have is not None and self.psk != have):
            raise InvalidEncryptionKeyAPIError('bad key')
        self.r['connects'].append(('zero@' + self.host) if zero else 'key')
        if on_stop and not zero:
            self.r['on_stop'] = on_stop

    async def device_info(self):
        return type('Info', (), {'api_encryption_provisionable': self.r['key'] is None, 'bluetooth_proxy_feature_flags': 63,
                                 'mac_address': self.r.get('mac', 'A0:B1:C2:D3:E4:F5')})()

    async def noise_encryption_set_key(self, key: bytes):
        if not self.r['window_open']:
            return False
        self.r['key'] = key.decode()
        return True

    def subscribe_bluetooth_le_raw_advertisements(self, cb):
        return lambda: None

    async def disconnect(self):
        pass


class HandshakeAPIError(Exception):
    pass


class InvalidEncryptionKeyAPIError(HandshakeAPIError):
    pass


ZERO = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
KEY = 'vR8nNq2lqbH0Z1n8ZcLrX9mH3S2v8b0QkqkJbq2H3pQ='


class GiveKeyTest(unittest.TestCase):
    def session(self, relay_state, address='192.168.86.70'):
        relay = sc.Relay(1, 'Bathroom', 'homehub-ble-relay-d3e4f5.local', KEY, set_key=True, mac='a0b1c2d3e4f5', address=address)
        link = sc.RelayLink(relay, lambda: sc.Settings(), None, asyncio.Event(), lambda r: KeyClient(relay_state, r.key, r.host))

        async def go():
            real_sleep = asyncio.sleep

            async def quick(_s):
                await real_sleep(0)
            sc.asyncio.sleep = quick
            try:
                task = asyncio.ensure_future(link._session())
                for _ in range(20):
                    await real_sleep(0)
                if 'on_stop' in relay_state:
                    await relay_state['on_stop'](False)
                try:
                    await task
                except ConnectionError:
                    pass
            finally:
                sc.asyncio.sleep = real_sleep
        asyncio.run(go())
        return link

    def test_a_new_relay_is_given_its_key_then_connected_with_it(self):
        r = {'key': None, 'window_open': True, 'connects': []}
        link = self.session(r)
        self.assertEqual(r['key'], KEY)
        self.assertEqual(r['connects'], ['zero@192.168.86.70', 'key'], 'given at the address it was found at, not its name')
        self.assertTrue(link.state.key_set)
        self.assertEqual(link.state.report(1).get('keySet'), True)

    def test_a_relay_given_its_key_before_just_connects(self):
        r = {'key': KEY, 'window_open': True, 'connects': []}
        link = self.session(r)
        self.assertEqual(r['connects'], ['key'])
        self.assertTrue(link.state.key_set)

    def test_after_15_minutes_it_asks_to_be_plugged_in_again(self):
        r = {'key': None, 'window_open': False, 'connects': []}
        with self.assertRaises(sc.SetupProblem) as e:
            self.session(r)
        self.assertIn('15 minutes', str(e.exception))
        self.assertIsNone(r['key'])

    def test_another_device_answering_there_isnt_given_the_key(self):
        r = {'key': None, 'window_open': True, 'connects': [], 'mac': '11:22:33:44:55:66'}
        with self.assertRaises(sc.SetupProblem) as e:
            self.session(r)
        self.assertIn('different device', str(e.exception))
        self.assertIsNone(r['key'])

    def test_not_seen_on_the_network_isnt_tried(self):
        r = {'key': None, 'window_open': True, 'connects': []}
        with self.assertRaises(sc.SetupProblem):
            self.session(r, address=None)
        self.assertEqual(r['connects'], [])

    def test_one_with_another_key_is_reset_first(self):
        r = {'key': ZERO[:-2] + 'B=', 'window_open': True, 'connects': []}
        with self.assertRaises(sc.SetupProblem) as e:
            self.session(r)
        self.assertIn('5 times', str(e.exception))


class FoundTest(unittest.TestCase):
    def test_only_homehub_relays_are_found_and_whether_they_take_a_key(self):
        name = 'homehub-ble-relay-d3e4f5._esphomelib._tcp.local.'
        txt = {b'project_name': b'homehub.ble_relay', b'mac': b'a0b1c2d3e4f5', b'api_provisioning': b'zero-psk'}
        self.assertEqual(sc.found_relay(name, txt, ['192.168.86.70']),
                         {'mac': 'a0b1c2d3e4f5', 'device': 'homehub-ble-relay-d3e4f5', 'address': '192.168.86.70', 'provisionable': True})
        del txt[b'api_provisioning']
        self.assertFalse(sc.found_relay(name, txt, [])['provisionable'])
        self.assertIsNone(sc.found_relay('kitchen-voice._esphomelib._tcp.local.', {b'mac': b'a0b1c2d3e4f5'}, []))


if __name__ == '__main__':
    unittest.main()
