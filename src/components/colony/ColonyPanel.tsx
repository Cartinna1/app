import { useState, useMemo, useCallback, memo } from 'react';
import type { Mothership } from '@/types/game';
import type { PlanetDef, ResearchTech } from '@/types/colony';
import type { StarIndustryState, StarItemCost, StarTechPhase } from '@/types/starTech';
import { getBuildableBuildings, getBuildingDef, getBuildingEffect } from '@/data/colony/buildings';
import { getPlanetById } from '@/data/colony/planets';
import { getGalaxyNode } from '@/data/galaxy/nodes';
import { getArchaeologySite } from '@/data/galaxy/archaeology';
import { findStationedSite } from '@/lib/galaxy/archaeologyTurn';
import { getTechById, getAvailableTechs, REPEATABLE_TECHS, getRepeatableCost } from '@/data/colony/techs';
import { techUnlockText } from '@/lib/battle/techUnlocks';
// 船坞入驻（造舰的开工前提）：判定与文案的唯一真值都在 lib/battle/shipyard，UI 只渲染
// （「船坞有人才开工」= dockStaffStatuses / dockStaffText，见该文件「船坞入驻」一节）
import { dockStaffStatuses, dockStaffText } from '@/lib/battle/shipyard';
import { getLeaderDef, getLeaderUpgradeCost, getRecruitRollCost } from '@/data/colony/leaders';
import { computeColonyEconomy, computeColonyPower, getBuildingSourceBreakdown, mergePowerEntries } from '@/lib/colony/economy';
import { getRecruitCapPerTurn, hasBlackoutImmunity, getResearchTargetTurns } from '@/lib/colony/colonyTurn';
import { getEffectiveMaxCount, getEffectiveMaxPop, getBuildingCostProfile, getRecruitCostPerPop, getFullStaffingPlan, RECRUIT_BASE_COST } from '@/lib/colony/costs';
import { starUpkeepView, getBuildingArtSrc } from '@/lib/colony/starBuildings';
import { getPlanetGoodName } from '@/data/planetGoods';
import { MATERIAL_NAME_MAP } from '@/data/materialNames';
import { canAffordStarItems, firstMissingStarItems, formatStarItemCost, getStarItemNeeds } from '@/lib/starTech/inventory';
import { UNLOCK_COST } from '@/hooks/colony/useColonyBase';
import { EXPEDITION_UNLOCK_COUNT } from '@/data/colony/expeditions';
import { getThumbPath } from '@/lib/assetThumb';
import { Home, Users, Wrench, Play, UserPlus, FlaskConical, Crown, Trophy, Rocket, Images } from 'lucide-react';
import WonderPanel from './WonderPanel';
import ExpeditionPanel from './ExpeditionPanel';
import GalleryPanel from './GalleryPanel';
import FeedbackMessage from '../FeedbackMessage';
import StarArt from '../starTech/StarArt';
import { StarItemNeedChip } from '../starTech/StarItemGuide';

// ==================== 辅助函数 ====================

// 原料中文名统一走全局唯一真值 MATERIAL_NAME_MAP（见 data/materialNames.ts）
const MAT_NAMES: Record<string, string> = MATERIAL_NAME_MAP;

function matLabel(id: string): string { return MAT_NAMES[id] || id; }

