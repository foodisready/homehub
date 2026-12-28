/** The robot vacuum: cleaning rooms, what it's doing, and the rooms it knows (nlp/vacuum-rooms.ts, nlp/vacuum-question.ts). */
import type { Entry } from './entry';

export const vacuum = {
  'vacuum.name': { en: '{robot}', yue: '掃地機', zh: '扫地机', vi: 'Robot hút bụi', params: ['robot'], note: 'The robot as named in an answer: its own name in English' },

  // Starting rooms by voice and in Chat.
  'vacuum.cleaning_rooms': { en: 'Cleaning the {rooms}.', yue: '而家去掃{rooms}。', zh: '正在打扫{rooms}。', vi: 'Đang hút bụi {rooms}.', params: ['rooms'] },
  'vacuum.whole_house_start': { en: 'Starting {robot} on the whole house.', yue: '而家掃成間屋。', zh: '正在打扫整个家。', vi: 'Đang hút bụi cả nhà.', params: ['robot'] },
  'vacuum.busy': {
    en: '{robot} is already cleaning. Send it home first, then start the rooms.', yue: '掃地機而家做緊嘢，叫佢返去先，再叫佢掃。',
    zh: '扫地机正在打扫，请先让它回去充电，再开始。', vi: 'Robot đang hút bụi. Cho nó về sạc trước rồi bắt đầu lại.', params: ['robot'],
  },
  'vacuum.did_not_start': {
    en: "{robot} didn't start. Check it in the iRobot app.", yue: '掃地機冇郁，請喺 iRobot app 睇下。', zh: '扫地机没有启动，请在 iRobot 应用里查看。',
    vi: 'Robot hút bụi không chạy. Hãy xem trong ứng dụng iRobot.', params: ['robot'],
  },
  'vacuum.unreachable': { en: "I couldn't reach {robot}.", yue: '連唔到掃地機。', zh: '连不上扫地机。', vi: 'Không kết nối được với robot hút bụi.', params: ['robot'] },
  'vacuum.protected': {
    en: '{robot} is protected, so use its tile on the dashboard.', yue: '掃地機受保護，請用主頁上面嘅掣。', zh: '扫地机受保护，请用主页上的按钮。',
    vi: 'Robot hút bụi được bảo vệ, hãy dùng nút trên trang chính.', params: ['robot'],
  },

  // "What rooms does the vacuum know?"
  'vacuum.rooms.none': {
    en: "{robot} hasn't learned any rooms yet. To teach it one, start a job for just that room in the iRobot app: its row on the dashboard then asks for the room's name.",
    yue: '掃地機仲未學識任何房間。喺 iRobot app 淨係揀一間房開始清潔，主頁上面佢嗰行就會問你間房叫咩名。',
    zh: '扫地机还没学会任何房间。在 iRobot 应用里只选一个房间开始清扫，主页上它那一行就会问你房间叫什么。',
    vi: 'Robot hút bụi chưa học được phòng nào. Trong ứng dụng iRobot, hãy cho nó hút bụi riêng một phòng: dòng của nó trên trang chính sẽ hỏi tên phòng.',
    params: ['robot'],
  },
  'vacuum.rooms.known_one': { en: '{robot} knows one room: {list}.', yue: '掃地機識{n}間房：{list}。', zh: '扫地机认识{n}个房间：{list}。', vi: 'Robot hút bụi biết {n} phòng: {list}.', params: ['robot', 'n', 'list'] },
  'vacuum.rooms.known': { en: '{robot} knows {n} rooms: {list}.', yue: '掃地機識{n}間房：{list}。', zh: '扫地机认识{n}个房间：{list}。', vi: 'Robot hút bụi biết {n} phòng: {list}.', params: ['robot', 'n', 'list'] },
  'vacuum.rooms.waiting_one': {
    en: ' One more is waiting for a name on its row on the dashboard.', yue: '仲有{n}間等緊你喺主頁改名。', zh: '还有{n}个在等你在主页命名。',
    vi: ' Còn {n} phòng đang chờ đặt tên trên trang chính.', params: ['n'],
  },
  'vacuum.rooms.waiting': {
    en: ' {n} more are waiting for a name on its row on the dashboard.', yue: '仲有{n}間等緊你喺主頁改名。', zh: '还有{n}个在等你在主页命名。',
    vi: ' Còn {n} phòng đang chờ đặt tên trên trang chính.', params: ['n'],
  },
  'vacuum.rooms.tip': {
    en: ' Say “vacuum the {room}”, or several rooms in the order to clean them.', yue: '講「掃{room}」，或者照次序講幾間房。',
    zh: '说“打扫{room}”，或者按顺序说几个房间。', vi: ' Nói “hút bụi {room}”, hoặc nói vài phòng theo thứ tự muốn hút.', params: ['room'],
  },
  'vacuum.rooms.more': {
    en: '{n} more', yue: '另外{n}間', zh: '另外{n}间', vi: '{n} phòng nữa', params: ['n'],
    note: 'Rooms a Cantonese, Mandarin or Vietnamese voice can\'t say (English names), counted instead',
  },

  // "What's the vacuum doing?", as its row on the dashboard says it. {job}: the rooms of the job it's on.
  'vacuum.not_connected': {
    en: "HomeHub isn't connected to {robot} right now, so I can't tell what it's doing.", yue: '而家連唔到掃地機，所以唔知佢做緊咩。',
    zh: '现在连不上扫地机，所以不知道它在做什么。', vi: 'Hiện không kết nối được với robot hút bụi nên không biết nó đang làm gì.', params: ['robot'],
  },
  'vacuum.whole_house': { en: 'the whole house', yue: '成間屋', zh: '整个家', vi: 'cả nhà' },
  'vacuum.state.cleaning_job': { en: '{who} is cleaning {job}.', yue: '{who}掃緊{job}。', zh: '{who}正在打扫{job}。', vi: '{who} đang hút bụi {job}.', params: ['who', 'job'] },
  'vacuum.state.cleaning': { en: '{who} is cleaning.', yue: '{who}掃緊地。', zh: '{who}正在打扫。', vi: '{who} đang hút bụi.', params: ['who'] },
  'vacuum.state.paused_home': {
    en: '{who} is home with a job paused{job? ({job})}. Select Resume on its row on the dashboard to carry on.', yue: '{who}喺座度，有個清潔暫停咗{job?（{job}）}。',
    zh: '{who}在充电座上，有个清扫暂停了{job?（{job}）}。', vi: '{who} đang ở đế sạc, việc hút bụi{job? {job}} đang tạm dừng.', params: ['who', 'job'],
  },
  'vacuum.state.paused': {
    en: '{who} is paused{job? part way through {job}}.', yue: '{who}暫停咗{job?，{job}未掃完}。', zh: '{who}暂停了{job?，{job}还没扫完}。',
    vi: '{who} đang tạm dừng{job?, chưa hút xong {job}}.', params: ['who', 'job'],
  },
  'vacuum.state.stuck': { en: '{who} is stuck: {why}.', yue: '{who}卡住咗，要人幫手。', zh: '{who}卡住了，需要帮忙。', vi: '{who} bị kẹt, cần người giúp.', params: ['who', 'why'] },
  'vacuum.state.recharging': {
    en: '{who} is recharging, then carries on{job? with {job}}.', yue: '{who}返咗去充電，充完會繼續{job?掃{job}}。',
    zh: '{who}回去充电了，充好会继续{job?打扫{job}}。', vi: '{who} đang về sạc, sạc xong sẽ tiếp tục{job? hút {job}}.', params: ['who', 'job'],
  },
  'vacuum.state.returning': { en: '{who} is going home to its dock.', yue: '{who}返緊屋企個座。', zh: '{who}正在回充电座。', vi: '{who} đang về đế sạc.', params: ['who'] },
  'vacuum.state.emptying_home': {
    en: '{who} is emptying its bin, then carries on.', yue: '{who}倒緊塵盒，倒完會繼續。', zh: '{who}正在倒尘盒，倒完会继续。', vi: '{who} đang đổ thùng rác, xong sẽ tiếp tục.', params: ['who'],
  },
  'vacuum.state.emptying_away': { en: '{who} is going home to empty its bin.', yue: '{who}返去倒塵盒。', zh: '{who}回去倒尘盒。', vi: '{who} đang về đổ thùng rác.', params: ['who'] },
  'vacuum.state.charging': { en: '{who} is home, charging.', yue: '{who}喺座度充緊電。', zh: '{who}在充电座上充电。', vi: '{who} đang ở đế sạc, đang sạc.', params: ['who'] },
  'vacuum.state.docked': { en: '{who} is home on its dock.', yue: '{who}喺座度。', zh: '{who}在充电座上。', vi: '{who} đang ở đế sạc.', params: ['who'] },
  'vacuum.state.idle': { en: '{who} has stopped, off its dock.', yue: '{who}停咗，唔喺座度。', zh: '{who}停下了，不在充电座上。', vi: '{who} đã dừng, không ở đế sạc.', params: ['who'] },
  'vacuum.battery': { en: 'Battery {n}%.', yue: '電量{n}%。', zh: '电量{n}%。', vi: 'Pin {n}%.', params: ['n'] },
  'vacuum.bin_full': { en: 'Its bin is full.', yue: '塵盒滿咗。', zh: '尘盒满了。', vi: 'Thùng rác đã đầy.' },
  'vacuum.stopped_after_emptying': {
    en: 'It stopped at home after emptying its bin: check the Clean Base.', yue: '佢倒完塵盒停咗喺座度，請檢查集塵座。',
    zh: '它倒完尘盒停在座上了，请检查集尘座。', vi: 'Nó dừng ở đế sau khi đổ rác: hãy kiểm tra đế tự đổ rác.',
  },
  'vacuum.reports': {
    en: 'It reports: {error}.', yue: '佢話：{error}。', zh: '它报告：{error}。', vi: 'Nó báo: {error}.', params: ['error'],
    note: 'The robot\'s own words, in English: said only in English answers',
  },
} as const satisfies Record<string, Entry>;
