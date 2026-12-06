/** The lyrics of what's playing, shown in Chat (nlp/lyrics-question.ts) and on the Music page. */
import type { Entry } from './entry';

export const lyricsArea = {
  'lyrics.header': {
    en: '{title}{artist? by {artist}}, on {where}:', yue: '{where}播緊{title}{artist?（{artist}）}：', zh: '{where}正在播放{title}{artist?（{artist}）}：',
    vi: '{title}{artist? của {artist}}, đang phát trên {where}:', params: ['title', 'artist', 'where'],
  },
  'lyrics.source': { en: 'Lyrics from LRCLIB.', yue: '歌詞來自LRCLIB。', zh: '歌词来自LRCLIB。', vi: 'Lời bài hát từ LRCLIB.' },
  'lyrics.nothing_playing': {
    en: 'Nothing is playing right now, so there are no lyrics to show.', yue: '而家冇播緊歌，所以冇歌詞睇。',
    zh: '现在没有在播放歌曲，所以没有歌词可看。', vi: 'Hiện không có bài nào đang phát, nên không có lời bài hát.',
  },
  'lyrics.not_found': {
    en: 'I couldn’t find the lyrics of {title}.', yue: '搵唔到「{title}」嘅歌詞。', zh: '找不到“{title}”的歌词。', vi: 'Không tìm thấy lời bài hát {title}.',
    params: ['title'], note: 'LRCLIB doesn\'t have the song: it\'s never guessed',
  },
  'lyrics.instrumental': {
    en: '{title} has no words: it’s instrumental.', yue: '「{title}」係純音樂，冇歌詞。', zh: '“{title}”是纯音乐，没有歌词。', vi: '{title} là nhạc không lời.',
    params: ['title'],
  },
  'lyrics.unreachable': {
    en: 'The lyrics service isn’t answering right now. Try again in a moment.', yue: '歌詞服務而家冇回應，等陣再試吓。',
    zh: '歌词服务现在没有响应，请稍后再试。', vi: 'Dịch vụ lời bài hát hiện không trả lời. Hãy thử lại sau.',
  },
  'lyrics.explain.no_claude': {
    en: 'Explaining a line needs Claude. An admin can add the household’s Anthropic key in Settings → AI for Chat and voice.',
    yue: '解釋歌詞要用Claude。管理員可以喺「Settings → AI for Chat and voice」加入屋企嘅Anthropic密鑰。',
    zh: '解释歌词需要Claude。管理员可以在“Settings → AI for Chat and voice”中添加家里的Anthropic密钥。',
    vi: 'Cần Claude để giải thích lời bài hát. Quản trị viên có thể thêm khóa Anthropic của gia đình trong Settings → AI for Chat and voice.',
    note: 'The lyrics card: a line is tapped but no Claude key is saved',
  },
  'lyrics.explain.over_limit': {
    en: 'This month’s Claude limit is used up, so lines can’t be explained until next month.',
    yue: '今個月嘅Claude用量上限已經用晒，下個月先可以再解釋歌詞。',
    zh: '本月的Claude用量上限已经用完，下个月才能再解释歌词。',
    vi: 'Đã dùng hết hạn mức Claude của tháng này, nên không thể giải thích lời bài hát cho đến tháng sau.',
  },
  'lyrics.explain.too_many': {
    en: 'That’s a lot of lines explained this hour. Try again a little later.',
    yue: '呢個鐘頭已經解釋咗好多句，遲啲再試吓。',
    zh: '这一小时已经解释了很多句，请稍后再试。',
    vi: 'Giờ này đã giải thích rất nhiều câu. Hãy thử lại sau một lúc.',
    note: 'Each person may have a set number of new lines explained by Claude an hour, so the household key can’t be run up',
  },
  'lyrics.explain.song_changed': {
    en: 'The song has changed. Tap a line of the new one.',
    yue: '已經轉咗歌，揀新歌嘅一句再試吓。',
    zh: '歌曲已经换了，请点新歌的一句。',
    vi: 'Bài hát đã đổi. Hãy chạm vào một câu của bài mới.',
  },
  'lyrics.explain.failed': {
    en: 'Claude couldn’t explain that line just now. Try again in a moment.',
    yue: 'Claude暫時解釋唔到呢句，等陣再試吓。',
    zh: 'Claude暂时无法解释这一句，请稍后再试。',
    vi: 'Claude chưa giải thích được câu này. Hãy thử lại sau.',
  },
  'lyrics.replay.not_phone': {
    en: 'A line can be played again when your Spotify is playing on your phone. Speakers in the house aren’t changed.',
    yue: '你嘅Spotify喺手機播緊歌先可以重播一句。屋企嘅喇叭唔會受影響。',
    zh: '你的Spotify在手机上播放时才能重播一句。家里的音箱不会受影响。',
    vi: 'Chỉ phát lại một câu được khi Spotify của bạn đang phát trên điện thoại. Loa trong nhà không bị thay đổi.',
    note: 'The lyrics card’s play-again button: only the person’s own phone, never a house speaker',
  },
  'lyrics.replay.failed': {
    en: 'Spotify didn’t play that line again. Try again in a moment.',
    yue: 'Spotify重播唔到呢句，等陣再試吓。',
    zh: 'Spotify没能重播这一句，请稍后再试。',
    vi: 'Spotify chưa phát lại được câu này. Hãy thử lại sau.',
  },
} as const satisfies Record<string, Entry>;
