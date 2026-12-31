// ==================== 星工制造：开工 / 停机 / 每回合推进（纯函数） ====================
// 所有写操作返回新对象，绝不修改传入 state 的嵌套对象；失败时返回原 state 引用。
// 唯一开工门 = gates.getStarLineGate（科技 / 人员 / 三类库存）。本文件不判电。
//
// processStarIndustryTurn 严格按 docs/星工制造V4.1_实施计划.md §4.3：
//   ① 先结算本回合开始前已有的 batch：blackout / 未 active / 缺员 → 冻结；否则 progress+1；
//      达到 batch.turns（快照）→ 入库 1 件 + codex 收录 + 清 batch；single 回 stop，continuous 保留。
//   ② 已有 batch 全部处理完后，按 colony.buildings 的固定顺序给 mode==='continuous' && batch===null
//      的线做开工检查：getStarLineGate + 调用方 canAutoStart 都过才扣料开新批（progress=0，本轮不推进）。
//   ③ 每次结算每个实例最多完工一次、最多新开一次；不自动开 stop / single，不暗改建筑/人口/能源。

import type { GameState } from '@/types/game';
import type { Colony } from '@/types/colony';
import type {
  StarIndustryState,
  StarItemCost,
  StarRecipeId,
} from '@/types/starTech';
import type { PlanetGoodId } from '@/types/mining';
import { STAR_RECIPE_BY_ID } from '@/data/starTech/index';
import { getStarBuildingDef, getStarLineGate } from './gates';
import {
  addStarItem,
  cloneStarIndustryState,
  deductStarItems,
  isStarProductId,
  isStarRecipeId,
} from './inventory';

export type StarActionResult =
  | { ok: true; state: GameState }
  | { ok: false; state: GameState; reason: string };

/** 星工线的在制耗电（不含任何 useFactor / 折扣；阶段 3 把它加进 computeColonyPower 的 totalUse）。
 *  只数：星工建筑 + active + 对应 lines[uid] 存在且 batch !== null。
 *  没有 batch（停机 / 已选配方 / 连产等待）不加；有 batch 时即使缺员 / 本回合 blackout 也照“在制”计。
 *  ⚠ 不判 batch 内缺员不等于可运行，只是文档的耗电口径。旧建筑（非星工）一律不计。 */
export function getStarIndustryPowerUse(
  colony: Colony,
  industry: StarIndustryState,
): number {
  let total = 0;
  for (const instance of colony.buildings) {
    if (!instance.active) continue;
    const def = getStarBuildingDef(instance.defId);
    if (!def) continue;
    const line = industry.lines[instance.uid];
    if (!line || line.batch === null) continue;
    total += def.powerConsumption ?? 0;
  }
  return total;
}

/** 只在停机（mode === 'stop' 且无 batch）时改上次配方；在制 / 连产等待一律拒绝。 */
export function starSetRecipe(
  state: GameState,
  uid: string,
  recipeId: StarRecipeId,
): StarActionResult {
  const instance = state.ships[0]?.colony?.buildings.find((building) => building.uid === uid);
  if (!instance) return { ok: false, state, reason: '找不到对应的星工建筑' };
  const buildingDef = getStarBuildingDef(instance.defId);
  if (!buildingDef) {
    return { ok: false, state, reason: '该建筑不是星工建筑' };
  }
  const recipeDef = isStarRecipeId(recipeId) ? STAR_RECIPE_BY_ID[recipeId] : undefined;
  if (!recipeDef) return { ok: false, state, reason: '未知的星工配方' };
  if (recipeDef.buildingId !== instance.defId) {
    return { ok: false, state, reason: `该配方不属于「${buildingDef.name}」` };
  }
  const line = state.starIndustry.lines[uid];
  if (line?.batch) return { ok: false, state, reason: '当前有批次在制，不能更换配方' };
  if (line && line.mode !== 'stop') return { ok: false, state, reason: '请先停机再更换配方' };
  if (line && line.recipeId === recipeId) return { ok: true, state };

  const industry = cloneStarIndustryState(state.starIndustry);
  industry.lines[uid] = { recipeId, mode: 'stop', batch: null };
  return { ok: true, state: { ...state, starIndustry: industry } };
}

