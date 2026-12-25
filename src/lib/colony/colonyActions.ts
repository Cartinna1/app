// ==================== 殖民地动作的纯逻辑（阶段 4A：星工实物接入扣减/返还） ====================
// 这些函数把「校验 → 扣减 → 写回」整段逻辑从 React hook 里抽出来，入参是旧 state、返回新 state，
// 不 mutate 入参。hook 只负责 dispatch；校验脚本可直接调用本文件验证失败不扣、成功扣一次。
//
// 星工实物（M 特材 / SP 制品）的**唯一真值** = state.starIndustry.materials / products：
//   · 成本固定整件，不吃星球 / 领袖 / B39 的百分比减免；
//   · 取消建造 / 拆除建筑**全额**返还实付星工原数（金币/合金/原料仍按原比例）；
//   · 科技样件在开始研究时一次性扣，不退还；
//   · 领袖升级只收专属一阶/二阶制品 ×1，不再收金币/合金/星尘。

import type { GameState } from '@/types/game';
import type { StarIndustryState } from '@/types/starTech';
import { getTechById, REPEATABLE_TECHS, getRepeatableCost } from '@/data/colony/techs';
import { getResearchTargetTurns } from '@/lib/colony/colonyTurn';
import { firstMissingGoods, payGoods } from '@/lib/mining/miningTurn';
import { getBuildingDef } from '@/data/colony/buildings';
import { getEffectiveMaxCount, getBuildingCostProfile, getBuildingRefundProfile } from '@/lib/colony/costs';
import { createUid } from '@/lib/id';
import { pushGoldLog } from '@/lib/turn/goldLog';
import { getLeaderUpgradeCost } from '@/data/colony/leaders';
import { addStarItems, deductStarItems, firstMissingStarItems } from '@/lib/starTech/inventory';

export interface ColonyActionResult {
  success: boolean;
  message: string;
}

/** 拆除 / 取消时清理已停机（batch === null）的产线条目；在制条目原样保留（由调用方先挡住）。 */
function removeIdleStarLine(industry: StarIndustryState, uid: string): StarIndustryState {
  const line = industry.lines[uid];
  if (!line || line.batch !== null) return industry;
  const lines = { ...industry.lines };
  delete lines[uid];
  return { ...industry, lines };
}

