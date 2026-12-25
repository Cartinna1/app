// ==================== 星工制造：开工供电门（纯函数） ====================
// 阶段 2 的 getStarLineGate 只管实例/科技/人员/三类库存，不含电；
// 本文件是「现在开工，下回合会不会真的停电」的唯一入口。
// 做法：先用 starStartBatch 做完整预演（扣料、写 batch=0），再拿预演后的 state 调
// computeColonyPower（必须传 starIndustry，否则漏掉新 batch 的耗电），最后用与
// processColonyTurn 同一份 projectColonyEnergy + resolveBlackout 判定。
// ⚠ 不自己另写发电/耗电/保护公式：全部复用 colony/economy 与 colony/colonyTurn。
// ⚠ 本文件不导出进 turn.ts（避免 turn ←→ powerGate 循环导入）；只由调用方直接 import。

import type { GameState } from '@/types/game';
import type { StarRecipeId } from '@/types/starTech';
import { computeColonyPower } from '@/lib/colony/economy';
import {
  BLACKOUT_GUARD_TURNS,
  hasBlackoutImmunity,
  projectColonyEnergy,
  resolveBlackout,
} from '@/lib/colony/colonyTurn';
import { getPermaBonusValue } from '@/data/galaxy/permaBonuses';
import { starStartBatch } from './turn';

export type StarStartGateResult =
  | { ok: true }
  | { ok: false; reason: string; code: 'precondition' | 'power' };

/**
 * 星工开工门（模式/批次/归属/科技/人员/三类库存 + 供电）。
 * 1. `starStartBatch` 完整预演：失败原样透传 reason（code 'precondition'）。
 * 2. 预演 state 已带新 batch（开工即扣料、batch.progress=0），传给 computeColonyPower 时
 *    必须同时传 starIndustry，耗电口径才与下一回合殖民地结算一致。
 * 3. 供电结果由 projectColonyEnergy + resolveBlackout（含 L22 Lv3 / 永久加成保护）判定；
 *    **只有 resolveBlackout 说真的会停电才拒绝**。保护期内 projected < 0 仍可开工。
 * 入参 state 不被修改：预演产生的新 state 只用于只读投影，随即丢弃。
 */
export function getStarStartGate(
  state: GameState,
  uid: string,
  recipeId: StarRecipeId,
  mode: 'single' | 'continuous',
): StarStartGateResult {
  // ① 完整预演（不修改入参）。失败原因直接来自阶段 2 的唯一开工门。
  const probe = starStartBatch(state, uid, recipeId, mode);
  if (!probe.ok) return { ok: false, code: 'precondition', reason: probe.reason };

  const ship = probe.state.ships[0];
  const colony = ship?.colony;
  if (!ship || !colony) {
    return { ok: false, code: 'precondition', reason: '找不到可结算的殖民地，无法判断供电' };
  }
  const relics = ship.relics ?? [];
  const permaBonuses = ship.galaxy?.permaBonuses ?? [];
  // ② 预演后的 state 已含新 batch：computeColonyPower 会把这座的 powerConsumption 加进 totalUse。
  const power = computeColonyPower(colony, {
    relics,
    permaBonuses,
    starIndustry: probe.state.starIndustry,
  });
  // ③ 与 processColonyTurn 同一份投影 + 保护判定（不是只看 energy 符号）。
  const prevEnergy = colony.energy ?? 0;
  const projected = projectColonyEnergy(prevEnergy, power.net);
  const permGuardTurns = getPermaBonusValue(permaBonuses, 'blackoutGuardTurns');
  const hasProtection = hasBlackoutImmunity(colony) || permGuardTurns > 0;
  const willBlackout = resolveBlackout(
    colony,
    projected,
    hasProtection,
    BLACKOUT_GUARD_TURNS + permGuardTurns,
  ).blackout;
  if (willBlackout) {
    return {
      ok: false,
      code: 'power',
      reason: `供电不足：开工后预计净电力 ${power.net}（电能 ${prevEnergy} → ${projected}），下回合将停电`,
    };
  }
  return { ok: true };
}

/**
 * 连产等待线此刻能否自动开下一批（含供电）。
 * 只认 mode continuous / 无 batch / 有 recipeId 的线；其余（停机、在制、未选配方）一律 false。
 * 不含「够不够下一批」的第二份判断：全部交给 getStarStartGate。
 */
export function canStarAutoStartWithPower(state: GameState, uid: string): boolean {
  const line = state.starIndustry.lines[uid];
  if (!line || line.mode !== 'continuous' || line.batch !== null || !line.recipeId) return false;
  return getStarStartGate(state, uid, line.recipeId, 'continuous').ok;
}
