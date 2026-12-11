/**
 * AFU-WL 体脂秤 BLE 报文编解码。
 *
 * 协议来自社区逆向（非厂商官方），参考实现：
 *  - maoziban/smart-body-scale-android 的 AFUPacketParser.kt（0xAC 短帧解析）
 *  - Xuan-lprk/WeighTrace 的 AFUPacket.swift（20 字节包装帧、D5/D6/D8/DF 操作码、D0 用户资料下发命令）
 *  - Xuan-lprk/WeighTrace docs/PROTOCOL.md（广播与 Service Data 说明）
 *
 * GATT：服务 FFB0；通知特征 FFB2（Notify）；写入特征 FFB1（Write，用于 D0 用户资料命令）。
 */
(function (global) {
  'use strict';

  const OP = { WEIGHT: 0xd5, IMPEDANCE: 0xd6, HISTORY: 0xd8, SETTINGS: 0xdf };
  const KIND_NAME = {
    0xd5: 'weight', 0xd6: 'impedance', 0xd8: 'history', 0xdf: 'settings',
  };

  function toHex(u8) {
    return Array.prototype.map
      .call(u8, (b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');
  }

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  /** 0xAC 包装帧（>=20 字节）的体重，含协议特征校验。 */
  function wrapperWeight(u8) {
    if (u8.length < 6) return 0;
    const w3 = u8[3];
    if (w3 < 0x68 || w3 > 0x6e) return 0; // 0~400kg → 0x68..0x6E
    const raw = (w3 - 0x68) * 65536 + u8[4] * 256 + u8[5];
    const kg = raw / 1000;
    return kg > 0 && kg <= 350 ? kg : 0;
  }

  /*
   * 重要（实秤教训）：D5 体重包的字节 8-9 在秤自身 BIA 尚未开始/未完成时是无效字段
   * （实测会落入 100-1500 区间被误当阻抗，导致荒谬的体脂估算）。
   * 与 WeighTrace 的实时路径一致：阻抗只从 D6 包获取，D5 的任何字节都不用于阻抗估算。
   * wrapperImpedance 仅保留为“兼容解码探针”，供诊断显示，不参与估算链路。
   */
  function wrapperImpedance(u8) {
    if (u8.length < 10) return null;
    const hi = u8[8];
    const lo = u8[9];
    if ((hi === 0 && lo === 0) || (hi === 0xff && lo === 0xff)) return null;
    const v = (hi << 8) | lo;
    return v >= 100 && v <= 1500 ? v : null;
  }

  /** 0xAC 包装帧 D6 包的原始 ADC 列表。 */
  function wrapperAdcs(u8) {
    if (u8.length < 19) return [];
    const count = u8[2];
    const start = 4;
    if (count <= 0 || start + count * 2 > u8.length) return [];
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push((u8[start + i * 2] << 8) | u8[start + i * 2 + 1]);
    }
    return out;
  }

  /** 0xAC 包装帧 D6 包内伴随的体重。
   *  实秤（AFU-WL-TZ-A1，2026-12 固件）样本：
   *    AC 29 02 00 01 D1 01 9F 01 80 69 37 B8 00 00 00 00 29 D6 0C
   *  字节 2 = ADC 数（2），字节 4-7 = 两路 ADC（0x01D1 / 0x019F），
   *  字节 9 = 锁定标志 0x80，字节 10-12 = 与 D5 同款的 base-0x68 三字节体重（79.8kg）。
   *  旧解读（raw[9..12] 32 位 & 0x3FFFF）在该固件上会得到 14.26kg，仅作回退保留。
   */
  function wrapperAdcWeight(u8) {
    if (u8.length < 13) return 0;
    const w3 = u8[10];
    if (w3 >= 0x68 && w3 <= 0x6e) {
      const kg = ((w3 - 0x68) * 65536 + u8[11] * 256 + u8[12]) / 1000;
      if (kg > 0 && kg <= 350) return kg;
    }
    const enc =
      (u8[9] * 0x1000000) + (u8[10] * 0x10000) + (u8[11] * 0x100) + u8[12];
    return (enc & 0x3ffff) / 1000;
  }

  /** maoziban 短帧：任意位置 0xAC 帧头 + 帧内偏移解析。 */
  function shortFrame(u8) {
    let off = -1;
    for (let i = 0; i + 7 <= u8.length; i++) {
      if (u8[i] === 0xac) {
        off = i;
        break;
      }
    }
    if (off < 0 || u8.length - off < 7) return null;
    const w3 = u8[off + 3];
    if (w3 < 0x68 || w3 > 0x6e) return null;
    const status = u8[off + 6];
    if (status > 0x05) return null;
    const raw = (w3 - 0x68) * 65536 + u8[off + 4] * 256 + u8[off + 5];
    const weight = raw > 0 ? raw / 1000 : 0;
    if (weight > 350) return null;
    const out = {
      kind: 'weight',
      weight,
      stable: status >= 0x02 && weight > 0,
      impedance: null, // 阻抗只从 D6 获取；短帧 offset+8/9 同样不可靠
    };
    // 解码探针：仅诊断显示，不参与估算。
    if (u8.length - off >= 10) {
      const h = u8[off + 8];
      const l = u8[off + 9];
      if ((h !== 0 || l !== 0) && (h !== 0xff || l !== 0xff) && h > 0) {
        const v = (h << 8) | l;
        if (v >= 100 && v <= 1500) out.d5ProbeImpedance = v;
      }
    }
    return out;
  }

  /**
   * 解析一帧 FFB2 通知。
   * @returns {{kind:string, weight?:number, stable?:boolean, impedance?:number|null,
   *            adcs?:number[], adcWeight?:number, raw:Uint8Array}|null}
   */
  function parsePacket(bytes) {
    let u8;
    if (bytes instanceof Uint8Array) {
      u8 = bytes;
    } else if (bytes && bytes.buffer) {
      u8 = new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
    } else {
      return null;
    }
    if (!u8 || u8.length < 5) return null;

    // 路径 A：0xAC 包装帧（标准 20 字节）。
    if (u8[0] === 0xac && u8.length >= 20) {
      const kind = KIND_NAME[u8[18]];
      if (!kind) return null;
      const out = { kind, raw: u8 };
      if (kind === 'weight') {
        out.weight = wrapperWeight(u8);
        out.stable = u8[6] === 0x02 && out.weight > 0;
        // 阻抗仅作解码探针展示（d5ProbeImpedance），不进入估算链路（见上方注释）。
        out.d5ProbeImpedance = wrapperImpedance(u8);
        out.impedance = null;
      }
      if (kind === 'impedance') {
        out.adcs = wrapperAdcs(u8);
        out.adcWeight = wrapperAdcWeight(u8);
      }
      return out;
    }

    // 路径 B：无包装的传统裸操作码帧（D5/D6/D8/DF 开头）。
    if (u8[0] === 0xd5 || u8[0] === 0xd6 || u8[0] === 0xd8 || u8[0] === 0xdf) {
      const kind = KIND_NAME[u8[0]];
      const out = { kind, raw: u8 };
      const payload =
        (u8[1] * 0x1000000) + (u8[2] * 0x10000) + (u8[3] * 0x100) + u8[4];
      if (kind === 'weight') {
        out.weight = (payload & 0x3ffff) / 1000;
        out.stable = (payload & 0x80000000) !== 0 && out.weight > 0;
        out.impedance = null; // 阻抗只从 D6 获取（见 wrapperImpedance 注释）
      }
      if (kind === 'impedance' && u8.length >= 3) {
        out.adcs = [(u8[1] << 8) | u8[2]];
      }
      return out;
    }

    // 路径 C：maoziban 短帧（帧内 0xAC 偏移搜索）。
    const short = shortFrame(u8);
    return short ? Object.assign(short, { raw: u8 }) : null;
  }

  /**
   * WeighTrace 同款 ADC 归一化：
   *  - 5 路 ADC 时重排为 [adcs[4], adcs[0], adcs[1], adcs[2], adcs[3]]；
   *  - 单值 >= 1500 时按 ((adc-1000) + weight*10*(-0.4)) / 0.6 / 10 换算。
   */
  function normalizeImpedances(adcs, weight) {
    if (!adcs || !adcs.length) return [];
    const round2 = (v) => Math.round(v * 100) / 100;
    if (adcs.length === 5) {
      return [adcs[4], adcs[0], adcs[1], adcs[2], adcs[3]].map(round2);
    }
    return adcs.map((adc) => {
      let v = adc;
      if (adc >= 1500 && weight > 0) {
        v = (((adc - 1000) + weight * 10 * -0.4) / 0.6) / 10;
      }
      return round2(v);
    });
  }

  /**
   * D0 用户资料命令（写入 FFB1，用于让秤开始阻抗测量）。
   * 结构与 WeighTrace AFUPacket.profileCommand 一致。
   */
  function profileCommand(profile, date = new Date()) {
    const ts = Math.floor(date.getTime() / 1000) >>> 0;
    const quarters = Math.round(-date.getTimezoneOffset() / 15) & 0xff;
    const height = clamp(Math.round(profile.heightCm || 0), 0, 255);
    const age = clamp(Math.round(profile.age || 0), 0, 255);
    const sexByte = profile.sex === 'male' ? 1 : 2;
    const bytes = [
      0xac, 0x27,
      (ts >>> 24) & 0xff, (ts >>> 16) & 0xff, (ts >>> 8) & 0xff, ts & 0xff,
      quarters, 0, 1,
      height, 0, 0,
      age, sexByte,
      0, 0, 0x03, 0, 0xd0,
    ];
    let sum = 0;
    for (let i = 2; i < 19; i++) sum += bytes[i];
    bytes.push(sum & 0xff);
    return new Uint8Array(bytes);
  }

  /* ---------- 演示 / 调试辅助：构造模拟帧 ---------- */

  function encodeWeightPacket(weightKg, stable, impedanceOhm) {
    const raw = Math.round(weightKg * 1000);
    const base = Math.floor(raw / 65536); // 0~400kg → 0..0x06
    const rest = raw - base * 65536;
    const u8 = new Uint8Array(20);
    u8[0] = 0xac;
    u8[3] = 0x68 + base;
    u8[4] = (rest >> 8) & 0xff;
    u8[5] = rest & 0xff;
    u8[6] = stable ? 0x02 : 0x01;
    if (impedanceOhm != null) {
      u8[8] = (impedanceOhm >> 8) & 0xff;
      u8[9] = impedanceOhm & 0xff;
    }
    u8[18] = OP.WEIGHT;
    return u8;
  }

  function encodeImpedancePacket(adcs, weightKg) {
    const u8 = new Uint8Array(20);
    u8[0] = 0xac;
    u8[2] = adcs.length;
    adcs.forEach((v, i) => {
      u8[4 + i * 2] = (v >> 8) & 0xff;
      u8[5 + i * 2] = v & 0xff;
    });
    if (weightKg > 0) {
      const enc = Math.round(weightKg * 1000) & 0x3ffff;
      u8[9] = (enc >>> 16) & 0xff;
      u8[10] = (enc >>> 8) & 0xff;
      u8[11] = enc & 0xff;
    }
    u8[18] = OP.IMPEDANCE;
    return u8;
  }

  global.AFUProtocol = {
    SERVICE_UUID: 0xffb0,
    NOTIFY_UUID: 0xffb2,
    WRITE_UUID: 0xffb1,
    OP,
    toHex,
    parsePacket,
    normalizeImpedances,
    profileCommand,
    encodeWeightPacket,
    encodeImpedancePacket,
  };
})(window);
