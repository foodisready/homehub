/** Music on the Sonos speakers: what's playing, the controls, and why something couldn't play (nlp/music.ts). */
import type { Entry } from './entry';

export const music = {
  // How a song, album or playlist is named: quoted as each language quotes a title.
  'music.title.track': { en: '{title}', yue: '「{title}」', zh: '“{title}”', vi: 'bài {title}', params: ['title'] },
  'music.title.album': { en: 'the album {title}', yue: '專輯「{title}」', zh: '专辑“{title}”', vi: 'album {title}', params: ['title'] },
  'music.title.playlist': { en: 'the playlist {title}', yue: '歌單「{title}」', zh: '歌单“{title}”', vi: 'playlist {title}', params: ['title'] },
  'music.title.favorite': { en: '{title}', yue: '「{title}」', zh: '“{title}”', vi: '{title}', params: ['title'], note: 'A Sonos favorite' },
  'music.by': { en: '{title} by {artist}', yue: '{artist}嘅{title}', zh: '{artist}的{title}', vi: '{title} của {artist}', params: ['title', 'artist'] },

  'music.playing': {
    en: 'Playing {what} on {room}.', yue: '喺 {room} 播緊{what}。', zh: '正在 {room} 播放{what}。', vi: 'Đang phát {what} trên {room}.',
    params: ['what', 'room'],
  },
  'music.which.aloud': {
    en: 'Which room’s speaker? For example, the kitchen.', yue: '邊間房嘅喇叭？例如廚房。', zh: '哪个房间的音箱？比如厨房。', vi: 'Loa ở phòng nào? Ví dụ phòng bếp.',
    note: 'Not "say the room" (講個房間): the answer came back 講廚房 (2026-12-02)',
  },
  'music.which': {
    en: 'Which speaker? Say it with the room, such as “play it in the kitchen”: {rooms:comma}.',
    yue: '邊個喇叭？講埋房間，例如「喺廚房播」：{rooms:list}。',
    zh: '哪个音箱？说上房间，比如“在厨房播放”：{rooms:list}。',
    vi: 'Loa nào? Nói kèm phòng, ví dụ “phát ở phòng bếp”: {rooms:list}.',
    params: ['rooms'],
  },
  'music.protected': {
    en: '{name} is protected, so it can only be changed from its card.', yue: '{name} 受保護，淨係可以喺佢張卡度改。',
    zh: '{name} 受保护，只能在它的卡片上更改。', vi: '{name} được bảo vệ, chỉ đổi được trên thẻ của nó.',
    params: ['name'],
  },
  'music.no_room': {
    en: 'There’s no Sonos speaker for “{room}”.', yue: '「{room}」冇 Sonos 喇叭。', zh: '“{room}”没有 Sonos 音箱。', vi: 'Không có loa Sonos nào cho “{room}”.',
    params: ['room'],
  },
  'music.none': {
    en: 'There are no Sonos speakers in HomeHub yet.', yue: 'HomeHub 仲未有 Sonos 喇叭。', zh: 'HomeHub 还没有 Sonos 音箱。', vi: 'HomeHub chưa có loa Sonos nào.',
  },
  'music.not_found': {
    en: 'I couldn’t find “{what}” in your Sonos Favorites or on Spotify.', yue: '喺 Sonos 最愛同 Spotify 都搵唔到「{what}」。',
    zh: '在 Sonos 收藏和 Spotify 里都没找到“{what}”。', vi: 'Không tìm thấy “{what}” trong Sonos Favorites hay trên Spotify.',
    params: ['what'],
  },
  'music.no_spotify': {
    en: '“{what}” isn’t in your Sonos Favorites. To find songs, albums and playlists by name, connect Spotify in Settings → Spotify.',
    yue: '「{what}」唔喺 Sonos 最愛入面。想用名搵歌、專輯同歌單，喺「設定 → Spotify」連接 Spotify。',
    zh: '“{what}”不在 Sonos 收藏里。要按名字找歌曲、专辑和歌单，请在“设置 → Spotify”连接 Spotify。',
    vi: '“{what}” không có trong Sonos Favorites. Để tìm bài hát, album và playlist theo tên, hãy kết nối Spotify trong Cài đặt → Spotify.',
    params: ['what'],
  },
  'music.failed': {
    en: '{why}', yue: '播唔到：{why}', zh: '没能播放：{why}', vi: 'Không phát được: {why}',
    params: ['why'], note: '{why}: the speaker\'s or HomeHub\'s own words, in English',
  },
  'music.done.resume': { en: 'Playing on {room}.', yue: '{room} 繼續播。', zh: '{room} 继续播放。', vi: 'Tiếp tục phát trên {room}.', params: ['room'] },
  'music.done.pause': { en: 'Paused {room}.', yue: '{room} 暫停咗。', zh: '{room} 已暂停。', vi: 'Đã tạm dừng {room}.', params: ['room'] },
  'music.done.next': { en: 'Next song on {room}.', yue: '{room} 播下一首。', zh: '{room} 播放下一首。', vi: 'Bài tiếp theo trên {room}.', params: ['room'] },
  'music.done.restart': { en: 'Starting the song again on {room}.', yue: '{room} 由頭再播。', zh: '{room} 从头播放。', vi: 'Phát lại từ đầu trên {room}.', params: ['room'] },
  'music.done.previous': { en: 'Previous song on {room}.', yue: '{room} 播返上一首。', zh: '{room} 播放上一首。', vi: 'Bài trước trên {room}.', params: ['room'] },
  'music.done.louder': { en: 'Louder on {room}.', yue: '{room} 大聲咗。', zh: '{room} 调大了。', vi: 'Đã vặn to {room}.', params: ['room'] },
  'music.done.quieter': { en: 'Quieter on {room}.', yue: '{room} 細聲咗。', zh: '{room} 调小了。', vi: 'Đã vặn nhỏ {room}.', params: ['room'] },
  'music.done.volume': { en: '{room} volume {level}.', yue: '{room} 音量 {level}。', zh: '{room} 音量 {level}。', vi: 'Âm lượng {room}: {level}.', params: ['room', 'level'] },
  'music.cant_restart': {
    en: 'What’s playing can’t start over: a radio station, say.', yue: '而家播緊嘅嘢唔可以由頭播，例如電台。',
    zh: '现在播放的内容不能从头播放，比如电台。', vi: 'Nội dung đang phát không thể phát lại từ đầu, ví dụ đài radio.',
  },
  'music.cant_skip': {
    en: 'What’s playing can’t skip.', yue: '而家播緊嘅嘢唔可以跳。', zh: '现在播放的内容不能跳过。', vi: 'Nội dung đang phát không thể chuyển bài.',
  },
  'music.last_song': {
    en: 'That’s the last song in the queue: there’s no next one.', yue: '呢首已經係最後一首，冇下一首喇。',
    zh: '这已经是最后一首，没有下一首了。', vi: 'Đây là bài cuối trong danh sách, không còn bài tiếp theo.',
  },
  'music.first_song': {
    en: 'That’s the first song in the queue: there’s none before it.', yue: '呢首已經係第一首，冇上一首喇。',
    zh: '这已经是第一首，没有上一首了。', vi: 'Đây là bài đầu tiên trong danh sách, không có bài trước.',
  },
  'music.nothing': {
    en: 'There’s nothing to play on it yet: ask for a song, album or playlist.', yue: '佢仲未有嘢播：講首歌、專輯或者歌單。',
    zh: '它还没有可播放的内容：说一首歌、专辑或歌单。', vi: 'Chưa có gì để phát: hãy nói tên bài hát, album hoặc playlist.',
  },
} as const satisfies Record<string, Entry>;
