import { runMusicCommand, runMusicRoomAnswer } from '../nlp/music';
import { voiceMessages } from '../messages/voice-messages';
import { readSpoken, sayAsHeard } from '../nlp/voice-words';
import { runThermostatCommand } from '../nlp/thermostat-command';
import { runBatteryQuestion } from '../nlp/battery-question';
import { runVacuumQuestion } from '../nlp/vacuum-question';
import { runHomeAgainCommand } from '../nlp/home-again';
import { runPageCommand } from '../family/page';
import { runShoppingCommand } from '../family/shopping';
import { announcementDone, answerAsk, openAsks, pendingAnnouncements } from '../family/reminders';
import { answerMovementInvite, openMovementAsks } from '../family/movement/times';
import { runVacuumCommand } from '../nlp/vacuum-rooms';
import { cancel as cancelSos, openAlert as openSos, raise as raiseSos, reach as sosReach } from '../family/sos';
import { answerCheckinAsk, openCheckinAsks } from '../family/checkin';
import { Router, Request, Response } from 'express';
import { reply } from '../nlp/replies';
import { answerStatusQuestion } from '../nlp/status';
import { answerStateQuestion } from '../nlp/state-question';
import { answerIndoorQuestion } from '../nlp/indoor';
import { spokenDegrees } from '../nlp/questions';
import { spokenAnswer, writtenDegrees } from '../nlp/spoken';
import { doubtfulWeather } from '../nlp/doubt';
import { answerAsked, answerMissed, FOLLOW_UP_MS, type Answered } from '../nlp/question-reader';
import { requireInternalKey } from '../middleware/internal';
import { getDb } from '../db';
import { getDriver } from '../drivers/registry';
import { getCachedState, noteState } from '../kasa/device.cache';
import { emitDeviceState, emitSensorReading, emitSensorAlert } from '../socket';
import { logger } from '../logger';
import { ingestReading, getSensorByKey, parseSensorConfig } from '../sensors/flow-store';
import { sensorKeyMatches } from '../sensors/sensor-key';
import { resolveFlowConfig, type FlowReading } from '../sensors/flow-engine';
import { notify } from '../notifications/router';
import { maybeFireShutoff } from '../sensors/shutoff';
import { realInvoker, realNotifier } from '../sensors/shutoff-runtime';
import { notifyStaleRecovery } from '../sensors/stale-check';
import { runPowerCommand, runScheduledScene, sceneArmsAlarm, sceneFromText, sceneWordsSaid } from '../nlp/commands';
import { commandIn, pickedFromTalk } from '../nlp/voice-clean';
import { answerVoiceAsk, askForVoice, musicOrPageForVoice, thermostatProposal } from '../nlp/nlp.service';
import { askText, onOrOffProposal, sceneProposal, setPending } from '../nlp/confirm';
import { randomUUID } from 'crypto';
import { runFollowUp } from '../nlp/undo';
import { noteMiss } from '../activity/undo-journal';
import { recordVoiceCommand } from '../nlp/command-log';
import { withActivity } from '../activity/activity';
import { issueTokens, serviceUser } from '../auth/auth.service';
import { automationsPaused } from '../automation/pause';
import { VOICE_LANGUAGES, announcementChime, bridgeInstructions, getFalseWakeDays, recordBridgeReport, speakerChoices, voiceConfig, voiceNames, type VoiceLanguage } from '../system/voice-bridge';
import { noteBridgeReport } from '../system/voice-ready';
import { cancelPowerTimer, setScheduleTimer } from '../devices/power';
import { MAX_STAY_ON_MINUTES } from './schedules';
import { scheduledClean } from '../roomba/service';
import { RoomError } from '../roomba/rooms';
import { configWithPlay, playChoiceOf } from '../drivers/SonosDriver';
import { sendPushToUsers } from '../push/push.service';
import { inRoom, speakerRoom } from '../nlp/speaker-room';
import { inLanguage } from '../nlp/native-commands';
import { runMovementCommand } from '../family/movement/session';
import { BodyError, recordWeighIn } from '../body/body';
import { runBodyQuestion } from '../body/question';
import { runDrank } from '../body/drank';
import { runSaidMeal } from '../body/said-meal';
import { say as appSay } from '../messages/say';
import { askAfterWeighIn, speakerContext } from '../body/wellbeing';
import { answerSpoken, openWellbeingAsks } from '../body/speaker-ask';
import { noteFoundRelays, noteRelayStatus, scaleConfig } from '../body/relays';

export const internalRouter = Router();

/** Each announcement with the chime chosen in Settings, played before the words; none when it's off. */
function withChime<T extends object>(items: T[]): (T & { chime?: string })[] {
  const chime = announcementChime();
  return chime ? items.map((a) => ({ ...a, chime })) : items;
}

internalRouter.use(requireInternalKey);

interface DeviceRow { id: number; alias: string; ip: string; driver_type: string; driver_config: string | null; }

/** Strip IPv4-mapped IPv6 prefix (::ffff:192.168.1.5 → 192.168.1.5) so the
 *  stored IP is usable directly as a target for outbound HTTP. */
function stripIpv6Mapped(ip?: string): string | null {
  if (!ip) return null;
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  return m ? m[1] : ip;
}

// POST /internal/service-token
// The MCP server's sign-in: it holds the internal key rather than an admin password.
// It acts as the first admin; Activity still shows its changes as the AI assistant's.
internalRouter.post('/service-token', (_req: Request, res: Response) => {
  const user = serviceUser();
  if (!user) {
    res.status(503).json({ error: 'HomeHub has no admin account yet. Create one in the browser first.', code: 'NOT_SET_UP' });
    return;
  }
  res.json({ accessToken: issueTokens(user).accessToken });
});

// GET /internal/voice/scales
// The Bluetooth relays the bridge reads the bathroom scale through, and what to tell the scale (body/relays.ts).
internalRouter.get('/voice/scales', (_req: Request, res: Response) => {
  res.json(scaleConfig());
});

// POST /internal/voice/scales/status — { relays: [{ id, connected, error?, scaleSeenAt? }] }
internalRouter.post('/voice/scales/status', (req: Request, res: Response) => {
  noteRelayStatus((req.body ?? {}).relays);
  res.json({ ok: true });
});

// POST /internal/voice/scales/found — { relays: [{ mac, device, address?, provisionable? }] }
// Relays with HomeHub's firmware announced on the network now, for "Found: … Add" on the Sensors page.
internalRouter.post('/voice/scales/found', (req: Request, res: Response) => {
  noteFoundRelays((req.body ?? {}).relays);
  res.json({ ok: true });
});

