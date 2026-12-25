// ==================== 星工制造：行情波动与星工出口（纯函数） ====================
// 用户 2026-12-25 已确认口径（docs/星工制造V4.1_实施计划.md 文首 Q1/Q2）：
//  · 星工行情每回合独立：50% 涨 / 50% 跌，幅度 0~25%；始终以基准价 J 重算，不按上回合复利，
//    不受股票休市影响（与原材料/普通产品同）。
//  · 星工出口只卖制品（SP01–SP24），不卖特材（M01–M24）与基础原料/星产。
//  · 星工出口单价 = 当前星工行情价 × getSellPriceBreakdown(ship).multiplier（与普通产品
//    getProductSellUnitPrice 同一口径；母舰技能 / 事件套装 / 联盟自动计入）。
//    不吃势力声望 / 距离 / 特产 buff，也不读 sellDemands（没有出售数量上限，可卖到库存 0）。
//  · 唯一位置门禁 = tradeHereBlock(ship)（跃迁中 / 不在势力星系 → 中文原因）。
//  · 出售只扣 products、加金币、写金币流水；不改 productPrices / codex / 其它库存与声望。

import type { GameState } from '@/types/game';
import type { StarIndustryState } from '@/types/starTech';
import { STAR_PRODUCT_BY_ID, STAR_PRODUCT_IDS } from '@/data/starTech/index';
import { getProductSellUnitPrice } from '@/data/modules';
import { tradeHereBlock } from '@/lib/galaxy/access';
import { pushGoldLog } from '@/lib/turn/goldLog';
import { getStarItemCount, getStarItemShortfallReason, isStarProductId } from './inventory';

/** 星工制品专属行情波动上限（唯一一份；勿与普通 43 产品的 `PRODUCT_PRICE_LIMITS` 混用）。 */
export const STAR_PRICE_LIMITS = { maxUp: 0.25, maxDown: 0.25 } as const;

/** 每回合星工行情滚动（纯函数）：24 个 SP 各自独立掷 2 次随机数（先方向、再幅度），
 *  基于 `STAR_PRODUCT_BY_ID[id].basePrice` 重算，绝不参考上一回合/入参的行情价（不复利）。
 *  · 返回新对象；只替换 productPrices（新对象，仅 24 个合法 SP 键），其余字段保留原引用；
 *  · 不修改入参；非 SP 键不会被写入。
 *  ⚠ 随机调用次序：必须在现有 原料 / 产品 / 股票 的全部随机调用之后调用（priceFluctuation 末尾），
 *    否则会改变旧系统的同序列结果。 */
export function fluctuateStarProductPrices(industry: StarIndustryState): StarIndustryState {
  const productPrices: StarIndustryState['productPrices'] = {};
  const { maxUp, maxDown } = STAR_PRICE_LIMITS;
  for (const id of STAR_PRODUCT_IDS) {
    const base = STAR_PRODUCT_BY_ID[id].basePrice;
    let multiplier: number;
    if (Math.random() < 0.5) {
      // 50% 跌：基准价 × (1 − 随机 0%~maxDown%)
      multiplier = 1 - Math.random() * maxDown;
    } else {
      // 50% 涨：基准价 × (1 + 随机 0%~maxUp%)
      multiplier = 1 + Math.random() * maxUp;
    }
    let price = Math.round(base * multiplier);
    const lowerLimit = Math.round(base * (1 - maxDown));
    const upperLimit = Math.round(base * (1 + maxUp));
    price = Math.max(lowerLimit, Math.min(upperLimit, price));
    price = Math.max(10, price);
    productPrices[id] = price;
  }
  return { ...industry, productPrices };
}

/** 当前星工行情价：读 `productPrices`；缺键 / 非法值回落到 basePrice J；未知 SP 返回 0。
 *  ⚠ 行情价只用于「星工出口」；计入总资产的是 basePrice（Q2），不要混。 */
