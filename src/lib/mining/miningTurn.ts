/** 星产与开采 · 回合推进与状态迁移（M1 纯函数层）
 *
 * 口径唯一真值：`docs/04-星产与开采.md` §十六（方案甲 · 库存上限模型）
 *   · 每回合产矿 → 库存到上限则**暂停产出**（不是"枯竭"状态）；
 *   · 矿区劫掠：**全局每回合 8%**，命中后随机挑一个**可被劫掠**的矿点；
 *   · 有守军 → 自动防守战（交给 reducer 开战）；无守军 → **宽限 2 回合**，归零 → 停产；
 *   · 清剿 = 紧急虫洞（**固定 1 回合**，不受距离与任何减免影响）；同矿点冷却 10 回合；
 *   · 停产期清剿成功**仍需重新部署**才恢复产出（宽限内清剿成功则直接恢复）。
 *
 * ⚠ 本文件**不依赖 React / DOM**，也不吃全局随机 —— 随机源由调用方以 `rng` 注入（脚本可钉死）。
 * ⚠ 文案（事件 text）**只在本文件产出**，UI 与 reducer 不许自己拼。
 */

import type { MiningSite, MiningState, PlanetGoodId, MiningSiteState } from '@/types/mining';
import {
  ALL_PLANET_GOOD_IDS,
  PLANET_GOOD_BY_NODE,
  createEmptyPlanetGoods,
  getPlanetGood,
  getStockCap,
  type PlanetGoodDef,
} from '@/data/planetGoods';

// ---------------- 常量（改前先出对比表，见 AGENTS §七）----------------

/** 矿区劫掠触发概率（**全局每回合**一次，命中后随机挑一个矿点） */
export const MINING_RAID_CHANCE = 0.08;
/** 无守军被袭后的宽限回合数（归零 → 停产） */
export const MINING_GRACE_TURNS = 2;
/** 占点启动金（不退款） */
export const MINING_CLAIM_GOLD = 15000;
/** 紧急虫洞：固定 1 回合抵达（不受距离/减免影响） */
export const MINING_RESCUE_TURNS = 1;
/** 虫洞冷却（同一矿点） */
export const MINING_RESCUE_COOLDOWN = 10;
/** 殖民地星球的矿点产出加成（§15.1 B4） */
export const MINING_COLONY_BONUS = 1;
/** 仓满提示的节流：每 N 回合最多一条 */
export const MINING_CAPPED_LOG_EVERY = 5;
/** 敌人显示名（唯一真值：战斗标题与事件文案都读它） */
export const MINING_RAID_ENEMY_NAME = '采矿劫掠队';

// ---------------- 构造 ----------------

/** 空矿点（未占有） */
export function createEmptySite(): MiningSite {
  return {
    state: 'unclaimed',
    source: null,
    deployTurnsLeft: 0,
    deployFleetId: null,
    garrisonFleetId: null,
    graceTurns: 0,
    raidersCleared: false,
    rescueTurnsLeft: 0,
    rescueFleetId: null,
    rescueCooldownUntil: 0,
  };
}

/** 新开局的初始状态：10 个矿点全部未占有 */
export function createInitialMiningState(): MiningState {
  const sites: Record<string, MiningSite> = {};
  for (const g of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(g);
    if (!def) continue;
    sites[def.nodeId] = createEmptySite();
  }
  return { goods: createEmptyPlanetGoods(), sites };
}

