# AFu-Web — A Web Bluetooth Client for the AFU-WL Body-Composition Scale

**English** | [简体中文](README.zh-CN.md)

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Deployment](https://img.shields.io/badge/deployment-GitHub%20Pages-teal)](https://afu.wcy.one)
[![Standards](https://img.shields.io/badge/platform-Web%20Bluetooth%2C%20PWA-informational)](#2-system-overview)

## Abstract

*AFu-Web* is a static, single-page web application that communicates directly with the Ant Afu (蚂蚁阿福) `AFU-WL` series body-composition scale over Bluetooth Low Energy (BLE) using the W3C **Web Bluetooth API**, without the vendor's proprietary mobile application, without any vendor account, and without any server-side component. The application acquires the measured body mass and bioelectrical impedance from the scale's undocumented GATT service, derives body composition using the vendor-aligned firmware regression formulas (independently validated against the scale's own display), persists measurements in the browser's local storage, and offers an interoperable pathway for ingesting the resulting records into **Apple Health** by way of the iOS **Shortcuts** automation mechanism — thereby avoiding the App Store distribution channel entirely. This document describes the reverse-engineered link-layer protocol, the numerical algorithms and their provenance, the data model, the verification methodology, and the limitations of the system.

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
    BIA["bia.js — vendor firmware formulas (xiaomi_s400_fw)\n+ Segal 1988 / Deurenberg 1991 references"]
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
| `assets/js/bia.js` | Body-composition estimation: vendor-aligned firmware regressions (`xiaomi_s400_fw`, §4.1) with Segal 1988 / Deurenberg 1991 retained as per-record literature references |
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

The scale reports **two analogue-to-digital channels** per `0xD6` packet. Field evidence (§9.2) supports their interpretation as a **dual-frequency pair**: the verified unit reports 465 Ω and 415 Ω concurrently, satisfying the BIA invariant $Z(50\,\mathrm{kHz}) > Z(250\,\mathrm{kHz})$, and the vendor firmware equations consume exactly such a pair. The client therefore maps the larger valid value to $Z_{50}$ and the smaller to $Z_{250}$; values outside the physiological window 100–1500 Ω are discarded. A five-ADC packet (other firmware revisions) is first normalised with the WeighTrace reordering before this mapping.

**ADC normalisation** (applied verbatim from WeighTrace's `AFUPacket.normalizeImpedances`):

- If exactly five ADCs are present, they are reordered to $[a_4, a_0, a_1, a_2, a_3]$.
- A single ADC ≥ 1500 is transformed by

$$
z = \frac{(\mathrm{adc} - 1000) + 10 m (-0.4)}{0.6 \cdot 10},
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

The client maintains a five-stage progression (rendered as the UI "stage rail"): `idle → connecting → connected → measuring → stable`. A measurement is finalised when a stable weight (`0x02`) co-occurs with a valid impedance (D6); if no D6 arrives within 8 s of stabilisation (e.g. socks worn), the measurement is saved with the impedance-free fallback estimation and an explicit notice. Step-off (`mass < 1 kg`) resets the session and re-arms saving.

## 4. Body-composition estimation

The scale does not transmit body-composition quantities; it transmits mass and a pair of impedance channels. The estimation layer therefore had to be chosen deliberately, and its history is instructive: an initial implementation built on literature equations (Segal 1988) exhibited a systematic −6.9-point bias against the scale's own display on real hardware (§4.3), which prompted a survey of community implementations and a switch to the vendor-aligned firmware formulas described below.

### 4.1 Primary estimator — vendor-aligned firmware formulas (`xiaomi_s400_fw`)

The `0xD6` packets of this scale carry **two ADC channels**; on the verified unit they read 465 Ω and 415 Ω for the same weighing, satisfying the dual-frequency BIA invariant $Z(50\,\mathrm{kHz}) > Z(250\,\mathrm{kHz})$. The client maps the larger value to $Z_{50}$ and the smaller to $Z_{250}$ automatically.

Body fat uses a linear regression on $Z_{50}$ only:

$$
\mathrm{BF} = 100 \, \frac{c_H H + c_W W + c_A A + c_Z Z_{50} + c_0}{W}, \quad \mathrm{clamped \; to \;} [3, 55]
$$

| Sex | $c_H$ | $c_W$ | $c_A$ | $c_Z$ | $c_0$ |
| --- | --- | --- | --- | --- | --- |
| Male | −0.3315 | 0.6216 | 0.0183 | 0.0085 | 22.554 |
| Female | −0.3332 | 0.7509 | 0.0196 | 0.0072 | 22.7193 |

Lean mass is the complement of the rounded fat mass; water, protein, bone, and muscle follow the firmware's compartment regressions on both impedances ($H$, $W$, $Z_{50}$, $Z_{250}$, and their square roots, nine coefficients each; see `assets/js/bia.js`), with the firmware's exact rounding and clamping chain:

- water% ← regression, clamped to 20–85 % and re-massed;
- protein% ← residual of lean mass after solids and water, clamped to 5–32 %;
- bone mass ← regression, reported as 0 below 0.3 kg, clamped to 5 kg;
- muscle mass = lean − bone, clamped to [7, 141.5].

**Provenance.** The coefficients were reverse-engineered by **RX14** from the Xiaomi Body Composition Scale S400 firmware image and contributed under Apache-2.0 in [dckiller51/bodymiscale#474](https://github.com/dckiller51/bodymiscale/issues/474) (`metrics/xiaomi_home.py`); bodymiscale validates them against ten real S400 weighings with exact per-metric reproduction of the Xiaomi Home app. The present client reproduces them under GPL-3.0 with the Apache-2.0 notice preserved in `assets/js/bia.js`.

**Independent field validation on this project's hardware.** A real weighing of the `AFU-WL-TZ-A1` (H = 177 cm, W = 79.8 kg, A = 24, male, $Z_{50}$ = 465 Ω, $Z_{250}$ = 415 Ω — captured in an FFB2 raw dump) yields 22.4 % by these formulas, matching the scale's own display of 22.4 % exactly. The firmware-sourced algorithm is thereby confirmed to be shared (or coefficient-identical) across these OEM platforms.

### 4.2 Literature reference values — Segal (1988) and Deurenberg (1991)

Published equations remain computed for every record and are stored alongside the primary values for transparency:

- **Segal et al. (1988)**, with impedance — sex-specific two-stage FFM regression (coefficients as used by WeighTrace's `BodyAlgorithm.swift`):

  Male: $\mathrm{FFM} = 9.33285 + 0.00066360 H^{2} - 0.02117 R + 0.62854 W - 0.12380 A$, second stage $\mathrm{FFM} = 14.52435 + 0.00088580 H^{2} - 0.02999 R + 0.42688 W - 0.07002 A$ when the primary estimate implies $\ge$ 20 % fat.

  Female: $\mathrm{FFM} = 10.43485 + 0.00064602 H^{2} - 0.01397 R + 0.42087 W$, second stage $\mathrm{FFM} = 9.37938 + 0.00091186 H^{2} - 0.01466 R + 0.29990 W - 0.07012 A$ at $\ge$ 30 % fat.

- **Deurenberg et al. (1991)**, without impedance (socks; fallback): $\mathrm{BF} = 1.20 \mathrm{BMI} + 0.23 A - 10.8 S - 5.4$, $S = 1$ male / $0$ female.

When no valid impedance exists, the Deurenberg value (with the WeighTrace proportional model for the derived metrics) is the only result and the record is labelled accordingly.

### 4.3 Why literature equations do not match the scale display

The Segal equations were derived for **hand-to-foot tetrapolar** measurements on a 1988 adult population; this hardware is **foot-to-foot bipolar**, a geometry in which the measured resistance represents a different current path and population calibration. On the field-validation data point above, Segal yields 15.5 % against the scale's 22.4 % — a −6.9-point systematic offset. Worse, Segal's two-stage structure exhibits a discontinuity (at the 20 % switch-over the estimate jumps upward), leaving 22.4 % mathematically unreachable by impedance adjustment alone. Matching a foot-to-foot scale therefore requires foot-to-foot-calibrated regressions — which is precisely what the firmware formulas of §4.1 are. The literature values are retained as reference output (`refBodyFat`, `refAlgorithm` in every record) precisely so that this discrepancy stays visible and auditable rather than hidden.

### 4.4 Validity caveats

The firmware formulas are an empirical vendor regression, not a clinical measurement; they reproduce the vendor's *intent* (including its errors) rather than a four-compartment ground truth. Segal/Deurenberg carry their own population-validity limits (children, athletes, the elderly). All outputs are annotated per record with `algorithm` (`xiaomi_s400_fw` / `segal_1988` / `deurenberg_1991`) and explicitly disclaimed as non-medical.

## 5. Data management and privacy

Records are stored under `localStorage` key `afu.history.v1` with the schema:

```json
{
  "id": "1796540369493-s5phj6",   // epoch-unique string
  "date": "2026-12-06T06:59:29.493Z",
  "weight": 67.4, "impedance": 500, "z50": 500, "z250": 460,
  "bmi": 23.3, "bodyFat": 19.3, "leanMass": 54.4,
  "muscleMass": 51.6, "boneMass": 2.8,
  "waterPercent": 55.0, "proteinPercent": 20.6,
  "algorithm": "xiaomi_s400_fw",
  "refBodyFat": 17.2, "refAlgorithm": "segal_1988",
  "rawAdcs": [500, 460]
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

Verification was performed in three layers: byte-level protocol conformance, algorithm cross-validation against an independent Python transcription of the upstream firmware formulas, and — after instrument access — a **field validation against the scale's own display** using a captured FFB2 raw dump.

### 9.1 Protocol conformance cases

Twelve cases were executed against `assets/js/protocol.js` in a live browser:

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
| T11 | Field-captured stable `D5` frame `AC 29 80 69 37 B8 02 …` | 79.8 kg, stable; bytes 8–9 (`0x0540`, constant even at 0 kg) ignored for estimation | ✔ |
| T12 | Field-captured `D6` frame `AC 29 02 00 01 D1 01 9F 01 80 69 37 B8 …` | two ADCs 465/415 Ω; accompanying weight 79.8 kg decoded from bytes 10–12 | ✔ |

### 9.2 Algorithm cross-validation

The `xiaomi_s400_fw` implementation in `assets/js/bia.js` was cross-checked value-by-value against an independent Python transcription of `xiaomi_home.py` (same coefficients, same rounding/clamping chain). On the field-captured data point (H=177, W=79.8, A=24, male, $Z_{50}$=465, $Z_{250}$=415) both produce: body fat **22.4 %** (matching the scale display exactly), lean 61.9 kg, muscle 58.5 kg, bone 3.4 kg, water 56.9 %, protein 15.5 %. Edge cases agree likewise: single-ADC input ($Z_{250}:=Z_{50}$; body fat unchanged since it consumes $Z_{50}$ only), female branch, and the impedance-free Deurenberg fallback.

### 9.3 Simulated end-to-end

A synthetic measurement (four D5 weight frames emulating step-on fluctuations and stabilisation at 67.4 kg, followed by a dual-frequency D6 frame carrying 500/460 Ω) was injected through the production packet path. The full pipeline — parse → estimate → persist (including `z50`/`z250`/`refBodyFat` fields) → render (readout, metric grid with firmware-formula annotation, history table, sparkline, per-record share links) — completed with **zero console errors or warnings**.

### 9.4 Remaining hardware validation

The field dump validated the D5/D6 byte layout and the primary estimator end-to-end. Still unverified: (i) whether the four reserved bytes (13–16) of `D8` history frames ever carry vendor-computed metrics after a completed session (the captured session ended before this could be observed; a longer post-weigh-in capture would settle it); (ii) `FFB1`/D0 acceptance on other firmware revisions; (iii) the Shortcuts write path on a physical iOS device. The in-app raw-BLE dump (§5) supports such field captures.

## 10. Limitations

1. **Model specificity.** The protocol facts were established for `AFU-WL-TZ-A1` (category 2, subtype 7). Other Afu/Wolai/Fitdays/Icomon hardware may share the `0xAC` framing yet differ in field semantics; the parser's sanity checks reject, rather than misinterpret, such frames.
2. **Estimator validity.** See §4.4; outputs are not medical measurements. The primary estimator reproduces the vendor's own empirical regression — including its calibration population's biases — rather than a clinical ground truth; literature reference values are stored alongside each record for transparency.
3. **iOS browser dependency.** On iOS the client requires a third-party Web-BLE browser; Safari does not implement Web Bluetooth.
4. **Single-connection constraint.** BLE peripherals of this class serve one central at a time; vendor applications and other clients must be disconnected before weighing.
5. **No background operation.** The page must remain foreground during measurement; this is inherent to the web platform's BLE permission model.

## 11. License

This project is licensed under the **GNU General Public License v3.0** ([LICENSE](LICENSE)). Two derivation relationships drive this choice: (i) the literature reference values (§4.2) are a port of `BodyAlgorithm.swift` from [`Xuan-lprk/WeighTrace`](https://github.com/Xuan-lprk/WeighTrace), a GPL-3.0 work; (ii) the primary estimator (§4.1) is an Apache-2.0 contribution (RX14, via [dckiller51/bodymiscale#474](https://github.com/dckiller51/bodymiscale/issues/474)), which GPL-3.0 can incorporate with the upstream notice preserved in `assets/js/bia.js`. The protocol knowledge is credited to the community projects cited throughout; this repository is an independent implementation affiliated with none of them.

## 12. References

1. Segal KR, Van Loan M, Fitzgerald P, Hodgdon JA, Van Itallie TB. *Lean body mass estimation by bioelectrical impedance analysis: a four-site cross-validation study.* Am J Clin Nutr. 1988;48(1):7–15. PMID 3337041.
2. Deurenberg P, Weststrate JA, Seidell JC. *Body mass index as a measure of body fatness: age- and sex-specific prediction formulas.* Br J Nutr. 1991;65(2):105–114. doi:10.1079/BJN19910073.
3. W3C. *Web Bluetooth API* (draft community group report). https://webbluetoothcg.github.io/web-bluetooth/
4. maoziban. *smart-body-scale-android* (Android reference implementation). https://github.com/maoziban/smart-body-scale-android
5. Xuan-lprk. *WeighTrace* (iOS/macOS reference implementation and protocol notes). https://github.com/Xuan-lprk/WeighTrace
6. RX14 (via dckiller51). *Xiaomi S400 firmware body-composition formulas*, reverse-engineered from the OTA firmware image, Apache-2.0. https://github.com/dckiller51/bodymiscale/issues/474
7. dckiller51. *bodymiscale* (Home Assistant integration; host of the S400 firmware formulas and multi-engine comparison). https://github.com/dckiller51/bodymiscale
8. Janssen I, Heymsfield SB, Wang ZM, Ross R. *Skeletal muscle mass and distribution in 468 men and women aged 18–88 yr.* J Appl Physiol. 2000;89(1):81–88. PMID 10904005.

---

*This project is an independent, unofficial client. It is not affiliated with, endorsed by, or supported by the device vendor. No warranty is provided; see §15–16 of the GNU GPL.*