export function getStarProductMarketPrice(
  industry: StarIndustryState | undefined,
  productId: string
): number {
  if (!isStarProductId(productId)) return 0;
  const price = industry?.productPrices?.[productId];
  if (typeof price === 'number' && Number.isFinite(price) && price > 0) return price;
  return STAR_PRODUCT_BY_ID[productId].basePrice;
}

/** 单件星工出口价 = 当前星工行情价 × 普通产品同一卖价加成（唯一口径 getProductSellUnitPrice）。
 *  未知 SP / 无母舰返回 0（不抛）。 */
export function getStarProductSellUnitPrice(state: GameState, productId: string): number {
  if (!isStarProductId(productId)) return 0;
  const ship = state.ships[0];
  if (!ship) return 0;
  return getProductSellUnitPrice(getStarProductMarketPrice(state.starIndustry, productId), ship);
}

/** 星工出口总收益 = 单价 × 数量（数量非法返回 0；是否可卖由 getStarProductSellGate 判定）。 */
export function getStarProductSellRevenue(state: GameState, productId: string, quantity: number): number {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return 0;
  return getStarProductSellUnitPrice(state, productId) * quantity;
}

export interface StarProductSellGate {
  ok: boolean;
  reason?: string;
}

/** 星工出口前置校验（唯一真值；hook / 后续 UI 都读它）：
 *  合法 SP → 停靠势力星系（tradeHereBlock，**不查**声望/需求）→ 数量为正整数 → 库存足量。
 *  不读 sellDemands，没有另外的出售数量上限。 */
export function getStarProductSellGate(
  state: GameState,
  productId: string,
  quantity: number
): StarProductSellGate {
  if (!isStarProductId(productId)) return { ok: false, reason: `未知的星工制品：${productId}` };
  const hereBlock = tradeHereBlock(state.ships[0]);
  if (hereBlock) return { ok: false, reason: hereBlock };
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return { ok: false, reason: '星工出口数量必须为正整数' };
  }
  const have = state.starIndustry ? getStarItemCount(state.starIndustry, productId) : 0;
  if (quantity > have) return { ok: false, reason: getStarItemShortfallReason(productId, quantity, have) };
  return { ok: true };
}

/** 出售星工制品（纯函数）：校验失败原样返回同一 state（不扣、不改）；成功时
 *  · 扣 `starIndustry.products[productId]`（复制 products / starIndustry，不改入参）；
 *  · `ships[0].gold += 单价 × 数量`，先改金币再 pushGoldLog（正数流水，balanceAfter = 新余额）；
 *  · 不动 productPrices / codex / materials / 声望 / 特产库存 / sellDemands。 */
export function applySellStarProduct(
  prev: GameState,
  productId: string,
  quantity: number
): { state: GameState; result: { success: boolean; message: string } } {
  const gate = getStarProductSellGate(prev, productId, quantity);
  if (!gate.ok || !isStarProductId(productId)) {
    return { state: prev, result: { success: false, message: gate.reason ?? '星工出口失败' } };
  }
  const ship = prev.ships[0];
  if (!ship) return { state: prev, result: { success: false, message: '舰队不存在' } };
  const def = STAR_PRODUCT_BY_ID[productId];
  const have = getStarItemCount(prev.starIndustry, productId);
  const revenue = getStarProductSellUnitPrice(prev, productId) * quantity;

  const nextShip = { ...ship };
  nextShip.gold += revenue;
  // 与普通产品出售 / 打探同口径：卖到金币回正时解除破产标记（否则大额星工出口也救不回破产）
  if (nextShip.bankrupt && nextShip.gold > 0) nextShip.bankrupt = false;
  pushGoldLog(nextShip, prev.turn, revenue, `星工出口：${def.name}×${quantity}`);

  const products: StarIndustryState['products'] = { ...prev.starIndustry.products, [productId]: have - quantity };
  const starIndustry: StarIndustryState = { ...prev.starIndustry, products };
  const ships = [...prev.ships];
  ships[0] = nextShip;
  return {
    state: { ...prev, ships, starIndustry },
    result: { success: true, message: `星工出口：${def.name}×${quantity}，获得${revenue}金币` },
  };
}
