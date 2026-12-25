// ==================== 殖民地经济结算（唯一真值） ====================
// 本模块是殖民地每回合产出/消耗的唯一计算来源。
// - useColony.processColonyTurn 回合结算使用（random: true，金币/领袖科研为随机掷骰）
// - GameScreen / ColonyPanel 的界面预览使用（默认取中间值做确定性估算）
// 修改产出规则时只需改这里，UI 与结算不会再分叉。

import type { BuildingDef, Colony } from '@/types/colony';
import {
  getBuildingDef,
  BUILDING_QUANTUM_LAB,
  BUILDING_SOLAR_ARRAY,
  BUILDING_FIBER_FARM,
  BUILDING_MYCELIUM,
} from '@/data/colony/buildings';
import { getLeaderDef, getUltimateBonus } from '@/data/colony/leaders';
import { getPlanetById } from '@/data/colony/planets';
import { getEffectiveMaxPop } from './costs';
import { isStarBuildingActive, STAR_FOOD_PCT, STAR_POWER_USE_PCT } from './starBuildings';
import { RELIC_ALLOY_MANUAL, RELIC_UNFINISHED_MIRROR, RELIC_DEEP_DRILL, RELIC_BLANK_IDOL } from '@/data/relics';
import { getPermaBonusValue } from '@/data/galaxy/permaBonuses';
import type { StarIndustryState } from '@/types/starTech';
import { getStarIndustryPowerUse } from '@/lib/starTech/turn';

/** 遗物「空白神像」：全部建筑产出 +10%（与领袖全员加成同口径，加算） */
const BLANK_IDOL_PCT = 10;
/** 遗物「未完成的镜」：每回合 +20 科研点（计入 relicPerTurn 明细，避免总览漏显） */
const UNFINISHED_MIRROR_RESEARCH = 20;

/** 单个电力建筑实例的发电明细（供 UI 展示加成来源）。
 *  ⚠ 所有 `*Pct` 字段一律是**小数**（0.15 = +15%），与 BuildingEconomyEntry 口径一致；
 *    显示统一走 getBuildingSourceBreakdown，勿在 UI 里各写 ×100。 */
export interface PowerBuildingEntry {
  uid: string;
  defId: string;
  /** 基础产出（加成前） */
  base: number;
  /** 领袖电力建筑加成（小数，如 L22 余晖脉冲 +0.30，含终极技能叠加） */
  leaderPct: number;
  /** 星球修正（小数，仅太阳能阵列，如热带 −0.30） */
  planetPct: number;
  /** 领袖全员加成（小数） */
  allPct: number;
  /** 考古永久加成「永续光」电力加成（小数，可选） */
  permPct?: number;
  /** 遗物「空白神像」电力加成（小数，可选；单独标注，勿并入领袖全员加成） */
  relicPct?: number;
  /** 最终发电（floor 后） */
  value: number;
}

// ==================== 产出/发电「来源拆解」唯一真值 ====================
// 为什么放在这里：明细的字段（planetPct/leaderPct/…）由本模块产出，拆解就该由本模块给出。
// 历史上拆解被**手写在三处**（大总览「资源收支」、殖民地页签汇总、殖民地建筑卡片），
// 于是加 `permPct`（考古永久加成，如农业遗产食物+15%）时只补了两处、漏了两处，
// 数字对但来源被并进「建筑」——同一份加成又分叉一次。
// ⚠ 新增任何加成字段：**只在本表加一行**，三处明细自动跟随；别再去 UI 里手写。

/** 产出的加成作用点（**唯一真值**：值的求和、明细字段的落盘、UI 的显示名都以它为准）。
 *  各分支声明 `Record<EcoSourceField, number>` —— 键必须写全，**新增作用点时漏写 = 编译错误**，
 *  从根上杜绝"值里算了、明细里查不到"（农业遗产/循环理论就这么隐形过一轮）。 */
export type EcoSourceField = 'planetPct' | 'leaderPct' | 'allPct' | 'repeatPct' | 'b26Pct' | 'permPct' | 'starPct' | 'relicPct';

/** 加成字段 → 显示名（顺序即显示顺序） */
export const ECO_SOURCE_FIELDS: Array<{ field: EcoSourceField; label: string }> = [
  { field: 'planetPct', label: '星球' },
  { field: 'leaderPct', label: '领袖' },
  { field: 'allPct', label: '全员' },
  { field: 'repeatPct', label: '循环' },
  { field: 'b26Pct', label: '量子实验室' },
  { field: 'permPct', label: '永久加成' },
  { field: 'starPct', label: '星产建筑' },
  { field: 'relicPct', label: '遗物' },
];

