// ============================================================================
// 舰队战损补充（存档 v11）—— 纯函数层
//   · `replenishPlan`：**下单预检**。UI 的「补充」按钮可用性、reducer 的 REPLENISH_FLEET
//     守卫**都只读它**（同 AGENTS 第三节：同一判定只许存在一份）。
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
import type { BattleFleet, BattleFleetContribution, ShipCardDef, ShipCardId } from '@/types/battle';
import type { StarIndustryState, StarItemCost, StarRecipeId } from '@/types/starTech';
import type { BuildQueueItem } from './shipyard';
import { BATTLE_TUNING } from '@/data/battle/tuning';
import { EVENT_LOG_LIMIT } from '@/data/gameData';
import { createUid } from '@/lib/id';
import { getCardDef } from './cardIndex';
import { isFleetOnExpedition } from './hangar';
import {
  buildCost,
  dockLevel,
  isBuildableCard,
  lockGate,
} from './shipyard';
import { findMiningAssignment } from '@/lib/mining/miningTurn';
import { colonyNodeId } from './expedition';
import { getGalaxyTurns } from '@/lib/galaxy/graph';
import { getBlockedNodeIds } from '@/lib/galaxy/access';
import { firstMissing, flattenCost, payCost } from '@/lib/turn/resourceCost';
import { deductStarItems, firstMissingStarItems } from '@/lib/starTech/inventory';

// ---------------- 下单预检 ----------------

/** 被跳过的一张战损 + 原因（中文，UI 直接渲染） */
export interface ReplenishSkip {
  cardId: ShipCardId;
  reason: string;
}

/** 一次补充的实付成本（= 已入队那几张的造价之和；UI 可拿去显示） */
export interface ReplenishCost {
  gold: number;
  alloy: number;
  materials: Record<string, number>;
  /** 星工实物（M/SP，固定整件；已入队那几张的聚合） */
  starItems: StarItemCost;
}

/**
 * 「补充」按钮 / REPLENISH_FLEET 的唯一判定结果。
 *  `ok: false` = 一条都不能补（原因写在 `reason`）；`ok: true` = 至少有一张能补，
 *  补不了的逐张列在 `skipped`（用户 2026-12 裁定：**尽力补**，不是整单拒绝）。
 */
export type ReplenishPlan =
  | { ok: true; enqueue: ShipCardId[]; skipped: ReplenishSkip[]; cost: ReplenishCost }
  | { ok: false; reason: string };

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

/** 该队"在途补给"艘数（队列里给它的补单项 + 已造好还没交到手里的 `reinforcements`）。
 *  容量判定要**一起扣掉**这两类，否则连续两次补充会把舰队塞过 30 艘。 */