/** 读档兜底 + 逐字段补齐（唯一兜底点；`lib/save.stateFromSave` 调它） */
export function normalizeMining(raw: unknown, colonyNodeId: string | null): MiningState {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  // 库存：逐键兜底（缺键 = 0，负数/非数字 = 0）
  const goodsRaw = (d.goods && typeof d.goods === 'object' ? d.goods : {}) as Record<string, unknown>;
  const goods = {} as Record<PlanetGoodId, number>;
  for (const id of ALL_PLANET_GOOD_IDS) {
    const v = goodsRaw[id];
    goods[id] = typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  // 矿点：逐节点兜底（缺字段用空矿点填；非法状态视为未占有）
  const sitesRaw = (d.sites && typeof d.sites === 'object' ? d.sites : {}) as Record<string, unknown>;
  const sites: Record<string, MiningSite> = {};
  for (const g of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(g);
    if (!def) continue;
    const s = (sitesRaw[def.nodeId] ?? {}) as Record<string, unknown>;
    const empty = createEmptySite();
    const stateText = typeof s.state === 'string' ? s.state : '';
    const state: MiningSiteState =
      stateText === 'normal' || stateText === 'halted' || stateText === 'deploying' ? stateText : 'unclaimed';
    sites[def.nodeId] = {
      state,
      source: s.source === 'colony' || s.source === 'claimed' ? s.source : state === 'unclaimed' ? null : 'claimed',
      deployTurnsLeft: num(s.deployTurnsLeft),
      deployFleetId: typeof s.deployFleetId === 'string' ? s.deployFleetId : null,
      garrisonFleetId: typeof s.garrisonFleetId === 'string' ? s.garrisonFleetId : null,
      graceTurns: num(s.graceTurns),
      raidersCleared: s.raidersCleared === true,
      rescueTurnsLeft: num(s.rescueTurnsLeft),
      rescueFleetId: typeof s.rescueFleetId === 'string' ? s.rescueFleetId : null,
      rescueCooldownUntil: num(s.rescueCooldownUntil),
    };
  }
  return refreshColonySite({ goods, sites }, colonyNodeId);
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** 殖民地所在星球的矿点：**自动占有、自动产出**（不需要也不允许占点 / 不占舰队 / 不被矿区劫掠）
 *  殖民地建立后调用一次即可（也在 `normalizeMining` 里调用，读档自愈）。 */
export function refreshColonySite(mining: MiningState, colonyNodeId: string | null): MiningState {
  if (!colonyNodeId) return mining;
  const def = PLANET_GOOD_BY_NODE[colonyNodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId] ?? createEmptySite();
  if (cur.source === 'colony' && cur.state === 'normal') return mining;
  return {
    ...mining,
    sites: {
      ...mining.sites,
      [def.nodeId]: {
        ...createEmptySite(),
        state: 'normal',
        source: 'colony',
      },
    },
  };
}

// ---------------- 查询（UI 与守卫共用，勿在别处重算）----------------

/** 该矿点是否因库存满而暂停产出（上限唯一真值 = `data/planetGoods.getStockCap`） */
export function isSiteCapped(mining: MiningState, def: PlanetGoodDef, hasOutpost: boolean): boolean {
  return (mining.goods[def.id] ?? 0) >= getStockCap(def, hasOutpost);
}

/** 能不能派舰队占点（返回中文原因便于 UI 直接渲染） */
export function canStartDeploy(
  mining: MiningState,
  nodeId: string,
  colonyNodeId: string | null,
): { ok: true } | { ok: false; reason: string } {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return { ok: false, reason: '这不是可开采的星球' };
  if (def.nodeId === colonyNodeId) return { ok: false, reason: '殖民地所在星球自动产出，不需要占点' };
  const site = mining.sites[def.nodeId] ?? createEmptySite();
  if (site.state === 'unclaimed') return { ok: true };
  if (site.state === 'deploying') return { ok: false, reason: '舰队仍在航，还没有抵达' };
  if (site.state === 'halted') {
    return site.raidersCleared
      ? { ok: true } // 已清剿 → 重新部署就能恢复产出（文档 §2.3 ⑤）
      : { ok: false, reason: '矿点已停产，需要先清剿劫掠队' };
  }
  return { ok: false, reason: '这个矿点已经占有' };
}

/** 能不能派舰队清剿（虫洞） */
export function canStartRescue(
  mining: MiningState,
  nodeId: string,
  turn: number,
): { ok: true } | { ok: false; reason: string } {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return { ok: false, reason: '这不是可开采的星球' };
  const site = mining.sites[def.nodeId] ?? createEmptySite();
  if (site.source === 'colony') return { ok: false, reason: '殖民地所在星球不会被矿区劫掠' };
  if (site.rescueTurnsLeft > 0) return { ok: false, reason: '清剿舰队还在虫洞里' };
  if (site.rescueCooldownUntil > turn) {
    return { ok: false, reason: `虫洞冷却中，还要 ${site.rescueCooldownUntil - turn} 回合` };
  }
  if (site.state === 'halted') {
    return site.raidersCleared
      ? { ok: false, reason: '劫掠队已被清剿，重新部署舰队就能恢复产出' }
      : { ok: true };
  }
  if (site.graceTurns > 0) return { ok: true };
  return { ok: false, reason: '这个矿点没有遭到劫掠' };
}

/** 该矿点是否需要“重新部署”才能恢复（停产 + 已清剿） */
export function needsRedeploy(site: MiningSite): boolean {
  return site.state === 'halted' && site.raidersCleared;
}

// ---------------- 状态迁移（reducer 调用；纯函数）----------------

/** 开始占点 / 重新部署（`turns` = 真实跃迁回合数，由调用方用 getGalaxyTurns 算） */
export function startDeploy(mining: MiningState, nodeId: string, fleetId: string, turns: number): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId] ?? createEmptySite();
  return {
    ...mining,
    sites: {
      ...mining.sites,
      [def.nodeId]: {
        ...cur,
        state: 'deploying',
        source: cur.source ?? 'claimed',
        deployTurnsLeft: Math.max(1, turns),
        deployFleetId: fleetId,
      },
    },
  };
}

