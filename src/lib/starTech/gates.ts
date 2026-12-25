// ==================== 星工制造：配方解锁 / 开工门（纯函数，唯一入口） ====================
// 解锁只由 STAR_TECHS[].unlocksRecipeIds 反推，不另存“已解锁配方”表。
// getStarLineGate 只判：实例 / 星工建筑 / active / 配方归属 / 科技 / 人员 / 三类库存。
// ⚠ 本轮不判电，也不看 batch/mode —— 供电投影在阶段 3 接入真实 computeColonyPower。

import type { GameState } from '@/types/game';
import type { BuildingDef } from '@/types/colony';
import type {
  StarBuildingId,
  StarRecipeDef,
  StarRecipeId,
  StarTechId,
} from '@/types/starTech';
import {
  STAR_BUILDING_BY_ID,
  STAR_RECIPES,
  STAR_RECIPE_BY_ID,
  STAR_TECH_BY_ID,
  STAR_TECHS,
} from '@/data/starTech/index';
import { getMaterialName } from '@/data/materialNames';
import { getPlanetGoodName } from '@/data/planetGoods';
import {
  getStarItemCount,
  getStarItemShortfallReason,
  isStarRecipeId,
} from './inventory';

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function isStarBuildingId(id: string): id is StarBuildingId {
  return hasOwn(STAR_BUILDING_BY_ID, id);
}

/** 星工建筑定义（直接查 STAR_BUILDING_BY_ID；阶段 1 尚未并入 FULL_BUILDINGS）。 */
export function getStarBuildingDef(id: string): BuildingDef | undefined {
  return isStarBuildingId(id) ? STAR_BUILDING_BY_ID[id] : undefined;
}

export function getStarRecipeDef(id: string): StarRecipeDef | undefined {
  return isStarRecipeId(id) ? STAR_RECIPE_BY_ID[id] : undefined;
}

/** 配方 id → 解锁它的星工科技 id（从 STAR_TECHS.unlocksRecipeIds 反推的唯一表）。 */
const STAR_RECIPE_REQUIRED_TECH: ReadonlyMap<StarRecipeId, string> = (() => {
  const map = new Map<StarRecipeId, string>();
  for (const tech of STAR_TECHS) {
    for (const recipeId of tech.unlocksRecipeIds) {
      if (!map.has(recipeId)) map.set(recipeId, tech.id);
    }
  }
  return map;
})();

/** 该配方由哪个星工科技解锁；未知配方返回空串（48 个合法配方都有值）。 */
export function getStarRecipeRequiredTech(recipeId: StarRecipeId): string {
  return STAR_RECIPE_REQUIRED_TECH.get(recipeId) ?? '';
}

function getTechLockReason(techId: string): string {
  const tech = hasOwn(STAR_TECH_BY_ID, techId) ? STAR_TECH_BY_ID[techId as StarTechId] : undefined;
  return tech ? `需先研究 ${tech.id} ${tech.name}` : `需先研究 ${techId}`;
}

export function isStarRecipeUnlocked(
  researchedIds: string[],
  recipeId: StarRecipeId,
): boolean {
  const techId = STAR_RECIPE_REQUIRED_TECH.get(recipeId);
  return !!techId && researchedIds.includes(techId);
}

/** 配方未解锁时返回中文原因（含科技编号 + 名称）；已解锁返回 null。 */
export function getStarRecipeLockReason(
  researchedIds: string[],
  recipeId: StarRecipeId,
): string | null {
  const techId = STAR_RECIPE_REQUIRED_TECH.get(recipeId);
  if (!techId) return `未知的星工配方：${recipeId}`;
  if (researchedIds.includes(techId)) return null;
  return getTechLockReason(techId);
}

/** 某座星工建筑能生产的全部配方（STAR_RECIPES 自然顺序 = M01–M24、SP01–SP24）。 */
export function getStarRecipesForBuilding(buildingId: StarBuildingId): StarRecipeDef[] {
  return STAR_RECIPES.filter((def) => def.buildingId === buildingId);
}

