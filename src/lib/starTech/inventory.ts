// ==================== 星工制造：库存读取与星工实物扣减（纯函数） ====================
// 星工实物（M 特材 / SP 制品）只存在 `StarIndustryState` 的 materials / products 两本账里。
// 基础原料（`ship.materials`）与星产（`mining.goods`）各有唯一真值，不在这里镜像。
// ⚠ 写操作全部返回新对象（连同 lines/batch 等深层引用都不与原对象共享），不修改入参；
//    deductStarItems 先整单校验，不足时抛错且不产生任何扣减 / 负库存。

import type {
  StarIndustryState,
  StarItemCost,
  StarMaterialId,
  StarProductId,
  StarRecipeId,
} from '@/types/starTech';
import {
  STAR_MATERIAL_BY_ID,
  STAR_PRODUCT_BY_ID,
  STAR_RECIPE_BY_ID,
  STAR_RECIPE_IDS,
} from '@/data/starTech/index';

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function isStarMaterialId(id: string): id is StarMaterialId {
  return hasOwn(STAR_MATERIAL_BY_ID, id);
}

export function isStarProductId(id: string): id is StarProductId {
  return hasOwn(STAR_PRODUCT_BY_ID, id);
}

export function isStarRecipeId(id: string): id is StarRecipeId {
  return hasOwn(STAR_RECIPE_BY_ID, id);
}

/** 星工物品中文名（M / SP 的显示名唯一出口） */
export function getStarRecipeName(id: StarRecipeId): string {
  return STAR_RECIPE_BY_ID[id]?.name ?? id;
}

/** 星工物品的玩家可读阶位标签（如「二阶星工制品」「一阶星工特材」）；不向玩家暴露内部编号。 */
export function getStarItemTierLabel(id: StarRecipeId): string {
  const def = STAR_RECIPE_BY_ID[id];
  if (!def) return '';
  const tier = def.tier === 1 ? '一阶' : def.tier === 2 ? '二阶' : '三阶';
  return `${tier}星工${isStarMaterialId(id) ? '特材' : '制品'}`;
}

function normalizeStarCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** 读星工库存：M → materials，SP → products；非法 id / 缺键 / 非法值一律 0。 */
export function getStarItemCount(industry: StarIndustryState, id: StarRecipeId): number {
  if (isStarMaterialId(id)) return normalizeStarCount(industry.materials[id]);
  if (isStarProductId(id)) return normalizeStarCount(industry.products[id]);
  return 0;
}

export interface StarItemRequirementLine {
  id: StarRecipeId;
  need: number;
  have: number;
  missing: number;
}

/** 只取合法 M/SP 且 need > 0 的成本项；顺序固定为 M01–M24 → SP01–SP24（与 cost 的键顺序无关）。 */
function starCostRows(cost: StarItemCost | undefined): Array<[StarRecipeId, number]> {
  const rows: Array<[StarRecipeId, number]> = [];
  if (!cost) return rows;
  for (const id of STAR_RECIPE_IDS) {
    const need = cost[id];
    if (typeof need !== 'number' || !Number.isFinite(need) || need <= 0) continue;
    rows.push([id, need]);
  }
  return rows;
}

/** 成本中所有 need > 0 的星工物品明细（含已凑足的；missing = max(0, need - have)）。 */
export function getStarItemNeeds(
  industry: StarIndustryState,
  cost: StarItemCost,
): StarItemRequirementLine[] {
  return starCostRows(cost).map(([id, need]) => {
    const have = getStarItemCount(industry, id);
    return { id, need, have, missing: Math.max(0, need - have) };
  });
}

/** 缺料明细：只列 need > 0 且实际不足（missing > 0）的项；顺序固定为 M01–M24 → SP01–SP24。 */
export function getStarItemShortfall(
  industry: StarIndustryState,
  cost: StarItemCost,
): StarItemRequirementLine[] {
  return getStarItemNeeds(industry, cost).filter((line) => line.missing > 0);
}

/** 单件缺料中文原因（gate / 科技 / 领袖 / 造舰共用同一种口吻）。 */
export function getStarItemShortfallReason(id: StarRecipeId, need: number, have: number): string {
  return `星工库存不足：${getStarRecipeName(id)}（${getStarItemTierLabel(id)}）不足（现有 ${have}，需要 ${need}）`;
}

