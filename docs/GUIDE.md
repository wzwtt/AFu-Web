# 使用与部署指南

本页配套 `index.html` 静态站点：浏览器直连 AFU-WL 体脂秤（Web Bluetooth），本地保存记录，经 iOS 快捷指令写入 Apple 健康。

## 一、iPhone 使用方法（主路径）

1. **装一个支持 Web Bluetooth 的浏览器**：iOS Safari 不支持 Web Bluetooth。App Store 免费安装 **Bluefy** 或 **BLE Link**，任选其一。
2. 用该浏览器打开部署后的页面地址（见下文部署节）。
3. 建议**添加到主屏幕**（分享 → 添加到主屏幕），之后像 App 一样全屏打开。
4. **确保厂商 App / 其他设备的蓝牙连接已断开**（秤同一时间只接受一个连接）。
5. 踩亮体脂秤 → 页面点「连接体脂秤」→ 在系统蓝牙选择器中选中你的秤 → 上秤。
6. 稳定 + 阻抗到手后自动保存，页面出现「本次结果」。

## 二、快捷指令：写入 Apple 健康（一次性配置，约 5 分钟）

测量完成后，页面把一条 JSON 交给快捷指令，由它写入健康。推荐用「分享面板」方式传递：

**创建快捷指令（命名为 `AFU Health`）：**

1. 快捷指令 App → 新建快捷指令 → 重命名为 `AFU Health`。
2. 添加动作「**获取词典输入**（Get Dictionary from Input）」→ 类型选 **JSON**。它接收页面分享来的 JSON。
3. 依次添加 4 个「**记录健康样本 / 添加样本**」动作：
   - **体重（Body Mass，公斤）**：`weight`（类型选「点 + 回车」→ 键入 `weight`）
   - **BMI**：`bmi`
   - **体脂率（Body Fat Percentage，%）**：`bodyFat`
   - **去脂体重（Lean Body Mass，公斤）**：`leanMass`
   - 每个样本的**日期/时间**用记录里的 `date` 字段（ISO 格式，健康 App 可识别）。
4. 打开快捷指令的信息（ⓘ）页 → 开启「**在共享面板中显示**」。
5. 首次运行时系统会请求写入健康的权限，允许即可。

**日常使用：** 称重完成 → 点页面上的「分享并写入 Apple 健康」→ 分享面板选「**快捷指令**」→ 选 `AFU Health`。完成。

JSON 字段一览（快捷指令里用到的 + 备用字段）：

| 字段 | 含义 | 单位 |
| --- | --- | --- |
| `weight` | 体重（秤直接测量） | kg |
| `bmi` | BMI（本地计算） | - |
| `bodyFat` | 体脂率（估算） | % |
| `leanMass` | 去脂体重（估算） | kg |
| `impedance` | 阻抗（秤直接测量；穿袜为 null） | Ω |
| `muscleMass` / `boneMass` / `waterPercent` / `proteinPercent` | 其他估算指标 | kg / kg / % / % |
| `date` | 测量时间（ISO 8601） | - |

**没有分享面板的备用方案：** 页面在分享失败时会把 JSON 复制到剪贴板（也可手动复制），快捷指令可以用「获取剪贴板」代替「获取词典输入」；或点「直接打开快捷指令」链接（`shortcuts://run-shortcut?name=AFU Health&input=text&text=...`），前提是快捷指令已按上述名字命名。

## 三、桌面 / Android

Chrome / Edge 直接打开页面即可，无需任何浏览器改造。功能相同，只是没有 Apple 健康写入目标（可改为记录 + 导出 CSV/JSON）。`file://` 协议无法使用 Web Bluetooth，本地调试请起一个本地服务：

```bash
cd AFu-Web
python -m http.server 8000
# 浏览器打开 http://localhost:8000
```

## 四、部署到 GitHub Pages

1. 新建 GitHub 仓库（如 `afu-scale`），把本目录全部内容推上去：

   ```bash
   git init
   git add .
   git commit -m "AFU scale web client"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/afu-scale.git
   git push -u origin main
   ```

2. 仓库 Settings → Pages → Source 选 `main` 分支 `/ (root)` → Save。
3. 1 分钟后访问 `https://<你的用户名>.github.io/afu-scale/`。
4. 手机用 Bluefy/BLE Link 打开该地址即可（HTTPS 自动满足 Web Bluetooth 的安全上下文要求；本站所有路径均为相对路径，子路径部署无需改动）。

## 五、协议与口径说明

- 已验证型号：**AFU-WL-TZ-A1**（category=2，subtype=7）。GATT 服务 `FFB0`，通知特征 `FFB2`，写入特征 `FFB1`（下发 D0 用户资料后秤才会测阻抗）。
- 体重与双频阻抗（Z50/Z250）来自秤；体脂率等指标采用**厂商固件公式**（与小米 S400 固件逆向系数同源，经实秤对拍与秤面显示一致），Segal 1988 / Deurenberg 1991 仅作为文献参考值随记录保存。估算值不用于医疗判断。
- 协议参考（社区逆向，无官方规格）：
  - https://github.com/maoziban/smart-body-scale-android
  - https://github.com/Xuan-lprk/WeighTrace
- 固件公式来源（Apache-2.0，RX14 逆向）：https://github.com/dckiller51/bodymiscale/issues/474
- 数据只存浏览器 localStorage，无任何上传。
