// ==================== 殖民地回合推进（纯逻辑，从 useColony 抽离） ====================
// 由 useTurn 在每回合结算时调用；直接改写传入的 ship 草稿（调用方已克隆）。

import type { Mothership } from '@/types/game';
import type { Colony } from '@/types/colony';
import type { StarIndustryState } from '@/types/starTech';
import { ALL_PLANETS } from '@/data/colony/planets';
import { getBuildingDef } from '@/data/colony/buildings';
import { getTechById, REPEATABLE_TECHS } from '@/data/colony/techs';
import { getLeaderDef, getUltimateBonus, LEADER_CAP_BASE } from '@/data/colony/leaders';
import { computeColonyEconomy, computeColonyPower } from './economy';
import { getBuildingTurns } from './costs';
import { applyColonyFounding } from './colonySetup';
import { getPermaBonusValue } from '@/data/galaxy/permaBonuses';
import { processWonderTurn } from './wonderTurn';
import { processExpeditionTurn } from './expeditionTurn';
import { pushGoldLog } from '@/lib/turn/goldLog';

/** 是否有领袖提供停电免疫（levelExtras.blackoutImmune，如 L22 诺娃·永昼 Lv3 余晖脉冲）——回合判定与 UI 显示共用 */
export function hasBlackoutImmunity(colony: Colony): boolean {
  return (colony.leaders || []).some((l) => {
    const ex = getLeaderDef(l.id)?.levelExtras[l.level - 1];
    return ex?.blackoutImmune === true;
  });
}

/** 余晖脉冲停电保护回合数（L22 Lv3：连续缺电时免疫 N 个回合，耗尽后仍未恢复供电则停电） */
export const BLACKOUT_GUARD_TURNS = 10;

/** 停电保护计数推进 + 是否停电（**唯一真值**）。原始口径逐字搬移自 processColonyTurn：
 *  - 供电正常（projectedEnergy ≥ 0）→ 计数归零，不停电；
 *  - 缺电且无保护 → 直接停电，计数保持原值；
 *  - 缺电且有保护 → 计数 >0 则递减，否则重置为 guardTurnSpan；递减到 0 的那一回合**真的停电**。
 *  结算用它写回计数，「下一回合预告」用同一次调用做 dry-run，避免"提示说不会停电、实际停电"。 */
export function resolveBlackout(
  colony: Colony,
  projectedEnergy: number,
  hasProtection: boolean,
  guardTurnSpan: number
): { blackout: boolean; guardTurns: number } {
  if (projectedEnergy >= 0) return { blackout: false, guardTurns: 0 };
  if (!hasProtection) return { blackout: true, guardTurns: colony.blackoutGuardTurns ?? 0 };
  const cur = colony.blackoutGuardTurns ?? 0;
  const next = cur > 0 ? cur - 1 : guardTurnSpan;
  return { blackout: next === 0, guardTurns: next };
}

/** 下回合结算后的净电能（-1 以下＝停电）。**唯一真值**：结算（processColonyTurn）与「下一回合预告」共用，
 *  改动这里等于同时改结算与提示，不会出现"提示说断电、实际没断"。 */
export function projectColonyEnergy(prevEnergy: number, net: number): number {
  return Math.max(-1, Math.min(50, prevEnergy + net));
}

/** 当前研究项目的目标回合数（极地 -1：低温超导）。**唯一真值**：结算（processColonyTurn）与预告共用。 */
export function getResearchTargetTurns(techId: string, planetTypeId: string | null): number {
  const tech = getTechById(techId);
  const rpt = REPEATABLE_TECHS.find((rt) => rt.id === techId);
  let targetTurns = tech ? tech.researchTurns : rpt ? rpt.researchTurns : 99;
  if (planetTypeId === 'polar') targetTurns = Math.max(1, targetTurns - 1);
  return targetTurns;
}

/** 处理殖民地每个回合的推进（在 useTurn 中调用）。
 *  starIndustry 只透传给电力/经济计算（让星工在制 batch 的耗电参与本回合结算），不改变原公式。
 *  返回本回合 resolveBlackout 的真实判定，供 useTurn 原样传给 processStarIndustryTurn（冻结在制批次）。 */
