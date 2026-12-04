// ==================== 特产买卖价格（唯一真值） ====================
// 结算（hooks/useTrade 的 buySpecialty / sellSpecialty / blackMarketBuy）与
// 贸易面板显示（components/TradePanel）共用本文件，勿再各写一份。
//
// 为什么单独建这个文件：显示侧曾漏掉「讨价还价 AI 9 折」「反垄断 1.1×」「套利凭证 1.05×」「贸易枢纽 1.15×」，
// 并且买入价的分步 ceil / 黑市价的"末尾一次 ceil"与结算不一致 → 玩家看到的价/收益与实收不符。
//
// 口径一律以**结算**为准（本文件就是从结算代码逐字搬移出来的，未改数值）。

import { FACTIONS, getReputationTier } from '@/data/factions';
import { RELIC_BARGAIN_AI, RELIC_ANTI_MONOPOLY, RELIC_ARBITRAGE_NOTE } from '@/data/relics';
import { MODULE_TRADE_HUB } from '@/data/modules';
import { BLACK_MARKET_DEFAULT } from '@/data/exchangeRates';
import type { Colony } from '@/types/colony';
import { BUILDING_TIDE_TRADE } from '@/data/colony/buildings';
import { isStarBuildingActive, STAR_TRADE_SELL_PCT } from '@/lib/colony/starBuildings';

/** 特产买入单价（分步向上取整：声望折扣/加价 → 涨价 buff → 讨价还价 AI 9 折） */
export function getSpecialtyBuyUnitPrice(
  factionId: string,
  factionPrices: Record<string, number>,
  reputation: number,
  buyBuffMult: number,
  relicIds: string[]
): number {
  const faction = FACTIONS.find((f) => f.id === factionId);
  const tier = getReputationTier(reputation);
  let price = factionPrices[factionId] || faction?.basePrice || 0;
  if (reputation < -20 || tier.discount > 0) price = Math.ceil(price * (1 - tier.discount));
  price = Math.ceil(price * buyBuffMult);
  if (relicIds.includes(RELIC_BARGAIN_AI)) price = Math.ceil(price * 0.9);
  return price;
}

/** 黑市采购总价（市场价 × 涨价 buff × 黑市倍率 × 数量，**末尾一次 ceil**；不含声望折扣） */
export function getBlackMarketTotal(
  factionId: string,
  factionPrices: Record<string, number>,
  buyBuffMult: number,
  blackMarketMultiplier: number,
  qty: number
): number {
  const faction = FACTIONS.find((f) => f.id === factionId);
  const basePrice = factionPrices[factionId] || faction?.basePrice || 0;
  return Math.ceil(basePrice * buyBuffMult * (blackMarketMultiplier || BLACK_MARKET_DEFAULT) * qty);
}

/** 黑市"最大可买数量"（唯一真值：与 getBlackMarketTotal 的末尾一次 ceil 严格等价）。
 *  推导：ceil(单价 × qty) ≤ 金币 ⟺ 单价 × qty ≤ 金币（金币为整数）⟺ qty ≤ 金币 / 单价，
 *  故取 floor(金币 / **未取整**单价)。旧实现在面板里写 `floor(金币 / ceil(单价))`，
 *  比真实可买量偏保守（例如单价 1000.1、金币 3002 时可买 3 件，旧算法只给 2 件）。 */
export function getBlackMarketMaxQty(
  factionId: string,
  factionPrices: Record<string, number>,
  buyBuffMult: number,
  blackMarketMultiplier: number,
  gold: number
): number {
  const faction = FACTIONS.find((f) => f.id === factionId);
  const basePrice = factionPrices[factionId] || faction?.basePrice || 0;
  const unit = basePrice * buyBuffMult * (blackMarketMultiplier || BLACK_MARKET_DEFAULT);
  if (unit <= 0) return 0;
  return Math.max(0, Math.floor(gold / unit));
}

/** 星产卖出单价（**唯一真值**）：`basePrice × 距离/政策/波动乘数 × 声望修正`。
 *  · 口径（docs/04 §12.5 I5）：星产**受声望与距离折价**，但**不受特产 buff / 遗物 / 套装影响** ——
 *    所以它是与 `getSpecialtySellRevenue` **分开的一条计算**，不要合并进那个乘区。
 *  · 声望修正直接取 `getReputationTier(rep).discount`：正数 → 卖得更贵（友善以上），
 *    负数 → 被压价（敌意 −40% / 不信任 −20%），与买价的折扣表**同一张表**（不另造一套）。
 *  · `sellMultiplier` = `state.factionSellMultipliers[当前停靠势力]`（距离×政策×波动，已钳上限）；
 *    没有势力 / 缺省时按 1 处理（= 基准价）。 */
export function getPlanetGoodSellUnitPrice(
  basePrice: number,
  reputation: number,
  sellMultiplier: number,
): number {
  const mult = sellMultiplier > 0 ? sellMultiplier : 1;
  const repFix = 1 + getReputationTier(reputation).discount;
  return Math.max(0, Math.round(basePrice * mult * repFix));
}

/** 星产卖出总收益 = 单价 × 数量（**显示与结算同源**：先算单价再乘数量，不再二次取整，
 *  否则会出现"面板显示 +N、实收 N±1"的经典分叉）。 */
export function getPlanetGoodSellRevenue(unitPrice: number, qty: number): number {
  return Math.max(0, Math.round(unitPrice) * Math.max(0, Math.floor(qty)));
}

/** 特产卖出总收益（收购价 × 数量 × 反垄断 × 套利凭证 × 贸易枢纽 × 潮汐贸易站 × 售出 buff，**末尾一次 round**）
 *  收购单价由调用方用 getSellPrice 先算好传入（本函数只负责加成与取整）。
 *  `colony` = 殖民地（星产建筑「潮汐贸易站」B36 生效时 +10%；缺省 = 不加成，旧调用点不受影响）。 */
export function getSpecialtySellRevenue(
  qty: number,
  unitSellPrice: number,
  sellBuffMult: number,
  relicIds: string[],
  moduleIds: string[],
  colony?: Colony
): number {
  const relicBonus = relicIds.includes(RELIC_ANTI_MONOPOLY) ? 1.1 : 1;
  const arbitrageBonus = relicIds.includes(RELIC_ARBITRAGE_NOTE) ? 1.05 : 1;
  const tradeHubBonus = moduleIds.includes(MODULE_TRADE_HUB) ? 1.15 : 1;
  const starBonus = isStarBuildingActive(colony, BUILDING_TIDE_TRADE) ? 1 + STAR_TRADE_SELL_PCT : 1;
  return Math.round(unitSellPrice * qty * relicBonus * arbitrageBonus * tradeHubBonus * starBonus * sellBuffMult);
}