// --------------------------------------------------------------------------
// 科技研究：开始研究时扣科研点 / 星产 / 星工样件（任一项不足则不扣任何东西）
// --------------------------------------------------------------------------
export function applyStartResearch(prev: GameState, techId: string): { state: GameState; result: ColonyActionResult } {
  const tech = getTechById(techId);
  const rpt = REPEATABLE_TECHS.find((rt) => rt.id === techId);
  if (!tech && !rpt) return { state: prev, result: { success: false, message: '科技不存在' } };

  const ships = [...prev.ships];
  const s = { ...ships[0] };
  if (!s.colony || s.colony.phase !== 'active') {
    return { state: prev, result: { success: false, message: '殖民地未激活' } };
  }
  if (!s.colony.techState) {
    return { state: prev, result: { success: false, message: '科技系统未就绪' } };
  }
  if (s.colony.techState.currentResearch) {
    return { state: prev, result: { success: false, message: '已经在研究一项科技' } };
  }
  // 普通科技不可重复研究
  if (tech && s.colony.techState.researched.includes(techId)) {
    return { state: prev, result: { success: false, message: '该科技已研究完成' } };
  }
  const cost = tech ? tech.costRP : getRepeatableCost(rpt!, (s.colony.techState.repeatableLevels?.[techId] || 0));
  // 目标回合数走唯一真值（含极地 −1），上报给玩家的数字必须与结算/预告一致
  const turns = getResearchTargetTurns(techId, s.colony.planetType);
  const name = tech ? tech.name : rpt!.name;
  if (s.colony.techState.researchPoints < cost) {
    return { state: prev, result: { success: false, message: `科研点数不足（需要${cost}）` } };
  }
  // 星产消耗（星产科技 T37~T46 才有；老科技 costGoods 缺省 = 不吃星产）
  // 唯一真值 = lib/mining/miningTurn.firstMissingGoods / payGoods；数量读 prev.mining.goods。
  // ⚠ 先校验再扣，且返回时必须把 mining 一起写回（漏写会白扣）。
  const missingGoods = firstMissingGoods(prev.mining.goods, tech?.costGoods);
  if (missingGoods) return { state: prev, result: { success: false, message: missingGoods } };
  // 星工样件（T47 空成本 = 无额外消耗；T48~T65 按数据）：开始研究时一次性扣、不退还。
  // 顺序 = 在原有「重复 / 科研点 / 星产」检查之后，失败原样返回 prev（科研点/星产/样件都不扣）。
  const missingStar = firstMissingStarItems(prev.starIndustry, tech?.costStarItems ?? {});
  if (missingStar) return { state: prev, result: { success: false, message: missingStar } };

  s.colony = {
    ...s.colony,
    techState: {
      ...s.colony.techState,
      researchPoints: s.colony.techState.researchPoints - cost,
      currentResearch: techId,
      currentProgress: 0,
    },
  };
  const mining = tech?.costGoods
    ? { ...prev.mining, goods: payGoods(prev.mining.goods, tech.costGoods) }
    : prev.mining;
  // 老科技（无 costStarItems 字段）与循环科技：starIndustry 原对象原样透传。
  // T47 的 costStarItems 是 {} → deductStarItems 返回等值新对象（不扣任何件）。
  const starIndustry = tech?.costStarItems
    ? deductStarItems(prev.starIndustry, tech.costStarItems)
    : prev.starIndustry;
  ships[0] = s;
  return {
    state: { ...prev, ships, mining, starIndustry },
    result: { success: true, message: `开始研究「${name}」（需要${turns}回合）` },
  };
}

