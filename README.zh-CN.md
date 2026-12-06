# AFu-Web — AFU-WL 体脂秤的 Web Bluetooth 客户端

[English](README.md) | **简体中文**

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Deployment](https://img.shields.io/badge/deployment-GitHub%20Pages-teal)](https://afu.wcy.one)
[![Standards](https://img.shields.io/badge/platform-Web%20Bluetooth%2C%20PWA-informational)](#2-系统总览)

## 摘要

*AFu-Web* 是一个静态单页 Web 应用，通过 W3C **Web Bluetooth API** 与蚂蚁阿福 `AFU-WL` 系列体脂秤直接进行低功耗蓝牙（BLE）通信，全程不依赖厂商私有 App、不注册厂商账号、不含任何服务端组件。应用从秤的未公开 GATT 服务中获取实测体重与生物电阻抗，依据已发表的生物电阻抗分析（BIA）回归方程推导身体成分估计值，将测量记录持久化于浏览器本地存储，并通过 iOS **快捷指令**自动化机制把结果写入 **Apple 健康**——从而完全绕开 App Store 分发渠道。本文档描述逆向所得的链路协议、数值算法及其出处、数据模型、验证方法与系统局限。

---

## 1. 背景与动机

`AFU-WL-TZ-A1` 体脂秤是一款廉价消费级设备，其测量数据按设计只能通过厂商封闭的移动应用读取：该应用强制注册账号，将用户生理数据留存于厂商云生态，且不提供任何数据导出能力。社区已有两个逆向工程项目应对这一数据封闭：

- [`maoziban/smart-body-scale-android`](https://github.com/maoziban/smart-body-scale-android) —— 原生 Android（Kotlin/Jetpack Compose）客户端；
- [`Xuan-lprk/WeighTrace`](https://github.com/Xuan-lprk/WeighTrace) —— 原生 iOS/iPadOS/macOS（SwiftUI/CoreBluetooth）客户端，GPL-3.0。

两者均为平台原生实现。本工作追求不同的部署形态：**零安装、基于标准的 Web 客户端**。选择 Web 平台的理由有三：

1. **分发自由。** 静态页面发布于任意 HTTPS 源即开即用，无需安装、无需应用商店审核、无需平台特定打包。尤其在 iOS 上——App Store 审核与 HealthKit entitlement 管理对爱好者级分发构成门槛——Web 客户端配合快捷指令自动化即可在不触碰 App Store 的情况下写入 Apple 健康。
2. **跨平台覆盖。** Web Bluetooth API 在 Chromium 内核的桌面与 Android 浏览器上原生可用；iOS 上可经由支持 Web BLE 的第三方浏览器（Bluefy、BLE Link）运行。
3. **可验证的隐私。** 全部测量数据保留在浏览器 `localStorage` 中；除静态资源本身外，应用运行时不发起任何网络请求。

## 2. 系统总览

### 2.1 架构

```mermaid
flowchart LR
  subgraph BLE["AFU-WL 体脂秤（BLE 外设）"]
    ADV["广播\n（名称前缀 AFU-WL，Service Data 0x27AC）"]
    FFB0["GATT 服务 0xFFB0"]
    FFB1["特征 0xFFB1（写入）"]
    FFB2["特征 0xFFB2（通知）"]
  end
  subgraph Browser["静态 SPA（单源，HTTPS）"]
    LINK["ble.js — ScaleLink\ngatt 连接 / 订阅"]
    PARSER["protocol.js — 帧解析与编解码"]
    BIA["bia.js — Segal 1988 / Deurenberg 1991"]
    APP["app.js — 状态、界面、持久化"]
    LS[("localStorage")]
    I18N["i18n.js — 简体 / 繁体 / 英文"]
  end
  subgraph HOST["iOS 宿主"]
    SHARE["Web Share API\n（系统分享面板）"]
    SC["快捷指令自动化\n“AFU Health”"]
    HK[("Apple 健康")]
  end
  ADV --> LINK
  LINK --> FFB0
  FFB2 -->|通知| PARSER
  LINK -->|D0 用户资料命令| FFB1
  PARSER --> APP
  APP --> BIA
  APP --> LS
  APP --> SHARE
  SHARE --> SC --> HK
```

### 2.2 模块清单

| 文件 | 职责 |
| --- | --- |
| `index.html` | 语义化文档结构；卡片式布局；ARIA 地标 |
| `assets/css/style.css` | 设计系统：CSS 自定义属性、明暗双主题、响应式网格（`minmax(0,1fr)` 轨道）、`prefers-reduced-motion` 处理 |
| `assets/js/protocol.js` | 字节级编解码：帧解析（三种容忍帧型）、ADC 归一化、`D0` 用户资料命令编码器、模拟帧编码器 |
| `assets/js/bia.js` | 身体成分估算（Segal 1988 主公式，Deurenberg 1991 回退） |
| `assets/js/ble.js` | `ScaleLink` 类：设备选择、GATT 连接、通知订阅、特征写入 |
| `assets/js/app.js` | 应用状态、测量状态机、持久化、渲染、分享、导出 |
| `assets/js/i18n.js` | 三语言词典与自动语言协商 |
| `manifest.webmanifest`、`sw.js`、`assets/img/icon.svg` | PWA 可安装性与离线缓存 |
| `docs/GUIDE.md` | 使用手册：iOS 设置、快捷指令配方、部署 |

### 2.3 运行条件

- **安全上下文**（HTTPS 或 `localhost`），Web Bluetooth API 的强制要求。
- 支持 Web Bluetooth 的浏览器：Android/Windows/macOS/Linux 上的 Chrome/Edge/Chromium；iOS 上为 **Bluefy** 或 **BLE Link**（WebKit Safari 未实现 `navigator.bluetooth`）。
- 实体秤型号 **AFU-WL-TZ-A1**（型号特异性见[第 10 节](#10-局限性)）。

## 3. 逆向所得的 BLE 协议

以下协议**非厂商公开**，而是由两个独立社区实现及其协议笔记重构而来，因此属于经验性事实，可能随固件变动。不存在官方规范；下表字节语义已与两份参考实现交叉核对。

### 3.1 广播与发现

已验证设备的广播内容：

| 字段 | 实测值 |
| --- | --- |
| 本地名称 | `AFU-WL-TZ-A1`（前缀 `AFU-WL`） |
| 设备类别 / 子类型 | category `2`（体脂秤），subtype `7` |
| 服务 UUID | `0xFFB0` |
| Service Data | UUID `0x27AC`，携带 `0xAC` 帧头负载 |
| Manufacturer Data | Apple iBeacon 帧（同时广播） |

在 iOS Core Bluetooth 上，协议识别负载可由 Service Data 重构为 `AC 27 ‖ payload`。Web 客户端**不**依赖广播解析进行识别，而是依赖 Web Bluetooth 选择器的名称前缀与服务过滤（见 §3.6）——在用户手势介导的选择模型下，这是务实的等价做法。

### 3.2 GATT 剖面

| 角色 | UUID | 属性 | 功能 |
| --- | --- | --- | --- |
| 服务 | `0xFFB0` | — | 厂商私有测量服务 |
| 特征 | `0xFFB2` | 读取、**通知** | 测量帧（以下全部数据） |
| 特征 | `0xFFB1` | **写入** | 命令输入（用户资料初始化） |

### 3.3 帧型分类

客户端在 `0xFFB2` 上容忍三种帧型，按优先级排列：

1. **包装帧** —— 20 字节，`0xAC` 帧头，字节 18 为操作码。这是已验证固件发出的形状。
2. **传统裸操作码帧** —— `0xD5`/`0xD6`/`0xD8`/`0xDF` 帧头，字节 1–4 携带 32 位负载字（第 31 位为稳定标志，第 0–17 位为以克为单位的体重）。
3. **偏移短帧** —— 在较短的缓冲区内任意偏移处出现 `0xAC` 帧头，如 Android 参考实现（`AFUPacketParser.kt`）所解析，体重与阻抗位于帧内相对偏移 3–5 与 8–9。

不满足上述任一形状的帧将被记入日志并丢弃。

### 3.4 体重包（`0xD5`）

包装帧布局：

| 偏移 | 长度 | 含义 |
| --- | --- | --- |
| 0 | 1 | 帧魔数 `0xAC` |
| 1–6 | 6 | 设备 MAC 地址（小端序） |
| 3–5 | 3 | 编码体重（见下） |
| 6 | 1 | 状态：`0x00`/`0x01` 实时，`0x02` **稳定锁定**，`0x03`–`0x05` 阻抗测量中/完成 |
| 8–9 | 2 | 辅助阻抗，大端（`0x0000`/`0xFFFF` ⇒ 未测得） |
| 18 | 1 | 操作码 `0xD5` |

体重编码（24 位，以大端三字节表示，含 `0x68` 基准偏移）：

$$
\mathrm{raw} = (b_3 - \mathtt{0x68})\cdot 65536 + b_4\cdot 256 + b_5,
\qquad
m = \frac{\mathrm{raw}}{1000}\ \mathrm{kg}
$$

算例（取自 Android 参考仓库 README）：字节 `AC 29 00 69 40 82 02 … 05 40 … D5` 得

$$
(\mathtt{0x69} - \mathtt{0x68})\cdot 65536 + \mathtt{0x40}\cdot 256 + \mathtt{0x82} = 82050
\quad\Rightarrow\quad
m = 82.05\ \mathrm{kg},
$$

状态 `0x02`（稳定），阻抗 $\mathtt{0x0540} = 1344\ \Omega$ 。本客户端精确复现该解码（验证用例 T1，§9）。

结构性健全性校验用于防止误解析同样使用 `0xAC` 魔数的外来帧（如 Yolanda 系体重秤）：体重高字节必须落在 `0x68..0x6E`（对应 0–400 kg 量程），状态字节不得超过 `0x05`。

### 3.5 阻抗包（`0xD6`）

| 偏移 | 长度 | 含义 |
| --- | --- | --- |
| 2 | 1 | ADC 计数 *n* |
| 4 … 4+2n | 2n | 原始 ADC 值，大端字节对 |
| 9–12 | 4 | 伴随的编码体重（32 位，& `0x3FFFF`，/1000） |
| 18 | 1 | 操作码 `0xD6` |

秤会上报**两路模数转换通道**，其物理含义（电极对、频率）*尚未确认*。沿用 WeighTrace 的处理：两路均保留、不偏好任何一路，选取首个落入 100–1500 Ω 生理窗口的值用于估算。

**ADC 归一化**（逐字沿用 WeighTrace 的 `AFUPacket.normalizeImpedances`）：

- 恰有 5 路 ADC 时，重排为 $[a_4, a_0, a_1, a_2, a_3]$ ；
- 单路 ADC ≥ 1500 时按

$$
z = \frac{(\mathrm{adc} - 1000) + 10\,m\,(-0.4)}{0.6 \cdot 10}
$$

换算，其中 $m$ 为伴随的体重（kg）。

落在 $[100,\ 1500]\ \Omega$ 之外的值视为不可用；`0x0000`/`0xFFFF` 哨兵值同样表示采集失败（如穿袜、电极未接触）。

`0xD8`（历史测量）与 `0xDF`（设置）帧可识别但暂不导入。

### 3.6 用户资料命令（`0xD0`）

经验事实：秤在主机向 `0xFFB1` 写入 20 字节的资料初始化命令之前不会开始阻抗测量。命令布局（与 WeighTrace 的 `profileCommand` 一致）：

| 偏移 | 含义 |
| --- | --- |
| 0–1 | `AC 27` |
| 2–5 | Unix 时间戳，大端 |
| 6 | 时区（相对 GMT 的 15 分钟刻度数） |
| 7–8 | `00 01` |
| 9 | 身高（cm） |
| 10–11 | `00 00` |
| 12 | 年龄（岁） |
| 13 | 性别（`0x01` 男，`0x02` 女） |
| 14–17 | `00 00 00 03` |
| 18 | `00` |
| 19 | 校验和： $\left(\sum_{i=2}^{18} b_i\right) \bmod 256$ |

客户端在连接建立时（以及连接期间资料变更时）发送此帧。

**设备选择**使用 `navigator.bluetooth.requestDevice`，过滤条件为 `filters: [{services:[0xFFB0]}, {namePrefix:'AFU'}]` 与 `optionalServices: [0xFFB0]`。由于选择器要求用户手势、且外设仅在唤醒后才广播，界面引导操作者先踩亮秤再连接。

### 3.7 测量状态机

客户端维护五阶段推进（即界面的「阶段轨道」）：`待机 → 连接中 → 已连接 → 测量中 → 已稳定`。当稳定体重（`0x02`）与有效阻抗（D6）同时具备时完成一次测量；若稳定后 4 秒内未收到 D6（如穿袜），则以无阻抗的回退公式保存测量。离秤（体重 < 1 kg）会重置会话并重新武装保存逻辑。

## 4. 身体成分估算

秤不回传身体成分量，只回传体重与阻抗。本客户端产出的全部身体成分数字均为**已发表回归方程的估计值**，界面亦如此标注。

### 4.1 主估计器 — Segal 等（1988）

去脂体重（FFM）由按性别分段的两段线性回归估计，自变量为身高平方、阻抗、体重与年龄。以下系数即 WeighTrace（`BodyAlgorithm.swift`）所用系数，此处完整列出以便审计：

**男性** —— 主方程：

$$
\mathrm{FFM} = 9.33285 + 0.00066360\,H^{2} - 0.02117\,R + 0.62854\,W - 0.12380\,A,
$$

当初始估计满足 $100\,(W - \mathrm{FFM})/W \ge 20$ （即初始体脂 ≥ 20%）时，改用第二段方程：

$$
\mathrm{FFM} = 14.52435 + 0.00088580\,H^{2} - 0.02999\,R + 0.42688\,W - 0.07002\,A
$$

**女性** —— 主方程：

$$
\mathrm{FFM} = 10.43485 + 0.00064602\,H^{2} - 0.01397\,R + 0.42087\,W,
$$

当 $100\,(W - \mathrm{FFM})/W \ge 30$ （即初始体脂 ≥ 30%）时：

$$
\mathrm{FFM} = 9.37938 + 0.00091186\,H^{2} - 0.01466\,R + 0.29990\,W - 0.07012\,A
$$

其中 $H$ 为身高（cm）、 $R$ 为阻抗（Ω）、 $W$ 为体重（kg）、 $A$ 为年龄（岁）。算得的 FFM 被截断至 $[0.35\,W,\ 0.97\,W]$ ；体脂率

$$
\mathrm{BF}\% = 100\,\frac{W - \mathrm{FFM}}{W}
$$

再截断至性别特异生理下限（男 3%、女 8%）与 60% 上限。

### 4.2 回退估计器 — Deurenberg 等（1991）

无有效阻抗时：

$$
\mathrm{BF}\% = 1.20\,\mathrm{BMI} + 0.23\,A - 10.8\,S - 5.4,
$$

其中 $S = 1$ （男）/ $S = 0$ （女）， $\mathrm{BMI} = W/H^{2}$ （国际单位制）。

### 4.3 派生比例模型

其余指标沿用 WeighTrace 的固定比例分解——这是**粗略启发式模型，并非独立测量**：骨量占比男 4.5%、女 4.0%；肌肉占比 $\mathrm{clamp}(100 - \mathrm{BF}\% - \mathrm{bone}\%, 20, 95)$ ；水分 $\mathrm{clamp}(0.70\,(100 - \mathrm{BF}\%), 25, 80)$ ；蛋白质 $\mathrm{clamp}(0.238\,(100 - \mathrm{BF}\%), 5, 35)$ ；各绝对量乘以 $W$ 得出。

### 4.4 出处与效度警示

Segal 方程于 1988 年在成年人群中完成交叉验证；对儿童、青少年、运动员与老年人的估计存在系统性偏差。Deurenberg 公式相对参考方法的标准误约为 4–5 个体脂百分点。比例模型则完全不是回归推导的。因此所有输出在界面均标注估计器版本（`segal_1988` / `deurenberg_1991`）、按记录持久化，并明确声明非医疗用途。

## 5. 数据管理与隐私

记录存于 `localStorage` 键 `afu.history.v1`，模式如下：

```json
{
  "id": "1796540369493-s5phj6",
  "date": "2026-12-06T06:59:29.493Z",
  "weight": 67.4, "impedance": 500,
  "bmi": 23.3, "bodyFat": 17.2, "leanMass": 55.8,
  "muscleMass": 52.8, "boneMass": 3.0,
  "waterPercent": 58.0, "proteinPercent": 19.7,
  "algorithm": "segal_1988",
  "adcIndex": 0, "rawAdcs": [500]
}
```

导出提供 RFC 4180 CSV（带 BOM）与规范 JSON 两种格式。应用**运行时不发起任何网络请求**（静态资源本身除外）；无统计、无账号、无同步机制。离线能力由 Service Worker 提供，其代码资源（HTML/CSS/JS）采用 **network-first** 策略，确保部署更新即时生效、离线时回退缓存。

## 6. 经快捷指令写入 Apple 健康

写入路径刻意绕开应用分发：

1. Web 客户端把选中测量序列化为 JSON 文档（模式见 §5）并交给 **Web Share API**（`navigator.share`），在 iOS 上唤起系统分享面板。
2. 一次性由用户创建的**快捷指令**自动化（`AFU Health`）接收分享文本（「获取词典输入」，JSON 类型），并通过「记录健康样本」动作写入至多四个量：体重（`weight`，kg）、BMI（`bmi`）、体脂率（`bodyFat`，%）、去脂体重（`leanMass`，kg），日期取记录中的 `date` 字段。
3. 历史表格中每行提供分享按钮，并备有 `shortcuts://run-shortcut?name=AFU%20Health&input=text&text=…` 深链回退；在无 `navigator.share` 的浏览器上，负载复制到剪贴板。

健康写入权限经由系统同意对话框一次性授予；Web 客户端本身不持有任何健康 entitlement。

## 7. 国际化与无障碍

- 三语言（`zh-Hans`、`zh-Hant`、`en`），依据 `navigator.languages` 自动协商，支持持久化的手动覆盖；`document.documentElement.lang` 与文档标题保持一致；日期经 `Intl.DateTimeFormat` 渲染。
- 自 320 px 起响应式：小视口单列网格且轨道为 `minmax(0, 1fr)`（防止长表格撑大隐式网格轨道），≥ 960 px 双列布局；< 640 px 时折叠次要表格列。
- 无障碍：跳转链接、ARIA 地标、带标签的控件、`aria-live` 状态播报、可见焦点环、尊重 `prefers-reduced-motion`、`prefers-color-scheme` 感知主题（含手动覆盖）与打印样式表。

## 8. 部署

站点经 **GitHub Pages** 部署于自定义域名 **`afu.wcy.one`**（DNS `CNAME → wzwtt.github.io`，仓库根目录含 `CNAME` 文件）。全部资源引用为相对路径，故整个包可迁移至任意子路径源。本地开发需 HTTP 服务（`python -m http.server`），因为 `file://` 源不满足安全上下文要求。

## 9. 验证

开发期间没有实体秤可用；因此验证分两层进行，且如实披露硬件验证的缺失。

### 9.1 协议一致性用例

在真实浏览器中对 `assets/js/protocol.js` 执行了十个用例：

| # | 用例 | 期望 | 结果 |
| --- | --- | --- | --- |
| T1 | README 样例帧 `AC 29 00 69 40 82 02 … 05 40 … D5` | 82.05 kg，稳定，1344 Ω | ✔ |
| T2 | 传统裸 `D5` 帧 | 70.00 kg，不稳定 | ✔ |
| T3 | 偏移短帧（0xAC 在偏移 1） | 70.00 kg，稳定，500 Ω | ✔ |
| T4 | `D0` 资料命令，H=170，A=36，男 | 20 字节； $\left(\sum_{i=2}^{18} b_i\right) \bmod 256$ 校验和正确；字段位置正确 | ✔ |
| T5 | 5 路 ADC 归一化 `[300,310,320,330,480]` | 重排为 `[480,300,310,320,330]` | ✔ |
| T6 | 单路高值 ADC 2500，体重 70 kg | 203.33 Ω | ✔ |
| T7 | Deurenberg 回退（女，55 kg，160 cm，30 岁） | BMI 21.5，体脂 27.3% | ✔ |
| T8 | Segal 女性（55 kg，160 cm，480 Ω，30 岁） | 体脂 21.1%，去脂 43.4 kg | ✔ |
| T9 | 外来 `0xAC` 帧，体重高字节 `0xDA` | 拒绝 | ✔ |
| T10 | 穿袜帧，阻抗 `0x0000` | 阻抗 = null | ✔ |

### 9.2 模拟端到端

向生产报文路径注入合成测量（四个 D5 体重帧模拟上秤波动并在 67.4 kg 稳定，随后一个携带 500 Ω ADC 的 D6 帧）。完整管线——解析 → 估算 → 持久化 → 渲染（读数、指标网格、历史表格、趋势线、每行分享链接）——在桌面（1280 px）与移动（390 px）视口、三种语言、明暗两种主题下以**零控制台错误与警告**完成。`D0` 编码器的校验和经独立验证。

### 9.3 待完成的硬件验证

以下各项在获得设备前保持未验证状态：(i) `FFB2` 通知字节与量产固件的一致性；(ii) `FFB1` 写入接受度与阻抗测量触发；(iii) BLE 选择器对实际广播的过滤行为；(iv) iOS 实体设备上快捷指令写入路径。应用内置调试日志（`0xAC` 帧十六进制转储）用于支持与参考实现的现场比对。

## 10. 局限性

1. **型号特异性。** 协议事实建立于 `AFU-WL-TZ-A1`（category 2，subtype 7）。其他阿福/沃莱/Fitdays/Icomon 硬件可能共用 `0xAC` 帧型而字段语义不同；解析器的健全性校验对这类帧会拒绝而非误读。
2. **估计器效度。** 见 §4.4；输出不是医疗测量，亦不可与厂商应用数值比较——后者可能使用不同或私有方程。
3. **iOS 浏览器依赖。** iOS 上需第三方 Web BLE 浏览器；Safari 未实现 Web Bluetooth。
4. **单连接约束。** 此类 BLE 外设同一时间服务一个主机；称重前须断开厂商应用及其他客户端。
5. **无后台运行。** 测量期间页面须保持前台；这是 Web 平台蓝牙权限模型的固有约束。

## 11. 许可证

本项目以 **GNU GPL v3.0** 授权（见 [LICENSE](LICENSE)）。选择 GPL 是审慎决定：身体成分算法（§4）移植自 [`Xuan-lprk/WeighTrace`](https://github.com/Xuan-lprk/WeighTrace) 的 `BodyAlgorithm.swift`（GPL-3.0 作品），本衍生作品因此以同等 copyleft 条款分发。其构建所依赖的协议知识向两个参考项目致谢；本仓库为独立实现，与厂商及上述项目均无隶属关系。

## 12. 参考文献

1. Segal KR, Van Loan M, Fitzgerald P, Hodgdon JA, Van Itallie TB. *Lean body mass estimation by bioelectrical impedance analysis: a four-site cross-validation study.* Am J Clin Nutr. 1988;48(1):7–15. PMID 3337041.
2. Deurenberg P, Weststrate JA, Seidell JC. *Body mass index as a measure of body fatness: age- and sex-specific prediction formulas.* Br J Nutr. 1991;65(2):105–114. doi:10.1079/BJN19910073.
3. W3C. *Web Bluetooth API*（社区组草案报告）. https://webbluetoothcg.github.io/web-bluetooth/
4. maoziban. *smart-body-scale-android*（Android 参考实现）. https://github.com/maoziban/smart-body-scale-android
5. Xuan-lprk. *WeighTrace*（iOS/macOS 参考实现与协议笔记）. https://github.com/Xuan-lprk/WeighTrace

---

*本项目为独立的非官方客户端，与设备厂商无任何隶属、背书或支持关系。不提供任何担保；详见 GNU GPL 第 15–16 条。*