function inflightReplenishCount(state: GameState, fleetId: string): number {
  let n = 0;
  for (const item of state.buildQueue) if (item.replenishFor === fleetId) n++;
  for (const r of state.reinforcements) if (r.fleetId === fleetId) n += r.cardIds.length;
  return n;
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

/**
 * 舰队战损补充的**下单预检**（纯函数、不扣任何东西）。
 *
 * 拒绝（`ok:false` + 中文原因）：没有战损 / 正在开战 / 出征航路上 / 矿点在途（占点·清剿）/
 *   没有殖民地或船坞（复用 `lockGate` 的原因）/ 编制已满。
 * 尽力补（`ok:true`）：逐张按 `lostShips` 顺序，能造且买得起就进 `enqueue`；
 *   缴获的敌方战舰、未解锁（船坞等级/科技/入驻）、资源不足 → 逐个进 `skipped` 并给原因。
 *   全部被跳过时退回 `ok:false`（原因 = 首条跳过原因）。
 * 容量：`enqueue` 夹到 `30 − 现有 shipIds − 在途补给`（上限唯一真值 = BATTLE_TUNING.fleetSize）。
 */
export function replenishPlan(state: GameState, fleetId: string): ReplenishPlan {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return { ok: false, reason: '找不到这支队（可能已被删除）' };
  const lost = fleet.lostShips || [];
  if (lost.length === 0) return { ok: false, reason: '这支队没有战损' };
  if (isFleetFighting(state, fleetId)) return { ok: false, reason: '正在开战，打完才能补充' };
  if (isFleetOnExpedition(state, fleetId)) return { ok: false, reason: '出征航路上不能补充' };
  const assignment = findMiningAssignment(state, fleetId);
  if (assignment && assignment.kind === 'deploy') return { ok: false, reason: '正在前往矿点，抵达后才能补充' };
  if (assignment && assignment.kind === 'rescue') return { ok: false, reason: '正在清剿航路上，抵达后才能补充' };

  const ship = state.ships[0];
  if (!ship) return { ok: false, reason: '没有母舰，无法补充' };
  const colony = ship.colony;

  // 船坞门：只对"可建造"的战损卡要求船坞（缴获的敌舰不需要船坞，走逐张跳过）。
  // 原因复用 lockGate（唯一真值）——没殖民地 / 没船坞/等级/科技都在它那里有中文话术。
  const buildableLost: ShipCardDef[] = [];
  for (const id of lost) {
    const card = getCardDef(id);
    if (card && isBuildableCard(card)) buildableLost.push(card);
  }
  if (buildableLost.length > 0 && dockLevel(state) === 0) {
    const gate = lockGate(state, buildableLost[0].id);
    return { ok: false, reason: gate.reason || '还没有船坞，无法补充战损' };
  }

  // 容量：30 − 现有 − 在途（队列补单 + 已造好未交付）
  const capacity = Math.max(
    0,
    BATTLE_TUNING.fleetSize - fleet.shipIds.length - inflightReplenishCount(state, fleetId),
  );
  if (capacity === 0) return { ok: false, reason: '这支队满编了，先拆一艘再补' };

  const enqueue: ShipCardId[] = [];
  const skipped: ReplenishSkip[] = [];
  const cost: ReplenishCost = { gold: 0, alloy: 0, materials: {}, starItems: {} };
  // 资源"预算"投影：已排进去的那几艘先从预算是扣掉，后面的卡才不会被重复算成买得起。
  // 用的是 resourceCost 的现有扣减/校验（不在本文件另写一份扣费）。
  const projected = { ...ship, materials: { ...(ship.materials || {}) } };
  // 星工实物预算投影：deductStarItems 是纯函数（返回新对象），不改 state.starIndustry。
  // 已排进去的星工件先扣掉，后面同型船才不会重复把同一件制品算成两艘都买得起。
  let projectedStar: StarIndustryState = state.starIndustry;

  for (const cardId of lost) {
    if (enqueue.length >= capacity) break;   // 剩下的留在 lostShips 里，下次再补
    const card = getCardDef(cardId);
    if (!card) { skipped.push({ cardId, reason: '数据里找不到这张卡' }); continue; }
    if (!isBuildableCard(card)) {
      skipped.push({ cardId, reason: '这是缴获的敌方战舰，无法建造' });
      continue;
    }
    const gate = lockGate(state, cardId);
    if (!gate.unlocked) {
      skipped.push({ cardId, reason: '需要更高等级船坞或相应科技' });
      continue;
    }
    if (!gate.staffed) {
      // 船坞建了但没人入驻：原因复用 dockStaffGate（「一级船坞还没有入驻人口（需要 2 人）…」）
      skipped.push({ cardId, reason: gate.staffReason || '船坞没有入驻人口，无法开工' });
      continue;
    }
    const itemCost = buildCost(cardId, colony);
    const missing = firstMissing(projected, undefined, flattenCost(itemCost));
    if (missing) {
      skipped.push({ cardId, reason: missing });
      continue;
    }
    const missingStar = firstMissingStarItems(projectedStar, itemCost.starItems);
    if (missingStar) {
      skipped.push({ cardId, reason: missingStar });
      continue;
    }
    payCost(projected, undefined, flattenCost(itemCost));
    projectedStar = deductStarItems(projectedStar, itemCost.starItems);
    enqueue.push(cardId);
    addCost(cost, itemCost);
  }

  if (enqueue.length === 0) {
    return { ok: false, reason: skipped.length > 0 ? skipped[0].reason : '这支队没有可补充的战舰' };
  }
  return { ok: true, enqueue, skipped, cost };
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

/** 取消 / 拆坞作废补单项：把这张卡**退回该队 `lostShips`**（舰队还在才退；不在就没地方退）。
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
 *  `战损 3 艘待补充 · 补给建造中 1 艘（最快还需 2 回合） · 补充排队中 1 艘 ·
 *   造好后还需跃迁 3 回合运往矿点 · 补给在途 2 回合 · 补给待命（等舰队停下）`。
 *  ⚠ 补单队列必须计入：`REPLENISH_FLEET` 一入队就把卡从 `lostShips` 移走，若不看
 *    `buildQueue.replenishFor === fleetId`，从点下补充到造好前整行会空着（玩家以为没发生）。
 *  ⚠ `turnsLeft` 只对 `active` 项有意义：排队项只说「补充排队中」，不假装已开工。 */
export function fleetReplenishNote(state: GameState, fleetId: string): string {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return '';
  const parts: string[] = [];
  const lost = (fleet.lostShips || []).length;
  if (lost > 0) parts.push(`战损 ${lost} 艘待补充`);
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
