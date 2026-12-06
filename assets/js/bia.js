/**
 * 身体成分估算（BIA）。
 *
 * 公式来源（与 WeighTrace 的 BodyAlgorithm.swift 同源系数）：
 *  - Segal KR et al. (1988) Lean body mass estimation by bioelectrical impedance
 *    analysis: a four-site cross-validation study. Am J Clin Nutr 48:7-15.
 *    PMID 3337041 —— 有有效阻抗时的主公式（男女分段，各两段方程）。
 *  - Deurenberg P et al. (1991) Body mass index as a measure of body fatness:
 *    age- and sex-specific prediction formulas. Br J Nutr 65:105-114.
 *    —— 无有效阻抗（如穿袜称重）时的回退估算。
 *
 * 估算结果为参考值，不用于医疗判断。
 */
(function (global) {
  'use strict';

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  /**
   * @param {{weight:number, impedance:number|null, heightCm:number, age:number, sex:'male'|'female'}} input
   * @returns {{bmi:number, bodyFat:number, leanMass:number, muscleMass:number, boneMass:number,
   *            waterPercent:number, proteinPercent:number, impedance:number|null, algorithm:string}}
   */
  function computeBodyComposition(input) {
    const { weight, heightCm, age, sex } = input;
    const impedance = input.impedance == null ? null : Number(input.impedance);
    const heightM = heightCm / 100;
    const bmi = weight / (heightM * heightM);
    const validR = impedance != null && impedance >= 100 && impedance <= 1500
      ? impedance
      : null;

    let bodyFat;
    let algorithm;
    if (validR != null) {
      const h2 = heightCm * heightCm;
      let ffm;
      if (sex === 'male') {
        ffm = 9.33285 + 0.00066360 * h2 - 0.02117 * validR + 0.62854 * weight - 0.12380 * age;
        const initial = (100 * (weight - ffm)) / weight;
        if (initial >= 20) {
          ffm = 14.52435 + 0.00088580 * h2 - 0.02999 * validR + 0.42688 * weight - 0.07002 * age;
        }
      } else {
        ffm = 10.43485 + 0.00064602 * h2 - 0.01397 * validR + 0.42087 * weight;
        const initial = (100 * (weight - ffm)) / weight;
        if (initial >= 30) {
          ffm = 9.37938 + 0.00091186 * h2 - 0.01466 * validR + 0.29990 * weight - 0.07012 * age;
        }
      }
      ffm = clamp(ffm, weight * 0.35, weight * 0.97);
      bodyFat = (100 * (weight - ffm)) / weight;
      algorithm = 'segal_1988';
    } else {
      const sexValue = sex === 'male' ? 1 : 0;
      bodyFat = 1.2 * bmi + 0.23 * age - 10.8 * sexValue - 5.4;
      algorithm = 'deurenberg_1991';
    }

    const minFat = sex === 'male' ? 3 : 8;
    const fat = clamp(bodyFat, minFat, 60);
    const bonePercent = sex === 'male' ? 4.5 : 4.0;
    const musclePercent = clamp(100 - fat - bonePercent, 20, 95);
    const waterPercent = clamp((100 - fat) * 0.7, 25, 80);
    const proteinPercent = clamp((100 - fat) * 0.238, 5, 35);

    const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
    return {
      bmi: round(bmi, 1),
      bodyFat: round(fat, 1),
      leanMass: round(weight * (1 - fat / 100), 1),
      muscleMass: round((weight * musclePercent) / 100, 1),
      boneMass: round((weight * bonePercent) / 100, 1),
      waterPercent: round(waterPercent, 1),
      proteinPercent: round(proteinPercent, 1),
      impedance: validR != null ? Math.round(validR) : null,
      algorithm,
    };
  }

  global.AFUBIA = { computeBodyComposition };
})(window);
