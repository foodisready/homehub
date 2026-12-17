# HomeHub voice bridge

Lets you control HomeHub by voice, with no cloud and no Home Assistant:

```text
speaker → wake word → bridge: Whisper (speech to text) → HomeHub → Piper (spoken reply) → speaker
```

It works with ESPHome voice speakers: [Ava](https://github.com/brownard/Ava) on an Android tablet, and the Home Assistant Voice Preview Edition (see [Home Assistant Voice](#home-assistant-voice)). Speakers on your network are found automatically. When two speakers hear the same command, only the one that heard it loudest, usually the nearest, answers and carries it out.

Commands go through HomeHub's rules, so a misheard command can't switch a device the rules didn't match. With Claude Haiku chosen in **Settings → AI for Chat and voice**, a command the rules don't understand can come back as a question, such as "Turn on Porch light?": the speaker asks it and listens for a yes or no (`confirm.py`), and nothing is switched without a yes. When HomeHub asks something else, such as "Which speaker?" for a song with no room said, its answer comes with `listen`: the speaker listens again without the wake word, and what's said is sent as heard, so a room alone (廚房) isn't taken for a light's name. The answer is heard first in the language SenseVoice says it was said in, not the question's, about a second more, for these answers only. SenseVoice often labels a short Cantonese word such as 廚房 as Mandarin, so if HomeHub doesn't take the answer, it's heard in the other language too, and a miss is said in the question's language. Protected devices are never switched by voice.

## Turning it on

The bridge comes with HomeHub, and updates with it. Open **Settings → Voice control**, tick **Voice control**, and save. Within a minute the bridge downloads its speech models (about 200 MB for English; Cantonese adds about 350 MB) and starts listening. Until then it waits, using almost no memory. A change there, such as adding Cantonese, is applied within a minute.

It needs a computer that's fast enough: an old laptop is fine. On a Raspberry Pi 4, Whisper takes about 10 seconds to understand an English command; with Cantonese on, English usually takes about a second instead (see [Cantonese](#cantonese)). It uses about 1 GB of memory once on. To leave it out of HomeHub entirely, set `HOMEHUB_VOICE_BRIDGE=0` in `.env`.

## On another computer

To run the bridge on a different computer from HomeHub, install it there instead. It needs Ubuntu or Debian, Python 3.11 or newer with `python3-venv` and `curl` (`sudo apt install -y python3-venv curl`), and about 1.5 GB of disk. From a copy of the HomeHub repository:

```bash
git clone https://github.com/foodisready/homehub.git
cd homehub/packages/voice-bridge
./install.sh
```

When HomeHub runs on the same computer, the installer connects to it by itself and starts the bridge. Otherwise it explains how to copy HomeHub's internal key across and point `HOMEHUB_URL` at it.

To update it, run `git pull` in the repository, then `./install.sh` again: a bridge installed this way doesn't update with HomeHub, and takes its settings from its own `config.env` rather than from Settings → Voice control.

**Moving from an installed bridge to the one that comes with HomeHub:** stop the installed one with `systemctl --user disable --now homehub-voice`, then turn voice on in Settings. If both run at once, each command is answered twice, and **Health** says so.

## Using it

Say the wake word, pause about a second, then the command: "Okay Nabu … turn on the office lamp for 20 minutes". The speaker answers when it's done.

Questions about a device work the same way: "is the garage closed?", 車房門閂咗未？, 车库门关了吗？, "Đèn bếp bật chưa?". The bridge's parsers never read one as a command (`asks_whether` in `cantonese.py` and `vietnamese.py`); it's sent to HomeHub as heard, which answers from the devices' states and, for a garage door that's open, asks whether to close it. So do questions about the robot vacuum: 吸塵機識邊啲房？, 掃地機做緊咩？, 扫地机在哪里？, "Robot hút bụi đang làm gì?"; HomeHub answers with its rooms or what it's doing. Setting a thermostat (廚房調到69度, 樓上溫度調高兩度, 主人房暖啲, "chỉnh nhiệt độ bếp 69 độ") is never taken for a weather question, though it says 溫度 or nhiệt độ (`SETTING_ZH` and `SETTING_VI` in `questions.py`): it's sent to HomeHub as heard, which sets it.

Commands HomeHub didn't understand are listed in **Settings**, from `GET /api/nlp/stats`.

### Pages on Sonos

For the intercom, HomeHub asks the bridge to make words into speech: `POST http://127.0.0.1:39501/speech` with `{ text, lang, host }` and the internal key. The bridge makes it with the same voices as its replies, serves it on its reply port, and answers `{ url, seconds }` with the address `host` (the Sonos speaker) can fetch it from. HomeHub plays it on the Sonos and then puts back what was playing. An announcement from HomeHub can also name `speakers`: only those voice speakers say it (a page to one room).

### Chimes

An announcement, and `/speech`, can name a `chime` (`dingdong`, `rising`, `bell`, `marimba`, `beep`), chosen in Settings → Voice control. The bridge makes it from plain tones (`chimes.py`, no sound files) and puts it in front of the words in the same WAV, with a quarter-second pause, so a speaker plays both as one. Kept replies stay just the words. `GET /chime?name=` (internal key) gives the chime alone, for Settings to play.

### Siri recordings

The bridge also hears recordings from a Siri Shortcut, for Cantonese, Mandarin and Vietnamese: since iOS and iPadOS 27, Siri hears a Shortcut's Dictate Text in Siri's own language when "Hey Siri" starts it. The Shortcut records, and sends the recording to HomeHub (`POST /api/siri/audio?lang=yue`), which passes it to the bridge on `127.0.0.1:39501` (`RECORDING_PORT`; `0` turns it off) with the internal key. The bridge reads any audio format with PyAV, hears it set to that language with the models above, and gives back the words (`recordings.py`). A Cantonese or Vietnamese command its parsers are sure of comes back with the device's name as HomeHub knows it (适客清油或灯 is sent as 熄客廳油畫燈 when that's a name), and Cantonese in traditional characters, which HomeHub's Chat answers in Cantonese, not Mandarin. It listens only on this computer, so a bridge installed on another computer can't hear Siri recordings. HomeHub's Siri setup page no longer offers the recording shortcut, which didn't work on iPadOS 27.2.1; this stays for when it does.