export interface EcoSourceLine {
  label: string;
  /** 该来源带来的增量（已按 base 折算，四舍五入前） */
  value: number;
  /** 百分比（小数，0.15 = +15%）；"每座 +N" 类为 0 */
  pct: number;
}

/** 单个建筑（产出或发电）的加成来源拆解。
 *  口径保证：Σ(各来源 value) + 「建筑」残差恒等于该建筑的 value（UI 用残差兜底，永远不会丢来源）。 */
export function getBuildingSourceBreakdown(entry: {
  base: number;
  planetPct?: number;
  leaderPct?: number;
  allPct?: number;
  repeatPct?: number;
  b26Pct?: number;
  permPct?: number;
  starPct?: number;
  relicPct?: number;
  relicBonus?: number;
}): EcoSourceLine[] {
  const out: EcoSourceLine[] = [];
  for (const { field, label } of ECO_SOURCE_FIELDS) {
    const pct = entry[field] || 0;
    if (pct === 0) continue;
    out.push({ label, pct, value: entry.base * pct });
  }
  // 遗物「每座 +N」（合金精炼手册 r_008 / 深层钻头）：**单独标签**，勿与百分比遗物并成一项
  //（大总览原本就是「遗物+2」与「遗物每座+3」两行，合并会弱化"每座"这个关键信息）
  if (entry.relicBonus) out.push({ label: '遗物每座', pct: 0, value: entry.relicBonus });
  return out;
}

/** 发电明细「同类折叠」一行（供 UI 展示）。
 *  口径与 ColonyPanel 的产出合并**一致**：同类型实例的加成组合必然相同
 *  （星球/领袖全员/永久加成/遗物都按「类型 + 殖民地」取），**只有基础值可能不同**（入驻人口不同）
 *  → `base`/`value` 求和、加成取首个实例（`sample`）、`count` 记座数。
 *  不折叠的话，建 11 座太阳能阵列就撑出 11 行几乎一样的文本（2026-12 玩家反馈"同类产出能不能折叠"）。
 *  ⚠ 合并键**含全部加成字段**：将来若同类型实例的加成真的不同，会自动拆成两行，不会算错。 */
export interface MergedPowerEntry {
  defId: string;
  /** 座数 */
  count: number;
  /** 基础合计（加成前） */
  base: number;
  /** 发电合计（逐座 floor 后求和） */
  value: number;
  /** 组内首个实例：只用于取"加成组合"给 getBuildingSourceBreakdown 拆解（同组加成必然相同） */
  sample: PowerBuildingEntry;
}

export function mergePowerEntries(list: PowerBuildingEntry[]): MergedPowerEntry[] {
  const out = new Map<string, MergedPowerEntry>();
  for (const e of list) {
    const key = [e.defId, e.leaderPct, e.planetPct, e.allPct, e.permPct || 0, e.relicPct || 0].join('|');
    const hit = out.get(key);
    if (hit) { hit.count += 1; hit.base += e.base; hit.value += e.value; continue; }
    out.set(key, { defId: e.defId, count: 1, base: e.base, value: e.value, sample: e });
  }
  return [...out.values()];
}

/** 电能结算结果 */
export interface ColonyPowerInfo {  /** 总发电（逐建筑 floor，含 领袖电力加成/星球/领袖全员加成） */
  gen: number;
  /** 总耗电（含 负载平衡折扣与星球倍率，ceil） */
  use: number;
  /** 净电能 gen - use */
  net: number;
  /** 负载平衡折扣率（0 / 0.10 / 0.15 / 0.25） */
  l21Pct: number;
  /** 星产建筑「菌丝保温层」（B43）的耗电折扣率（0 / 0.2，生效时）。
   *  ⚠ **单独一项**，不许并进 `l21Pct`（ColonyPanel 把 l21Pct 显示成「L21 -X%」，并进去会标错来源）。 */
  starUsePct: number;
  planetGenMult: number;
  planetUseMult: number;
  /** 发电建筑明细（加成来源分解） */
  buildings: PowerBuildingEntry[];
}

