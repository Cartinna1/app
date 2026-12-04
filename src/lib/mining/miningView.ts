/** 星产与开采 · 矿点区块的渲染模型（界面唯一出口）
 *
 * 为什么放在 lib：矿点那一块要显示的东西全是**派生逻辑**（状态文案 / 能不能点 / 原因 / 在途文案），
 * 组件只该负责摆上去。抽出来才能被 `scripts/check-mining.cjs` 的纯函数验收覆盖，
 * 也才能保证「还有 0 回合抵达」这类死界面文案在全库**只有一个出口**（AGENTS §三）。
 *
 * ⚠ 口径：
 *   · 未探明的星球**不列**（迷雾：`knowledge.isNodeDiscovered`，见 AGENTS §九）；
 *   · 在途文案 = 「还有 N 回合抵达」，**N 下限 1**（与 `expeditionEtaText` 同口径，绝不出现 0）；
 *   · 排序 = **有事的排前面**（警报 > 停产 > 在途 > 正常 > 仓满 > 未占有），见 AGENTS/文档 §12.8 H3；
 *   · 星产数量一律读 `state.mining.goods`（唯一真值），本文件不缓存任何数量。
 */

import type { GameState } from '@/types/game';
import type { PlanetGoodId } from '@/types/mining';
import {
  ALL_PLANET_GOOD_IDS,
  OUTPOST_BUILDING_ID,
  getPlanetGood,
  getStockCap,
  type PlanetGoodDef,
} from '@/data/planetGoods';
import { GALAXY_NODE_MAP } from '@/data/galaxy/nodes';
import { isNodeDiscovered } from '@/lib/galaxy/knowledge';
import { getGalaxyTurns } from '@/lib/galaxy/graph';
import { getBlockedNodeIds } from '@/lib/galaxy/access';
import { MINING_RAID_ENEMY_NAME, MINING_RESCUE_COOLDOWN, needsRedeploy } from '@/lib/mining/miningTurn';

/** 行排序权重（小 → 前） */
const TONE_ORDER = { danger: 0, warn: 1, info: 2, ok: 3, muted: 4 } as const;
type Tone = keyof typeof TONE_ORDER;

export type MiningActionKind = 'claim' | 'redeploy' | 'rescue' | 'recall' | 'abandon' | 'none';

export interface MiningRowView {
  nodeId: string;
  goodId: PlanetGoodId;
  goodName: string;
  planetName: string;
  /** 状态主文案（如「正常」「停产」） */
  stateLabel: string;
  /** 第二行明细（库存 / 产出 / 在途 / 原因） */
  detailText: string;
  tone: Tone;
  /** 主操作按钮（`none` = 不显示按钮） */
  actionKind: MiningActionKind;
  actionLabel: string;
  /** 主操作不可用时的原因（空串 = 可用）；UI 把它渲染在按钮旁边 */
  actionHint: string;
  /** 在途倒计时文案（不在途 → 空串）；N 下限 1 */
  etaText: string;
  /** 次要操作（召回 / 弃占），UI 视情况摆放 */
  secondary: { kind: 'recall' | 'abandon'; label: string }[];
  /** 驻守舰队 id（null = 已召回）；UI 用来排除"已在驻守"的舰队 */
  garrisonFleetId: string | null;
  /** 占点/重新部署需要的跃迁回合数（`getGalaxyTurns`，null = 打不到） */
  claimTurns: number | null;
  /** 占点按钮旁的提示：「航行 N 回合」/「被宿敌封锁，无法到达」 */
  routeText: string;
}

export interface MiningOverviewView {
  rows: MiningRowView[];
  /** 资源行用的一句话（无矿点 → 空串） */
  summaryText: string;
  /** 库存总览（给区块标题右侧） */
  totalText: string;
  /** 有没有殖民地（没有时区块顶部提示"先建立殖民地"） */
  hasColony: boolean;
}

/** 殖民地所在星球节点（唯一真值 = ship.galaxy.colonizedNodeId） */
export function colonyNodeIdOf(state: GameState): string | null {
  return state.ships[0]?.galaxy?.colonizedNodeId ?? null;
}