## Settings

For a bridge installed with install.sh, settings live in `~/.config/homehub-voice/config.env`; see [config.env.example](config.env.example). After changing them:

```bash
systemctl --user restart homehub-voice
```

- **Add a speaker by address** if it isn't found: `SPEAKERS=192.168.0.40`. For one with an encryption key: `SPEAKERS=192.168.0.40|<key>`.
- **Speech model:** `WHISPER_MODEL=base.en` is English and fastest. `small` is more accurate and handles other languages, set with `LANGUAGE`, but takes about three times as long.
- **Cantonese:** see below.
- **Vietnamese:** see below.

## Cantonese

With Cantonese on, each command can be English or Cantonese, and is answered in the same language.

1. In **Settings → Voice control**, tick **Cantonese** and save. The bridge downloads SenseVoice Small (about 1 GB, of which it keeps 230 MB) and a Cantonese voice (110 MB). For a bridge installed with install.sh, set `LANGUAGES=en yue` in its `config.env` and run `./install.sh` again instead.
2. In HomeHub, give each device you want to use a Cantonese nickname, in **Settings → Devices**: for example 廚房燈 on the kitchen lights, or 寫字樓燈 and 書房燈 on the office lamp. Giving two devices the same nickname, such as 卓希房燈, switches both. You can also teach one from a missed command, in **Settings → Teach HomeHub**. The bridge picks up new nicknames within seconds.
3. Say the verb, then the nickname: 開廚房燈, 着廚房燈, 關廚房燈, 熄廚房燈. 幫我 or 唔該 first, and 啦 or 呀 at the end, are fine. A scene with a Cantonese name runs by its name alone. A nickname of five or more words can be said with one word from the middle left out, 早餐細燈 or 早餐區燈 for 早餐區細燈, when every other sound is the same and no other nickname shortens the same way.
4. To turn something on for a while, add how long: 開廚房燈十分鐘, 開廚房燈半個鐘, 開廚房燈個半鐘, 開廚房燈兩個鐘, 開廚房燈三個字 (fifteen minutes), or 開廚房燈，十分鐘後熄. Numbers can be spoken or digits. The bridge sends HomeHub "turn on 廚房燈 for 10 minutes", and the answer is 開咗廚房燈，十分鐘之後熄。 With 熄 it's off for a while (熄廚房燈半個鐘): the bridge sends "turn off 廚房燈 for 30 minutes", HomeHub turns it off and keeps motion lights and schedules from turning it back on that long, and the answer is 熄咗廚房燈，三十分鐘內感應器同時間表都唔會再開。 Mandarin works the same way (关厨房灯半小时).

