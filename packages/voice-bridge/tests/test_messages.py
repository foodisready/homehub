"""What a speaker says on its own comes from HomeHub's message catalog (messages.py): built in, updated by HomeHub."""
from __future__ import annotations

import unittest

from homehub_voice import messages as msg


class MessagesTest(unittest.TestCase):
    def tearDown(self):
        msg._data = msg._load_built_in()

    def test_the_built_in_copy_says_each_language(self):
        self.assertEqual(msg.say('voice.no_homehub', 'yue'), '而家連唔到HomeHub。')
        self.assertEqual(msg.say('voice.no_homehub', 'en'), "I can't reach HomeHub right now.")
        self.assertTrue(msg.version())

    def test_templates_fill_as_homehubs_do(self):
        self.assertEqual(msg.say('power.timer', 'yue', device='廚房燈', minutes=30), '開咗廚房燈，半個鐘之後熄。')
        self.assertEqual(msg.say('power.unreached', 'zh', devices=['甲', '乙']), '连不上甲、乙。')
        self.assertEqual(msg.say('voice.which', 'vi', name='đèn', verb='bật'), 'Bật đèn nào?')
        self.assertEqual(msg.say('sos.on_it', 'vi', by='Jeff'), 'Jeff đã biết rồi, đang đến giúp.')
        self.assertEqual(msg.fill('{a? and {a}}!', {'a': ''}, 'en'), '!')
        self.assertEqual(msg.fill('{xs:and}, {xs:comma}', {'xs': ['A', 'B', 'C']}, 'en'), 'A, B and C, A, B, C')

    def test_homehubs_messages_replace_the_built_in_ones(self):
        self.assertTrue(msg.update({'version': 'v2', 'messages': {'voice.no_homehub': {'en': 'HomeHub is away.', 'yue': 'HomeHub唔喺度。'}}}))
        self.assertEqual((msg.version(), msg.say('voice.no_homehub', 'yue')), ('v2', 'HomeHub唔喺度。'))
        self.assertEqual(msg.say('voice.no_homehub', 'vi'), 'HomeHub is away.', 'English when a language is missing')

    def test_bad_data_from_homehub_is_ignored(self):
        for bad in (None, [], {'messages': {}}, {'messages': 'x'}):
            self.assertFalse(msg.update(bad))
        self.assertEqual(msg.say('voice.no_homehub', 'yue'), '而家連唔到HomeHub。')

    def test_an_unknown_message_says_nothing_rather_than_crash(self):
        self.assertEqual(msg.say('voice.nope', 'en'), '')


if __name__ == '__main__':
    unittest.main()
