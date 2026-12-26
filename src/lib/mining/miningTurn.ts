/** 星产与开采 · 回合推进与状态迁移（M1 纯函数层）
 *
 * 口径唯一真值：`docs/04-星产与开采.md` §十六（方案甲 · 库存上限模型）
 *   · 每回合产矿 → 库存到上限则**暂停产出**（不是"枯竭"状态）；
 *   · 矿区劫掠：**全局每回合 8%**，命中后随机挑一个**可被劫掠**的矿点；
 *   · 有守军 → 自动防守战（交给 reducer 开战）；无守军 → **宽限 2 回合**，归零 → 停产；
 *   · 清剿 = 紧急虫洞（**固定 1 回合**，不受距离与任何减免影响）；同矿点冷却 10 回合；
 *     到点后若本回合战斗位被占用，`rescueFleetId + rescueTurnsLeft=0` 保留为**可重试待战态**，
 *     之后每次 TICK 都会再次请求开战，直到 `END_BATTLE → resolveRescue` 结算清掉清剿占位；
 *   · 清剿胜利（停产 / 宽限同一口径）：清剿舰队**自动驻守**，矿点立即恢复 `normal`，不用重新部署；
 *     清剿失败：维持停产 / 宽限并清掉清剿占位，不自动驻守。`raidersCleared` 仅作旧存档 legacy 兼容。
 *
 * ⚠ 本文件**不依赖 React / DOM**，也不吃全局随机 —— 随机源由调用方以 `rng` 注入（脚本可钉死）。
 * ⚠ 文案（事件 text）**只在本文件产出**，UI 与 reducer 不许自己拼。
 */