Announcements in Cantonese (pages, reminders, check-ins, on the voice speakers, Sonos and Google speakers) are said at a person's pace: slower (0.8), with a short breath after each comma and a longer one after a colon or full stop, made a clause at a time (`speech.py`, `paced`). All at once they came out rushed. Answers to commands are said as before, since they're short and wanted quickly. The voice stops a little before the end of its last sound, so a sentence saying something was done ends on 喇 when spoken (開咗客廳女人燈喇): it's then 喇 that's clipped, not 燈 (`speech.py`, `with_la`). Questions, and sentences already ending on a sound such as 啦, are said as written. 話 meaning "says" (爸爸話：…) is kept in traditional characters for the voice, whose dictionary reads it waa6; simplified, 话 is waa2, as in 電話. How each sentence is read comes from the [rime-cantonese](https://github.com/rime/rime-cantonese) dictionary, not the voice's own: that one has a single reading per character, often a rare one (可 hak1, 會 kui2, 同 dung6), and the voice reads one character at a time, so it couldn't tell 可以 from 可汗. The bridge splits each sentence into its likeliest words, gives each character its reading in that word (可以 ho2 ji5, 房間 fong4 gaan1, 電話 din6 waa2 but 爸爸話 waa6), and hands the voice one stand-in character per syllable, added to a copy of its dictionary with that syllable's sounds (`jyutping.py`, `speech.py`). The downloaded dictionary is left as it is. The readings table, `homehub_voice/cantonese_readings.tsv.gz`, is built with `python scripts/build_cantonese_readings.py <rime-cantonese folder>`; a few readings HomeHub's sentences mean differently are set in `jyutping.py` (會 wui5, 嚟 lei4).

Everything a speaker says on its own (can't reach HomeHub, didn't understand, the SOS and reminder answers) comes from HomeHub's message catalog: the bridge has a copy built in (`homehub_voice/messages.json`) and fetches HomeHub's when it changes (`messages.py`), so a speaker still has words while HomeHub is down.

With a command it read itself, the bridge also sends how it heard it (`spoken`: the name as said, on, off or a scene, how long, and the Vietnamese verb). HomeHub then says the answer in that language from its message catalog, the same words Chat uses, and the bridge says it as it is, after its short 好，開咗 when the voice is slow. Any other reply the slow voice hasn't made before (which doors are open, a question's answer) starts with 等一等。, made when the bridge starts, and the answer follows as soon as it's made (`speakers.py`, `first_words`), on speakers that can be told to say more after a run. An older HomeHub, or an answer HomeHub has no words for in that language (a run of protected devices, a scene that arms the alarm), gets the bridge's own reply, as before.

How it works: SenseVoice hears each command first and says which language it's in, and its words. English is tried with SenseVoice's words, which takes about a second on a Raspberry Pi 4. If HomeHub doesn't understand them, the bridge tries again with the device name replaced by the closest one HomeHub knows ("my office la" becomes "My office lamp"), and only then asks Whisper, which knows your device names but takes about 10 seconds on a Pi. After a Chinese wake word such as 老友記, Whisper isn't asked: SenseVoice has already read the words in Chinese and in English, so a miss is said at once (唔好意思，我聽唔明) and the speaker listens again, instead of after 10 seconds of silence. A command that's understood on the first try isn't listed as missed. Cantonese is matched to your Cantonese nicknames by how it sounds, using Jyutping with tones ignored, because speech recognition often writes a word with a different character that sounds the same (民房 for 文房). Only the first word is read as the verb, so a name that starts with a verb's sound, such as 卓 and 着, still works. Two to four lamps in one command (熄廚房燈同門口燈, 開客廳房男人燈女人燈十五分鐘) are split at 同, 同埋, 和, 、 or after each 燈, each matched the same way, with a room said once carried to the others; each is sent to HomeHub, and one reply names them all. Replies made ahead wait until no speaker has spoken for 20 seconds, so they never hold up what a speaker is about to say. A command that doesn't clearly match one nickname isn't guessed: the speaker says 唔好意思，我聽唔明, and HomeHub lists it with the commands it missed. That includes a name another device's nickname has more of the sounds of exactly: 開卓軒燈 sounds as close to 着氣燈 as to anything, but 卓軒 is exactly in 卓軒房邊燈, so neither is switched. Two nicknames of the same device don't count against each other. HomeHub's rules still decide what happens, so protected devices and cameras are as safe as in English.