// POST /internal/voice/weigh-ins — { relayId, scale, address, weightKg, resistance, at? }
// One weigh-in, matched to whoever it's closest to (body/body.ts). A repeat of the last is kept once (200).
internalRouter.post('/voice/weigh-ins', (req: Request, res: Response) => {
  try {
    const out = recordWeighIn(req.body ?? {});
    if (!out.duplicate) {
      logger.info({ personId: out.personId }, 'Weigh-in from the scale');
      // Today's well-being question, by push to their phone (body/wellbeing.ts): never the weigh-in's failure.
      try { askAfterWeighIn(out.id); }
      catch (err) { logger.warn({ err }, 'Well-being push after a weigh-in failed'); }
    }
    res.status(out.duplicate ? 200 : 201).json({ id: out.id, personId: out.personId });
  } catch (err) {
    if (err instanceof BodyError) return res.status(400).json({ error: err.message, code: err.code });
    throw err;
  }
});

// GET /internal/voice/device-names
// Lets the voice bridge tell speech recognition which names to expect.
internalRouter.get('/voice/device-names', (_req: Request, res: Response) => {
  res.json(voiceNames());
});

// GET /internal/voice/config
// Voice on or off, and its languages, as chosen in Settings → Voice control.
// The bridge that comes with HomeHub waits until voice is on.
// It asks every 10 seconds, so namesVersion lets a new nickname work by voice straight away.
// announcements: reminders due now, for the bridge to say on its speakers; asking: reminders waiting
// for a yes or no; speakers: each speaker's wake words and sensitivity as chosen in Settings, by name,
// which the bridge sets on the speaker; falseWakeDays: how long to keep wakes that came to nothing (0: off).
// None is part of `version`, which the bridge restarts for.
// messagesVersion: what the speakers say on their own (GET /voice/messages), fetched again when it changes.
internalRouter.get('/voice/config', (_req: Request, res: Response) => {
  res.json({ ...voiceConfig(), namesVersion: voiceNames().version, announcements: withChime(pendingAnnouncements()), asking: [...openCheckinAsks(), ...openAsks(), ...openMovementAsks(), ...openWellbeingAsks()],
    speakers: speakerChoices(), falseWakeDays: getFalseWakeDays(), messagesVersion: voiceMessages().version });
});

// GET /internal/voice/messages: what a voice speaker says on its own, from the message catalog, in each
// language, with each language's list words (messages/voice-messages.ts). The bridge has a copy built in.
internalRouter.get('/voice/messages', (_req: Request, res: Response) => {
  res.json(voiceMessages());
});

// POST /internal/voice/asks/:id  { answer: 'yes' | 'no', kind? }: the answer to a reminder's "done yet?",
// with kind 'checkin', to a check-in's "are you OK?", or with kind 'movement', to a tai chi time's "shall we?"
// (a yes starts the routine on that speaker). asking in /voice/config lists the open ones with their kind, so a
// yes or no heard now answers them.
internalRouter.post('/voice/asks/:id', (req: Request, res: Response) => {
  const { answer, kind } = req.body ?? {};
  if (answer !== 'yes' && answer !== 'no') return res.status(400).json({ error: '`answer` must be yes or no', code: 'VALIDATION_ERROR' });
  const id = Number(req.params['id']);
  const done = kind === 'checkin' ? answerCheckinAsk(id, answer) : kind === 'movement' ? answerMovementInvite(id, answer) : answerAsk(id, answer, 'voice');
  if (!done) return res.status(404).json({ error: 'Not asking', code: 'NOT_FOUND' });
  res.json({ ok: true });
});

// POST /internal/voice/wellbeing/:id  { text, lang?, speaker }: only from the speaker that asked; what a speaker heard while today's well-being question
// waited (kind 'wellbeing' in `asking`): "三杯", "trứng", "half an hour", "not me". HomeHub reads it (body/spoken.ts):
// { say } to say back in the question's language; 422 when it isn't an answer (the bridge goes on as usual);
// 404 when it isn't asking any more.
internalRouter.post('/voice/wellbeing/:id', (req: Request, res: Response) => {
  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: '`text` is required', code: 'VALIDATION_ERROR' });
  const lang = ['en', 'yue', 'zh', 'vi'].includes(req.body?.lang) ? req.body.lang : null;
  const speaker = typeof req.body?.speaker === 'string' ? req.body.speaker : null;
  const out = answerSpoken(Number(req.params['id']), text.slice(0, 200), speakerContext, lang, speaker);
  if (out === 'gone') return res.status(404).json({ error: 'Not asking', code: 'NOT_FOUND' });
  if (out === null) return res.status(422).json({ error: 'Not an answer', code: 'NOT_AN_ANSWER' });
  res.json({ ok: true, say: out });
});

// POST /internal/voice/announcements/:id  { said: [speaker names], error? } — how saying it went
internalRouter.post('/voice/announcements/:id', (req: Request, res: Response) => {
  if (!announcementDone(String(req.params['id']), req.body)) return res.status(404).json({ error: 'Not waiting to be said', code: 'NOT_FOUND' });
  res.json({ ok: true });
});

// POST /internal/voice/status  { version?, speakers: [{ name, address, connected }] }
// The voice bridge checks in every minute, for the Health page. The answer says
// whether its names are out of date, and whether an admin asked it to restart.
internalRouter.post('/voice/status', (req: Request, res: Response) => {
  const report = recordBridgeReport(req.body);
  if (!report) {
    return res.status(400).json({ error: '`speakers` must be a list', code: 'VALIDATION_ERROR' });
  }
  noteBridgeReport(report);
  // namesVersion changes when a device, nickname, room or scene name does, so the bridge fetches them again.
  res.json({ ok: true, ...bridgeInstructions() });
});

