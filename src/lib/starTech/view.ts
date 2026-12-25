// ==================== 星工制造：生产线显示模型（纯函数，零存储） ====================
// 所有状态都由 StarLineState + 建筑实例（active / assignedPop）+ 科技与库存门派生，
// 不存额外的 status / waitingReason 字段（读档后自愈）。
// “本回合是否 blackout”是一次回合结算结果，不在 GameState 里：
// 需要显示缺电暂停 / 等待的调用方通过 opts.blackout 传入（不传 = 不标）。

import type { GameState } from '@/types/game';
import type {
  StarBuildingId,
  StarLineMode,
  StarRecipeId,
} from '@/types/starTech';
import { STAR_RECIPE_BY_ID } from '@/data/starTech/index';
import {
  getStarBuildingDef,
  getStarLineGate,
  type StarGateResult,
} from './gates';

export type StarLineStatus =
  | 'idle-unselected'
  | 'idle-selected'
  | 'stop-after-current'
  | 'single'
  | 'continuous'
  | 'continuous-waiting';

export const STAR_LINE_STATUS_LABELS: Record<StarLineStatus, string> = {
  'idle-unselected': '停机·未选配方',
  'idle-selected': '停机·已选配方',
  'stop-after-current': '停机·当前批完成后生效',
  single: '单批在制',
  continuous: '连产中',
  'continuous-waiting': '连产等待',
};

export type StarLinePauseFlag =
  | 'paused-materials'
  | 'paused-missing-staff'
  | 'paused-blackout'
  | 'paused-inactive';

export interface StarLineViewOptions {
  blackout?: boolean;
}

export interface StarLineView {
  uid: string;
  instanceExists: boolean;
  buildingId: StarBuildingId | null;
  buildingName: string;
  status: StarLineStatus;
  statusLabel: string;
  /** 同 statusLabel（UI 徽章 / label 的别名） */
  label: string;
  mode: StarLineMode;
  recipeId: StarRecipeId | null;
  recipeName: string;
  batchRecipeId: StarRecipeId | null;
  batchRecipeName: string;
  inProduction: boolean;
  /** 在制批次快照的进度 / 总回合；无 batch 时都是 0 */
  progress: number;
  turns: number;
  remainingTurns: number;
  progressText: string;
  /** 在制且建筑 active 时的每回合耗电（与 getStarIndustryPowerUse 同口径；无 batch 为 0） */
  powerUse: number;
  /** 连产等待时的开工门原因；不等待 / 门通过时为 null */
  waitingReason: string | null;
  /** 开工门（仅 batch === null 且已选配方时给出）；在制时不给，避免用已扣料的库存误判 */
  gate: StarGateResult | null;
  pauseFlags: StarLinePauseFlag[];
  paused: boolean;
}

/** 六个主状态（§4.2 的第七态“缺电/缺员暂停·进度保留”是 batch 状态 + pauseFlags，不另立主状态）。 */
export function getStarLineStatus(state: GameState, uid: string): StarLineStatus {
  const line = state.starIndustry.lines[uid];
  if (!line) return 'idle-unselected';
  if (line.batch) {
    if (line.mode === 'single') return 'single';
    if (line.mode === 'continuous') return 'continuous';
    return 'stop-after-current';
  }
  if (line.mode === 'continuous') return 'continuous-waiting';
  return line.recipeId ? 'idle-selected' : 'idle-unselected';
}

function getProgressText(
  status: StarLineStatus,
  progress: number,
  turns: number,
  remainingTurns: number,
  waitingReason: string | null,
): string {
  switch (status) {
    case 'idle-unselected':
      return '未选择配方';
    case 'idle-selected':
      return '已选配方，尚未开工';
    case 'stop-after-current':
      return `当前批 ${progress}/${turns} 回合，完成后停机`;
    case 'single':
    case 'continuous':
      return `在制 ${progress}/${turns} 回合（还需 ${remainingTurns} 回合）`;
    case 'continuous-waiting':
      return waitingReason ? `等待开工：${waitingReason}` : '等待下一回合开工';
  }
}

export function getStarLineView(
  state: GameState,
  uid: string,
  opts: StarLineViewOptions = {},
): StarLineView {
  const line = state.starIndustry.lines[uid];
  const instance = state.ships[0]?.colony?.buildings.find((building) => building.uid === uid);
  const buildingDef = instance ? getStarBuildingDef(instance.defId) : undefined;
  const buildingId: StarBuildingId | null =
    instance && buildingDef ? (instance.defId as StarBuildingId) : null;
  const status = getStarLineStatus(state, uid);
  const batch = line?.batch ?? null;
  const recipeId = line?.recipeId ?? null;
  const gate: StarGateResult | null =
    !batch && recipeId ? getStarLineGate(state, uid, recipeId) : null;
  const waitingReason =
    status === 'continuous-waiting'
      ? !recipeId
        ? '尚未选择配方'
        : gate && !gate.ok
          ? gate.reason
          : null
      : null;
  const progress = batch?.progress ?? 0;
  const turns = batch?.turns ?? 0;
  const remainingTurns = batch ? Math.max(0, batch.turns - batch.progress) : 0;
  const powerUse = batch && instance?.active && buildingDef ? (buildingDef.powerConsumption ?? 0) : 0;

  const pauseFlags: StarLinePauseFlag[] = [];
  if (batch) {
    if (opts.blackout) pauseFlags.push('paused-blackout');
    if (instance && buildingDef && instance.assignedPop < buildingDef.minPop) {
      pauseFlags.push('paused-missing-staff');
    }
    if (!instance || !instance.active) pauseFlags.push('paused-inactive');
  } else if (status === 'continuous-waiting') {
    if (opts.blackout) pauseFlags.push('paused-blackout');
    if (gate && !gate.ok) {
      if (
        gate.code === 'missing-raw'
        || gate.code === 'missing-star-material'
        || gate.code === 'missing-planet-good'
      ) {
        pauseFlags.push('paused-materials');
      } else if (gate.code === 'missing-staff') {
        pauseFlags.push('paused-missing-staff');
      } else if (gate.code === 'inactive') {
        pauseFlags.push('paused-inactive');
      }
    }
  }

  const statusLabel = STAR_LINE_STATUS_LABELS[status];
  const recipeName = recipeId
    ? (STAR_RECIPE_BY_ID[recipeId]?.name ?? recipeId)
    : '未选配方';
  const batchRecipeName = batch
    ? (STAR_RECIPE_BY_ID[batch.recipeId]?.name ?? batch.recipeId)
    : '';

  return {
    uid,
    instanceExists: !!instance,
    buildingId,
    buildingName: buildingDef?.name ?? '',
    status,
    statusLabel,
    label: statusLabel,
    mode: line?.mode ?? 'stop',
    recipeId,
    recipeName,
    batchRecipeId: batch?.recipeId ?? null,
    batchRecipeName,
    inProduction: !!batch,
    progress,
    turns,
    remainingTurns,
    progressText: getProgressText(status, progress, turns, remainingTurns, waitingReason),
    powerUse,
    waitingReason,
    gate,
    pauseFlags,
    paused: pauseFlags.length > 0,
  };
}
