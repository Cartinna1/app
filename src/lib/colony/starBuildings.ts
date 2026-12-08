/** 星产专属建筑（B35~B44）的**唯一真值**：每回合吃料、停摆判定、效果开关、面板文案
 *
 * 口径唯一真值：`docs/04-星产与开采.md` §15.2 / §15.3 / §16.5
 *   · 10 座建筑各吃**自己那种星产**，每回合消耗 = 该矿点产出区间的**下位中位数**
 *     （`floor((min+max)/2)`：2~4→3、3~5→4、4~6→5、2~3→2、1~2→1 —— 与 §15.2 表逐格一致）；
 *   · **先扣星产、再算效果**（扣料在 `lib/mining/miningTurn.processMiningTurn` 里，顺序固定）；
 *   · 星产不足 → **本回合立即失效**（`BuildingInstance.starved = true`），**永不拆除**；
 *     补上料 → **当回合立即恢复**（战斗类效果下次战斗才生效，见 `lib/battle/engine` 的 bodyHp）；
 *   · 入驻才生效（与船坞同款：`assignedPop >= BuildingDef.minPop`）。
 *
 * ⚠ 所有"这座建筑的效果在不在"的判断都读 `isStarBuildingActive`：
 *   **已建成 + 已入驻 + 本回合供料到位**。不许在别处自己看 `active` / `assignedPop` / `starved`。
 * ⚠ 「哪种星产对应哪座建筑」的唯一真值仍是 `data/planetGoods.PLANET_GOODS[].buildingId`；
 *   本文件的 `STAR_BUILDINGS` 由它派生，**不要手写第二份映射**。
 */

import type { Colony } from '@/types/colony';
import type { PlanetGoodId } from '@/types/mining';
import {
  PLANET_GOODS,
  type PlanetGoodDef,
} from '@/data/planetGoods';
import {
  BUILDING_MAGNET_ARMOR,
  BUILDING_LUMEN_LAB,
  BUILDING_OUTPOST,
  getBuildingDef,
} from '@/data/colony/buildings';

/** 一座星产建筑的供料关系（defId ↔ 星产 ↔ 每回合消耗） */
export interface StarBuildingDef {
  /** 建筑 id（B35~B44） */
  defId: string;
  goodId: PlanetGoodId;
  goodName: string;
  /** 每回合消耗（`floor((outputMin+outputMax)/2)`，§15.2） */
  perTurn: number;
}

/** 每回合消耗的唯一算法（§15.2：取该矿点产出区间的下位中位数） */
export function starBuildingUpkeepOf(def: PlanetGoodDef): number {
  return Math.floor((def.outputMin + def.outputMax) / 2);
}

/** 10 座星产建筑（顺序 = `PLANET_GOODS` 的顺序；由数据派生，勿手写） */
export const STAR_BUILDINGS: StarBuildingDef[] = PLANET_GOODS.map((def) => ({
  defId: def.buildingId,
  goodId: def.id,
  goodName: def.name,
  perTurn: starBuildingUpkeepOf(def),
}));

export const STAR_BUILDING_BY_ID: Record<string, StarBuildingDef> = Object.fromEntries(
  STAR_BUILDINGS.map((b) => [b.defId, b]),
);

/** 已建成的那一座实例（同名建筑 maxCount=1，故取第一座即可）；没建成 → undefined
 *  ⚠ `colony.buildings` 在"旧存档 / 测试夹具的半成品殖民地"里可能缺省，故做数组判空。 */
export function builtStarBuilding(colony: Colony | undefined, defId: string) {
  if (!colony || colony.phase !== 'active' || !Array.isArray(colony.buildings)) return undefined;
  return colony.buildings.find((b) => b.active && b.defId === defId);
}

/** 入驻是否达标（与 `lib/battle/shipyard.dockStaffStatuses` / `economy` 的产出判据逐字同口径） */
export function isStarBuildingStaffed(colony: Colony | undefined, defId: string): boolean {
  const inst = builtStarBuilding(colony, defId);
  if (!inst) return false;
  const def = getBuildingDef(defId);
  if (!def) return false;
  return (inst.assignedPop || 0) >= def.minPop;
}

/**
 * **效果是否生效**（唯一判据）：已建成 + 已入驻 + **本回合星产供料到位**。
 * 停摆（`starved === true`）时返回 false —— 效果本回合立即失效，但建筑不拆不降级。
 */
export function isStarBuildingActive(colony: Colony | undefined, defId: string): boolean {
  const inst = builtStarBuilding(colony, defId);
  if (!inst) return false;
  return isStarBuildingStaffed(colony, defId) && inst.starved !== true;
}