// POST /internal/voice/command  { text: string, retry?, ask?, lang?, heard?, questions?, wake? }
// The rules act at once. Spoken text can be misheard, so a model never switches a device from it:
// with Claude in use, a miss can become a question ("Should I turn on Kitchen light?") the bridge asks aloud.
// With Claude, a question is read by it too (question-reader.ts): "the weather in New York?", or a follow-up.
internalRouter.post('/voice/command', async (req: Request, res: Response) => {
  // retry: the bridge will try again with a slower, more careful hearing if this isn't understood,
  // so a miss isn't recorded yet. A command that is understood is recorded either way.
  // ask: the bridge can ask "Should I turn on …?" and listen for the answer (bridges before it couldn't).
  // lang: the language it heard, for the question's words and voice.
  // heard: what was said, when `text` is the bridge's English for a question it read itself.
  // questions: the bridge says an answer's `say` as it is, on a retry too (bridges from v0.2.12).
  // wake: the wake word the speaker was woken with, for Claude's reading of a miss (bridges from v0.2.18).
  // nameAlone: `text` is a device's name the bridge heard with no on or off word (bridges from v0.3.40).
  // spoken: a command the bridge read itself, as heard (name, on, off or a scene, minutes, Vietnamese verb), so
  // the answer is said in the language heard from the catalog (nlp/voice-words.ts; bridges after HomeHub v0.4.16).
  // speaker: the speaker's name, for its room (Settings → Voice control): "turn on the light" said to it means that
  // room's lights. roomOnly: only that ("mở đèn", which the bridge otherwise asks "Mở đèn nào?" about itself);
  // not understood when the speaker's room isn't set. Bridges after HomeHub v0.4.28.
  const { text: sent, retry, ask, lang, heard: sentHeard, questions, wake, nameAlone, spoken: sentSpoken, speaker: speakerName, roomOnly } = req.body as
    { text?: unknown; retry?: unknown; ask?: unknown; lang?: unknown; heard?: unknown; questions?: unknown; wake?: unknown; nameAlone?: unknown; spoken?: unknown; speaker?: unknown; roomOnly?: unknown };
  // Speech recognition can write a short command twice or more ("Good night. Good night."), catch a sound
  // or the wake word first (呃開廚房燈, 位老友熄油畫燈), or talk before it ("Mm-hmm. Turn on living room
  // lights."): the command in it (voice-clean.ts).
  // The wake word it was woken with, kept with the command so false wakes can be counted per word;
  // none when the speaker listened again after a question (bridges after HomeHub v0.4.9 say so).
  const woken = typeof wake === 'string' && wake.trim() ? wake.trim().slice(0, 40) : null;
  // What this command switches can be undone, or followed up, at the same speaker (nlp/undo.ts); so can a
  // yes to a question it asks, answered later at /voice/confirm.
  const undoKey = `voice:${typeof speakerName === 'string' ? speakerName.slice(0, 80) : ''}`;
  const command = randomUUID();
  const sendJson = res.json.bind(res);
  res.json = ((body: { confirmId?: unknown; handled?: unknown }) => {
    if (body && typeof body.confirmId === 'string') rememberAsker(body.confirmId, undoKey);
    else if (body && body.handled === false) noteMiss(undoKey);
    return sendJson(body);
  }) as typeof res.json;
  const text = typeof sent === 'string' ? commandIn(sent) : sent;
  const heard = typeof sentHeard === 'string' ? commandIn(sentHeard) : sentHeard;
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: '`text` is required', code: 'VALIDATION_ERROR' });
  }
  if (nameAlone === true) {
    // "卓希床頭燈", "đèn bếp" alone: asked as a yes or no, "係咪要開卓希床頭燈？", the change it most likely needs
    // (off when any is on, on when all are off). Asked, not done, since the word for on or off was lost. Not
    // understood when that can't be guessed: the bridge then asks "on or off?" itself.
    const nameLang = (VOICE_LANGUAGES as readonly string[]).includes(String(lang)) ? (lang as VoiceLanguage) : 'en';
    const proposal = onOrOffProposal(text.trim(), nameLang);
    if (!proposal) return res.json({ handled: false, response: reply('not_understood', {}), actions: [] });
    recordVoiceCommand(text.trim(), true, woken);
    const confirmId = randomUUID();
    setPending(`voice:${confirmId}`, proposal);
    const say = askText(proposal);
    return res.json({ handled: false, response: say, say, lang: proposal.lang, actions: [], confirmId });
  }

  // The wake word can swallow the first word, leaving "off my office lamp" or "Off, kitchen light.",
  // and speech recognition can put a comma after the verb: "Turn off, Office light."
  const spoken = text.trim().replace(/^(?:(?:turn|switch)\s+)?(on|off)(?:\s*,\s*|\s+)/i, 'turn $1 ');
  const language = (VOICE_LANGUAGES as readonly string[]).includes(String(lang)) ? (lang as VoiceLanguage) : null;
  // Bridges that can ask also say HomeHub's `say` as it is: an answer in the language heard.
  const canSay = questions === true || (ask === true && retry !== true);
  const said = typeof heard === 'string' && heard.trim() ? heard.trim() : null;
  const reading = { who: 'voice', lang: language, heard: said, timeoutMs: 4_000, windowMs: FOLLOW_UP_MS.voice };

  // "Is the garage closed?", 車房門閂咗未？, "Cửa ga-ra đóng chưa?": answered from the devices, before the
  // commands, whose verbs are in it. A garage door found open is offered to be closed, to a bridge that
  // listens for the yes.
  const listens = ask === true || questions === true;
  // "Which batteries are low?", 邊啲電池就嚟冇電？: from the alarm's sensors and Ring's cameras.
  const batteries = await runBatteryQuestion(said ?? spoken, 'voice', language);
  if (batteries) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || batteries.lang === 'en') return res.json(sayIt(batteries, batteries.lang as VoiceLanguage));
    return res.json({ handled: true, response: batteries.response, actions: batteries.actions });
  }
  // "What rooms does the vacuum know?", 掃地機做緊咩？: the robot vacuum's rooms and what it's doing.
  const vacuumAsked = await runVacuumQuestion(said ?? spoken, 'voice', language);
  if (vacuumAsked) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || vacuumAsked.lang === 'en') return res.json(sayIt(vacuumAsked, vacuumAsked.lang as VoiceLanguage));
    return res.json({ handled: true, response: vacuumAsked.response, actions: vacuumAsked.actions });
  }
  const stated = answerStateQuestion(said ?? spoken, language, listens, true);
  if (stated) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    const lang = stated.said.lang;
    if (stated.offer) {
      const confirmId = randomUUID();
      setPending(`voice:${confirmId}`, stated.offer);
      const say = spokenAnswer(stated.response, lang);
      return res.json({ handled: true, response: say, say, lang, actions: stated.actions, confirmId });
    }
    if (canSay || lang === 'en') return res.json(sayIt(stated, lang));
    return res.json({ handled: true, response: stated.response, actions: stated.actions });
  }

  // "Play Good Riddance in the kitchen", 喺廚房播陳奕迅嘅歌, 下一首: the Sonos speakers. What was heard, when
  // the bridge sent its own English for it.
  // "Tell the kitchen dinner is ready", 廣播食飯喇, "reply I'm coming": the intercom.
  // Each in the language the speaker heard: Cantonese or Mandarin can't be told apart by the characters alone.
  const paged = await runPageCommand(said ?? spoken, 'voice', language);
  if (paged) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || paged.lang === 'en') return res.json(sayIt(paged, paged.lang as VoiceLanguage));
    return res.json({ handled: true, response: paged.response, actions: paged.actions });
  }
  // "Start tai chi", 開始打太極, "tập thái cực": the routine, said step by step on this speaker; "stop tai chi" stops it.
  const moved = runMovementCommand(said ?? spoken, typeof speakerName === 'string' ? speakerName.slice(0, 80) : null, language);
  if (moved) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    const answer = { response: moved.response, actions: [] };
    if (canSay || moved.lang === 'en') return res.json(sayIt(answer, moved.lang));
    return res.json({ handled: true, ...answer });
  }
  // "How much do I weigh?", 我而家幾重？: whoever just weighed in on the bathroom scale (body/question.ts).
  const weighed = runBodyQuestion(said ?? spoken, 'voice', language);
  if (weighed) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    const answer = { response: weighed.response, actions: [] };
    if (canSay || weighed.lang === 'en') return res.json(sayIt(answer, weighed.lang as VoiceLanguage));
    return res.json({ handled: true, ...answer });
  }
  // "I drank a glass of water", 飲咗一杯水, "tôi uống một ly nước": the water of whoever picked this speaker (body/drank.ts).
  const drank = runDrank(said ?? spoken, 'voice', language, typeof speakerName === 'string' ? speakerName.slice(0, 80) : null);
  if (drank) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    const answer = { response: drank.response, actions: [] };
    if (canSay || drank.lang === 'en') return res.json(sayIt(answer, drank.lang as VoiceLanguage));
    return res.json({ handled: true, ...answer });
  }
  // "For lunch I had rice with fish", 早餐食咗兩隻蛋同一碗粥: said back, and saved on a yes (body/said-meal.ts), for
  // whoever picked this speaker. A bridge that can't listen for the yes says to log it in the app.
  const ate = runSaidMeal(said ?? spoken, 'voice', language, typeof speakerName === 'string' ? speakerName.slice(0, 80) : null);
  if (ate) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (ate.proposal && (ask === true || questions === true)) {
      const confirmId = randomUUID();
      setPending(`voice:${confirmId}`, ate.proposal);
      return res.json({ handled: true, response: ate.response, say: ate.response, lang: ate.lang, actions: [], confirmId });
    }
    const answer = { response: ate.proposal ? appSay('wellbeing.meal.needs_yes', ate.lang) : ate.response, actions: [] };
    if (canSay || ate.lang === 'en') return res.json(sayIt(answer, ate.lang as VoiceLanguage));
    return res.json({ handled: true, ...answer });
  }
  // "Add milk to the shopping list", 加牛奶落購物清單, "đọc danh sách mua sắm": the household's list.
  const shopping = runShoppingCommand(said ?? spoken, 'voice', language);
  if (shopping) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || shopping.lang === 'en') return res.json(sayIt(shopping, shopping.lang as VoiceLanguage));
    return res.json({ handled: true, response: shopping.response, actions: shopping.actions });
  }
  // "I'm home", 我返嚟喇, "Tôi về rồi": ends Away mode (never disarms).
  const home = await runHomeAgainCommand(said ?? spoken, 'voice', language);
  if (home) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || home.lang === 'en') return res.json(sayIt(home, home.lang as VoiceLanguage));
    return res.json({ handled: true, response: home.response, actions: home.actions });
  }
  // "Undo that", 唔係呀，返返轉頭, "for 20 minutes", "and the porch light too": after the last command here.
  const followed = await withActivity({ source: 'voice', undo: undoKey, command }, () => runFollowUp(said ?? spoken, undoKey, language));
  if (followed) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    return res.json(sayIt(followed, followed.lang as VoiceLanguage));
  }
  // "Kitchen", 廚房, answering "Which speaker?": the song asked for plays there.
  const music = await runMusicRoomAnswer(said ?? spoken, 'voice', language) ?? await runMusicCommand(said ?? spoken, 'voice', undefined, language);
  if (music) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    // listen: the speaker listens for the room without the wake word (bridges from v0.3.83; others ignore it).
    if (canSay || music.lang === 'en') return res.json({ ...sayIt(music, music.lang as VoiceLanguage), ...(music.listen ? { listen: true } : {}) });
    return res.json({ handled: true, response: music.response, actions: music.actions });
  }

  // "Set the kitchen to 69", 廚房調到69度, 主人房暖啲: a thermostat's temperature, before the power commands.
  const temp = await runThermostatCommand(said ?? spoken, 'voice', language);
  if (temp) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (canSay || temp.lang === 'en') return res.json(sayIt(temp, temp.lang as VoiceLanguage));
    return res.json({ handled: true, response: writtenDegrees(temp.response, temp.lang), actions: temp.actions });
  }

  // A scene that arms the alarm, picked out of other talk ("Good night. Thank you."): it may not have been
  // meant, so the speaker asks first. Said on its own, "Good night" runs at once, as before.
  const armingScene = typeof sent === 'string' && pickedFromTalk(sent) ? sceneFromText(spoken) : null;
  if (armingScene && sceneArmsAlarm(armingScene.id)) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (ask !== true && questions !== true) {
      return res.json({ handled: false, response: `Say just “${armingScene.name}” to run it: it arms the alarm.`, actions: [] });
    }
    const proposal = sceneProposal(armingScene, language ?? 'en', spoken);
    const confirmId = randomUUID();
    setPending(`voice:${confirmId}`, proposal);
    const say = askText(proposal);
    return res.json({ handled: true, response: say, say, lang: proposal.lang, actions: [], confirmId });
  }
  // "Mở đèn", 開燈, "turn on the light" said to a speaker whose room is set: that room's lights, never its thermostat
  // or speaker (nlp/speaker-room.ts). A room or light named is read as before.
  const room = speakerRoom(speakerName);
  const inSpeakerRoom = room ? inRoom(spoken, room) : null;
  if (roomOnly === true && !inSpeakerRoom) return res.json({ handled: false, response: reply('not_understood', {}), actions: [] });
  let ruled = await withActivity({ source: 'voice', undo: undoKey, command }, async () => inSpeakerRoom
    ? await runPowerCommand(inSpeakerRoom.text)
    : await runVacuumCommand(spoken) ?? await runPowerCommand(spoken));
  // 開燈 heard as it was said (no `spoken` from the bridge): the answer in its language, 開咗燈。
  if (ruled && !ruled.ask && inSpeakerRoom?.native && !sentSpoken) {
    ruled = { ...inLanguage(ruled, inSpeakerRoom.native), said: { lang: inSpeakerRoom.native.lang } } as typeof ruled;
  }
  if (ruled?.ask) {
    // Turning a thermostat off: the speaker asks first and listens for the yes, on the bridge's
    // quick first hearing too (it sends ask only on its careful second one, but listens for a
    // question on both). A bridge that can't ask is told to use the card.
    recordVoiceCommand(said ?? text.trim(), true, woken);
    if (ask !== true && questions !== true) return res.json({ handled: false, response: 'Turning off a thermostat needs a yes, so use its card on the dashboard.', actions: [] });
    const proposal = thermostatProposal(ruled.ask, language ?? 'en', spoken);
    const confirmId = randomUUID();
    setPending(`voice:${confirmId}`, proposal);
    const say = askText(proposal);
    // handled: understood, so the bridge asks now rather than hearing it again more slowly first.
    return res.json({ handled: true, response: say, say, lang: proposal.lang, actions: [], confirmId });
  }
  // "What's the temperature upstairs?", 主人房幾度: the thermostats, before the weather. What was heard, when
  // the bridge sent its English for a question it read ("what's the weather" for 主人房幾度). An answer in
  // Cantonese, Mandarin or Vietnamese only to a bridge that says HomeHub's words.
  const indoor = ruled ? null : await answerIndoorQuestion(said ?? spoken, undefined, undefined, language);
  const first = ruled ?? (indoor && (!indoor.said || canSay) ? indoor : null) ?? answerStatusQuestion(spoken) ?? await answerAsked(spoken, { ...reading, read: canSay });
  // The weather for what names a room with a thermostat and a number: a setting misread, not said (doubt.ts).
  const handled = doubtfulWeather(said ?? spoken, first) ? null : first;
  if (handled) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    // A command the bridge read in Cantonese, Mandarin or Vietnamese: the rules' answer in that language.
    // A scene named in Cantonese, Mandarin or Vietnamese that the bridge didn't read itself ("run 廚房晚上好"): said
    // as it was named, 搞掂，廚房晚上好。, not the English "Ran Kitchen good evening." read by a Chinese voice.
    const sceneSaid = handled === ruled && language && language !== 'en' && canSay && !readSpoken(sentSpoken) && !inSpeakerRoom ? sceneWordsSaid(spoken) : null;
    const asHeard = handled === ruled && language && canSay
      ? readSpoken(sentSpoken) ?? (sceneSaid ? { action: 'scene' as const, name: sceneSaid } : null)
      : null;
    const inLang = asHeard && language ? sayAsHeard(ruled as Parameters<typeof sayAsHeard>[0], asHeard, language) : null;
    if (inLang && language) return res.json(sayIt(inLang, language));
    const own = (handled as Answered).said;
    if (own && canSay) return res.json(sayIt(handled, own.lang));
    return res.json({ handled: true, ...handled, response: spokenDegrees(handled.response) });
  }

  // With Claude in use, HomeHub asks before doing what it read. Not on a first try the bridge will
  // hear again more carefully. Claude reading nothing to switch leaves it not understood, as before.
  // A question Claude reads is answered, on a first try too: an English one then needn't wait for Whisper.
  // Music or a page the rules didn't read ("唱真的愛你beyond喺廚房" heard out of order): Claude, with only
  // those two tools, at the same time, and done at once as the rules would (nlp.service.ts).
  const wakeWord = typeof wake === 'string' ? wake.trim().slice(0, 40) : '';
  const careful = ask === true && retry !== true;
  const [asked, answer, played] = await Promise.all([
    careful ? askForVoice(spoken, language, wakeWord) : null,
    canSay ? answerMissed(spoken, reading) : null,
    careful && canSay ? musicOrPageForVoice(said ?? spoken, language, wakeWord) : null,
  ]);
  if (played) {
    recordVoiceCommand(said ?? text.trim(), true, woken);
    return res.json({ ...sayIt({ response: played.say, actions: played.actions }, played.lang as VoiceLanguage), ...(played.listen ? { listen: true } : {}) });
  }
  if (asked) {
    if (retry !== true) recordVoiceCommand(text.trim(), false, woken);
    return res.json({ handled: false, response: asked.say, say: asked.say, lang: asked.lang, actions: [],
      ...(asked.confirmId ? { confirmId: asked.confirmId } : {}) });
  }
  if (answer) {
    recordVoiceCommand(text.trim(), true, woken);
    return res.json(sayIt(answer, answer.said!.lang));
  }
  if (retry !== true) recordVoiceCommand(text.trim(), false, woken);
  return res.json({ handled: false, response: reply('not_understood', {}), actions: [] });
});