/** 第一个实际缺项的原因；足量返回 null。顺序 = 固定 M → SP，不受 cost 键顺序影响。 */
export function firstMissingStarItems(
  industry: StarIndustryState,
  cost: StarItemCost,
): string | null {
  const first = getStarItemShortfall(industry, cost)[0];
  if (!first) return null;
  return getStarItemShortfallReason(first.id, first.need, first.have);
}

export function canAffordStarItems(industry: StarIndustryState, cost: StarItemCost): boolean {
  return getStarItemShortfall(industry, cost).length === 0;
}

/** 深拷贝一份星工状态（lines / batch 都新建；所有写操作先克隆再改，保证入参绝不被修改）。 */
export function cloneStarIndustryState(industry: StarIndustryState): StarIndustryState {
  const lines: StarIndustryState['lines'] = {};
  for (const [uid, line] of Object.entries(industry.lines)) {
    lines[uid] = {
      recipeId: line.recipeId,
      mode: line.mode,
      batch: line.batch ? { ...line.batch } : null,
    };
  }
  return {
    materials: { ...industry.materials },
    products: { ...industry.products },
    productPrices: { ...industry.productPrices },
    lines,
    codex: [...industry.codex],
  };
}

/** 扣减星工实物（纯函数）。整单不足时抛错且不产生任何改动（调用方应先 canAfford 校验）。 */
export function deductStarItems(
  industry: StarIndustryState,
  cost: StarItemCost,
): StarIndustryState {
  const shortfall = getStarItemShortfall(industry, cost);
  if (shortfall.length > 0) {
    const first = shortfall[0];
    throw new Error(getStarItemShortfallReason(first.id, first.need, first.have));
  }
  const out = cloneStarIndustryState(industry);
  for (const [id, need] of starCostRows(cost)) {
    if (isStarMaterialId(id)) out.materials[id] = getStarItemCount(industry, id) - need;
    else out.products[id] = getStarItemCount(industry, id) - need;
  }
  return out;
}

/** 入库（纯函数）：M → materials，SP → products；不碰 codex（codex 的收录语义在完工处）。 */
export function addStarItem(
  industry: StarIndustryState,
  id: StarRecipeId,
  amount: number,
): StarIndustryState {
  if (!isStarRecipeId(id)) throw new Error(`未知的星工物品：${id}`);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error(`星工入库数量必须是非负整数：${amount}`);
  }
  if (amount === 0) return industry;
  const out = cloneStarIndustryState(industry);
  if (isStarMaterialId(id)) out.materials[id] = getStarItemCount(industry, id) + amount;
  else out.products[id] = getStarItemCount(industry, id) + amount;
  return out;
}

/** 批量入库（纯函数）：逐项复用 addStarItem（同一套合法 id / 非负整数校验）；
 *  成本里没有正数需求时原样返回同一对象（不制造无意义的新引用）。 */
export function addStarItems(
  industry: StarIndustryState,
  cost: StarItemCost | undefined,
): StarIndustryState {
  let out = industry;
  for (const [id, amount] of starCostRows(cost)) {
    out = addStarItem(out, id, amount);
  }
  return out;
}

/** 星工实物成本的中文一行（`星纹碳金×1 + …`）：UI 只渲染，不自己拼数字。
 *  顺序固定 M→SP；0 / 非法 / 未知键忽略；空成本返回空串。 */
export function formatStarItemCost(cost: StarItemCost | undefined): string {
  return starCostRows(cost)
    .map(([id, need]) => `${getStarRecipeName(id)}×${need}`)
    .join(' + ');
}

/** 带阶位指引的星工实物费用一行（领袖升级等场景：`零点能供热核心×1，二阶星工制品`）。
 *  同样只给玩家看名称与阶位，不暴露内部编号。 */
export function formatStarItemCostWithTier(cost: StarItemCost | undefined): string {
  return starCostRows(cost)
    .map(([id, need]) => `${getStarRecipeName(id)}×${need}，${getStarItemTierLabel(id)}`)
    .join(' + ');
}