/** 荧光生物室（B42）：所有星产产出 +1 / 回合（生效时） */
export function starOutputBonusOf(colony: Colony | undefined): number {
  return isStarBuildingActive(colony, BUILDING_LUMEN_LAB) ? 1 : 0;
}

/** 前哨指挥所（B44）：所有星产库存上限 +20（生效时）—— 供 `getStockCap(def, hasOutpost)` 的第二参 */
export function hasOutpostOf(colony: Colony | undefined): boolean {
  return isStarBuildingActive(colony, BUILDING_OUTPOST);
}

/** 磁轨装甲（B41）：建场参数用的玩家本体血量（基础 + 生效加成）。
 *  ⚠ **战斗中不追溯**：调用方只在 `createBattle` 那一刻算一次（docs/04 §15.3 的战斗类例外）。 */
export function playerBodyHp(baseBodyHp: number, colony: Colony | undefined): number {
  return baseBodyHp + (isStarBuildingActive(colony, BUILDING_MAGNET_ARMOR) ? STAR_BODY_HP_BONUS : 0);
}

/** 建筑图路径（**唯一出口**）：星产专属建筑 B35~B44 用 **WebP**，其余既有建筑（B1~B34）仍是 JPG。
 *  缩略图与扩展名无关：`getThumbPath(...)` 一律输出 `/buildings/thumbs/<id>.webp`。
 *  ⚠ 新增星产建筑图时只出 `.webp`，别往 `public/buildings/` 放 `.jpg`（免得这里分叉）。 */
export function getBuildingArtSrc(defId: string): string {
  return STAR_BUILDING_BY_ID[defId] ? `/buildings/${defId}.webp` : `/buildings/${defId}.jpg`;
}

/** 本回合要吃料的星产建筑（**已建成 + 已入驻**；停摆的也照吃 —— 只要还有货就立即恢复）。
 *  `starved` 只用来判断"这一回合是不是**刚**停摆/刚恢复"，好写事件，不参与是否吃料。 */
export interface StarUpkeepTarget {
  defId: string;
  /** 建筑显示名（事件文案用） */
  defName: string;
  goodId: PlanetGoodId;
  goodName: string;
  perTurn: number;
  /** 上一回合是否停摆（用于"刚停摆 / 刚恢复"的事件判定） */
  wasStarved: boolean;
}

export function starUpkeepTargets(colony: Colony | undefined): StarUpkeepTarget[] {
  if (!colony || colony.phase !== 'active') return [];
  const out: StarUpkeepTarget[] = [];
  for (const sb of STAR_BUILDINGS) {
    const inst = builtStarBuilding(colony, sb.defId);
    if (!inst) continue;
    if (!isStarBuildingStaffed(colony, sb.defId)) continue;
    const def = getBuildingDef(sb.defId);
    out.push({
      defId: sb.defId,
      defName: def ? def.name : sb.defId,
      goodId: sb.goodId,
      goodName: sb.goodName,
      perTurn: sb.perTurn,
      wasStarved: inst.starved === true,
    });
  }
  return out;
}

// ---------------- 面板渲染模型（消耗 / 库存 / 可维持） ----------------