/** The speaker each question was asked at, so what a yes switches can be undone there. Kept 10 minutes. */
const askers = new Map<string, { key: string; at: number }>();
function rememberAsker(confirmId: string, key: string): void {
  const now = Date.now();
  for (const [k, v] of askers) if (now - v.at > 10 * 60_000) askers.delete(k);
  askers.set(confirmId, { key, at: now });
}
function askerOf(confirmId: string): string | null { return askers.get(confirmId)?.key ?? null; }

/** An answer for the bridge to say as it is, in `lang`. */
function sayIt(answer: { response: string; actions: unknown[] }, lang: VoiceLanguage) {
  const say = spokenAnswer(answer.response, lang);
  return { handled: true, response: say, say, lang, actions: answer.actions };
}

// POST /internal/voice/confirm/:id  { answer: 'yes' | 'no', heard? }: the answer to "Should I turn on …?" after a
// voice command, and the words it was heard as ("yes, for two hours"). Replies with what to say, in the
// question's language; 404 once it isn't asking.
internalRouter.post('/voice/confirm/:id', async (req: Request, res: Response) => {
  const { answer, heard } = (req.body ?? {}) as { answer?: unknown; heard?: unknown };
  if (answer !== 'yes' && answer !== 'no') return res.status(400).json({ error: '`answer` must be yes or no', code: 'VALIDATION_ERROR' });
  const said = typeof heard === 'string' ? heard.slice(0, 200) : undefined;
  const id = String(req.params['id']);
  const asker = askerOf(id);
  const done = await withActivity({ source: 'voice', ...(asker ? { undo: asker, command: randomUUID() } : {}) }, () => answerVoiceAsk(id, answer, said));
  if (!done) return res.status(404).json({ error: 'Not asking', code: 'NOT_FOUND' });
  const ok = answer === 'no' || done.actions.some((a) => (a.result as { success?: boolean } | undefined)?.success);
  res.json({ handled: ok, response: done.response, lang: done.lang, actions: done.actions });
});

