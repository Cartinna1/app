// ============================================================================
// 舰队战损补充（存档 v11）—— 纯函数层
//   · `replenishGate` / `replenishView`：**能不能打开补位清单 / 清单里有什么**。
//   · `quoteReplenish`：**玩家选好的补位方案能不能执行**。UI 的确认、reducer 的
//     REPLENISH_FLEET 守卫**都只读它**（同 AGENTS 第三节：同一判定只许存在一份）。
//   · `attributeLosses`：把一场战斗的永久损失**精确归队**（多队合并池按"该队贡献的该型份数"
//     做**最大余数法**分摊 —— 同一型的舰可互换，每型总数守恒、只落到真有该型的舰队）。
//   · `deliverCompletedBuild`：补单完工的投递（立即入队 / 矿点运输 travel / 跃迁待命 hold）。
//   · `tickReinforcements`：每回合推进（travel 倒计时 / hold 到货），**返回整份新状态**，
//     reducer 的 TICK_REINFORCEMENTS 只转发它（⚠ 由 useTurn 每回合派发）。
//
// ⚠ 本文件不依赖 React / DOM。所有"能不能造 / 要几级船坞 / 缺什么资源"都读
//   `lib/battle/shipyard` 与 `lib/turn/resourceCost` 的既有判定，**不另写一套门槛或扣费**。
// ============================================================================

import type { GameState, Reinforcement } from '@/types/game';
import type { BattleFleet, BattleFleetContribution, ReplenishPick, ShipCardId } from '@/types/battle';
import type { StarIndustryState, StarItemCost, StarRecipeId } from '@/types/starTech';
import type { BuildQueueItem, ShipyardCardRow } from './shipyard';
import { BATTLE_TUNING } from '@/data/battle/tuning';
import { EVENT_LOG_LIMIT } from '@/data/gameData';
import { createUid } from '@/lib/id';
import { getCardDef } from './cardIndex';
import { fleetCommittedCount, isFleetOnExpedition } from './hangar';
import {
  buildCost,
  isBuildableCard,
  lockGate,
  cardArtSrc,
  shipyardView,
} from './shipyard';
import { findMiningAssignment } from '@/lib/mining/miningTurn';
import { colonyNodeId } from './expedition';
import { getGalaxyTurns } from '@/lib/galaxy/graph';
import { getBlockedNodeIds } from '@/lib/galaxy/access';
import { firstMissing, flattenCost, payCost } from '@/lib/turn/resourceCost';
import { deductStarItems, firstMissingStarItems } from '@/lib/starTech/inventory';

// ---------------- 可补性 / 自选补位 ----------------

/** 一次补充的实付成本（= 玩家选定的几张补位单的造价之和；UI 可拿去显示） */
export interface ReplenishCost {
  gold: number;
  alloy: number;
  materials: Record<string, number>;
  /** 星工实物（M/SP，固定整件；已入队那几张的聚合） */
  starItems: StarItemCost;
}

/** 该舰队现在是不是"正在开战"（有战斗且它是参战来源之一）。
 *  多队合并池（殖民地防守）用 `fleetContributions` 精确判断；没有归属信息的老战斗对象
 *  才退回"出征队 / 开采占用 / 防守标签"三个线索。 */
export function isFleetFighting(state: GameState, fleetId: string): boolean {
  const battle = state.battle;
  if (!battle) return false;
  const contributions = battle.fleetContributions;
  if (contributions) return contributions.some((c) => c.fleetId === fleetId);
  if (state.expedition && state.expedition.fleetId === fleetId) return true;
  if (findMiningAssignment(state, fleetId)) return true;
  return state.fleets.some((f) => f.id === fleetId && f.defending);
}

function addCost(
  total: ReplenishCost,
  cost: { gold?: number; alloy?: number; materials?: Record<string, number>; starItems?: StarItemCost },
): void {
  total.gold += cost.gold || 0;
  total.alloy += cost.alloy || 0;
  for (const [id, amount] of Object.entries(cost.materials || {})) {
    total.materials[id] = (total.materials[id] || 0) + amount;
  }
  for (const [id, amount] of Object.entries(cost.starItems || {})) {
    if (!amount) continue;
    const key = id as StarRecipeId;
    total.starItems[key] = (total.starItems[key] || 0) + amount;
  }
}

