// ==================== 星工图谱 · 配方材料直达制造 ====================
// 只读判定：点击图谱里的某个可制造输入材料时，是否有一条真正空闲且满足全部开工条件的产线。
// 唯一开工门仍是 powerGate.getStarStartGate（含供电），本文件只补「建筑实例存在 + 产线空闲」
// 两个图谱场景需要的条件，不另写资源 / 科技 / 人员判定。

import type { GameState } from '@/types/game';
import type { StarRecipeId } from '@/types/starTech';
import { STAR_BUILDING_BY_ID, STAR_RECIPE_BY_ID } from '@/data/starTech/index';
import { getStarStartGate } from './powerGate';

export interface StarCodexBuildTarget {
  uid: string;
  recipeId: StarRecipeId;
  buildingName: string;
  /** 给玩家看的产线名：B45/B46 多实例用「N号炉」，其余直接用建筑名 */
  lineLabel: string;
  turns: number;
}

export type StarCodexBuildPlan =
  | { ok: true; target: StarCodexBuildTarget }
  | { ok: false; reason: string };

/**
 * 图谱配方材料 → 可执行单批方案。
 * 空闲产线 = 批次为空且 mode==='stop'（在制、连产等待都不算空闲，避免覆盖已有排程）。
 * 多条空闲产线时：优先已选同一配方的 → 未选配方的 → 其他停机的，再按建筑顺序。
 * 同一 TICK 内点击确认仍需重新调用本函数，不能信任弹窗打开时的旧库存。
 */
export function getStarCodexBuildPlan(state: GameState, recipeId: StarRecipeId): StarCodexBuildPlan {
  const recipe = STAR_RECIPE_BY_ID[recipeId];
  if (!recipe) return { ok: false, reason: '未知的星工配方' };
  const building = STAR_BUILDING_BY_ID[recipe.buildingId];
  if (!building) return { ok: false, reason: '找不到对应的星工建筑' };
  const colony = state.ships[0]?.colony;
  if (!colony || colony.phase !== 'active') return { ok: false, reason: '尚未建立殖民地' };

  const instances = colony.buildings.filter((instance) => instance.defId === recipe.buildingId);
  if (instances.length === 0) return { ok: false, reason: `还没有「${building.name}」` };

  const isFurnace = recipe.buildingId === 'B45' || recipe.buildingId === 'B46';
  const freeLines: Array<{ uid: string; ordinal: number; lineRecipeId: string | null; priority: number }> = [];
  for (let i = 0; i < instances.length; i++) {
    const uid = instances[i].uid;
    const line = state.starIndustry.lines[uid];
    if (line?.batch) continue;
    if (line && line.mode !== 'stop') continue;
    const lineRecipeId = line?.recipeId ?? null;
    const priority = lineRecipeId === recipeId ? 0 : lineRecipeId === null ? 1 : 2;
    freeLines.push({ uid, ordinal: i + 1, lineRecipeId, priority });
  }
  if (freeLines.length === 0) {
    return { ok: false, reason: `「${building.name}」没有空闲产线（在制或连产等待中）` };
  }

  freeLines.sort((a, b) => a.priority - b.priority || a.ordinal - b.ordinal);
  let firstBlockedReason = '';
  for (const candidate of freeLines) {
    const gate = getStarStartGate(state, candidate.uid, recipeId, 'single');
    if (!gate.ok) {
      if (!firstBlockedReason) firstBlockedReason = gate.reason;
      continue;
    }
    return {
      ok: true,
      target: {
        uid: candidate.uid,
        recipeId,
        buildingName: building.name,
        lineLabel: isFurnace ? `${building.name} · ${candidate.ordinal}号炉` : building.name,
        turns: recipe.turns,
      },
    };
  }
  return { ok: false, reason: firstBlockedReason || '当前无法开工生产这个材料' };
}