// POST /internal/voice/sos  { action: 'raise' | 'cancel', where?, lang?, heard? }
// A call for help heard by a speaker, or "cancel" after one. The bridge says the reply in the
// language it heard, from `state`: raised, already (one is going), cancelled, or nothing (no call
// to cancel, so "cancel" wasn't meant for this).
// Bridges from v0.1.86 to v0.2.7 sent it to /internal/voice/family/sos, which HomeHub didn't
// answer, so their calls for help failed: that address works too, for one left on an old image.
internalRouter.post(['/voice/sos', '/voice/family/sos'], async (req: Request, res: Response) => {
  const { action, where, lang, heard } = (req.body ?? {}) as { action?: unknown; where?: unknown; lang?: unknown; heard?: unknown };
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const language = (VOICE_LANGUAGES as readonly string[]).includes(str(lang) ?? '') ? (lang as VoiceLanguage) : null;
  if (action === 'raise') {
    const r = raiseSos({ via: 'voice', place: str(where), lang: language, heard: str(heard) });
    // reach: how many phones, addresses and numbers can be told. With none, the speaker says to phone for help.
    return res.json({ state: r.state, id: r.alert.id, who: r.alert.who, ackedBy: r.alert.ackedBy, reach: sosReach() });
  }
  if (action === 'cancel') {
    const open = openSos();
    if (!open) return res.json({ state: 'nothing' });
    const a = await cancelSos(open.id, open.who);
    return res.json({ state: 'cancelled', id: a.id, who: a.who, ackedBy: a.ackedBy });
  }
  res.status(400).json({ error: '`action` must be raise or cancel', code: 'VALIDATION_ERROR' });
});

