// ==================== 星工制造：初始状态与存档归一化（纯函数） ====================
// 星工制造（saveVersion 12）的数据地基。本轮只建状态与兜底，不在这里做生产/扣费/回合推进。

import type {
  StarIndustryState,
  StarLineMode,
  StarLineState,
  StarMaterialId,
  StarProductId,
  StarRecipeId,
} from '@/types/starTech';
import {
  STAR_MATERIAL_IDS,
  STAR_PRODUCT_BY_ID,
  STAR_PRODUCT_IDS,
  STAR_RECIPE_IDS,
} from '@/data/starTech/index';

const STAR_RECIPE_ID_SET: ReadonlySet<string> = new Set<string>(STAR_RECIPE_IDS);
const STAR_PRODUCT_ID_SET: ReadonlySet<string> = new Set<string>(STAR_PRODUCT_IDS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isStarRecipeId(value: unknown): value is StarRecipeId {
  return typeof value === 'string' && STAR_RECIPE_ID_SET.has(value);
}

function isStarProductId(value: unknown): value is StarProductId {
  return typeof value === 'string' && STAR_PRODUCT_ID_SET.has(value);
}

/** 新开局 / 旧档兜底 / 读档归一化的唯一初始工厂。
 *  · 每次调用都新建全部嵌套对象与数组，绝不共享可变引用；
 *  · productPrices 初始为全部 24 个 SP 的基准价（工作簿 J 列 = basePrice）；
 *  · materials / products / lines 为空，codex 为空。 */
export function createInitialStarIndustryState(): StarIndustryState {
  const productPrices: Partial<Record<StarProductId, number>> = {};
  for (const id of STAR_PRODUCT_IDS) {
    productPrices[id] = STAR_PRODUCT_BY_ID[id].basePrice;
  }
  return {
    materials: {},
    products: {},
    productPrices,
    lines: {},
    codex: [],
  };
}

/** 把未知的存档值收敛为可安全使用的 StarIndustryState。
 *  · 整个字段缺失 / 非对象 → 全新默认态；
 *  · 特材、制品库存：只留合法 id 且为非负安全整数的值；其它键/值直接忽略；
 *  · productPrices：以全部 24 个 basePrice 为底，合法正安全整数行情价覆盖；
 *  · codex：只留合法 SP，按首次出现顺序去重；
 *  · lines：只留结构合法的条目；uid 不能为空；mode 必须合法；recipeId 必须合法或 null；
 *    batch 为 null 或必须是 { recipeId 合法、progress/turns 非负安全整数且 progress <= turns }；
 *  · 返回值与 raw 不共享任何对象/数组引用。 */
export function normalizeStarIndustryState(raw: unknown): StarIndustryState {
  const out = createInitialStarIndustryState();
  if (!isRecord(raw)) return out;

  if (isRecord(raw.materials)) {
    const rawMaterials = raw.materials;
    for (const id of STAR_MATERIAL_IDS) {
      if (!hasOwn(rawMaterials, id)) continue;
      const value = rawMaterials[id];
      if (isNonNegativeInteger(value)) out.materials[id as StarMaterialId] = value;
    }
  }

  if (isRecord(raw.products)) {
    const rawProducts = raw.products;
    for (const id of STAR_PRODUCT_IDS) {
      if (!hasOwn(rawProducts, id)) continue;
      const value = rawProducts[id];
      if (isNonNegativeInteger(value)) out.products[id as StarProductId] = value;
    }
  }

  // productPrices 始终给出全部 24 个键：非法/缺失的只回落到各自 basePrice。
  if (isRecord(raw.productPrices)) {
    const rawPrices = raw.productPrices;
    for (const id of STAR_PRODUCT_IDS) {
      if (!hasOwn(rawPrices, id)) continue;
      const value = rawPrices[id];
      if (isNonNegativeInteger(value) && value > 0) out.productPrices[id] = value;
    }
  }

  if (Array.isArray(raw.codex)) {
    const seen = new Set<string>();
    for (const item of raw.codex) {
      if (!isStarProductId(item) || seen.has(item)) continue;
      seen.add(item);
      out.codex.push(item);
    }
  }

  if (isRecord(raw.lines)) {
    const rawLines = raw.lines;
    for (const uid of Object.keys(rawLines)) {
      // uid 非空；并跳过会污染普通对象原型的特殊键（正常 uid 不受影响）。
      if (!uid.trim()) continue;
      if (uid === '__proto__' || uid === 'constructor' || uid === 'prototype') continue;
      const rawLine = rawLines[uid];
      if (!isRecord(rawLine)) continue;

      const modeRaw = rawLine.mode;
      if (modeRaw !== 'stop' && modeRaw !== 'single' && modeRaw !== 'continuous') continue;
      const mode: StarLineMode = modeRaw;

      const recipeIdRaw = rawLine.recipeId;
      if (recipeIdRaw !== null && !isStarRecipeId(recipeIdRaw)) continue;
      const recipeId: StarRecipeId | null = recipeIdRaw === null
        ? null
        : (recipeIdRaw as StarRecipeId);

      let batch: StarLineState['batch'] = null;
      const batchRaw = rawLine.batch;
      if (batchRaw !== undefined && batchRaw !== null) {
        if (!isRecord(batchRaw)) continue;
        const batchRecipeId = batchRaw.recipeId;
        const progress = batchRaw.progress;
        const turns = batchRaw.turns;
        if (!isStarRecipeId(batchRecipeId)) continue;
        if (!isNonNegativeInteger(progress) || !isNonNegativeInteger(turns)) continue;
        if (progress > turns) continue;
        batch = { recipeId: batchRecipeId, progress, turns };
      }

      out.lines[uid] = { recipeId, mode, batch };
    }
  }

  return out;
}