/**
 * 开工（single / continuous）：要求该线当前没有 batch，且通过唯一开工门。
 * 成功时立刻一次性扣掉 raw / starMaterial / planetGood 三类投入并写入 batch（progress=0, turns=配方 F）。
 * 失败返回原 state 引用 + 中文 reason，不扣任何料。
 */
export function starStartBatch(
  state: GameState,
  uid: string,
  recipeId: StarRecipeId,
  mode: 'single' | 'continuous',
): StarActionResult {
  if (mode !== 'single' && mode !== 'continuous') {
    return { ok: false, state, reason: '无效的生产模式' };
  }
  const line = state.starIndustry.lines[uid];
  if (line?.batch) {
    const sameRecipe = line.recipeId === recipeId && line.batch.recipeId === recipeId;
    return {
      ok: false,
      state,
      reason: sameRecipe ? '该生产线已有在制批次，不能重复开工' : '当前有批次在制，不能更换配方',
    };
  }
  // 连续等待（mode continuous 且无 batch）时不允许借 start 改配方，必须先停机。
  if (line && line.mode !== 'stop' && line.recipeId !== null && line.recipeId !== recipeId) {
    return { ok: false, state, reason: '连产等待中不能更换配方，请先停机' };
  }
  const gate = getStarLineGate(state, uid, recipeId);
  if (!gate.ok) return { ok: false, state, reason: gate.reason };
  const recipe = isStarRecipeId(recipeId) ? STAR_RECIPE_BY_ID[recipeId] : undefined;
  const ship = state.ships[0];
  if (!recipe || !ship) return { ok: false, state, reason: '未知的星工配方' };

  const starCost: StarItemCost = {};
  let nextMaterials: Record<string, number> | null = null;
  let nextGoods: Record<PlanetGoodId, number> | null = null;
  for (const input of recipe.inputs) {
    if (input.source === 'raw') {
      if (!nextMaterials) nextMaterials = { ...ship.materials };
      nextMaterials[input.id] = (nextMaterials[input.id] ?? 0) - input.amount;
    } else if (input.source === 'starMaterial') {
      starCost[input.id] = (starCost[input.id] ?? 0) + input.amount;
    } else {
      if (!nextGoods) nextGoods = { ...state.mining.goods };
      nextGoods[input.id] = (nextGoods[input.id] ?? 0) - input.amount;
    }
  }

  let industry = cloneStarIndustryState(state.starIndustry);
  if (Object.keys(starCost).length > 0) industry = deductStarItems(industry, starCost);
  industry.lines[uid] = {
    recipeId,
    mode,
    batch: { recipeId, progress: 0, turns: recipe.turns },
  };

  let next: GameState = state;
  const materials = nextMaterials;
  if (materials) {
    next = {
      ...next,
      ships: next.ships.map((s, index) => (index === 0 ? { ...s, materials } : s)),
    };
  }
  const goods = nextGoods;
  if (goods) next = { ...next, mining: { ...next.mining, goods } };
  next = { ...next, starIndustry: industry };
  return { ok: true, state: next };
}

/**
 * 在制批次进行中切换「单批 / 连产」排程模式：只改线的 mode，不碰 batch / 进度 / recipeId，
 * 也不重新扣料或开工。当前批完成后的去向由 processStarIndustryTurn 按新 mode 处理：
 *   · single   → 当前批完成后 mode 回 stop，不再开下一批；
 *   · continuous → 当前批完成后尝试自动连下一批（仍走完整开工门与供电门）。
 * 无在制批次时走 starStartBatch 的正常开工流程，不在本函数里制造“等待中的单批”状态。
 */
export function starSetLineMode(
  state: GameState,
  uid: string,
  mode: 'single' | 'continuous',
): StarActionResult {
  const instance = state.ships[0]?.colony?.buildings.find((building) => building.uid === uid);
  if (!instance) return { ok: false, state, reason: '找不到对应的星工建筑' };
  const buildingDef = getStarBuildingDef(instance.defId);
  if (!buildingDef) return { ok: false, state, reason: '该建筑不是星工建筑' };
  const line = state.starIndustry.lines[uid];
  if (!line || !line.batch) {
    return { ok: false, state, reason: '当前没有在制批次，不能切换排程模式' };
  }
  if (line.mode === mode) return { ok: true, state };

  const industry = cloneStarIndustryState(state.starIndustry);
  industry.lines[uid] = { ...industry.lines[uid], mode };
  return { ok: true, state: { ...state, starIndustry: industry } };
}