// POST /internal/devices/:id/execute  { state: boolean, label?, stayOnMinutes?, rooms?, play? }
// Called by the scheduler when a scheduled action fires. stayOnMinutes, on a
// Turn ON schedule, sets the device's timer to turn it off again. A robot vacuum's
// Turn ON is a clean: of `rooms` (room keys), or with none the whole house. A Sonos's
// Turn ON (Play) with `play` starts that favorite or Sonos playlist.
internalRouter.post('/devices/:id/execute', async (req: Request, res: Response) => {
  const db = getDb();
  const device = db.prepare('SELECT id, alias, ip, driver_type, driver_config FROM devices WHERE id = ?')
    .get(req.params.id) as DeviceRow | undefined;

  if (!device) {
    return res.status(404).json({ error: 'Device not found', code: 'DEVICE_NOT_FOUND' });
  }

  const { state, label, stayOnMinutes, rooms, play } = req.body as { state: boolean; label?: unknown; stayOnMinutes?: unknown; rooms?: unknown; play?: unknown };
  if (typeof state !== 'boolean') {
    return res.status(400).json({ error: '`state` must be a boolean', code: 'VALIDATION_ERROR' });
  }

  if (automationsPaused()) {
    logger.info({ deviceId: device.id, alias: device.alias }, 'Scheduled action skipped — automations paused');
    return res.json({ alias: device.alias, state, skipped: true, paused: true });
  }

  // Skip if there is an active manual override for this device
  const override = db.prepare(
    "SELECT override_state FROM devices WHERE id = ? AND override_until > datetime('now')"
  ).get(device.id) as { override_state: number } | undefined;

  if (override !== undefined) {
    logger.info({ deviceId: device.id, alias: device.alias }, 'Scheduled action skipped — active override');
    return res.json({ alias: device.alias, state, skipped: true });
  }

  if (device.driver_type === 'roomba' && state) return runScheduledClean(device, label, rooms, res);

  try {
    // A Sonos Play schedule may start a chosen favorite instead of carrying on.
    const chosen = device.driver_type === 'sonos' && state ? playChoiceOf(typeof play === 'string' ? play : play ? JSON.stringify(play) : null) : null;
    const configJson = configWithPlay(device.driver_config, chosen);
    const config = configJson ? JSON.parse(configJson) : undefined;
    await getDriver(device.driver_type ?? 'kasa').setPower(device.ip, state, config);
    withActivity({ source: 'schedule', detail: typeof label === 'string' ? label : null }, () => noteState(device.id, state));
    const name = typeof label === 'string' && label ? label : 'Schedule';
    const stayOn = state && typeof stayOnMinutes === 'number' && Number.isInteger(stayOnMinutes)
      && stayOnMinutes >= 1 && stayOnMinutes <= MAX_STAY_ON_MINUTES ? stayOnMinutes : null;
    if (state) {
      db.prepare("UPDATE devices SET turned_on_at = datetime('now') WHERE id = ?").run(device.id);
      if (stayOn) setScheduleTimer(device.id, stayOn, name);
    } else {
      db.prepare('UPDATE devices SET turned_on_at = NULL WHERE id = ?').run(device.id);
      // Off already: a timer left from a "Turn off after" has nothing left to do.
      cancelPowerTimer(device.id);
    }
    emitDeviceState(device.id, device.alias, state, getCachedState(device.id)?.wattage ?? null);
    logger.info({ deviceId: device.id, alias: device.alias, state, ...(stayOn ? { stayOnMinutes: stayOn } : {}) }, 'Scheduled action executed');
    res.json({ alias: device.alias, state, ...(stayOn ? { stayOnMinutes: stayOn } : {}) });
  } catch (err) {
    logger.error(err, 'Scheduled execute failed');
    res.status(503).json({ error: 'Device unreachable', code: 'DEVICE_UNREACHABLE' });
  }
});

// POST /internal/scenes/:id/run  { label? }
// Called by the scheduler when a schedule that runs a scene fires. The scene runs as the voice
// speaker would run it, with nobody there: protected devices and held devices are left alone, and
// the alarm is never armed. Nothing runs while automations are paused.
internalRouter.post('/scenes/:id/run', async (req: Request, res: Response) => {
  const label = typeof req.body?.label === 'string' && req.body.label ? req.body.label : null;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });
  if (automationsPaused()) {
    logger.info({ sceneId: id, schedule: label }, 'Scheduled scene skipped — automations paused');
    return res.json({ skipped: true, paused: true });
  }
  try {
    const done = await withActivity({ source: 'schedule', detail: label }, () => runScheduledScene(id));
    if (!done) return res.status(404).json({ error: 'Scene not found', code: 'NOT_FOUND' });
    const failed = done.actions.filter((a) => a.result && 'error' in (a.result as object)).length;
    logger.info({ sceneId: id, scene: done.scene, schedule: label, switched: done.actions.length - failed, failed, said: done.response }, 'Scheduled scene run');
    res.json({ scene: done.scene, response: done.response, failed });
  } catch (err) {
    logger.error({ err, sceneId: id }, 'Scheduled scene failed');
    res.status(500).json({ error: 'The scene couldn’t run', code: 'SCENE_FAILED' });
  }
});