/** 前哨指挥所（B44）是否已建成（M2 才有数据；在那之前恒 false） */
export function hasOutpost(state: GameState): boolean {
  // `BuildingInstance` 的完成标记是 `active`（见 types/colony.ts），不是 `built`
  const b = state.ships[0]?.colony?.buildings ?? [];
  return b.some((x) => x.defId === OUTPOST_BUILDING_ID && x.active);
}

/** 在途文案（N 下限 1；不在途返回空串）—— 与 expeditionEtaText 同口径 */
export function miningEtaText(turnsLeft: number): string {
  if (turnsLeft <= 0) return '';
  return `还有 ${Math.max(1, turnsLeft)} 回合抵达`;
}

/** "这个星球节点的矿点是否已探明"（预告等拿不到 ship 的地方用它，内部仍走 knowledge.isNodeDiscovered） */
export function isNodeDiscoveredOf(state: GameState, nodeId: string): boolean {
  const ship = state.ships[0];
  return !!ship && isNodeDiscovered(ship, nodeId);
}

/** 某星产在仓库里的数量（唯一真值入口：UI 不许自己读 goods） */
export function planetGoodAmount(state: GameState, goodId: PlanetGoodId): number {
  return state.mining.goods[goodId] ?? 0;
}

/** 星产库存上限（含前哨指挥所加成） */
export function planetGoodCap(state: GameState, def: PlanetGoodDef): number {
  return getStockCap(def, hasOutpost(state));
}

/** 库存总览文案：「星产 42/415」 */
export function miningStockText(state: GameState): string {
  let have = 0;
  let cap = 0;
  for (const id of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(id);
    if (!def) continue;
    have += planetGoodAmount(state, id);
    cap += planetGoodCap(state, def);
  }
  return `星产 ${have}/${cap}`;
}

/** 每回合产出区间文案：「2~4 / 回合」（殖民地星球 +1） */
export function outputRangeText(def: PlanetGoodDef, isColonySite: boolean): string {
  const lo = def.outputMin + (isColonySite ? 1 : 0);
  const hi = def.outputMax + (isColonySite ? 1 : 0);
  return `${lo}~${hi} / 回合`;
}