export function processColonyTurn(
  ship: Mothership,
  _turn: number,
  starIndustry?: StarIndustryState,
): { blackout: boolean } {
  const colony = ship.colony;
  if (!colony || colony.phase === 'inactive') return { blackout: false };

  // 建设期倒计时（**旧存档兜底**：现在建立殖民地是立即建成，只有改动前存档里的 scouting phase 会走到这里）
  if (colony.phase === 'scouting') {
    colony.scoutTurnsRemaining -= 1;
    if (colony.scoutTurnsRemaining <= 0) {
      // 目标星球在建立时已确定，建设期结束直接建成（初始化逻辑唯一真值 colonySetup.ts）。
      // 旧的"3 选 1 随机星球池"分支已随《星图更新》删除。
      if (colony.planetType) {
        Object.assign(colony, applyColonyFounding(colony, colony.planetType, colony.planetName));
      } else {
        // 兜底（正常不会走到）：建设期未记录星球 → 随机定一颗后正常建成，避免出现无星球的活动殖民地
        const fallback = ALL_PLANETS[Math.floor(Math.random() * ALL_PLANETS.length)].id;
        Object.assign(colony, applyColonyFounding(colony, fallback, colony.planetName || '新家园'));
      }
    }
    return { blackout: false };
  }

  if (colony.phase !== 'active') return { blackout: false };

  // 重置本回合招募累计（每回合招募上限）
  colony.recruitedThisTurn = 0;

  // 建筑建造进度推进
  // ⚠ 目标工期唯一真值 = `lib/colony/costs.getBuildingTurns`（含星球回合修正 + 育幼温室 B40 的 −1），
  //   面板 / 实扣 / 这里三处必须同源，否则会出现"显示 2 回合、实际建 3 回合"。
  let buildingChanged = false;
  for (const inst of colony.buildings) {
    if (inst.active) continue;
    const def = getBuildingDef(inst.defId);
    if (!def) continue;
    inst.buildProgress += 1;
    if (inst.buildProgress >= getBuildingTurns(def, colony)) {
      inst.active = true;
    }
    buildingChanged = true;
  }
  // 强制刷新数组引用（确保 UI 能检测到 active 变化）
  if (buildingChanged) {
    colony.buildings = [...colony.buildings];
  }

  // ===== 电能计算（在产出计算之前） =====
  if (colony.energy === undefined) colony.energy = 0;
  const power = computeColonyPower(colony, {
    relics: ship.relics,
    permaBonuses: ship.galaxy?.permaBonuses || [],
    starIndustry,
  });
  // 停电免疫（数据驱动：levelExtras.blackoutImmune，如 L22 诺娃·永昼 Lv3 余晖脉冲）
  // + 考古永久加成「永续光」的停电保护（没有 L22 也能生效）
  const permGuardTurns = getPermaBonusValue(ship.galaxy?.permaBonuses, 'blackoutGuardTurns');
  const guardTurns = BLACKOUT_GUARD_TURNS + permGuardTurns;
  const hasL22Lv3 = hasBlackoutImmunity(colony) || permGuardTurns > 0;
  // 电能累积（容量上限 50，防止无限堆）——算式唯一真值：projectColonyEnergy
  const prevEnergy = typeof colony.energy === 'number' ? colony.energy : 0;
  const newEnergy = projectColonyEnergy(prevEnergy, power.net);
  colony.energy = newEnergy;
  // 余晖脉冲保护：连续缺电时免疫 BLACKOUT_GUARD_TURNS 个回合（首次缺电开启），
  // 保护耗尽后仍未恢复供电 → 正常停电；中途恢复供电则重置计数。
  // 判定唯一真值：resolveBlackout（与「下一回合预告」共用，勿在别处重写这段）
  const resolved = resolveBlackout(colony, newEnergy, hasL22Lv3, guardTurns);
  colony.blackoutGuardTurns = resolved.guardTurns;
  const blackout = resolved.blackout;

  // ===== 建筑产出 + 领袖每回合特效（统一走 economy 模块） =====
  const eco = computeColonyEconomy(colony, {
    blackout,
    random: true,
    relics: ship.relics,
    permaBonuses: ship.galaxy?.permaBonuses || [],
    starIndustry,
  });
  const totalRP = eco.research;

  for (const [mid, n] of Object.entries(eco.materials)) {
    if (n > 0) ship.materials = { ...(ship.materials || {}), [mid]: ((ship.materials || {})[mid] || 0) + n };
  }
  ship.food += eco.food;
  ship.alloy += eco.alloy;
  ship.stardust += eco.stardust;
  if (eco.gold > 0) {
    ship.gold += eco.gold;
    pushGoldLog(ship, _turn, eco.gold, `殖民地「${colony.planetName}」贸易收入`);
  }

  // B28 克隆中心：基础每2回合免费1人口；L13 克隆·艾琳的克隆体强化（触发间隔缩至1回合、每回合人口取最高值），终极「克隆潮」再叠加
  const b28 = colony.buildings.find((b) => b.active && b.defId === 'B28' && b.assignedPop > 0);
  if (b28) {
    // 基础触发间隔读建筑数据（唯一真值：buildings.B28.cloneInterval）
    let interval = getBuildingDef(b28.defId)?.cloneInterval ?? 2;
    let amount = 1;
    let ultAdd = 0;
    for (const l of colony.leaders) {
      const ld = getLeaderDef(l.id);
      const boost = ld?.levelExtras[l.level - 1]?.cloneCenterPop || 0;
      if (boost > 0) { interval = 1; amount = Math.max(amount, boost); }
      if (colony.expeditionUnlocks?.includes(l.id)) ultAdd += getUltimateBonus(ld, 'cloneCenter');
    }
    amount += ultAdd;
    if (_turn % interval === 0 && colony.population.total < colony.population.cap) {
      const gain = Math.min(amount, colony.population.cap - colony.population.total);
      colony.population.total += gain;
      colony.population.available += gain;
    }
  }

  // 人口食物消耗（含领袖食物减免）
  ship.food -= eco.foodCost;

  // 人口上限重新计算（含领袖上限加成）
  colony.population.cap = calcPopCap(colony);

  // 领袖免费人口效果（终极技能「克隆潮」：远征 12/12 解锁后每回合免费人口再 +bonus，L13 = +1 合计每回合2；带上限钳制防溢出）
  // 判定与「下一回合预告」共用 getFreePopGains（唯一真值），勿在别处重写这段条件
  for (const g of getFreePopGains(colony, _turn)) {
    colony.population.total += g.gain; colony.population.available += g.gain;
  }

  // 科研处理
  if (colony.techState) {
    colony.techState.researchPoints += totalRP;
    colony.techState.researchSeed = (colony.techState.researchSeed || 0) + 1;
    if (colony.techState.currentResearch) {
      colony.techState.currentProgress += 1;
      const tid = colony.techState.currentResearch;
      const targetTurns = getResearchTargetTurns(tid, colony.planetType); // 唯一真值（极地 -1）
      if (colony.techState.currentProgress >= targetTurns) {
        // 循环科技判定（与上面的目标回合数同属"这个科技是什么"的判定，勿分叉）
        const rpt = REPEATABLE_TECHS.find((rt) => rt.id === tid);
        if (rpt) {
          // 循环科技：叠加次数
          colony.techState.repeatableLevels = { ...(colony.techState.repeatableLevels || {}) };
          colony.techState.repeatableLevels[tid] = (colony.techState.repeatableLevels[tid] || 0) + 1;
        } else {
          colony.techState.researched = [...colony.techState.researched, tid];
        }
        colony.techState.currentResearch = null;
        colony.techState.currentProgress = 0;
      }
    }
  }

  // 领袖上限（科技 + 领袖，放在科研处理之后确保新研究的科技生效）
  // 科技加成走数据字段 leaderCapBonus（唯一真值 data/colony/techs.ts），勿再按科技 id 硬编码数值
  colony.leaderCap = LEADER_CAP_BASE;
  if (colony.techState) {
    for (const tid of colony.techState.researched) {
      colony.leaderCap += (getTechById(tid)?.leaderCapBonus || 0);
    }
  }
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id); const ex = ld?.levelExtras[l.level-1];
    colony.leaderCap += (ex?.leaderCapBonus || 0);
  }

  // 奇观回合结算
  processWonderTurn(ship, _turn);

  // 远征回合推进（领袖剧情树）
  processExpeditionTurn(colony);

  return { blackout };
}