/**
 * A robot vacuum's Clean schedule, started the way the dashboard and voice start one: a job it holds
 * paused is ended first, and HomeHub waits to see it set off. A robot already out on a job keeps it.
 * If it doesn't start, admins are told, since nobody is there to see it.
 */
async function runScheduledClean(device: DeviceRow, label: unknown, rooms: unknown, res: Response): Promise<void> {
  const name = typeof label === 'string' && label ? label : 'Schedule';
  try {
    const done = await withActivity({ source: 'schedule', detail: typeof label === 'string' ? label : null }, () => scheduledClean(device.id, rooms));
    if ('skipped' in done) {
      logger.info({ deviceId: device.id, alias: device.alias, schedule: name }, 'Scheduled clean skipped — the robot is already on a job');
      res.json({ alias: device.alias, state: true, skipped: true, busy: true });
      return;
    }
    logger.info({ deviceId: device.id, alias: device.alias, rooms: done.names.length ? done.names : 'whole house', ...(done.missing ? { missing: done.missing } : {}) }, 'Scheduled clean started');
    res.json({ alias: device.alias, state: true, rooms: done.names, ...(done.missing ? { missing: done.missing } : {}) });
  } catch (err) {
    const why = err instanceof RoomError ? err.message : 'HomeHub couldn’t reach it.';
    logger.warn({ deviceId: device.id, alias: device.alias, schedule: name, reason: (err as Error).message }, 'Scheduled clean failed');
    const admins = (getDb().prepare("SELECT id FROM users WHERE role = 'admin'").all() as { id: number }[]).map((u) => u.id);
    sendPushToUsers(admins, `${device.alias} didn’t start “${name}”`, why, { url: '/schedules', deviceId: device.id });
    res.status(503).json({ error: why, code: err instanceof RoomError ? 'VACUUM_DID_NOT_START' : 'DEVICE_UNREACHABLE' });
  }
}

// ── AuraFlow sensor ingestion ──────────────────────────────────────────────

// Per-sensor rate limit: at most RATE_MAX requests per RATE_WINDOW_MS (fix E).
const RATE_MAX        = 10;
const RATE_WINDOW_MS  = 1_000;
const rateBuckets = new Map<string, number[]>();

function rateLimited(sensorKey: string, now: number): boolean {
  const arr = rateBuckets.get(sensorKey) ?? [];
  const cutoff = now - RATE_WINDOW_MS;
  const fresh = arr.filter((t) => t > cutoff);
  fresh.push(now);
  rateBuckets.set(sensorKey, fresh);
  return fresh.length > RATE_MAX;
}

interface FlowReadingPayload {
  sensorId:        string;
  rateM3h:         number;
  totalM3?:        number | null;
  signalQuality?:  number | null;
  tOffsetMs?:      number;
  rssi?:           number | null;
  uptimeSec?:      number | null;
  firmwareVersion?: string | null;
  mac?:            string | null;
  bootReason?:     string | null;
  /** Sent by firmware ≥ 0.1.1-c. False means the Modbus read of the meter
   *  failed (meter not yet wired, RS485 fault, etc.). When false the server
   *  treats this POST as a diagnostic-only heartbeat: refresh sensor
   *  diagnostics + last_ip, but skip the flow_readings INSERT and the leak
   *  engine. Older firmware omits the field; absent → treated as `true` to
   *  preserve historical behaviour. */
  meterReachable?: boolean;
}

/**
 * A reading from an AuraFlow board. A board with its own key posts to /sensors/flow/readings with X-Sensor-Key
 * (sensors/sensor-key.ts); /internal/sensors/flow/readings, with HomeHub's internal key, is only for a board not yet
 * given one, and is refused for a sensor that has one, so a board moved to its key can't be impersonated the old way.
 */
