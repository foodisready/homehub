/**
 * What a voice speaker says on its own, when HomeHub isn't asked or can't answer (the voice bridge,
 * packages/voice-bridge). The bridge has a copy built from these (homehub_voice/messages.json, made by
 * scripts/build-voice-messages.js) and gets them again with its settings, so edits reach it.
 */
import type { Entry } from './entry';

export const voice = {
  'voice.not_understood': { en: 'Sorry, I didn\'t catch that.', yue: '唔好意思，我聽唔明。', zh: '抱歉，我没听懂。', vi: 'Xin lỗi, tôi không hiểu.' },
  'voice.nothing_heard': { en: 'Sorry, I didn\'t hear anything.', yue: '唔好意思，我聽唔到。', zh: '抱歉，我没听到。', vi: 'Xin lỗi, tôi không nghe thấy gì.' },
  'voice.no_homehub': { en: 'I can\'t reach HomeHub right now.', yue: '而家連唔到HomeHub。', zh: '现在连不上HomeHub。', vi: 'Hiện không kết nối được với HomeHub.' },
  'voice.ask_on_off': {
    en: 'On or off: {name}?', yue: '你想開定熄{name}？', zh: '你要打开还是关掉{name}？', vi: 'Bật hay tắt {name}?', params: ['name'],
    note: 'A device\'s name heard alone, when HomeHub can\'t guess which is meant',
  },
  'voice.which': {
    en: 'Which {name}?', yue: '邊個{name}？', zh: '哪个{name}？', vi: '{verb:cap} {name} nào?', params: ['name', 'verb'],
    note: '"Bật đèn": the light\'s name was lost. {name}: the word said ("đèn"); {verb}: as said',
  },
  'voice.short.on': { en: 'OK, on.', yue: '好，開咗。', zh: '好的，已打开。', vi: 'Được, đã bật.', note: 'Said first while a slow voice makes the full reply' },
  'voice.short.off': { en: 'OK, off.', yue: '好，熄咗。', zh: '好的，已关掉。', vi: 'Được, đã tắt.' },
  'voice.short.scene': { en: 'Done.', yue: '搞掂。', zh: '好的。', vi: 'Xong.' },
  'voice.one_moment': {
    en: 'One moment.', yue: '等一等。', zh: '请稍等。', vi: 'Chờ một chút.',
    note: 'Said at once while a slow voice makes a reply said for the first time (a door\'s answer), which follows it',
  },
  'voice.question_gone': {
    en: 'That question has timed out. Please say it again.', yue: '嗰個問題已經過咗時，請再講一次。',
    zh: '那个问题已经过时了，请再说一次。', vi: 'Câu hỏi đó đã hết hạn, vui lòng nói lại.',
  },

  // A call for help (the bridge's sos.py). {by}: who knows, in sos.on_it (family.ts).
  'sos.raised': {
    en: 'I\'ve told the family. If you\'re OK, say cancel.', yue: '我已經話咗俾屋企人知。冇事嘅話，講「取消」。',
    zh: '我已经通知家人了。没事的话，说“取消”。', vi: 'Tôi đã báo cho gia đình rồi. Nếu không sao, hãy nói “tôi không sao”.',
  },
  'sos.nobody': {
    en: 'I couldn\'t reach anyone. Please phone for help.', yue: '我搵唔到人通知，請打電話求助。',
    zh: '我找不到人通知，请打电话求助。', vi: 'Tôi không báo được cho ai. Hãy gọi điện nhờ giúp đỡ.',
    safety: true,
  },
  'sos.already': {
    en: 'The family knows, and someone is coming.', yue: '屋企人已經知道，正在搵人嚟幫你。',
    zh: '家人已经知道了，正在找人来帮你。', vi: 'Gia đình đã biết rồi, đang tìm người đến giúp.',
  },
  'sos.cancelled': {
    en: 'OK, cancelled. I\'ll tell the family you\'re OK.', yue: '好，已經取消，我話返俾屋企人知你冇事。',
    zh: '好的，已经取消，我会告诉家人你没事。', vi: 'Được rồi, đã hủy. Tôi sẽ báo cho gia đình là bạn không sao.',
  },
  'sos.no_homehub': {
    en: 'HomeHub isn\'t answering. Please phone for help.', yue: 'HomeHub冇回應，請打電話求助。',
    zh: 'HomeHub没有回应，请打电话求助。', vi: 'HomeHub không trả lời. Hãy gọi điện nhờ giúp đỡ.',
    safety: true,
  },

  // Answering a reminder's or a check-in's question (the bridge's ask.py).
  'reminder.answer.yes': { en: 'OK, noted.', yue: '好，記低咗。', zh: '好的，记下了。', vi: 'Được rồi, tôi ghi lại rồi.' },
  'reminder.answer.no': { en: 'OK, I\'ll ask again in 10 minutes.', yue: '好，我十分鐘之後再問你。', zh: '好的，我十分钟后再问你。', vi: 'Được rồi, mười phút nữa tôi hỏi lại.' },
  'checkin.answer.yes': { en: 'Good, thank you.', yue: '好，多謝你。', zh: '好的，谢谢你。', vi: 'Được rồi, cảm ơn.' },
  'checkin.answer.no': { en: 'I\'m telling the family now.', yue: '我而家通知屋企人。', zh: '我现在通知家人。', vi: 'Tôi báo cho gia đình ngay bây giờ.' },
  // A tai chi time's "shall we?": a yes, and the routine starts straight after.
  'movement.answer.yes': { en: 'Great, let\'s begin.', yue: '好，我哋開始。', zh: '好，我们开始。', vi: 'Hay quá, mình bắt đầu nhé.' },
  'movement.answer.no': { en: 'OK, another time.', yue: '好，下次先。', zh: '好的，下次吧。', vi: 'Được rồi, để lần khác nhé.' },
} as const satisfies Record<string, Entry>;