/** 召回驻守舰队（**矿点继续产**，只是没人自动防守） */
export function recallGarrison(mining: MiningState, nodeId: string): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId];
  if (!cur) return mining;
  return { ...mining, sites: { ...mining.sites, [def.nodeId]: { ...cur, garrisonFleetId: null } } };
}

/** 主动弃占（不退款；库存不动；矿点回到未占有） */
export function abandonSite(mining: MiningState, nodeId: string): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  return { ...mining, sites: { ...mining.sites, [def.nodeId]: createEmptySite() } };
}

/** 开始清剿（虫洞 1 回合；冷却从此刻起算） */
export function startRescue(mining: MiningState, nodeId: string, fleetId: string, turn: number): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId] ?? createEmptySite();
  return {
    ...mining,
    sites: {
      ...mining.sites,
      [def.nodeId]: {
        ...cur,
        rescueTurnsLeft: MINING_RESCUE_TURNS,
        rescueCooldownUntil: turn + MINING_RESCUE_COOLDOWN,
        rescueFleetId: fleetId,
      },
    },
  };
}

/** 清剿战斗结算：`won`
 *  · 宽限期内打赢 → **直接恢复**（`normal`）
 *  · 停产期打赢   → 只把劫掠队赶走（`raidersCleared = true`），**仍需重新部署**
 *  · 打输         → 维持现状（停产/警戒不变） */
export function resolveRescue(mining: MiningState, nodeId: string, won: boolean): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId];
  if (!cur) return mining;
  if (!won) {
    return { ...mining, sites: { ...mining.sites, [def.nodeId]: { ...cur, rescueFleetId: null } } };
  }
  if (cur.state === 'halted') {
    return {
      ...mining,
      sites: { ...mining.sites, [def.nodeId]: { ...cur, raidersCleared: true, rescueFleetId: null } },
    };
  }
  return {
    ...mining,
    sites: {
      ...mining.sites,
      [def.nodeId]: { ...cur, state: 'normal', graceTurns: 0, raidersCleared: false, rescueFleetId: null },
    },
  };
}

/** 矿区防守战结算（有守军时自动开打；输 → 进宽限） */
export function resolveGarrisonBattle(mining: MiningState, nodeId: string, won: boolean): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId];
  if (!cur) return mining;
  if (won) {
    return { ...mining, sites: { ...mining.sites, [def.nodeId]: { ...cur, graceTurns: 0 } } };
  }
  return {
    ...mining,
    sites: { ...mining.sites, [def.nodeId]: { ...cur, graceTurns: MINING_GRACE_TURNS } },
  };
}

// ---------------- 每回合推进 ----------------

export type MiningEventKind =
  | 'deploy_arrived'
  | 'raid_incoming'
  | 'halted'
  | 'raid_cleared'
  | 'rescue_failed'
  | 'capped'
  | 'produced';

export interface MiningEvent {
  kind: MiningEventKind;
  nodeId: string;
  goodId: PlanetGoodId;
  text: string;
}

export interface MiningTickResult {
  mining: MiningState;
  events: MiningEvent[];
  /** 抵达的矿点（占点完成） */
  deployArrived: string[];
  /** 需要开打：矿区防守战（有守军，自动） */
  garrisonBattles: { nodeId: string; fleetId: string }[];
  /** 需要开打：清剿战（虫洞抵达） */
  rescueBattles: { nodeId: string; fleetId: string }[];
}

export interface MiningTickContext {
  turn: number;
  /** 殖民地所在星球节点（null = 还没有殖民地） */
  colonyNodeId: string | null;
  /** 是否有「前哨指挥所」（M2 才可能为 true） */
  hasOutpost: boolean;
  /** 随机源（0~1）；缺省 `Math.random` —— 脚本可注入固定值 */
  rng?: () => number;
}