On the household's 37 test recordings, it read all 33 commands for devices that exist correctly, and refused the 4 for a room with no light. Its matching was tuned on those same recordings, so expect some misses on new ones.

Not yet in Cantonese: pausing or resuming cameras by name, and the replies HomeHub's settings let you choose.

## Checking on it

```bash
systemctl --user status homehub-voice
journalctl --user -u homehub-voice -f
```

Each command is logged with what was heard, HomeHub's reply and how long each step took. A wake that stays quiet says why: no words, talk that didn't stop (eight seconds of it, unless only a few words with an on or off word or a thing like a light were made out of it, which are answered as a command said over the noise), nothing like a command ("most likely a TV or a conversation"), a lone filler sound such as 啊 or "uh" (`lone_filler` in `chatter.py`), or its own reply heard back. Today's well-being question ("阿嫲，琴日飲咗幾多杯水？", kind `wellbeing` in `asking`) is answered with a number, foods or a few words, which the bridge doesn't read itself: a short answer (`short_answer` in `ask.py`: up to 12 Chinese characters or 8 words), heard on the speaker that asked and not while a check-in waits, is sent to HomeHub (`POST /internal/voice/wellbeing/:id` with what was heard and its language), which reads it and answers what to say back. When HomeHub says it isn't an answer, it goes on as a command. After a reminder's question ("Đã uống thuốc chưa?"), anything that isn't the answer gets no reply, and the reminder asks again in 10 minutes; a check-in still says it didn't understand. Listening again after a question or a miss is logged as "listens again", not "woke", since the Voice PE names its last wake word on those runs too, and HomeHub is sent no wake word for them. Those lines, grouped by wake word, show which one wakes from the TV; its `probability_cutoff`, in the wake word's JSON on the speaker, is then the thing to raise.

After the wake word the speaker gives up if nobody starts speaking within 4 seconds. Answering one of HomeHub's own questions, such as a check-in's 你冇事吖嘛？ or "Which speaker?", it waits 8 seconds, and listens for up to 12, because people stop to think first. The answer to a question asked in Cantonese or Mandarin is heard in that language first, even when SenseVoice takes it for English (廚房 in a noisy kitchen), and Whisper isn't asked: missed, it says so at once in the question's language. An answer is never met with silence, even over a noisy room, since someone is waiting for it.

**False wakes for training** (`false_wakes.py`): while HomeHub's Settings → Voice control says to keep them (`falseWakeDays` in `/internal/voice/config`: 7, 14 or 30; 0 is off), each wake that came to nothing is saved as a 16 kHz mono WAV of up to 10 seconds, in `false-wakes/<wake word>/` beside the models, with `index.jsonl` saying what it was heard as and why it came to nothing (`talk`, `long-talk`, `english-talk`, `no-words`, `near-silence`, `not-understood`). Clips older than the days chosen go, and so do all of them when it's turned off. A listen after a question or a miss is never kept. HomeHub reads them through the recording server: `GET /false-wakes` (counts and the newest 50), `GET /false-wakes/clip?file=` (one, to hear in Settings), `GET /false-wakes.zip`, `POST /false-wakes/delete?file=` and `POST /false-wakes/clear`, each with the internal key. Only clips in its own list are read or deleted.

**Wake word recordings** (`wake_recordings.py`): HomeHub's Settings → Voice control → Record a wake word starts a session on a speaker (`POST /wake-recordings/start {speaker, wake, who, count}` on the recording server). The speaker plays a beep as an announcement that starts a conversation, so it listens with no wake word; each listen is kept, never answered, and the reply is another beep with `continue_conversation`, so it listens again. After `count` clips, two silent listens in a row, 20 minutes or `POST /wake-recordings/stop`, the last reply is the `rising` chime and it stops. What's kept is the speaker's second channel (`data2`: the Voice PE's wake word tap, no automatic gain, 16x where micro_wake_word uses 4x), cut to the speech the endpointer found on the first channel with 0.25 s around it, at most 4 s; a speaker that sends one channel has that kept, marked `command`. Clips go in `wake-recordings/<wake word>/<who>-<time>.wav` beside the models, listed in `index.jsonl` with their loudest sample, until deleted (at most 2,000). `GET /wake-recordings` (the session, counts per wake word and person, the newest 50 and the speakers that can record), `GET /wake-recordings/clip?file=`, `GET /wake-recordings.zip`, `POST /wake-recordings/delete?file=` and `POST /wake-recordings/clear`, each with the internal key.

