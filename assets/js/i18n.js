/**
 * 轻量 i18n：按 navigator.language 自动匹配 zh-Hans / zh-Hant / en，
 * 可手动切换并持久化（localStorage: afu.lang）。
 * 标记约定：data-i18n（文本）、data-i18n-aria-label / data-i18n-title / data-i18n-placeholder。
 */
(function (global) {
  'use strict';

  const DICTS = {
    'zh-Hans': {
      'doc.title': 'AFU 体脂秤 · 浏览器直连',
      'brand.name': 'AFU 体脂秤',
      'brand.tagline': '浏览器直连 · 数据全本地 · 可写入健康',
      'a11y.skip': '跳到主要内容',
      'a11y.theme': '切换深浅色主题',
      'a11y.lang': '选择语言',

      'measure.title': '称重',
      'measure.hint': '踩亮体脂秤，点击「连接体脂秤」，然后站上秤面，光脚测量阻抗更准确。',
      'stage.idle': '待机',
      'stage.connecting': '连接中',
      'stage.connected': '已连接',
      'stage.measuring': '测量中',
      'stage.stable': '已稳定',
      'status.idle': '未连接。请先踩亮体脂秤，再点击「连接体脂秤」。',
      'status.connecting': '正在连接……请在设备列表中选择你的秤。',
      'status.connected': '已连接 {name}，请上秤。',
      'status.measuring': '正在测量……',
      'status.stable': '测量完成。',
      'status.waitimp': '体重已稳定，等待秤发出阻抗数据……（穿袜或资料未下发时将仅有体重）',
      'status.disconnected': '连接已断开，可重新连接。',
      'status.connectfail': '连接失败：{msg}。请重新踩亮体脂秤（保持亮屏），再点「连接体脂秤」。',
      'status.unsupported': '当前浏览器不支持 Web Bluetooth。iPhone 请使用 Bluefy 或 BLE Link 打开本页；桌面请用 Chrome / Edge。',
      'status.denied': '已取消选择蓝牙设备。',
      'btn.connect': '连接体脂秤',
      'btn.disconnect': '断开连接',
      'btn.demo': '模拟一次测量',
      'live.weight': '体重',
      'live.stable': '稳定',
      'live.fluctuating': '波动',
      'live.impedance': '阻抗',
      'live.waiting': '上秤后在此显示',

      'debug.title': '调试日志',
      'debug.empty': '暂无日志',
      'debug.clear': '清除日志',
      'debug.rawlog': '原始蓝牙数据',
      'debug.rawnote': '记录每一帧 FFB2 通知与 FFB1 写入的原始十六进制字节（含时间戳与解析类型），保存在本机。复现问题时请导出发回分析。',
      'debug.exportRaw': '导出原始数据（JSON）',
      'debug.clearRaw': '清空原始数据',
      'debug.rawcount': '{n} 帧',
      'debug.rawempty': '暂无原始数据',
      'debug.rawexported': '原始数据已导出',

      'result.title': '本次结果',
      'result.empty': '完成一次测量后，在此显示身体成分估算。',
      'result.estimates': '体重与阻抗来自秤；体脂率、去脂体重等均为公式估算值，供参考。',
      'result.fwref': '体脂率等指标采用厂商固件公式，与秤面显示一致；文献参考（Segal 1988）：{ref}%',
      'result.segal': '本条记录为旧算法（Segal 1988 文献公式）生成，与秤面显示存在系统偏差，仅供参考。',
      'metric.weight': '体重',
      'metric.bmi': 'BMI',
      'metric.fat': '体脂率',
      'metric.lean': '去脂体重',
      'metric.water': '体水分',
      'metric.muscle': '肌肉量',
      'metric.bone': '骨量',
      'metric.protein': '蛋白质',
      'metric.imp': '阻抗',
      'share.title': '写入健康',
      'share.btn': '分享并写入 Apple 健康',
      'share.hint': '在系统分享面板中选择「快捷指令」，再选择你的写入快捷指令即可。',
      'share.copied': '数据已复制到剪贴板，可直接粘贴给快捷指令。',
      'share.cancelled': '已取消分享。',
      'share.open': '直接打开快捷指令',
      'share.empty': '先完成一次测量，再分享写入。',
      'export.csv': '导出 CSV',
      'export.json': '导出 JSON',

      'profile.title': '个人资料',
      'profile.hint': '身高、年龄、性别仅用于身体成分估算，保存在本机浏览器，不上传。',
      'profile.height': '身高',
      'profile.sex': '性别',
      'profile.male': '男',
      'profile.female': '女',
      'profile.birth': '出生年份',
      'profile.placeholder.year': '如 1990',
      'profile.save': '保存资料',
      'profile.saved': '资料已保存。',
      'profile.incomplete': '需要身高与出生年份才能计算身体成分。',

      'history.title': '历史记录',
      'history.empty': '暂无记录。完成测量后会自动保存在本机浏览器。',
      'history.date': '时间',
      'history.weight': '体重',
      'history.impedance': '阻抗',
      'history.bmi': 'BMI',
      'history.fat': '体脂率',
      'history.lean': '去脂体重',
      'history.del': '删除',
      'history.share': '分享',
      'history.clear': '清空全部',
      'history.confirmClear': '确定删除全部本地记录？此操作不可撤销。',
      'history.confirmClear2': '再次点击确认清空',
      'history.confirmDel': '删除这条记录？',
      'history.confirmDel2': '确认',
      'history.trend': '近 30 次体重趋势',

      'help.title': '使用指南',
      'help.ios.title': 'iPhone 使用方法',
      'help.ios.body': 'iOS 的 Safari 不支持 Web Bluetooth。在 App Store 免费安装 Bluefy 或 BLE Link（均为支持 Web BLE 的浏览器），用它打开本页即可连接体脂秤。首次使用建议把本页添加到主屏幕。',
      'help.shortcut.title': '快捷指令：写入 Apple 健康',
      'help.shortcut.body': '1. 在「快捷指令」App 新建快捷指令，命名为 AFU Health；2. 添加动作「获取词典值」，类型选 JSON；3. 依次添加「记录健康样本」动作：体重（weight，公斤）、BMI（bmi）、体脂率（bodyFat，%）、去脂体重（leanMass，公斤），日期用记录里的 date；4. 打开快捷指令详情，开启「在共享面板中显示」。测量完成后点击「分享并写入 Apple 健康」，在分享面板选「快捷指令」→ AFU Health。',
      'help.protocol.title': '协议与来源',
      'help.protocol.body': '私有 BLE 协议由社区逆向：GATT 服务 FFB0、通知特征 FFB2、写入特征 FFB1；20 字节 0xAC 帧，D5=体重、D6=双频阻抗 ADC（Z50/Z250）、D8=历史、D0=用户资料下发。体脂率等指标采用厂商固件公式（与小米 S400 固件逆向系数同源，经实秤对拍一致），Segal 1988 / Deurenberg 1991 仅作文献参考值随记录保存。协议参考 maoziban/smart-body-scale-android 与 Xuan-lprk/WeighTrace；固件公式来自 dckiller51/bodymiscale（Apache-2.0）。本页为独立实现，与上述项目无隶属关系。',
      'help.disclaimer.title': '说明与免责',
      'help.disclaimer.body': '已验证设备型号为 AFU-WL-TZ-A1；其他型号或固件不保证兼容。体脂率、水分、肌肉量等为公式估算，不用于医疗判断。健康类 App 的写入权限由你在系统提示时授权。',
      'footer.note': '数据仅保存在本机浏览器（localStorage），不上传任何服务器。',

      'toast.saved': '已保存本次测量',
      'toast.fallback': '已保存（无阻抗数据，体脂为 BMI 回退估算）',
      'toast.deleted': '已删除记录',
      'toast.demo': '模拟测量已注入',
      'unit.kg': '公斤',
      'unit.ohm': 'Ω',
    },

    'zh-Hant': {
      'doc.title': 'AFU 體脂秤 · 瀏覽器直連',
      'brand.name': 'AFU 體脂秤',
      'brand.tagline': '瀏覽器直連 · 資料全本地 · 可寫入健康',
      'a11y.skip': '跳到主要內容',
      'a11y.theme': '切換深淺色主題',
      'a11y.lang': '選擇語言',

      'measure.title': '稱重',
      'measure.hint': '踩亮體脂秤，點擊「連接體脂秤」，然後站上秤面，赤腳測量阻抗更準確。',
      'stage.idle': '待機',
      'stage.connecting': '連線中',
      'stage.connected': '已連線',
      'stage.measuring': '測量中',
      'stage.stable': '已穩定',
      'status.idle': '未連線。請先踩亮體脂秤，再點擊「連接體脂秤」。',
      'status.connecting': '正在連線……請在裝置列表中選擇你的秤。',
      'status.connected': '已連線 {name}，請上秤。',
      'status.measuring': '正在測量……',
      'status.stable': '測量完成。',
      'status.waitimp': '體重已穩定，等待秤發出阻抗資料……（穿襪或資料未下發時將僅有體重）',
      'status.disconnected': '連線已中斷，可重新連線。',
      'status.connectfail': '連線失敗：{msg}。請重新踩亮體脂秤（保持亮屏），再點「連接體脂秤」。',
      'status.unsupported': '目前的瀏覽器不支援 Web Bluetooth。iPhone 請使用 Bluefy 或 BLE Link 開啟本頁；電腦請用 Chrome / Edge。',
      'status.denied': '已取消選擇藍牙裝置。',
      'btn.connect': '連接體脂秤',
      'btn.disconnect': '中斷連線',
      'btn.demo': '模擬一次測量',
      'live.weight': '體重',
      'live.stable': '穩定',
      'live.fluctuating': '波動',
      'live.impedance': '阻抗',
      'live.waiting': '上秤後在此顯示',

      'debug.title': '除錯日誌',
      'debug.empty': '暫無日誌',
      'debug.clear': '清除日誌',
      'debug.rawlog': '原始藍牙資料',
      'debug.rawnote': '記錄每一幀 FFB2 通知與 FFB1 寫入的原始十六進位位元組（含時間戳與解析類型），保存在本機。重現問題時請匯出發回分析。',
      'debug.exportRaw': '匯出原始資料（JSON）',
      'debug.clearRaw': '清空原始資料',
      'debug.rawcount': '{n} 幀',
      'debug.rawempty': '暫無原始資料',
      'debug.rawexported': '原始資料已匯出',

      'result.title': '本次結果',
      'result.empty': '完成一次測量後，在此顯示身體組成估算。',
      'result.estimates': '體重與阻抗來自秤；體脂率、去脂體重等均為公式估算值，僅供參考。',
      'result.fwref': '體脂率等指標採用廠商韌體公式，與秤面顯示一致；文獻參考（Segal 1988）：{ref}%',
      'result.segal': '本條記錄為舊演算法（Segal 1988 文獻公式）生成，與秤面顯示存在系統偏差，僅供參考。',
      'metric.weight': '體重',
      'metric.bmi': 'BMI',
      'metric.fat': '體脂率',
      'metric.lean': '去脂體重',
      'metric.water': '體水分',
      'metric.muscle': '肌肉量',
      'metric.bone': '骨量',
      'metric.protein': '蛋白質',
      'metric.imp': '阻抗',
      'share.title': '寫入健康',
      'share.btn': '分享並寫入 Apple 健康',
      'share.hint': '在系統分享面板中選擇「捷徑」，再選擇你的寫入捷徑即可。',
      'share.copied': '資料已複製到剪貼簿，可直接貼上給捷徑。',
      'share.cancelled': '已取消分享。',
      'share.open': '直接開啟捷徑',
      'share.empty': '先完成一次測量，再分享寫入。',
      'export.csv': '匯出 CSV',
      'export.json': '匯出 JSON',

      'profile.title': '個人資料',
      'profile.hint': '身高、年齡、性別僅用於身體組成估算，保存在本機瀏覽器，不上傳。',
      'profile.height': '身高',
      'profile.sex': '性別',
      'profile.male': '男',
      'profile.female': '女',
      'profile.birth': '出生年份',
      'profile.placeholder.year': '如 1990',
      'profile.save': '儲存資料',
      'profile.saved': '資料已儲存。',
      'profile.incomplete': '需要身高與出生年份才能計算身體組成。',

      'history.title': '歷史紀錄',
      'history.empty': '暫無紀錄。完成測量後會自動保存在本機瀏覽器。',
      'history.date': '時間',
      'history.weight': '體重',
      'history.impedance': '阻抗',
      'history.bmi': 'BMI',
      'history.fat': '體脂率',
      'history.lean': '去脂體重',
      'history.del': '刪除',
      'history.share': '分享',
      'history.clear': '清空全部',
      'history.confirmClear': '確定刪除全部本地紀錄？此操作無法復原。',
      'history.confirmClear2': '再次點擊確認清空',
      'history.confirmDel': '刪除這筆紀錄？',
      'history.confirmDel2': '確認',
      'history.trend': '近 30 次體重趨勢',

      'help.title': '使用指南',
      'help.ios.title': 'iPhone 使用方法',
      'help.ios.body': 'iOS 的 Safari 不支援 Web Bluetooth。在 App Store 免費安裝 Bluefy 或 BLE Link（皆為支援 Web BLE 的瀏覽器），用它開啟本頁即可連接體脂秤。首次使用建議把本頁加入主畫面。',
      'help.shortcut.title': '捷徑：寫入 Apple 健康',
      'help.shortcut.body': '1. 在「捷徑」App 新增捷徑，命名為 AFU Health；2. 加入動作「取得辭典值」，類型選 JSON；3. 依序加入「記錄健康樣本」動作：體重（weight，公斤）、BMI（bmi）、體脂率（bodyFat，%）、去脂體重（leanMass，公斤），日期用紀錄裡的 date；4. 開啟捷徑詳情，啟用「在共享面板中顯示」。測量完成後點擊「分享並寫入 Apple 健康」，在分享面板選「捷徑」→ AFU Health。',
      'help.protocol.title': '協定與來源',
      'help.protocol.body': '私有 BLE 協定由社群逆向：GATT 服務 FFB0、通知特徵 FFB2、寫入特徵 FFB1；20 位元組 0xAC 幀，D5=體重、D6=雙頻阻抗 ADC（Z50/Z250）、D8=歷史、D0=使用者資料下發。體脂率等指標採用廠商韌體公式（與小米 S400 韌體逆向係數同源，經實秤對拍一致），Segal 1988 / Deurenberg 1991 僅作文獻參考值隨記錄保存。協定參考 maoziban/smart-body-scale-android 與 Xuan-lprk/WeighTrace；韌體公式來自 dckiller51/bodymiscale（Apache-2.0）。本頁為獨立實作，與上述專案無隸屬關係。',
      'help.disclaimer.title': '說明與免責',
      'help.disclaimer.body': '已驗證裝置型號為 AFU-WL-TZ-A1；其他型號或韌體不保證相容。體脂率、水分、肌肉量等為公式估算，不用於醫療判斷。健康類 App 的寫入權限由你在系統提示時授權。',
      'footer.note': '資料僅保存在本機瀏覽器（localStorage），不上傳任何伺服器。',

      'toast.saved': '已儲存本次測量',
      'toast.fallback': '已儲存（無阻抗資料，體脂為 BMI 回退估算）',
      'toast.deleted': '已刪除紀錄',
      'toast.demo': '模擬測量已注入',
      'unit.kg': '公斤',
      'unit.ohm': 'Ω',
    },

    en: {
      'doc.title': 'AFU Body Scale · Browser Direct',
      'brand.name': 'AFU Body Scale',
      'brand.tagline': 'Browser-direct · Fully local · Health-ready',
      'a11y.skip': 'Skip to main content',
      'a11y.theme': 'Toggle color theme',
      'a11y.lang': 'Select language',

      'measure.title': 'Weigh in',
      'measure.hint': 'Wake the scale, tap Connect, then step on it. Barefoot gives a valid impedance.',
      'stage.idle': 'Idle',
      'stage.connecting': 'Connecting',
      'stage.connected': 'Connected',
      'stage.measuring': 'Measuring',
      'stage.stable': 'Stable',
      'status.idle': 'Not connected. Wake the scale, then tap “Connect scale”.',
      'status.connecting': 'Connecting… pick your scale in the device list.',
      'status.connected': 'Connected to {name}. Step on the scale.',
      'status.measuring': 'Measuring…',
      'status.stable': 'Measurement complete.',
      'status.waitimp': 'Weight stable — waiting for the scale to report impedance… (socks on or profile not sent: weight only)',
      'status.disconnected': 'Disconnected. You can reconnect.',
      'status.connectfail': 'Connection failed: {msg}. Wake the scale again (keep it lit), then tap Connect scale.',
      'status.unsupported': 'This browser does not support Web Bluetooth. On iPhone open this page in Bluefy or BLE Link; on desktop use Chrome / Edge.',
      'status.denied': 'Bluetooth device selection cancelled.',
      'btn.connect': 'Connect scale',
      'btn.disconnect': 'Disconnect',
      'btn.demo': 'Simulate a measurement',
      'live.weight': 'Weight',
      'live.stable': 'Stable',
      'live.fluctuating': 'Live',
      'live.impedance': 'Impedance',
      'live.waiting': 'Step on the scale',

      'debug.title': 'Debug log',
      'debug.empty': 'No entries yet',
      'debug.clear': 'Clear log',
      'debug.rawlog': 'Raw BLE data',
      'debug.rawnote': 'Records the raw hexadecimal bytes of every FFB2 notification and FFB1 write (with timestamps and parse type), kept locally. Export and send it back when reporting an issue.',
      'debug.exportRaw': 'Export raw data (JSON)',
      'debug.clearRaw': 'Clear raw data',
      'debug.rawcount': '{n} frames',
      'debug.rawempty': 'No raw data yet',
      'debug.rawexported': 'Raw data exported',

      'result.title': 'This measurement',
      'result.empty': 'Body-composition estimates appear here after a measurement.',
      'result.estimates': 'Weight and impedance come from the scale; body fat, lean mass and the rest are formula estimates, for reference only.',
      'result.fwref': 'Body fat and derived metrics use the vendor firmware formulas, matching the scale display; literature reference (Segal 1988): {ref}%',
      'result.segal': 'This record was produced by the previous algorithm (Segal 1988 literature formula) and is systematically offset from the scale display.',
      'metric.weight': 'Weight',
      'metric.bmi': 'BMI',
      'metric.fat': 'Body fat',
      'metric.lean': 'Lean mass',
      'metric.water': 'Body water',
      'metric.muscle': 'Muscle',
      'metric.bone': 'Bone mass',
      'metric.protein': 'Protein',
      'metric.imp': 'Impedance',
      'share.title': 'Log to Health',
      'share.btn': 'Share to Apple Health',
      'share.hint': 'In the share sheet pick “Shortcuts”, then your logging shortcut.',
      'share.copied': 'Data copied to clipboard — paste it into your shortcut.',
      'share.cancelled': 'Share cancelled.',
      'share.open': 'Open shortcut directly',
      'share.empty': 'Finish a measurement first.',
      'export.csv': 'Export CSV',
      'export.json': 'Export JSON',

      'profile.title': 'Profile',
      'profile.hint': 'Height, age and sex are used only for estimates, and stay in this browser.',
      'profile.height': 'Height',
      'profile.sex': 'Sex',
      'profile.male': 'Male',
      'profile.female': 'Female',
      'profile.birth': 'Birth year',
      'profile.placeholder.year': 'e.g. 1990',
      'profile.save': 'Save profile',
      'profile.saved': 'Profile saved.',
      'profile.incomplete': 'Height and birth year are required for estimates.',

      'history.title': 'History',
      'history.empty': 'No records yet. Measurements are stored locally in this browser.',
      'history.date': 'Time',
      'history.weight': 'Weight',
      'history.impedance': 'Imp.',
      'history.bmi': 'BMI',
      'history.fat': 'Body fat',
      'history.lean': 'Lean',
      'history.del': 'Delete',
      'history.share': 'Share',
      'history.clear': 'Clear all',
      'history.confirmClear': 'Delete all local records? This cannot be undone.',
      'history.confirmClear2': 'Tap again to confirm',
      'history.confirmDel': 'Delete this record?',
      'history.confirmDel2': 'Sure?',
      'history.trend': 'Last 30 weights',

      'help.title': 'Guide',
      'help.ios.title': 'Using it on iPhone',
      'help.ios.body': 'Safari on iOS does not support Web Bluetooth. Install Bluefy or BLE Link (free, Web-BLE-capable browsers) from the App Store and open this page in it. Adding the page to the Home Screen is recommended.',
      'help.shortcut.title': 'Shortcuts: write into Apple Health',
      'help.shortcut.body': '1. In the Shortcuts app create a shortcut named AFU Health. 2. Add “Get Dictionary from Input”, type JSON. 3. Add “Log Health Sample” actions for body mass (weight, kg), BMI (bmi), body fat percentage (bodyFat, %) and lean body mass (leanMass, kg), using the record’s date field. 4. Enable “Show in Share Sheet” in the shortcut’s details. After each measurement tap “Share to Apple Health” and pick Shortcuts → AFU Health.',
      'help.protocol.title': 'Protocol and sources',
      'help.protocol.body': 'The proprietary BLE protocol was reverse-engineered by the community: GATT service FFB0, notify characteristic FFB2, write characteristic FFB1; 20-byte 0xAC frames with D5=weight, D6=dual-frequency impedance ADCs (Z50/Z250), D8=history, D0=user-profile push. Body fat and derived metrics use the vendor firmware formulas (coefficient-identical to the reverse-engineered Xiaomi S400 firmware, verified against this scale), while Segal 1988 / Deurenberg 1991 are kept as literature reference values stored with each record. Protocol references: maoziban/smart-body-scale-android and Xuan-lprk/WeighTrace; firmware formulas from dckiller51/bodymiscale (Apache-2.0). This page is an independent implementation, not affiliated with either project.',
      'help.disclaimer.title': 'Notes and disclaimer',
      'help.disclaimer.body': 'The verified device model is AFU-WL-TZ-A1; other models or firmware are not guaranteed. Body fat, water, muscle and other values are estimates and not for medical use. Health write access is granted by you via system prompts.',
      'footer.note': 'Data stays in this browser (localStorage). Nothing is uploaded.',

      'toast.saved': 'Measurement saved',
      'toast.fallback': 'Saved (no impedance; body fat is the BMI fallback estimate)',
      'toast.deleted': 'Record deleted',
      'toast.demo': 'Simulated measurement injected',
      'unit.kg': 'kg',
      'unit.ohm': 'Ω',
    },
  };

  const LOCALE_OF = {
    'zh-Hans': 'zh-CN',
    'zh-Hant': 'zh-TW',
    en: 'en-GB',
  };

  function detect() {
    const langs = (navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || 'en']).map((l) => (l || '').toLowerCase());
    for (const l of langs) {
      if (l.startsWith('zh')) {
        return /tw|hk|hant|mo/.test(l) ? 'zh-Hant' : 'zh-Hans';
      }
      if (l.startsWith('en')) return 'en';
    }
    return 'en';
  }

  let current = null;

  function apply(lang) {
    current = lang;
    const dict = DICTS[lang] || DICTS['zh-Hans'];
    document.documentElement.lang = lang === 'en' ? 'en' : (lang === 'zh-Hant' ? 'zh-TW' : 'zh-CN');
    document.title = dict['doc.title'];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const v = dict[el.dataset.i18n];
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const v = dict[el.dataset.i18nAriaLabel];
      if (v != null) el.setAttribute('aria-label', v);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const v = dict[el.dataset.i18nTitle];
      if (v != null) el.setAttribute('title', v);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const v = dict[el.dataset.i18nPlaceholder];
      if (v != null) el.setAttribute('placeholder', v);
    });
    document.dispatchEvent(new CustomEvent('afu:languagechange', { detail: lang }));
  }

  global.AFUI18n = {
    dicts: DICTS,
    get locale() {
      return LOCALE_OF[current || detect()];
    },
    get language() {
      return current;
    },
    detect,
    t(key, vars) {
      const dict = DICTS[current] || DICTS['zh-Hans'];
      let s = dict[key] != null ? dict[key] : DICTS['zh-Hans'][key] || key;
      if (vars) {
        Object.keys(vars).forEach((k) => {
          s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
        });
      }
      return s;
    },
    apply,
  };
})(window);