/** 每回合推进（顺序固定：占点在途 → 清剿在途 → 宽限 → 产出 → 劫掠掷点）*/
export function processMiningTurn(mining: MiningState, ctx: MiningTickContext): MiningTickResult {
  const rng = ctx.rng ?? Math.random;
  const events: MiningEvent[] = [];
  const deployArrived: string[] = [];
  const garrisonBattles: { nodeId: string; fleetId: string }[] = [];
  const rescueBattles: { nodeId: string; fleetId: string }[] = [];

  // 殖民地星球自动占有（可能在殖民地刚建立的那一回合）
  let next = refreshColonySite(mining, ctx.colonyNodeId);

  const sites: Record<string, MiningSite> = { ...next.sites };

  for (const goodId of ALL_PLANET_GOOD_IDS) {
    const def = getPlanetGood(goodId);
    if (!def) continue;
    const cur = sites[def.nodeId];
    if (!cur) continue;
    let site: MiningSite = { ...cur };

    // ① 占点 / 重新部署在途
    if (site.state === 'deploying' && site.deployTurnsLeft > 0) {
      site.deployTurnsLeft -= 1;
      if (site.deployTurnsLeft <= 0) {
        site = {
          ...site,
          state: 'normal',
          deployTurnsLeft: 0,
          raidersCleared: false,
          graceTurns: 0,
        };
        deployArrived.push(def.nodeId);
        events.push({
          kind: 'deploy_arrived',
          nodeId: def.nodeId,
          goodId: def.id,
          text: `已占有${def.name}矿点，开始产出`,
        });
      }
    }

    // ② 清剿（虫洞）在途
    if (site.rescueTurnsLeft > 0) {
      site.rescueTurnsLeft -= 1;
      if (site.rescueTurnsLeft <= 0) {
        const fleetId = site.rescueFleetId;
        if (fleetId) rescueBattles.push({ nodeId: def.nodeId, fleetId });
      }
    }

    // ③ 宽限递减 → 停产
    if (site.graceTurns > 0) {
      site.graceTurns -= 1;
      if (site.graceTurns <= 0) {
        site = { ...site, state: 'halted', graceTurns: 0, raidersCleared: false };
        events.push({
          kind: 'halted',
          nodeId: def.nodeId,
          goodId: def.id,
          text: `${def.name}矿点停产：${MINING_RAID_ENEMY_NAME}占住了矿口`,
        });
      }
    }

    // ④ 产出（`normal` 才产；库存满则暂停）
    if (site.state === 'normal') {
      const cap = getStockCap(def, ctx.hasOutpost);
      const have = next.goods[def.id] ?? 0;
      if (have >= cap) {
        if (ctx.turn % MINING_CAPPED_LOG_EVERY === 0) {
          events.push({
            kind: 'capped',
            nodeId: def.nodeId,
            goodId: def.id,
            text: `${def.name}仓满（${have}/${cap}），矿点暂停产出`,
          });
        }
      } else {
        const bonus = site.source === 'colony' ? MINING_COLONY_BONUS : 0;
        const rolled = def.outputMin + Math.floor(rng() * (def.outputMax - def.outputMin + 1));
        const amount = Math.max(1, rolled + bonus);
        const gained = Math.min(amount, cap - have);
        next = { ...next, goods: { ...next.goods, [def.id]: have + gained } };
        if (gained > 0) {
          events.push({
            kind: 'produced',
            nodeId: def.nodeId,
            goodId: def.id,
            text: `${def.name} +${gained}（${have + gained}/${cap}）`,
          });
        }
      }
    }

    sites[def.nodeId] = site;
  }

  next = { ...next, sites };

  // ⑤ 矿区劫掠：全局每回合一次 8%，命中后随机挑一个"可被劫掠"的矿点
  const targets = ALL_PLANET_GOOD_IDS
    .map((id) => getPlanetGood(id))
    .filter((def): def is PlanetGoodDef => !!def)
    .filter((def) => {
      const site = next.sites[def.nodeId];
      return !!site && site.source === 'claimed' && site.state === 'normal' && site.graceTurns === 0;
    });

  if (targets.length > 0 && rng() < MINING_RAID_CHANCE) {
    const pick = targets[Math.floor(rng() * targets.length)];
    const site = next.sites[pick.nodeId];
    if (site && site.garrisonFleetId) {
      garrisonBattles.push({ nodeId: pick.nodeId, fleetId: site.garrisonFleetId });
    } else {
      next = {
        ...next,
        sites: { ...next.sites, [pick.nodeId]: { ...site, graceTurns: MINING_GRACE_TURNS } },
      };
      events.push({
        kind: 'raid_incoming',
        nodeId: pick.nodeId,
        goodId: pick.id,
        text: `${MINING_RAID_ENEMY_NAME}接近${pick.name}矿点：宽限 ${MINING_GRACE_TURNS} 回合，逾期停产`,
      });
    }
  }

  return { mining: next, events, deployArrived, garrisonBattles, rescueBattles };
}

/** 停产矿点已清剿 → 重新部署提示文案（唯一出口） */
export function redeployHint(def: PlanetGoodDef): string {
  return `劫掠队已被清剿，重新部署舰队才能恢复${def.name}产出`;
}

/** 停产但劫掠队仍在 → 清剿提示文案（唯一出口） */
export function clearRaidHint(def: PlanetGoodDef): string {
  return `${MINING_RAID_ENEMY_NAME}仍在${def.name}矿点，派舰队清剿（虫洞 ${MINING_RESCUE_TURNS} 回合）`;
}