/** 每回合招募人口上限（基础5 + 领袖 recruitCapPerTurn + 终极技能 recruitCap 目标）——单一真值，UI 与逻辑共用 */
export function getRecruitCapPerTurn(colony: Colony): number {
  let cap = 5;
  for (const l of colony.leaders || []) {
    const ld = getLeaderDef(l.id);
    cap += (ld?.levelExtras[l.level - 1]?.recruitCapPerTurn || 0);
    // 终极技能（数据驱动）：type/extra 指向 recruitCap 的叠加（如 L15 无垠船票 +5/回合）
    if (colony.expeditionUnlocks?.includes(l.id)) {
      cap += getUltimateBonus(ld, 'recruitCap');
    }
  }
  return cap;
}

/** 人口上限计算（含星球初始上限、居住建筑、领袖加成） */
export function calcPopCap(colony: Colony): number {
  let cap = 5;
  const planetDef = colony.planetType ? ALL_PLANETS.find((p) => p.id === colony.planetType) : null;
  if (planetDef?.buffs.initialPopCap) cap = planetDef.buffs.initialPopCap;
  // 居住建筑：每座人口上限读 BuildingDef.popCapBonus（唯一真值）+ 星球按建筑的额外增量
  // （遗落星球 B1 +3，来自 planets.buffs.housingCapDelta）。历史上这里是裸 5/20 与 planetType 判断。
  for (const inst of colony.buildings) {
    if (!inst.active) continue;
    const def = getBuildingDef(inst.defId);
    if (!def?.popCapBonus) continue;
    cap += def.popCapBonus + (planetDef?.buffs.housingCapDelta?.[inst.defId] || 0);
  }
  // 领袖人口上限加成
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id); const ex = ld?.levelExtras[l.level-1];
    cap += (ex?.populationCapBonus || 0);
    // 终极技能（数据驱动）：type/extra 指向 populationCap 的叠加人口上限（如 L14 菌毯之宴 +10、L15 无垠船票 +15）
    if (colony.expeditionUnlocks?.includes(l.id)) {
      cap += getUltimateBonus(ld, 'populationCap');
    }
    // 居住建筑人口效果加成（数据驱动：housingPopBonusPct，作用于居住建筑**自身**的 popCapBonus；
    // 终极「永恒穹顶」再叠加 housingPop）
    let housingPct = ex?.housingPopBonusPct || 0;
    if (colony.expeditionUnlocks?.includes(l.id)) housingPct += getUltimateBonus(ld, 'housingPop');
    if (housingPct > 0) {
      for (const inst of colony.buildings) {
        if (!inst.active) continue;
        const base = getBuildingDef(inst.defId)?.popCapBonus || 0;
        if (base > 0) cap += Math.ceil(base * (housingPct / 100));
      }
    }
    // 每座穹顶都市（B2）额外人口上限（数据驱动：b2FlatCap）
    if (ex?.b2FlatCap) {
      const b2Count = colony.buildings.filter((b) => b.active && b.defId === 'B2').length;
      cap += b2Count * ex.b2FlatCap;
    }
  }
  return cap;
}

/** 本回合「每 N 回合免费 +1 人口」的领袖收益清单（**唯一真值**：回合结算与「下一回合预告」共用）。
 *  逐位模拟发放过程（人口上限钳制），故预告与实际发放结果恒等——历史上提示只判 `turn % N`，
 *  满人口时仍会报「+1」。 */
export function getFreePopGains(colony: Colony, turn: number): { leaderId: string; gain: number }[] {
  const out: { leaderId: string; gain: number }[] = [];
  let projected = colony.population.total;
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id); const ex = ld?.levelExtras[l.level - 1];
    if (!ex?.freePopEveryTurns || turn % ex.freePopEveryTurns !== 0) continue;
    if (projected >= colony.population.cap) continue;
    const ultGain = colony.expeditionUnlocks?.includes(l.id) ? getUltimateBonus(ld, 'freePop') : 0;
    const gain = Math.min(1 + ultGain, colony.population.cap - projected);
    if (gain > 0) { out.push({ leaderId: l.id, gain }); projected += gain; }
  }
  return out;
}