/** 「补充」按钮能不能打开自选清单（唯一前置判定）。
 *  这里只管**能不能进入流程**；选什么舰、能不能造得起由 `quoteReplenish` 按玩家选择再判。
 *  与旧 `replenishPlan` 不同：不再看战损卡的型号，也不再因「缴获舰不能建造」挡住入口。 */
export function replenishGate(state: GameState, fleetId: string): { ok: boolean; reason?: string } {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return { ok: false, reason: '找不到这支队（可能已被删除）' };
  if ((fleet.lostShips || []).length === 0) return { ok: false, reason: '这支队没有战损' };
  if (isFleetFighting(state, fleetId)) return { ok: false, reason: '正在开战，打完才能补充' };
  if (isFleetOnExpedition(state, fleetId)) return { ok: false, reason: '出征航路上不能补充' };
  const assignment = findMiningAssignment(state, fleetId);
  if (assignment && assignment.kind === 'deploy') return { ok: false, reason: '正在前往矿点，抵达后才能补充' };
  if (assignment && assignment.kind === 'rescue') return { ok: false, reason: '正在清剿航路上，抵达后才能补充' };
  if (!state.ships[0]) return { ok: false, reason: '没有母舰，无法补充' };
  if (BATTLE_TUNING.fleetSize - fleetCommittedCount(state, fleetId) <= 0) {
    return { ok: false, reason: '这支队满编了，先拆一艘再补' };
  }
  return { ok: true };
}

/** 补位清单里的一条**战损提醒**（只是提醒：不限制玩家补什么卡）。 */
export interface ReplenishSlot {
  /** 清单里的稳定 key；同型号多艘战损按出现次序区分 */
  key: string;
  /** 原损失舰（用于显示名字 / 小图） */
  lostCardId: ShipCardId;
  name: string;
  artSrc: string;
}

/** 机库「补充」自选清单的整份渲染模型（只读、无副作用）。 */
export interface ReplenishView {
  ok: boolean;
  /** 不能打开时给玩家的原因（唯一文案源：replenishGate / 舰队/状态校验） */
  reason?: string;
  fleetId: string;
  fleetName: string;
  /** 实际已编入的艘数（不含在途） */
  total: number;
  /** 已下单、尚未到货的补给艘数（船坞补单 + 已造好未交付） */
  inflight: number;
  /** 已占舰位 = total + inflight（容量上限扣它，不扣未下单的 lostShips） */
  committed: number;
  capacityLeft: number;
  fleetSize: number;
  /** 待补位空位 = lostShips 每一条一个（含缴获舰损失） */
  slots: ReplenishSlot[];
  /** 可选的可建造舰（已解锁、按 compareCardOrder 排；能不能造得起看各行的 ok/reason） */
  candidates: ShipyardCardRow[];
  /** 未解锁的舰有几型（不静默隐藏；去船坞页看解锁条件） */
  lockedCount: number;
  lockHint: string | null;
  /** 驻守矿点时：造好后运到矿点的真实回合（其它状态为 null，造好直接入队 / 待命） */
  garrisonTravelTurns: number | null;
}

export function replenishView(state: GameState, fleetId: string): ReplenishView {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  const gate = replenishGate(state, fleetId);
  const yard = shipyardView(state);
  const committed = fleet ? fleetCommittedCount(state, fleetId) : 0;
  const total = fleet ? fleet.shipIds.length : 0;
  const assignment = fleet ? findMiningAssignment(state, fleetId) : null;
  const slots: ReplenishSlot[] = fleet
    ? (fleet.lostShips || []).map((lostCardId, i) => {
        const def = getCardDef(lostCardId);
        return {
          key: `${i}:${lostCardId}`,
          lostCardId,
          name: def ? def.name : lostCardId,
          artSrc: cardArtSrc(lostCardId),
        };
      })
    : [];
  return {
    ok: gate.ok,
    reason: gate.reason,
    fleetId,
    fleetName: fleet ? fleet.name : '',
    total,
    inflight: Math.max(0, committed - total),
    committed,
    capacityLeft: Math.max(0, BATTLE_TUNING.fleetSize - committed),
    fleetSize: BATTLE_TUNING.fleetSize,
    slots,
    candidates: yard.unlockedCards,
    lockedCount: yard.locked.total,
    lockHint: yard.lockHint,
    garrisonTravelTurns: assignment && assignment.kind === 'garrison'
      ? miningTravelTurns(state, assignment.nodeId)
      : null,
  };
}

