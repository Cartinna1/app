// ==================== 殖民地建造/招募「实际成本与上限」（唯一真值） ====================
// 本模块集中"实际成本 / 实际上限"的计算，供 hook（结算）与 UI（显示）共用。
// 历史坑：面板只按星球倍率显示造价与招募单价，而 hook 实扣还含领袖减免，
// 导致"显示 15000 实扣 7500""金币足够却被判不足"这类 UI/hook 分叉——不要再就地重算。

import type { BuildingDef, Colony } from '@/types/colony';
import type { StarItemCost } from '@/types/starTech';
import { getBuildingDef, BUILDING_SALT_REFINERY, BUILDING_NURSERY } from '@/data/colony/buildings';
import { getLeaderDef } from '@/data/colony/leaders';
import { ALL_PLANETS } from '@/data/colony/planets';
import { refundFromPaid } from '@/lib/turn/resourceCost';
import { isStarBuildingActive, STAR_BUILDING_COST_PCT, STAR_BUILDING_TURN_REDUCE } from './starBuildings';

/** 招募人口基础单价（唯一锚点，勿在 UI/hook 就地硬编码） */
export const RECRUIT_BASE_COST = 2000;

/** 建筑实际可建造数量上限（含领袖扩展，如 L12 共鸣·菲尼克斯 Lv2 给星尘捕获网 +1）；无上限返回 undefined */
export function getEffectiveMaxCount(def: BuildingDef, colony: Colony): number | undefined {
  let max = def.maxCount;
  // 数据驱动：levelExtras.buildingMaxCountBonus（如 L6/L9 的原料建筑 +1、L12 的 B9 +1）
  for (const l of colony.leaders || []) {
    const bonus = getLeaderDef(l.id)?.levelExtras[l.level - 1]?.buildingMaxCountBonus?.[def.id] || 0;
    if (bonus) max = (max ?? 0) + bonus;
  }
  return max;
}

/** 建筑实际人口上限（含领袖 levelExtras.popCapBonus 槽位覆盖，多领袖取最高；缺省为基础 maxPop） */
export function getEffectiveMaxPop(defId: string, colony: Colony): number {
  const def = getBuildingDef(defId);
  let effMax = def?.maxPop ?? 0;
  for (const l of colony.leaders || []) {
    const extras = getLeaderDef(l.id)?.levelExtras[l.level - 1];
    if (extras?.popCapBonus?.[defId]) effMax = Math.max(effMax, extras.popCapBonus[defId]);
  }
  return effMax;
}

/** 一个建筑在全殖民地「一键满员」中的分配结果（target = 分配后的总入驻人数）。 */
export interface FullStaffingAssignment {
  uid: string;
  target: number;
  added: number;
}

export type FullStaffingPlan =
  | {
      ok: true;
      assignments: FullStaffingAssignment[];
      totalAdded: number;
      remaining: number;
    }
  | { ok: false; reason: string };

/**
 * 全殖民地「一键满员」的唯一判定（纯函数）。
 *   · 只增不减：保留所有建筑现有入驻人口；
 *   · 按 colony.buildings 顺序依次尽量补到实际上限（含领袖扩展），空闲人口用完即停；
 *   · 不会把某建筑分配到「>0 但低于 minPop」的非法人数：若剩余人口不足以让它达到 minPop，就跳过它继续看后面的建筑。
 * 不修改 colony；返回值仅描述目标，由调用方走既有 assignPop 逐项落库（同一套校验）。
 */
export function getFullStaffingPlan(colony: Colony): FullStaffingPlan {
  const available = Math.max(0, colony.population.available || 0);
  if (available <= 0) return { ok: false, reason: '没有空闲人口可分配' };

  let remaining = available;
  let hadRoom = false;
  const assignments: FullStaffingAssignment[] = [];
  for (const inst of colony.buildings) {
    if (!inst.active) continue;
    const def = getBuildingDef(inst.defId);
    if (!def || def.maxPop <= 0) continue;
    const effMax = getEffectiveMaxPop(inst.defId, colony);
    const assigned = inst.assignedPop || 0;
    if (assigned >= effMax) continue;
    hadRoom = true;
    if (remaining <= 0) break;
    const target = Math.min(effMax, assigned + remaining);
    if (target > 0 && target < def.minPop) continue;
    const added = target - assigned;
    if (added <= 0) continue;
    assignments.push({ uid: inst.uid, target, added });
    remaining -= added;
  }

  if (assignments.length === 0) {
    return {
      ok: false,
      reason: hadRoom ? '空闲人口不足以让任何未满员建筑达到最低入驻人数' : '所有建筑都已满员',
    };
  }
  return { ok: true, assignments, totalAdded: available - remaining, remaining };
}