export type StarGateFailureCode =
  | 'instance-missing'
  | 'not-star-building'
  | 'inactive'
  | 'unknown-recipe'
  | 'wrong-building'
  | 'tech-locked'
  | 'missing-staff'
  | 'missing-raw'
  | 'missing-star-material'
  | 'missing-planet-good';

/** 开工门结果：reason 可直接贴到 UI 禁用提示上；code 供视图派生暂停标记（不解析中文）。 */
export type StarGateResult =
  | { ok: true }
  | { ok: false; reason: string; code: StarGateFailureCode };

/**
 * 唯一开工门（资源 / 科技 / 人员；不含供电，也不判 batch/mode）。
 * 检查顺序：实例 → 星工建筑 → active → 配方归属 → 建筑科技 → 配方科技 → 人员 → 配方 inputs 顺序。
 * 缺料只报“配方 inputs 里第一个实际不足的项”，因此多缺料时结果是确定的。
 */
export function getStarLineGate(
  state: GameState,
  uid: string,
  recipeId: StarRecipeId,
): StarGateResult {
  const ship = state.ships[0];
  const colony = ship?.colony;
  const instance = colony?.buildings.find((building) => building.uid === uid);
  if (!ship || !colony || !instance) {
    return { ok: false, code: 'instance-missing', reason: `找不到建筑实例：${uid}` };
  }
  const buildingDef = getStarBuildingDef(instance.defId);
  if (!buildingDef) {
    return {
      ok: false,
      code: 'not-star-building',
      reason: `该建筑不是星工建筑：${instance.defId}`,
    };
  }
  if (!instance.active) {
    return { ok: false, code: 'inactive', reason: `星工建筑尚未建成：${buildingDef.name}` };
  }
  const recipeDef = getStarRecipeDef(recipeId);
  if (!recipeDef) {
    return { ok: false, code: 'unknown-recipe', reason: `未知的星工配方：${recipeId}` };
  }
  if (recipeDef.buildingId !== instance.defId) {
    return {
      ok: false,
      code: 'wrong-building',
      reason: `配方 ${recipeId} 不属于${buildingDef.name}`,
    };
  }
  const researched = colony.techState?.researched ?? [];
  // 建筑自身 requiresTech（中心建设 T50–T57 等）与配方解锁要同时成立。
  if (buildingDef.requiresTech && !researched.includes(buildingDef.requiresTech)) {
    return { ok: false, code: 'tech-locked', reason: getTechLockReason(buildingDef.requiresTech) };
  }
  const recipeLockReason = getStarRecipeLockReason(researched, recipeId);
  if (recipeLockReason) {
    return { ok: false, code: 'tech-locked', reason: recipeLockReason };
  }
  if (instance.assignedPop < buildingDef.minPop) {
    return {
      ok: false,
      code: 'missing-staff',
      reason: `人员不足：${buildingDef.name}需要 ${buildingDef.minPop} 人入驻（当前 ${instance.assignedPop} 人）`,
    };
  }
  for (const input of recipeDef.inputs) {
    if (input.source === 'raw') {
      const have = ship.materials?.[input.id] ?? 0;
      if (have < input.amount) {
        return {
          ok: false,
          code: 'missing-raw',
          reason: `原料不足：${getMaterialName(input.id)}（${input.id}）不足（现有 ${have}，需要 ${input.amount}）`,
        };
      }
    } else if (input.source === 'starMaterial') {
      const have = getStarItemCount(state.starIndustry, input.id);
      if (have < input.amount) {
        return {
          ok: false,
          code: 'missing-star-material',
          reason: getStarItemShortfallReason(input.id, input.amount, have),
        };
      }
    } else {
      const have = state.mining.goods[input.id] ?? 0;
      if (have < input.amount) {
        return {
          ok: false,
          code: 'missing-planet-good',
          reason: `星产不足：${getPlanetGoodName(input.id)}（${input.id}）不足（现有 ${have}，需要 ${input.amount}）`,
        };
      }
    }
  }
  return { ok: true };
}