import type { MiningSite, MiningState, PlanetGoodId, MiningSiteState } from '@/types/mining';
import type { GameState } from '@/types/game';
import {
  ALL_PLANET_GOOD_IDS,
  PLANET_GOOD_BY_NODE,
  createEmptyPlanetGoods,
  getPlanetGood,
  getPlanetGoodName,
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
    const stateText = typeof s.state === 'string' ? s.state : '';
    const state: MiningSiteState =
      stateText === 'normal' || stateText === 'halted' || stateText === 'deploying' ? stateText : 'unclaimed';
    // 兼容**旧版数据形状**：早期草案把舰队占用位写成 `site.fleets = { deployId, garrisonId }`。
    // 只读一次兼容、统一搬进当前的扁平字段（否则读档后占用位丢失 → 同一支舰队能反复占点 / 去打防守标签）。
    const legacy = (s.fleets && typeof s.fleets === 'object' ? s.fleets : {}) as Record<string, unknown>;
    const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
    const deployFleetId = str(s.deployFleetId) ?? str(legacy.deployId);
    const garrisonFleetId = str(s.garrisonFleetId) ?? str(legacy.garrisonId);
    const rescueFleetId = str(s.rescueFleetId) ?? str(legacy.rescueId);

    let site: MiningSite = {
      state,
      source: s.source === 'colony' || s.source === 'claimed' ? s.source : state === 'unclaimed' ? null : 'claimed',
      deployTurnsLeft: state === 'deploying' ? num(s.deployTurnsLeft) : 0,
      deployFleetId,
      garrisonFleetId,
      graceTurns: num(s.graceTurns),
      raidersCleared: s.raidersCleared === true,
      rescueTurnsLeft: num(s.rescueTurnsLeft),
      rescueFleetId,
      rescueCooldownUntil: num(s.rescueCooldownUntil),
    };

    // 读档自愈（旧版数据）：
    // ① 「在途但舰队不可考」的幽灵在途 → 直接算已占有（否则守卫查不到占用者：同一支舰队能反复占点）
    // ② 「在途但倒计时已归零」→ 直接算抵达（舰队转为驻守）
    // ③ 旧版抵达后不清 `deployFleetId`（会让人误以为"舰队还在航路上"）→ 转为驻守并清空在途位
    if (site.state === 'deploying') {
      if (site.deployTurnsLeft <= 0 || !site.deployFleetId) {
        site = {
          ...site,
          state: 'normal',
          deployTurnsLeft: 0,
          garrisonFleetId: site.garrisonFleetId ?? site.deployFleetId ?? null,
          deployFleetId: null,
        };
      }
    } else if (site.deployFleetId) {
      site = {
        ...site,
        garrisonFleetId: site.garrisonFleetId ?? site.deployFleetId,
        deployFleetId: null,
      };
    }
    sites[def.nodeId] = site;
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

// ---------------- 星产成本（科技研发 / 建筑造价共用，唯一真值） ----------------

/** 星产成本缺什么（与 `lib/turn/resourceCost.firstMissing` 同款中文措辞；`null` = 够）
 *  星产不属于 `ship.materials`（§12.2 D7），故单独一份判据；数量唯一真值 = `mining.goods`。 */
export function firstMissingGoods(
  goods: Record<string, number>,
  cost: Partial<Record<PlanetGoodId, number>> | undefined,
): string | null {
  for (const [id, need] of Object.entries(cost || {})) {
    const have = goods[id] ?? 0;
    if (have < (need ?? 0)) {
      return `资源不足：${getPlanetGoodName(id)}不足（需要 ${need}）`;
    }
  }
  return null;
}

/** 扣星产成本（返回**新的** goods，不改入参） */
export function payGoods(
  goods: Record<PlanetGoodId, number>,
  cost: Partial<Record<PlanetGoodId, number>> | undefined,
): Record<PlanetGoodId, number> {
  const out = { ...goods };
  for (const [id, need] of Object.entries(cost || {})) {
    out[id as PlanetGoodId] = (out[id as PlanetGoodId] ?? 0) - (need ?? 0);
  }
  return out;
}

/** 星产成本文案（UI 唯一出口）：「寒晶×15」 */
export function formatGoodsCost(cost: Partial<Record<PlanetGoodId, number>> | undefined): string {
  return Object.entries(cost || {})
    .map(([id, n]) => `${getPlanetGoodName(id)}×${n}`)
    .join(' + ');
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
      ? { ok: true } // 旧存档 legacy（停产+已清剿）；新流程清剿胜利直接 normal，不会写这个标记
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
  // 待战态（已到点、rescueTurnsLeft=0，但清剿舰队占位还在）同样不许再派一队覆盖。
  if (site.rescueFleetId || site.rescueTurnsLeft > 0) return { ok: false, reason: '清剿舰队还在虫洞里' };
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

/** 舰队能不能派去开采（**唯一真值**：reducer 守卫与 UI 的可用性都读它）
 *
 *  规则（用户 2026-12-04 裁定；2026-12 矿点反馈修订）：
 *   ① **带防守标签的舰队不能去占点/清剿**（防守是殖民地的事，别把守家的船抽走）；
 *   ② **同一支舰队不能同时挂在两个矿点，也不能在途中被重复派出**（占点在途 / 驻守 / 清剿在途 三个槽位都算占用）；
 *   ③ 正在出征的舰队不能派；
 *   ④ `allowNodeId` = 目标矿点：**只允许该矿点自己的驻守舰队**（`kind === 'garrison'` 且同一矿点）
 *      去清剿它（它本来就在那儿 ✓）。同一矿点的 deploy / rescue 在途仍然拒绝，绝不放宽在途舰队。
 */
export function canUseFleetForMining(
  state: { fleets: { id: string; name: string; shipIds: string[]; defending: boolean }[]; expedition: { fleetId: string } | null; mining: MiningState },
  fleetId: string,
  allowNodeId?: string,
): { ok: true } | { ok: false; reason: string } {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return { ok: false, reason: '这支舰队不存在' };
  if (fleet.shipIds.length === 0) return { ok: false, reason: `${fleet.name}没有战舰` };
  if (fleet.defending) return { ok: false, reason: `${fleet.name}带着防守标签，先取消防守才能派去开采` };
  if (state.expedition && state.expedition.fleetId === fleetId) {
    return { ok: false, reason: `${fleet.name}正在出征，回不来` };
  }
  const assignment = findMiningAssignment(state, fleetId);
  if (assignment) {
    const allowedSelfGarrison = !!allowNodeId
      && assignment.nodeId === allowNodeId
      && assignment.kind === 'garrison';
    if (!allowedSelfGarrison) {
      const def = PLANET_GOOD_BY_NODE[assignment.nodeId];
      const name = def ? def.name : assignment.nodeId;
      if (assignment.kind === 'garrison') {
        return { ok: false, reason: `${fleet.name}已经在${name}矿点，一支舰队只能守一处` };
      }
      if (assignment.kind === 'deploy') {
        return { ok: false, reason: `${fleet.name}正在前往${name}矿点的航路上，抵达前不能再次派出` };
      }
      return { ok: false, reason: `${fleet.name}正在紧急虫洞跃迁清剿${name}矿点，返回前不能再次派出` };
    }
  }
  return { ok: true };
}

// ---------------- 舰队占用（战斗侧互斥的唯一真值）----------------
//
// 互斥**两个方向都要挡**（AGENTS 第九节「只挡一边等于没挡」）：
//   ① 采矿侧：带防守标签 / 出征中的舰队不能派去开采（`canUseFleetForMining`）；
//   ② 战斗侧：被开采占用的舰队不能出征 / 打防守标签 / 编成（本小节的 `findMiningAssignment`）。
// ② 的判据**只有这一份**：`lib/battle/expedition.canStartExpedition` 与
// `lib/battle/hangar.canToggleDefending / canAddShip / canRemoveShip / canDeleteFleet`
// 都调它，reducer 的守卫又调那些函数 —— 不许在任何地方再扫一遍 `mining.sites`。

/** 一支舰队被开采占用的槽位 */
export type MiningAssignmentKind = 'deploy' | 'garrison' | 'rescue';

export interface MiningAssignment {
  /** 占用它的矿点（星球节点 id） */
  nodeId: string;
  /** 占用方式：占点/重新部署在途 / 驻守 / 清剿（虫洞）在途 */
  kind: MiningAssignmentKind;
}

/**
 * 这支舰队现在被星产开采占用吗？占用 → 返回矿点与槽位；没有 → null。
 * **唯一真值**：采矿侧与战斗侧共用（交接文档 G1）。
 * 无殖民地 / 没有 mining 字段的旧形态不会进来（`state.mining` 由存档兜底保证存在）。
 */
export function findMiningAssignment(
  state: { mining: MiningState },
  fleetId: string,
): MiningAssignment | null {
  for (const [nodeId, site] of Object.entries(state.mining.sites)) {
    if (site.garrisonFleetId === fleetId) return { nodeId, kind: 'garrison' };
    if (site.deployFleetId === fleetId) return { nodeId, kind: 'deploy' };
    if (site.rescueFleetId === fleetId) return { nodeId, kind: 'rescue' };
  }
  return null;
}

/** 被开采占用时的**状态徽章**文案（机库唯一出口）：在途 ≠ 已开采，别让玩家以为舰队已经到矿点 */
export function miningAssignmentLabel(kind: MiningAssignmentKind): string {
  if (kind === 'deploy') return '前往矿点';
  if (kind === 'garrison') return '驻守矿点';
  return '清剿中';
}

/** 被开采占用时给玩家看的中文原因（**唯一出口**；战斗侧与机库都读它，UI 不许自己拼） */
export function miningAssignmentReason(a: MiningAssignment): string {
  const def = PLANET_GOOD_BY_NODE[a.nodeId];
  const name = def ? def.name : a.nodeId;
  if (a.kind === 'garrison') return `这支队正在${name}矿点驻守，先「召回驻守舰队」才能出征、出击悬赏、打防守标签或编队`;
  if (a.kind === 'deploy') return `这支队正在前往${name}矿点的航路上，抵达前不能出征、出击悬赏、打防守标签或编队`;
  return `这支队正在紧急虫洞跃迁去${name}矿点清剿，返回前不能出征、出击悬赏、打防守标签或编队`;
}

/** 该矿点是否需要“重新部署”才能恢复（**旧存档 legacy**：停产 + 已清剿；新流程清剿胜利直接 normal 并自动驻守） */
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

/**
 * 能否**召回驻守舰队**（**唯一判据**：矿点卡片的按钮可用性、reducer 守卫都调它，UI 不许自己再判）。
 * ⚠ 2026-12 用户实测：矿点正在打防守战（矿区劫掠）时**还能**「召回驻守舰队」—— 等于把正在打仗的舰队抽走 ✗。
 * 规则：**该矿点有战斗正在进行 → 不许召回**（打完这一场再说）。
 */
export function canRecallGarrison(state: GameState, nodeId: string): { ok: boolean; reason?: string } {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return { ok: false, reason: '没有这个矿点' };
  const site = state.mining.sites[def.nodeId];
  if (!site) return { ok: false, reason: '没有这个矿点' };
  if (state.battle && state.miningBattleId === def.nodeId) {
    return { ok: false, reason: '矿点正在开战，打完这一场才能召回' };
  }
  if (!site.garrisonFleetId) return { ok: false, reason: '这个矿点没有驻守舰队' };
  return { ok: true };
}

/** 能否**弃占**（与召回同一份战斗判据；另含既有的"在途不能弃占"规则） */
export function canAbandonSite(state: GameState, nodeId: string): { ok: boolean; reason?: string } {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return { ok: false, reason: '没有这个矿点' };
  const site = state.mining.sites[def.nodeId];
  if (!site) return { ok: false, reason: '没有这个矿点' };
  if (state.battle && state.miningBattleId === def.nodeId) {
    return { ok: false, reason: '矿点正在开战，打完这一场才能弃占' };
  }
  if (site.state === 'deploying') return { ok: false, reason: '占点舰队还在航路上，抵达后才能弃占' };
  return { ok: true };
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
        // 被派去清剿的若是当前驻守舰队本人：它已经跃迁离开，先腾出驻守位（否则
        // findMiningAssignment 会先命中 garrison，界面一直显示驻守而看不到清剿中）。
        garrisonFleetId: cur.garrisonFleetId === fleetId ? null : cur.garrisonFleetId,
      },
    },
  };
}

