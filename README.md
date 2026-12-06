# AFu-Web — A Web Bluetooth Client for the AFU-WL Body-Composition Scale

**English** | [简体中文](README.zh-CN.md)

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Deployment](https://img.shields.io/badge/deployment-GitHub%20Pages-teal)](https://afu.wcy.one)
[![Standards](https://img.shields.io/badge/platform-Web%20Bluetooth%2C%20PWA-informational)](#2-system-overview)

## Abstract

*AFu-Web* is a static, single-page web application that communicates directly with the Ant Afu (蚂蚁阿福) `AFU-WL` series body-composition scale over Bluetooth Low Energy (BLE) using the W3C **Web Bluetooth API**, without the vendor's proprietary mobile application, without any vendor account, and without any server-side component. The application acquires the measured body mass and bioelectrical impedance from the scale's undocumented GATT service, derives a set of body-composition estimates from published bioelectrical-impedance-analysis (BIA) regression equations, persists measurements in the browser's local storage, and offers an interoperable pathway for ingesting the resulting records into **Apple Health** by way of the iOS **Shortcuts** automation mechanism — thereby avoiding the App Store distribution channel entirely. This document describes the reverse-engineered link-layer protocol, the numerical algorithms and their provenance, the data model, the verification methodology, and the limitations of the system.

---

## 1. Background and motivation

The `AFU-WL-TZ-A1` body-composition scale is an inexpensive consumer device whose measurements are, by design, accessible only through the vendor's closed mobile application. The application requires account registration, retains the user's physiological data within the vendor's cloud ecosystem, and provides no data-export facility. Two community-maintained, reverse-engineering projects have previously addressed this lock-in:

- [`maoziban/smart-body-scale-android`](https://github.com/maoziban/smart-body-scale-android) — a native Android (Kotlin/Jetpack Compose) client;
- [`Xuan-lprk/WeighTrace`](https://github.com/Xuan-lprk/WeighTrace) — a native iOS/iPadOS/macOS (SwiftUI/CoreBluetooth) client, GPL-3.0.

Both are *platform-native* implementations. The present work pursues a different deployment posture: a **zero-install, standards-based web client**. The web platform is attractive for three reasons:

1. **Distribution freedom.** A static page published on any HTTPS origin runs immediately, without installation, review, or platform-specific packaging. On iOS in particular, where App Store review and HealthKit entitlement management present barriers for hobby-scale distribution, a web client combined with the *Shortcuts* automation framework can write to Apple Health without any App Store involvement.
2. **Cross-platform reach.** The Web Bluetooth API is available on Chromium-based desktop and Android browsers out of the box; on iOS it is available through third-party Web-BLE-capable browsers (Bluefy, BLE Link).
3. **Verifiable privacy.** All measurement data remain in the browser's `localStorage`; the application performs no network egress beyond the static assets themselves.

## 2. System overview

### 2.1 Architecture

```mermaid
flowchart LR
  subgraph BLE["AFU-WL scale (BLE peripheral)"]
    ADV["Advertisement\n(name prefix AFU-WL, service data 0x27AC)"]
    FFB0["GATT service 0xFFB0"]
    FFB1["Characteristic 0xFFB1 (write)"]
    FFB2["Characteristic 0xFFB2 (notify)"]
  end
  subgraph Browser["Static SPA (single origin, HTTPS)"]
    LINK["ble.js — ScaleLink\ngatt.connect / subscribe"]
    PARSER["protocol.js — frame parser & codec"]
    BIA["bia.js — Segal 1988 / Deurenberg 1991"]
    APP["app.js — state, UI, persistence"]
    LS[("localStorage")]
    I18N["i18n.js — zh-Hans / zh-Hant / en"]
  end
  subgraph HOST["iOS host"]
    SHARE["Web Share API\n(share sheet)"]
    SC["Shortcuts automation\n“AFU Health”"]
    HK[("Apple Health")]
  end
  ADV --> LINK
  LINK --> FFB0
  FFB2 -->|notifications| PARSER
  LINK -->|D0 profile command| FFB1
  PARSER --> APP
  APP --> BIA
  APP --> LS
  APP --> SHARE
  SHARE --> SC --> HK
```

### 2.2 Module inventory

| File | Responsibility |
| --- | --- |
| `index.html` | Semantic document structure; card-based layout; ARIA landmarks |
| `assets/css/style.css` | Design system: CSS custom properties, light/dark themes, responsive grid (`minmax(0,1fr)` tracks), `prefers-reduced-motion` handling |
| `assets/js/protocol.js` | Byte-level codec: frame parsing (three tolerated frame shapes), ADC normalization, `D0` profile-command encoder, simulation encoders |
| `assets/js/bia.js` | Body-composition estimation (Segal 1988 primary, Deurenberg 1991 fallback) |
| `assets/js/ble.js` | `ScaleLink` class: device selection, GATT connection, notification subscription, characteristic writes |
| `assets/js/app.js` | Application state, measurement state machine, persistence, rendering, sharing, export |
| `assets/js/i18n.js` | Three-locale dictionary with automatic language negotiation |
| `manifest.webmanifest`, `sw.js`, `assets/img/icon.svg` | PWA installability and offline caching |
| `docs/GUIDE.md` | Operator's manual: iOS setup, Shortcuts recipe, deployment |

### 2.3 Runtime requirements

- A **secure context** (HTTPS or `localhost`), as required by the Web Bluetooth API.
- A Web-Bluetooth-capable browser: Chrome/Edge/Chromium on Android, Windows, macOS, Linux; on iOS, **Bluefy** or **BLE Link** (WebKit Safari does not implement `navigator.bluetooth`).
- Physical scale model **AFU-WL-TZ-A1** (see [§10](#10-limitations) on model specificity).

## 3. The reverse-engineered BLE protocol

The protocol described below is **not** vendor-published. It is reconstructed from two independent community implementations and their protocol notes, and is therefore treated as empirical fact subject to firmware variation. No official specification exists; the byte semantics below were validated against both reference implementations.

### 3.1 Advertisement and discovery

The verified device presents the following advertisement:

| Field | Observed value |
| --- | --- |
| Local name | `AFU-WL-TZ-A1` (prefix `AFU-WL`) |
| Device category / subtype | category `2` (body-composition scale), subtype `7` |
| Service UUID | `0xFFB0` |
| Service Data | UUID `0x27AC`, carrying a `0xAC`-framed payload |
| Manufacturer Data | Apple iBeacon frame (co-broadcast) |

On iOS Core Bluetooth, the protocol-identifying payload is reconstructable from Service Data as `AC 27 ‖ payload`. The web client does **not** rely on advertisement parsing for identification; it relies on the Web Bluetooth chooser's name-prefix and service filters (see §3.6), which is the pragmatic equivalent under a user-gesture-mediated selection model.

### 3.2 GATT profile

| Handle role | UUID | Properties | Function |
| --- | --- | --- | --- |
| Service | `0xFFB0` | — | Vendor-specific measurement service |
| Characteristic | `0xFFB2` | Read, **Notify** | Measurement frames (all data below) |
| Characteristic | `0xFFB1` | **Write** | Command input (user-profile initialisation) |

### 3.3 Frame taxonomy

The client tolerates three frame shapes on `0xFFB2`, in order of precedence:

1. **Wrapper frame** — 20 bytes, `0xAC`-headed, with an opcode at byte 18. This is the shape emitted by the verified firmware.
2. **Legacy bare-opcode frame** — `0xD5`/`0xD6`/`0xD8`/`0xDF`-headed, carrying a 32-bit payload word at bytes 1–4 (bit 31 = stability flag; bits 0–17 = weight in grams).
3. **Offset short frame** — an `0xAC` header at an arbitrary offset within a shorter buffer, as parsed by the Android reference implementation (`AFUPacketParser.kt`), with weight and impedance at frame-relative offsets 3–5 and 8–9.

Frames that satisfy none of the above are logged and discarded.

### 3.4 Weight packet (`0xD5`)

Wrapper-frame layout:

| Offset | Size | Meaning |
| --- | --- | --- |
| 0 | 1 | Frame magic `0xAC` |
| 1–6 | 6 | Device MAC address (little-endian order) |
| 3–5 | 3 | Encoded body mass (see below) |
| 6 | 1 | Status: `0x00`/`0x01` live, `0x02` **stable-locked**, `0x03`–`0x05` impedance measuring / complete |
| 8–9 | 2 | Auxiliary impedance, big-endian (`0x0000`/`0xFFFF` ⇒ not acquired) |
| 18 | 1 | Opcode `0xD5` |

Mass encoding (24-bit, big-endian triplet with an `0x68` base bias):

$$
\mathrm{raw} = (b_3 - \mathtt{0x68})\cdot 65536 + b_4\cdot 256 + b_5,
\qquad
m = \frac{\mathrm{raw}}{1000}\ \mathrm{kg}
$$

Worked example (from the Android reference README): bytes `AC 29 00 69 40 82 02 … 05 40 … D5` give

$$
(\mathtt{0x69} - \mathtt{0x68})\cdot 65536 + \mathtt{0x40}\cdot 256 + \mathtt{0x82} = 82050
\quad\Rightarrow\quad
m = 82.05\ \mathrm{kg},
$$

with status `0x02` (stable) and impedance $\mathtt{0x0540} = 1344\ \Omega$. The client reproduces this decode exactly (verification case T1, §9).

Structural sanity checks guard against mis-parsing foreign frames that also use the `0xAC` magic (e.g. Yolanda-family scales): the mass high byte must lie in `0x68..0x6E` (the 0–400 kg gamut) and the status byte must not exceed `0x05`.

### 3.5 Impedance packet (`0xD6`)

| Offset | Size | Meaning |
| --- | --- | --- |
| 2 | 1 | ADC count *n* |
| 4 … 4+2n | 2n | Raw ADC values, big-endian pairs |
| 9–12 | 4 | Accompanying encoded mass (32-bit, & `0x3FFFF`, /1000) |
| 18 | 1 | Opcode `0xD6` |

The scale reports **two analogue-to-digital channels** whose physical semantics (electrode pair, frequency) are *not confirmed*. Following WeighTrace, both are retained, neither is privileged, and the first value falling within the physiological window 100–1500 Ω is selected for estimation.

**ADC normalisation** (applied verbatim from WeighTrace's `AFUPacket.normalizeImpedances`):

- If exactly five ADCs are present, they are reordered to $[a_4, a_0, a_1, a_2, a_3]$.
- A single ADC ≥ 1500 is transformed by

$$
z = \frac{(\mathrm{adc} - 1000) + 10\,m\,(-0.4)}{0.6 \cdot 10},
$$

where $m$ is the accompanying mass in kilograms.

Values outside $[100,\ 1500]\ \Omega$ are treated as unavailable; the `0x0000`/`0xFFFF` sentinels likewise indicate a failed acquisition (e.g. socks worn, electrodes not contacted).

`0xD8` (historical measurements) and `0xDF` (settings) frames are recognised but not imported.

### 3.6 User-profile command (`0xD0`)

Empirically, the scale does not commence impedance measurement until the host writes a 20-byte profile-initialisation command to `0xFFB1`. The command layout (matching WeighTrace's `profileCommand`):

| Offset | Meaning |
| --- | --- |
| 0–1 | `AC 27` |
| 2–5 | Unix timestamp, big-endian |
| 6 | Timezone quarters-from-GMT |
| 7–8 | `00 01` |
| 9 | Height (cm) |
| 10–11 | `00 00` |
| 12 | Age (years) |
| 13 | Sex (`0x01` male, `0x02` female) |
| 14–17 | `00 00 00 03` |
| 18 | `00` |
| 19 | Checksum: $\left(\sum_{i=2}^{18} b_i\right) \bmod 256$ |

The client sends this frame upon connection (and upon profile edits while connected).

**Device selection** uses `navigator.bluetooth.requestDevice` with `filters: [{services:[0xFFB0]}, {namePrefix:'AFU'}]` and `optionalServices: [0xFFB0]`. Because the chooser requires a user gesture and the peripheral advertises only when awake, the UI instructs the operator to wake the scale before connecting.

### 3.7 Measurement state machine

The client maintains a five-stage progression (rendered as the UI "stage rail"): `idle → connecting → connected → measuring → stable`. A measurement is finalised when a stable weight (`0x02`) co-occurs with a valid impedance (D6); if no D6 arrives within 4 s of stabilisation (e.g. socks worn), the measurement is saved with the impedance-free fallback estimation. Step-off (`mass < 1 kg`) resets the session and re-arms saving.

## 4. Body-composition estimation

The scale does not transmit body-composition quantities; it transmits mass and impedance. All body-composition figures produced by this client are **estimates from published regression equations** and are labelled as such in the UI.

### 4.1 Primary estimator — Segal et al. (1988)

Fat-free mass (FFM) is estimated by sex-specific, two-stage linear regression on stature-squared, resistance, mass, and age. The coefficient set below is that used by WeighTrace (`BodyAlgorithm.swift`), reproduced here in full for auditability:

**Male** — primary equation:

$$
\mathrm{FFM} = 9.33285 + 0.00066360\,H^{2} - 0.02117\,R + 0.62854\,W - 0.12380\,A,
$$

with the second-stage equation applied when the primary estimate implies body fat

$$
100\,\frac{W - \mathrm{FFM}}{W} \ge 20\ \text{(i.e. 20 \%)}:\qquad
\mathrm{FFM} = 14.52435 + 0.00088580\,H^{2} - 0.02999\,R + 0.42688\,W - 0.07002\,A.
$$

**Female** — primary equation:

$$
\mathrm{FFM} = 10.43485 + 0.00064602\,H^{2} - 0.01397\,R + 0.42087\,W,
$$

second stage when

$$
100\,\frac{W - \mathrm{FFM}}{W} \ge 30\ \text{(i.e. 30 \%)}:\qquad
\mathrm{FFM} = 9.37938 + 0.00091186\,H^{2} - 0.01466\,R + 0.29990\,W - 0.07012\,A.
$$

where $H$ = stature (cm), $R$ = impedance (Ω), $W$ = mass (kg) and $A$ = age (years). The computed FFM is clamped to $[0.35\,W,\ 0.97\,W]$, and the body-fat percentage

$$
\mathrm{BF}\% = 100\,\frac{W - \mathrm{FFM}}{W}
$$

is then clamped to the sex-specific physiological floor (3 % male, 8 % female) and 60 %.

### 4.2 Fallback estimator — Deurenberg et al. (1991)

When no valid impedance is available:

$$
\mathrm{BF}\% = 1.20\,\mathrm{BMI} + 0.23\,A - 10.8\,S - 5.4,
$$

with $S = 1$ (male) / $S = 0$ (female) and $\mathrm{BMI} = W/H^{2}$ (SI units).

### 4.3 Derived proportional model

Remaining metrics follow the fixed proportional decomposition used by WeighTrace, which is a **crude heuristic model, not an independent measurement**: bone-mass percentage 4.5 % (male) / 4.0 % (female); muscle percentage $\operatorname{clamp}(100 - \mathrm{BF}\% - \text{bone}\%,\ 20,\ 95)$; water $\operatorname{clamp}(0.70\,(100 - \mathrm{BF}\%),\ 25,\ 80)$; protein $\operatorname{clamp}(0.238\,(100 - \mathrm{BF}\%),\ 5,\ 35)$; the respective absolute masses follow by multiplication with $W$.

### 4.4 Provenance and validity caveats

The Segal equations were cross-validated on an adult population (1988); estimates for children, adolescents, athletes, and the elderly deviate systematically. The Deurenberg formula has a standard error of roughly 4–5 body-fat percentage points against reference methods. The proportional model is not regression-derived at all. All outputs are therefore annotated in the interface with their estimator version (`segal_1988` / `deurenberg_1991`), persisted per record, and explicitly disclaimed as non-medical.

## 5. Data management and privacy

Records are stored under `localStorage` key `afu.history.v1` with the schema:

```json
{
  "id": "1796540369493-s5phj6",   // epoch-unique string
  "date": "2026-12-06T06:59:29.493Z",
  "weight": 67.4, "impedance": 500,
  "bmi": 23.3, "bodyFat": 17.2, "leanMass": 55.8,
  "muscleMass": 52.8, "boneMass": 3.0,
  "waterPercent": 58.0, "proteinPercent": 19.7,
  "algorithm": "segal_1988",
  "adcIndex": 0, "rawAdcs": [500]
}
```

Export is provided as RFC 4180 CSV (BOM-prefixed) and as canonical JSON. The application makes **no network requests at runtime** beyond static-asset retrieval; there is no analytics, account, or synchronisation facility. Offline support is provided by a service worker whose code assets (HTML/CSS/JS) are fetched **network-first** so that deployments take effect immediately, with cache fallback for offline operation.

## 6. Ingestion into Apple Health via Shortcuts

The write path deliberately avoids app distribution:

1. The web client serialises the selected measurement as a JSON document (schema in §5) and hands it to the **Web Share API** (`navigator.share`), which on iOS presents the system share sheet.
2. A one-time, user-authored **Shortcuts** automation (`AFU Health`) receives the shared text ("Get Dictionary from Input", JSON type) and writes up to four quantities through the "Log Health Sample" action: body mass (`weight`, kg), BMI (`bmi`), body-fat percentage (`bodyFat`, %), and lean body mass (`leanMass`, kg), each dated by the record's `date` field.
3. A per-record share button in the history table and a `shortcuts://run-shortcut?name=AFU%20Health&input=text&text=…` deep-link fallback are provided; on browsers without `navigator.share`, the payload is copied to the clipboard.

Health-write authorisation is granted once through the OS consent dialogue; the web client itself never holds any health entitlement.

## 7. Internationalisation and accessibility

- Three locales (`zh-Hans`, `zh-Hant`, `en`), negotiated from `navigator.languages` with persisted manual override; `document.documentElement.lang` and document title are kept consistent; dates render through `Intl.DateTimeFormat`.
- Responsive from 320 px: single-column grid at small viewports with `minmax(0, 1fr)` tracks (preventing long tables from inflating the implicit grid track), two-column layout ≥ 960 px; secondary table columns collapse below 640 px.
- Accessibility: skip link, landmarks, labelled controls, `aria-live` status announcements, visible focus rings, `prefers-reduced-motion` respected, `prefers-color-scheme`-aware theming with a manual override, and a print stylesheet.

## 8. Deployment

The site is deployed via **GitHub Pages** under the custom domain **`afu.wcy.one`** (DNS `CNAME → wzwtt.github.io`, `CNAME` file in the repository root). All asset references are relative, so the bundle is relocatable to any sub-path origin. Local development requires an HTTP server (`python -m http.server`), since `file://` origins do not satisfy the secure-context requirement.

## 9. Verification

No physical instrument was available during development; accordingly, verification was performed in two layers, and the absence of hardware validation is disclosed rather than concealed.

### 9.1 Protocol conformance cases

Ten cases were executed against `assets/js/protocol.js` in a live browser:

| # | Case | Expectation | Result |
| --- | --- | --- | --- |
| T1 | README sample frame `AC 29 00 69 40 82 02 … 05 40 … D5` | 82.05 kg, stable, 1344 Ω | ✔ |
| T2 | Legacy bare `D5` frame | 70.00 kg, unstable | ✔ |
| T3 | Offset short frame (0xAC at offset 1) | 70.00 kg, stable, 500 Ω | ✔ |
| T4 | `D0` profile command, H=170, A=36, male | 20 bytes; $\left(\sum_{i=2}^{18} b_i\right) \bmod 256$ checksum correct; field placement correct | ✔ |
| T5 | 5-ADC normalisation `[300,310,320,330,480]` | reordered `[480,300,310,320,330]` | ✔ |
| T6 | Single high ADC 2500 at 70 kg | 203.33 Ω | ✔ |
| T7 | Deurenberg fallback (F, 55 kg, 160 cm, 30 y) | BMI 21.5, BF% 27.3 | ✔ |
| T8 | Segal female (55 kg, 160 cm, 480 Ω, 30 y) | BF% 21.1, lean 43.4 kg | ✔ |
| T9 | Foreign `0xAC` frame, mass high byte `0xDA` | rejected | ✔ |
| T10 | Socks-worn frame, impedance `0x0000` | impedance = null | ✔ |

### 9.2 Simulated end-to-end

A synthetic measurement (four D5 weight frames emulating step-on fluctuations and stabilisation at 67.4 kg, followed by a D6 frame carrying a 500 Ω ADC) was injected through the production packet path. The full pipeline — parse → estimate → persist → render (readout, metric grid, history table, sparkline, per-record share links) — completed with **zero console errors or warnings** across desktop (1280 px) and mobile (390 px) viewports, three locales, and dark/light themes. The `D0` encoder's checksum was verified independently.

### 9.3 Outstanding hardware validation

The following remain unverified pending instrument access: (i) byte-level fidelity of `FFB2` notifications against production firmware; (ii) `FFB1` write acceptance and the impedance-measurement trigger; (iii) BLE chooser filtering against live advertisements; (iv) the Shortcuts write path on a physical iOS device. The in-app debug log (`0xAC`-frame hex dump) is provided to support field comparison against the reference implementations.

## 10. Limitations

1. **Model specificity.** The protocol facts were established for `AFU-WL-TZ-A1` (category 2, subtype 7). Other Afu/Wolai/Fitdays/Icomon hardware may share the `0xAC` framing yet differ in field semantics; the parser's sanity checks reject, rather than misinterpret, such frames.
2. **Estimator validity.** See §4.4; outputs are not medical measurements and are not comparable to vendor-application values, which may use different or proprietary equations.
3. **iOS browser dependency.** On iOS the client requires a third-party Web-BLE browser; Safari does not implement Web Bluetooth.
4. **Single-connection constraint.** BLE peripherals of this class serve one central at a time; vendor applications and other clients must be disconnected before weighing.
5. **No background operation.** The page must remain foreground during measurement; this is inherent to the web platform's BLE permission model.

## 11. License

This project is licensed under the **GNU General Public License v3.0** ([LICENSE](LICENSE)). The GPL choice is deliberate: the body-composition algorithm (§4) is a port of `BodyAlgorithm.swift` from [`Xuan-lprk/WeighTrace`](https://github.com/Xuan-lprk/WeighTrace), a GPL-3.0 work, and this derivative therefore distributes under the same copyleft terms. The protocol knowledge it builds upon is credited to both reference projects; this repository is an independent implementation and is affiliated with neither the vendors nor those projects.

## 12. References

1. Segal KR, Van Loan M, Fitzgerald P, Hodgdon JA, Van Itallie TB. *Lean body mass estimation by bioelectrical impedance analysis: a four-site cross-validation study.* Am J Clin Nutr. 1988;48(1):7–15. PMID 3337041.
2. Deurenberg P, Weststrate JA, Seidell JC. *Body mass index as a measure of body fatness: age- and sex-specific prediction formulas.* Br J Nutr. 1991;65(2):105–114. doi:10.1079/BJN19910073.
3. W3C. *Web Bluetooth API* (draft community group report). https://webbluetoothcg.github.io/web-bluetooth/
4. maoziban. *smart-body-scale-android* (Android reference implementation). https://github.com/maoziban/smart-body-scale-android
5. Xuan-lprk. *WeighTrace* (iOS/macOS reference implementation and protocol notes). https://github.com/Xuan-lprk/WeighTrace

---

*This project is an independent, unofficial client. It is not affiliated with, endorsed by, or supported by the device vendor. No warranty is provided; see §15–16 of the GNU GPL.*
