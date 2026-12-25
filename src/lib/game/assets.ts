// ==================== 舰队总资产（唯一真值） ====================
// 本模块是「舰队总资产」的唯一计算来源，UI 展示与系统判定（股息/誊录仪等）共用同一口径。
//
// 口径约定：产品按标价（currentSellPrice）估值，【不】计入售价加成（银河之心技能 sellPriceBonus、
// 事件/星尘集市临时 sellBonuses）。星工仓库（特材 M / 制品 SP）按各自**基准价 J** 估值（用户 2026-12-25
// Q2：特材与制品都按 basePrice，不计卖价加成、不用内部成本 I、不读当前行情 productPrices）。原因：
//   1. 账实相符 —— 玩家看到的总资产与系统用于判定（股息、誊录仪、破产相关）的总资产是同一个数；
//   2. 加成是「卖出时才兑现的交易溢价」，属于交易行为而非资产本身的价值；
//   3. 避免加成流派在「按总资产发钱」的机制上被二次放大，利于控制后期通胀。
// 修改资产口径时只需改这里，UI 与结算不会再分叉。

import type { Mothership, Stock, RawMaterial, Product } from '@/types/game';
import type { StarIndustryState } from '@/types/starTech';
import { getPlanetGood } from '@/data/planetGoods';
import { STAR_RECIPE_BY_ID, STAR_RECIPE_IDS } from '@/data/starTech/index';
import { getStarItemCount } from '@/lib/starTech/inventory';

/**
 * 计算舰队总资产（不含售价加成）。
 * 构成：现金 - 贷款未还 + 持仓股票市值 + 原料库存市值 + 产品库存标价 + **星产库存（按 basePrice）**
 *      + **星工库存（24 特材 + 24 制品，均按 basePrice J）**（仅当传入第 6 参 starIndustry）。
 *
 * ⚠ 星产计入总资产是**用户 2026-12-03 裁定**（docs/04 §12.7 S1：
 *   「算 ✓ 与原料同口径 ✓ 会轻微抬高股息」）。数量口径与原料一致：只算持有量，不算上限/产出。
 *   唯一真值仍是本函数 —— 股息（`shipTurn`）与总览显示都读它。
 */
export function getShipTotalAssets(
  ship: Mothership,
  stocks: Stock[],
  materials: RawMaterial[],
  products: Product[],
  /** 星产库存（`mining.goods`；缺省 = 没有星产，旧调用点/纯逻辑测试可不传） */
  planetGoods: Record<string, number> = {},
  /** 星工仓库（`starIndustry`；缺省 = 不计星工库存，旧调用值不变）。
   *  Q2：特材与制品都按 `STAR_RECIPE_BY_ID[id].basePrice`（J）计，**不按当前行情价**、不计卖价加成。 */
  starIndustry?: StarIndustryState
): number {
  let total = ship.gold;
  const loanDebt = ship.loans.reduce((sum, l) => sum + (l.totalRepay - l.repaid), 0);
  total -= loanDebt;

  Object.entries(ship.stockHoldings).forEach(([stockId, count]) => {
    const stock = stocks.find((s) => s.id === stockId);
    if (stock && count > 0) total += stock.currentPrice * count;
  });

  Object.entries(ship.materials).forEach(([matId, count]) => {
    const mat = materials.find((m) => m.id === matId);
    if (mat && count > 0) total += mat.currentPrice * count;
  });

  // 产品按标价估值，不计售价加成（统一口径，见文件头注释）
  ship.products.forEach((p) => {
    const product = products.find((pr) => pr.id === p.productId);
    if (product) total += product.currentSellPrice;
  });

  // 星产按 basePrice 估值（与原料同口径；价格表唯一真值 = data/planetGoods）
  Object.entries(planetGoods).forEach(([goodId, count]) => {
    const def = getPlanetGood(goodId);
    if (def && count > 0) total += def.basePrice * count;
  });

  // 星工仓库（Q2）：24 特材 + 24 制品统一按各自 basePrice（J）估值；数量读取复用 inventory.getStarItemCount。
  // 不读 productPrices（行情价只影响星工出口价，不计入资产）；缺账本 / 非法数量按 0（不崩）。
  if (starIndustry) {
    const starBooks: StarIndustryState = {
      ...starIndustry,
      materials: starIndustry.materials ?? {},
      products: starIndustry.products ?? {},
    };
    for (const id of STAR_RECIPE_IDS) {
      const count = getStarItemCount(starBooks, id);
      if (count > 0) total += STAR_RECIPE_BY_ID[id].basePrice * count;
    }
  }

  return Math.round(total);
}
