// ==================== 星工制造（深空科技制造）类型 ====================
// 本文件只放类型。静态数据在 `data/starTech/`，状态归一化在 `lib/starTech/state.ts`。
// 数值唯一来源：`航空生涯之旅_星工制造_生产公式与利润表_V4.1.xlsx`。

import type { PlanetGoodId } from './mining';
import type { ShipCardId } from './battle';

export type StarMaterialId =
  | 'M01' | 'M02' | 'M03' | 'M04' | 'M05' | 'M06' | 'M07' | 'M08'
  | 'M09' | 'M10' | 'M11' | 'M12' | 'M13' | 'M14' | 'M15' | 'M16'
  | 'M17' | 'M18' | 'M19' | 'M20' | 'M21' | 'M22' | 'M23' | 'M24';

export type StarProductId =
  | 'SP01' | 'SP02' | 'SP03' | 'SP04' | 'SP05' | 'SP06' | 'SP07' | 'SP08'
  | 'SP09' | 'SP10' | 'SP11' | 'SP12' | 'SP13' | 'SP14' | 'SP15' | 'SP16'
  | 'SP17' | 'SP18' | 'SP19' | 'SP20' | 'SP21' | 'SP22' | 'SP23' | 'SP24';

/** 星工仓库里的任意一件实物（特材或制品） */
export type StarRecipeId = StarMaterialId | StarProductId;
/** `StarRecipeId` 的同义别名，便于“装备/样件/成本”语境使用 */
export type StarItemId = StarRecipeId;

export type StarTier = 1 | 2 | 3;

/** 六种基础原料 id（来自 `data/gameData.ts` 的 `INITIAL_MATERIALS`） */
export type StarRawMaterialId =
  | 'carbon'
  | 'gold_ore'
  | 'oil'
  | 'silicon'
  | 'quantum'
  | 'dark_matter';

/** 配方输入（按库存来源判别） */
export type StarRecipeInput =
  | { source: 'raw'; id: StarRawMaterialId; amount: number }
  | { source: 'starMaterial'; id: StarMaterialId; amount: number }
  | { source: 'planetGood'; id: PlanetGoodId; amount: number };

/** 星工实物成本：配方 id → 整件数量（只用于 M / SP，不是基础原料或星产） */
export type StarItemCost = Partial<Record<StarRecipeId, number>>;

export type StarBuildingId =
  | 'B45' | 'B46' | 'B47' | 'B48' | 'B49'
  | 'B50' | 'B51' | 'B52' | 'B53' | 'B54';

export type StarTechId =
  | 'T47' | 'T48' | 'T49' | 'T50' | 'T51' | 'T52' | 'T53' | 'T54'
  | 'T55' | 'T56' | 'T57' | 'T58' | 'T59' | 'T60' | 'T61' | 'T62'
  | 'T63' | 'T64' | 'T65';

export type StarTechPhase = '材料基座' | '集成总则' | '中心建设' | '尖端攻关';

interface StarRecipeDefBase {
  name: string;
  tier: StarTier;
  description: string;
  inputs: StarRecipeInput[];
  /** 本工序周期（工作簿 F 列）：每批只推进这一道工序，不含自制上游 */
  turns: number;
  /** 特材 = 内部核算价，制品 = 基准收购价（工作簿 J 列） */
  basePrice: number;
  /** 唯一可生产它的建筑（M01–M15→B45，M16–M24→B46，SP 按八院归属） */
  buildingId: StarBuildingId;
}

export interface StarMaterialDef extends StarRecipeDefBase {
  id: StarMaterialId;
  /** 特材只有一阶（M01–M15）与二阶（M16–M24） */
  tier: 1 | 2;
}

export interface StarProductDef extends StarRecipeDefBase {
  id: StarProductId;
  tier: StarTier;
}

export type StarRecipeDef = StarMaterialDef | StarProductDef;

export interface StarTechDef {
  id: StarTechId;
  name: string;
  phase: StarTechPhase;
  /** 科研点（工作簿「新增科技」D 列） */
  rp: number;
  /** 基础研究回合（工作簿「新增科技」E 列） */
  turns: number;
  /** 前置科技（可含旧科技 T21 / T37 / T40 等，故为 string[]） */
  prerequisites: string[];
  /** 研究启动时一次性消耗的星工实物（空对象 = 无额外消耗） */
  costStarItems: StarItemCost;
  unlocksBuilding?: StarBuildingId;
  /** 本科技解锁的配方（只存 id；不另建“已解锁配方”状态表） */
  unlocksRecipeIds: StarRecipeId[];
  description: string;
}

export type StarLineMode = 'stop' | 'single' | 'continuous';

export interface StarLineState {
  /** 停机也保留上次选择；null = 未选配方 */
  recipeId: StarRecipeId | null;
  mode: StarLineMode;
  /** 在制批次（开工即扣料）；null = 无在制 */
  batch: { recipeId: StarRecipeId; progress: number; turns: number } | null;
}

export interface StarIndustryState {
  materials: Partial<Record<StarMaterialId, number>>;
  products: Partial<Record<StarProductId, number>>;
  /** 本回合金币行情价（全部 24 个 SP；以 basePrice 为基准逐回合波动） */
  productPrices: Partial<Record<StarProductId, number>>;
  /** 稀疏表：key = 殖民地建筑实例 uid；无条目的建筑 = 停机、未选配方 */
  lines: Record<string, StarLineState>;
  /** 首次造出即永久收录；去重，只含合法 SP */
  codex: StarProductId[];
}

/** 一位领袖的两档升级费用：tier1 = Lv1→Lv2（一阶 SP×1），tier2 = Lv2→Lv3（二阶 SP×1） */
export interface StarLeaderUpgradeDef {
  leaderId: string;
  tier1: StarItemCost;
  tier2: StarItemCost;
}

export type StarLeaderUpgradeMap = Record<string, StarLeaderUpgradeDef>;

/** 一艘可建紫/橙舰的追加星工实物；阶段 4A 已接入 `shipyard.buildCost / canBuild` 与建舰扣减/全额返还 */
export type StarShipCostDef = StarItemCost;
export type StarShipCostMap = Partial<Record<ShipCardId, StarShipCostDef>>;