Reminders, check-ins and pages can be said louder than replies: **Reminders and pages** in HomeHub's Settings → Voice control (`announceVolume`, 30–100). The bridge turns the speaker's media player up for the announcement and back to the volume it was at afterwards, once the last of any said together is done. It's never turned down, and a speaker that reports no media player volume (Ava) isn't offered it.

Every wake is also logged as it starts ("#3 (老友) woke"), so a command that went nowhere shows whether it reached the bridge at all. A run that gets stuck is ended rather than left spinning: if recognising and answering the command, or making the first sentence of the reply, takes over 45 seconds, the speaker gets an error (its error sound) and goes back to listening for the wake word. The log says which step was stuck. A run the speaker stops itself, such as when a second wake word is heard while it listens, is logged as stopped by the speaker, and the speaker is told it's over, or its blue light keeps spinning. A real answer takes well under that: English is about ten seconds on a Pi, and HomeHub gives up after fifteen.

In Docker, the bridge has four times the CPU share of the other services (`cpu_shares: 4096`), so the chat model working at the same time, as it does for a few minutes after an update, slows hearing a command only a little: on a Pi 4, 0.93 s instead of 1.09 s (0.88 s with nothing else running). The bridge also checks in with HomeHub every minute, so HomeHub's **Health** page shows whether it's running and which speakers are connected. HomeHub's answer tells it when device or scene names have changed, so it fetches them again, and when an admin selected **Restart voice bridge** on the Health page. It then stops with exit code 75, and systemd starts it again.

## Measured speed

On a 2015 MacBook Pro (Core i7-4980HQ) with `base.en`, recognising a 2 to 4 second command took 0.6 to 0.8 seconds, and making the spoken reply 0.1 to 0.2 seconds. Spoken to Ava on a tablet, with HomeHub on the same laptop, the reply was ready 1.0 to 1.3 seconds after the speaker stopped talking.

On a Raspberry Pi 4, SenseVoice takes about 0.9 seconds a pass. A Cantonese command that clearly matches one nickname the first time is read from that pass. Otherwise SenseVoice listens again, set to Cantonese, which hears the words better. In a test of 21 commands, 16 were read in one pass, and none of those was read differently from two passes. The log says `in 1 pass` or `in 2 passes`. Making a spoken Cantonese reply takes about 4 to 5 seconds, so replies are kept, up to 3,000 of them (about 450 MB), in `reply-cache` in the models folder; the ones unused longest are dropped first. A reply said before, such as 熄咗廚房燈, is ready at once, even after a restart, and is made again if the voice changes.

## Mandarin

With Mandarin on, each command can be Mandarin as well as English (and the other languages that are on), and is answered in Mandarin, in simplified characters.

1. In **Settings → Voice control**, tick **Mandarin** and save. The bridge downloads SenseVoice Small, as for Cantonese (about 1 GB, of which it keeps 230 MB; nothing more if Cantonese is on), and a Mandarin voice (60 MB). For a bridge installed with install.sh, add `zh` to `LANGUAGES` in its `config.env` (for example `LANGUAGES=en zh`) and run `./install.sh` again instead.
2. Give each device a Chinese nickname in **Settings → Devices**, such as 厨房灯. Simplified or traditional characters both work, and a Cantonese nickname such as 廚房燈 works for Mandarin too: a nickname is matched by how it sounds, using Pinyin with tones ignored.
3. Say the verb, then the nickname: 打开厨房灯, 开厨房灯, 关掉厨房灯, 关闭厨房灯. Or the nickname first: 把厨房灯打开, 厨房灯关了. 请, 帮我 or 麻烦你 first, and 一下, 吧 or 了 after, are fine. A scene runs by its name alone.
4. To turn something on for a while, add how long: 打开厨房灯十分钟, 开厨房灯半小时, 打开厨房灯一个半小时, 打开厨房灯，十分钟后关掉. The bridge answers 已打开厨房灯，十分钟后关掉。
5. 现在几点？, 今天几号？, 今天天气怎么样？ and 明天会下雨吗？ are answered in Mandarin.