/** 温和停机（幂等）：mode → stop，保留 recipeId 与 batch（不退款、不清进度）。 */
export function starStopLine(state: GameState, uid: string): StarActionResult {
  const line = state.starIndustry.lines[uid];
  if (!line || line.mode === 'stop') return { ok: true, state };
  const industry = cloneStarIndustryState(state.starIndustry);
  industry.lines[uid] = { ...line, mode: 'stop' };
  return { ok: true, state: { ...state, starIndustry: industry } };
}

/** 全部星工线 mode → stop（幂等；不影响 batch / recipeId；本来已停的线不动）。 */
export function starStopAll(state: GameState): StarActionResult {
  const lines = Object.values(state.starIndustry.lines);
  if (!lines.some((line) => line.mode !== 'stop')) return { ok: true, state };
  const industry = cloneStarIndustryState(state.starIndustry);
  for (const [uid, line] of Object.entries(industry.lines)) {
    if (line.mode !== 'stop') industry.lines[uid] = { ...line, mode: 'stop' };
  }
  return { ok: true, state: { ...state, starIndustry: industry } };
}

/** 连产等待线现在能不能自动开工（不含供电；阶段 3 的供电门仍走 opts.canAutoStart）。 */
export function canAutoStartStarLine(state: GameState, uid: string): boolean {
  const line = state.starIndustry.lines[uid];
  if (!line || line.mode !== 'continuous' || line.batch !== null || !line.recipeId) return false;
  return getStarLineGate(state, uid, line.recipeId).ok;
}

export interface StarTurnOptions {
  blackout: boolean;
  /** 追加的自动开工门（阶段 3 传真实供电判断）。返回 false 视为不开；不传 = 不加这道门。 */
  canAutoStart?: (state: GameState, uid: string, recipeId: StarRecipeId) => boolean;
}

export function processStarIndustryTurn(
  state: GameState,
  opts: StarTurnOptions,
): GameState {
  const buildings = state.ships[0]?.colony?.buildings;
  if (!buildings || buildings.length === 0) return state;

  let industry = cloneStarIndustryState(state.starIndustry);
  let changed = false;

  // ① 先结算本回合开始前已经在制的 batch（本轮新开的批绝不会进入这一段）
  for (const instance of buildings) {
    const def = getStarBuildingDef(instance.defId);
    if (!def) continue;
    const line = industry.lines[instance.uid];
    const batch = line?.batch;
    if (!line || !batch) continue;
    if (opts.blackout) continue;
    if (!instance.active) continue;
    if (instance.assignedPop < def.minPop) continue;

    const nextProgress = batch.progress + 1;
    if (nextProgress >= batch.turns) {
      industry = addStarItem(industry, batch.recipeId, 1);
      if (isStarProductId(batch.recipeId) && !industry.codex.includes(batch.recipeId)) {
        industry.codex.push(batch.recipeId);
      }
      industry.lines[instance.uid] = {
        recipeId: line.recipeId ?? batch.recipeId,
        mode: line.mode === 'single' ? 'stop' : line.mode,
        batch: null,
      };
    } else {
      industry.lines[instance.uid] = { ...line, batch: { ...batch, progress: nextProgress } };
    }
    changed = true;
  }

  let work: GameState = changed ? { ...state, starIndustry: industry } : state;

  // ② 已有 batch 都处理完之后，才按 colony.buildings 的固定顺序尝试连产开工
  if (!opts.blackout) {
    for (const instance of buildings) {
      const def = getStarBuildingDef(instance.defId);
      if (!def) continue;
      const line = work.starIndustry.lines[instance.uid];
      if (!line || line.mode !== 'continuous' || line.batch !== null || !line.recipeId) continue;
      const recipeId = line.recipeId;
      if (!getStarLineGate(work, instance.uid, recipeId).ok) continue;
      if (opts.canAutoStart && opts.canAutoStart(work, instance.uid, recipeId) === false) continue;
      const started = starStartBatch(work, instance.uid, recipeId, 'continuous');
      if (started.ok) work = started.state;
    }
  }

  return work;
}