function getBuffList(planet: PlanetDef): { name: string; desc: string; color: string }[] {
  const list: { name: string; desc: string; color: string }[] = [];
  // 按照文档中的 BUFF 名称
  if (planet.id === 'desert') {
    list.push({ name: '烈日熔炼', desc: '合金建筑（电弧熔炼炉/纳米铸造阵列/星核熔炉）产量 +50%', color: 'text-orange-400' });
    list.push({ name: '烈日光伏', desc: '太阳能阵列发电量 +50%', color: 'text-yellow-400' });
    list.push({ name: '荒漠贫瘠', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生态穹顶）产量 −30%', color: 'text-red-400' });
    list.push({ name: '酷暑制冷', desc: '所有建筑电能消耗 +10%', color: 'text-red-400' });
  } else if (planet.id === 'ocean') {
    list.push({ name: '深海馈赠', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生��穹顶）产量 +60%', color: 'text-green-400' });
    list.push({ name: '港湾贸易', desc: '星际贸易节点与泛星系金融交易所金币收入 +20%', color: 'text-yellow-400' });
    list.push({ name: '水上施工', desc: '所有建筑造价 +20%', color: 'text-amber-400' });
    list.push({ name: '盐雾腐蚀', desc: '所有建筑电能消耗 +20%', color: 'text-red-400' });
  } else if (planet.id === 'polar') {
    list.push({ name: '极光星尘', desc: '星尘捕获网与共鸣尖塔产出 +30%', color: 'text-purple-400' });
    list.push({ name: '低温超导', desc: '科研所需回合 −1', color: 'text-blue-400' });
    list.push({ name: '热能消耗', desc: '每位殖民者每回合多消耗 1 食物', color: 'text-red-400' });
    list.push({ name: '冰封基建', desc: '所有建筑多花 1 回合建造', color: 'text-amber-400' });
  } else if (planet.id === 'arid') {
    list.push({ name: '熔岩炼金', desc: '合金建筑（电弧熔炼炉/纳米铸造阵列/星核熔炉）产量 +60%', color: 'text-orange-400' });
    list.push({ name: '地脉黄金', desc: '贵金属提取器与地核熔炼厂黄金产出 +60%', color: 'text-yellow-400' });
    list.push({ name: '不毛之地', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生态穹顶）产量 −20%', color: 'text-red-400' });
    list.push({ name: '漫天沙尘', desc: '太阳能阵列发电量 −20%', color: 'text-red-400' });
  } else if (planet.id === 'terran') {
    list.push({ name: '文明摇篮', desc: '殖民地开局人口上限 10，自带 5 位殖民者', color: 'text-green-400' });
    list.push({ name: '温和日照', desc: '太阳能阵列发电量 +20%', color: 'text-yellow-400' });
    list.push({ name: '环保红线', desc: '所有建筑造价 +10%', color: 'text-amber-400' });
    list.push({ name: '贫矿地壳', desc: '合金建筑（电弧熔炼炉/纳米铸造阵列/星核熔炉）产量 −20%', color: 'text-red-400' });
  } else if (planet.id === 'alpine') {
    list.push({ name: '苍穹智识', desc: '研究实验室与量子实验室产出 +80%', color: 'text-purple-400' });
    list.push({ name: '地脉碳矿', desc: '碳沉积采集器与碳基合成器碳块产出 +40%', color: 'text-yellow-400' });
    list.push({ name: '山地高昂', desc: '所有建筑造价 +20%', color: 'text-amber-400' });
    list.push({ name: '山峰蔽日', desc: '太阳能阵列发电量 −20%', color: 'text-red-400' });
  } else if (planet.id === 'savannah') {
    list.push({ name: '地底油海', desc: '碳氢化合物泵站与地壳深钻平台石油产出 +80%', color: 'text-amber-400' });
    list.push({ name: '旷野日照', desc: '太阳能阵列发电量 +20%', color: 'text-yellow-400' });
    list.push({ name: '旱季饥荒', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生态穹顶）产量 −20%', color: 'text-red-400' });
    list.push({ name: '地广人稀', desc: '所有建筑多花 1 回合建造', color: 'text-amber-400' });
  } else if (planet.id === 'tropical') {
    list.push({ name: '雨林丰收', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生态穹顶）产量 +60%', color: 'text-green-400' });
    list.push({ name: '碳木丛生', desc: '碳沉积采集器与碳基合成器碳块产出 +100%', color: 'text-yellow-400' });
    list.push({ name: '丛林施工', desc: '所有建筑造价 +20%', color: 'text-amber-400' });
    list.push({ name: '浓云密布', desc: '太阳能阵列发电量 −30%', color: 'text-red-400' });
  } else if (planet.id === 'tundra') {
    list.push({ name: '量子永冻', desc: '量子谐振器与晶格锻炉量子簇产出 +60%', color: 'text-purple-400' });
    list.push({ name: '暗质潜藏', desc: '暗物质捕获阱与压缩阱产出 +60%', color: 'text-purple-400' });
    list.push({ name: '苦寒征召', desc: '招募每人口费用增加 500 金币', color: 'text-red-400' });
    list.push({ name: '冻土贫瘠', desc: '食物建筑（气雾栽培舱/蛋白质重组塔/生态穹顶）产量 −10%', color: 'text-red-400' });
  } else if (planet.id === 'ruin') {
    list.push({ name: '文明遗珍', desc: '开局拥有纳米铸造阵列、碳基材料合成器、暗物质压缩阱各一座', color: 'text-cyan-400' });
    list.push({ name: '古城穹庐', desc: '每栋居住舱额外提供 3 人口上限', color: 'text-slate-400' });
    list.push({ name: '废墟清障', desc: '所有建筑多花 1 回合建造', color: 'text-amber-400' });
    list.push({ name: '电网老化', desc: '所有建筑电能消耗 +10%', color: 'text-red-400' });
  }
  return list;
}

// 建筑效果/产出描述的唯一真值在 data/colony/buildings.ts 的 getBuildingEffect
// （历史上本文件另有一份 getOutputDesc，与它给出的人口上限/量子实验室文案互相矛盾；
//  现已合并——数值全部读 BuildingDef，科技解锁提示与建筑卡片显示同一份文本）。

const CAT_COLORS: Record<string, string> = {
  housing: 'bg-blue-900/30 text-blue-400', food: 'bg-green-900/30 text-green-400',
  alloy: 'bg-slate-700/50 text-slate-300', stardust: 'bg-purple-900/30 text-purple-400',
  trade: 'bg-yellow-900/30 text-yellow-400', material: 'bg-amber-900/30 text-amber-400',
  functional: 'bg-cyan-900/30 text-cyan-400', shipyard: 'bg-teal-900/30 text-teal-300',
  starTech: 'bg-cyan-900/40 text-cyan-200',
};
const CAT_LABELS: Record<string, string> = {
  housing: '居住', food: '食物', alloy: '合金', stardust: '星尘', trade: '贸易', material: '原料', functional: '功能', shipyard: '船坞', power: '电能',
  starTech: '深空制造',
};

// 星工科技阶段徽章（材料基座紫 / 集成总则青 / 中心建设金 / 尖端攻关玫红）
const STAR_PHASE_BADGE: Record<StarTechPhase, string> = {
  材料基座: 'bg-violet-900/30 text-violet-300 border-violet-700/40',
  集成总则: 'bg-cyan-900/30 text-cyan-300 border-cyan-700/40',
  中心建设: 'bg-amber-900/30 text-amber-300 border-amber-700/40',
  尖端攻关: 'bg-fuchsia-900/30 text-fuchsia-300 border-fuchsia-700/40',
};

function StarPhaseBadge({ phase }: { phase: StarTechPhase }) {
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded border ${STAR_PHASE_BADGE[phase] || 'bg-slate-800 text-slate-300 border-slate-600'}`}>
      {phase}
    </span>
  );
}

/** 星工样件 / 星工实物的「现有/需要」逐项展示（唯一读取 = lib/starTech/inventory.getStarItemNeeds；空成本不渲染）。 */
function StarItemNeedList({ industry, cost, label }: { industry: StarIndustryState; cost?: StarItemCost; label: string }) {
  const rows = getStarItemNeeds(industry, cost ?? {});
  if (rows.length === 0) return null;
  return (
    <>
      <span className="text-xs text-slate-500 self-center">{label}</span>
      {rows.map((row) => (
        <StarItemNeedChip key={row.id} line={row} />
      ))}
    </>
  );
}

/** 星工建筑还没有真实美术：统一用 StarArt 占位，并给读屏保留建筑名。
 *  sizeClass 与同位置旧建筑图对齐：可建造大卡 80/250、已建成/分组小卡 60/80；
 *  星工页生产线卡仍按自己的 96/112 槽位（不传 sizeClass）。 */
function StarBuildingArt({ id, name, large = false }: { id: string; name: string; large?: boolean }) {
  const sizeClass = large
    ? 'w-[80px] h-[80px] md:w-[250px] md:h-[250px]'
    : 'w-[60px] h-[60px] md:w-[80px] md:h-[80px]';
  return (
    <span role="img" aria-label={`${name}（星工建筑）`} className="flex-shrink-0">
      <StarArt kind="building" id={id} sizeClass={sizeClass} thumb={!large} />
    </span>
  );
}

// ==================== 组件 ====================

interface ColonyPanelProps {
  ship: Mothership;
  /** 星产库存（`gameState.mining.goods`）：建筑卡片的「消耗/库存/可维持」与星产成本可用性都读它，
   *  数量唯一真值仍是 `mining.goods`（本组件只读不缓存） */
  planetGoods: Record<string, number>;
  /** 星工制造状态（`gameState.starIndustry`）：只用于电力/产出估算把在制批次耗电算进去 */
  starIndustry: StarIndustryState;
  /** 在母舰当前停泊的殖民地星球上建立殖民地（星球类型由星图节点决定，全局一颗） */
  onFoundColony: (nodeId: string, name: string) => { success: boolean; message: string };
  onBuild: (defId: string) => { success: boolean; message: string };
  onRecruitPop: (amount: number) => { success: boolean; message: string };
  onAssignPop: (buildingUid: string, count: number) => { success: boolean; message: string };
  onStartResearch: (techId: string) => { success: boolean; message: string };
  onRecruitLeader: (leaderId: string) => void;
  onUpgradeLeader: (leaderIndex: number) => { success: boolean; message: string };
  onRollAndRecruit: () => void;
  onCancelBuilding: (uid: string) => void;
  onDemolishBuilding: (uid: string) => { success: boolean; message: string };
  // 奇观
  onSelectWonder: (wonderId: string) => { success: boolean; message: string };
  onSubmitWonderResources: () => { success: boolean; message: string };
  onCompleteWonder: () => { success: boolean; message: string };
  canStartWonder: () => { success: boolean; reasons: string[] };
  // 远征
  onStartExpedition: (leaderId: string) => { success: boolean; message: string };
  onPayExpeditionNode: () => { success: boolean; message: string };
  onUnlockUltimate: (leaderId: string) => { success: boolean; message: string };
}

type ColonyTab = 'overview' | 'buildings' | 'population' | 'research' | 'leaders' | 'wonders' | 'expedition' | 'gallery';

function ColonyPanel(props: ColonyPanelProps) {
  const { ship, planetGoods, starIndustry, onFoundColony, onBuild, onRecruitPop, onAssignPop, onStartResearch, onRecruitLeader, onUpgradeLeader, onRollAndRecruit, onCancelBuilding, onDemolishBuilding, onSelectWonder, onSubmitWonderResources, onCompleteWonder, canStartWonder, onStartExpedition, onPayExpeditionNode, onUnlockUltimate } = props;
  const colony = ship.colony;
  const [tab, setTab] = useState<ColonyTab>('overview');
  const [message, setMessage] = useState('');
  const [msgType, setMsgType] = useState<'success' | 'error'>('success');
  const [recruitQty, setRecruitQty] = useState(1);
  const recruitCap = useMemo(() => (colony ? getRecruitCapPerTurn(colony) : 5), [colony]);
  const recruitCostPerPop = useMemo(() => (colony ? getRecruitCostPerPop(colony) : RECRUIT_BASE_COST), [colony]);
  const remainingRecruit = Math.max(0, recruitCap - (colony?.recruitedThisTurn || 0));
  const recruitRollCost = useMemo(() => (colony ? getRecruitRollCost(colony.leaders) : 10), [colony]);
  const [foundName, setFoundName] = useState('');
  const [buildCatFilter, setBuildCatFilter] = useState<string>('housing');
  const [popCatFilter, setPopCatFilter] = useState<string>('all');
  const [liveBuildFilter, setLiveBuildFilter] = useState<string>('housing');
  const [expandedLiveGroups, setExpandedLiveGroups] = useState<Record<string, boolean>>({});
  const showMsg = useCallback((m: string, t: 'success' | 'error') => { setMessage(m); setMsgType(t); setTimeout(() => setMessage(''), 4000); }, []);

  // 科研：稳定随机选项
  const researchOptions = useMemo(() => {
    if (!colony?.techState || colony.techState.currentResearch) return [];
    const available = getAvailableTechs(colony.techState.researched);
    if (available.length > 0) {
      return [...available].sort(() => Math.random() - 0.5).slice(0, 2).map((t) => ({ id: t.id, name: t.name, desc: t.description, cost: t.costRP, turns: getResearchTargetTurns(t.id, colony.planetType), isRepeatable: false, repeatLevel: 0, unlocksBuilding: t.unlocksBuilding, leaderCapBonus: t.leaderCapBonus, costGoods: t.costGoods, costStarItems: t.costStarItems, starPhase: t.starPhase, unlockShips: techUnlockText(t.id) }));
    }
    // 全部研究完：显示循环科技
    const levels = colony.techState.repeatableLevels || {};
    return REPEATABLE_TECHS.map((rt) => ({
      id: rt.id,
      name: rt.name,
      desc: `${rt.description}（已叠加 ${levels[rt.id] || 0} 次）`,
      cost: getRepeatableCost(rt, levels[rt.id] || 0),
      turns: getResearchTargetTurns(rt.id, colony.planetType),
      isRepeatable: true,
      repeatLevel: levels[rt.id] || 0,
    }));
  }, [colony?.techState?.researched, colony?.techState?.currentResearch, colony?.techState?.researchSeed, colony?.techState?.repeatableLevels]);

  // 提前计算活跃建筑的合并视图（必须在条件 return 之前，hooks 顺序不能变）
  const liveBuildings = useMemo(() => (colony?.buildings || []).filter((b: any) => b.active), [colony?.buildings]);
  const pendingBuildings = useMemo(() => (colony?.buildings || []).filter((b: any) => !b.active), [colony?.buildings]);
  const fullStaffingPlan = colony ? getFullStaffingPlan(colony) : null;

  // 计算每个建筑的显示编号（同类建筑按索引01/02...）
  const buildingNumbers = useMemo(() => {
    const nums: Record<string, string> = {};
    const counters: Record<string, number> = {};
    for (const inst of liveBuildings) {
      counters[inst.defId] = (counters[inst.defId] || 0) + 1;
      nums[inst.uid] = String(counters[inst.defId]).padStart(2, '0');
    }
    return nums;
  }, [liveBuildings]);

  // 已建成建筑按类型分组（建筑Tab折叠展示用，不影响人口Tab的实例级分配）
  const groupedLive = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const inst of liveBuildings) {
      const d = getBuildingDef(inst.defId);
      const key = d?.id || inst.defId;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(inst);
    }
    return map;
  }, [liveBuildings]);

  // ===== 未建立殖民地：建立入口在本页签（星球由你在星图上选择并抵达） =====
  if (!colony || colony.phase === 'inactive') {
    const hereNode = getGalaxyNode(ship.galaxy.currentNodeId);
    const herePlanet = hereNode?.type === 'colony' && hereNode.planetId ? getPlanetById(hereNode.planetId) : undefined;
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white">星际殖民</h2>
        {hereNode?.type === 'colony' ? (
          <div className="bg-slate-900/60 border border-emerald-700/40 rounded-xl p-4 md:p-6">
            <h3 className="font-bold text-slate-100 mb-2">在「{herePlanet?.name || hereNode.name}」建立殖民地</h3>
            <p className="text-sm text-slate-400 mb-2">{herePlanet?.description}</p>
            <p className="text-xs text-amber-400 mb-3">需要 {UNLOCK_COST.toLocaleString()} 金币；建立后立刻投入运营（无建设等待期）。全局只能殖民一颗星球。</p>
            <div className="flex flex-col md:flex-row gap-2">
              <input
                value={foundName}
                onChange={(e) => setFoundName(e.target.value.slice(0, 16))}
                placeholder="给殖民地起个名字（3-16 字）"
                className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder-slate-500 min-h-[40px]"
              />
              <button
                onClick={() => { const r = onFoundColony(hereNode.id, foundName); showMsg(r.message, r.success ? 'success' : 'error'); }}
                disabled={ship.gold < UNLOCK_COST}
                className={`px-4 py-2 rounded-lg font-bold text-sm min-h-[40px] ${ship.gold >= UNLOCK_COST ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-slate-700 text-slate-500 cursor-not-allowed'}`}
              >{ship.gold >= UNLOCK_COST ? `建立殖民地（${UNLOCK_COST.toLocaleString()} 金币）` : `金币不足（${UNLOCK_COST.toLocaleString()}）`}</button>
            </div>
            <FeedbackMessage message={message} type={msgType} />
          </div>
        ) : (
          <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-6 text-center">
            <Home size={48} className="mx-auto mb-3 text-slate-600" />
            <p className="text-slate-300 text-sm mb-2">尚未建立殖民地</p>
            <p className="text-slate-500 text-sm mb-2">请先在「星图」页签跃迁到一颗可殖民星球，抵达后回到本页签建立殖民地。</p>
            <p className="text-slate-600 text-xs">星球类型由你抵达的那颗星球决定，全局只能殖民一颗。</p>
          </div>
        )}
      </div>
    );
  }

  // ===== 探索中 =====
  if (colony.phase === 'scouting') {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white">星际殖民</h2>
        <div className="bg-slate-900/60 border border-cyan-700/40 rounded-xl p-6 text-center">
          <Play size={48} className="mx-auto mb-3 text-cyan-400" />
          <p className="text-cyan-400 font-bold text-lg mb-2">殖民地建设中</p>
          <p className="text-slate-300 text-sm">预计 {colony.scoutTurnsRemaining} 回合后完成（旧存档的建设期收尾）</p>
        </div>
      </div>
    );
  }

  // 旧「3 选 1 选择星球」分支已删除：星球在星图 foundColony 时就已确定（不再有 selecting 阶段）

  // ===== 殖民运行中 =====
  const planet = colony.planetType ? getPlanetById(colony.planetType) : null;
  const planetBuffs = planet ? getBuffList(planet) : [];

  const tabs: { id: ColonyTab; label: string; icon: React.ElementType }[] = [
    { id: 'overview', label: '总览', icon: Home },
    { id: 'buildings', label: '建筑', icon: Wrench },
    { id: 'population', label: '人口', icon: Users },
    { id: 'research', label: '科研', icon: FlaskConical },
    { id: 'leaders', label: '领袖', icon: Crown },
    { id: 'wonders', label: '奇观', icon: Trophy },
    { id: 'expedition', label: '远征', icon: Rocket },
    { id: 'gallery', label: '图鉴', icon: Images },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {colony.planetType && <img src={`/planets/${colony.planetType}.webp`} alt={planet?.name} className="w-16 h-16 rounded-xl object-cover border border-slate-700 flex-shrink-0" />}
        <div>
          <h2 className="text-xl font-bold text-white">星际殖民 · {colony.planetName}</h2>
          <p className="text-sm text-slate-400">星球类型：{planet?.name || '未知'} | 人口：{colony.population.total}/{colony.population.cap} | 空闲：{colony.population.available}</p>
        </div>
      </div>

      {/* 标签栏：移动端独立横向滑块（同星际贸易），不拖动整页 */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto scrollbar-hide">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (<button key={t.id} onClick={() => setTab(t.id)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-1.5 ${tab === t.id ? 'bg-cyan-600 text-white' : 'bg-slate-800/60 text-slate-400 hover:bg-slate-700'}`}>
            <Icon size={14} />{t.label}</button>);
        })}
      </div>

      <FeedbackMessage message={message} type={msgType} />

      {/* ===== 总览 ===== */}
      {tab === 'overview' && (
        <div className="space-y-3">
          {planet && (
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
              <h4 className="font-bold text-slate-200 mb-1">{planet.name}</h4>
              <p className="text-sm text-slate-400 mb-3">{planet.description}</p>
              <div className="space-y-1">
                {planetBuffs.map((bf, i) => (
                  <p key={i} className="text-sm">
                    <span className={bf.color + ' font-bold'}>{bf.name}</span>
                    <span className="text-slate-400 ml-2">{bf.desc}</span>
                  </p>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3 text-center">
              <p className="text-sm text-slate-500">已建成</p>
              <p className="text-lg font-bold text-cyan-400">{liveBuildings.length}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3 text-center">
              <p className="text-sm text-slate-500">建造中</p>
              <p className="text-lg font-bold text-yellow-400">{pendingBuildings.length}</p>
            </div>
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3 text-center">
              <p className="text-sm text-slate-500">人口上限</p>
              <p className="text-lg font-bold text-purple-400">{colony.population.cap}</p>
            </div>
          </div>
          {/* 电能状态 */}
          {(() => {
            const power = computeColonyPower(colony, { relics: ship.relics, permaBonuses: ship.galaxy?.permaBonuses || [], starIndustry });
            const netPwr = (colony.energy ?? 0);
            const hasL22Lv3 = hasBlackoutImmunity(colony);
            return (
              <div className={`rounded-xl p-4 border ${netPwr < 0 ? 'bg-red-900/30 border-red-700/50' : 'bg-slate-900/60 border-slate-700'}`}>
                <div className="flex justify-between items-center">
                  <div>
                    <p className="text-sm font-bold text-slate-300">⚡ 电能</p>
                    <p className="text-xs text-slate-500">
                      发电 {power.gen}{power.planetGenMult !== 1 ? ` (星球${(Math.round((power.planetGenMult - 1) * 100) > 0 ? '+' : '')}${Math.round((power.planetGenMult - 1) * 100)}%)` : ''}
                      {' − '}消耗 {power.use}{power.l21Pct > 0 ? ` (L21 -${Math.round(power.l21Pct*100)}%)` : ''}{power.starUsePct > 0 ? ` (菌丝保温层 -${Math.round(power.starUsePct*100)}%)` : ''}{power.planetUseMult !== 1 ? ` (星球×${power.planetUseMult})` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-xl font-bold ${netPwr < 0 ? 'text-red-400' : 'text-green-400'}`}>{netPwr >= 0 ? '+' : ''}{netPwr}</p>
                    {netPwr < 0 && (
                      <p className="text-xs text-red-400 mt-1">
                        {hasL22Lv3 && (colony.blackoutGuardTurns || 0) > 0
                          ? `⚠ 停电中（余晖脉冲保护，剩余 ${colony.blackoutGuardTurns} 回合）`
                          : '⚠ 停电：所有建筑停工'}
                      </p>
                    )}
                  </div>
                </div>
                {/* 发电来源明细（加成来源分解，同产出汇总口径） */}
                {power.buildings.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-700/50 space-y-0.5">
                    {/* **同类折叠**：同类型建筑合并成一行 `名称×N: 合计（基础合计 | 加成）`，
                        与下面的「每回合产出」同一个口径（那边早就合并了，这里是发电漏了）。
                        合并口径的唯一真值 = lib/colony/economy.mergePowerEntries（纯函数）。 */}
                    {mergePowerEntries(power.buildings).map((m) => {
                      const bd = getBuildingDef(m.defId);
                      // 来源拆解唯一真值：lib/colony/economy.getBuildingSourceBreakdown（发电与产出同一函数，
                      // 百分比一律小数 → 显示时 ×100；勿在此手写字段，否则新增加成又会漏）
                      const parts = [
                        m.count > 1 ? `基础合计${m.base}` : `基础${m.base}`,
                        ...getBuildingSourceBreakdown(m.sample).map((l) =>
                          l.pct !== 0
                            ? `${l.label}${Math.round(l.pct * 100) > 0 ? '+' : ''}${Math.round(l.pct * 100)}%`
                            : `${l.label}+${l.value}`
                        ),
                      ];
                      return (
                        <p key={`${m.defId}|${m.sample.uid}`} className="text-xs text-slate-500 flex flex-wrap items-baseline gap-x-1">
                          <span>
                            {bd?.name || '未知建筑'}
                            {m.count > 1 ? `×${m.count}` : ''}:
                          </span>
                          <span className="text-cyan-400">+{m.value}</span>
                          <span className="text-slate-600">（{parts.join(' | ')}）</span>
                        </p>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
          {/* 产出汇总（统一走 economy 模块估算） */}
          {(liveBuildings.length > 0 || (colony.leaders?.length || 0) > 0) && (() => {
            const eco = computeColonyEconomy(colony, { relics: ship.relics, permaBonuses: ship.galaxy?.permaBonuses || [], starIndustry });
            const MAT_CN: Record<string, string> = MATERIAL_NAME_MAP;
            const OUT_LABEL: Record<string, string> = { food:'食物', alloy:'合金', stardust:'星尘', gold:'金币', research:'科研' };
            const bonusLines: { label: string; value: number; detail: string }[] = [];
            const matLines: { k: string; v: number; detail: string }[] = [];
            // **同类建筑合并成一行**：同类型实例的加成组合必然相同（星球/领袖/循环/量子实验室/永久加成/遗物
            // 都按「类型 + 殖民地」取，与入驻人口无关，只有基础值不同），所以汇总产出、加成沿用首个实例即可。
            // 不合并的话，建十几座气雾栽培舱就会把明细撑成一大片重复文本（玩家反馈）。
            const merged = new Map<string, { kind: 'material' | 'output'; label: string; name: string; value: number; count: number; extras: string; materialId?: string; isGold: boolean }>();
            for (const e of eco.buildings) {
              const d = getBuildingDef(e.defId);
              if (!d) continue;
              // 来源拆解唯一真值（与总览、发电明细同一函数）——勿在此手写加成字段
              const extras = getBuildingSourceBreakdown(e).map((l) => l.pct !== 0
                ? `${l.label}${Math.round(l.pct * 100) > 0 ? '+' : ''}${Math.round(l.pct * 100)}%`
                : `${l.label}+${l.value}`).join(' ');
              const key = `${e.defId}|${e.materialId || ''}|${e.outputType}`;
              const hit = merged.get(key);
              if (hit) { hit.value += e.value; hit.count += 1; continue; }
              merged.set(key, {
                kind: e.outputType === 'material' && e.materialId ? 'material' : 'output',
                label: OUT_LABEL[e.outputType] || e.outputType,
                name: d.name,
                value: e.value,
                count: 1,
                extras,
                materialId: e.materialId,
                isGold: e.outputType === 'gold',
              });
            }
            for (const m of merged.values()) {
              const head = m.isGold ? `${m.name}${m.count > 1 ? `×${m.count}` : ''}` : `${m.name}${m.count > 1 ? `×${m.count}` : ''}:${m.value}`;
              const detail = [head, m.extras].filter(Boolean).join(' ');
              if (m.kind === 'material') matLines.push({ k: m.materialId || '', v: m.value, detail });
              else bonusLines.push({ label: m.label, value: m.value, detail });
            }
            // 聚合同类
            const agg: Record<string, {value:number;details:string[]}> = {};
            for (const bl of bonusLines) {
              if (!agg[bl.label]) agg[bl.label] = {value:0,details:[]};
              agg[bl.label].value += bl.value;
              agg[bl.label].details.push(bl.detail);
            }
            const aggMat: Record<string, {value:number;details:string[]}> = {};
            for (const ml of matLines) {
              const cn = MAT_CN[ml.k] || ml.k;
              if (!aggMat[cn]) aggMat[cn] = {value:0,details:[]};
              aggMat[cn].value += ml.v;
              aggMat[cn].details.push(ml.detail);
            }
            return (
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3">
              <h4 className="text-sm font-bold text-slate-400 mb-2">每回合产出</h4>
              <div className="space-y-1 text-sm">
                {Object.entries(agg).map(([k,v]) => (
                  <div key={k} className="flex flex-wrap items-baseline gap-x-1">
                    <span className="text-slate-500">{k}:</span>
                    <span className={k==='食物'?'text-green-400':k==='合金'?'text-slate-300':k==='星尘'?'text-purple-400':k==='金币'?'text-yellow-400':'text-cyan-400'}>+{v.value}</span>
                    <span className="text-slate-600">（{v.details.join(' | ')}）</span>
                  </div>
                ))}
                {Object.entries(aggMat).map(([k,v]) => (
                  <div key={k} className="flex flex-wrap items-baseline gap-x-1">
                    <span className="text-slate-500">{k}:</span>
                    <span className="text-amber-400">+{v.value}</span>
                    <span className="text-slate-600">（{v.details.join(' | ')}）</span>
                  </div>
                ))}
                {/* 领袖每回合特效（不来自建筑，单独列出以免与产出明细混淆） */}
                {(eco.leaderPerTurn.research > 0 || eco.leaderPerTurn.stardust > 0 || Object.keys(eco.leaderPerTurn.materials).length > 0 || eco.leaderPerTurn.randomMats > 0) && (
                  <div className="flex flex-wrap items-baseline gap-x-1">
                    <span className="text-slate-500">领袖特效:</span>
                    <span className="text-cyan-400">
                      {[
                        eco.leaderPerTurn.research > 0 ? `科研+${eco.leaderPerTurn.research}` : '',
                        eco.leaderPerTurn.stardust > 0 ? `星尘+${eco.leaderPerTurn.stardust}` : '',
                        ...Object.entries(eco.leaderPerTurn.materials).map(([mid, n]) => `${MAT_CN[mid] || mid}+${n}`),
                        eco.leaderPerTurn.randomMats > 0 ? `随机原料+${eco.leaderPerTurn.randomMats}（结算时掷骰）` : '',
                      ].filter(Boolean).join(' | ')}
                    </span>
                  </div>
                )}
                {/* 遗物每回合特效（如考古遗物「未完成的镜」，不来自建筑，单独列出） */}
                {eco.relicPerTurn.research > 0 && (
                  <div className="flex flex-wrap items-baseline gap-x-1">
                    <span className="text-slate-500">遗物特效:</span>
                    <span className="text-purple-300">科研+{eco.relicPerTurn.research}</span>
                  </div>
                )}
                {Object.keys(agg).length===0 && Object.keys(aggMat).length===0
                  && eco.leaderPerTurn.research === 0 && eco.leaderPerTurn.stardust === 0
                  && Object.keys(eco.leaderPerTurn.materials).length === 0 && eco.leaderPerTurn.randomMats === 0
                  && eco.relicPerTurn.research === 0
                  && <span className="text-slate-500">暂无产出（建筑无人入驻）</span>}
              </div>
              <div className="text-sm text-red-400 mt-2">
                {`食物消耗: -${eco.foodCost} (每人${eco.foodPerPop})`}
              </div>
            </div>
            );
          })()}
            {/* 星球 16:9 地貌图 */}
            {colony.planetType && (
              <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3">
                <img
                  src={`/planet-landscape/${colony.planetType}.webp`}
                  alt={planet?.name || '星球地貌'}
                  onError={(e) => { (e.target as HTMLImageElement).parentElement!.style.display='none'; }}
                  className="w-full aspect-video object-cover rounded-lg border border-slate-700"
                />
              </div>
            )}
        </div>
      )}

      {/* ===== 建筑 ===== */}
      {tab === 'buildings' && (() => {
        // 每回合产出（统一走 economy 模块估算，金币取区间中值）
        const liveEco = computeColonyEconomy(colony, { relics: ship.relics, permaBonuses: ship.galaxy?.permaBonuses || [], starIndustry });
        const ecoByUid = new Map(liveEco.buildings.map((e) => [e.uid, e]));
        // 船坞入驻状态（唯一真值 dockStaffStatuses，按 uid 取；非船坞建筑查不到 = undefined）
        const dockStaffByUid = new Map(dockStaffStatuses(colony).map((s) => [s.uid, s]));
        const OUT_UN: Record<string, string> = { food: '食物', alloy: '合金', stardust: '星尘', gold: '金币', research: '科研' };
        const MAT_UN: Record<string, string> = MATERIAL_NAME_MAP;
        // 计算单个建筑实例产出（返回 {v, un, detail}，未达标返回 null）
        const calcLiveOut = (inst: any, def: any): { v: number; un: string; detail: string } | null => {
          if (inst.assignedPop < def.minPop || !def.outputType) return null;
          const e = ecoByUid.get(inst.uid);
          if (!e || e.value <= 0) return null;
          const un = e.outputType === 'material' ? (MAT_UN[e.materialId || ''] || e.materialId || '') : (OUT_UN[e.outputType] || e.outputType);
          let detail = '';
          if (e.outputType !== 'gold') detail += `${e.base}`;
          // 来源拆解唯一真值（同总览与明细行）
          for (const l of getBuildingSourceBreakdown(e)) {
            detail += l.pct !== 0
              ? `${l.label}${Math.round(l.pct * 100) > 0 ? '+' : ''}${Math.round(l.pct * 100)}%`
              : `${l.label}+${l.value}`;
          }
          return { v: e.value, un, detail };
        };
        // 渲染单个建筑实例卡片（折叠展开态复用）
        const renderLiveCard = (inst: any, def: any, num?: string) => {
          // 入驻槽位上限走唯一真值 getEffectiveMaxPop（含领袖 popCapBonus 扩展；人口页与分配校验同源）
          const effMaxPop = getEffectiveMaxPop(def.id, colony);
          const maxLabel = effMaxPop > 0 ? `入驻 ${inst.assignedPop}/${effMaxPop}${def.minPop > 0 ? ` (最小${def.minPop}人)` : ''}` : `入驻 ${inst.assignedPop}`;
          const catTag = <span className={`text-xs ${CAT_COLORS[def.category] || 'bg-slate-600 text-white'} px-1.5 py-0.5 rounded mr-1`}>{CAT_LABELS[def.category] || def.category}</span>;
          const lo = calcLiveOut(inst, def);
          const liveOut = lo ? `产出: ${lo.v} ${lo.un}/回合 (${lo.detail})` : '';
          // 船坞未入驻（或入驻不足）时的中文告警：文案与判据来自 lib/battle/shipyard.dockStaffText，
          // 本组件不重算（船坞没入驻 → 机库的「下单建造」会被 canBuild 挡住，这里给出同一句话的出处）
          const dockStatus = def.category === 'shipyard' ? dockStaffByUid.get(inst.uid) : undefined;
          const dockStaffWarn = dockStatus && !dockStatus.staffed ? dockStaffText(dockStatus) : '';
          // 星产建筑：每回合吃料 / 库存 / 可维持（唯一出口 = lib/colony/starBuildings.starUpkeepView）
          const upkeep = starUpkeepView(colony, planetGoods, def.id);
          return (
            <div key={inst.uid} className="bg-slate-900/60 border border-green-700/40 rounded-lg p-3 mb-2 flex justify-between items-center gap-3">
              {def.category === 'starTech' ? (
                <StarBuildingArt id={def.id} name={def.name} />
              ) : (
                <img
                  src={getThumbPath(getBuildingArtSrc(def.id))}
                  alt={def.name}
                  onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                  className="w-[60px] h-[60px] md:w-[80px] md:h-[80px] rounded-lg object-cover border border-slate-700 flex-shrink-0"
                />
              )}
              <div className="flex-1 min-w-0">
                {catTag}
                <span className="text-sm text-green-300 font-bold">{def.name}{num ? <span className="text-slate-500 ml-1">{num}</span> : ''}</span>
                <span className="text-sm text-slate-500 ml-2">{maxLabel}</span>
                {liveOut && <span className="text-sm text-cyan-400 ml-2">{liveOut}</span>}
                {!liveOut && dockStaffWarn && (
                  <span className="text-sm text-red-400 ml-2">⚠ {dockStaffWarn}</span>
                )}
                {!liveOut && !dockStaffWarn && def.minPop > 0 && inst.assignedPop > 0 && inst.assignedPop < def.minPop && (
                  <span className="text-sm text-red-400 ml-2">⚠ 人口不足（需≥{def.minPop}人）</span>
                )}
                {!liveOut && !dockStaffWarn && !(def.minPop > 0 && inst.assignedPop > 0 && inst.assignedPop < def.minPop) && <span className="text-sm text-slate-600 ml-2">{getBuildingEffect(def)}</span>}
                {def.powerConsumption !== undefined && def.powerConsumption > 0 && (
                  <span className="text-sm text-amber-500 ml-2">⚡ {def.powerConsumption}</span>
                )}
                {/* 星产供料：可维持 <2 回合或已停摆 → 红字（N2 要求） */}
                {upkeep && (
                  <div className={`mt-0.5 text-xs ${upkeep.tone === 'warn' ? 'text-red-400' : 'text-cyan-300'}`}>
                    {upkeep.text}
                  </div>
                )}
              </div>
              <button onClick={() => { const r = onDemolishBuilding(inst.uid); showMsg(r.message, r.success ? 'success' : 'error'); }} className="px-2 py-1 bg-red-700 hover:bg-red-600 rounded text-xs font-bold flex-shrink-0">拆除</button>
            </div>
          );
        };
        return (
        <div className="space-y-3">
          {/* 可建造列表 */}
          <div>
            <h4 className="text-sm font-bold text-cyan-400 mb-2">建造新建筑</h4>
            <div className="flex flex-wrap gap-1 mb-3">
              {['housing','food','alloy','stardust','trade','material','functional','shipyard','power','starTech'].map((cat) => (
                <button key={cat} onClick={() => setBuildCatFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-sm font-bold transition-colors ${buildCatFilter === cat ? 'bg-cyan-600 text-white' : 'bg-slate-700/80 text-slate-400 hover:bg-slate-600'}`}>
                  {cat === 'all' ? '全部' : (CAT_LABELS[cat] || cat)}
                </button>
              ))}
            </div>
            {getBuildableBuildings(colony.techState?.researched || []).filter((d) => d.category === buildCatFilter).map((def) => {
              const count = colony.buildings.filter((b) => b.defId === def.id).length;
              const effMaxCount = getEffectiveMaxCount(def, colony);
              const limited = !!(effMaxCount && count >= effMaxCount);
              const cost = getBuildingCostProfile(def, colony);
              // 星工实物固定整件（cost.starItems 不乘 costMult）；空成本时 firstMissingStarItems 返回 null
              const missingStar = firstMissingStarItems(starIndustry, cost.starItems);
              return (
                <div key={def.id} className={`bg-slate-900/60 border rounded-lg p-3 mb-2 flex gap-3 ${limited ? 'opacity-50 border-slate-800' : 'border-slate-700'}`}>
                  {def.category === 'starTech' ? (
                    <StarBuildingArt id={def.id} name={def.name} large />
                  ) : (
                    <img
                      src={getBuildingArtSrc(def.id)}
                      alt={def.name}
                      onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                      className="w-[80px] h-[80px] md:w-[250px] md:h-[250px] rounded-lg object-cover border border-slate-700 flex-shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <span className={`text-sm ${CAT_COLORS[def.category] || 'text-slate-500'} px-1.5 py-0.5 rounded mr-1`}>{CAT_LABELS[def.category] || def.category}</span>
                        <span className="text-sm text-slate-200 font-bold">{def.name}</span>
                        <span className="text-sm text-cyan-400 ml-2">{getBuildingEffect(def)}</span>
                      </div>
                      <button onClick={() => { const r = onBuild(def.id); showMsg(r.message, r.success ? 'success' : 'error'); }}
                        disabled={limited || !!missingStar}
                        title={limited ? '已达上限' : (missingStar ?? undefined)}
                        className="px-3 py-1.5 bg-cyan-700 hover:bg-cyan-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-sm font-bold text-white">
                        {limited ? '已达上限' : missingStar ? '星工实物不足' : '建造'}
                      </button>
                    </div>
                    <p className="text-sm text-slate-500 mb-1">{def.description}</p>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                    <span className={ship.gold >= cost.gold ? 'text-yellow-400' : 'text-red-400'}>
                      金币 {cost.gold.toLocaleString()}{cost.costMult !== 1 ? <span className="text-slate-600"> (基础{def.costGold.toLocaleString()} ×{cost.costMult.toFixed(2)})</span> : ''}{!ship.gold || ship.gold < cost.gold ? ' (不足)' : ''}
                    </span>
                    {def.costAlloy && (
                      <span className={ship.alloy >= cost.alloy ? 'text-slate-300' : 'text-red-400'}>
                        合金 {ship.alloy}/{cost.alloy}{ship.alloy < cost.alloy ? ' (不足)' : ''}
                      </span>
                    )}
                    {/* 原料成本 */}
                    {def.costMaterials && Object.keys(def.costMaterials).map((matId) => {
                      const actualAmt = cost.materials[matId];
                      const have = ship.materials[matId] || 0;
                      const enough = have >= actualAmt;
                      return (
                        <span key={matId} className={enough ? 'text-slate-400' : 'text-red-400'}>
                          {matLabel(matId)} {have}/{actualAmt}{cost.costMult !== 1 ? <span className="text-slate-600"> (×{cost.costMult.toFixed(2)})</span> : ''}{!enough ? ' (不足)' : ''}
                        </span>
                      );
                    })}
                    {/* 星产成本（星产专属建筑才有；可用性读 planetGoods = mining.goods 唯一真值） */}
                    {def.costGoods && Object.entries(def.costGoods).map(([goodId, need]) => {
                      const actualNeed = need || 0;
                      const have = planetGoods[goodId] || 0;
                      const enough = have >= actualNeed;
                      return (
                        <span key={goodId} className={enough ? 'text-cyan-300' : 'text-red-400'}>
                          {getPlanetGoodName(goodId)} {have}/{actualNeed}{!enough ? ' (不足)' : ''}
                        </span>
                      );
                    })}
                    {/* 星工实物（B45~B54）：固定整件，不参与星球/领袖造价倍率 */}
                    <StarItemNeedList industry={starIndustry} cost={cost.starItems} label="星工实物 · 固定整件，不参与折扣" />
                    {/* 工期只显示最终值：唯一真值 costs.getBuildingTurns 已含星球修正与育幼温室（B40）减免，
                        拆开写 (def.buildTurns+delta) 在 B40 生效时会与实际不符 */}
                    <span className="text-slate-600">| {cost.turns}回合</span>
                    {effMaxCount && <span className="text-slate-600">| 上限{effMaxCount} (已建{count})</span>}
                    {!effMaxCount && <span className="text-slate-600">| 已建{count}座</span>}
                    {def.minPop > 0 && (
                      <span className="text-slate-600">
                        | 需要{def.minPop}-{def.maxPop}人入驻
                        {def.category === 'shipyard' ? '（建成后要到「人口」页分配 —— 船坞没入驻就不能下单造舰）' : ''}
                      </span>
                    )}
                    {def.powerConsumption !== undefined && def.powerConsumption > 0 && (
                      <span className="text-amber-500">| ⚡ {def.powerConsumption}</span>
                    )}
                    {def.outputType === 'power' && (
                      <span className="text-cyan-400">| 产出 = {def.baseOutput} + {def.popFactor}×人口</span>
                    )}
                  </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 建造中 */}
          {pendingBuildings.length > 0 && (
            <div>
              <h4 className="text-sm font-bold text-yellow-400 mb-2">建造中</h4>
              {pendingBuildings.map((inst) => {
                const def = getBuildingDef(inst.defId);
                if (!def) return null;
                return (
                  <div key={inst.uid} className="bg-slate-900/60 border border-yellow-700/40 rounded-lg p-3 mb-2 flex justify-between items-center">
                    <div><span className="text-sm text-yellow-300 font-bold">{def.name}</span></div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-yellow-400">{inst.buildProgress}/{getBuildingCostProfile(def, colony).turns} 回合</span>
                      <button onClick={() => onCancelBuilding(inst.uid)} className="px-2 py-1 bg-red-700 hover:bg-red-600 rounded text-xs font-bold">取消</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 已建成（按类型分组折叠） */}
          <div>
            <h4 className="text-sm font-bold text-green-400 mb-2">已建成</h4>
            {liveBuildings.length === 0 && <p className="text-slate-500 text-sm">暂无已建成建筑</p>}
            {/* 类型筛选标签（可点击，角标为类型数） */}
            {liveBuildings.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-3">
                {['housing','food','alloy','stardust','trade','material','functional','shipyard','power','starTech'].map((cat) => (
                  <button key={cat} onClick={() => setLiveBuildFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${liveBuildFilter === cat ? 'bg-green-600 text-white' : 'bg-slate-700/80 text-slate-400 hover:bg-slate-600'}`}>
                    {CAT_LABELS[cat] || cat}
                    <span className="ml-1 opacity-60">({Array.from(groupedLive.entries()).filter(([id]) => getBuildingDef(id)?.category === cat).length})</span>
                  </button>
                ))}
              </div>
            )}
            {Array.from(groupedLive.entries()).filter(([id]) => getBuildingDef(id)?.category === liveBuildFilter).length === 0 && liveBuildings.length > 0 && (
              <p className="text-slate-500 text-sm mb-2">暂无「{CAT_LABELS[liveBuildFilter] || liveBuildFilter}」类型建筑</p>
            )}
            {Array.from(groupedLive.entries())
              .filter(([id]) => getBuildingDef(id)?.category === liveBuildFilter)
              .map(([defId, insts]) => {
                const def = getBuildingDef(defId);
                if (!def) {
                  return insts.map((inst: any) => (
                    <div key={inst.uid} className="bg-slate-900/60 border border-purple-700/40 rounded-lg p-3 mb-2 flex justify-between items-center">
                      <span className="text-sm text-purple-300 font-bold">未知建筑</span>
                      <button onClick={() => { const r = onDemolishBuilding(inst.uid); showMsg(r.message, r.success ? 'success' : 'error'); }} className="px-2 py-1 bg-red-700 hover:bg-red-600 rounded text-xs font-bold">拆除</button>
                    </div>
                  ));
                }
                if (insts.length === 1) return renderLiveCard(insts[0], def);
                const isExpanded = !!expandedLiveGroups[defId];
                const totalPop = insts.reduce((s: number, i: any) => s + (i.assignedPop || 0), 0);
                const totalMax = getEffectiveMaxPop(def.id, colony) > 0 ? getEffectiveMaxPop(def.id, colony) * insts.length : 0;
                let totalOut = '';
                if (def.outputType) {
                  let sumV = 0, sumUn = '';
                  for (const inst of insts) {
                    const lo = calcLiveOut(inst, def);
                    if (lo) { sumV += lo.v; sumUn = lo.un; }
                  }
                  if (sumV > 0) totalOut = `产出: ${sumV} ${sumUn}/回合`;
                }
                return (
                  <div key={defId} className="mb-2">
                    <div className="bg-slate-900/60 border border-green-700/40 rounded-lg p-3 flex justify-between items-center gap-3">
                      {def.category === 'starTech' ? (
                        <StarBuildingArt id={def.id} name={def.name} />
                      ) : (
                        <img
                          src={getThumbPath(getBuildingArtSrc(def.id))}
                          alt={def.name}
                          onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                          className="w-[60px] h-[60px] md:w-[80px] md:h-[80px] rounded-lg object-cover border border-slate-700 flex-shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <span className={`text-xs ${CAT_COLORS[def.category] || 'bg-slate-600 text-white'} px-1.5 py-0.5 rounded mr-1`}>{CAT_LABELS[def.category] || def.category}</span>
                        <span className="text-sm text-green-300 font-bold">{def.name}</span>
                        <span className="text-sm text-cyan-400 ml-2">×{insts.length}</span>
                        {totalMax > 0 && <span className="text-sm text-slate-400 ml-2">入驻 {totalPop}/{totalMax}</span>}
                        {totalOut && <span className="text-sm text-cyan-400 ml-2">{totalOut}</span>}
                        {def.powerConsumption !== undefined && def.powerConsumption > 0 && (
                          <span className="text-sm text-amber-500 ml-2">⚡ {def.powerConsumption * insts.length}</span>
                        )}
                      </div>
                      <button onClick={() => setExpandedLiveGroups({ ...expandedLiveGroups, [defId]: !isExpanded })}
                        className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold text-slate-300 flex-shrink-0">
                        {isExpanded ? '折叠 ▲' : '展开 ▼'}
                      </button>
                    </div>
                    {isExpanded && insts.map((inst: any) => renderLiveCard(inst, def, buildingNumbers[inst.uid]))}
                  </div>
                );
              })}
          </div>
        </div>
      );})()}

      {/* ===== 人口 ===== */}
      {tab === 'population' && (
        <div className="space-y-4">
          <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
            <h4 className="font-bold text-slate-200 mb-3 flex items-center gap-2"><UserPlus size={16} className="text-green-400" />招募人口</h4>
            <p className="text-sm text-slate-400 mb-2">每人口花费 {recruitCostPerPop.toLocaleString()} 金币，每回合最多 {recruitCap} 人（本回合还可招募 <span className="text-green-400 font-bold">{remainingRecruit}</span> 人），当前上限 {colony.population.cap}</p>
            <div className="flex gap-2">
              <input type="number" min={1} max={recruitCap} value={recruitQty}
                onChange={(e) => setRecruitQty(Math.min(recruitCap, Math.max(1, parseInt(e.target.value) || 1)))}
                className="w-16 bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-sm text-slate-200 text-center" />
              <button onClick={() => { const r = onRecruitPop(recruitQty); showMsg(r.message, r.success ? 'success' : 'error'); }}
                disabled={ship.gold < recruitCostPerPop * recruitQty || colony.population.total >= colony.population.cap || remainingRecruit <= 0}
                className="px-4 py-1.5 bg-green-700 hover:bg-green-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-sm font-bold text-white">
                招募 ({(recruitCostPerPop * recruitQty).toLocaleString()}G)
              </button>
            </div>
          </div>

          {/* 人口分配（单独显示每个建筑实例） */}
          <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-200">分配人口到建筑</h4>
                <p className="mt-0.5 text-sm text-slate-400">空闲人口: <span className="text-cyan-400 font-bold">{colony.population.available}</span></p>
              </div>
              <button
                type="button"
                disabled={!fullStaffingPlan?.ok}
                title={fullStaffingPlan?.ok ? '按建筑列表顺序，用空闲人口依次把建筑尽量填满（不会减少已有人口）' : fullStaffingPlan?.reason}
                onClick={() => {
                  if (!fullStaffingPlan?.ok) return;
                  for (const item of fullStaffingPlan.assignments) onAssignPop(item.uid, item.target);
                  showMsg(`一键满员：已分配 ${fullStaffingPlan.totalAdded} 人${fullStaffingPlan.remaining > 0 ? `，仍剩 ${fullStaffingPlan.remaining} 空闲` : ''}`, 'success');
                }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 transition-colors hover:enabled:border-cyan-400/50 hover:enabled:bg-cyan-500/20 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800/50 disabled:text-slate-600"
              >
                <Users size={14} aria-hidden="true" />
                一键满员
              </button>
            </div>
            {fullStaffingPlan && !fullStaffingPlan.ok && (
              <p className="mb-2 text-[11px] leading-relaxed text-slate-500">{fullStaffingPlan.reason}</p>
            )}
            {/* 分类过滤 */}
            <div className="flex flex-wrap gap-1 mb-3">
              {['all','housing','food','alloy','stardust','trade','material','functional','shipyard','power','starTech'].map((cat) => (
                <button key={cat} onClick={() => setPopCatFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-sm font-bold transition-colors ${popCatFilter === cat ? 'bg-cyan-600 text-white' : 'bg-slate-700/80 text-slate-400 hover:bg-slate-600'}`}>
                  {cat === 'all' ? '全部' : (CAT_LABELS[cat] || cat)}
                </button>
              ))}
            </div>
            {liveBuildings.filter((inst) => {
              const d = getBuildingDef(inst.defId);
              if (!d || d.maxPop <= 0) return false;
              if (popCatFilter !== 'all' && d.category !== popCatFilter) return false;
              return true;
            }).map((inst) => {
              const def = getBuildingDef(inst.defId);
              if (!def) return null;
              // 领袖扩展的最大人口
              const effMax = colony ? getEffectiveMaxPop(def.id, colony) : def.maxPop;
              const extended = effMax > def.maxPop;
              const num = buildingNumbers[inst.uid] || '01';
              return (
                <div key={inst.uid} className="flex flex-wrap items-center justify-between gap-2 bg-slate-800/60 rounded-lg p-3 mb-2">
                  <div className="min-w-0">
                    <span className={`text-sm ${CAT_COLORS[def.category] || 'text-slate-500'} px-1 py-0.5 rounded mr-1`}>{CAT_LABELS[def.category]}</span>
                    <span className="text-sm text-slate-200">{def.name}{num}</span>
                    <span className="text-sm text-slate-500 ml-2">({def.minPop > 0 ? `${def.minPop}-` : '0-'}{effMax}人{extended ? <span className="text-amber-400"> 领袖+{(effMax-def.maxPop)}</span> : ''})</span>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <input type="text" inputMode="numeric" pattern="[0-9]*" min={0} max={effMax} value={inst.assignedPop}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9]/g, '');
                        let v = raw === '' ? 0 : Math.max(0, Math.min(effMax, parseInt(raw)));
                        if (v > 0 && v < def.minPop) v = def.minPop;
                        onAssignPop(inst.uid, v);
                      }}
                      className="w-14 bg-slate-800 border border-slate-600 rounded px-2 py-1 text-sm text-cyan-400 text-center font-bold"
                    />
                    <span className="text-sm text-slate-600">/ {effMax}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===== 科研 ===== */}
      {tab === 'research' && colony.techState && (
        <div className="space-y-4">
          <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
            <h4 className="font-bold text-slate-200 mb-2">科研点数: {colony.techState.researchPoints}</h4>
            {colony.techState.currentResearch ? (() => {
              const tid = colony.techState.currentResearch;
              const ct = getTechById(tid) || REPEATABLE_TECHS.find(rt => rt.id === tid);
              const isRp = ct && 'costIncrement' in ct;
              // 战舰科技（T28–T36）「解锁哪些舰船」：从卡牌数据派生（唯一真值 lib/battle/techUnlocks）
              const unlockShips = isRp ? null : techUnlockText(tid);
              const starTech = isRp ? undefined : (ct as ResearchTech | undefined);
              const starPhase = starTech?.starPhase;
              // 样件已在开始研究时一次性扣除，这里不再拿当前库存做「不足」判断
              const starCostText = formatStarItemCost(starTech?.costStarItems);
              return (
                <div className={`rounded-lg p-3 ${isRp ? 'bg-pink-900/20 border border-pink-700/40' : 'bg-yellow-900/20 border border-yellow-700/40'}`}>
                  <p className={`text-sm font-bold flex flex-wrap items-center gap-2 ${isRp ? 'text-pink-400' : 'text-yellow-400'}`}>
                    <span>{isRp ? '🔄 ' : ''}研究中: {ct?.name}</span>
                    {starPhase && <StarPhaseBadge phase={starPhase} />}
                  </p>
                  <p className="text-sm text-slate-400">{isRp ? (ct as any).description : (ct as any)?.description}</p>
                  {starCostText && <p className="text-xs text-slate-400 mt-1">星工样件（启动时已投入，不退还）：{starCostText}</p>}
                  <p className={`text-sm mt-1 ${isRp ? 'text-pink-400' : 'text-yellow-400'}`}>进度: {colony.techState.currentProgress}/{getResearchTargetTurns(tid, colony.planetType)} 回合</p>
                  {!isRp && (ct as any)?.unlocksBuilding && (() => {
                    const bd = getBuildingDef((ct as any).unlocksBuilding);
                    return bd ? <p className="text-sm text-cyan-400 mt-1">🏗 完成后解锁: {bd.name} — {getBuildingEffect(bd)}</p> : null;
                  })()}
                  {!isRp && (ct as any)?.leaderCapBonus && <p className="text-sm text-amber-400 mt-1">👥 领袖上限 +{(ct as any).leaderCapBonus}</p>}
                  {unlockShips && <p className="text-sm text-cyan-400 mt-1">🔓 {unlockShips}</p>}
                </div>
              );            })() : <p className="text-sm text-slate-500">{getAvailableTechs(colony.techState.researched).length === 0 ? '全部科技已研究完毕，可选循环科技。' : '尚未选择研究项目'}</p>}
          </div>
          {!colony.techState.currentResearch && (
            <div>
              <h4 className="text-sm font-bold text-purple-400 mb-2">可选科技</h4>
              <div className="space-y-2">
              {researchOptions.length === 0 && !colony.techState.currentResearch && (
                <p className="text-sm text-slate-500 text-center py-4">所有科技已研究完毕，没有可用科技。</p>
              )}
              {researchOptions.map((tech: any) => {
                const missingStar = firstMissingStarItems(starIndustry, tech.costStarItems ?? {});
                return (
                <div key={tech.id} className={`bg-slate-900/60 border rounded-lg p-4 flex gap-4 ${colony.techState!.researchPoints >= tech.cost ? (tech.isRepeatable ? 'border-pink-700/40' : 'border-purple-700/40') : 'border-slate-800 opacity-50'}`}>
                  {tech.starPhase ? (
                    <StarArt kind="tech" id={tech.id} tier={tech.starPhase === '尖端攻关' ? 3 : tech.starPhase === '中心建设' ? 2 : 1} />
                  ) : (
                    <img
                      src={`/techs/${tech.id}.webp`}
                      alt={tech.name}
                      onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                      className="w-[200px] h-[200px] rounded-lg object-cover border border-slate-700 flex-shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className={`text-base font-bold ${tech.isRepeatable ? 'text-pink-300' : 'text-purple-300'}`}>{tech.name}</span>
                        {tech.isRepeatable && <span className="text-xs px-1.5 py-0.5 rounded bg-pink-900/30 text-pink-400 border border-pink-700/30">循环</span>}
                        {tech.starPhase && <StarPhaseBadge phase={tech.starPhase} />}
                        <span className="text-sm text-slate-500">{tech.turns}回合 · {tech.cost}点</span>
                        {/* 星产消耗（星产科技 T37~T46）：不足标红并在同一行说明（用户裁定「一起显示」）
                            ⚠ `tech` 是 any（研究选项混了循环科技），Object.entries 的 T 会被推成 unknown
                            → 必须显式标 Record<string, number>，否则 `need` 是 unknown 会报 TS2365/TS2322 */}
                        {tech.costGoods && (Object.entries(tech.costGoods as Record<string, number>)).map(([goodId, need]) => {
                          const actualNeed = need || 0;
                          const have = planetGoods[goodId] || 0;
                          const enough = have >= actualNeed;
                          return (
                            <span key={goodId} className={`text-sm ${enough ? 'text-cyan-300' : 'text-red-400'}`}>
                              {getPlanetGoodName(goodId)} {have}/{actualNeed}{!enough ? ' (不足)' : ''}
                            </span>
                          );
                        })}
                        <StarItemNeedList industry={starIndustry} cost={tech.costStarItems} label="星工样件" />
                      </div>
                      <p className="text-sm text-slate-400 mb-2 leading-relaxed">{tech.desc}</p>
                      {tech.unlocksBuilding && (() => {
                        const bd = getBuildingDef(tech.unlocksBuilding);
                        return bd ? <p className="text-sm text-cyan-400">🏗 解锁: {bd.name} — {getBuildingEffect(bd)}</p> : null;
                      })()}
                      {tech.leaderCapBonus && <p className="text-sm text-amber-400 mt-1">👥 领袖上限 +{tech.leaderCapBonus}</p>}
                      {tech.unlockShips && <p className="text-sm text-cyan-400 mt-1">🔓 {tech.unlockShips}</p>}
                    </div>
                    <div className="flex justify-end mt-2">
                      <button onClick={() => { const r = onStartResearch(tech.id); showMsg(r.message, r.success ? 'success' : 'error'); }}
                        disabled={colony.techState!.researchPoints < tech.cost || !!missingStar}
                        title={missingStar ?? (colony.techState!.researchPoints < tech.cost ? '科研点数不足' : undefined)}
                        className={`px-4 py-2 rounded text-sm font-bold text-white transition-colors ${
                          tech.isRepeatable
                            ? 'bg-pink-700 hover:bg-pink-600 disabled:bg-slate-700'
                            : 'bg-purple-700 hover:bg-purple-600 disabled:bg-slate-700'
                        }`}>研究</button>
                    </div>
                  </div>
                </div>
                );
              })}
              </div>
            </div>
          )}
          {colony.techState.researched.length > 0 && (
            <div>
              <h4 className="text-sm font-bold text-green-400 mb-2">已完成 ({colony.techState.researched.length})</h4>
              <div className="flex flex-wrap gap-1.5">
                {colony.techState.researched.map((tid) => {
                  const t = getTechById(tid);
                  const bd = t?.unlocksBuilding ? getBuildingDef(t.unlocksBuilding) : null;
                  const info = bd ? `${bd.name} — ${getBuildingEffect(bd)}` : t?.leaderCapBonus ? `领袖上限+${t.leaderCapBonus}` : '';
                  return <div key={tid} className="text-sm bg-green-900/20 text-green-400 border border-green-700/30 px-2 py-1 rounded" title={info || undefined}>
                    <span className="font-bold">{t?.name || tid}</span>
                    {bd && <span className="text-green-600 ml-1">- {bd.name}</span>}
                    {t?.leaderCapBonus && !bd && <span className="text-green-600 ml-1">- 领袖上限+{t.leaderCapBonus}</span>}
                  </div>;
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== 领袖 ===== */}
      {tab === 'leaders' && (
        <div className="space-y-4">
          {!colony.buildings.some((b) => b.active && b.defId === 'B27') && colony.leaders.length === 0 ? (
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4 text-center">
              <Crown size={32} className="mx-auto mb-2 text-slate-600" />
              <p className="text-sm text-slate-400">需先建造星河议政厅解锁领袖功能</p>
            </div>
          ) : (
            <>
              {/* 招募 */}
              <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
                <h4 className="font-bold text-slate-200 mb-2">招募领袖 ({recruitRollCost}星尘/次)</h4>
                <p className="text-sm text-slate-400 mb-3">当前: {colony.leaders.length}/{colony.leaderCap}</p>
                {!colony.recruitPool ? (
                  <button onClick={() => { onRollAndRecruit(); }}
                    disabled={ship.stardust < recruitRollCost || colony.leaders.length >= colony.leaderCap}
                    className="px-4 py-2 bg-purple-700 hover:bg-purple-600 disabled:bg-slate-700 rounded-lg text-sm font-bold text-white">
                    {colony.leaders.length >= colony.leaderCap ? '已满' : '开始招募'}
                  </button>
                ) : (
                  <div className="space-y-2">
                    {colony.recruitPool.map((ld, i) => {
                      const rc = ld.rarity==='SSR'?'text-amber-400':ld.rarity==='SR'?'text-purple-400':'text-blue-400';
                      const lv1 = ld.levelBonuses[0] || {};
                      const ex1 = ld.levelExtras[0] || {};
                      let skillDesc = '';
                      if (Object.keys(lv1).length>0) {
                        const bids = Object.keys(lv1);
                        if (bids.includes('ALL')) skillDesc = '所有建筑产出+'+lv1.ALL+'%';
                        else if (bids.includes('ALL_MATERIAL')) skillDesc = '所有原料产出+'+lv1.ALL_MATERIAL+'%';
                        else skillDesc = bids.slice(0,3).map(b=>{const bd=getBuildingDef(b);return (bd?.name||b)+'+'+lv1[b]+'%'}).join(', ')+(bids.length>3?'等':'');
                      }
                      if (ex1.researchPerTurn) skillDesc += ' | 研究+'+ex1.researchPerTurn[0]+'-'+ex1.researchPerTurn[1]+'/回合';
                      if (ex1.foodConsumptionDelta) skillDesc += ' | 食物消耗'+ex1.foodConsumptionDelta;
                      if (ex1.freePopEveryTurns) skillDesc += ' | 每'+ex1.freePopEveryTurns+'回合免费1人口';
                      if (ex1.cloneCenterPop) skillDesc += ` | 克隆中心每回合+${ex1.cloneCenterPop}人口（需克隆中心）`;
                      if (ex1.populationCapBonus) skillDesc += ' | 人口上限+'+ex1.populationCapBonus;
                      if (ex1.leaderCapBonus) skillDesc += ' | 领袖上限+'+ex1.leaderCapBonus;
                      if (ex1.popCapBonus) { for (const [bid, n] of Object.entries(ex1.popCapBonus)) { const bd = getBuildingDef(bid); skillDesc += ` | ${bd?.name||bid}每座可入驻${n}人`; } }
                      if (ex1.recruitCostBonus) skillDesc += ` | 招募费用${ex1.recruitCostBonus}`;
                      if (ex1.recruitCapPerTurn) skillDesc += ` | 招募上限+${ex1.recruitCapPerTurn}/回合`;
                      if (ex1.randomMatsPerTurn) skillDesc += ` | 随机原料+${ex1.randomMatsPerTurn}/回合`;
                      if (ex1.leaderCostReduction) skillDesc += ` | 领袖招募费-${ex1.leaderCostReduction}`;
                      if (ex1.b26Mult) skillDesc += ` | 量子实验室×${ex1.b26Mult}`;
                      if (ex1.buildCostReduction) skillDesc += ` | 造价-${ex1.buildCostReduction}%`;
                      if (ex1.stardustPerTurn) skillDesc += ` | 星尘+${ex1.stardustPerTurn}/回合`;
                      if (ex1.darkMatterPerTurn) skillDesc += ` | 暗物质+${ex1.darkMatterPerTurn}/回合`;
                      if (ex1.quantumPerTurn) skillDesc += ` | 量子簇+${ex1.quantumPerTurn}/回合`;
                      if (ex1.powerUseReduction) skillDesc += ' | 所有建筑电能消耗-'+ex1.powerUseReduction+'%';
                      if (ex1.housingPopBonusPct) skillDesc += ` | 穹顶都市/居住舱人口效果+${ex1.housingPopBonusPct}%`;
                      if (ex1.b2CostReduction) skillDesc += ` | 穹顶都市造价-${ex1.b2CostReduction}%`;
                      if (ex1.buildingMaxCountBonus) { for (const [bid, n] of Object.entries(ex1.buildingMaxCountBonus)) { const bd = getBuildingDef(bid); skillDesc += ` | ${bd?.name||bid}可建造+${n}`; } }
                      return (
                        <div key={i} className="bg-slate-800/60 border border-slate-700 rounded-lg p-3 flex justify-between items-center gap-3">
                          <img
                            src={`/leaders/${ld.id}.jpg`}
                            alt={ld.name}
                            onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                            className={`w-[80px] h-[80px] md:w-[250px] md:h-[250px] rounded-lg object-cover flex-shrink-0 border-2 ${ld.rarity==='SSR'?'border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]':ld.rarity==='SR'?'border-purple-400':'border-blue-400'}`}
                          />
                          <div className="flex-1 mr-2 min-w-0">
                            <span className={`text-sm font-bold ${rc}`}>{ld.rarity}级</span>
                            <span className="text-sm text-slate-200 font-bold ml-2">{ld.name}</span>
                            <span className="text-sm text-amber-400 ml-2">· {ld.abilityName}</span>
                            {skillDesc && <span className="text-sm text-slate-500 ml-2">- {skillDesc}</span>}
                            <p className="text-sm text-slate-400 mt-1">{ld.description}</p>
                          </div>
                          <button onClick={() => { onRecruitLeader(ld.id); showMsg('招募成功！', 'success'); }}
                            className="px-3 py-1.5 bg-purple-700 hover:bg-purple-600 rounded text-sm font-bold flex-shrink-0">招募</button>
                        </div>
                      );
                    })}
                    <button onClick={() => { onRollAndRecruit(); }}
                      disabled={ship.stardust < recruitRollCost || colony.leaders.length >= colony.leaderCap}
                      className="text-sm text-purple-400 hover:text-purple-300 disabled:text-slate-600">换一批 ({recruitRollCost}星尘)</button>
                  </div>
                )}
              </div>
              {/* 已有领袖 */}
              {colony.leaders.length > 0 && (
                <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
                  <h4 className="font-bold text-slate-200 mb-2">我的领袖</h4>
                  {colony.leaders.map((l, i) => {
                    const ld = getLeaderDef(l.id);
                    if (!ld) return null;
                    const currBonuses = ld.levelBonuses[l.level-1] || {};
                    const currExtras = ld.levelExtras[l.level-1] || {};
                    // 终极技能是否已解锁（集齐 12 结局后，在远征界面解锁）
                    const ultimateUnlocked = (colony.expeditionUnlocks?.includes(l.id) || false) && !!ld.ultimateSkill;
                    let skillText = '';
                    if (Object.keys(currBonuses).length>0) {
                      const bids = Object.keys(currBonuses);
                      if (bids.includes('ALL')) skillText = `所有建筑产出+${currBonuses.ALL}%`;
                      else if (bids.includes('ALL_MATERIAL')) skillText = `所有原料产出+${currBonuses.ALL_MATERIAL}%`;
                      else skillText = bids.map(b=>{const bd=getBuildingDef(b);return (bd?.name||b)+'+'+currBonuses[b]+'%'}).join(', ');
                    }
                    const parts: string[] = [];
                    if (currExtras.researchPerTurn) parts.push(`研究+${currExtras.researchPerTurn[0]}-${currExtras.researchPerTurn[1]}/回合`);
                    if (currExtras.foodConsumptionDelta) parts.push(`食物消耗${currExtras.foodConsumptionDelta}`);
                    if (currExtras.populationCapBonus) parts.push(`人口上限+${currExtras.populationCapBonus}`);
                    if (currExtras.freePopEveryTurns) parts.push(`每${currExtras.freePopEveryTurns}回合免费1人口`);
                    if (currExtras.cloneCenterPop) parts.push(`克隆中心每回合+${currExtras.cloneCenterPop}人口（需克隆中心）`);
                    if (currExtras.stardustPerTurn) parts.push(`星尘+${currExtras.stardustPerTurn}/回合`);
                    if (currExtras.darkMatterPerTurn) parts.push(`暗物质+${currExtras.darkMatterPerTurn}/回合`);
                    if (currExtras.quantumPerTurn) parts.push(`量子簇+${currExtras.quantumPerTurn}/回合`);
                    if (currExtras.leaderCapBonus) parts.push(`领袖上限+${currExtras.leaderCapBonus}`);
                    if (currExtras.buildCostReduction) parts.push(`造价-${currExtras.buildCostReduction}%`);
                    if (currExtras.popCapBonus) { for (const [bid, n] of Object.entries(currExtras.popCapBonus)) { const bd = getBuildingDef(bid); parts.push(`${bd?.name||bid}每座可入驻${n}人`); } }
                    if (currExtras.recruitCostBonus) parts.push(`招募费用${currExtras.recruitCostBonus}`);
                    if (currExtras.recruitCapPerTurn) parts.push(`招募上限+${currExtras.recruitCapPerTurn}/回合`);
                    if (currExtras.randomMatsPerTurn) parts.push(`随机原料+${currExtras.randomMatsPerTurn}/回合`);
                    if (currExtras.leaderCostReduction) parts.push(`领袖招募费-${currExtras.leaderCostReduction}`);
                    if (currExtras.b26Mult) parts.push(`量子实验室×${currExtras.b26Mult}`);
                    if (currExtras.powerUseReduction) parts.push(`所有建筑电能消耗 -${currExtras.powerUseReduction}%`);
                    if (currExtras.blackoutImmune) parts.push('停电免疫');
                    if (currExtras.housingPopBonusPct) parts.push(`穹顶都市/居住舱人口效果+${currExtras.housingPopBonusPct}%`);
                    if (currExtras.b2CostReduction) parts.push(`穹顶都市造价-${currExtras.b2CostReduction}%`);
                    if (currExtras.b2FlatCap) parts.push(`每座穹顶都市额外+${currExtras.b2FlatCap}人口上限`);
                    if (currExtras.buildingMaxCountBonus) { for (const [bid, n] of Object.entries(currExtras.buildingMaxCountBonus)) { const bd = getBuildingDef(bid); parts.push(`${bd?.name||bid}可建造+${n}`); } }
                    return (
                    <div key={i} className="bg-slate-800/60 border border-slate-700 rounded-lg p-3 mb-2 flex gap-3 items-start">
                      <img
                        src={`/leaders/${ld.id}.jpg`}
                        alt={ld.name}
                        onError={(e) => { (e.target as HTMLImageElement).style.display='none'; }}
                        className={`w-[80px] h-[80px] md:w-[250px] md:h-[250px] rounded-lg object-cover flex-shrink-0 border-2 ${l.rarity==='SSR'?'border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]':l.rarity==='SR'?'border-purple-400':'border-blue-400'}`}
                      />
                      <div className="flex-1 min-w-0">
                      <div className="mb-1 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                        <div className="min-w-0 flex-1">
                          <span className={`text-sm font-bold ${l.rarity==='SSR'?'text-amber-400':l.rarity==='SR'?'text-purple-400':'text-blue-400'}`}>{l.rarity} Lv{l.level}</span>
                          <span className="text-sm text-slate-200 font-bold ml-2">{l.name}</span>
                          <span className="text-sm text-amber-400 ml-2">· {l.abilityName}</span>
                          <span className="text-xs text-cyan-400 ml-2">结局 {(colony.expeditionEndings?.[l.id] || []).length}/{EXPEDITION_UNLOCK_COUNT}</span>
                          {/* 领袖去向：驻守考古遗迹 / 远征中（两者互斥）。与动作层同源：驻守读 findStationedSite（done/collapsed 视为已释放） */}
                          {(() => {
                            const stationedId = findStationedSite(ship.galaxy.archaeology, l.id);
                            if (stationedId) return <span className="text-xs text-purple-300 ml-2">驻守「{getArchaeologySite(stationedId)?.name || stationedId}」</span>;
                            if (colony.expedition?.leaderId === l.id) return <span className="text-xs text-cyan-300 ml-2">远征中</span>;
                            return null;
                          })()}
                          {ultimateUnlocked && ld.ultimateSkill && (
                            <span className="text-xs md:text-sm text-amber-400 font-bold ml-2">· 终极技能「{ld.ultimateSkill.name}」</span>
                          )}
                          <span className="text-sm text-slate-600 ml-2">- {skillText}{parts.length>0?' | '+parts.join(' | '):''}{ultimateUnlocked && ld.ultimateSkill ? ` | ${ld.ultimateSkill.description}` : ''}</span>
                        </div>
                        {l.level < 3 && (() => {
                          // 升级费用按「领袖 id + 当前等级」查专属星工制品（Lv1→2 一阶 / Lv2→3 二阶 ×1）
                          // 校验/扣减同源：lib/starTech/inventory（固定整件，不再收金币/合金/星尘）
                          const cost = getLeaderUpgradeCost(l.id, l.level);
                          if (!cost) return null;
                          const affordable = canAffordStarItems(starIndustry, cost);
                          const missing = firstMissingStarItems(starIndustry, cost);
                          const rows = getStarItemNeeds(starIndustry, cost);
                          return (
                            <div className="flex w-full flex-col gap-1.5 md:ml-2 md:w-auto md:flex-shrink-0 md:items-end">
                              <div className="flex flex-wrap gap-1 md:justify-end">
                                {rows.map((row) => <StarItemNeedChip key={row.id} line={row} />)}
                              </div>
                              <button onClick={() => {
                                if (!affordable) { showMsg(missing || '星工库存不足', 'error'); return; }
                                const r = onUpgradeLeader(i); showMsg(r.message, r.success ? 'success' : 'error');
                              }} disabled={!affordable}
                                title={!affordable ? (missing ?? undefined) : undefined}
                                className="w-full whitespace-normal rounded-lg border border-amber-400/30 bg-amber-600/85 px-3 py-1.5 text-center text-sm font-bold leading-snug text-white transition-colors hover:enabled:bg-amber-500 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-700 md:w-auto md:min-w-[96px]">
                                升级
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                      <p className="text-sm text-slate-400">{ld.description}</p>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===== 奇观 ===== */}
      {tab === 'wonders' && (
        <WonderPanel
          colony={colony}
          researchedCount={colony.techState?.researched?.length || 0}
          hasT25={colony.techState?.researched?.includes('T25') || false}
          conditionsMet={canStartWonder().success}
          shipGold={ship.gold}
          shipAlloy={ship.alloy}
          shipStardust={ship.stardust}
          shipFood={ship.food}
          shipMaterials={ship.materials}
          starIndustry={starIndustry}
          onSelectWonder={onSelectWonder}
          onSubmitResources={onSubmitWonderResources}
          onCompleteWonder={onCompleteWonder}
          onShowMsg={showMsg}
        />
      )}

      {/* ===== 远征（领袖剧情树） ===== */}
      {tab === 'expedition' && (
        <ExpeditionPanel
          colony={colony}
          archaeology={ship.galaxy.archaeology}
          onStartExpedition={onStartExpedition}
          onPayExpeditionNode={onPayExpeditionNode}
          onUnlockUltimate={onUnlockUltimate}
        />
      )}

      {/* ===== 图鉴（远征收集物回顾） ===== */}
      {tab === 'gallery' && <GalleryPanel colony={colony} />}
    </div>
  );
}


export default memo(ColonyPanel);
