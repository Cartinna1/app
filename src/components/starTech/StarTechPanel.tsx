import { memo, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { GameState } from '@/types/game';
import type { BuildingDef, BuildingInstance } from '@/types/colony';
import type {
  StarBuildingId,
  StarProductId,
  StarRecipeDef,
  StarRecipeId,
  StarRecipeInput,
  StarTechId,
  StarTier,
} from '@/types/starTech';
import {
  STAR_BUILDING_BY_ID,
  STAR_BUILDING_IDS,
  STAR_MATERIALS,
  STAR_PRODUCTS,
  STAR_PRODUCT_BY_ID,
  STAR_RECIPE_BY_ID,
  STAR_TECH_BY_ID,
} from '@/data/starTech/index';
import { getMaterialName } from '@/data/materialNames';
import { getPlanetGoodName } from '@/data/planetGoods';
import {
  getStarRecipeLockReason,
  getStarRecipeRequiredTech,
  getStarRecipesForBuilding,
  isStarBuildingId,
} from '@/lib/starTech/gates';
import { getStarStartGate } from '@/lib/starTech/powerGate';
import { getStarItemCount, isStarMaterialId } from '@/lib/starTech/inventory';
import { getStarCodexBuildPlan, type StarCodexBuildPlan } from '@/lib/starTech/codexBuild';
import { getStarLineView } from '@/lib/starTech/view';
import type { StarLinePauseFlag, StarLineView } from '@/lib/starTech/view';
import { getBuildingTurns } from '@/lib/colony/costs';
import type { StarTechActionFeedback } from '@/hooks/useStarTech';
import { AlertTriangle, Check, ChevronRight, Factory, Hammer, Landmark, Lock, Package, Users, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import StarArt from './StarArt';

export interface StarTechPanelProps {
  gameState: GameState;
  onSetRecipe: (uid: string, recipeId: StarRecipeId) => StarTechActionFeedback;
  onStartBatch: (
    uid: string,
    recipeId: StarRecipeId,
    mode: 'single' | 'continuous',
  ) => StarTechActionFeedback;
  onSetLineMode: (uid: string, mode: 'single' | 'continuous') => StarTechActionFeedback;
  onStopLine: (uid: string) => StarTechActionFeedback;
  onStopAll: () => StarTechActionFeedback;
}

type StarTechMainView = 'lines' | 'warehouse' | 'codex';
type WarehouseCategoryId = 'm1' | 'm2' | 'sp1' | 'sp2' | 'sp3';
type StartMode = 'single' | 'continuous';
type LineTone = 'single' | 'continuous' | 'waiting' | 'paused' | 'stop';
type LineFilter = 'all' | 'running' | 'waiting' | 'paused' | 'stopped';

interface StarLineEntry {
  instance: BuildingInstance;
  defId: StarBuildingId;
  def: BuildingDef;
  ordinal: number;
}

interface WarehouseCategory {
  id: WarehouseCategoryId;
  label: string;
  range: string;
  tier: StarTier;
  items: StarRecipeDef[];
}

const STAR_TECH_VIEW_TABS: Array<{ id: StarTechMainView; label: string; icon: LucideIcon }> = [
  { id: 'lines', label: '生产线', icon: Factory },
  { id: 'warehouse', label: '仓库', icon: Package },
  { id: 'codex', label: '图谱', icon: Landmark },
];

/** 仓库五个固定分类：全部渲染，不按科技解锁状态隐藏；本轮只读。 */
const STAR_WAREHOUSE_CATEGORIES: WarehouseCategory[] = [
  { id: 'm1', label: '一阶特材', range: 'M01–M15', tier: 1, items: STAR_MATERIALS.filter((def) => def.tier === 1) },
  { id: 'm2', label: '二阶特材', range: 'M16–M24', tier: 2, items: STAR_MATERIALS.filter((def) => def.tier === 2) },
  { id: 'sp1', label: '一阶制品', range: 'SP01–SP08', tier: 1, items: STAR_PRODUCTS.filter((def) => def.tier === 1) },
  { id: 'sp2', label: '二阶制品', range: 'SP09–SP16', tier: 2, items: STAR_PRODUCTS.filter((def) => def.tier === 2) },
  { id: 'sp3', label: '三阶制品', range: 'SP17–SP24', tier: 3, items: STAR_PRODUCTS.filter((def) => def.tier === 3) },
];

const CODEX_TIERS: StarTier[] = [1, 2, 3];

/** 「建造中」卡片的目标工期（唯一读法）：与 colonyTurn 的完工判定同源 = costs.getBuildingTurns，
 *  含星球修正与育幼温室（B40）的 −1 回合减免；别再直接用 def.buildTurns，否则会出现
 *  面板显示「6/8 回合」、实际第 7 回合就已完工的分叉。 */
function getStarBuildingTargetTurns(gameState: GameState, def: BuildingDef): number {
  const colony = gameState.ships[0]?.colony;
  return colony ? getBuildingTurns(def, colony) : Math.max(1, def.buildTurns);
}

const TIER_META: Record<StarTier, { label: string; text: string; badge: string; border: string; dot: string }> = {
  1: {
    label: '一阶',
    text: 'text-cyan-300',
    badge: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300',
    border: 'border-cyan-500/30',
    dot: 'bg-cyan-400',
  },
  2: {
    label: '二阶',
    text: 'text-violet-300',
    badge: 'border-violet-500/35 bg-violet-500/10 text-violet-300',
    border: 'border-violet-500/30',
    dot: 'bg-violet-400',
  },
  3: {
    label: '三阶',
    text: 'text-amber-300',
    badge: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    border: 'border-amber-500/30',
    dot: 'bg-amber-400',
  },
};

const LINE_TONE_META: Record<LineTone, { badge: string; dot: string; bar: string; text: string }> = {
  single: {
    badge: 'border-blue-500/40 bg-blue-500/10 text-blue-200',
    dot: 'bg-blue-400',
    bar: 'bg-blue-400',
    text: 'text-blue-300',
  },
  continuous: {
    badge: 'border-teal-500/40 bg-teal-500/10 text-teal-200',
    dot: 'bg-teal-400',
    bar: 'bg-teal-400',
    text: 'text-teal-300',
  },
  waiting: {
    badge: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    dot: 'bg-amber-400',
    bar: 'bg-amber-400',
    text: 'text-amber-300',
  },
  paused: {
    badge: 'border-red-500/40 bg-red-500/10 text-red-200',
    dot: 'bg-red-400',
    bar: 'bg-red-400',
    text: 'text-red-300',
  },
  stop: {
    badge: 'border-slate-600/70 bg-slate-800/60 text-slate-300',
    dot: 'bg-slate-500',
    bar: 'bg-slate-500',
    text: 'text-slate-300',
  },
};

const PAUSE_LABELS: Record<StarLinePauseFlag, string> = {
  'paused-materials': '缺料',
  'paused-missing-staff': '缺员',
  'paused-blackout': '停电',
  'paused-inactive': '未完工',
};

const MODE_BUTTONS: Array<{ id: 'stop' | StartMode; label: string }> = [
  { id: 'stop', label: '停机' },
  { id: 'single', label: '单批' },
  { id: 'continuous', label: '连产' },
];

const LINE_FILTERS: Array<{
  id: LineFilter;
  label: string;
  text: string;
  active: string;
  dot: string;
}> = [
  { id: 'all', label: '全部', text: 'text-cyan-100', active: 'border-cyan-400/60 bg-cyan-500/15', dot: 'bg-cyan-300' },
  { id: 'running', label: '运行中', text: 'text-teal-300', active: 'border-teal-400/50 bg-teal-500/10', dot: 'bg-teal-400' },
  { id: 'waiting', label: '等待', text: 'text-amber-300', active: 'border-amber-400/50 bg-amber-500/10', dot: 'bg-amber-400' },
  { id: 'paused', label: '异常', text: 'text-red-300', active: 'border-red-400/50 bg-red-500/10', dot: 'bg-red-400' },
  { id: 'stopped', label: '停机', text: 'text-slate-300', active: 'border-slate-500/70 bg-slate-700/40', dot: 'bg-slate-400' },
];

function getStarLineEntries(gameState: GameState): StarLineEntry[] {
  const buildings = gameState.ships[0]?.colony?.buildings ?? [];
  const indexed: Array<{ instance: BuildingInstance; defId: StarBuildingId }> = [];
  for (const instance of buildings) {
    if (isStarBuildingId(instance.defId)) indexed.push({ instance, defId: instance.defId });
  }
  // 固定建筑顺序 B45→B54；同型多实例依赖稳定排序保留 buildings 中的原顺序，再编号 1号炉/2号炉。
  indexed.sort((a, b) => STAR_BUILDING_IDS.indexOf(a.defId) - STAR_BUILDING_IDS.indexOf(b.defId));
  const seen: Partial<Record<StarBuildingId, number>> = {};
  return indexed.map(({ instance, defId }) => {
    const ordinal = (seen[defId] ?? 0) + 1;
    seen[defId] = ordinal;
    return { instance, defId, def: STAR_BUILDING_BY_ID[defId], ordinal };
  });
}

function getStarInventoryTotal(gameState: GameState): number {
  let total = 0;
  for (const value of Object.values(gameState.starIndustry.materials)) total += value ?? 0;
  for (const value of Object.values(gameState.starIndustry.products)) total += value ?? 0;
  return total;
}

function getInputName(input: StarRecipeInput): string {
  if (input.source === 'raw') return getMaterialName(input.id);
  if (input.source === 'starMaterial') return STAR_RECIPE_BY_ID[input.id].name;
  return getPlanetGoodName(input.id);
}

function getInputMark(input: StarRecipeInput): string {
  if (input.source === 'starMaterial') return STAR_RECIPE_BY_ID[input.id].name.slice(0, 1);
  if (input.source === 'raw') return getMaterialName(input.id).slice(0, 1);
  return getPlanetGoodName(input.id).slice(0, 1);
}

function getInputSourceLabel(input: StarRecipeInput): string {
  if (input.source === 'raw') return '母舰原料';
  if (input.source === 'starMaterial') return '星工特材';
  return '矿点星产';
}

function getInputHave(gameState: GameState, input: StarRecipeInput): number {
  if (input.source === 'raw') return gameState.ships[0]?.materials?.[input.id] ?? 0;
  if (input.source === 'starMaterial') return getStarItemCount(gameState.starIndustry, input.id);
  return gameState.mining.goods[input.id] ?? 0;
}

function getInputTier(input: StarRecipeInput): StarTier | undefined {
  return input.source === 'starMaterial' ? STAR_RECIPE_BY_ID[input.id].tier : undefined;
}

function getLineTone(view: StarLineView): LineTone {
  if (view.paused) return 'paused';
  switch (view.status) {
    case 'single':
      return 'single';
    case 'continuous':
      return 'continuous';
    case 'continuous-waiting':
    case 'stop-after-current':
      return 'waiting';
    default:
      return 'stop';
  }
}

/** 紧凑列表的分组：异常/等待优先，其次在制，其余归停机。 */
function getLineFilterGroup(view: StarLineView): Exclude<LineFilter, 'all'> {
  if (view.paused) return 'paused';
  if (view.status === 'continuous-waiting') return 'waiting';
  if (view.inProduction) return 'running';
  return 'stopped';
}

/** 列表行只给一句短状态；完整的 paused/waiting 原因留在详情。 */
function getCompactLineBadge(view: StarLineView): { label: string; tone: LineTone } {
  if (view.status === 'continuous-waiting' && view.paused) {
    const flag = view.pauseFlags[0];
    return { label: flag ? `等待${PAUSE_LABELS[flag]}` : '等待开工', tone: 'waiting' };
  }
  if (view.paused) {
    const flag = view.pauseFlags[0];
    return { label: flag ? PAUSE_LABELS[flag] : '异常', tone: 'paused' };
  }
  if (view.status === 'single') {
    return { label: `单批 ${view.progress}/${view.turns}`, tone: 'single' };
  }
  if (view.status === 'continuous') {
    return { label: `连产 ${view.progress}/${view.turns}`, tone: 'continuous' };
  }
  if (view.status === 'stop-after-current') {
    return { label: '本批后停机', tone: 'waiting' };
  }
  if (view.status === 'continuous-waiting') {
    return { label: '等待开工', tone: 'waiting' };
  }
  return { label: '停机', tone: 'stop' };
}

function getLineEntryTitle(entry: StarLineEntry): string {
  const isFurnace = entry.defId === 'B45' || entry.defId === 'B46';
  return isFurnace ? `${entry.def.name} · ${entry.ordinal}号炉` : entry.def.name;
}

function getModePlanText(status: StarLineView['status']): string {
  switch (status) {
    case 'single':
      return '单批完成后回到停机';
    case 'continuous':
      return '连产完成后自动尝试下一批';
    case 'continuous-waiting':
      return '条件恢复后下一回合自动尝试下一批';
    case 'stop-after-current':
      return '当前批完成后停机，不再自动续产';
    default:
      return '停机时不扣料、不计耗电';
  }
}

function getModeButtonClass(mode: 'stop' | StartMode, selected: boolean, disabled: boolean): string {
  // 手机端压缩“停机/单批/连产”模式条，把空间让给建筑图与配方图；桌面维持原触达高度。
  const base = 'min-h-[30px] rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors md:min-h-[32px] md:px-2.5 md:py-1';
  if (selected) {
    if (mode === 'single') return `${base} bg-blue-500/25 text-blue-200`;
    if (mode === 'continuous') return `${base} bg-teal-500/25 text-teal-200`;
    return `${base} bg-slate-600/60 text-slate-100`;
  }
  if (disabled) return `${base} cursor-not-allowed text-slate-600`;
  return `${base} text-slate-400 hover:bg-slate-700/50 hover:text-slate-200`;
}

function StarTechGuide({ hasColony }: { hasColony: boolean }) {
  const t47 = STAR_TECH_BY_ID.T47;
  const t48 = STAR_TECH_BY_ID.T48;
  const b45 = STAR_BUILDING_BY_ID.B45;
  const b46 = STAR_BUILDING_BY_ID.B46;
  return (
    <div className="rounded-xl border border-dashed border-cyan-500/30 bg-slate-900/50 p-4 md:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
          <Factory size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-100 md:text-base">还没有星工生产线</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            星工制造需要先建立殖民地，再研究星工科技、建造星工建筑；仓库与图谱可随时查看。
          </p>
        </div>
      </div>
      <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
        <li>
          1. 前往「殖民」页签{hasColony ? '查看现有殖民地' : '建立殖民地'}，准备好科研点、合金与人口。
        </li>
        <li>
          2. 前往「殖民 → 科研」：研究 <b className="text-slate-100">{t47.name}</b>（解锁 {b45.name} 与 15 种一阶特材）；再研究 <b className="text-slate-100">{t48.name}</b>（解锁 {b46.name} 与 9 种二阶特材）。八座星工研究院还需分别研究对应的建设科技。
        </li>
        <li>
          3. 前往「殖民 → 建筑」：建造 <b className="text-slate-100">{b45.name}</b>，完工后安排 {b45.minPop} 人入驻。
        </li>
        <li>
          4. 回到这里选择配方与「单批 / 连产」即可开工；开工耗电与库存门会在这里实时显示。
        </li>
      </ol>
    </div>
  );
}

function StarLineCard({
  gameState,
  entry,
  onSetRecipe,
  onStartBatch,
  onSetLineMode,
  onStopLine,
  onFeedback,
}: {
  gameState: GameState;
  entry: StarLineEntry;
  onSetRecipe: (uid: string, recipeId: StarRecipeId) => StarTechActionFeedback;
  onStartBatch: (uid: string, recipeId: StarRecipeId, mode: StartMode) => StarTechActionFeedback;
  onSetLineMode: (uid: string, mode: StartMode) => StarTechActionFeedback;
  onStopLine: (uid: string) => StarTechActionFeedback;
  onFeedback: (result: StarTechActionFeedback) => void;
}) {
  const { instance, defId, def, ordinal } = entry;
  const uid = instance.uid;
  const view = getStarLineView(gameState, uid);
  const line = gameState.starIndustry.lines[uid];
  const active = instance.active;
  const batch = line?.batch ?? null;
  const recipeId = batch?.recipeId ?? line?.recipeId ?? null;
  const recipe = recipeId ? (STAR_RECIPE_BY_ID[recipeId] ?? null) : null;
  const recipeOptions = getStarRecipesForBuilding(defId);
  const researched = gameState.ships[0]?.colony?.techState?.researched ?? [];
  const isFurnace = defId === 'B45' || defId === 'B46';
  const title = isFurnace ? `${def.name} · ${ordinal}号炉` : def.name;
  const staffEnough = instance.assignedPop >= def.minPop;

  if (!active) {
    const turns = getStarBuildingTargetTurns(gameState, def);
    const done = Math.min(Math.max(0, instance.buildProgress), turns);
    const buildPct = Math.min(100, Math.max(0, Math.round((done / turns) * 100)));
    return (
      <article className="relative min-w-0 overflow-hidden rounded-xl border border-dashed border-slate-700/80 bg-slate-900/50 p-3 md:p-4">
        <div className="flex gap-3 md:gap-4">
          <StarArt kind="building" id={defId} muted />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">{defId}</span>
              <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">建造中 / 未完工</span>
            </div>
            <h3 className="mt-1 text-[15px] font-bold leading-snug text-slate-200 md:text-base">{title}</h3>
            <p className="mt-1 text-[11px] text-slate-400">
              需要 {def.minPop} 人入驻 · 运行耗电 {def.powerConsumption ?? 0}/回合（建成后在制才计）
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full bg-amber-400/60" style={{ width: `${buildPct}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
              建造进度 {done}/{turns} 回合。未完工前只读，不能选择配方或开工。
            </p>
          </div>
        </div>
      </article>
    );
  }

  const recipePickable = view.mode === 'stop' && !view.inProduction;
  const canTryStart = !view.inProduction && recipeId !== null;
  const singleGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'single') : null;
  const continuousGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'continuous') : null;
  const getStartBlockReason = (target: StartMode): string | null => {
    // 在制期间的「单批 / 连产」只切换排程模式，不重新开工，因此不受开工门限制。
    if (view.inProduction) return null;
    if (!recipeId) return '请先选择配方';
    const gate = target === 'single' ? singleGate : continuousGate;
    return gate && !gate.ok ? gate.reason : null;
  };
  const startReasons = Array.from(new Set(
    [getStartBlockReason('single'), getStartBlockReason('continuous')]
      .filter((reason): reason is string => reason !== null),
  ));
  const tone = getLineTone(view);
  const toneMeta = LINE_TONE_META[tone];
  const progressPct = view.turns > 0
    ? Math.max(0, Math.min(100, Math.round((view.progress / view.turns) * 100)))
    : 0;
  const currentRecipeLocked = recipe ? getStarRecipeLockReason(researched, recipe.id) : null;

  return (
    <article className="relative min-w-0 overflow-hidden rounded-xl border border-slate-700/70 bg-gradient-to-br from-slate-900/90 via-slate-900/75 to-slate-950/90 p-3 shadow-lg shadow-black/10 md:p-4">
      <span className={`absolute inset-y-4 left-0 w-[3px] rounded-r ${toneMeta.bar}`} aria-hidden="true" />

      <div className="flex gap-3 md:gap-4">
        <StarArt kind="building" id={defId} sizeClass="w-28 h-28 md:w-36 md:h-36" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">{defId}</span>
                <span className="text-[10px] text-slate-500">{isFurnace ? '材料基座' : '研究院'}</span>
              </div>
              <h3 className="mt-1 text-[15px] font-bold leading-snug text-slate-100 md:text-base">{title}</h3>
            </div>
            <div
              className="flex shrink-0 rounded-lg border border-slate-700/80 bg-slate-950/50 p-0.5"
              role="group"
              aria-label={`${title} 运行模式`}
            >
              {MODE_BUTTONS.map((button) => {
                const selected = view.mode === button.id;
                const blocked = button.id === 'stop'
                  ? null
                  : getStartBlockReason(button.id);
                const disabled = blocked !== null;
                return (
                  <button
                    key={button.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    title={blocked ?? (view.inProduction
                      ? (button.id === 'single' ? '切换为单批：当前批完成后停机' : '切换为连产：当前批完成后继续')
                      : undefined)}
                    onClick={() => {
                      if (button.id === 'stop') {
                        onFeedback(onStopLine(uid));
                        return;
                      }
                      if (!recipeId) return;
                      const nextMode: StartMode = button.id === 'single' ? 'single' : 'continuous';
                      if (view.inProduction) {
                        onFeedback(onSetLineMode(uid, nextMode));
                        return;
                      }
                      onFeedback(onStartBatch(uid, recipeId, nextMode));
                    }}
                    className={getModeButtonClass(button.id, selected, disabled)}
                  >
                    {button.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className={`inline-flex items-center gap-1 ${staffEnough ? 'text-slate-300' : 'text-red-300'}`}>
              <Users size={12} aria-hidden="true" />
              已入驻 {instance.assignedPop} / 需要 {def.minPop} 人{staffEnough ? '' : '（人员不足）'}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-400">
              <Zap size={12} aria-hidden="true" />
              运行耗电 {def.powerConsumption ?? 0}/回合{view.inProduction ? `（本批实计 ${view.powerUse}）` : '（仅在制时计）'}
            </span>
          </div>
        </div>
      </div>

      {startReasons.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200/90">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{startReasons.join('；')}</span>
        </p>
      )}
      {view.inProduction && (
        <p className="mt-2 rounded-lg border border-cyan-500/15 bg-cyan-500/[0.04] px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-400">
          在制中可直接切换：<span className="text-blue-200">单批</span> = 当前批完成后停机，<span className="text-teal-200">连产</span> = 当前批完成后继续。
        </p>
      )}

      <div className="mt-3 rounded-xl border border-slate-700/60 bg-slate-950/30 p-2.5 md:p-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold tracking-wide text-slate-500">
                {view.inProduction ? '当前批次配方' : '当前配方'}
              </span>
              {recipe && (
                <span className={`rounded border px-1.5 py-0.5 text-[10px] ${TIER_META[recipe.tier].badge}`}>
                  {TIER_META[recipe.tier].label} · {isStarMaterialId(recipe.id) ? '特材' : '制品'}
                </span>
              )}
              {view.inProduction && (
                <span className="rounded border border-slate-600 px-1.5 py-0.5 text-[10px] text-slate-400">在制中不可更换</span>
              )}
            </div>
            {recipe ? (
              <>
                <div className="mt-1 text-sm font-bold text-slate-100">
                  {recipe.name}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">本工序周期 {recipe.turns} 回合/批</div>
              </>
            ) : (
              <div className="mt-1 text-sm font-bold text-slate-400">未选择配方</div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <StarArt kind="product" id={recipe?.id ?? '—'} tier={recipe?.tier} muted={!recipe} sizeClass="w-28 h-28" />
            <span className="text-[10px] text-slate-500">{recipe ? '本批产物' : '产物位'}</span>
          </div>
        </div>

        <div className="mt-2.5 border-t border-slate-800/80 pt-2.5">
          {isFurnace ? (
            <>
              <label className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                <span>选择配方 <span className="text-slate-600">（{recipeOptions.length} 种）</span></span>
                {!recipePickable && <span className="text-[10px] text-slate-500">停机且无在制批次时可更换</span>}
              </label>
              <select
                aria-label={`${def.name}配方选择`}
                value={recipeId ?? ''}
                disabled={!recipePickable}
                onChange={(event) => {
                  const nextId = event.target.value as StarRecipeId;
                  if (!nextId) return;
                  onFeedback(onSetRecipe(uid, nextId));
                }}
                className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-cyan-500/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {!recipeId && <option value="">请选择配方</option>}
                {recipeOptions.map((option) => {
                  const lockReason = getStarRecipeLockReason(researched, option.id);
                  return (
                    <option key={option.id} value={option.id} disabled={!!lockReason}>
                      {option.name} · {option.turns}回合{lockReason ? ` · ${lockReason}` : ''}
                    </option>
                  );
                })}
              </select>
              {recipe && currentRecipeLocked && (
                <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-relaxed text-amber-300/90">
                  <Lock size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{currentRecipeLocked}</span>
                </p>
              )}
            </>
          ) : (
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                <span>选择配方 <span className="text-slate-600">（{recipeOptions.length} 种）</span></span>
                {!recipePickable && <span className="text-[10px] text-slate-500">停机且无在制批次时可更换</span>}
              </div>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {recipeOptions.map((option) => {
                  const lockReason = getStarRecipeLockReason(researched, option.id);
                  const selected = recipeId === option.id;
                  const disabled = !recipePickable || !!lockReason;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => onFeedback(onSetRecipe(uid, option.id))}
                      className={`min-h-[44px] rounded-lg border p-2 text-left transition-colors ${
                        selected ? 'border-cyan-500/60 bg-cyan-500/10' : 'border-slate-700/70 bg-slate-900/40'
                      } ${disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-cyan-500/40 hover:bg-slate-800/60'}`}
                    >
                      <div className="flex items-start gap-1.5 text-[11px] font-bold leading-snug text-slate-200">
                        <span className="min-w-0">{option.name}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-snug text-slate-400">
                        <span>{option.turns} 回合/批</span>
                        {lockReason ? (
                          <span className="inline-flex items-start gap-0.5 text-amber-300/90">
                            <Lock size={10} className="mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{lockReason}</span>
                          </span>
                        ) : (
                          <span className={selected ? 'text-cyan-300' : 'text-slate-500'}>{selected ? '已选择' : '可选择'}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-slate-700/60 bg-slate-950/30 p-2.5 md:p-3">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
          <span className="font-bold text-slate-300">当前批次</span>
          <span className="tabular-nums text-slate-400">
            {view.inProduction
              ? `${view.progress}/${view.turns} 回合 · 还需 ${view.remainingTurns} 回合`
              : (view.status === 'continuous-waiting' ? '无在制批次 · 等待条件' : '无在制批次')}
          </span>
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800"
          role="progressbar"
          aria-label="当前批次进度"
          aria-valuemin={0}
          aria-valuemax={view.turns || 1}
          aria-valuenow={view.progress}
        >
          <div className={`h-full rounded-full transition-all ${toneMeta.bar}`} style={{ width: `${progressPct}%` }} />
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400">
          {view.inProduction ? `当前批次：${view.batchRecipeName}` : '当前没有在制批次'}
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
            <Factory size={13} aria-hidden="true" />
            投入核对
          </span>
          {view.inProduction && recipe && (
            <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-200">
              本批投入已锁定（开工已扣）
            </span>
          )}
        </div>
        {recipe ? (
          <div className="flex flex-wrap gap-1.5">
            {recipe.inputs.map((input) => {
              const have = getInputHave(gameState, input);
              const enough = have >= input.amount;
              return (
                <div
                  key={`${input.source}-${input.id}`}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                    view.inProduction
                      ? 'border-slate-700/60 bg-slate-900/40'
                      : enough
                        ? 'border-teal-500/30 bg-teal-950/20'
                        : 'border-red-500/35 bg-red-950/20'
                  }`}
                >
                  <StarArt
                    kind="input"
                    id={input.id}
                    code={getInputMark(input)}
                    tier={getInputTier(input)}
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium leading-tight text-slate-200">{getInputName(input)}</div>
                    <div
                      className={`mt-0.5 text-[11px] leading-tight tabular-nums ${
                        view.inProduction
                          ? 'text-slate-400'
                          : enough
                            ? 'text-teal-300'
                            : 'text-red-300'
                      }`}
                    >
                      {view.inProduction ? `×${input.amount} 已扣` : `现有 ${have} / 需要 ${input.amount}`}
                    </div>
                    <div className="mt-0.5 text-[9px] leading-tight text-slate-500">{getInputSourceLabel(input)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">选择配方后显示投入核对。</p>
        )}
      </div>

      <div className="mt-3 rounded-xl border border-slate-700/50 bg-slate-950/30 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${toneMeta.badge}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${toneMeta.dot}`} aria-hidden="true" />
            {view.label}
          </span>
          <span className="text-slate-400">{view.progressText}</span>
        </div>
        {view.waitingReason && (
          <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-200/90">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>等待原因：{view.waitingReason}</span>
          </p>
        )}
        {view.pauseFlags.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {view.pauseFlags.map((flag) => (
              <span key={flag} className="rounded border border-red-500/35 bg-red-950/20 px-1.5 py-0.5 text-[10px] text-red-300">
                {PAUSE_LABELS[flag]}
              </span>
            ))}
            {view.inProduction && <span className="text-[10px] font-bold text-red-300">进度已冻结</span>}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-800/80 pt-2.5 text-[11px]">
        <span className="text-slate-400">
          {recipe ? `预计产出：本批完成 +1 ${recipe.name} 入星工仓库` : '选择配方后显示本批预计产出'}
        </span>
        <span className="text-slate-500">{getModePlanText(view.status)}</span>
      </div>
    </article>
  );
}

/** 生产线总览的紧凑行：只显示建筑、短状态、当前配方/等待原因与在制进度。 */
function StarLineCompactRow({
  gameState,
  entry,
  selected,
  onSelect,
}: {
  gameState: GameState;
  entry: StarLineEntry;
  selected: boolean;
  onSelect: (uid: string) => void;
}) {
  const { instance, defId } = entry;
  const uid = instance.uid;
  const title = getLineEntryTitle(entry);
  if (!instance.active) {
    const turns = getStarBuildingTargetTurns(gameState, entry.def);
    const done = Math.min(Math.max(0, instance.buildProgress), turns);
    const buildPct = Math.min(100, Math.max(0, Math.round((done / turns) * 100)));
    return (
      <div className="rounded-xl border border-dashed border-slate-700/75 bg-slate-900/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <StarArt kind="building" id={defId} muted compact thumb sizeClass="w-[60px] h-[60px] md:w-[54px] md:h-[54px]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-[15px] font-bold text-slate-300 md:text-sm xl:text-[15px]">{title}</h3>
              <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">建造中</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">未完工 · 建造进度 {done}/{turns} 回合，完工入驻后才可操作</p>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full bg-amber-400/60" style={{ width: `${buildPct}%` }} />
            </div>
          </div>
        </div>
      </div>
    );
  }
  const view = getStarLineView(gameState, uid);
  const toneMeta = LINE_TONE_META[getLineTone(view)];
  const badge = getCompactLineBadge(view);
  const line = gameState.starIndustry.lines[uid];
  const recipeId = view.inProduction ? view.batchRecipeId : (line?.recipeId ?? null);
  const recipe = recipeId ? STAR_RECIPE_BY_ID[recipeId] : null;
  const waiting = view.status === 'continuous-waiting' && !!view.waitingReason;
  const secondary = waiting ? (view.waitingReason ?? '等待开工') : (recipe?.name ?? '未选择配方');
  const progressPct = view.inProduction && view.turns > 0
    ? Math.max(0, Math.min(100, Math.round((view.progress / view.turns) * 100)))
    : 0;
  return (
    <button
      type="button"
      aria-label={`查看${title}详情`}
      aria-pressed={selected}
      onClick={() => onSelect(uid)}
      className={`relative w-full min-w-0 overflow-hidden rounded-xl border px-3 py-2 text-left transition-colors ${
        selected
          ? 'border-cyan-500/55 bg-cyan-950/20'
          : 'border-slate-700/65 bg-slate-900/55 hover:border-slate-500/70 hover:bg-slate-900/80'
      }`}
    >
      <span className={`absolute inset-y-2.5 left-0 w-[3px] rounded-r ${toneMeta.bar}`} aria-hidden="true" />
      <div className="flex min-w-0 items-center gap-2.5">
        <StarArt kind="building" id={defId} compact thumb sizeClass="w-[60px] h-[60px] md:w-[54px] md:h-[54px]" />
        <div className="min-w-0 flex-1">
          <h3 className="min-w-0 truncate text-[15px] font-bold leading-snug text-slate-100 md:text-sm xl:text-[15px]">{title}</h3>
          <p className={`mt-0.5 min-w-0 truncate text-[11px] leading-relaxed md:text-[11px] ${waiting ? 'text-amber-200/90' : 'text-slate-400'}`} title={secondary}>
            {secondary}
          </p>
          {view.inProduction && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
              <div className={`h-full rounded-full transition-all ${toneMeta.bar}`} style={{ width: `${progressPct}%` }} />
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold leading-tight ${LINE_TONE_META[badge.tone].badge}`}>
            {badge.label}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-500">
            详情
            <ChevronRight size={12} aria-hidden="true" />
          </span>
        </div>
      </div>
    </button>
  );
}

function StarFeedbackBanner({
  feedback,
  onClose,
}: {
  feedback: { ok: boolean; message: string } | null;
  onClose: () => void;
}) {
  if (!feedback) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed md:text-xs ${
        feedback.ok
          ? 'border-teal-500/40 bg-teal-950/30 text-teal-200'
          : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
      }`}
    >
      {feedback.ok
        ? <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        : <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 flex-1">{feedback.message}</span>
      <button
        type="button"
        onClick={onClose}
        className="shrink-0 font-bold underline decoration-dotted underline-offset-2 hover:text-white"
      >
        关闭
      </button>
    </div>
  );
}

/** 手机端唯一详情容器：固定头部、内部滚动，避免切项时整页移动。 */
function MobileDetailSheet({
  open,
  title,
  onClose,
  resetKey,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  resetKey?: string | number;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    bodyRef.current?.scrollTo({ top: 0 });
  }, [open, resetKey]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end lg:hidden">
      <button
        type="button"
        aria-label="关闭详情遮罩"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-slate-950/80 backdrop-blur-[2px]"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-x border-t border-slate-600/70 bg-slate-950 shadow-2xl shadow-black/60 outline-none"
      >
        <div className="shrink-0 px-4 pb-2 pt-2">
          <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-slate-600" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold tracking-wide text-slate-300">{title}</span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 text-xs font-bold text-slate-200"
            >
              关闭
            </button>
          </div>
        </div>
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-4"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function StarWarehouseView({
  gameState,
  categoryId,
  totalItems,
  onSelectCategory,
}: {
  gameState: GameState;
  categoryId: WarehouseCategoryId;
  totalItems: number;
  onSelectCategory: (id: WarehouseCategoryId) => void;
}) {
  const category = STAR_WAREHOUSE_CATEGORIES.find((item) => item.id === categoryId) ?? STAR_WAREHOUSE_CATEGORIES[0];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="星工仓库分类">
        {STAR_WAREHOUSE_CATEGORIES.map((item) => {
          const active = item.id === categoryId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectCategory(item.id)}
              className={`flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                active
                  ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                  : 'border-slate-700/70 bg-slate-900/40 text-slate-400 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${TIER_META[item.tier].dot}`} aria-hidden="true" />
              <span>{item.label}</span>
              <span className="rounded-full bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
                {item.items.length}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-400">
        <span>
          当前分类：<b className="text-slate-200">{category.label}</b>
          <span className="ml-1 text-slate-500">（{category.items.length} 种）</span>
        </span>
        <span>星工库存 <b className="text-slate-200">{totalItems}</b> 件 <span className="text-slate-600">· 只读</span></span>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-5">
        {category.items.map((def) => {
          const qty = getStarItemCount(gameState.starIndustry, def.id);
          const hasStock = qty > 0;
          const isMaterial = isStarMaterialId(def.id);
          const tierMeta = TIER_META[def.tier];
          const building = STAR_BUILDING_BY_ID[def.buildingId];
          return (
            <div
              key={def.id}
              className={`min-w-0 rounded-xl border bg-slate-900/60 p-2.5 md:p-3 ${
                hasStock ? tierMeta.border : 'border-slate-800/80'
              }`}
            >
              <div className="flex items-start gap-2">
                <StarArt kind="warehouse" id={def.id} tier={def.tier} muted={!hasStock} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`rounded border px-1 py-0.5 text-[9px] leading-none ${tierMeta.badge}`}>
                      {tierMeta.label}{isMaterial ? '特材' : '制品'}
                    </span>
                  </div>
                  <div className={`mt-1 text-[12px] font-bold leading-snug ${hasStock ? 'text-slate-100' : 'text-slate-500'}`}>
                    {def.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="text-[9px] text-slate-500">库存</span>
                    <span className={`text-lg font-bold leading-none tabular-nums ${hasStock ? 'text-slate-100' : 'text-slate-600'}`}>
                      ×{qty}
                    </span>
                    {!hasStock && (
                      <span className="rounded border border-slate-700 px-1 py-0.5 text-[9px] leading-none text-slate-500">库存0</span>
                    )}
                  </div>
                </div>
              </div>
              <div className={`mt-2 border-t border-slate-800/70 pt-2 text-[10px] leading-relaxed ${hasStock ? 'text-slate-400' : 'text-slate-500'}`}>
                <div>
                  {isMaterial ? '内部核算价' : '基准收购价'}{' '}
                  <span className="font-mono text-slate-300">{def.basePrice}</span>
                </div>
                <div>{def.turns} 回合/批 · 获取：{building.name}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StarCodexBuildDialog({
  recipeId,
  gameState,
  plan,
  error,
  onCancel,
  onConfirm,
}: {
  recipeId: StarRecipeId;
  gameState: GameState;
  plan: StarCodexBuildPlan;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const def = STAR_RECIPE_BY_ID[recipeId];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onCancel]);

  if (!def) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[88dvh] w-full max-w-sm flex-col overflow-hidden rounded-t-2xl border border-cyan-400/20 bg-slate-950 shadow-[0_-20px_60px_-20px_rgba(34,211,238,0.3)] sm:rounded-2xl sm:shadow-[0_28px_80px_-22px_rgba(34,211,238,0.38)]"
      >
        <div className="h-[2px] shrink-0 bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-400" aria-hidden="true" />
        <div className="flex items-start gap-3 px-4 pb-3 pt-4 md:px-5">
          <span className="shrink-0" aria-hidden="true">
            <StarArt kind="warehouse" id={def.id} tier={def.tier} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cyan-200">
                单批制造
              </span>
              <span className="text-[10px] text-slate-500">本批完成后自动停机</span>
            </div>
            <h3 id={titleId} className="mt-1.5 text-base font-bold tracking-wide text-slate-50">
              确认制造「{def.name}」？
            </h3>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 md:px-5">
          {plan.ok ? (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.06] px-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/10 text-cyan-300">
                  <Factory size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-[9.5px] tracking-wide text-slate-500">使用产线</div>
                  <div className="truncate text-[13px] font-bold text-slate-100">{plan.target.lineLabel}</div>
                </div>
                <span className="ml-auto shrink-0 rounded-md border border-slate-700/70 bg-slate-950/50 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  {def.turns} 回合
                </span>
              </div>

              <div>
                <div className="text-[11px] font-bold tracking-wide text-slate-300">本次投入 · 开工时扣除</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {def.inputs.map((input) => {
                    const have = getInputHave(gameState, input);
                    return (
                      <span
                        key={`${input.source}-${input.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/55 px-2 py-1 text-[11px] leading-tight text-slate-300"
                      >
                        <span>{getInputName(input)}</span>
                        <span className="font-mono text-slate-400">×{input.amount}</span>
                        <span className="font-mono text-[10px] text-slate-500">现有 {have}</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              <p className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-2 text-[10.5px] leading-relaxed text-slate-400">
                只会启动这 1 批，不改动其他产线，也不会自动开始下一批。
              </p>
            </>
          ) : (
            <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200">
              {error || `当前无法制造：${plan.reason}`}
            </p>
          )}
          {plan.ok && error && (
            <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200">
              {error}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-700 bg-slate-900/70 text-sm font-bold text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={!plan.ok}
              autoFocus
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-cyan-300/40 bg-gradient-to-r from-cyan-600 to-blue-600 text-sm font-bold text-white transition-colors hover:from-cyan-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/80">
              <Hammer size={14} aria-hidden="true" />
              确认制造
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function StarCodexDetail({
  gameState,
  selectedId,
  onSelectProduct,
  onStartBatch,
  onFeedback,
}: {
  gameState: GameState;
  selectedId: StarProductId;
  onSelectProduct: (id: StarProductId) => void;
  onStartBatch: (uid: string, recipeId: StarRecipeId, mode: 'single' | 'continuous') => StarTechActionFeedback;
  onFeedback: (result: StarTechActionFeedback) => void;
}) {
  const selected = STAR_PRODUCT_BY_ID[selectedId];
  const selectedCollected = gameState.starIndustry.codex.includes(selected.id);
  const requiredTechId = getStarRecipeRequiredTech(selected.id);
  const requiredTech = STAR_TECH_BY_ID[requiredTechId as StarTechId];
  const building = STAR_BUILDING_BY_ID[selected.buildingId];
  const sameBuildingChain = STAR_PRODUCTS
    .filter((def) => def.buildingId === selected.buildingId)
    .sort((a, b) => a.tier - b.tier);
  const [pendingRecipeId, setPendingRecipeId] = useState<StarRecipeId | null>(null);
  const [buildError, setBuildError] = useState('');
  const pendingPlan = pendingRecipeId ? getStarCodexBuildPlan(gameState, pendingRecipeId) : null;

  const closeBuildDialog = () => {
    setPendingRecipeId(null);
    setBuildError('');
  };
  const confirmBuild = () => {
    if (!pendingRecipeId) return;
    const plan = getStarCodexBuildPlan(gameState, pendingRecipeId);
    if (!plan.ok) {
      setBuildError(plan.reason);
      return;
    }
    const result = onStartBatch(plan.target.uid, pendingRecipeId, 'single');
    if (!result.success) {
      setBuildError(result.message);
      return;
    }
    onFeedback(result);
    closeBuildDialog();
  };

  return (
    <div className="rounded-2xl border border-slate-700/70 bg-slate-900/70 p-3 md:p-4">
      <StarArt kind="hero" id={selected.id} tier={selected.tier} />
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${TIER_META[selected.tier].badge}`}>
          {TIER_META[selected.tier].label} · 星工制品
        </span>
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] ${
            selectedCollected
              ? 'border-amber-400/50 bg-amber-500/10 text-amber-200'
              : 'border-dashed border-slate-600 text-slate-400'
          }`}
        >
          {selectedCollected ? '已收录' : '未收录'}
        </span>
      </div>
      <h3 className="mt-2 text-lg font-bold text-white md:text-xl">
        {selected.name}
      </h3>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{selected.description}</p>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-2">
          <dt className="text-[10px] text-slate-500">制造建筑</dt>
          <dd className="mt-0.5 font-medium leading-snug text-slate-200">{building.name}</dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-2">
          <dt className="text-[10px] text-slate-500">本工序周期</dt>
          <dd className="mt-0.5 font-medium text-slate-200">{selected.turns} 回合/批</dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-2">
          <dt className="text-[10px] text-slate-500">基准收购价</dt>
          <dd className="mt-0.5 font-mono font-medium text-slate-200">{selected.basePrice}</dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-2">
          <dt className="text-[10px] text-slate-500">解锁科技</dt>
          <dd className="mt-0.5 font-medium leading-snug text-slate-200">
            {requiredTech ? requiredTech.name : '未知'}
          </dd>
        </div>
      </dl>

      <div className="mt-3">
        <div className="text-[11px] font-bold text-slate-300">配方关系</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {selected.inputs.map((input) => {
            if (input.source !== 'starMaterial') {
              return (
                <span
                  key={`${input.source}-${input.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/50 px-1.5 py-1 text-[10px] text-slate-300"
                >
                  <StarArt kind="input" id={input.id} code={getInputMark(input)} tier={getInputTier(input)} />
                  <span>{getInputName(input)} ×{input.amount}</span>
                </span>
              );
            }
            const buildPlan = getStarCodexBuildPlan(gameState, input.id);
            return (
              <button
                key={`${input.source}-${input.id}`}
                type="button"
                onClick={() => {
                  if (buildPlan.ok) {
                    setBuildError('');
                    setPendingRecipeId(input.id);
                  } else {
                    onFeedback({ success: false, message: `暂时不能制造：${buildPlan.reason}` });
                  }
                }}
                title={buildPlan.ok ? `点击制造「${getInputName(input)}」1 批` : buildPlan.reason}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                  buildPlan.ok
                    ? 'border-cyan-400/45 bg-cyan-500/10 text-cyan-50 shadow-[0_0_18px_-10px_rgba(56,189,248,0.9)] hover:border-cyan-300/70 hover:bg-cyan-500/15'
                    : 'border-slate-700/70 bg-slate-900/50 text-slate-300 hover:border-slate-500'
                }`}
              >
                <StarArt kind="input" id={input.id} code={getInputMark(input)} tier={getInputTier(input)} />
                <span>{getInputName(input)} ×{input.amount}</span>
                {buildPlan.ok && <Hammer size={11} className="text-cyan-300" aria-hidden="true" />}
              </button>
            );
          })}
          <span className="text-slate-500" aria-hidden="true">→</span>
          <span className="inline-flex items-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-200">
            {selected.name} ×1
          </span>
        </div>
      </div>

      <div className="mt-3">
        <div className="text-[11px] font-bold text-slate-300">同院造物 · {building.name}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {sameBuildingChain.map((item, index) => (
            <span key={item.id} className="inline-flex items-center gap-1.5">
              {index > 0 && <span className="text-slate-600" aria-hidden="true">→</span>}
              <button
                type="button"
                onClick={() => onSelectProduct(item.id)}
                className={`rounded-lg border px-2 py-1 text-left text-[10px] leading-snug transition-colors ${
                  item.id === selected.id
                    ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-200'
                    : 'border-slate-700/70 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                }`}
              >
                {item.name}
              </button>
            </span>
          ))}
        </div>
      </div>

      <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/40 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500">
        图鉴只读：首次造出即永久收录，不随出售或消耗熄灭。全收集无战力加成，仅纪念展示。
      </p>
      {pendingRecipeId && pendingPlan && (
        <StarCodexBuildDialog
          recipeId={pendingRecipeId}
          gameState={gameState}
          plan={pendingPlan}
          error={buildError}
          onCancel={closeBuildDialog}
          onConfirm={confirmBuild}
        />
      )}
    </div>
  );
}

function StarCodexView({
  gameState,
  selectedId,
  onSelectProduct,
  onStartBatch,
  onFeedback,
  detailOpen,
  onCloseDetail,
}: {
  gameState: GameState;
  selectedId: StarProductId;
  onSelectProduct: (id: StarProductId) => void;
  onStartBatch: (uid: string, recipeId: StarRecipeId, mode: 'single' | 'continuous') => StarTechActionFeedback;
  onFeedback: (result: StarTechActionFeedback) => void;
  detailOpen: boolean;
  onCloseDetail: () => void;
}) {
  const collectedCount = STAR_PRODUCTS.reduce(
    (count, def) => count + (gameState.starIndustry.codex.includes(def.id) ? 1 : 0),
    0,
  );
  const progressPct = Math.round((collectedCount / STAR_PRODUCTS.length) * 100);
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-3">
        <div className="rounded-xl border border-slate-700/60 bg-slate-900/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-[11px] text-slate-400">图谱收集进度</span>
            <span className="text-sm font-bold text-amber-200">已收录 {collectedCount} / {STAR_PRODUCTS.length}</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-teal-300 to-amber-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
            首次造出即永久收录；全收集无战力加成，仅纪念展示。
          </p>
        </div>

        {CODEX_TIERS.map((tier) => {
          const items = STAR_PRODUCTS.filter((def) => def.tier === tier);
          const collectedInTier = items.filter((def) => gameState.starIndustry.codex.includes(def.id)).length;
          return (
            <section key={tier} className="rounded-xl border border-slate-700/50 bg-slate-900/35 p-2.5 md:p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                <h3 className={`text-xs font-bold ${TIER_META[tier].text}`}>{TIER_META[tier].label}星工制品</h3>
                <span className="text-[10px] text-slate-500">{collectedInTier} / {items.length} 已收录</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-3 2xl:grid-cols-4">
                {items.map((product) => {
                  const collected = gameState.starIndustry.codex.includes(product.id);
                  const isSelected = product.id === selectedId;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectProduct(product.id)}
                      className={`flex min-h-[56px] min-w-0 items-center gap-2 rounded-lg border p-2 text-left transition-colors ${
                        collected
                          ? 'border-amber-400/60 bg-amber-950/15'
                          : 'border-dashed border-slate-600/80 bg-slate-950/30'
                      } ${isSelected ? 'ring-2 ring-cyan-400/70 ring-offset-1 ring-offset-slate-900' : ''}`}
                    >
                      <StarArt kind="codex" id={product.id} tier={product.tier} muted={!collected} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`text-[10px] ${collected ? 'text-amber-300' : 'text-slate-500'}`}>
                            {collected ? '已收录' : '未收录'}
                          </span>
                        </div>
                        <div className={`mt-0.5 text-[11px] font-bold leading-snug ${collected ? 'text-slate-100' : 'text-slate-400'}`}>
                          {product.name}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <aside className="hidden w-full shrink-0 lg:sticky lg:top-2 lg:block lg:w-[380px] xl:w-[440px]">
        <StarCodexDetail
          gameState={gameState}
          selectedId={selectedId}
          onSelectProduct={onSelectProduct}
          onStartBatch={onStartBatch}
          onFeedback={onFeedback}
        />
      </aside>
      <MobileDetailSheet open={detailOpen} title="图谱详情" onClose={onCloseDetail} resetKey={selectedId}>
        <div className="pb-1">
          <StarCodexDetail
            gameState={gameState}
            selectedId={selectedId}
            onSelectProduct={onSelectProduct}
            onStartBatch={onStartBatch}
            onFeedback={onFeedback}
          />
        </div>
      </MobileDetailSheet>
    </div>
  );
}

function StarTechPanel({
  gameState,
  onSetRecipe,
  onStartBatch,
  onSetLineMode,
  onStopLine,
  onStopAll,
}: StarTechPanelProps) {
  const [view, setView] = useState<StarTechMainView>('lines');
  const [warehouseCategory, setWarehouseCategory] = useState<WarehouseCategoryId>('m1');
  const [codexSelectedId, setCodexSelectedId] = useState<StarProductId>('SP01');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [lineFilter, setLineFilter] = useState<LineFilter>('all');
  const [selectedLineUid, setSelectedLineUid] = useState<string | null>(null);
  const [lineSheetOpen, setLineSheetOpen] = useState(false);
  const [codexDetailOpen, setCodexDetailOpen] = useState(false);

  const entries = getStarLineEntries(gameState);
  const activeEntries = entries.filter((entry) => entry.instance.active);
  const inactiveEntries = entries.filter((entry) => !entry.instance.active);
  const activeViews = activeEntries.map((entry) => getStarLineView(gameState, entry.instance.uid));
  const activeViewByUid = new Map(activeEntries.map((entry, index) => [entry.instance.uid, activeViews[index]] as const));
  const lineGroupCounts: Record<Exclude<LineFilter, 'all'>, number> = { running: 0, waiting: 0, paused: 0, stopped: 0 };
  for (const item of activeViews) lineGroupCounts[getLineFilterGroup(item)]++;
  const filteredEntries = activeEntries.filter((entry) => (
    lineFilter === 'all'
    || getLineFilterGroup(activeViewByUid.get(entry.instance.uid)!) === lineFilter
  ));
  const materialEntries = filteredEntries.filter((entry) => entry.defId === 'B45' || entry.defId === 'B46');
  const researchEntries = filteredEntries.filter((entry) => entry.defId !== 'B45' && entry.defId !== 'B46');
  const selectedEntry = filteredEntries.find((entry) => entry.instance.uid === selectedLineUid)
    ?? filteredEntries[0]
    ?? null;
  const hasRunningLine = Object.values(gameState.starIndustry.lines).some((line) => line.mode !== 'stop');
  const totalItems = getStarInventoryTotal(gameState);
  const hasColony = gameState.ships[0]?.colony?.phase === 'active';
  const warehouseCount = STAR_MATERIALS.length + STAR_PRODUCTS.length;
  const viewCounts: Record<StarTechMainView, number> = {
    lines: activeEntries.length,
    warehouse: warehouseCount,
    codex: STAR_PRODUCTS.length,
  };

  const showFeedback = (result: StarTechActionFeedback) => {
    setFeedback({
      ok: result.success,
      message: result.message || (result.success ? '操作完成' : '操作未通过'),
    });
  };

  const openView = (next: StarTechMainView) => {
    setView(next);
    setFeedback(null);
    setLineSheetOpen(false);
    setCodexDetailOpen(false);
  };

  const chooseLineFilter = (next: LineFilter) => {
    setLineFilter(next);
    const first = activeEntries.find((entry) => (
      next === 'all'
      || getLineFilterGroup(getStarLineView(gameState, entry.instance.uid)) === next
    ));
    setSelectedLineUid(first?.instance.uid ?? null);
  };

  const selectLine = (uid: string) => {
    setSelectedLineUid(uid);
    if (window.matchMedia('(max-width: 1023px)').matches) setLineSheetOpen(true);
  };

  const selectCodexProduct = (id: StarProductId) => {
    setCodexSelectedId(id);
    if (window.matchMedia('(max-width: 1023px)').matches) setCodexDetailOpen(true);
  };

  return (
    <section className="space-y-3 md:space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.18em] text-cyan-500/70">STARWORKS · DEEP SPACE INDUSTRY</p>
          <h2 className="mt-1 text-xl font-bold tracking-wide text-white md:text-2xl">星工制造</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400 md:text-sm">
            从特材到深空制品，统筹产线、星工仓库与永久图谱。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-1.5 text-slate-400">
            星工库存 <b className="font-mono text-cyan-300">{totalItems}</b> 件
          </span>
          <span className="rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-1.5 text-slate-400">
            已建成产线 <b className="font-mono text-slate-200">{activeEntries.length}</b> 条
          </span>
        </div>
      </header>

      <div className="flex items-end justify-between gap-2 border-b border-slate-700/60">
        <div className="flex gap-1 overflow-x-auto [scrollbar-width:thin]" role="tablist" aria-label="星工制造视图">
          {STAR_TECH_VIEW_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => openView(tab.id)}
                className={`flex min-h-[42px] shrink-0 items-center gap-1.5 border-b-2 px-3 text-xs transition-colors md:px-4 md:text-[13px] ${
                  active
                    ? 'border-cyan-400 font-bold text-cyan-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{tab.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${active ? 'bg-cyan-500/15 text-cyan-300' : 'bg-slate-800 text-slate-400'}`}>
                  {viewCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>
        <span className="hidden shrink-0 pb-2 text-[10px] text-slate-600 sm:block">48 种星工实物 · 24 张永久图谱</span>
      </div>

      <StarFeedbackBanner feedback={feedback} onClose={() => setFeedback(null)} />

      {view === 'lines' && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/60 p-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {LINE_FILTERS.map((filter) => {
                const count = filter.id === 'all' ? activeEntries.length : lineGroupCounts[filter.id];
                const active = lineFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => chooseLineFilter(filter.id)}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold transition-colors ${filter.text} ${
                      active ? filter.active : 'border-slate-700/70 bg-slate-900/55 hover:bg-slate-800/60'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${filter.dot}`} aria-hidden="true" />
                    {filter.label}
                    <b className="font-mono text-sm tabular-nums">{count}</b>
                  </button>
                );
              })}
              <span className="ml-1 text-[10px] text-slate-500">
                共 {activeEntries.length} 条已建成产线{inactiveEntries.length > 0 ? ` · 另有 ${inactiveEntries.length} 座未完工` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => showFeedback(onStopAll())}
              disabled={!hasRunningLine}
              className={`inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                hasRunningLine
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : 'cursor-not-allowed border-slate-700 bg-slate-800/40 text-slate-500'
              }`}
            >
              <span className="h-2 w-2 rounded-sm bg-amber-400" aria-hidden="true" />
              全部停机（完成当前批）
            </button>
          </div>

          {entries.length === 0 ? (
            <StarTechGuide hasColony={hasColony} />
          ) : (
            <>
              {activeEntries.length === 0 && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                  星工建筑正在建造中；完工并安排人员入驻后，才可以选择配方与开工。
                </p>
              )}
              <div className={`grid items-start gap-3 md:gap-4 ${activeEntries.length > 0 ? 'lg:grid-cols-[minmax(330px,380px)_minmax(0,1fr)] xl:grid-cols-[440px_minmax(0,1fr)]' : ''}`}>
                <aside className="min-w-0 space-y-2.5" aria-label="星工产线列表">
                  {activeEntries.length > 0 && filteredEntries.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-700/70 bg-slate-900/40 px-3 py-4 text-center text-xs text-slate-400">
                      当前分组没有已建成产线。
                      <button
                        type="button"
                        onClick={() => chooseLineFilter('all')}
                        className="ml-2 font-bold text-cyan-300 underline decoration-dotted underline-offset-2"
                      >
                        查看全部
                      </button>
                    </div>
                  )}
                  {materialEntries.length > 0 && (
                    <section aria-label="材料基座产线">
                      <div className="flex items-center gap-2 px-1">
                        <h3 className="text-xs font-bold tracking-wide text-slate-400">材料基座</h3>
                        <span className="text-[10px] text-slate-600">{materialEntries.length} 条</span>
                        <span className="h-px min-w-0 flex-1 bg-slate-800" aria-hidden="true" />
                      </div>
                      <div className="mt-1.5 space-y-1.5">
                        {materialEntries.map((entry) => (
                          <StarLineCompactRow
                            key={entry.instance.uid}
                            gameState={gameState}
                            entry={entry}
                            selected={selectedEntry?.instance.uid === entry.instance.uid}
                            onSelect={selectLine}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                  {researchEntries.length > 0 && (
                    <section aria-label="研究院产线">
                      <div className="flex items-center gap-2 px-1">
                        <h3 className="text-xs font-bold tracking-wide text-slate-400">研究院</h3>
                        <span className="text-[10px] text-slate-600">{researchEntries.length} 条</span>
                        <span className="h-px min-w-0 flex-1 bg-slate-800" aria-hidden="true" />
                      </div>
                      <div className="mt-1.5 space-y-1.5">
                        {researchEntries.map((entry) => (
                          <StarLineCompactRow
                            key={entry.instance.uid}
                            gameState={gameState}
                            entry={entry}
                            selected={selectedEntry?.instance.uid === entry.instance.uid}
                            onSelect={selectLine}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                  {inactiveEntries.length > 0 && (
                    <section aria-label="在建星工建筑">
                      <div className="flex items-center gap-2 px-1">
                        <h3 className="text-xs font-bold tracking-wide text-slate-500">在建</h3>
                        <span className="text-[10px] text-slate-600">{inactiveEntries.length} 座</span>
                        <span className="h-px min-w-0 flex-1 bg-slate-800" aria-hidden="true" />
                      </div>
                      <div className="mt-1.5 space-y-1.5">
                        {inactiveEntries.map((entry) => (
                          <StarLineCompactRow
                            key={entry.instance.uid}
                            gameState={gameState}
                            entry={entry}
                            selected={false}
                            onSelect={selectLine}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </aside>

                {activeEntries.length > 0 && (
                  <div className="hidden min-w-0 lg:sticky lg:top-2 lg:block">
                    {selectedEntry ? (
                      <StarLineCard
                        gameState={gameState}
                        entry={selectedEntry}
                        onSetRecipe={onSetRecipe}
                        onStartBatch={onStartBatch}
                        onSetLineMode={onSetLineMode}
                        onStopLine={onStopLine}
                        onFeedback={showFeedback}
                      />
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-700/70 bg-slate-900/40 px-4 py-10 text-center text-xs text-slate-400">
                        当前分组没有已建成产线，请切换筛选或查看全部。
                      </div>
                    )}
                  </div>
                )}
              </div>

              <MobileDetailSheet
                open={lineSheetOpen && !!selectedEntry}
                title="生产线详情"
                onClose={() => setLineSheetOpen(false)}
                resetKey={selectedEntry?.instance.uid}
              >
                <div className="space-y-2 pb-1">
                  <StarFeedbackBanner feedback={feedback} onClose={() => setFeedback(null)} />
                  {selectedEntry && (
                    <StarLineCard
                      gameState={gameState}
                      entry={selectedEntry}
                      onSetRecipe={onSetRecipe}
                      onStartBatch={onStartBatch}
                      onSetLineMode={onSetLineMode}
                      onStopLine={onStopLine}
                      onFeedback={showFeedback}
                    />
                  )}
                </div>
              </MobileDetailSheet>
            </>
          )}
        </div>
      )}

      {view === 'warehouse' && (
        <StarWarehouseView
          gameState={gameState}
          categoryId={warehouseCategory}
          totalItems={totalItems}
          onSelectCategory={setWarehouseCategory}
        />
      )}

      {view === 'codex' && (
        <StarCodexView
          gameState={gameState}
          selectedId={codexSelectedId}
          onSelectProduct={selectCodexProduct}
          onStartBatch={onStartBatch}
          onFeedback={showFeedback}
          detailOpen={codexDetailOpen}
          onCloseDetail={() => setCodexDetailOpen(false)}
        />
      )}
    </section>
  );
}

export default memo(StarTechPanel);