/** 玩家为某个空位选的舰：`fromLost` = 被核销的原损失提醒，`cardId` = 要建造的舰。 */
export interface ReplenishOrder {
  fromLost: ShipCardId;
  cardId: ShipCardId;
}

export type ReplenishQuote =
  | { ok: true; count: number; orders: ReplenishOrder[]; cost: ReplenishCost }
  | { ok: false; reason: string };

/**
 * 把玩家选好的自选方案换算成**确定能执行的订单**（纯函数、不扣任何东西）。
 * 允许只补一部分空位；每张 `pick.fromLost` 必须对应当前 lostShips 里一条尚未被别的 pick 占用的记录。
 * 所有选择共用同一份资源预算与舰位容量（一次投影依次扣，不允许逐张按满资源重复算）。
 */
export function quoteReplenish(
  state: GameState,
  fleetId: string,
  picks: readonly ReplenishPick[],
): ReplenishQuote {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return { ok: false, reason: '找不到这支队（可能已被删除）' };
  const gate = replenishGate(state, fleetId);
  if (!gate.ok) return { ok: false, reason: gate.reason || '现在不能补充' };
  if (!picks || picks.length === 0) return { ok: false, reason: '还没有选择要补的舰船' };

  const lost = fleet.lostShips || [];
  const need = new Map<ShipCardId, number>();
  for (const p of picks) need.set(p.fromLost, (need.get(p.fromLost) || 0) + 1);
  for (const [lostId, n] of need) {
    const have = lost.reduce((sum, id) => sum + (id === lostId ? 1 : 0), 0);
    if (have < n) {
      return { ok: false, reason: '这个补位空位已经处理过了，请重新打开补充清单' };
    }
  }

  const capacity = BATTLE_TUNING.fleetSize - fleetCommittedCount(state, fleetId);
  if (picks.length > capacity) {
    return {
      ok: false,
      reason: capacity <= 0
        ? '这支队满编了，先拆一艘再补'
        : `舰位只剩 ${capacity} 个，先少选 ${picks.length - capacity} 艘`,
    };
  }

  const ship = state.ships[0];
  if (!ship) return { ok: false, reason: '没有母舰，无法补充' };
  const cost: ReplenishCost = { gold: 0, alloy: 0, materials: {}, starItems: {} };
  const projected = { ...ship, materials: { ...(ship.materials || {}) } };
  let projectedStar: StarIndustryState = state.starIndustry;
  const orders: ReplenishOrder[] = [];

  for (const pick of picks) {
    const card = getCardDef(pick.cardId);
    if (!card) return { ok: false, reason: '数据里找不到选择的战舰' };
    if (!isBuildableCard(card)) return { ok: false, reason: '该舰无法建造，只能选择可建造舰船' };
    const gate = lockGate(state, pick.cardId);
    if (!gate.unlocked) return { ok: false, reason: gate.reason || '这艘舰还没有解锁' };
    if (!gate.staffed) {
      return { ok: false, reason: gate.staffReason || '船坞没有入驻人口，无法开工' };
    }
    const itemCost = buildCost(pick.cardId, ship.colony);
    const missing = firstMissing(projected, undefined, flattenCost(itemCost));
    if (missing) return { ok: false, reason: missing };
    const missingStar = firstMissingStarItems(projectedStar, itemCost.starItems);
    if (missingStar) return { ok: false, reason: missingStar };
    payCost(projected, undefined, flattenCost(itemCost));
    projectedStar = deductStarItems(projectedStar, itemCost.starItems);
    addCost(cost, itemCost);
    orders.push({ fromLost: pick.fromLost, cardId: pick.cardId });
  }
  return { ok: true, count: orders.length, orders, cost };
}

// ---------------- 战损精确归队 ----------------

function countOf(cardIds: readonly ShipCardId[], cardId: ShipCardId): number {
  let n = 0;
  for (const id of cardIds) if (id === cardId) n++;
  return n;
}