/** 单个建筑实例的产出明细（供 UI 展示分解） */
export interface BuildingEconomyEntry {
  uid: string;
  defId: string;
  outputType: NonNullable<BuildingDef['outputType']>;
  /** 有效入驻人口（含领袖槽位扩展） */
  effPop: number;
  /** 基础产出（加成前） */
  base: number;
  /** 星球加成（小数，如 0.5 表示 +50%） */
  planetPct: number;
  /** 领袖加成（小数） */
  leaderPct: number;
  /** 循环科技加成（小数） */
  repeatPct: number;
  /** 量子实验室加成（小数，仅科研） */
  b26Pct: number;
  /** 考古永久加成（小数，如 0.15 表示 +15%：农业遗产→食物、循环理论→科研）。
   *  ⚠ 与 PowerBuildingEntry 的同名字段口径一致（都是小数）；行数已与 `ECO_SOURCE_FIELDS` 对齐，
   *  出现在 value 公式里的加成必须落成这里的字段，否则明细查不到（农业遗产/循环理论曾因此隐形）。 */
  permPct: number;
  /** 星产建筑加成（小数，如 0.3 表示 +30%：纤维农场 B37 → 食物）。
   *  与其它加成一样**从 sources 落盘**，出现在 value 公式里就一定有这个字段。 */
  starPct: number;
  /** 最终产出（gold 在估算模式下取区间中值） */
  value: number;
  /** outputType === 'material' 时的原料 ID */
  materialId?: string;
  /** 遗物直接加成的产出量（如 r_008 合金精炼手册每座 +1 合金），计入 value 但需单独标注来源 */
  relicBonus?: number;
  /** 遗物「空白神像」的全建筑产出加成（小数，如 0.1 表示 +10%）。计入 value，但**不能并进 leaderPct**，
   *  否则总览会把遗物加成标成"领袖+10%"（已修过的显示分叉）。 */
  relicPct?: number;
}

/** 领袖每回合特效产出的明细（不来自建筑，供总览单列显示） */
export interface LeaderPerTurnEntry {
  /** 每回合科研（含终极技能叠加；估算模式取区间中值） */
  research: number;
  stardust: number;
  /** 原料 id → 每回合固定产出（暗物质/量子簇等） */
  materials: Record<string, number>;
  /** 随机原料总量（仅实际结算掷骰，估算模式为 0） */
  randomMats: number;
}

export interface ColonyEconomy {
  food: number;
  alloy: number;
  stardust: number;
  gold: number;
  research: number;
  materials: Record<string, number>;
  /** 每人每回合食物消耗（含星球/领袖修正，最低 1） */
  foodPerPop: number;
  /** 人口食物总消耗 */
  foodCost: number;
  /** 正在产出的非电能建筑明细 */
  buildings: BuildingEconomyEntry[];
  /** 领袖每回合特效明细（科研/星尘/原料），供总览单列显示（已计入上方总量） */
  leaderPerTurn: LeaderPerTurnEntry;
  /** 遗物每回合特效明细（如「未完成的镜」科研），供总览单列显示（已计入上方总量） */
  relicPerTurn: { research: number };
  power: ColonyPowerInfo;
}

/** computeColonyPower 的入参（结算 / 面板 / 预告共用）。 */
export interface ColonyPowerOptions {
  /** 母舰遗物（结算与显示共用的遗物加成，如 r_008 合金精炼手册）。
   *  必填：漏传会让遗物加成静默失效（显示与结算分叉），故由 TS 强制所有调用点传值。 */
  relics: { id: string }[];
  /** 考古永久加成 id（ship.galaxy.permaBonuses）。必填，理由同 relics：漏传会让永久加成静默失效 */
  permaBonuses: string[];
  /** 星工制造状态（可选；缺省 = 不把星工在制耗电计入，旧调用/旧测试口径不变）。
   *  只统计「已建成 + active + 有 batch」的星工线（getStarIndustryPowerUse 唯一口径）；
   *  停机 / 连产等待 / 无 batch 一律不加。计入 totalUse 后再统一套负载平衡等折扣。 */
  starIndustry?: StarIndustryState;
}

export interface ColonyEconomyOptions extends ColonyPowerOptions {
  /** 停电中（跳过一切非电能产出）。回合结算时按结算后的电能状态传入 */
  blackout?: boolean;
  /** true = 实际结算（金币区间、领袖科研区间、随机原料均掷骰）；false/缺省 = 确定性估算（取中值） */
  random?: boolean;
}

/** 领袖全员加成（levelBonuses 中 'ALL' 键的合计，% 值） */
function sumAllLeaderBonus(colony: Colony): number {
  let all = 0;
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id);
    if (!ld) continue;
    const bonuses = ld.levelBonuses[l.level - 1] || {};
    for (const [bid, b] of Object.entries(bonuses)) {
      if (bid === 'ALL') all += b;
    }
  }
  return all;
}