/** 建筑实际造价倍率（星球造价倍率 × 领袖减免 × 星产建筑减免；下限 0.1，与结算一致） */
export function getBuildingCostMult(defId: string, colony: Colony): number {
  const planet = colony.planetType ? ALL_PLANETS.find((p) => p.id === colony.planetType) : null;
  const planetCostMult = planet?.buffs.buildCostMult || 1;
  let leaderCostRedPct = 0;
  for (const l of colony.leaders || []) {
    const ex = getLeaderDef(l.id)?.levelExtras[l.level - 1];
    // 通用造价减免（buildCostReduction，如 L18 盖亚）
    leaderCostRedPct += (ex?.buildCostReduction || 0);
    // 穹顶都市（B2）专属减免（b2CostReduction，如 L16 穹顶之父）
    if (defId === 'B2') leaderCostRedPct += (ex?.b2CostReduction || 0);
  }
  // 星产建筑「盐化精炼厂」（B39）：建筑与造船成本 −10%（生效时；判定唯一真值 = starBuildings）
  const starCostMult = isStarBuildingActive(colony, BUILDING_SALT_REFINERY) ? 1 - STAR_BUILDING_COST_PCT : 1;
  return Math.max(0.1, planetCostMult * (1 - leaderCostRedPct / 100) * starCostMult);
}

/** 星产建筑「育幼温室」（B40）：本回合建筑工期减免（生效时 1，否则 0）。
 *  唯一真值：`getBuildingCostProfile`（实扣/面板）与 `colonyTurn` 的进度推进**都读它**，
 *  否则会出现"面板显示 2 回合、实际建 3 回合"。 */
export function getBuildingTurnReduce(colony: Colony): number {
  return isStarBuildingActive(colony, BUILDING_NURSERY) ? STAR_BUILDING_TURN_REDUCE : 0;
}

/** 建筑实际工期（唯一真值：星球回合修正 + 星产建筑减免，下限 1）
 *  ⚠ `lib/colony/colonyTurn.ts` 的建造进度推进也必须调本函数，不许再手写 `def.buildTurns + turnDelta`。 */
export function getBuildingTurns(def: BuildingDef, colony: Colony): number {
  const planet = colony.planetType ? ALL_PLANETS.find((p) => p.id === colony.planetType) : null;
  const turnDelta = planet?.buffs.buildTurnDelta || 0;
  return Math.max(1, def.buildTurns + turnDelta - getBuildingTurnReduce(colony));
}

/** 建筑实际造价与工期（金币/合金/原料按实际倍率 ceil；工期唯一真值 = getBuildingTurns） */
export function getBuildingCostProfile(def: BuildingDef, colony: Colony): {
  gold: number;
  alloy: number;
  materials: Record<string, number>;
  /** 星工实物（固定整件，**不乘 costMult**）/ 拷贝自 def.costStarItems */
  starItems: StarItemCost;
  turns: number;
  costMult: number;
} {
  const costMult = getBuildingCostMult(def.id, colony);
  const materials: Record<string, number> = {};
  for (const [matId, amt] of Object.entries(def.costMaterials || {})) {
    materials[matId] = Math.ceil(amt * costMult);
  }
  return {
    gold: Math.ceil(def.costGold * costMult),
    alloy: def.costAlloy ? Math.ceil(def.costAlloy * costMult) : 0,
    materials,
    starItems: { ...(def.costStarItems ?? {}) },
    turns: getBuildingTurns(def, colony),
    costMult,
  };
}

/** 招募每人实际费用（基础 2000 + 星球修正 + 领袖减免，下限 0） */
export function getRecruitCostPerPop(colony: Colony): number {
  const planet = colony.planetType ? ALL_PLANETS.find((p) => p.id === colony.planetType) : null;
  let delta = planet?.buffs.recruitCostDelta || 0;
  for (const l of colony.leaders || []) {
    delta += (getLeaderDef(l.id)?.levelExtras[l.level - 1]?.recruitCostBonus || 0);
  }
  return Math.max(0, RECRUIT_BASE_COST + delta);
}

/** 取消建造 / 拆除建筑的返还（**唯一真值**）：按**实付成本**返还 40% 金币、70% 合金与原料。
 *  为什么必须走 getBuildingCostProfile：实扣含星球造价倍率与领袖减免，
 *  若按基础价算（旧实现），低倍率配置下"建了立刻取消"可无限套利（实测每循环净赚 3000 金币 + 15 硅片），
 *  高倍率星球上玩家又只能拿回实付的 33%（注释却写着 40%）。 */
export function getBuildingRefundProfile(
  def: BuildingDef,
  colony: Colony
): { gold: number; alloy: number; materials: Record<string, number>; starItems: StarItemCost } {
  // 比例与取整口径的唯一真值 = lib/turn/resourceCost.refundFromPaid（船坞取消造舰也用它）
  const profile = getBuildingCostProfile(def, colony);
  // 金币/合金/原料仍按旧比例；星工实物**全额**退实付原数（与造价同一份 profile，不参与 0.4/0.7）
  return { ...refundFromPaid(profile), starItems: { ...profile.starItems } };
}
