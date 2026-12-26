import type { Words } from '../shared/ui-lang';

/**
 * Online orders on Spending, and Import Amazon orders (amazon-import.component.ts, 2026-12-24). Amazon's own menu
 * names (Account, Request your data, Your Orders, Retail.OrderHistory) stay in English: that's how Amazon shows them.
 */
export const ONLINE_ORDER_WORDS: Words = {
  // Import Amazon orders
  'Import Amazon orders': { yue: '匯入Amazon訂單', zh: '导入Amazon订单', vi: 'Nhập đơn hàng Amazon', es: 'Importar pedidos de Amazon' },
  'See what you bought on Amazon beside groceries and eating out. Food and drink count as groceries; the rest as Amazon orders.': {
    yue: '喺買餸同出街食飯旁邊，睇埋喺Amazon買過啲乜。食物同飲品算買餸，其餘算Amazon訂單。',
    zh: '在买菜和外出吃饭旁边，也看看在Amazon买了什么。食品和饮料算买菜，其余算Amazon订单。',
    vi: 'Xem những gì bạn mua trên Amazon cạnh tiền chợ và ăn ngoài. Đồ ăn thức uống tính là đi chợ; phần còn lại là đơn Amazon.',
    es: 'Ve lo que compraste en Amazon junto a la despensa y las comidas fuera. La comida y la bebida cuentan como despensa; lo demás, como pedidos de Amazon.',
  },
  'On Amazon, open Account → Request your data, and ask for Your Orders.': {
    yue: '喺Amazon打開 Account → Request your data，揀 Your Orders。',
    zh: '在Amazon打开 Account → Request your data，选择 Your Orders。',
    vi: 'Trên Amazon, mở Account → Request your data, rồi chọn Your Orders.',
    es: 'En Amazon, abre Account → Request your data y pide Your Orders.',
  },
  'Amazon emails a link within a few days. Download the file.': {
    yue: 'Amazon幾日內會電郵條連結俾你。下載個檔案。', zh: 'Amazon几天内会发电子邮件给你一个链接。下载文件。',
    vi: 'Amazon sẽ gửi email một đường dẫn trong vài ngày. Tải tệp về.',
    es: 'Amazon te manda un enlace por correo en unos días. Descarga el archivo.',
  },
  'Pick it here: the zip, or the Retail.OrderHistory file inside.': {
    yue: '喺呢度揀：個zip，或者入面嘅Retail.OrderHistory檔案。', zh: '在这里选择：zip文件，或里面的Retail.OrderHistory文件。',
    vi: 'Chọn ở đây: tệp zip, hoặc tệp Retail.OrderHistory bên trong.',
    es: 'Elígelo aquí: el zip, o el archivo Retail.OrderHistory que viene adentro.',
  },
  'Pick the file': { yue: '揀檔案', zh: '选择文件', vi: 'Chọn tệp', es: 'Elegir el archivo' },
  'Reading…': { yue: '讀緊…', zh: '正在读取…', vi: 'Đang đọc…', es: 'Leyendo…' },
  'The file is read on this phone and kept in HomeHub at home; it isn’t sent anywhere else.': {
    yue: '個檔案喺呢部電話度讀，留喺屋企嘅HomeHub；唔會傳去其他地方。', zh: '文件在这部手机上读取，保存在家里的HomeHub；不会发送到其他地方。',
    vi: 'Tệp được đọc trên điện thoại này và lưu trong HomeHub ở nhà; không gửi đi nơi nào khác.',
    es: 'El archivo se lee en este teléfono y se guarda en HomeHub en casa; no se envía a ningún otro lugar.',
  },
  'The file is read in this browser and kept here; it isn’t sent anywhere.': {
    yue: '個檔案喺呢個瀏覽器度讀，留喺呢度；唔會傳去任何地方。', zh: '文件在这个浏览器中读取并保存在这里；不会发送到任何地方。',
    vi: 'Tệp được đọc trong trình duyệt này và lưu ở đây; không gửi đi đâu cả.',
    es: 'El archivo se lee en este navegador y se guarda aquí; no se envía a ningún lado.',
  },
  '1 order, {from} to {to}.': { yue: '1張訂單，{from}至{to}。', zh: '1个订单，{from}至{to}。', vi: '1 đơn hàng, từ {from} đến {to}.', es: '1 pedido, de {from} a {to}.' },
  '{n} orders, {from} to {to}.': { yue: '{n}張訂單，{from}至{to}。', zh: '{n}个订单，{from}至{to}。', vi: '{n} đơn hàng, từ {from} đến {to}.', es: '{n} pedidos, de {from} a {to}.' },
  'Online orders, at Amazon': { yue: 'Amazon網上訂單', zh: 'Amazon网上订单', vi: 'Đơn hàng trực tuyến, ở Amazon', es: 'Pedidos en línea, en Amazon' },
  'Food and drink, counted as groceries': { yue: '食物同飲品，算買餸', zh: '食品和饮料，算买菜', vi: 'Đồ ăn thức uống, tính là đi chợ', es: 'Comida y bebida, contadas como despensa' },
  '1 thing counted as groceries': { yue: '1樣嘢算買餸', zh: '1样东西算买菜', vi: '1 món tính là đi chợ', es: '1 cosa contada como despensa' },
  '{n} things counted as groceries': { yue: '{n}樣嘢算買餸', zh: '{n}样东西算买菜', vi: '{n} món tính là đi chợ', es: '{n} cosas contadas como despensa' },
  'Untick anything that isn’t food or drink: it counts as an online order instead.': {
    yue: '唔係食物或者飲品嘅就剔走：會改為算網上訂單。', zh: '不是食品或饮料的就取消勾选：会改算网上订单。',
    vi: 'Bỏ chọn món nào không phải đồ ăn thức uống: món đó sẽ tính là đơn trực tuyến.',
    es: 'Desmarca lo que no sea comida ni bebida: contará como pedido en línea.',
  },
  'By month': { yue: '按月', zh: '按月', vi: 'Theo tháng', es: 'Por mes' },
  'Orders already here are left out, so the same file can be brought in again.': {
    yue: '已經有嘅訂單會略過，所以同一個檔案可以再匯入。', zh: '已有的订单会跳过，所以同一个文件可以再次导入。',
    vi: 'Đơn đã có sẽ được bỏ qua, nên có thể nhập lại cùng tệp.',
    es: 'Los pedidos que ya están aquí se omiten, así que puedes volver a importar el mismo archivo.',
  },
  '1 cancelled order left out.': { yue: '略過咗1張取消咗嘅訂單。', zh: '跳过了1个已取消的订单。', vi: 'Đã bỏ qua 1 đơn bị hủy.', es: 'Se omitió 1 pedido cancelado.' },
  '{n} cancelled orders left out.': { yue: '略過咗{n}張取消咗嘅訂單。', zh: '跳过了{n}个已取消的订单。', vi: 'Đã bỏ qua {n} đơn bị hủy.', es: 'Se omitieron {n} pedidos cancelados.' },
  'That file has no orders to bring in.': { yue: '個檔案冇訂單可以匯入。', zh: '这个文件没有可导入的订单。', vi: 'Tệp đó không có đơn hàng nào để nhập.', es: 'Ese archivo no tiene pedidos para importar.' },
  'That file couldn’t be read. Pick the zip Amazon sent, or the Retail.OrderHistory file inside it.': {
    yue: '讀唔到個檔案。揀Amazon寄嚟嘅zip，或者入面嘅Retail.OrderHistory檔案。', zh: '无法读取这个文件。选择Amazon发来的zip，或里面的Retail.OrderHistory文件。',
    vi: 'Không đọc được tệp đó. Chọn tệp zip Amazon gửi, hoặc tệp Retail.OrderHistory bên trong.',
    es: 'No se pudo leer ese archivo. Elige el zip que mandó Amazon, o el archivo Retail.OrderHistory que viene adentro.',
  },
  'That isn’t Amazon’s order history. Pick the zip Amazon sent, or the Retail.OrderHistory file inside it.': {
    yue: '呢個唔係Amazon嘅訂單紀錄。揀Amazon寄嚟嘅zip，或者入面嘅Retail.OrderHistory檔案。', zh: '这不是Amazon的订单记录。选择Amazon发来的zip，或里面的Retail.OrderHistory文件。',
    vi: 'Đó không phải lịch sử đơn hàng Amazon. Chọn tệp zip Amazon gửi, hoặc tệp Retail.OrderHistory bên trong.',
    es: 'Ese no es el historial de pedidos de Amazon. Elige el zip que mandó Amazon, o el archivo Retail.OrderHistory que viene adentro.',
  },
  'Amazon orders brought in.': { yue: '已經匯入Amazon訂單。', zh: '已导入Amazon订单。', vi: 'Đã nhập đơn hàng Amazon.', es: 'Pedidos de Amazon importados.' },
  'Those already here were left out.': { yue: '已經有嘅就略過咗。', zh: '已有的已跳过。', vi: 'Những đơn đã có được bỏ qua.', es: 'Se omitieron los que ya estaban aquí.' },
  'Those Amazon orders were already here.': { yue: '呢啲Amazon訂單已經有晒。', zh: '这些Amazon订单都已经有了。', vi: 'Các đơn Amazon đó đã có rồi.', es: 'Esos pedidos de Amazon ya estaban aquí.' },
  'Some of it couldn’t be brought in. Try again: what was saved isn’t added twice.': {
    yue: '有啲匯入唔到。再試一次：已經存咗嘅唔會加兩次。', zh: '有些无法导入。再试一次：已保存的不会重复添加。',
    vi: 'Một phần không nhập được. Thử lại: phần đã lưu sẽ không bị thêm hai lần.',
    es: 'Una parte no se pudo importar. Inténtalo de nuevo: lo que ya se guardó no se agrega dos veces.',
  },
  'There are no orders to bring in.': { yue: '冇訂單可以匯入。', zh: '没有可导入的订单。', vi: 'Không có đơn hàng nào để nhập.', es: 'No hay pedidos para importar.' },
  'An order has no order number.': { yue: '有張訂單冇訂單號碼。', zh: '有个订单没有订单号。', vi: 'Có một đơn hàng không có mã đơn.', es: 'Un pedido no tiene número de pedido.' },

  // Spending
  '{amount} in online orders.': { yue: '網上訂單{amount}。', zh: '网上订单{amount}。', vi: '{amount} đơn hàng trực tuyến.', es: '{amount} en pedidos en línea.' },
  '{amount} eating out, 1 meal': { yue: '出街食飯{amount}，1餐', zh: '外出吃饭{amount}，1顿', vi: '{amount} ăn ngoài, 1 bữa', es: '{amount} en comidas fuera, 1 comida' },
  '{amount} eating out, {n} meals': { yue: '出街食飯{amount}，{n}餐', zh: '外出吃饭{amount}，{n}顿', vi: '{amount} ăn ngoài, {n} bữa', es: '{amount} en comidas fuera, {n} comidas' },
  '{amount} at {store}, 1 order': { yue: '{store}{amount}，1張訂單', zh: '{store}{amount}，1个订单', vi: '{amount} ở {store}, 1 đơn', es: '{amount} en {store}, 1 pedido' },
  '{amount} at {store}, {n} orders': { yue: '{store}{amount}，{n}張訂單', zh: '{store}{amount}，{n}个订单', vi: '{amount} ở {store}, {n} đơn', es: '{amount} en {store}, {n} pedidos' },
  '{all} in all': { yue: '總共{all}', zh: '总共{all}', vi: 'Tổng cộng {all}', es: '{all} en total' },
  'Online orders': { yue: '網上訂單', zh: '网上订单', vi: 'Đơn hàng trực tuyến', es: 'Pedidos en línea' },
  '1 order': { yue: '1張訂單', zh: '1个订单', vi: '1 đơn', es: '1 pedido' },
  '{n} orders': { yue: '{n}張訂單', zh: '{n}个订单', vi: '{n} đơn', es: '{n} pedidos' },
  'Not in the groceries total above. Food and drink from an order count as groceries.': {
    yue: '唔計喺上面嘅買餸總數。訂單入面嘅食物同飲品算買餸。', zh: '不计入上面的买菜总额。订单里的食品和饮料算买菜。',
    vi: 'Không tính vào tổng tiền chợ ở trên. Đồ ăn thức uống trong đơn tính là đi chợ.',
    es: 'No se incluye en el total de despensa de arriba. La comida y la bebida de un pedido cuentan como despensa.',
  },
  'Online order, 1 thing': { yue: '網上訂單，1樣嘢', zh: '网上订单，1样东西', vi: 'Đơn trực tuyến, 1 món', es: 'Pedido en línea, 1 cosa' },
  'Online order, {n} things': { yue: '網上訂單，{n}樣嘢', zh: '网上订单，{n}样东西', vi: 'Đơn trực tuyến, {n} món', es: 'Pedido en línea, {n} cosas' },
  '1 grocery from an online order': { yue: '網上訂單入面1樣餸', zh: '网上订单里的1样食品', vi: '1 món chợ từ đơn trực tuyến', es: '1 artículo de despensa de un pedido en línea' },
  '{n} groceries from an online order': { yue: '網上訂單入面{n}樣餸', zh: '网上订单里的{n}样食品', vi: '{n} món chợ từ đơn trực tuyến', es: '{n} artículos de despensa de un pedido en línea' },
};