/** 领袖电力建筑加成（levelBonuses 中 outputType==='power' 的建筑 id；如 L22 余晖脉冲：B29 太阳能 Lv1+、B30 聚变 Lv2+）。
 *  终极技能解锁后叠加到 Lv3 电力建筑键上（与 computeColonyEconomy 的材料建筑口径一致）。 */
function sumPowerLeaderBonus(colony: Colony): Record<string, number> {
  const map: Record<string, number> = {};
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id);
    if (!ld) continue;
    const bonuses = ld.levelBonuses[l.level - 1] || {};
    for (const [bid, b] of Object.entries(bonuses)) {
      const bd = getBuildingDef(bid);
      if (bd && bd.outputType === 'power') map[bid] = (map[bid] || 0) + b;
    }
    // 终极技能：远征 12/12 解锁后，叠加到 Lv3 levelBonuses 的电力建筑键上
    if (colony.expeditionUnlocks?.includes(l.id) && ld.ultimateSkill) {
      const lv3 = ld.levelBonuses[ld.levelBonuses.length - 1] || {};
      for (const bid of Object.keys(lv3)) {
        const bd = getBuildingDef(bid);
        if (bd && bd.outputType === 'power') map[bid] = (map[bid] || 0) + ld.ultimateSkill.bonus;
      }
    }
  }
  return map;
}

/** 电能结算：发电、耗电、净电能（permaBonuses/relics 必填，理由同 ColonyEconomyOptions） */
export function computeColonyPower(
  colony: Colony,
  opts: ColonyPowerOptions
): ColonyPowerInfo {
  const planet = colony.planetType ? getPlanetById(colony.planetType) : undefined;
  const lAllBonus = sumAllLeaderBonus(colony);
  /** 遗物「空白神像」的全建筑 +10%：单独一项（并入 lAllBonus 会让 UI 标成"领袖+10%"） */
  const relicAllPct = opts.relics.some((r) => r.id === RELIC_BLANK_IDOL) ? BLANK_IDOL_PCT : 0;
  const permPowerPct = getPermaBonusValue(opts.permaBonuses, 'powerPct');
  const powerLeaderBonus = sumPowerLeaderBonus(colony);

  // 发电
  const powerGenPlanetMult = planet?.buffs.powerGenMult || 1;
  const powerBuildings: PowerBuildingEntry[] = [];
  let gen = 0;
  for (const inst of colony.buildings) {
    if (!inst.active) continue;
    const def = getBuildingDef(inst.defId);
    if (!def || def.outputType !== 'power') continue;
    if (inst.assignedPop < def.minPop) continue;
    const baseRaw = (def.baseOutput || 0) + (def.popFactor || 0) * inst.assignedPop;
    // 加成加算合并（与其他资源口径一致：1 + 各加成%之和）：
    // 领袖电力建筑加成（levelBonuses 电力键，如 L22 余晖脉冲；含终极技能「永昼」叠加）
    // + 星球修正（仅太阳能阵列，如热带 −30%）+ 领袖全员加成 + 永久加成 + 遗物「空白神像」
    // 加成来源唯一真值（与产出分支同一套键集与口径）：值由它求和、明细字段由它落盘
    const sources: Record<EcoSourceField, number> = {
      leaderPct: (powerLeaderBonus[def.id] || 0) / 100,
      planetPct: (def.id === BUILDING_SOLAR_ARRAY && powerGenPlanetMult !== 1) ? Math.round((powerGenPlanetMult - 1) * 100) / 100 : 0,
      allPct: lAllBonus / 100,
      permPct: permPowerPct / 100,
      relicPct: relicAllPct / 100,
      repeatPct: 0,
      b26Pct: 0,
      // 星产建筑加成只作用于**食物产出**（B37），发电不吃这一段；键必须写全（Record 强制）
      starPct: 0,
    };
    const combinedPct = Object.values(sources).reduce((a, b) => a + b, 0);
    // ⚠ 百分比一律存**小数**（0.15 = +15%），与产出建筑口径统一：曾出现"电力存百分数、产出存小数"，
    //   导致两处明细各写一套 ×100 / 不 ×100 的显示（漏掉永久加成就是这么来的）。
    const value = Math.floor(combinedPct !== 0 ? baseRaw * (1 + combinedPct) : baseRaw);
    powerBuildings.push({
      uid: inst.uid, defId: def.id, base: baseRaw,
      leaderPct: sources.leaderPct, planetPct: sources.planetPct, allPct: sources.allPct,
      permPct: sources.permPct, relicPct: sources.relicPct, value,
    });
    gen += value;
  }

  // 耗电
  let totalUse = 0;
  for (const inst of colony.buildings) {
    if (!inst.active) continue;
    const def = getBuildingDef(inst.defId);
    if (!def || def.outputType === 'power') continue; // 电力建筑自身不耗电
    // 星工建筑（B45–B54）的耗电是动态的：只有在制 batch 才计，统一在下面用 getStarIndustryPowerUse 加。
    // 现阶段星工建筑尚未并入 FULL_BUILDINGS；阶段 4 并入后也必须跳过这里的常驻 powerConsumption，防双算。
    if (def.category === 'starTech') continue;
    totalUse += def.powerConsumption || 0;
  }
  // 星工在制耗电：计入 totalUse 之后、所有折扣（l21Pct / starUsePct / planetUseMult）之前，统一作用。
  totalUse += opts.starIndustry ? getStarIndustryPowerUse(colony, opts.starIndustry) : 0;
  // 负载平衡（总消耗 × 折扣，ceil 取整）——数据驱动：levelExtras.powerUseReduction（%），多领袖取最高；
  // 终极技能 type 'powerUse'（如 L21 零损耗电网）在此之上叠加，合计钳制 ≤100%
  let l21Pct = 0;
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id);
    const ex = ld?.levelExtras[l.level - 1];
    l21Pct = Math.max(l21Pct, (ex?.powerUseReduction || 0) / 100);
    if (colony.expeditionUnlocks?.includes(l.id)) l21Pct += getUltimateBonus(ld, 'powerUse') / 100;
  }
  l21Pct = Math.min(1, l21Pct);
  // 星产建筑「菌丝保温层」（B43）：耗电 −20%（生效 = 建成 + 入驻 + 本回合供料到位）。
  // 与负载平衡**相乘**并只 ceil 一次（与改造前只算 l21 时的取整口径逐位一致：starUsePct=0 时结果不变）。
  const starUsePct = isStarBuildingActive(colony, BUILDING_MYCELIUM) ? STAR_POWER_USE_PCT : 0;
  const useFactor = (1 - l21Pct) * (1 - starUsePct);
  const effectiveUse = useFactor !== 1 ? Math.ceil(totalUse * useFactor) : totalUse;
  // 星球电能消耗修正
  const planetUseMult = planet?.buffs.powerUseMult || 1;
  const use = Math.ceil(effectiveUse * planetUseMult);

  return { gen, use, net: gen - use, l21Pct, starUsePct, planetGenMult: powerGenPlanetMult, planetUseMult, buildings: powerBuildings };
}