// --------------------------------------------------------------------------
// 建筑建造 / 取消 / 拆除
// --------------------------------------------------------------------------
export function applyBuildColonyBuilding(
  prev: GameState,
  defId: string,
): { state: GameState; result: ColonyActionResult } {
  const def = getBuildingDef(defId);
  if (!def) return { state: prev, result: { success: false, message: '建筑不存在' } };

  const ships = [...prev.ships];
  const s = { ...ships[0] };
  if (!s.colony || s.colony.phase !== 'active') {
    return { state: prev, result: { success: false, message: '殖民地未激活' } };
  }
  // 数量限制校验（含领袖扩展；唯一真值 getEffectiveMaxCount，UI 同源）
  const effMaxCount = getEffectiveMaxCount(def, s.colony!);
  if (effMaxCount != null) {
    const count = s.colony.buildings.filter((b) => b.defId === defId).length;
    if (count >= effMaxCount) {
      return { state: prev, result: { success: false, message: `「${def.name}」建造数量已达上限(${effMaxCount})` } };
    }
  }
  // 实际造价与工期（唯一真值 getBuildingCostProfile：含星球倍率 + 领袖减免，UI 同源）
  // ⚠ starItems 是 def.costStarItems 的拷贝：固定整件，**不乘 costMult**。
  const costProfile = getBuildingCostProfile(def, s.colony!);
  const actualGoldCost = costProfile.gold;
  const actualBuildTurns = costProfile.turns;

  // 资源校验
  if (s.gold < actualGoldCost) {
    return { state: prev, result: { success: false, message: `金币不足（需要${actualGoldCost.toLocaleString()}金币）` } };
  }
  if (def.costAlloy && s.alloy < costProfile.alloy) {
    return { state: prev, result: { success: false, message: '合金不足' } };
  }
  if (def.costMaterials) {
    for (const matId of Object.keys(def.costMaterials)) {
      const actualMatAmt = costProfile.materials[matId];
      if ((s.materials[matId] || 0) < actualMatAmt) {
        return { state: prev, result: { success: false, message: `原料不足（需要${actualMatAmt}个${matId}）` } };
      }
    }
  }
  // 星产成本（星产专属建筑 B35~B44 才有；校验/扣减唯一真值 = lib/mining/miningTurn）
  // ⚠ 星产**不计入返还**（§12.7 S2：造了拆不退，防刷料）
  const missingGoods = firstMissingGoods(prev.mining.goods, def.costGoods);
  if (missingGoods) return { state: prev, result: { success: false, message: missingGoods } };
  // 星工实物成本（阶段 4A）：在星产检查之后；不足原样返回（不扣金币/合金/原料/星产/星工，不生成实例）
  const missingStar = firstMissingStarItems(prev.starIndustry, costProfile.starItems);
  if (missingStar) return { state: prev, result: { success: false, message: missingStar } };

  s.gold -= actualGoldCost;
  pushGoldLog(s, prev.turn, -actualGoldCost, `建造「${def.name}」`);
  if (def.costAlloy) s.alloy -= costProfile.alloy;
  if (def.costMaterials) {
    s.materials = { ...s.materials };
    for (const matId of Object.keys(def.costMaterials)) {
      s.materials[matId] = (s.materials[matId] || 0) - costProfile.materials[matId];
    }
  }
  // 扣星产（返回时必须把 mining 一起写回，漏写会白扣）
  const mining = def.costGoods
    ? { ...prev.mining, goods: payGoods(prev.mining.goods, def.costGoods) }
    : prev.mining;
  // 扣星工实物（固定整件，不参与 costMult；无成本时保持 prev.starIndustry 原引用）
  const starIndustry = Object.keys(costProfile.starItems).length > 0
    ? deductStarItems(prev.starIndustry, costProfile.starItems)
    : prev.starIndustry;
  const uid = createUid(defId);
  s.colony = {
    ...s.colony,
    buildings: [
      ...s.colony.buildings,
      { defId, uid, assignedPop: 0, buildProgress: 0, active: false },
    ],
  };
  ships[0] = s;
  return {
    state: { ...prev, ships, mining, starIndustry },
    result: { success: true, message: `开始建造「${def.name}」（${actualBuildTurns}回合）` },
  };
}

/** 取消建造：金币 ×0.4、合金/原料 ×0.7（实付口径），星工实物**全额返还**；已停机产线条目顺手清理。 */
export function applyCancelBuilding(prev: GameState, uid: string): { state: GameState; result: ColonyActionResult } {
  const ships = [...prev.ships];
  const s = { ...ships[0] };
  if (!s.colony) return { state: prev, result: { success: false, message: '殖民地未激活' } };
  const inst = s.colony.buildings.find((b) => b.uid === uid);
  let starIndustry = prev.starIndustry;
  // 退还 40% 金币和 70% 合金/原料 —— 按**实付成本**算（唯一真值 getBuildingRefundProfile，
  // 与 getBuildingCostProfile 同源）。星工实物 = 实付原数全额退回。
  if (inst && inst.defId) {
    const def = getBuildingDef(inst.defId);
    if (def) {
      const refund = getBuildingRefundProfile(def, s.colony);
      s.gold += refund.gold;
      pushGoldLog(s, prev.turn, refund.gold, '取消建造返还');
      s.alloy += refund.alloy;
      s.materials = { ...s.materials };
      for (const [matId, amt] of Object.entries(refund.materials)) {
        s.materials[matId] = (s.materials[matId] || 0) + amt;
      }
      starIndustry = addStarItems(starIndustry, refund.starItems);
    }
    starIndustry = removeIdleStarLine(starIndustry, uid);
  }
  s.colony = { ...s.colony, buildings: s.colony.buildings.filter((b) => b.uid !== uid) };
  ships[0] = s;
  return { state: { ...prev, ships, starIndustry }, result: { success: true, message: '已取消建造' } };
}