/** 清剿战斗结算：`won`（**唯一状态写入口**；用户 2026-12 新裁定覆盖旧的“停产期需重新部署”）
 *  · 胜利 → **直接恢复产出**（`normal` / `graceTurns: 0` / `raidersCleared: false` / `rescueTurnsLeft: 0`），
 *           清剿舰队**自动驻守**（`rescueFleetId` 转 `garrisonFleetId`；若有旧驻守则被新驻守取代并释放）。
 *           停产与宽限同一口径，不再进入 `raidersCleared = true` 的待重新部署态。
 *  · 失败 → 维持现状（停产/警戒不变），清掉 `rescueFleetId` / `rescueTurnsLeft`，**不自动驻守**。 */
export function resolveRescue(mining: MiningState, nodeId: string, won: boolean): MiningState {
  const def = PLANET_GOOD_BY_NODE[nodeId];
  if (!def) return mining;
  const cur = mining.sites[def.nodeId];
  if (!cur) return mining;
  if (!won) {
    return {
      ...mining,
      sites: { ...mining.sites, [def.nodeId]: { ...cur, rescueFleetId: null, rescueTurnsLeft: 0 } },
    };
  }
  return {
    ...mining,
    sites: {
      ...mining.sites,
      [def.nodeId]: {
        ...cur,
        state: 'normal',
        graceTurns: 0,
        raidersCleared: false,
        rescueTurnsLeft: 0,
        garrisonFleetId: cur.rescueFleetId ?? cur.garrisonFleetId ?? null,
        rescueFleetId: null,
      },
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

/**
 * 战斗损失写回之后，清掉指向「舰队已不存在 / 已无战舰」的驻守位。
 * 目的：避免空壳舰队继续当幽灵守军（未来劫掠会以为有守军、不走宽限，却没有任何舰能应战）。
 * ⚠ 只动 `garrisonFleetId`；占点在途 / 清剿在途由各自的结算清理。无变化时原样返回传入对象。
 */
export function pruneInvalidGarrisons(
  mining: MiningState,
  fleets: readonly { id: string; shipIds: readonly string[] }[],
): MiningState {
  let sites: Record<string, MiningSite> | null = null;
  for (const [nodeId, site] of Object.entries(mining.sites)) {
    if (!site.garrisonFleetId) continue;
    const fleet = fleets.find((f) => f.id === site.garrisonFleetId);
    if (fleet && fleet.shipIds.length > 0) continue;
    if (!sites) sites = { ...mining.sites };
    sites[nodeId] = { ...site, garrisonFleetId: null };
  }
  return sites ? { ...mining, sites } : mining;
}

// ---------------- 每回合推进 ----------------

export type MiningEventKind =
  | 'deploy_arrived'
  | 'raid_incoming'
  | 'halted'
  | 'raid_cleared'
  | 'rescue_failed'
  | 'capped'
  | 'produced'
  | 'star_halted'
  | 'star_resumed';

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
  /** 需要开打：清剿战（虫洞到点；到点未开打前每回合都会再次请求，供 reducer 在下一次空战斗位重试） */
  rescueBattles: { nodeId: string; fleetId: string }[];
  /** 星产建筑本回合的供料结果：defId → 是否供料到位。
   *  reducer 用它写回 `colony.buildings[].starved`（`!fed`），效果开关再读那一位。 */
  starBuildingFed: Record<string, boolean>;
}

/** 本回合要吃料的一座星产建筑（由 `lib/colony/starBuildings.starUpkeepTargets` 给出） */
export interface MiningUpkeepTarget {
  defId: string;
  /** 建筑显示名（事件文案用，避免 mining 层 import 建筑数据） */
  defName: string;
  goodId: PlanetGoodId;
  goodName: string;
  /** 每回合消耗 */
  perTurn: number;
  /** 上一回合是否停摆（只用来判断"刚停摆 / 刚恢复"，好写一条事件） */
  wasStarved: boolean;
}

export interface MiningTickContext {
  turn: number;
  /** 殖民地所在星球节点（null = 还没有殖民地） */
  colonyNodeId: string | null;
  /** 是否有「前哨指挥所」（B44，**生效时** → 所有星产库存上限 +20） */
  hasOutpost: boolean;
  /** 星产产出加成（荧光生物室 B42 生效时 +1；缺省 0） */
  outputBonus?: number;
  /** 本回合要吃料的星产建筑（缺省 = 没有建筑，不吃料） */
  starBuildings?: MiningUpkeepTarget[];
  /** 随机源（0~1）；缺省 `Math.random` —— 脚本可注入固定值 */
  rng?: () => number;
  /** 本回合 TICK 开始时是否已有战斗（如出征自动开战同批先占了唯一战斗位）。
   *  为 true 时跳过 ⑥ 的劫掠掷点（不消耗 raid rng、不生成注定被丢弃的 garrisonBattles）；
   *  产出 / 倒计时 / 清剿请求照常。缺省 false（旧调用兼容）。 */
  battleBusy?: boolean;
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
          // 抵达即驻守：占点舰队**留在矿点当守军**（要它回家就在矿点行点「召回」）。
          // ⚠ `deployFleetId` 必须清空：它是"在途"槽位，留着会让这支舰队一直被判定为在途
          //   （无法出征 / 打防守标签 / 编成 / 再占点，且不在矿点显示召回按钮）——见 AGENTS-附录 10.1。
          garrisonFleetId: site.garrisonFleetId ?? site.deployFleetId ?? null,
          deployFleetId: null,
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

    // ② 清剿（虫洞）在途 → 到点后变为**可重试待战**：
    //    先走倒计时；只要清剿舰队还在且倒计时已 <= 0，本回合就再次请求开战。
    //    本回合若没抢到唯一战斗位（已有出征战 / 另一场矿区战），状态保留 rescueFleetId + 0，
    //    下一回合 TICK 会再请求；多个清剿也会按每回合一场依次处理，直到 END_BATTLE 结算清掉占位。
    if (site.rescueTurnsLeft > 0) site.rescueTurnsLeft -= 1;
    if (site.rescueFleetId && site.rescueTurnsLeft <= 0) {
      rescueBattles.push({ nodeId: def.nodeId, fleetId: site.rescueFleetId });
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
        const bonus = (site.source === 'colony' ? MINING_COLONY_BONUS : 0) + (ctx.outputBonus ?? 0);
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

  // ⑤ 星产建筑每回合吃料（§15.3：**先扣星产 → 再算效果**；不足 → 本回合停摆，建筑永不拆除/降级）
  //    判定顺序固定：产出（④）→ 扣料（⑤）→ 效果（后续读取 starved 位的各处）。
  const starBuildingFed: Record<string, boolean> = {};
  for (const b of ctx.starBuildings ?? []) {
    const have = next.goods[b.goodId] ?? 0;
    if (have >= b.perTurn) {
      next = { ...next, goods: { ...next.goods, [b.goodId]: have - b.perTurn } };
      starBuildingFed[b.defId] = true;
      if (b.wasStarved) {
        events.push({
          kind: 'star_resumed',
          nodeId: '',
          goodId: b.goodId,
          text: `${b.defName}恢复运转：${b.goodName}供料到位（每回合 −${b.perTurn}）`,
        });
      }
    } else {
      starBuildingFed[b.defId] = false;
      if (!b.wasStarved) {
        events.push({
          kind: 'star_halted',
          nodeId: '',
          goodId: b.goodId,
          text: `${b.defName}停摆：${b.goodName}不足（需 ${b.perTurn}/回合，库存 ${have}）`,
        });
      }
    }
  }

  // ⑥ 矿区劫掠：全局每回合一次 8%，命中后随机挑一个"可被劫掠"的矿点。
  //    ⚠ 本次 TICK 开始时已有战斗（battleBusy）→ 整段跳过：不掷点、不消耗 raid rng、
  //    不生成会被 reducer 的 `if (!next.battle)` 丢掉的 garrisonBattles（出征自动开战优先）。
  if (!ctx.battleBusy) {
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
  }

  return { mining: next, events, deployArrived, garrisonBattles, rescueBattles, starBuildingFed };
}

/** 旧存档 legacy（停产+已清剿）→ 重新部署提示文案（唯一出口；新流程不会进入） */
export function redeployHint(def: PlanetGoodDef): string {
  return `劫掠队已被清剿，重新部署舰队才能恢复${def.name}产出`;
}

/** 停产但劫掠队仍在 → 清剿提示文案（唯一出口） */
export function clearRaidHint(def: PlanetGoodDef): string {
  return `${MINING_RAID_ENEMY_NAME}仍在${def.name}矿点，派舰队清剿（虫洞 ${MINING_RESCUE_TURNS} 回合）`;
}