/** 人口食物消耗（含星球与领袖修正，最低每人 1） */
export function computeColonyFoodCost(colony: Colony): { foodPerPop: number; foodCost: number } {
  const planet = colony.planetType ? getPlanetById(colony.planetType) : undefined;
  let foodPerPop = 3 + (planet?.buffs.foodConsumptionDelta || 0);
  for (const l of colony.leaders) {
    const ex = getLeaderDef(l.id)?.levelExtras[l.level - 1];
    foodPerPop += (ex?.foodConsumptionDelta || 0);
  }
  foodPerPop = Math.max(1, foodPerPop);
  return { foodPerPop, foodCost: colony.population.total * foodPerPop };
}

const RANDOM_MAT_IDS = ['oil', 'gold_ore', 'carbon', 'dark_matter', 'quantum', 'silicon'];

/** 殖民地每回合经济结算（产出 + 食物消耗 + 电能）。
 *  opts.starIndustry（可选）原样透传给 computeColonyPower：星工在制批次耗电计入 power；
 *  不传 = 保持旧口径（旧调用 / 旧测试不受影响）。 */
export function computeColonyEconomy(colony: Colony, opts: ColonyEconomyOptions): ColonyEconomy {
  const random = opts.random === true;
  const blackout = opts.blackout === true;
  const hasAlloyManual = opts.relics.some((r) => r.id === RELIC_ALLOY_MANUAL);
  const hasDeepDrill = opts.relics.some((r) => r.id === RELIC_DEEP_DRILL);
  const hasUnfinishedMirror = opts.relics.some((r) => r.id === RELIC_UNFINISHED_MIRROR);
  // 考古永久加成（加算口径，与领袖/星球/循环加成一致）
  const permFoodPct = getPermaBonusValue(opts.permaBonuses, 'foodPct') / 100;
  const permResearchPct = getPermaBonusValue(opts.permaBonuses, 'researchPct') / 100;
  const planet = colony.planetType ? getPlanetById(colony.planetType) : undefined;
  const buffs = planet?.buffs;

  // 星产建筑效果（生效 = 已建成 + 已入驻 + **本回合供料到位**；唯一判据 = lib/colony/starBuildings）
  // 纤维农场（B37）：食物产出 +30%（加算进产出 % 总和，与其它加成同一口径）
  const starFoodPct = isStarBuildingActive(colony, BUILDING_FIBER_FARM) ? STAR_FOOD_PCT : 0;

  // ===== 领袖加成映射 (buildingId → bonus%) =====
  const leaderBonusMap: Record<string, number> = {};
  let lAll = 0, lMat = 0;
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id);
    if (!ld) continue;
    const bonuses = ld.levelBonuses[l.level - 1] || {};
    for (const [bid, b] of Object.entries(bonuses)) {
      if (bid === 'ALL') lAll += b;
      else if (bid === 'ALL_MATERIAL') lMat += b;
      else leaderBonusMap[bid] = (leaderBonusMap[bid] || 0) + b;
    }
    // 终极技能：远征 12/12 解锁后，在 Lv3 产出加成基础上再叠加 bonus（数据驱动，无新机制）。
    // 电力建筑键（如 L22 的 B29/B30）不在此结算——由 sumPowerLeaderBonus 统一处理，避免死值交叉。
    // ⚠ 守卫约定：带 type/extra 的终极技能（走 getUltimateBonus 的消费点）不得配非空 levelBonuses，
    //    否则同一 bonus 会在本块与对应 type 消费点各加一次（双计）。当前带 type 的领袖 levelBonuses 均为空。
    if (colony.expeditionUnlocks?.includes(l.id) && ld.ultimateSkill) {
      const lv3 = ld.levelBonuses[ld.levelBonuses.length - 1] || {};
      for (const bid of Object.keys(lv3)) {
        if (bid === 'ALL' || bid === 'ALL_MATERIAL') continue;
        const bd = getBuildingDef(bid);
        if (bd && bd.outputType === 'power') continue;
        leaderBonusMap[bid] = (leaderBonusMap[bid] || 0) + ld.ultimateSkill.bonus;
      }
    }
    // 终极技能 type 'all'：叠加到全员建筑加成（如 L18 行星恩泽，与 'ALL' 键同口径）
    if (colony.expeditionUnlocks?.includes(l.id)) lAll += getUltimateBonus(ld, 'all');
    // 终极技能 type 'allMaterial'：叠加到全员原料加成（与 'ALL_MATERIAL' 键同口径）
    if (colony.expeditionUnlocks?.includes(l.id)) lMat += getUltimateBonus(ld, 'allMaterial');
  }

  // ===== 循环科技加成 =====
  const rl = colony.techState?.repeatableLevels || {};

  // 考古遗物「空白神像」：全部建筑产出 +10%。单独一项，**不并入 lAll**——
  // 并进去会让总览/建筑明细把它标成"领袖+10%"（显示来源分叉，已修）。
  const relicAllPct = opts.relics.some((r) => r.id === RELIC_BLANK_IDOL) ? BLANK_IDOL_PCT : 0;

  // ===== 量子实验室：科研产出加成 =====
  let b26Bonus = 0;
  if (colony.buildings.some((b) => b.active && b.defId === BUILDING_QUANTUM_LAB)) {
    b26Bonus = 0.5;
    for (const l of colony.leaders) {
      const bm = getLeaderDef(l.id)?.levelExtras[l.level - 1]?.b26Mult;
      if (bm) b26Bonus = Math.max(b26Bonus, bm - 1);
    }
  }

  const leaderPerTurn: LeaderPerTurnEntry = { research: 0, stardust: 0, materials: {}, randomMats: 0 };
  const relicPerTurn = { research: hasUnfinishedMirror ? UNFINISHED_MIRROR_RESEARCH : 0 };
  const result: ColonyEconomy = {
    food: 0, alloy: 0, stardust: 0, gold: 0, research: relicPerTurn.research,
    materials: {},
    ...computeColonyFoodCost(colony),
    buildings: [],
    leaderPerTurn,
    relicPerTurn,
    power: computeColonyPower(colony, opts),
  };

  // ===== 建筑产出 =====
  for (const inst of colony.buildings) {
    const def = getBuildingDef(inst.defId);
    if (!def || !def.outputType || def.outputType === 'power') continue;
    if (!inst.active || inst.assignedPop < def.minPop) continue;
    // 停电：跳过非电力产出
    if (blackout) continue;

    // 领袖指定建筑人口槽位扩展（唯一真值 getEffectiveMaxPop，UI/分配校验同源）
    const effMaxPop = getEffectiveMaxPop(inst.defId, colony);
    const effPop = Math.min(inst.assignedPop, effMaxPop);

    const leaderPct = ((leaderBonusMap[inst.defId] || 0) + lAll + (def.category === 'material' ? lMat : 0)) / 100;
    /** 遗物「空白神像」加成（小数），与领袖加成分开记录，供 UI 标注真实来源 */
    const relicPct = relicAllPct / 100;
    let repeatPct = 0;
    if (def.outputType === 'food') repeatPct = (rl.RP_FOOD || 0) * 0.05;
    else if (def.outputType === 'alloy') repeatPct = (rl.RP_ALLOY || 0) * 0.05;
    else if (def.outputType === 'stardust') repeatPct = (rl.RP_STARDUST || 0) * 0.05;
    else if (def.outputType === 'gold') repeatPct = (rl.RP_TRADE || 0) * 0.05;
    else if (def.outputType === 'material') repeatPct = (rl.RP_MATERIAL || 0) * 0.05;
    else if (def.outputType === 'research') repeatPct = (rl.RP_RESEARCH || 0) * 0.10;

    // ==================== 「加成来源」唯一真值 ====================
    // 每个分支**只声明一份 sources**：值由它求和、明细字段由它落盘（Object.assign），
    // 因此不可能再出现"值里算了 permPct、entry.permPct 却没赋值"这种漏（见 AGENTS 第九节）。
    // `Record<EcoSourceField, number>` 强制 7 个键写全：新增作用点漏写 = 编译错误。
    // ⚠ 插入顺序 = 历史公式的相加顺序（0 不影响浮点结果），保证结算数值与改造前逐位一致。
    const entry: BuildingEconomyEntry = {
      uid: inst.uid, defId: inst.defId, outputType: def.outputType,
      effPop, base: 0, planetPct: 0, leaderPct: 0, repeatPct: 0, b26Pct: 0, permPct: 0, starPct: 0, relicPct: 0, value: 0,
    };
    /** 由 sources 求和（顺序即对象插入顺序）+ 落到 entry 字段，值公式一律用它 */
    const applySources = (base: number, sources: Record<EcoSourceField, number>): number => {
      Object.assign(entry, sources);
      const sum = Object.values(sources).reduce((a, b) => a + b, 0);
      entry.base = base;
      return Math.ceil(base * (1 + sum));
    };

    if (def.outputType === 'gold') {
      const min = def.goldOutputMin || 0, max = def.goldOutputMax || 0;
      const roll = random
        ? Math.floor(Math.random() * (max - min + 1)) + min
        : Math.floor((min + max) / 2);
      const tm = buffs?.tradeMult ? (buffs.tradeMult - 1) : 0;
      // 历史公式顺序：leaderPct + repeatPct + tm + relicPct
      entry.value = applySources(roll, { leaderPct, repeatPct, planetPct: tm, starPct: 0, relicPct, allPct: 0, b26Pct: 0, permPct: 0 });
      result.gold += entry.value;
    } else if (def.outputType === 'material' && def.outputMaterialId) {
      const base = (def.popFactor || 0) * effPop;
      const matMult = buffs?.materialMults?.[def.outputMaterialId];
      const pm = matMult ? (matMult - 1) : 0;
      entry.materialId = def.outputMaterialId;
      // 历史公式顺序：pm + leaderPct + repeatPct + relicPct
      entry.value = applySources(base, { planetPct: pm, leaderPct, repeatPct, starPct: 0, relicPct, allPct: 0, b26Pct: 0, permPct: 0 });
      // 考古遗物「深层钻头」：每座在产原料建筑 +1（口径同合金精炼手册）
      if (hasDeepDrill) { entry.value += 1; entry.relicBonus = 1; }
      result.materials[def.outputMaterialId] = (result.materials[def.outputMaterialId] || 0) + entry.value;
    } else if (def.outputType === 'research') {
      const base = (def.popFactor || 0) * effPop;
      const pm = buffs?.researchMult ? (buffs.researchMult - 1) : 0;
      // 历史公式顺序：pm + leaderPct + b26Bonus + repeatPct + permResearchPct + relicPct
      entry.value = applySources(base, { planetPct: pm, leaderPct, b26Pct: b26Bonus, repeatPct, permPct: permResearchPct, starPct: 0, relicPct, allPct: 0 });
      result.research += entry.value;
    } else {
      // food / alloy / stardust：baseOutput + popFactor × 人口
      const base = (def.baseOutput || 0) + (def.popFactor || 0) * effPop;
      const mult = def.outputType === 'food' ? buffs?.foodMult
        : def.outputType === 'alloy' ? buffs?.alloyMult
        : buffs?.stardustMult;
      const pm = mult ? (mult - 1) : 0;
      const permPct = def.outputType === 'food' ? permFoodPct : 0;
      // 历史公式顺序：pm + leaderPct + repeatPct + permPct + relicPct（starPct 追加在末尾，
      // 保持原有四项的相对相加顺序不变 —— 改顺序可能让 Math.ceil 在边界差 1）
      // starPct 只在食物分支非 0：纤维农场 B37 的 +30%
      entry.value = applySources(base, {
        planetPct: pm, leaderPct, repeatPct, permPct, relicPct,
        starPct: def.outputType === 'food' ? starFoodPct : 0,
        allPct: 0, b26Pct: 0,
      });
      // 合金精炼手册 r_008：每座在产合金建筑 +1 合金（结算与显示共用；relicBonus 供 UI 标注来源）
      if (def.outputType === 'alloy' && hasAlloyManual) { entry.value += 1; entry.relicBonus = 1; }
      if (def.outputType === 'food') result.food += entry.value;
      else if (def.outputType === 'alloy') result.alloy += entry.value;
      else result.stardust += entry.value;
    }

    if (entry.value > 0) result.buildings.push(entry);
  }

  // ===== 领袖每回合特效 =====
  for (const l of colony.leaders) {
    const ld = getLeaderDef(l.id);
    const ex = ld?.levelExtras[l.level - 1];
    // 终极技能（数据驱动）：type/extra 指向 researchPerTurn 的叠加每回合科研（如 L10 星辰推演，与 Lv3 区间叠加）
    if (colony.expeditionUnlocks?.includes(l.id)) {
      const ultResearch = getUltimateBonus(ld, 'researchPerTurn');
      result.research += ultResearch;
      leaderPerTurn.research += ultResearch;
    }
    if (!ex) continue;
    if (ex.researchPerTurn) {
      const [lo, hi] = ex.researchPerTurn;
      const gain = random
        ? Math.floor(Math.random() * (hi - lo + 1)) + lo
        : Math.floor((lo + hi) / 2);
      result.research += gain;
      leaderPerTurn.research += gain;
    }
    if (ex.stardustPerTurn) {
      result.stardust += ex.stardustPerTurn;
      leaderPerTurn.stardust += ex.stardustPerTurn;
    }
    if (ex.darkMatterPerTurn) {
      result.materials['dark_matter'] = (result.materials['dark_matter'] || 0) + ex.darkMatterPerTurn;
      leaderPerTurn.materials['dark_matter'] = (leaderPerTurn.materials['dark_matter'] || 0) + ex.darkMatterPerTurn;
    }
    if (ex.quantumPerTurn) {
      result.materials['quantum'] = (result.materials['quantum'] || 0) + ex.quantumPerTurn;
      leaderPerTurn.materials['quantum'] = (leaderPerTurn.materials['quantum'] || 0) + ex.quantumPerTurn;
    }
    // 随机原料无法估算，仅在实际结算时掷骰（估算模式下 randomMats 保持 0，总览会标注"结算时掷骰"）；
    // 终极技能 type 'randomMats'（如 L17 万物归环）与 levelExtras.randomMatsPerTurn 相加
    const ultRandom = colony.expeditionUnlocks?.includes(l.id) ? getUltimateBonus(ld, 'randomMats') : 0;
    const randomCount = (ex.randomMatsPerTurn || 0) + ultRandom;
    if (random && randomCount > 0) {
      leaderPerTurn.randomMats += randomCount;
      for (let i = 0; i < randomCount; i++) {
        const mid = RANDOM_MAT_IDS[Math.floor(Math.random() * RANDOM_MAT_IDS.length)];
        result.materials[mid] = (result.materials[mid] || 0) + 1;
      }
    }
  }

  return result;
}
