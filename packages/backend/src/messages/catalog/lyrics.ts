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
} as const satisfies Record<string, Entry>;