/**
 * 把「某型损失了几份」按各来源舰队**贡献的该型份数**做最大余数法分摊。
 * 返回与 `contribs` 等长的分配数组（Σ = lostCount，除非贡献总数本身不够 —— 那是不可能状态）。
 */
function allocateType(lostCount: number, contribs: number[]): number[] {
  const total = contribs.reduce((a, b) => a + b, 0);
  const alloc = contribs.map(() => 0);
  if (total <= 0 || lostCount <= 0) return alloc;
  const quotas = contribs.map((c) => (lostCount * c) / total);
  let assigned = 0;
  quotas.forEach((q, i) => {
    alloc[i] = Math.min(Math.floor(q), contribs[i]);
    assigned += alloc[i];
  });
  let rem = lostCount - assigned;
  if (rem > 0) {
    const order = quotas
      .map((q, i) => ({ i, frac: q - Math.floor(q) }))
      .sort((a, b) => (b.frac - a.frac) || (a.i - b.i));
    for (const o of order) {
      if (rem <= 0) break;
      if (alloc[o.i] < contribs[o.i]) { alloc[o.i]++; rem--; }
    }
    // 兜底：浮点/退化输入下仍有余量，就从前往后填（只在"损失数 > 贡献总数"这种不可能状态触发）
    while (rem > 0) {
      let moved = false;
      for (let i = 0; i < contribs.length && rem > 0; i++) {
        if (alloc[i] < contribs[i]) { alloc[i]++; rem--; moved = true; }
      }
      if (!moved) break;
    }
  }
  return alloc;
}

/**
 * **战损精确归队（唯一真值）**：引擎给出的 `lost` 是"按艘"的卡 id 列表（同型重复），
 * 而一场战斗可能由**多支舰队合并**成部署池（殖民地防守 / 掠夺第二场）。
 * 本函数按各来源舰队贡献的**该型份数**做最大余数法分摊，保证：
 *   · Σ 各队 `lostShips` 之和 == `lost.length`（每张损失都落到某支来源舰队）；
 *   · 每型数量守恒（不会把 A 型的损失记到没有该型的舰队上）。
 * 这正是 AGENTS 记的断言口径；`removeLostShips` 再拿它逐队精确扣。
 */
export function attributeLosses(
  contributions: readonly BattleFleetContribution[] | undefined,
  lost: readonly ShipCardId[],
): BattleFleetContribution[] {
  if (lost.length === 0) return [];
  const list = contributions ? contributions.filter((c) => c.cardIds.length > 0) : [];
  if (list.length === 0) return [];
  // 单一来源（最常见）：全部归它 —— 不做最大余数，省得在单队上绕一圈
  if (list.length === 1) return [{ fleetId: list[0].fleetId, cardIds: lost.slice() }];

  // 每个损失型 → 各来源的贡献份数
  const lostTypes = new Map<ShipCardId, number>();
  for (const id of lost) lostTypes.set(id, (lostTypes.get(id) || 0) + 1);

  const allocByType = new Map<ShipCardId, number[]>();
  for (const [type, lostCount] of lostTypes) {
    const contribs = list.map((c) => countOf(c.cardIds, type));
    if (contribs.every((n) => n === 0)) continue; // 没有来源（不该发生）→ 下面按第一支来源兜底
    allocByType.set(type, allocateType(lostCount, contribs));
  }

  const out: ShipCardId[][] = list.map(() => []);
  for (const id of lost) {
    const alloc = allocByType.get(id);
    let pick = -1;
    if (alloc) {
      for (let i = 0; i < alloc.length; i++) if (alloc[i] > 0) { pick = i; break; }
    }
    // 兜底：没有归属信息的损失记到第一支来源舰队，保证"总数守恒"这条硬口径
    if (pick < 0) pick = 0;
    if (alloc) alloc[pick]--;
    out[pick].push(id);
  }
  return list
    .map((c, i) => ({ fleetId: c.fleetId, cardIds: out[i] }))
    .filter((c) => c.cardIds.length > 0);
}

/** 按「舰队顺序 → 队内顺序」把一串卡 id 拆回来源舰队（同型卡可互换，按份数贪心）。
 *  用途：掠夺第二场 —— 参战编制由 `raidBattleFleet` 从第一场幸存舰里筛出，
 *  这里把它重新挂回各防守舰队，`END_BATTLE` 才能精确扣。 */