const flowReading = (via: 'sensor-key' | 'internal') => (req: Request, res: Response) => {
  const body = req.body as Partial<FlowReadingPayload>;

  if (!body || typeof body.sensorId !== 'string' || typeof body.rateM3h !== 'number'
      || !Number.isFinite(body.rateM3h) || body.rateM3h < 0) {
    return res.status(400).json({ error: '`sensorId` and non-negative numeric `rateM3h` are required', code: 'VALIDATION_ERROR' });
  }

  const now = Date.now();
  const sensor = getSensorByKey(body.sensorId);
  if (via === 'sensor-key') {
    // The same answer for a sensor that isn't there as for a wrong key: which sensor ids exist isn't told. Checked
    // before the rate limit, so someone without the key can't use up a sensor's allowance and hold back its readings.
    if (!sensor || !sensorKeyMatches(req.headers['x-sensor-key'], sensor.device_key)) {
      return res.status(401).json({ error: 'Invalid sensor key', code: 'UNAUTHORIZED' });
    }
  }
  if (rateLimited(body.sensorId, now)) {
    return res.status(429).json({ error: 'Rate limit exceeded for sensor', code: 'RATE_LIMITED' });
  }
  if (!sensor) {
    return res.status(404).json({ error: 'Sensor not registered. Create it via POST /api/sensors first.', code: 'SENSOR_NOT_FOUND' });
  }
  if (via === 'internal' && sensor.device_key) {
    return res.status(403).json({ error: 'This sensor has its own key: post to /sensors/flow/readings with X-Sensor-Key', code: 'SENSOR_KEY_REQUIRED' });
  }

  // MAC pinning (fix F)
  if (body.mac) {
    if (!sensor.first_seen_mac) {
      getDb().prepare('UPDATE sensors SET first_seen_mac = ? WHERE id = ?').run(body.mac, sensor.id);
      sensor.first_seen_mac = body.mac;
    } else if (sensor.first_seen_mac !== body.mac) {
      logger.warn(
        { sensorKey: body.sensorId, expected: sensor.first_seen_mac, got: body.mac },
        'Sensor MAC mismatch — rejecting reading',
      );
      return res.status(409).json({ error: 'Sensor MAC mismatch', code: 'MAC_MISMATCH' });
    }
  }

  const tOffsetMs = Math.max(0, Math.floor(body.tOffsetMs ?? 0));
  const recordedAt = new Date(now - tOffsetMs);

  // Default to true when the field is missing — keeps older firmware
  // (no meterReachable in payload) behaving exactly as before.
  const meterReachable = body.meterReachable !== false;

  // Diagnostic-only heartbeat path: skip the flow_readings INSERT and
  // the leak engine. Still refresh diagnostics so the dashboard sees
  // the device is alive, OTA dispatch knows the IP, and stale-check
  // doesn't trip. We also DON'T emit the sensor-reading socket event
  // (a heartbeat is not a reading), but the sensors-list will pick up
  // the new last_seen on its next polling cycle.
  const wasStale = !!sensor.stale_since;
  const sourceIp = stripIpv6Mapped(req.ip);

  if (!meterReachable) {
    getDb().prepare(`
      UPDATE sensors
         SET last_seen_at         = ?,
             stale_since          = NULL,
             last_rssi            = COALESCE(?, last_rssi),
             last_uptime_sec      = COALESCE(?, last_uptime_sec),
             firmware_version     = COALESCE(?, firmware_version),
             last_ip              = COALESCE(?, last_ip),
             last_meter_reachable = 0
       WHERE id = ?
    `).run(
      recordedAt.toISOString().replace('T', ' ').replace('Z', ''),
      body.rssi ?? null,
      body.uptimeSec ?? null,
      body.firmwareVersion ?? null,
      sourceIp,
      sensor.id,
    );
    if (wasStale) notifyStaleRecovery(sensor.id, sensor.alias);
    logger.debug({ sensorKey: body.sensorId, ip: sourceIp }, 'Diagnostic heartbeat (meter unreachable)');

    // Honour the same response shape so the firmware applies cadence as usual.
    const cfg = resolveFlowConfig(parseSensorConfig(sensor.config));
    const stored: Partial<FlowReadingPollConfig> = sensor.config ? safeJson(sensor.config) : {};
    return res.json({
      pollIntervalMs:        stored.idlePollIntervalMs ?? 30000,
      flowingPollIntervalMs: stored.flowingPollIntervalMs ?? 5000,
      idlePollIntervalMs:    stored.idlePollIntervalMs   ?? 30000,
      configVersion:         stored.version              ?? 1,
    });
  }

  const reading: FlowReading = {
    rate:          body.rateM3h,
    totalM3:       body.totalM3 ?? null,
    signalQuality: body.signalQuality ?? null,
    recordedAt,
  };

  const result = ingestReading(sensor, reading, tOffsetMs);

  // Update diagnostics columns on every successful ingest. Clearing
  // stale_since here is the recovery half of the stale-detection state
  // machine — see sensors/stale-check.ts.
  // last_ip is captured here so an admin clicking "Update firmware" on the
  // dashboard can dispatch to the device without requiring static IP.
  getDb().prepare(`
    UPDATE sensors
       SET last_seen_at         = ?,
           stale_since          = NULL,
           last_rssi            = COALESCE(?, last_rssi),
           last_uptime_sec      = COALESCE(?, last_uptime_sec),
           last_signal_quality  = COALESCE(?, last_signal_quality),
           firmware_version     = COALESCE(?, firmware_version),
           last_ip              = COALESCE(?, last_ip),
           last_meter_reachable = 1
     WHERE id = ?
  `).run(
    recordedAt.toISOString().replace('T', ' ').replace('Z', ''),
    body.rssi ?? null,
    body.uptimeSec ?? null,
    body.signalQuality ?? null,
    body.firmwareVersion ?? null,
    sourceIp,
    sensor.id,
  );
  if (wasStale) {
    notifyStaleRecovery(sensor.id, sensor.alias);
  }

  // Real-time updates for the dashboard.
  if (!result.decision.rejectedSignal) {
    emitSensorReading(
      sensor.id, sensor.sensor_id, body.rateM3h, body.totalM3 ?? null,
      recordedAt.toISOString(),
    );
  }
  if (result.levelChanged && result.eventId !== null) {
    emitSensorAlert(sensor.id, sensor.sensor_id, result.eventId, result.level, body.rateM3h);
    logger.info(
      { sensorKey: sensor.sensor_id, eventId: result.eventId, level: result.level },
      'Flow alert level transition',
    );
    // Fire-and-forget: don't block the ESP32's response on notification dispatch.
    if (result.level >= 1) {
      notify({
        level:        result.level,
        eventId:      result.eventId,
        sensorRowId:  sensor.id,
        sensorKey:    sensor.sensor_id,
        sensorAlias:  sensor.alias,
        rateM3h:      body.rateM3h,
        snoozedUntil: sensor.snoozed_until,
      });
    }

    // Auto-shutoff: idempotent, only fires once per event when level reaches 3.
    if (result.level >= 3) {
      maybeFireShutoff(result.eventId, realInvoker, realNotifier).catch((err) => {
        logger.error(err, 'Auto-shutoff threw');
      });
    }
  }
  if (result.opened) {
    logger.info({ sensorKey: sensor.sensor_id, eventId: result.eventId }, 'Flow event opened');
  }
  if (result.closed) {
    logger.info({ sensorKey: sensor.sensor_id, eventId: result.eventId }, 'Flow event closed');
  }

  // Server-pushed adaptive poll config — see firmware.md.
  const cfg = resolveFlowConfig(parseSensorConfig(sensor.config));
  const isFlowing = body.rateM3h > cfg.flowingThresholdM3h;
  const stored: Partial<FlowReadingPollConfig> = sensor.config ? safeJson(sensor.config) : {};

  res.json({
    pollIntervalMs:        isFlowing
      ? (stored.flowingPollIntervalMs ?? 5000)
      : (stored.idlePollIntervalMs   ?? 30000),
    flowingPollIntervalMs: stored.flowingPollIntervalMs ?? 5000,
    idlePollIntervalMs:    stored.idlePollIntervalMs   ?? 30000,
    configVersion:         stored.version              ?? 1,
  });
};

// POST /internal/sensors/flow/readings — a board not yet given its own key.
internalRouter.post('/sensors/flow/readings', flowReading('internal'));

/** Mounted at /sensors, before /api and without HomeHub's internal key: a board's readings, with its own key. */
export const sensorReadingsRouter = Router();
// POST /sensors/flow/readings
sensorReadingsRouter.post('/flow/readings', flowReading('sensor-key'));

interface FlowReadingPollConfig {
  flowingPollIntervalMs?: number;
  idlePollIntervalMs?:    number;
  version?:               number;
}

function safeJson<T>(s: string): Partial<T> {
  try { return JSON.parse(s) as Partial<T>; } catch { return {}; }
}