With Cantonese and Mandarin both on, SenseVoice's label doesn't decide between them, because it often labels a short Cantonese command as Mandarin. A wake word named in Chinese characters doesn't decide either, since both are written that way. A command that clearly reads as Mandarin, such as 把客厅灯打开, is taken as Mandarin. Anything else is read as Cantonese first, then as Mandarin, heard again set to Mandarin, if Cantonese doesn't understand it, which takes about a second more. A command neither understands is answered in Cantonese.

## Vietnamese

With Vietnamese on, each command can be in Vietnamese as well as English (and Cantonese, if that's on too), and is answered in the same language.

1. In **Settings → Voice control**, tick **Vietnamese** and save. The bridge downloads a Vietnamese speech model (86 MB) and a Vietnamese voice (60 MB). For a bridge installed with install.sh, add `vi` to `LANGUAGES` in its `config.env` (for example `LANGUAGES=en vi`) and run `./install.sh` again instead.
2. Give each device a Vietnamese nickname in **Settings → Devices**, and one for each way the household says it: for example đèn bếp and đèn nhà bếp on the kitchen lights, or cửa ga-ra and cửa nhà xe on the garage door. Accents can be typed or left out.
3. Say the verb, then the nickname: bật đèn bếp, mở đèn bếp, tắt đèn bếp, mở cửa ga-ra, đóng cửa ga-ra. "Làm ơn" or "giúp tôi" first, "hết" after the verb, and "đi" or "nhé" at the end are fine. A scene with a Vietnamese name runs by its name alone.
4. To turn something on for a while, add how long: bật đèn bếp mười phút, bật đèn bếp trong nửa tiếng, bật đèn bếp một tiếng rưỡi, bật đèn bếp 20 phút rồi tắt. The bridge sends HomeHub "turn on đèn bếp for 10 minutes", and answers "Đã bật đèn bếp, mười phút nữa sẽ tắt." With tắt it's off for a while: "tắt đèn bếp 30 phút" turns it off and keeps motion from turning it back on that long.

How it works: the Vietnamese model hears each command first, which takes about a third of a second on a Raspberry Pi 4. SenseVoice can't tell Vietnamese apart (it takes most of it for Cantonese), but this model can: what it writes for English or Cantonese never starts with a Vietnamese verb and a name. In a test with the household's recordings, it read 33 of 35 Vietnamese commands right, and none of 37 Cantonese and 16 English commands was taken for Vietnamese. A command that isn't Vietnamese goes on to Cantonese or English as before.

The name is compared with your nicknames word by word, with accents left out, so "phong cách" still finds đèn phòng khách. A word more or less is another name, not a near miss: "đèn phòng ngủ" never switches đèn phòng ngủ lớn, and "ga" alone doesn't find ga-ra. The verb is read with its accents, since they tell bật (on) from tắt (off). Speech recognition sometimes writes "bắt" for either, so then the speaker asks "Bật hay tắt đèn bếp?" and switches nothing; answer "bật" or "tắt". If it hears only "bật đèn" (the name cut off or said too quietly), the speaker asks "Bật đèn nào?" and listens for the name: answer "nhà bếp", or say the whole command again. A first word that sounds like "đèn" ("nền nhà bếp") is taken as "đèn". A command that doesn't clearly match one nickname isn't guessed: the speaker says "Xin lỗi, tôi không hiểu", and HomeHub lists it with the commands it missed.

## Home Assistant Voice

Set it up on Wi-Fi with its own firmware: power it on, open improv-wifi.com in Chrome on a phone, connect over Bluetooth, enter the Wi-Fi, and press the center button when asked. After that the page sends you to Home Assistant, which HomeHub doesn't need: close it. Within a minute the bridge log says `Home Assistant Voice … connected (…), listening; replies as FLAC`, and "Okay Nabu" works.

On its factory firmware it connects without an encryption key. Its firmware plays only FLAC, so the bridge makes its replies into 48 kHz FLAC; phones running Ava get WAV.

It turns its microphone up until even a quiet room is as loud as speech, so loudness alone never heard a command end, and every command ran to the eight-second limit. The bridge therefore also runs Silero, the speech detector Whisper uses, on what it hears: once Silero has heard someone speak, 0.8 seconds without a voice ends the command (1.3 seconds after a short one). If Silero never hears a voice, loudness decides as before, so a command it missed isn't cut short. It takes about 1 ms of a Pi 4's time for each 32 ms of sound. On an idle Pi 4, recognising a command with `base.en` takes about 5 seconds, 3 of them Whisper reading its 30-second window, however short the command; right after an update, while the Pi was busy, it took 15 to 19.

## Bathroom scale

The bridge also reads a Renpho ES-CS20M (Elis 1) bathroom scale, through a Bluetooth relay near it: an ESPHome
Bluetooth proxy running HomeHub's relay firmware (`firmware/ble-relay`), installed from HomeHub's Sensors page. The
bridge watches the network for relays with that firmware (mDNS, project `homehub.ble_relay`) and tells HomeHub; when
an admin selects **Add**, HomeHub makes a random key and the bridge gives it to the relay over a zero-key encrypted
connection (ESPHome's provisioning, open for 15 minutes after the relay powers up), then connects with it. A relay
with its own firmware can be added with its address and API encryption key instead. The bridge fetches the list
every minute (every 5 s while a key is waiting to be given), whether voice is on or not.

When someone steps on, the scale wakes and advertises; the bridge connects to it through the relay, sets its clock,
gives it a guest profile, sets its display unit (lb or kg, from HomeHub's temperature unit), and waits for the final
measurement: weight and resistance (bioimpedance), or the settled weight alone if the scale switches off without
one (shoes on). It posts that one weigh-in to HomeHub, which works out the body measures and whose it was, and
disconnects. The scale's own BMI and body fat are for the guest profile, so they're ignored.

Writes are kept to what [renpho-escs20m](https://github.com/ronnnnnnnnnnnnn/renpho-escs20m) (MIT, © 2026 Ron), whose
protocol notes `scale.py` follows, found safe, and each is checked before it's sent: the clock, a guest profile
(slot 9, never a user the scale keeps for the Renpho app), and the display unit with its mode left alone. Weigh-ins
the scale stored while nobody was connected are never acknowledged, so they stay on the scale for the Renpho app.

## Not done yet

- Languages other than English, Cantonese, Mandarin and Vietnamese.

## Credits

The bridge downloads these speech models when voice is turned on. They aren't part of HomeHub, and each has its own license.

| Model | Used for | Source and license |
|---|---|---|
| Whisper `base.en`, as converted for faster-whisper | Hearing English | OpenAI; Systran (conversion). MIT |
| Piper voice `en_US-ljspeech-medium` | Speaking English | Piper (Michael Hansen, Rhasspy), trained on the LJ Speech dataset by Keith Ito and Linda Johnson. Public domain dataset |
| SenseVoice Small, as converted for sherpa-onnx (int8) | Telling the language apart, and hearing Cantonese and Mandarin | [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) by Tongyi Lab, Alibaba Group; sherpa-onnx (conversion). [FunASR Model Open Source License](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE) |
| Zipformer Vietnamese (int8), as converted for sherpa-onnx | Hearing Vietnamese | [zzasdf/viet_iter3_pseudo_label](https://huggingface.co/zzasdf/viet_iter3_pseudo_label), trained on about 70,000 hours of Vietnamese; sherpa-onnx (conversion). Apache 2.0 |
| Piper voice `vi_VN-vais1000-medium` | Speaking Vietnamese | Piper (Michael Hansen, Rhasspy), trained on the [VAIS-1000](https://ieee-dataport.org/documents/vais-1000-vietnamese-speech-synthesis-corpus) dataset (CC BY 4.0), fine-tuned from Piper's `en_US-lessac-medium` voice |
| `vits-cantonese` | Speaking Cantonese | [xiaomaiiwn on Hugging Face](https://huggingface.co/xiaomaiiwn/vits-cantonese); sherpa-onnx (conversion). No license stated |
| rime-cantonese (`cantonese_readings.tsv.gz`) | How Cantonese is read | [CanCLID](https://github.com/rime/rime-cantonese), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); built from commit 259f0e4 (2026-08-10) |
| Piper voice `zh_CN-huayan-medium` | Speaking Mandarin | Piper (Michael Hansen, Rhasspy), trained on the [HuaYan_TTS](https://github.com/PlayVoice/HuaYan_TTS) dataset, fine-tuned from Piper's `en_US-lessac-medium` voice. Dataset license unknown |

Until v0.1.25 the English voice was Piper's `en_US-lessac-medium`, whose recordings are licensed for research only. Updating removes it.

## Tests

```bash
python -m unittest discover tests
```

The tests need the Python packages in `requirements.txt` but no speakers, HomeHub or speech models.
