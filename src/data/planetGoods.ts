/** 星产数据表（唯一真值）
 *
 * 数值口径：`docs/04-星产与开采.md` §15.1 / §16.1 / §16.5
 *   · 产出/回合（`outputMin~outputMax`）与库存上限（`stockCap`）都是**按星球分档**的；
 *   · 殖民地所在星球**产出 +1**（§15.1 B4）；
 *   · 每个星产**只有一个矿点**（就是它那颗宜居星球）——这是本设计的张力来源，不要加第二个来源。
 *
 * ⚠ 三种索引（`PLANET_GOODS` / `PLANET_GOOD_BY_ID` / `PLANET_GOOD_BY_NODE`）必须同源：
 *   一律从 `PLANET_GOODS` 派生，**不许手写第二份**。
 */

import type { PlanetGoodId } from '@/types/mining';

/** 由「前哨指挥所」（B44）提供的库存上限加成（§16.1：所有星产上限 +20）
 *  ⚠ 建筑 id 的唯一真值是 `data/colony/buildings.BUILDING_OUTPOST`（不要在这里再写一份 'B44'）；
 *    生效判据 = `lib/colony/starBuildings.hasOutpostOf`。 */
export const OUTPOST_STOCK_BONUS = 20;

export interface PlanetGoodDef {
  id: PlanetGoodId;
  /** 显示名（唯一真值：UI 与事件文案都读它） */
  name: string;
  /** 唯一的矿点节点（`data/galaxy/nodes.ts` 里的 `c_*`） */
  nodeId: string;
  /** 星球类型 id（`/planet-landscape/<planetTypeId>.webp`） */
  planetTypeId: string;
  /** 卖价基准（贸易面板「星产」分组） */
  basePrice: number;
  /** 每回合产出区间（闭区间，整数；殖民地星球 +1） */
  outputMin: number;
  outputMax: number;
  /** 库存上限（未建前哨指挥所时） */
  stockCap: number;
  /** 消耗它作为每回合维护的建筑（M2；M1 只是登记，避免以后两处写死） */
  buildingId: string;
  /** 解锁该建筑的科技（M2） */
  techId: string;
}

/** 10 种星产（顺序 = 星球节点的声明顺序，勿随意调换） */
export const PLANET_GOODS: PlanetGoodDef[] = [
  { id: 'sand_crystal', name: '砂晶',   nodeId: 'c_desert',   planetTypeId: 'desert',   basePrice: 260, outputMin: 2, outputMax: 3, stockCap: 35, buildingId: 'B38', techId: 'T40' },
  { id: 'tide_marrow',  name: '潮髓',   nodeId: 'c_ocean',    planetTypeId: 'ocean',    basePrice: 260, outputMin: 3, outputMax: 5, stockCap: 50, buildingId: 'B36', techId: 'T38' },
  { id: 'frost_crystal', name: '寒晶',  nodeId: 'c_polar',    planetTypeId: 'polar',    basePrice: 280, outputMin: 2, outputMax: 4, stockCap: 40, buildingId: 'B35', techId: 'T37' },
  { id: 'salt_core',    name: '盐核',   nodeId: 'c_arid',     planetTypeId: 'arid',     basePrice: 300, outputMin: 2, outputMax: 3, stockCap: 35, buildingId: 'B39', techId: 'T41' },
  { id: 'vita_essence', name: '生机素', nodeId: 'c_terran',   planetTypeId: 'terran',   basePrice: 320, outputMin: 4, outputMax: 6, stockCap: 60, buildingId: 'B40', techId: 'T42' },
  { id: 'magnet_stone', name: '磁重岩', nodeId: 'c_alpine',   planetTypeId: 'alpine',   basePrice: 300, outputMin: 2, outputMax: 4, stockCap: 40, buildingId: 'B41', techId: 'T43' },
  { id: 'spore_fiber',  name: '芽胞丝', nodeId: 'c_savannah', planetTypeId: 'savannah', basePrice: 220, outputMin: 3, outputMax: 5, stockCap: 50, buildingId: 'B37', techId: 'T39' },
  { id: 'lumen_algae',  name: '荧光藻', nodeId: 'c_tropical', planetTypeId: 'tropical', basePrice: 280, outputMin: 3, outputMax: 5, stockCap: 50, buildingId: 'B42', techId: 'T44' },
  { id: 'tundra_mat',   name: '冻菌毯', nodeId: 'c_tundra',   planetTypeId: 'tundra',   basePrice: 220, outputMin: 2, outputMax: 3, stockCap: 35, buildingId: 'B43', techId: 'T45' },
  { id: 'ruin_core',    name: '遗构核', nodeId: 'c_ruin',     planetTypeId: 'ruin',     basePrice: 800, outputMin: 1, outputMax: 2, stockCap: 20, buildingId: 'B44', techId: 'T46' },
];

/** id → 定义 */
export const PLANET_GOOD_BY_ID: Record<PlanetGoodId, PlanetGoodDef> = Object.fromEntries(
  PLANET_GOODS.map((g) => [g.id, g]),
) as Record<PlanetGoodId, PlanetGoodDef>;

/** 星球节点 id → 定义（未占有 / 已占有都用它查"这个点产什么"） */
export const PLANET_GOOD_BY_NODE: Record<string, PlanetGoodDef> = Object.fromEntries(
  PLANET_GOODS.map((g) => [g.nodeId, g]),
);

/** 全部星产 id（遍历用；顺序 = PLANET_GOODS 顺序） */
export const ALL_PLANET_GOOD_IDS: PlanetGoodId[] = PLANET_GOODS.map((g) => g.id);

export function getPlanetGood(id: string): PlanetGoodDef | undefined {
  return PLANET_GOOD_BY_ID[id as PlanetGoodId];
}

/** 显示名的唯一出口（UI 与事件文案都走它，勿自己拼） */
export function getPlanetGoodName(id: string): string {
  return PLANET_GOOD_BY_ID[id as PlanetGoodId]?.name ?? id;
}

/** 星产图标路径（唯一出口）：`public/planet-goods/<id>.webp`（120×120，透明底）。
 *  ⚠ 缺图时 UI 必须回落到「色块 + 星产名首字」占位（docs/04 §12.8 H8），**不许整块隐藏**；
 *    组件里也不许自己拼这个路径。 */
export function getPlanetGoodIcon(id: string): string {
  return `/planet-goods/${id}.webp`;
}

/** 某星球节点产什么（不是宜居星球 → undefined） */
export function getPlanetGoodByNode(nodeId: string): PlanetGoodDef | undefined {
  return PLANET_GOOD_BY_NODE[nodeId];
}

/** 库存上限（含前哨指挥所加成；`hasOutpost` 由调用方从殖民地建筑里取） */
export function getStockCap(def: PlanetGoodDef, hasOutpost: boolean): number {
  return def.stockCap + (hasOutpost ? OUTPOST_STOCK_BONUS : 0);
}

/** 空库存（10 个键全给 0 —— `Record<PlanetGoodId, number>` 不能缺键） */
export function createEmptyPlanetGoods(): Record<PlanetGoodId, number> {
  const out = {} as Record<PlanetGoodId, number>;
  for (const g of PLANET_GOODS) out[g.id] = 0;
  return out;
}