/** 拆除已建成建筑：在制批次（batch !== null）拒绝；停机/无 batch 允许并清理产线条目。 */
export function applyDemolishBuilding(
  prev: GameState,
  uid: string,
): { state: GameState; result: ColonyActionResult } {
  const ships = [...prev.ships];
  const s = { ...ships[0] };
  if (!s.colony) return { state: prev, result: { success: false, message: '殖民地未激活' } };
  const inst = s.colony.buildings.find((b) => b.uid === uid);
  if (!inst) return { state: prev, result: { success: false, message: '建筑不存在' } };
  if (!inst.active) return { state: prev, result: { success: false, message: '只能拆除已建成的建筑' } };
  // 居住类建筑不可拆除
  const def = getBuildingDef(inst.defId);
  if (def && (def.id === 'B1' || def.id === 'B2')) {
    return { state: prev, result: { success: false, message: `${def.name}是居住类基础建筑，不可拆除` } };
  }
  // 星工在制批次守卫（阶段 4A）：在改任何状态 / 退任何料之前拒；等待或停机（batch === null）才允许
  if (prev.starIndustry.lines[uid]?.batch != null) {
    return { state: prev, result: { success: false, message: '当前有在制批次，先停机等本批完成后再拆除' } };
  }
  let starIndustry = prev.starIndustry;
  // 退还 40% 金币和 70% 合金/原料（按实付成本，唯一真值 getBuildingRefundProfile，同取消建造）
  // 星工实物 = 实付原数全额退回（不参与旧比例）
  if (def) {
    const refund = getBuildingRefundProfile(def, s.colony);
    s.gold += refund.gold;
    pushGoldLog(s, prev.turn, refund.gold, '拆除建筑返还');
    s.alloy += refund.alloy;
    s.materials = { ...s.materials };
    for (const [matId, amt] of Object.entries(refund.materials)) {
      s.materials[matId] = (s.materials[matId] || 0) + amt;
    }
    starIndustry = addStarItems(starIndustry, refund.starItems);
  }
  // 允许拆除（无在制）→ 清理该 uid 的停机/等待线，避免孤儿条目
  starIndustry = removeIdleStarLine(starIndustry, uid);
  s.colony = {
    ...s.colony,
    buildings: s.colony.buildings.filter((b) => b.uid !== uid),
    population: { ...s.colony.population, available: s.colony.population.available + (inst.assignedPop || 0) },
  };
  ships[0] = s;
  return { state: { ...prev, ships, starIndustry }, result: { success: true, message: '已拆除' } };
}

// --------------------------------------------------------------------------
// 领袖升级：只收专属一阶/二阶星工制品 ×1（不再收金币/合金/星尘）
// --------------------------------------------------------------------------
export function applyUpgradeLeader(
  prev: GameState,
  leaderIndex: number,
): { state: GameState; result: ColonyActionResult } {
  const ships = [...prev.ships];
  const ship = ships[0];
  const col = ship?.colony;
  if (!col || col.phase !== 'active') return { state: prev, result: { success: false, message: '殖民地未激活' } };
  const li = col.leaders[leaderIndex];
  if (!li) return { state: prev, result: { success: false, message: '领袖不存在' } };
  // 按领袖 id + 当前等级查专属表：Lv1→2 一阶×1，Lv2→3 二阶×1；其他 / 未知领袖 = null
  const cost = getLeaderUpgradeCost(li.id, li.level);
  if (!cost) {
    return { state: prev, result: { success: false, message: li.level >= 3 ? '已达最高等级' : '该领袖无法升级' } };
  }
  const missing = firstMissingStarItems(prev.starIndustry, cost);
  if (missing) return { state: prev, result: { success: false, message: missing } };
  const starIndustry = deductStarItems(prev.starIndustry, cost);
  const nextShip = {
    ...ship,
    colony: {
      ...col,
      leaders: col.leaders.map((l, i) => (i === leaderIndex ? { ...l, level: l.level + 1 } : l)),
    },
  };
  ships[0] = nextShip;
  return {
    state: { ...prev, ships, starIndustry },
    result: { success: true, message: `「${li.name}」升至Lv${li.level + 1}` },
  };
}
