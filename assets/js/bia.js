/**
 * AFU-WL 身体成分估算（BIA）。
 *
 * 主算法 xiaomi_s400_fw —— 厂商固件公式（与本秤实拍对齐）：
 *   系数由 RX14 从小米体脂秤 S400 固件镜像（OTA image）逆向所得，
 *   见 https://github.com/dckiller51/bodymiscale/issues/474 ，
 *   以 Apache-2.0 授权贡献于 dckiller51/bodymiscale
 *   （custom_components/bodymiscale/metrics/xiaomi_home.py）。
 *   bodymiscale 对 10 次真实称重逐指标对拍，精确复现 Xiaomi Home App。
 *   本项目以实测数据点独立验证：AFU-WL-TZ-A1（H=177cm, W=79.8kg, A=24,
 *   男, Z50=465Ω）→ 公式输出 22.4%，与秤面显示 22.4% 一致。
 *   Z50 = 两路 ADC 中较大值（50 kHz，低频阻抗恒大于高频），
 *   Z250 = 较小值（250 kHz）。
 *
 * 文献参考值 —— Segal 1988（PMID 3337041，手-脚四极方程）与
 *   Deurenberg 1991（doi:10.1079/BJN19910073，无阻抗回退）。
 *   二者与本秤的脚-脚双极硬件几何不匹配，系统偏差大（实测 -6.9 pt），
 *   仅作参考保留并随记录存储，不作为主显示值。
 *
 * 估算结果为参考值，不用于医疗判断。
 * xiaomi_s400_fw 部分为 Apache-2.0 衍生（版权归 bodymiscale 贡献者所有）。
 */