/** 剩余可维持回合数（= floor(库存 / 每回合消耗)） */
export function starUpkeepTurnsLeft(stock: number, perTurn: number): number {
  if (perTurn <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.max(0, Math.floor(stock / perTurn));
}

export type StarUpkeepTone = 'ok' | 'warn' | 'off';

/** 一座星产建筑此刻的供料/运转状态（唯一派生，UI 与预告都读它） */
export type StarUpkeepStatus = 'unbuilt' | 'unstaffed' | 'starved' | 'running';

export interface StarUpkeepView {
  defId: string;
  goodId: PlanetGoodId;
  goodName: string;
  perTurn: number;
  /** 当前库存（唯一真值 = `mining.goods`） */
  stock: number;
  /** 还能维持几回合（未运转时为 0） */
  turnsLeft: number;
  /** 效果是否生效（= `isStarBuildingActive`） */
  active: boolean;
  /** 细分状态（未建成 / 未入驻 / 缺料停摆 / 运转中） */
  status: StarUpkeepStatus;
  /** 一行文案（唯一出口）：「消耗 3 寒晶/回合 · 库存 12 · 可维持 4 回合」 */
  text: string;
  /** <2 回合 或 已停摆 → 'warn'；没建成/没入驻 → 'off' */
  tone: StarUpkeepTone;
}

/** 某座星产建筑的供料面板文案（建筑卡片用；UI 只渲染，不许自己算） */
export function starUpkeepView(
  colony: Colony | undefined,
  goods: Record<string, number> | undefined,
  defId: string,
): StarUpkeepView | null {
  const sb = STAR_BUILDING_BY_ID[defId];
  if (!sb) return null;
  const stock = (goods ?? {})[sb.goodId] ?? 0;
  const built = !!builtStarBuilding(colony, defId);
  const staffed = built && isStarBuildingStaffed(colony, defId);
  const active = staffed && isStarBuildingActive(colony, defId);
  const status: StarUpkeepStatus = !built ? 'unbuilt' : !staffed ? 'unstaffed' : active ? 'running' : 'starved';
  const turnsLeft = active ? starUpkeepTurnsLeft(stock, sb.perTurn) : 0;
  const def = getBuildingDef(defId);
  const suffix = status === 'starved'
    ? '（已停摆）'
    : status === 'unstaffed'
      ? `（未入驻，需要 ${def ? def.minPop : 0} 人）`
      : '';
  const text = `消耗 ${sb.perTurn} ${sb.goodName}/回合 · 库存 ${stock} · 可维持 ${turnsLeft} 回合${suffix}`;
  const tone: StarUpkeepTone = status === 'running' ? (turnsLeft < 2 ? 'warn' : 'ok') : status === 'unstaffed' || status === 'unbuilt' ? 'off' : 'warn';
  return {
    defId,
    goodId: sb.goodId,
    goodName: sb.goodName,
    perTurn: sb.perTurn,
    stock,
    turnsLeft,
    active,
    status,
    text,
    tone,
  };
}

/** 全部星产建筑的供料面板（殖民地建筑列表按 defId 取用） */
export function starUpkeepViews(
  colony: Colony | undefined,
  goods: Record<string, number>,
): StarUpkeepView[] {
  return STAR_BUILDINGS.map((sb) => starUpkeepView(colony, goods, sb.defId)).filter(
    (v): v is StarUpkeepView => !!v,
  );
}

// ---------------- 数值常量（星产建筑的加成幅度；唯一真值） ----------------

/** 盐化精炼厂（B39）：建筑与造船成本减免（0.1 = −10%） */
export const STAR_BUILDING_COST_PCT = 0.1;
/** 育幼温室（B40）：殖民地建筑工期减免（回合，最低 1） */
export const STAR_BUILDING_TURN_REDUCE = 1;
/** 潮汐贸易站（B36）：特产卖出收益加成（0.1 = +10%） */
export const STAR_TRADE_SELL_PCT = 0.1;
/** 纤维农场（B37）：食物产出加成（0.3 = +30%） */
export const STAR_FOOD_PCT = 0.3;
/** 菌丝保温层（B43）：殖民地电力消耗减免（0.2 = −20%） */
export const STAR_POWER_USE_PCT = 0.2;
/** 寒晶跃迁阵列（B35）：所有跃迁 −N 回合（并入现有减免链，合计后下限 1） */
export const STAR_TRAVEL_TURN_REDUCE = 1;
/** 磁轨装甲（B41）：玩家本体血量 +N（25 → 30） */
export const STAR_BODY_HP_BONUS = 5;

// ---------------- 建筑效果读取点（全部在这里收口，别处只调函数） ----------------
//
// 10 座建筑的效果**读取点**（改效果/加建筑时照这张表找，别在别处另起判定）：
//   B35 所有跃迁 −1        → lib/galaxy/travel.getTravelReduction
//   B36 特产卖出 +10%      → lib/turn/tradePrice.getSpecialtySellRevenue
//   B37 食物产出 +30%      → lib/colony/economy.computeColonyEconomy（starPct）
//   B38 船坞同时建造 +1    → lib/battle/shipyard.maxConcurrentBuilds
//   B39 建筑与造船成本 −10% → lib/colony/costs.getBuildingCostMult / shipyard.buildCost
//   B40 建筑工期 −1        → lib/colony/costs.getBuildingTurns（colonyTurn 同源）
//   B41 本体血量 +5        → lib/colony/starBuildings.playerBodyHp（建场参数 bodyHp）
//   B42 星产产出 +1        → lib/mining/miningTurn.processMiningTurn（ctx.outputBonus）
//   B43 电力消耗 −20%      → lib/colony/economy.computeColonyPower（starUsePct）
//   B44 星产库存上限 +20    → hasOutpostOf → getStockCap
// 全部判据都是 `isStarBuildingActive`（建成 + 入驻 + 本回合供料到位）。