export function splitByFleet(fleets: readonly BattleFleet[], cardIds: readonly ShipCardId[]): BattleFleetContribution[] {
  const remaining = fleets.map((f) => {
    const counts = new Map<ShipCardId, number>();
    for (const id of f.shipIds) counts.set(id, (counts.get(id) || 0) + 1);
    return counts;
  });
  const out: BattleFleetContribution[] = fleets.map((f) => ({ fleetId: f.id, cardIds: [] as ShipCardId[] }));
  for (const id of cardIds) {
    const at = remaining.findIndex((m) => (m.get(id) || 0) > 0);
    if (at < 0) continue;                 // 卡已不属于任何舰队（不该发生）→ 不进归属表
    const left = remaining[at].get(id) || 0;
    remaining[at].set(id, left - 1);
    out[at].cardIds.push(id);
  }
  return out.filter((c) => c.cardIds.length > 0);
}

/** 殖民地防守战（掠夺）的部署池来源分解：顺序 = 舰队顺序 → 队内顺序（与 `raidDefensePool` 逐项一致） */
export function defenseContributions(state: GameState): BattleFleetContribution[] {
  return state.fleets
    .filter((f) => f.defending)
    .map((f) => ({ fleetId: f.id, cardIds: f.shipIds.slice() }));
}

// ---------------- 完工投递 / 补给推进 ----------------

/** 补给相关的事件（在 `turn` 上补 `turn` 后并入 eventLog；id 由调用方或不生成） */
export interface ReplenishEvent {
  event: string;
  detail: string;
}

function shipNames(cardIds: readonly ShipCardId[]): string {
  return cardIds.map((id) => getCardDef(id)?.name || id).join('、');
}

/** 把一批战舰**交到某支舰队手里**（完工投递 / 补给到货共用的唯一实现）。
 *  · 舰队已不存在 → 全部退回卡库 + 事件；
 *  · 编制满了 → 能塞的塞进去、塞不下的退回卡库 + 事件；
 *  · 否则全部入队 + 事件。 */
function deliverCards(
  state: GameState,
  fleetId: string,
  cardIds: readonly ShipCardId[],
): { state: GameState; events: ReplenishEvent[] } {
  if (cardIds.length === 0) return { state, events: [] };
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) {
    return {
      state: { ...state, cardLibrary: [...state.cardLibrary, ...cardIds] },
      events: [{ event: '补给退回', detail: `目标舰队已不存在：${cardIds.length} 艘补给退回卡库` }],
    };
  }
  const room = Math.max(0, BATTLE_TUNING.fleetSize - fleet.shipIds.length);
  const taken = cardIds.slice(0, room);
  const returned = cardIds.slice(room);
  const events: ReplenishEvent[] = [];
  const fleets = taken.length > 0
    ? state.fleets.map((f) => (f.id === fleetId ? { ...f, shipIds: [...f.shipIds, ...taken] } : f))
    : state.fleets;
  const cardLibrary = returned.length > 0 ? [...state.cardLibrary, ...returned] : state.cardLibrary;
  if (taken.length > 0) {
    events.push({ event: '补给到达', detail: `「${fleet.name}」补充 ${taken.length} 艘：${shipNames(taken)}` });
  }
  if (returned.length > 0) {
    events.push({
      event: '补给退回',
      detail: `「${fleet.name}」已编满 ${BATTLE_TUNING.fleetSize} 艘：${returned.length} 艘退回卡库`,
    });
  }
  return { state: { ...state, fleets, cardLibrary }, events };
}

/** 殖民地 → 矿点的运输回合数（真实星图距离，下限 1；与出征/跃迁同源 `getGalaxyTurns`） */
function miningTravelTurns(state: GameState, nodeId: string): number {
  const from = colonyNodeId(state);
  if (!from) return 1;
  const turns = getGalaxyTurns(from, nodeId, getBlockedNodeIds(state.factionReputation));
  return turns === null ? 1 : Math.max(1, turns);
}