/** 矿点区块的整份渲染模型（组件只渲染它，不再自己判断） */
export function miningOverview(state: GameState): MiningOverviewView {
  const ship = state.ships[0];
  const colonyNodeId = colonyNodeIdOf(state);
  const hasColony = !!colonyNodeId;
  const rows: MiningRowView[] = [];

  const blocked = state.factionReputation ? getBlockedNodeIds(state.factionReputation) : [];
  for (const goodId of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(goodId);
    if (!def) continue;
    if (!ship || !isNodeDiscovered(ship, def.nodeId)) continue;

    const site = state.mining.sites[def.nodeId];
    if (!site) continue;
    const planetName = GALAXY_NODE_MAP[def.nodeId]?.name ?? def.nodeId;
    const isColonySite = site.source === 'colony';
    const cap = planetGoodCap(state, def);
    const have = planetGoodAmount(state, goodId);
    const isFull = have >= cap;
    const stockText = `库存 ${have}/${cap}`;

    let stateLabel = '';
    let detailText = '';
    let tone: Tone = 'muted';
    let actionKind: MiningActionKind = 'none';
    let actionLabel = '';
    let actionHint = '';
    let etaText = '';

    if (site.state === 'unclaimed') {
      stateLabel = '未占有';
      detailText = `${stockText} · ${outputRangeText(def, false)}`;
      tone = 'muted';
      actionKind = 'claim';
      actionLabel = '派舰队占点';
    } else if (site.state === 'deploying') {
      stateLabel = '在途';
      etaText = miningEtaText(site.deployTurnsLeft);
      detailText = isColonySite ? stockText : `占点舰队航行中 · ${stockText}`;
      tone = 'info';
    } else if (site.state === 'halted') {
      tone = 'danger';
      if (site.raidersCleared) {
        stateLabel = '停产 · 待重新部署';
        detailText = `${stockText} · 劫掠队已清剿，重新部署才能恢复产出`;
        actionKind = 'redeploy';
        actionLabel = '重新部署';
      } else {
        stateLabel = '停产 · 劫掠队仍在';
        detailText = `${stockText} · ${MINING_RAID_ENEMY_NAME}占住了矿口`;
        actionKind = 'rescue';
        actionLabel = '派舰队清剿（虫洞 1 回合）';
        if (site.rescueTurnsLeft > 0) actionHint = '清剿舰队还在虫洞里';
        else if (site.rescueCooldownUntil > state.turn) {
          actionHint = `虫洞冷却中，还要 ${site.rescueCooldownUntil - state.turn} 回合`;
        }
      }
    } else {
      // normal
      if (site.graceTurns > 0) {
        stateLabel = '劫掠警戒';
        detailText = `${stockText} · 宽限 ${site.graceTurns} 回合，逾期停产`;
        tone = 'warn';
        actionKind = 'rescue';
        actionLabel = '派舰队清剿（虫洞 1 回合）';
        if (site.rescueTurnsLeft > 0) actionHint = '清剿舰队还在虫洞里';
        else if (site.rescueCooldownUntil > state.turn) {
          actionHint = `虫洞冷却中，还要 ${site.rescueCooldownUntil - state.turn} 回合`;
        }
      } else if (isFull) {
        stateLabel = isColonySite ? '殖民地 · 仓满' : '仓满暂停';
        detailText = `${stockText} · 仓满后不产，用掉或卖掉后自动恢复`;
        tone = 'warn';
      } else {
        stateLabel = isColonySite ? '殖民地 · 自动产出' : '正常';
        detailText = `${stockText} · ${outputRangeText(def, isColonySite)}`;
        tone = 'ok';
      }
    }

    const secondary: { kind: 'recall' | 'abandon'; label: string }[] = [];
    if (site.source === 'claimed') {
      if (site.garrisonFleetId) secondary.push({ kind: 'recall', label: '召回驻守舰队' });
      secondary.push({ kind: 'abandon', label: '弃占' });
    }

    if (site.rescueCooldownUntil > state.turn && actionKind === 'rescue' && !actionHint) {
      actionHint = `虫洞冷却中，还要 ${site.rescueCooldownUntil - state.turn} 回合`;
    }
    if (actionKind === 'rescue') {
      actionHint = actionHint || `冷却 ${MINING_RESCUE_COOLDOWN} 回合`;
    }

    const claimTurns = colonyNodeId ? getGalaxyTurns(colonyNodeId, def.nodeId, blocked) : null;
    const routeText = claimTurns === null
      ? '被宿敌封锁，无法到达'
      : claimTurns === 0
        ? '母舰就在这个星球'
        : `航行 ${claimTurns} 回合`;

    rows.push({
      nodeId: def.nodeId,
      goodId,
      goodName: def.name,
      planetName,
      stateLabel,
      detailText,
      tone,
      actionKind,
      actionLabel,
      actionHint,
      etaText,
      secondary,
      garrisonFleetId: site.garrisonFleetId ?? null,
      claimTurns,
      routeText,
    });
  }

  rows.sort((a, b) => {
    const t = TONE_ORDER[a.tone] - TONE_ORDER[b.tone];
    if (t !== 0) return t;
    return a.nodeId.localeCompare(b.nodeId);
  });

  let totalHave = 0;
  let totalCap = 0;
  for (const id of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(id);
    if (!def) continue;
    totalHave += planetGoodAmount(state, id);
    totalCap += planetGoodCap(state, def);
  }

  const claimed = rows.filter((r) => r.stateLabel !== '未占有').length;
  const summaryText = totalHave > 0 ? `星产 ${totalHave}` : '';

  return {
    rows,
    summaryText,
    totalText: `库存合计 ${totalHave}/${totalCap} · 已占有 ${claimed}`,
    hasColony,
  };
}

/** 贸易面板「星产」分组的一行（卖出数量上限 = 仓库，**同源**） */
export interface PlanetGoodTradeRow {
  goodId: PlanetGoodId;
  name: string;
  unitPrice: number;
  amount: number;
  sellable: number;
  totalGold: number;
}

/** 星产卖出模型（数量与上限都读 `mining.goods`，见 AGENTS §12.8 H6） */
export function planetGoodTradeRows(state: GameState): PlanetGoodTradeRow[] {
  const rows: PlanetGoodTradeRow[] = [];
  for (const id of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(id);
    if (!def) continue;
    const amount = planetGoodAmount(state, id);
    if (amount <= 0) continue;
    rows.push({
      goodId: id,
      name: def.name,
      unitPrice: def.basePrice,
      amount,
      sellable: amount,
      totalGold: def.basePrice * amount,
    });
  }
  return rows;
}
