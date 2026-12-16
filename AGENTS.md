# AGENTS.md — 交接与开发约定

面向后续接手本仓库的 AI agent / 人类开发者。先读 `README.md`（学术级总览）与 `docs/GUIDE.md`（部署/快捷指令），本文件只讲「怎么继续干活」。

## 项目是什么（30 秒）

纯静态单页 Web 应用（无构建、无依赖、无服务端），经 Web Bluetooth 直连蚂蚁阿福 AFU-WL 体脂秤（实测型号 `AFU-WL-TZ-A1`），数据全存浏览器 localStorage，经 iOS 快捷指令写入 Apple 健康。线上：<https://afu.wcy.one>（GitHub Pages，仓库 <https://github.com/wzwtt/AFu-Web>，main 分支即生产）。

## 不可违反的硬约束（都是实秤踩出来的）

1. **D5 体重包的字节 8–9 绝不用于阻抗估算。** BIA 未开始时该字段是垃圾（实测落入 100–1500Ω 区间曾导致 69% 体脂的荒谬输出）。阻抗唯一可信来源是 **D6 包的 ADC 字段**。`protocol.js` 中 `wrapperImpedance` 仅作诊断探针（`d5ProbeImpedance`），不进估算链路。
2. **体脂率等主显示值用 `xiaomi_s400_fw` 算法**（`assets/js/bia.js`）：RX14 从小米 S400 固件逆向的厂商公式（Apache-2.0，经 bodymiscale#474），本仓库实秤对拍与秤面 22.4% 完全一致。Segal 1988 / Deurenberg 1991 **只作为文献参考值**（`refBodyFat`/`refAlgorithm`）随记录保存，两者系统差约 −6.9pt（手-脚四极 vs 脚-脚双极的硬件几何错配）。**不要把 Segal 调回主算法**。
3. **双频 ADC 归位规则**：D6 两路 ADC 取较大者为 Z50（50kHz，低频恒大于高频），较小者为 Z250。单路时 Z250:=Z50。体脂率只吃 Z50。
4. **禁止 `window.confirm` / `alert` / `prompt`。** Bluefy/BLE Link（WKWebView 壳）与 Flatpak 浏览器会静默吞掉原生对话框并返回 false，按钮就「死」了。确认交互一律用 `armTwoStepConfirm`（页面内两步确认，见 `app.js`）。
5. **D6 包伴随体重在字节 10–12**（base-0x68 三字节，与 D5 同款编码），不是旧文档说的 9–12 位 32 位字——实秤 dump 证实（旧读法得 14.26kg，正确为 79.8kg）。`protocol.js` 里保留了旧读法作 fallback。

## 协议速查（细节看 `protocol.js` 头注释与 README §3）

- GATT：服务 `0xFFB0` / 通知 `0xFFB2` / 写入 `0xFFB1`。
- 20 字节 `0xAC` 包装帧，操作码在字节 18：`D5`=体重（字节 3–5 编码，状态字节 6，`0x02`=稳定锁定）、`D6`=双频 ADC（字节 2=计数，4..=大端对；字节 10–12 伴随体重）、`D8`=历史（含秤自存阻抗于字节 11–12，另 13–16 有 4 字节保留区，**尚未验证是否回传厂商算好的指标**）、`DF`=设置。
- `D0` 用户资料命令（20 字节，校验和=Σ[2..18] mod 256）写入 FFB1，秤收到才开始阻抗测量。连接后自动发一次；用户改资料且在线时补发。
- 测量状态机：`idle→connecting→connected→measuring→stable`；稳定体重+有效 D6 → 保存；稳定后 8 秒无 D6（穿袜等）→ Deurenberg 回退保存并弹提示；离秤（<1kg）重置会话。

## 代码地图

