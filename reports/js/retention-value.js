/** 定着の取りこぼし額（C5）。画面切替とテストで共有する純関数。 */

/**
 * A: LTV差分方式
 * （目標LTV − 実績LTV）× 人数。負の差分は取りこぼし0。
 */
export function missAmountLtvGap({ targetLtv, actualLtv, count }) {
  const gap = Number(targetLtv) - Number(actualLtv);
  const n = Number(count) || 0;
  return Math.round(Math.max(0, gap) * n);
}

/**
 * B: 定着率差方式
 * （目標定着率 − 実定着率）× 対象患者数 × LTV。負の差分は取りこぼし0。
 * rate は 0〜1。
 */
export function missAmountRetentionGap({ targetRate, actualRate, count, ltv }) {
  const gap = Number(targetRate) - Number(actualRate);
  const n = Number(count) || 0;
  const unit = Number(ltv) || 0;
  return Math.round(Math.max(0, gap) * n * unit);
}