/**
 * 补单完工的**投递**（`useTurn` 在 `advanceQueue` 的 `completed` 里逐项调用）：
 *   ① 舰队既不在出征 / 矿点任务、也没在跃迁 → **立即**入队（满了退卡库 + 事件）；
 *   ② 舰队在矿点**驻守** → 进 `reinforcements`，`waiting:'travel'`，
 *      `turnsRemaining = getGalaxyTurns(殖民地节点, 矿点节点)`（真实距离、下限 1）；
 *   ③ 舰队在**跃迁中**（出征 / 占点在途 / 清剿在途）→ `waiting:'hold'`，`turnsRemaining: 0`。
 * 普通订单（无 `replenishFor`）不经过本函数：调用方直接把 cardId 写进卡库。
 */
export function deliverCompletedBuild(
  state: GameState,
  item: BuildQueueItem,
): { state: GameState; events: ReplenishEvent[] } {
  const fleetId = item.replenishFor;
  if (!fleetId) {
    return { state: { ...state, cardLibrary: [...state.cardLibrary, item.cardId] }, events: [] };
  }
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return deliverCards(state, fleetId, [item.cardId]);

  const assignment = findMiningAssignment(state, fleetId);
  const onExpedition = isFleetOnExpedition(state, fleetId);
  const inTransit = onExpedition || (!!assignment && (assignment.kind === 'deploy' || assignment.kind === 'rescue'));

  if (assignment && assignment.kind === 'garrison') {
    const turns = miningTravelTurns(state, assignment.nodeId);
    const entry: Reinforcement = {
      id: createUid('reinforce'),
      fleetId,
      cardIds: [item.cardId],
      turnsRemaining: turns,
      waiting: 'travel',
    };
    return {
      state: { ...state, reinforcements: [...state.reinforcements, entry] },
      events: [{
        event: '补给出发',
        detail: `「${fleet.name}」的补给从殖民地出发：${shipNames([item.cardId])}，${turns} 回合后送达矿点`,
      }],
    };
  }
  if (inTransit) {
    const entry: Reinforcement = {
      id: createUid('reinforce'),
      fleetId,
      cardIds: [item.cardId],
      turnsRemaining: 0,
      waiting: 'hold',
    };
    return {
      state: { ...state, reinforcements: [...state.reinforcements, entry] },
      events: [{
        event: '补给待命',
        detail: `「${fleet.name}」正在跃迁途中：${shipNames([item.cardId])} 留在港内待命，舰队停下后自动入队`,
      }],
    };
  }
  return deliverCards(state, fleetId, [item.cardId]);
}

/**
 * 每回合推进在途补给（reducer 的 **TICK_REINFORCEMENTS** 只转发本函数）：
 *   · `travel`：`turnsRemaining - 1`；到 0 时**重新判定舰队状态** ——
 *     舰队已删 → 退卡库 + 事件；满编 → 退卡库 + 事件；仍在跃迁 → 转 `hold`；否则入队。
 *   · `hold`：舰队**不再跃迁**（不在出征、矿区也不是 deploy/rescue）→ 立即入队；否则继续等。
 * 没有在途补给时原样返回同一个对象（不制造无意义的重渲染）。
 */
export function tickReinforcements(state: GameState): GameState {
  if (state.reinforcements.length === 0) return state;
  let current = state;
  const keep: Reinforcement[] = [];
  const events: ReplenishEvent[] = [];

  for (const r of state.reinforcements) {
    const fleet = current.fleets.find((f) => f.id === r.fleetId);
    if (!fleet) {
      // 舰队已删：整条补给退回卡库（deliverCards 的 missing 分支负责 + 事件）
      const res = deliverCards(current, r.fleetId, r.cardIds);
      current = res.state;
      events.push(...res.events);
      continue;
    }
    const assignment = findMiningAssignment(current, r.fleetId);
    const inTransit = isFleetOnExpedition(current, r.fleetId)
      || (!!assignment && (assignment.kind === 'deploy' || assignment.kind === 'rescue'));

    if (r.waiting === 'travel') {
      const turnsRemaining = r.turnsRemaining - 1;
      if (turnsRemaining > 0) {
        keep.push({ ...r, turnsRemaining });
        continue;
      }
      if (inTransit) {
        // 运输到了但舰队又上路了 → 转"待命"，等它停下再入队
        keep.push({ ...r, waiting: 'hold', turnsRemaining: 0 });
        continue;
      }
      const res = deliverCards(current, r.fleetId, r.cardIds);
      current = res.state;
      events.push(...res.events);
      continue;
    }

    // waiting === 'hold'：舰队不跃迁的那一回合直接入队
    if (inTransit) {
      keep.push(r);
      continue;
    }
    const res = deliverCards(current, r.fleetId, r.cardIds);
    current = res.state;
    events.push(...res.events);
  }

  return {
    ...current,
    reinforcements: keep,
    eventLog: events.length > 0
      ? [
          ...events.map((e) => ({ turn: state.turn, event: e.event, detail: e.detail })),
          ...current.eventLog,
        ].slice(0, EVENT_LOG_LIMIT)
      : current.eventLog,
  };
}

