/**
 * Answers to how do I…? questions (nlp/help.ts): each topic's answer (say), its question as a button (q), an example of
 * what Claude can set up from Chat (setup), the buttons under it, and this home's own setup for it (personal).
 */
import type { Entry } from './entry';

export const helpArea = {
  // Buttons under an answer.
  'help.link.open_family': { en: 'Open Family', yue: '打開家人', zh: '打开家人', vi: 'Mở Gia đình' },
  'help.link.sos_page': { en: 'The SOS button page', yue: '求救掣專頁', zh: '求救按钮专页', vi: 'Trang nút SOS' },
  'help.link.notifications': { en: 'Notifications on this phone', yue: '呢部手機嘅通知', zh: '这部手机的通知', vi: 'Thông báo trên điện thoại này' },
  'help.link.open_map': { en: 'Open the map', yue: '打開地圖', zh: '打开地图', vi: 'Mở bản đồ' },
  'help.link.open_schedules': { en: 'Open Schedules', yue: '打開時間表', zh: '打开时间表', vi: 'Mở Lịch' },
  'help.link.open_scenes': { en: 'Open Scenes', yue: '打開場景', zh: '打开场景', vi: 'Mở Ngữ cảnh' },
  'help.link.open_home': { en: 'Open Home', yue: '打開主頁', zh: '打开主页', vi: 'Mở Trang chủ' },
  'help.link.open_sensors': { en: 'Open Sensors', yue: '打開感應器', zh: '打开传感器', vi: 'Mở Cảm biến' },
  'help.link.siri': { en: 'Set up Siri', yue: '設定Siri', zh: '设置Siri', vi: 'Cài Siri' },
  'help.link.assistants': {
    en: 'Settings → Alexa, Google & Apple Home',
    yue: '設定 → Alexa, Google & Apple Home',
    zh: '设置 → Alexa, Google & Apple Home',
    vi: 'Cài đặt → Alexa, Google & Apple Home',
  },
  'help.link.voice': { en: 'Settings → Voice control', yue: '設定 → 語音控制', zh: '设置 → 语音控制', vi: 'Cài đặt → Giọng nói' },
  'help.link.devices': { en: 'Settings → Devices', yue: '設定 → 裝置', zh: '设置 → 设备', vi: 'Cài đặt → Thiết bị' },
  'help.link.teach': { en: 'Teach HomeHub', yue: '教HomeHub', zh: '教HomeHub', vi: 'Dạy HomeHub' },
  'help.link.open_cameras': { en: 'Open Cameras', yue: '打開鏡頭', zh: '打开摄像头', vi: 'Mở Camera' },
  'help.link.open_energy': { en: 'Open Energy', yue: '打開能源', zh: '打开能源', vi: 'Mở Năng lượng' },
  'help.link.open_music': { en: 'Open Music', yue: '打開音樂', zh: '打开音乐', vi: 'Mở Nhạc' },
  'help.link.spotify': { en: 'Settings → Spotify', yue: '設定 → Spotify', zh: '设置 → Spotify', vi: 'Cài đặt → Spotify' },
  'help.link.people': { en: 'Settings → People', yue: '設定 → 用戶', zh: '设置 → 用户', vi: 'Cài đặt → Người dùng' },
  'help.link.open_wall': { en: 'Open the wall display', yue: '打開牆上顯示', zh: '打开墙上显示', vi: 'Mở màn hình treo tường' },
  'help.link.lock': { en: 'Settings → Lock HomeHub', yue: '設定 → 鎖住HomeHub', zh: '设置 → 锁住HomeHub', vi: 'Cài đặt → Khóa HomeHub' },
  'help.link.backups': { en: 'Settings → Backups', yue: '設定 → 備份', zh: '设置 → 备份', vi: 'Cài đặt → Sao lưu' },
  'help.link.open_activity': { en: 'Open Activity', yue: '打開活動', zh: '打开活动', vi: 'Mở Hoạt động' },
  'help.link.ai': { en: 'Settings → AI', yue: '設定 → AI', zh: '设置 → AI', vi: 'Cài đặt → AI' },

  // sos
  'help.sos.say': {
    en: 'Someone at home can call for help by saying “help me”, 救命 or “cứu tôi với” to a speaker, by holding the Call for help button on Family for 2 seconds, or with a button by the bed. Everyone with HomeHub notifications on gets an urgent alert at once, and the alert email addresses get an email, again every 5 minutes until someone taps “I’m on it”; then the speaker says who’s coming. HomeHub doesn’t call 911.',
    yue: '屋企有人需要幫手，可以對住喇叭講「救命」、「help me」或者「cứu tôi với」，或者喺「家人」頁㩒住「求救」掣兩秒，或者用床邊嘅按鈕。所有開咗HomeHub通知嘅手機即刻收到緊急通知，警報電郵地址都會收到電郵，每5分鐘再通知一次，直到有人㩒「我嚟緊」；之後喇叭會講邊個嚟緊。HomeHub唔會打999或911。',
    zh: '家里有人需要帮助时，可以对音箱说“救命”、“help me”或“cứu tôi với”，或在“家人”页按住“求救”按钮2秒，或用床边的按钮。所有开了HomeHub通知的手机会立刻收到紧急通知，报警邮箱也会收到邮件，每5分钟再通知一次，直到有人点“我来了”；然后音箱会说谁在路上。HomeHub不会拨打急救电话。',
    vi: 'Người ở nhà có thể kêu cứu bằng cách nói “cứu tôi với”, “help me” hoặc 救命 với loa, giữ nút Kêu cứu trên trang Gia đình 2 giây, hoặc bấm nút cạnh giường. Mọi điện thoại bật thông báo HomeHub nhận cảnh báo khẩn ngay, các địa chỉ email cảnh báo nhận email, và lặp lại mỗi 5 phút đến khi có người bấm “Tôi đang đến”; rồi loa sẽ nói ai đang đến. HomeHub không gọi 911.',
  },
  'help.sos.q': { en: 'How does SOS work?', yue: 'SOS點樣用？', zh: 'SOS怎么用？', vi: 'SOS hoạt động thế nào?' },

  // notifications
  'help.notifications.say': {
    en: 'Alerts (a call for help, a missed check-in, a water leak) go to every phone with HomeHub notifications on, and to the email addresses an admin sets for alerts. Each person turns notifications on in Settings → Notifications on their own phone; to make them ring through Do Not Disturb, allow HomeHub in the phone’s settings.',
    yue: '警報（求救、冇報平安、漏水）會發去所有開咗HomeHub通知嘅手機，同埋管理員設定嘅警報電郵。每個人喺自己部手機打開「設定 → 通知」；想喺「請勿打擾」都響，就喺手機設定入面容許HomeHub。',
    zh: '警报（求救、没报平安、漏水）会发到所有开了HomeHub通知的手机，以及管理员设置的报警邮箱。每个人在自己的手机上打开“设置 → 通知”；想在“勿扰模式”下也响，就在手机设置里允许HomeHub。',
    vi: 'Cảnh báo (kêu cứu, lỡ báo bình an, rò nước) gửi đến mọi điện thoại bật thông báo HomeHub, và các địa chỉ email cảnh báo do quản trị viên đặt. Mỗi người bật thông báo trong Cài đặt → Thông báo trên điện thoại của mình; để chuông kêu cả khi Không làm phiền, hãy cho phép HomeHub trong cài đặt điện thoại.',
  },
  'help.notifications.q': { en: 'Who gets told in an emergency?', yue: '有事會通知邊個？', zh: '出事会通知谁？', vi: 'Ai được báo khi khẩn cấp?' },

  // checkin
  'help.checkin.say': {
    en: 'A daily check-in is for someone who lives alone: open Family, then Daily check-in, and enter who it’s for, when to start looking and when to check by. If nothing at home shows they’re up by then (a light switched, motion, the app, voice, water), the family is told. Tick Ask at home first and the speakers ask them before anyone is told.',
    yue: '每日報平安係俾一個人住嘅家人用：打開「家人」→「每日報平安」，填邊個、幾點開始睇同幾點之前要有動靜。如果到時屋企冇任何動靜（開關燈、有人郁、用App、講嘢、用水），就會通知家人。剔「先喺屋企問」，喇叭會先問佢，先至通知其他人。',
    zh: '每日报平安是给独居的家人用的：打开“家人”→“每日报平安”，填写是谁、几点开始看、几点前要有动静。如果到时家里没有任何动静（开关灯、有人走动、用App、说话、用水），就会通知家人。勾选“先在家里问”，音箱会先问一声，再通知其他人。',
    vi: 'Báo bình an hằng ngày dành cho người sống một mình: mở Gia đình → Báo bình an hằng ngày, nhập người đó, giờ bắt đầu theo dõi và giờ phải có hoạt động. Nếu đến giờ đó trong nhà không có dấu hiệu nào (bật đèn, chuyển động, ứng dụng, giọng nói, nước), gia đình sẽ được báo. Chọn Hỏi ở nhà trước để loa hỏi người đó trước.',
  },
  'help.checkin.q': { en: 'How does the daily check-in work?', yue: '每日報平安點用？', zh: '每日报平安怎么用？', vi: 'Báo bình an hằng ngày hoạt động thế nào?' },
  'help.checkin.setup': {
    en: 'Tell us if there’s no activity at Mum’s by 10 AM',
    yue: '如果阿媽朝早10點前冇動靜就通知我哋',
    zh: '如果妈妈早上10点前没动静就通知我们',
    vi: 'Báo cho chúng tôi nếu đến 10 giờ sáng nhà mẹ không có hoạt động',
  },

  // reminders
  'help.reminders.say': {
    en: 'Spoken reminders are on the Family page, under Spoken reminders: the speakers say what you choose at a time and on the days you pick, such as “Time to take your medicine”, and can ask if it’s done and tell the family if nobody says yes.',
    yue: '講出嚟嘅提醒喺「家人」頁嘅「語音提醒」：喇叭會喺你揀嘅時間同日子講你想講嘅嘢，例如「夠鐘食藥喇」，仲可以問做咗未，冇人答「係」就通知家人。',
    zh: '语音提醒在“家人”页的“语音提醒”：音箱会在你选的时间和日子说你想说的话，比如“该吃药了”，还可以问做了没有，没人回答“是”就通知家人。',
    vi: 'Lời nhắc bằng giọng nói nằm trên trang Gia đình, mục Lời nhắc: loa sẽ nói điều bạn chọn vào giờ và ngày bạn chọn, ví dụ “Đến giờ uống thuốc rồi”, có thể hỏi đã làm chưa và báo gia đình nếu không ai trả lời có.',
  },
  'help.reminders.q': { en: 'How do spoken reminders work?', yue: '語音提醒點用？', zh: '语音提醒怎么用？', vi: 'Lời nhắc bằng giọng nói hoạt động thế nào?' },
  'help.reminders.setup': { en: 'Remind Mum to take her medicine at 9 every morning', yue: '每朝9點提醒阿媽食藥', zh: '每天早上9点提醒妈妈吃药', vi: 'Nhắc mẹ uống thuốc lúc 9 giờ mỗi sáng' },

  // map
  'help.map.say': {
    en: 'On Home, choose Map. An admin adds a picture of each floor: a floor plan, a photo of a sketch, or a robot vacuum’s map (crop the phone’s status bar and buttons out first). For another floor, select Edit map, then + Floor. Pick each room from the list and tap where it is, name the floor, such as Upstairs, and select Done. With two floors or more, buttons above the map switch between them.',
    yue: '喺主頁揀「地圖」。管理員為每層加一張圖：平面圖、手畫草圖嘅相，或者吸塵機器人App嘅地圖（先裁走手機頂部同底部）。要加另一層，揀「編輯地圖」再揀「+ 樓層」。喺清單揀每個房，㩒佢喺圖上嘅位置，幫樓層改名（例如「樓上」），再揀「完成」。有兩層或以上，地圖上面會有掣切換。',
    zh: '在主页选“地图”。管理员为每层加一张图：平面图、手绘草图的照片，或扫地机器人App的地图（先裁掉手机顶部和底部）。要加另一层，选“编辑地图”再选“+ 楼层”。在列表里选每个房间，点它在图上的位置，给楼层起名（比如“楼上”），再选“完成”。有两层或以上，地图上方会有按钮切换。',
    vi: 'Trên Trang chủ, chọn Bản đồ. Quản trị viên thêm ảnh cho mỗi tầng: sơ đồ nhà, ảnh bản vẽ tay, hoặc bản đồ của robot hút bụi (cắt bỏ thanh trạng thái và nút của điện thoại trước). Để thêm tầng khác, chọn Sửa bản đồ rồi + Tầng. Chọn từng phòng trong danh sách và chạm vào vị trí của nó, đặt tên tầng (ví dụ Tầng trên), rồi chọn Xong. Khi có từ hai tầng, các nút phía trên bản đồ để chuyển tầng.',
  },
  'help.map.q': { en: 'How do I add a second floor to the map?', yue: '地圖點樣加第二層？', zh: '地图怎么加第二层？', vi: 'Làm sao thêm tầng hai vào bản đồ?' },

  // schedules
  'help.schedules.say': {
    en: 'Open Schedules to add a time for a device: on chosen days at a time, at sunrise or sunset (such as 15 minutes before sunset), or a while after it turns on. Coming up, at the top, shows what runs next, and each schedule’s switch pauses it. For a timer just once, say “turn on the porch light for 30 minutes”.',
    yue: '打開「時間表」幫裝置加時間：揀日子同時間、日出或日落（例如日落前15分鐘），或者開咗之後一段時間。最頂嘅「即將」會顯示下一個，每個時間表都有掣可以暫停。只係一次嘅計時，講「開門口燈30分鐘」就得。',
    zh: '打开“时间表”给设备加时间：选日子和时间、日出或日落（比如日落前15分钟），或开了之后一段时间。顶部“即将”显示下一个，每个时间表都有开关可以暂停。只要一次的定时，说“开门口灯30分钟”就行。',
    vi: 'Mở Lịch để thêm giờ cho thiết bị: vào các ngày và giờ chọn sẵn, lúc bình minh hoặc hoàng hôn (ví dụ 15 phút trước hoàng hôn), hoặc một lúc sau khi bật. Mục Sắp tới ở trên cùng cho biết việc tiếp theo, và công tắc của mỗi lịch để tạm dừng. Hẹn giờ một lần thì nói “bật đèn hiên 30 phút”.',
  },
  'help.schedules.q': { en: 'What can I do with schedules?', yue: '時間表可以做咩？', zh: '时间表能做什么？', vi: 'Lịch có thể làm gì?' },
  'help.schedules.setup': { en: 'Turn the porch light on at sunset every day', yue: '每日日落開門口燈', zh: '每天日落开门口灯', vi: 'Bật đèn hiên lúc hoàng hôn mỗi ngày' },

  // scenes
  'help.scenes.say': {
    en: 'A scene sets several devices at once, each its own way: “Goodnight” can turn off the living room and turn on the porch light. Open Scenes, create one, choose On, Off or Skip for each device, and save it. Run it there, on the wall display, or by saying “run Goodnight” in Chat or to a speaker.',
    yue: '場景一次過設定幾樣裝置，每樣可以唔同：「晚安」可以熄客廳、開門口燈。打開「場景」，新增一個，每樣裝置揀開、熄或者略過，再儲存。喺嗰度、牆上平板，或者喺Chat或對喇叭講「執行晚安」都得。',
    zh: '场景一次设定几样设备，每样可以不同：“晚安”可以关客厅、开门口灯。打开“场景”，新建一个，每样设备选开、关或跳过，再保存。在那里、墙上平板，或在Chat或对音箱说“执行晚安”都可以。',
    vi: 'Ngữ cảnh đặt nhiều thiết bị cùng lúc, mỗi cái một kiểu: “Chúc ngủ ngon” có thể tắt phòng khách và bật đèn hiên. Mở Ngữ cảnh, tạo mới, chọn Bật, Tắt hoặc Bỏ qua cho từng thiết bị rồi lưu. Chạy ở đó, trên màn hình treo tường, hoặc nói “chạy Chúc ngủ ngon” trong Chat hay với loa.',
  },
  'help.scenes.q': { en: 'How do scenes work?', yue: '場景點用？', zh: '场景怎么用？', vi: 'Ngữ cảnh hoạt động thế nào?' },

  // away
  'help.away.say': {
    en: 'For when everyone’s out for a day or more: on Home, select ✈ Away mode…, choose when you’re back, and Start Away mode. Thermostats go to away temperatures, water use is watched as a possible leak, paused cameras resume, check-ins wait, and chosen lamps go on and off in the evening so the house looks lived in: an admin taps each lamp to choose it, and it turns blue. An hour before you’re back, thermostats go back to normal; the rest stays on until you’re home: disarm the alarm, tap I’m back, or say “I’m home”. It can also arm the alarm as it starts.',
    yue: '全家出門一日或以上嘅時候用：喺主頁揀「✈ 離家模式…」，揀幾時返，再「開始離家模式」。恆溫器會轉去離家溫度，用水會當係可能漏水嚟監察，暫停咗嘅鏡頭會恢復，報平安會暫停，揀咗嘅燈夜晚會開開熄熄，似有人喺屋企（管理員㩒每盞燈揀，揀咗會變藍色）。返屋企前一個鐘恆溫器會返回正常，其他嘢會繼續到你返到屋企：解除警報、㩒「我返咗嚟」，或者講「我返嚟喇」。開始嗰陣仲可以順便開警報。',
    zh: '全家外出一天或以上时用：在主页选“✈ 离家模式…”，选什么时候回来，再“开始离家模式”。恒温器会调到离家温度，用水会当作可能漏水来监测，暂停的摄像头会恢复，报平安会暂停，选好的灯晚上会开开关关，像有人在家（管理员点每盏灯来选，选中的会变蓝）。回家前一小时恒温器会恢复正常，其他的会继续到你到家：解除警报、点“我回来了”，或者说“我回来了”。开始时还可以顺便开启警报。',
    vi: 'Khi cả nhà đi vắng từ một ngày trở lên: trên Trang chủ, chọn ✈ Chế độ vắng nhà…, chọn ngày về rồi Bắt đầu. Máy điều nhiệt chuyển sang nhiệt độ vắng nhà, nước dùng được theo dõi như rò rỉ, camera tạm dừng sẽ chạy lại, báo bình an tạm chờ, và đèn đã chọn bật tắt buổi tối như có người ở nhà (quản trị viên chạm vào từng đèn để chọn, đèn được chọn chuyển màu xanh). Một giờ trước khi bạn về, máy điều nhiệt trở lại bình thường; phần còn lại tiếp tục cho đến khi bạn về nhà: tắt báo động, bấm Tôi đã về, hoặc nói “Tôi về rồi”. Khi bắt đầu, nó cũng có thể bật báo động.',
  },
  'help.away.q': { en: 'What does Away mode do?', yue: '離家模式做啲咩？', zh: '离家模式做什么？', vi: 'Chế độ vắng nhà làm gì?' },

  // motion
  'help.motion.say': {
    en: 'Motion lights turn a light on when someone arrives and off once the room has been empty for a while. They need a first-generation Shelly Motion: open Sensors, select + Add motion light under Motion lights, choose the light and the minutes, then connect the sensor. You can have it work only when it’s dark.',
    yue: '感應燈有人嚟就開，房冇人一段時間就熄。要用第一代Shelly Motion：打開「感應器」，喺「感應燈」揀「+ 加感應燈」，揀燈同分鐘，再連接感應器。可以設定淨係天黑先開。',
    zh: '感应灯有人来就开，房间没人一段时间就关。需要第一代Shelly Motion：打开“传感器”，在“感应灯”选“+ 添加感应灯”，选灯和分钟，再连接传感器。可以设置只在天黑时开。',
    vi: 'Đèn cảm ứng bật khi có người đến và tắt khi phòng trống một lúc. Cần Shelly Motion đời đầu: mở Cảm biến, chọn + Thêm đèn cảm ứng dưới mục Đèn cảm ứng, chọn đèn và số phút, rồi kết nối cảm biến. Có thể đặt chỉ bật khi trời tối.',
  },
  'help.motion.q': { en: 'How do motion lights work?', yue: '感應燈點設定？', zh: '感应灯怎么设置？', vi: 'Đèn cảm ứng cài thế nào?' },

  // siri
  'help.siri.say': {
    en: 'An iPhone or iPad uses HomeHub through Siri: open Settings → Siri on that device (at HomeHub’s https:// address), make a Siri key, and follow the steps to add a Shortcut. Then say “Hey Siri, HomeHub” and your command, and Siri says HomeHub’s answer. Each device gets its own key. Since iOS and iPadOS 27.2, start a Cantonese, Mandarin or Vietnamese shortcut by tapping it, such as from the Home Screen: started by “Hey Siri”, it hears English.',
    yue: 'iPhone或者iPad用Siri控制HomeHub：喺嗰部機打開「設定 → Siri」（用HomeHub嘅https://地址），整一條Siri鎖匙，跟住步驟加捷徑。之後講「Hey Siri，屋企」再講指令，Siri會講HomeHub嘅回覆。每部機有自己嘅鎖匙。由iOS同iPadOS 27.2開始，廣東話、普通話同越南話嘅捷徑要㩒嚟開（例如喺主畫面）：用「Hey Siri」開嘅話，佢會當英文聽。',
    zh: 'iPhone或iPad通过Siri控制HomeHub：在那部设备上打开“设置 → Siri”（用HomeHub的https://地址），生成一个Siri密钥，按步骤添加快捷指令。然后说“嘿Siri，我家”再说指令，Siri会说出HomeHub的回复。每部设备有自己的密钥。从iOS和iPadOS 27.2开始，粤语、普通话和越南语的快捷指令要点按启动（比如从主屏幕）：用“嘿Siri”启动的话，它会按英语来听。',
    vi: 'iPhone hoặc iPad dùng HomeHub qua Siri: mở Cài đặt → Siri trên thiết bị đó (ở địa chỉ https:// của HomeHub), tạo khóa Siri và làm theo các bước để thêm Phím tắt. Rồi nói “Hey Siri, Nhà tôi” và lệnh của bạn, Siri sẽ đọc câu trả lời. Mỗi thiết bị có khóa riêng. Từ iOS và iPadOS 27.2, hãy chạm để mở phím tắt tiếng Quảng Đông, tiếng Phổ thông hoặc tiếng Việt, chẳng hạn từ Màn hình chính: mở bằng “Hey Siri” thì nó nghe thành tiếng Anh.',
  },
  'help.siri.q': { en: 'How do I use HomeHub with Siri?', yue: '點樣用Siri控制HomeHub？', zh: '怎么用Siri控制HomeHub？', vi: 'Dùng HomeHub với Siri thế nào?' },

  // linked
  'help.linked.say': {
    en: 'HomeHub can share lights and plugs with Apple Home, Google Home and Alexa, so “Hey Google, turn on the porch light for 10 minutes” works too. An admin turns it on in Settings → Alexa, Google & Apple Home, ticks the devices, and scans the code shown there in each app. Apple Home needs an Apple TV or HomePod as the home hub; Google Home needs a free test project at console.home.google.com first; Alexa needs an Echo that supports Matter. Each device has one name there: type a shorter one under Name in other apps.',
    yue: 'HomeHub可以將燈同插座分享俾Apple Home、Google Home同Alexa，咁「Hey Google, turn on the porch light for 10 minutes」都得。管理員喺「設定 → Alexa, Google & Apple Home」開啟，剔選裝置，再喺每個app掃嗰度嘅二維碼。Apple Home要有Apple TV或者HomePod做家居中樞；Google Home要先喺console.home.google.com開一個免費測試項目；Alexa要支援Matter嘅Echo。每個裝置喺嗰邊得一個名：可以喺「Name in other apps」打個短啲嘅。',
    zh: 'HomeHub可以把灯和插座共享给Apple Home、Google Home和Alexa，这样“Hey Google, turn on the porch light for 10 minutes”也能用。管理员在“设置 → Alexa, Google & Apple Home”开启，勾选设备，再在每个app里扫那里的二维码。Apple Home需要Apple TV或HomePod作为家居中枢；Google Home要先在console.home.google.com建一个免费测试项目；Alexa需要支持Matter的Echo。每个设备在那边只有一个名字：可以在“Name in other apps”里填个短一点的。',
    vi: 'HomeHub có thể chia sẻ đèn và ổ cắm với Apple Home, Google Home và Alexa, nên “Hey Google, turn on the porch light for 10 minutes” cũng dùng được. Quản trị viên bật trong Cài đặt → Alexa, Google & Apple Home, chọn thiết bị và quét mã ở đó bằng từng ứng dụng. Apple Home cần Apple TV hoặc HomePod làm trung tâm nhà; Google Home cần tạo trước một dự án thử nghiệm miễn phí tại console.home.google.com; Alexa cần Echo hỗ trợ Matter. Mỗi thiết bị chỉ có một tên ở đó: gõ tên ngắn hơn dưới Name in other apps.',
  },
  'help.linked.q': {
    en: 'How do I use HomeHub with Alexa or Google Home?',
    yue: '點樣喺Alexa或者Google Home用HomeHub？',
    zh: '怎么在Alexa或Google Home里用HomeHub？',
    vi: 'Dùng HomeHub với Alexa hoặc Google Home thế nào?',
  },

  // intercom
  'help.intercom.say': {
    en: 'HomeHub works as an intercom: say or type “tell the kitchen dinner is ready”, “tell Ethan to come downstairs” or “announce we leave in 5 minutes”. It’s said on the voice speakers and the Sonos speakers (which then go back to their music), and a family member also gets it on their phone. They can answer with “reply I’m coming”.',
    yue: 'HomeHub可以做對講機：講或者打「同廚房講食飯喇」、「叫Ethan落嚟食飯」、「廣播五分鐘後出發」。語音喇叭同Sonos喇叭會講出嚟（講完Sonos會繼續播返之前嘅歌），家人部手機亦會收到。佢可以用「覆佢話就嚟」回覆。',
    zh: 'HomeHub可以当对讲机：说或打“跟厨房说吃饭了”、“跟Ethan说下来吃饭”、“广播五分钟后出发”。语音音箱和Sonos音箱会播出来（播完Sonos会继续放之前的歌），家人的手机也会收到。对方可以用“回复马上来”回复。',
    vi: 'HomeHub dùng được như hệ thống liên lạc nội bộ: nói hoặc gõ “thông báo cho phòng khách ăn cơm”, “nói với Ethan xuống ăn cơm” hoặc “thông báo 5 phút nữa đi”. Lời nhắn được nói trên loa giọng nói và loa Sonos (rồi Sonos phát tiếp nhạc cũ), và người nhà còn nhận trên điện thoại. Họ có thể trả lời bằng “trả lời con xuống ngay”.',
  },
  'help.intercom.q': { en: 'How do I page someone at home?', yue: '點樣通知屋企人？', zh: '怎么通知家里人？', vi: 'Báo cho người nhà thế nào?' },

  // voice
  'help.voice.say': {
    en: 'Say a command to a voice speaker, such as the Ava app on an Android tablet or a Home Assistant Voice PE, and HomeHub does it and answers, with no cloud. It understands English, Cantonese, Mandarin and Vietnamese, chosen in Settings → Voice control, where an admin also sees each speaker.',
    yue: '對住語音喇叭（例如Android平板嘅Ava App或者Voice PE）講指令，HomeHub就會做同回覆，唔使雲端。識英文、廣東話、普通話同越南話，喺「設定 → 語音控制」揀，管理員喺度仲可以睇到每個喇叭。',
    zh: '对语音音箱（比如Android平板上的Ava App或Voice PE）说指令，HomeHub就会执行并回复，不用云端。支持英语、粤语、普通话和越南语，在“设置 → 语音控制”选择，管理员在那里还能看到每个音箱。',
    vi: 'Nói lệnh với loa giọng nói, như ứng dụng Ava trên máy tính bảng Android hoặc Voice PE, HomeHub sẽ làm và trả lời, không cần đám mây. Hiểu tiếng Anh, tiếng Quảng Đông, tiếng Phổ thông và tiếng Việt, chọn trong Cài đặt → Điều khiển giọng nói, nơi quản trị viên xem từng loa.',
  },
  'help.voice.q': { en: 'How does voice control work?', yue: '語音控制點用？', zh: '语音控制怎么用？', vi: 'Điều khiển giọng nói hoạt động thế nào?' },

  // nicknames
  'help.nicknames.say': {
    en: 'Give a device other names in Settings → Devices → Edit: type a nickname and press Add. Names in Cantonese, Mandarin and Vietnamese are suggested for you. Give several devices the same nickname to switch them together. When Chat or voice didn’t understand something, an admin can teach it the words in Settings → Teach HomeHub.',
    yue: '喺「設定 → 裝置 → 編輯」幫裝置加別名：打個別名再㩒「加」。會自動建議廣東話、普通話同越南話名。幾樣裝置用同一個別名，就可以一齊開關。Chat或者語音唔明嘅說話，管理員可以喺「設定 → 教HomeHub」教佢。',
    zh: '在“设置 → 设备 → 编辑”给设备加别名：输入别名再点“添加”。会自动建议粤语、普通话和越南语名字。几样设备用同一个别名，就能一起开关。Chat或语音听不懂的话，管理员可以在“设置 → 教HomeHub”教它。',
    vi: 'Đặt tên khác cho thiết bị trong Cài đặt → Thiết bị → Sửa: gõ biệt danh rồi bấm Thêm. Tên tiếng Quảng Đông, Phổ thông và tiếng Việt được gợi ý sẵn. Đặt cùng một biệt danh cho nhiều thiết bị để bật tắt cùng lúc. Khi Chat hoặc giọng nói không hiểu, quản trị viên có thể dạy trong Cài đặt → Dạy HomeHub.',
  },
  'help.nicknames.q': { en: 'How do I give a device a nickname?', yue: '點樣幫裝置改別名？', zh: '怎么给设备加别名？', vi: 'Đặt biệt danh cho thiết bị thế nào?' },

  // devices
  'help.devices.say': {
    en: 'Set the device up in its own app first, so it’s on your Wi-Fi. Then an admin opens Settings → Devices and selects Discover on network, and adds it from the list. HomeHub works with Kasa, Shelly, Tuya and Matter plugs and lights, Meross garage doors, Roombas, LG TVs, Sonos speakers, thermostats and cameras.',
    yue: '先用裝置自己嘅App設定好，連上屋企Wi-Fi。之後管理員打開「設定 → 裝置」，揀「喺網絡搜尋」，喺清單加入。HomeHub支援Kasa、Shelly、Tuya同Matter插蘇同燈、Meross車房門、Roomba、LG電視、Sonos喇叭、恆溫器同鏡頭。',
    zh: '先用设备自己的App设置好，连上家里Wi-Fi。然后管理员打开“设置 → 设备”，选“在网络上搜索”，从列表添加。HomeHub支持Kasa、Shelly、Tuya和Matter插座与灯、Meross车库门、Roomba、LG电视、Sonos音箱、恒温器和摄像头。',
    vi: 'Cài thiết bị trong ứng dụng riêng của nó trước để vào Wi-Fi. Sau đó quản trị viên mở Cài đặt → Thiết bị, chọn Tìm trên mạng và thêm từ danh sách. HomeHub hỗ trợ ổ cắm và đèn Kasa, Shelly, Tuya, Matter, cửa gara Meross, Roomba, TV LG, loa Sonos, máy điều nhiệt và camera.',
  },
  'help.devices.q': { en: 'How do I add a new device?', yue: '點樣加新裝置？', zh: '怎么添加新设备？', vi: 'Thêm thiết bị mới thế nào?' },

  // cameras
  'help.cameras.say': {
    en: 'The Cameras page shows each camera live, whether it’s watching or paused, and snapshots, including ones saved when a camera sees motion. Pause cameras while you’re home and resume them when you go out; HomeHub works with Wyze, Ring and most IP cameras.',
    yue: '「鏡頭」頁可以睇每個鏡頭嘅直播、係咪暫停緊，同埋相片，包括有郁動時自動影嘅。喺屋企時可以暫停鏡頭，出門再恢復；HomeHub支援Wyze、Ring同大部分IP鏡頭。',
    zh: '“摄像头”页可以看每个摄像头的直播、是否暂停，以及照片，包括检测到移动时自动拍的。在家时可以暂停摄像头，出门再恢复；HomeHub支持Wyze、Ring和大部分IP摄像头。',
    vi: 'Trang Camera cho xem trực tiếp từng camera, đang theo dõi hay tạm dừng, và ảnh chụp, kể cả ảnh tự lưu khi có chuyển động. Tạm dừng camera khi ở nhà và bật lại khi ra ngoài; HomeHub hỗ trợ Wyze, Ring và hầu hết camera IP.',
  },
  'help.cameras.q': { en: 'What can I do with the cameras?', yue: '鏡頭可以做咩？', zh: '摄像头能做什么？', vi: 'Camera làm được gì?' },

  // energy
  'help.energy.say': {
    en: 'The Energy page shows where your electricity goes each month: each device and room, the cost once prices are set, and how it compares with last month. Most figures are estimates from how long each device was on and what it draws; plugs that measure their own power are measured instead.',
    yue: '「能源」頁顯示每個月啲電用咗喺邊：每樣裝置同每個房、設定電價之後嘅費用，同上個月比較。大部分係按開咗幾耐同耗電估計；識量度自己用電嘅插蘇就用實際數字。',
    zh: '“能源”页显示每个月电用在哪里：每样设备和每个房间、设置电价后的费用，以及和上个月的比较。大部分是按开了多久和功率估算的；能测量自身用电的插座则用实测数据。',
    vi: 'Trang Năng lượng cho biết điện dùng vào đâu mỗi tháng: từng thiết bị và phòng, chi phí khi đã đặt giá điện, và so với tháng trước. Phần lớn là ước tính theo thời gian bật và công suất; ổ cắm tự đo điện thì dùng số đo thật.',
  },
  'help.energy.q': { en: 'How does the Energy page work?', yue: '能源頁點睇？', zh: '能源页怎么看？', vi: 'Trang Năng lượng xem thế nào?' },
  'help.energy.setup': { en: 'The kitchen lights are 6 bulbs of 9 watts', yue: '廚房燈係6個9瓦嘅燈膽', zh: '厨房灯是6个9瓦的灯泡', vi: 'Đèn bếp là 6 bóng 9 watt' },

  // thermostat
  'help.thermostat.say': {
    en: 'Each thermostat has a card on Home with the room’s temperature: tap it to choose Heat, Cool, Auto or Off and set the temperature. You can also say it, in Chat or to a voice speaker: “set the kitchen to 69” or “make it warmer upstairs”, never beyond its allowed range. Its temperature schedule is on Schedules, under Temperatures. Turning it off asks first, and asks for your PIN if you have one.',
    yue: '每個恆溫器喺主頁都有張卡顯示室溫：㩒入去揀暖、冷、自動或者關，再設溫度。亦可以喺 Chat 或者對住語音喇叭講：「廚房調到69度」、「主人房暖啲」，唔會超出容許範圍。溫度時間表喺「時間表」嘅「溫度」。關恆溫器會先問，有PIN就要輸入PIN。',
    zh: '每个恒温器在主页都有卡片显示室温：点进去选制热、制冷、自动或关闭，再设温度。也可以在聊天里或对语音音箱说：“把厨房温度调到21度”、“卧室冷一点”，不会超出允许范围。温度时间表在“时间表”的“温度”。关闭恒温器会先确认，有PIN就要输入PIN。',
    vi: 'Mỗi máy điều nhiệt có thẻ trên Trang chủ với nhiệt độ phòng: chạm để chọn Sưởi, Làm mát, Tự động hoặc Tắt và đặt nhiệt độ. Bạn cũng có thể nói trong Chat hoặc với loa: “chỉnh nhiệt độ bếp 69 độ”, “tăng nhiệt độ phòng ngủ”, không vượt quá khoảng cho phép. Lịch nhiệt độ nằm ở Lịch, mục Nhiệt độ. Tắt máy sẽ hỏi trước, và hỏi mã PIN nếu bạn có.',
  },
  'help.thermostat.q': { en: 'How do I set the thermostat’s schedule?', yue: '恆溫器點樣設時間表？', zh: '恒温器怎么设时间表？', vi: 'Máy điều nhiệt đặt lịch thế nào?' },

  // music
  'help.music.say': {
    en: 'With Sonos speakers, the Music page plays and pauses, sets the volume, and with Spotify connected, searches Spotify and plays your playlists, albums and liked songs on the speakers. You can also just say it, in Chat, to Siri or to a voice speaker: “play Good Riddance by Green Day in the kitchen”, “play the album Dookie”, “next song”, “louder”, “volume 30”, “pause the music”. HomeHub looks in your Sonos Favorites first, then Spotify. An admin connects Spotify once in Settings → Spotify, which shows the steps.',
    yue: '有Sonos喇叭，「音樂」頁可以播放、暫停、調音量；連接咗Spotify，仲可以搜尋Spotify，喺喇叭播你嘅播放清單、專輯同喜愛嘅歌。你亦可以直接講，喺Chat、對Siri或者對語音喇叭：「喺廚房播陳奕迅嘅歌」、「播首十年」、「下一首」、「大聲啲」、「音量調到三十」、「暫停音樂」。HomeHub會先搵Sonos最愛，再搵Spotify。管理員喺「設定 → Spotify」連接一次就得，嗰度有步驟。',
    zh: '有Sonos音箱，“音乐”页可以播放、暂停、调音量；连接Spotify后，还能搜索Spotify，在音箱上播放你的歌单、专辑和喜欢的歌。你也可以直接说，在Chat里、对Siri或对语音音箱：“在厨房播放周杰伦的歌”、“播放专辑范特西”、“下一首”、“大声点”、“音量调到三十”、“暂停音乐”。HomeHub先找Sonos收藏，再找Spotify。管理员在“设置 → Spotify”连接一次就行，那里有步骤。',
    vi: 'Với loa Sonos, trang Nhạc phát, tạm dừng, chỉnh âm lượng, và khi đã kết nối Spotify thì tìm trên Spotify, phát danh sách, album và bài đã thích trên loa. Bạn cũng có thể nói thẳng, trong Chat, với Siri hoặc với loa giọng nói: “phát bài Diễm Xưa ở phòng khách”, “phát nhạc Trịnh Công Sơn”, “bài tiếp theo”, “to lên”, “âm lượng 30”, “tạm dừng nhạc”. HomeHub tìm trong Sonos Favorites trước, rồi Spotify. Quản trị viên kết nối Spotify một lần trong Cài đặt → Spotify, có hướng dẫn ở đó.',
  },
  'help.music.q': { en: 'How do I play Spotify on the speakers?', yue: '點樣喺喇叭播Spotify？', zh: '怎么在音箱上放Spotify？', vi: 'Phát Spotify trên loa thế nào?' },

  // people
  'help.people.say': {
    en: 'An admin opens Settings → People and selects Show an invite code. Each person scans the QR code with their phone’s camera, chooses their own name and password, and is signed in. Invited people get family logins: they can switch devices, set timers and use Chat, but not change settings.',
    yue: '管理員打開「設定 → 用戶」，揀「顯示邀請碼」。每個人用手機相機掃QR碼，揀自己嘅名同密碼就登入咗。被邀請嘅係家人帳戶：可以開關裝置、計時同用Chat，但唔可以改設定。',
    zh: '管理员打开“设置 → 用户”，选“显示邀请码”。每个人用手机相机扫二维码，选自己的名字和密码就登录了。被邀请的是家人账号：可以开关设备、定时和用Chat，但不能改设置。',
    vi: 'Quản trị viên mở Cài đặt → Người dùng và chọn Hiện mã mời. Mỗi người quét mã QR bằng camera điện thoại, chọn tên và mật khẩu riêng là đăng nhập. Người được mời có tài khoản gia đình: bật tắt thiết bị, hẹn giờ và dùng Chat, nhưng không đổi cài đặt.',
  },
  'help.people.q': { en: 'How do I add someone to HomeHub?', yue: '點樣加家人入HomeHub？', zh: '怎么把家人加入HomeHub？', vi: 'Thêm người vào HomeHub thế nào?' },

  // wall
  'help.wall.say': {
    en: 'A tablet that’s always on can be HomeHub’s screen: on it, open More → Wall display. It shows a large clock, the weather, what’s coming up, your scenes as big buttons, and your rooms, and dims at night.',
    yue: '一部長開嘅平板可以做HomeHub嘅屏幕：喺平板打開「更多 → 牆上顯示」。會顯示大時鐘、天氣、即將發生嘅嘢、場景大掣同房間，夜晚會調暗。',
    zh: '一台常亮的平板可以当HomeHub的屏幕：在平板上打开“更多 → 墙上显示”。会显示大时钟、天气、接下来的事、场景大按钮和房间，晚上会变暗。',
    vi: 'Một máy tính bảng luôn bật có thể làm màn hình HomeHub: trên đó mở Thêm → Màn hình treo tường. Nó hiện đồng hồ lớn, thời tiết, việc sắp tới, ngữ cảnh dạng nút lớn và các phòng, và tối lại vào ban đêm.',
  },
  'help.wall.q': { en: 'How do I set up a wall display?', yue: '點樣整牆上平板？', zh: '怎么设置墙上平板？', vi: 'Cài màn hình treo tường thế nào?' },

  // lock
  'help.lock.say': {
    en: 'Open Settings → Lock HomeHub, choose a PIN of 4 to 8 digits, tick Lock HomeHub on this device, and choose when it asks: right away, or after some minutes away. Each phone has its own setting. If the PIN is forgotten, Forgot the PIN? on the lock screen signs out.',
    yue: '打開「設定 → 鎖住HomeHub」，揀一個4至8位嘅PIN，剔「喺呢部機鎖住HomeHub」，再揀幾時問：即刻，或者離開幾分鐘之後。每部手機各自設定。唔記得PIN，喺鎖屏㩒「唔記得PIN？」會登出。',
    zh: '打开“设置 → 锁住HomeHub”，选一个4到8位的PIN，勾选“在这台设备上锁住HomeHub”，再选何时询问：马上，或离开几分钟后。每部手机各自设置。忘了PIN，在锁屏点“忘记PIN？”会退出登录。',
    vi: 'Mở Cài đặt → Khóa HomeHub, chọn mã PIN 4 đến 8 số, đánh dấu Khóa HomeHub trên thiết bị này và chọn khi nào hỏi: ngay lập tức hoặc sau vài phút rời đi. Mỗi điện thoại có cài đặt riêng. Quên PIN thì bấm Quên PIN? trên màn hình khóa để đăng xuất.',
  },
  'help.lock.q': { en: 'How do I lock HomeHub with a PIN?', yue: '點樣用PIN鎖住HomeHub？', zh: '怎么用PIN锁住HomeHub？', vi: 'Khóa HomeHub bằng PIN thế nào?' },

  // backups
  'help.backups.say': {
    en: 'HomeHub backs itself up every night. An admin can also select Back up now in Settings → Backups, download a backup, restore one, or have backups emailed so a copy is kept off the HomeHub computer.',
    yue: 'HomeHub每晚自動備份。管理員亦可以喺「設定 → 備份」揀「即刻備份」、下載、還原，或者設定電郵備份，喺HomeHub部機以外留一份。',
    zh: 'HomeHub每晚自动备份。管理员也可以在“设置 → 备份”选“立即备份”、下载、还原，或设置邮件备份，在HomeHub电脑以外留一份。',
    vi: 'HomeHub tự sao lưu mỗi đêm. Quản trị viên cũng có thể chọn Sao lưu ngay trong Cài đặt → Sao lưu, tải về, khôi phục, hoặc gửi bản sao lưu qua email để giữ một bản ngoài máy HomeHub.',
  },
  'help.backups.q': { en: 'How do backups work?', yue: '備份點運作？', zh: '备份怎么运作？', vi: 'Sao lưu hoạt động thế nào?' },

  // activity
  'help.activity.say': {
    en: 'Activity (under More on a phone) lists every device change, newest first: what changed, when, and what caused it, such as a person, a schedule, a scene, Chat or voice, or a wall switch. Filter by device or cause at the top.',
    yue: '「活動」（手機喺「更多」入面）列出每次裝置改變，最新嘅喺最頂：改咗咩、幾時、點解，例如邊個、時間表、場景、Chat、語音或者牆掣。最頂可以按裝置或原因篩選。',
    zh: '“活动”（手机在“更多”里）列出每次设备变化，最新的在最上面：变了什么、什么时候、什么原因，比如某人、时间表、场景、Chat、语音或墙上开关。顶部可以按设备或原因筛选。',
    vi: 'Hoạt động (trong Thêm trên điện thoại) liệt kê mọi thay đổi thiết bị, mới nhất ở trên: thay đổi gì, khi nào, do đâu, như một người, lịch, ngữ cảnh, Chat, giọng nói hay công tắc tường. Lọc theo thiết bị hoặc nguyên nhân ở trên cùng.',
  },
  'help.activity.q': { en: 'How do I see what turned a light on?', yue: '點睇邊個開咗盞燈？', zh: '怎么看是谁开了灯？', vi: 'Xem ai đã bật đèn thế nào?' },

  // protected
  'help.protected.say': {
    en: 'A protected device can’t be switched by Chat, voice or AI assistants, and the dashboard asks before switching it. In Settings → Devices, select Edit and tick Don’t let Chat or AI assistants switch this device. Garage doors and water valves are always protected.',
    yue: '受保護嘅裝置唔可以用Chat、語音或者AI助手開關，喺主頁開關都會先問。喺「設定 → 裝置」揀「編輯」，剔「唔好俾Chat或AI助手開關呢樣裝置」。車房門同水閥一定受保護。',
    zh: '受保护的设备不能用Chat、语音或AI助手开关，在主页开关也会先确认。在“设置 → 设备”选“编辑”，勾选“不让Chat或AI助手开关这个设备”。车库门和水阀始终受保护。',
    vi: 'Thiết bị được bảo vệ không thể bật tắt bằng Chat, giọng nói hay trợ lý AI, và trang chủ sẽ hỏi trước. Trong Cài đặt → Thiết bị, chọn Sửa và đánh dấu Không cho Chat hoặc trợ lý AI bật tắt thiết bị này. Cửa gara và van nước luôn được bảo vệ.',
  },
  'help.protected.q': { en: 'How do I protect a device?', yue: '點樣保護一樣裝置？', zh: '怎么保护一个设备？', vi: 'Bảo vệ thiết bị thế nào?' },

  // ai
  'help.ai.say': {
    en: 'When HomeHub’s own rules don’t understand a message, an AI model works it out. The free one runs on HomeHub itself; Claude Haiku, with your own Anthropic key, understands much more, answers in a second or two, and can set up schedules, reminders and check-ins from Chat. A busy household spends a few cents a month. An admin chooses in Settings → AI for Chat and voice.',
    yue: 'HomeHub自己嘅規則唔明嘅時候，會用AI模型理解。免費嗰個喺HomeHub部機度行；用你自己Anthropic鎖匙嘅Claude Haiku明得多好多、一兩秒就答，仲可以喺Chat幫你設定時間表、提醒同報平安。一般家庭每月幾仙美金。管理員喺「設定 → Chat同語音嘅AI」揀。',
    zh: 'HomeHub自己的规则听不懂时，会用AI模型理解。免费的那个在HomeHub电脑上运行；用你自己Anthropic密钥的Claude Haiku懂得多得多、一两秒就答，还能在Chat里帮你设置时间表、提醒和报平安。一般家庭每月几美分。管理员在“设置 → Chat和语音的AI”选择。',
    vi: 'Khi quy tắc của HomeHub không hiểu, một mô hình AI sẽ hiểu thay. Mô hình miễn phí chạy ngay trên HomeHub; Claude Haiku, với khóa Anthropic của bạn, hiểu tốt hơn nhiều, trả lời trong một hai giây và có thể cài lịch, lời nhắc và báo bình an từ Chat. Một gia đình bận rộn tốn vài xu mỗi tháng. Quản trị viên chọn trong Cài đặt → AI cho Chat và giọng nói.',
  },
  'help.ai.q': { en: 'What does Claude add to Chat?', yue: 'Claude可以幫Chat做咩？', zh: 'Claude能为Chat做什么？', vi: 'Claude thêm gì cho Chat?' },

  // remote
  'help.remote.say': {
    en: 'To use HomeHub away from home, install Tailscale on the phone, sign in with the same account as HomeHub, and open HomeHub’s Tailscale address, which starts with https://. Don’t forward ports on your router.',
    yue: '想喺出面用HomeHub，喺手機裝Tailscale，用同HomeHub一樣嘅帳戶登入，再打開HomeHub嘅Tailscale地址（https://開頭）。唔好喺路由器開port。',
    zh: '想在外面用HomeHub，在手机上装Tailscale，用和HomeHub相同的账号登录，再打开HomeHub的Tailscale地址（https://开头）。不要在路由器上做端口转发。',
    vi: 'Để dùng HomeHub khi ra ngoài, cài Tailscale trên điện thoại, đăng nhập cùng tài khoản với HomeHub, rồi mở địa chỉ Tailscale của HomeHub (bắt đầu bằng https://). Đừng mở cổng trên router.',
  },
  'help.remote.q': { en: 'How do I use HomeHub away from home?', yue: '點樣喺出面用HomeHub？', zh: '怎么在外面用HomeHub？', vi: 'Dùng HomeHub khi ra ngoài thế nào?' },

  // This home's own setup, after the answer. {names}: a short list, with "and 2 more" (help.names.more).
  'help.names.more': {
    en: ' and {n} more', yue: '同另外{n}個', zh: '和另外{n}个', vi: ' và {n} cái khác', params: ['n'],
    note: 'After a list cut short: English and Vietnamese start with a space',
  },
  'help.told.phone_one': {
    en: '{n} phone{people? ({people})}', yue: '{n}部手機', zh: '{n}部手机', vi: '{n} điện thoại', params: ['n', 'people'],
    note: 'Who an alert reaches: the phones, and in English whose they are',
  },
  'help.told.phones': { en: '{n} phones{people? ({people})}', yue: '{n}部手機', zh: '{n}部手机', vi: '{n} điện thoại', params: ['n', 'people'] },
  'help.told.email_one': { en: '{n} email address', yue: '{n}個電郵地址', zh: '{n}个邮箱', vi: '{n} địa chỉ email', params: ['n'] },
  'help.told.emails': { en: '{n} email addresses', yue: '{n}個電郵地址', zh: '{n}个邮箱', vi: '{n} địa chỉ email', params: ['n'] },
  'help.personal.own_phone_off': {
    en: 'Your own phone isn’t getting HomeHub notifications yet: turn them on in Settings → Notifications on it.',
    yue: '你自己部手機仲未收到HomeHub通知：喺部手機打開「設定 → 通知」。',
    zh: '你自己的手机还没收到HomeHub通知：在手机上打开“设置 → 通知”。',
    vi: 'Điện thoại của bạn chưa nhận thông báo HomeHub: hãy bật trong Cài đặt → Thông báo trên điện thoại đó.',
  },
  'help.personal.nobody_told': {
    en: 'Right now nobody would be told: each person turns on notifications in Settings → Notifications on their own phone.',
    yue: '而家未有人會收到通知：每個人喺自己部手機打開「設定 → 通知」。',
    zh: '现在还没有人会收到通知：每个人在自己的手机上打开“设置 → 通知”。',
    vi: 'Hiện chưa ai nhận được thông báo: mỗi người bật thông báo trong Cài đặt → Thông báo trên điện thoại của mình.',
  },
  'help.sos.personal.told': {
    en: 'In this home a call for help reaches {told}.', yue: '喺呢個屋企，求救會通知{told}。', zh: '在这个家里，求救会通知{told}。', vi: 'Trong nhà này, lời kêu cứu sẽ đến {told}.',
    params: ['told'],
  },
  'help.notifications.personal.told': { en: 'Right now alerts reach {told}.', yue: '而家警報會通知{told}。', zh: '现在警报会通知{told}。', vi: 'Hiện cảnh báo đến {told}.', params: ['told'] },
  'help.notifications.personal.yours': { en: 'Your phone is one of them.', yue: '你部手機都喺入面。', zh: '你的手机也在其中。', vi: 'Điện thoại của bạn cũng nằm trong đó.' },
  'help.checkin.personal.list': {
    en: 'This home has a check-in for {names}.', yue: '呢個屋企已經有{names}嘅報平安。', zh: '这个家已经有{names}的报平安。', vi: 'Nhà này đã có báo bình an cho {names}.',
    params: ['names'],
  },
  'help.reminders.personal.count_one': { en: 'This home has {n} spoken reminder.', yue: '呢個屋企有{n}個語音提醒。', zh: '这个家有{n}个语音提醒。', vi: 'Nhà này có {n} lời nhắc.', params: ['n'] },
  'help.reminders.personal.count': { en: 'This home has {n} spoken reminders.', yue: '呢個屋企有{n}個語音提醒。', zh: '这个家有{n}个语音提醒。', vi: 'Nhà này có {n} lời nhắc.', params: ['n'] },
  'help.map.personal.none': { en: 'This home has no map yet.', yue: '呢個屋企仲未有地圖。', zh: '这个家还没有地图。', vi: 'Nhà này chưa có bản đồ.' },
  'help.map.personal.floors_one': {
    en: 'The map has one floor: {names}.', yue: '地圖有{n}層：{names}。', zh: '地图有{n}层：{names}。', vi: 'Bản đồ có {n} tầng: {names}.', params: ['n', 'names'],
  },
  'help.map.personal.floors': {
    en: 'The map has {n} floors: {names}.', yue: '地圖有{n}層：{names}。', zh: '地图有{n}层：{names}。', vi: 'Bản đồ có {n} tầng: {names}.', params: ['n', 'names'],
  },
  'help.schedules.personal.count_one': { en: 'This home has {n} schedule.', yue: '呢個屋企有{n}個時間表。', zh: '这个家有{n}个时间表。', vi: 'Nhà này có {n} lịch.', params: ['n'] },
  'help.schedules.personal.count': { en: 'This home has {n} schedules.', yue: '呢個屋企有{n}個時間表。', zh: '这个家有{n}个时间表。', vi: 'Nhà này có {n} lịch.', params: ['n'] },
  'help.scenes.personal.list': {
    en: 'This home’s scenes: {names}.', yue: '呢個屋企嘅場景：{names}。', zh: '这个家的场景：{names}。', vi: 'Các ngữ cảnh của nhà này: {names}.', params: ['names'],
  },
  'help.siri.personal.keys_one': { en: 'You have {n} Siri key.', yue: '你有{n}條Siri鎖匙。', zh: '你有{n}个Siri密钥。', vi: 'Bạn có {n} khóa Siri.', params: ['n'] },
  'help.siri.personal.keys': { en: 'You have {n} Siri keys.', yue: '你有{n}條Siri鎖匙。', zh: '你有{n}个Siri密钥。', vi: 'Bạn có {n} khóa Siri.', params: ['n'] },
  'help.linked.personal.off': { en: 'Sharing is off in this home.', yue: '呢個屋企而家未開分享。', zh: '这个家现在还没开共享。', vi: 'Nhà này chưa bật chia sẻ.' },
  'help.linked.personal.on_one': {
    en: 'Sharing is on, with {n} device shared.', yue: '分享已經開咗，分享緊{n}個裝置。', zh: '共享已开启，共享了{n}个设备。', vi: 'Đã bật chia sẻ, với {n} thiết bị được chia sẻ.',
    params: ['n'],
  },
  'help.linked.personal.on': {
    en: 'Sharing is on, with {n} devices shared.', yue: '分享已經開咗，分享緊{n}個裝置。', zh: '共享已开启，共享了{n}个设备。', vi: 'Đã bật chia sẻ, với {n} thiết bị được chia sẻ.',
    params: ['n'],
  },
  'help.voice.personal.off': {
    en: 'Voice control is off in this home.', yue: '呢個屋企嘅語音控制而家熄咗。', zh: '这个家的语音控制现在关着。', vi: 'Điều khiển giọng nói đang tắt ở nhà này.',
  },

  // Added to an answer: only admins can change it, and what Claude could set up from Chat.
  'help.admin_only': {
    en: 'Only an admin can change this{name?: ask {name}}.', yue: '淨係管理員先可以改{name?，問吓{name}}。', zh: '只有管理员可以修改{name?，可以问{name}}。',
    vi: 'Chỉ quản trị viên mới đổi được{name?: hãy hỏi {name}}.', params: ['name'], note: '{name}: the first admin, when there is one',
  },
  'help.try_saying': {
    en: 'I can set it up for you here: try “{example}”.', yue: '我可以喺度幫你設定：試吓講「{example}」。', zh: '我可以在这里帮你设置：试试说“{example}”。',
    vi: 'Tôi có thể cài giúp bạn ở đây: thử nói “{example}”.', params: ['example'], note: '{example}: the topic\'s setup (help.<topic>.setup)',
  },

  // "What can HomeHub do?": what this home has, then what HomeHub can do.
  'help.tour.lights': { en: '{n} lights and plugs', yue: '{n}個燈同插蘇', zh: '{n}个灯和插座', vi: '{n} đèn và ổ cắm', params: ['n'] },
  'help.tour.thermostat_one': { en: 'a thermostat', yue: '{n}個恆溫器', zh: '{n}个恒温器', vi: '{n} máy điều nhiệt', params: ['n'] },
  'help.tour.thermostats': { en: '{n} thermostats', yue: '{n}個恆溫器', zh: '{n}个恒温器', vi: '{n} máy điều nhiệt', params: ['n'] },
  'help.tour.camera_one': { en: 'a camera', yue: '{n}個鏡頭', zh: '{n}个摄像头', vi: '{n} camera', params: ['n'] },
  'help.tour.cameras': { en: '{n} cameras', yue: '{n}個鏡頭', zh: '{n}个摄像头', vi: '{n} camera', params: ['n'] },
  'help.tour.speaker_one': { en: 'a Sonos speaker', yue: '{n}個Sonos喇叭', zh: '{n}个Sonos音箱', vi: '{n} loa Sonos', params: ['n'] },
  'help.tour.speakers': { en: '{n} Sonos speakers', yue: '{n}個Sonos喇叭', zh: '{n}个Sonos音箱', vi: '{n} loa Sonos', params: ['n'] },
  'help.tour.vacuum': { en: 'a robot vacuum', yue: '吸塵機器人', zh: '扫地机器人', vi: 'robot hút bụi' },
  'help.tour.garage_one': { en: 'a garage door', yue: '{n}道車房門', zh: '{n}个车库门', vi: '{n} cửa gara', params: ['n'] },
  'help.tour.garages': { en: '{n} garage doors', yue: '{n}道車房門', zh: '{n}个车库门', vi: '{n} cửa gara', params: ['n'] },
  'help.tour.runs': {
    en: 'In this home, HomeHub runs {things:list}.', yue: '喺呢個屋企，HomeHub管住{things:list}。', zh: '在这个家里，HomeHub管理{things:list}。', vi: 'Ở nhà này, HomeHub điều khiển {things:list}.',
    params: ['things'], note: '{things}: help.tour.lights and the others, for what this home has',
  },
  'help.tour.runs_any': {
    en: 'HomeHub runs your lights, plugs, thermostats, cameras and speakers.', yue: 'HomeHub可以管你嘅燈、插蘇、恆溫器、鏡頭同喇叭。',
    zh: 'HomeHub可以管理你的灯、插座、恒温器、摄像头和音箱。', vi: 'HomeHub điều khiển đèn, ổ cắm, máy điều nhiệt, camera và loa của bạn.',
    note: 'When this home has nothing yet',
  },
  'help.tour.can': {
    en: 'Switch them from the app, Chat, a voice speaker or Siri; set schedules and scenes; see energy use; and keep the family safe with SOS, daily check-ins, spoken reminders and Away mode.',
    yue: '你可以用App、Chat、語音喇叭或者Siri開關；設定時間表同場景；睇用電；仲有求救、每日報平安、語音提醒同離家模式，照顧屋企人。',
    zh: '你可以用App、Chat、语音音箱或Siri开关；设置时间表和场景；查看用电；还有求救、每日报平安、语音提醒和离家模式，照顾家人。',
    vi: 'Bật tắt bằng ứng dụng, Chat, loa giọng nói hoặc Siri; đặt lịch và ngữ cảnh; xem điện năng; và giữ an toàn cho gia đình với SOS, báo bình an, lời nhắc bằng giọng nói và chế độ vắng nhà.',
  },
  'help.tour.claude': {
    en: 'I can also set up schedules, reminders and check-ins for you, right here.', yue: '我仲可以喺度幫你設定時間表、提醒同報平安。',
    zh: '我还能在这里帮你设置时间表、提醒和报平安。', vi: 'Tôi cũng có thể cài lịch, lời nhắc và báo bình an cho bạn ngay tại đây.',
    note: 'With Claude in use',
  },
  'help.tour.ask_me': { en: 'Ask me how any of it works.', yue: '想知點用，問我就得。', zh: '想知道怎么用，问我就行。', vi: 'Hỏi tôi cách dùng bất cứ điều gì.' },
} as const satisfies Record<string, Entry>;