| 文件 | 职责 | 注意 |
| --- | --- | --- |
| `index.html` | 唯一页面，语义结构 + data-i18n 标记 | 新 UI 元素必须同步三语词条与 `app.js` 的 `els` 映射 |
| `assets/js/protocol.js` | 帧解析/编码、D0 命令、模拟帧编码器 | 改字节语义必须先有实秤 dump 证据；含 `encodeWeightPacket`/`encodeImpedancePacket` 供测试 |
| `assets/js/bia.js` | 算法层 | Apache-2.0 归属声明在文件头，**不许删**；改公式前先读 README §4 |
| `assets/js/ble.js` | `ScaleLink`：设备选择、GATT 连接（3 次退避重试+20s 超时）、订阅、D0 写入、`onTx` 钩子 | 失败提示走 `status.connectfail` 词条 |
| `assets/js/app.js` | 状态机、记录、原始 dump（800 帧环形缓冲）、导出、分享、两步确认 | `KEYS` 定义全部 localStorage 键 |
| `assets/js/i18n.js` | zh-Hans / zh-Hant / en 三语字典 | **加词条必须三语同步加**，漏一个会显示原始键名 |
| `assets/css/style.css` | 设计系统（CSS 变量、明暗主题） | 布局用 `minmax(0,1fr)` 网格轨道，防止表格撑破视口 |
| `sw.js` | 离线缓存 | HTML/CSS/JS 为 network-first；改缓存逻辑注意 GitHub Pages CDN 有分钟级传播延迟 |
| `docs/GUIDE.md` | 用户手册（部署、快捷指令配方） | |

## 本地测试（必做流程）

```powershell
python -m http.server 8765 --directory C:\Users\wcy\Desktop\AFu-Web
# 浏览器/Playwright 开 http://localhost:8765/
```

- `file://` 无法测（Web Bluetooth 需安全上下文）。
- 「模拟一次测量」按钮走**与真实蓝牙同一条 handlePacket 生产路径**（src='sim' 标记），可全程无秤自测；Simulate 注入双频 500/460Ω。
- 协议用例（README §9.1 有 T1–T12 清单）：在页面 console 调 `AFUProtocol.parsePacket(...)` 断言；真实 dump 样例帧（T11/T12）是回归基准。
- 算法对拍：`AFUBIA.computeBodyComposition({weight:79.8,heightCm:177,age:24,sex:'male',adcs:[465,415]})` 必须返回 `bodyFat: 22.4`——这是实秤校准点，动了 `bia.js` 先跑这个。
- 改动后必须：`node --check assets/js/*.js` 全过 + 浏览器 console 零 error/warning + 移动端 390px 无横向溢出。

## 部署（main 即生产）

```powershell
git add -A
git commit -S -m "..."   # GPG 签名提交（见下）
git push origin main
# Pages 自动构建；必要时触发：
# POST /repos/wzwtt/AFu-Web/pages/builds （token 从 git credential fill 取）
```

验证线上时注意 GitHub Pages CDN 分钟级传播：不同 JS 文件新旧混载会出现「按钮文案显示 i18n 键名」现象，等一两分钟或强刷。

## Git 约定

- **GPG 签名提交**：`git config gpg.program "C:\Program Files\GnuPG\bin\gpg.exe"`、`user.signingkey 6BD3C7ACE0A174C7`、`commit.gpgsign true`（仓库已配好）。签名失败常是 gpg-agent socket 重启，重试一次即可。
- **远端仓库是 SHA-256 对象格式**（GitHub 仓库创建时选定）——本地 `.git` 已重建为 sha256，**不要**用别的 SHA-1 仓库推。
- 提交信息格式：`type: 简述`（feat/fix/docs），正文写「为什么」与验证方式。英文。
- 行尾：`.gitattributes` 已设 `* text=auto eol=lf`。

## 许可证

- 仓库整体 **GPL-3.0**。`bia.js` 的 `xiaomi_s400_fw` 部分为 Apache-2.0 衍生（RX14/bodymiscale），GPL 可吸收并已在文件头保留声明；**新增第三方代码先查许可证相容性**。

## 已知待办 / 开放问题

1. **D8 保留区验证**：称重结束后保持连接 30 秒再断开，导出原始 dump，看 D8 字节 13–16 是否回传厂商算好的体脂率等指标；若是，可直接显示原值（优于公式）。
2. **多指标实秤复核**：目前只对拍过体脂率（22.4% 精确一致）；水分/骨量/肌肉量与秤面 App 的一致性未复核（固件有「阻抗平滑」行为，连续称重可能有小差）。
3. Flatpak Edge 蓝牙连接问题加了重试+超时（bd3df3e），**用户尚未反馈重测结果**；若三次尝试全超时则是 flatpak portal 蓝牙权限问题，非本仓库可修。
4. iOS 快捷指令写入路径未在实体设备端到端验证过（需用户手动按 GUIDE.md §二配置后实测）。
5. `KEYS.adc`（afu.adc.v1）与 ADC 手动选择器已废弃移除，localStorage 里可能有残留键——无害，未来做数据迁移时一并清理。