(function (global) {
  'use strict';

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  /** 固件的 0.1 舍入（远离零方向）。 */
  function round01(x) {
    return (x >= 0 ? Math.floor(x * 10 + 0.5) : Math.ceil(x * 10 - 0.5)) / 10;
  }

  const round1 = (v) => Math.round(v * 10) / 10;

  /* ---------- S400 固件回归系数（原值 ×1e6） ---------- */
  // 体脂率系数：身高、体重、年龄、Z50、常数。按性别。
  const FAT_COEFFS = {
    male: [-0.3315, 0.6216, 0.0183, 0.0085, 22.554],
    female: [-0.3332, 0.7509, 0.0196, 0.0072, 22.7193],
  };
  // 双 Z 线性回归（h, w, z50, z250, √h, √w, √z50, √z250, 常数），原值 ×1e6。
  const K_WATER = [2935892, 149065, -468183, 589094, -63286091, -778045, 23941529, -29784715, 424044966];
  const K_BONE = [118543, 26106, -45544, 48749, -2271994, -155662, 2151182, -2248649, 12272558];
  const K_SOLIDS = [160696, 28769, -60093, 65412, -3163648, -169504, 2860478, -3043837, 18045896];

  function regression(k, h, w, z50, z250) {
    return (
      k[0] * h + k[1] * w + k[2] * z50 + k[3] * z250
      + k[4] * Math.sqrt(h) + k[5] * Math.sqrt(w)
      + k[6] * Math.sqrt(z50) + k[7] * Math.sqrt(z250) + k[8]
    ) / 1e6;
  }

  /* ---------- 文献参考：Segal 1988 / Deurenberg 1991 ---------- */

  function segalFat(weight, heightCm, age, sex, z) {
    const h2 = heightCm * heightCm;
    let ffm;
    if (sex === 'male') {
      ffm = 9.33285 + 0.00066360 * h2 - 0.02117 * z + 0.62854 * weight - 0.12380 * age;
      if ((100 * (weight - ffm)) / weight >= 20) {
        ffm = 14.52435 + 0.00088580 * h2 - 0.02999 * z + 0.42688 * weight - 0.07002 * age;
      }
    } else {
      ffm = 10.43485 + 0.00064602 * h2 - 0.01397 * z + 0.42087 * weight;
      if ((100 * (weight - ffm)) / weight >= 30) {
        ffm = 9.37938 + 0.00091186 * h2 - 0.01466 * z + 0.29990 * weight - 0.07012 * age;
      }
    }
    ffm = clamp(ffm, weight * 0.35, weight * 0.97);
    return (100 * (weight - ffm)) / weight;
  }

  function deurenbergFat(bmi, age, sex) {
    return 1.2 * bmi + 0.23 * age - 10.8 * (sex === 'male' ? 1 : 0) - 5.4;
  }

  /** 文献比例模型派生指标（参考值分支使用）。 */
  function literatureDerived(weight, fat, sex) {
    const bonePercent = sex === 'male' ? 4.5 : 4.0;
    const musclePercent = clamp(100 - fat - bonePercent, 20, 95);
    const waterPercent = clamp((100 - fat) * 0.7, 25, 80);
    const proteinPercent = clamp((100 - fat) * 0.238, 5, 35);
    return {
      leanMass: weight * (1 - fat / 100),
      muscleMass: (weight * musclePercent) / 100,
      boneMass: (weight * bonePercent) / 100,
      waterPercent,
      proteinPercent,
    };
  }

  /**
   * 主入口。
   * @param {{weight:number, heightCm:number, age:number, sex:'male'|'female',
   *          adcs?:number[], impedance?:number|null}} input
   *   adcs：D6 归一化 ADC 列表（≥2 路 → z50=max / z250=min；1 路 → 两频同值）。
   *   impedance：单值回退（无 adcs 时使用）。
   * @returns {{bmi:number, bodyFat:number, leanMass:number, muscleMass:number,
   *            boneMass:number, waterPercent:number, proteinPercent:number,
   *            impedance:number|null, z50:number|null, z250:number|null,
   *            algorithm:string, refBodyFat:number, refAlgorithm:string}}
   */
  function computeBodyComposition(input) {
    const w = input.weight;
    const h = input.heightCm;
    const { age, sex } = input;
    const bmi = w / ((h / 100) * (h / 100));

    // 双频阻抗归位：生理上 Z(50kHz) > Z(250kHz)，取较大者为 z50。
    const adcs = (Array.isArray(input.adcs) ? input.adcs : [])
      .filter((v) => Number.isFinite(v) && v >= 100 && v <= 1500);
    let z50 = null;
    let z250 = null;
    if (adcs.length >= 2) {
      z50 = Math.max.apply(null, adcs);
      z250 = Math.min.apply(null, adcs);
    } else if (adcs.length === 1) {
      z50 = adcs[0];
      z250 = adcs[0];
    } else if (input.impedance != null
      && input.impedance >= 100 && input.impedance <= 1500) {
      z50 = Number(input.impedance);
      z250 = z50;
    }

    // 文献参考值（始终计算）。
    const minFat = sex === 'male' ? 3 : 8;
    let refFat;
    let refAlgorithm;
    if (z50 != null) {
      refFat = clamp(segalFat(w, h, age, sex, z50), minFat, 60);
      refAlgorithm = 'segal_1988';
    } else {
      refFat = clamp(deurenbergFat(bmi, age, sex), minFat, 60);
      refAlgorithm = 'deurenberg_1991';
    }

    // 无有效阻抗：文献参考值即为主值（回退分支）。
    if (z50 == null) {
      const d = literatureDerived(w, refFat, sex);
      return {
        bmi: round1(bmi),
        bodyFat: round1(refFat),
        leanMass: round1(d.leanMass),
        muscleMass: round1(d.muscleMass),
        boneMass: round1(d.boneMass),
        waterPercent: round1(d.waterPercent),
        proteinPercent: round1(d.proteinPercent),
        impedance: null,
        z50: null,
        z250: null,
        algorithm: refAlgorithm,
        refBodyFat: round1(refFat),
        refAlgorithm,
      };
    }

    /* ---------- S400 固件公式链 ---------- */
    const c = FAT_COEFFS[sex === 'male' ? 'male' : 'female'];
    const fat = clamp(100 * (c[0] * h + c[1] * w + c[2] * age + c[3] * z50 + c[4]) / w, 3, 55);
    const fatR = round01(fat);

    // 去脂体重 = 体重 − 舍入后的脂肪质量。
    const lean = w - round01((fatR / 100) * w);

    // 无机盐（solids）与水分的回归拆分，蛋白质为余项。
    const solids = round01(regression(K_SOLIDS, h, w, z50, z250));
    let water = round01(round01(regression(K_WATER, h, w, z50, z250)) + (3 * w) / 100);
    water = round01(clamp(round01((water / w) * 100), 20, 85) * (w / 100));
    const proteinPctRaw = ((lean - solids - water) / w) * 100;
    const protein = round01(clamp(round01(proteinPctRaw), 5, 32) * (w / 100));
    const waterMass = lean - solids - protein;
    const waterPct = (round01(waterMass) / w) * 100;

    // 骨量：低于 0.3kg 固件报告 0。
    const boneRaw = regression(K_BONE, h, w, z50, z250);
    const bone = round01(boneRaw) < 0.3 ? 0 : clamp(boneRaw, 0, 5);

    // 肌肉量 = 去脂体重 − 骨量。
    const muscle = clamp(lean - round01(bone), 7, 141.5);

    return {
      bmi: round1(bmi),
      bodyFat: round1(fatR),
      leanMass: round1(lean),
      muscleMass: round1(muscle),
      boneMass: round1(bone),
      waterPercent: round1(waterPct),
      proteinPercent: round1(clamp(proteinPctRaw, 5, 32)),
      impedance: Math.round(z50),
      z50: Math.round(z50),
      z250: Math.round(z250),
      algorithm: 'xiaomi_s400_fw',
      refBodyFat: round1(refFat),
      refAlgorithm,
    };
  }

  global.AFUBIA = { computeBodyComposition };
})(window);