/** 取消 / 拆坞作废补单项：把**原损失提醒**退回该队 `lostShips`（舰队还在才退；不在就没地方退）。
 *  ⚠ 调用方必须传 `item.replenishFrom ?? item.cardId`（旧订单没有 replenishFrom 才回退 cardId）；
 *    不能传玩家自选的 `item.cardId` —— 否则会把「选择补的舰」冒名成原战损提醒。
 *  返回新数组；没命中目标舰队时原样返回同一个数组（避免无意义的新引用）。 */
export function restoreLostShips(
  fleets: BattleFleet[],
  fleetId: string,
  cardIds: readonly ShipCardId[],
): BattleFleet[] {
  if (cardIds.length === 0) return fleets;
  let hit = false;
  const out = fleets.map((f) => {
    if (f.id !== fleetId) return f;
    hit = true;
    return { ...f, lostShips: [...(f.lostShips || []), ...cardIds] };
  });
  return hit ? out : fleets;
}

/** 机库里每支舰队那一行灰字（有才显示，空串 = 不渲染）：
 *  `战损 3 艘待补位 · 补给建造中 1 艘（最快还需 2 回合） · 补充排队中 1 艘 ·
 *   造好后还需跃迁 3 回合运往矿点 · 补给在途 2 回合 · 补给待命（等舰队停下）`。
 *  ⚠ 补单队列必须计入：`REPLENISH_FLEET` 一入队就把卡从 `lostShips` 移走，若不看
 *    `buildQueue.replenishFor === fleetId`，从点下补充到造好前整行会空着（玩家以为没发生）。
 *  ⚠ `turnsLeft` 只对 `active` 项有意义：排队项只说「补充排队中」，不假装已开工。 */
export function fleetReplenishNote(state: GameState, fleetId: string): string {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return '';
  const parts: string[] = [];
  const lost = (fleet.lostShips || []).length;
  if (lost > 0) parts.push(`战损 ${lost} 艘待补位`);
  const queuedForFleet = state.buildQueue.filter((item) => item.replenishFor === fleetId);
  const building = queuedForFleet.filter((item) => item.active);
  const waiting = queuedForFleet.filter((item) => !item.active);
  if (building.length > 0) {
    const fastest = Math.min(...building.map((item) => Math.max(1, item.turnsLeft)));
    parts.push(`补给建造中 ${building.length} 艘（最快还需 ${fastest} 回合）`);
  }
  if (waiting.length > 0) parts.push(`补充排队中 ${waiting.length} 艘`);
  if (queuedForFleet.length > 0) {
    // 造好后的去向与 deliverCompletedBuild 同源：驻守矿点 → travel（真实跃迁回合），其余在此不预告。
    const assignment = findMiningAssignment(state, fleetId);
    if (assignment && assignment.kind === 'garrison') {
      parts.push(`造好后还需跃迁 ${miningTravelTurns(state, assignment.nodeId)} 回合运往矿点`);
    }
  }
  const mine = state.reinforcements.filter((r) => r.fleetId === fleetId);
  const travelling = mine.filter((r) => r.waiting === 'travel');
  const holding = mine.filter((r) => r.waiting === 'hold');
  if (travelling.length > 0) {
    const turns = Math.min(...travelling.map((r) => Math.max(1, r.turnsRemaining)));
    parts.push(`补给在途 ${turns} 回合`);
  }
  if (holding.length > 0) parts.push('补给待命（等舰队停下）');
  return parts.join(' · ');
}
