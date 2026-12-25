import { memo, useState } from 'react';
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
import { getStarLineView } from '@/lib/starTech/view';
import type { StarLinePauseFlag, StarLineView } from '@/lib/starTech/view';
import type { StarTechActionFeedback } from '@/hooks/useStarTech';
import { AlertTriangle, Check, Factory, Landmark, Lock, Package, Users, Zap } from 'lucide-react';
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
  onStopLine: (uid: string) => StarTechActionFeedback;
  onStopAll: () => StarTechActionFeedback;
}

type StarTechMainView = 'lines' | 'warehouse' | 'codex';
type WarehouseCategoryId = 'm1' | 'm2' | 'sp1' | 'sp2' | 'sp3';
type StartMode = 'single' | 'continuous';
type LineTone = 'single' | 'continuous' | 'waiting' | 'paused' | 'stop';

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
  if (input.source === 'starMaterial') return input.id;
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
  const base = 'min-h-[32px] rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors';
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
          2. 前往「殖民 → 科研」：研究 <b className="text-slate-100">{t47.id} {t47.name}</b>（解锁 {b45.id} {b45.name} 与 15 种一阶特材）；再研究 <b className="text-slate-100">{t48.id} {t48.name}</b>（解锁 {b46.id} {b46.name} 与 9 种二阶特材）。八院还需研究 T50–T57。
        </li>
        <li>
          3. 前往「殖民 → 建筑」：建造 <b className="text-slate-100">{b45.id} {b45.name}</b>，完工后安排 {b45.minPop} 人入驻。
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
  onStopLine,
  onFeedback,
}: {
  gameState: GameState;
  entry: StarLineEntry;
  onSetRecipe: (uid: string, recipeId: StarRecipeId) => StarTechActionFeedback;
  onStartBatch: (uid: string, recipeId: StarRecipeId, mode: StartMode) => StarTechActionFeedback;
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
    const turns = Math.max(1, def.buildTurns);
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
              建造进度 {done}/{def.buildTurns} 回合。未完工前只读，不能选择配方或开工。
            </p>
          </div>
        </div>
      </article>
    );
  }

  const recipePickable = view.mode === 'stop' && !view.inProduction;
  const canTryStart = view.mode === 'stop' && !view.inProduction && recipeId !== null;
  const singleGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'single') : null;
  const continuousGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'continuous') : null;
  const getStartBlockReason = (target: StartMode): string | null => {
    if (view.inProduction) return '当前有批次在制，仅可停机';
    if (view.mode !== 'stop') {
      return view.status === 'continuous-waiting' ? '连产等待中，请先停机' : '请先停机';
    }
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
        <StarArt kind="building" id={defId} />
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
                    title={blocked ?? undefined}
                    onClick={() => {
                      if (button.id === 'stop') {
                        onFeedback(onStopLine(uid));
                        return;
                      }
                      if (!recipeId) return;
                      const nextMode: StartMode = button.id === 'single' ? 'single' : 'continuous';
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
                  <span className="mr-1.5 font-mono text-cyan-300">{recipe.id}</span>
                  {recipe.name}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">本工序周期 {recipe.turns} 回合/批</div>
              </>
            ) : (
              <div className="mt-1 text-sm font-bold text-slate-400">未选择配方</div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <StarArt kind="product" id={recipe?.id ?? '—'} tier={recipe?.tier} muted={!recipe} />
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
                      {option.id} {option.name} · {option.turns}回合{lockReason ? ` · ${lockReason}` : ''}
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
                        <span className="shrink-0 font-mono text-cyan-300">{option.id}</span>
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
          <span className="ml-1 text-slate-500">（{category.items.length} 种 · {category.range}）</span>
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
                    <span className="font-mono text-[10px] text-slate-500">{def.id}</span>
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
                <div>{def.turns} 回合/批 · 获取：{building.id} {building.name}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StarCodexView({
  gameState,
  selectedId,
  onSelectProduct,
}: {
  gameState: GameState;
  selectedId: StarProductId;
  onSelectProduct: (id: StarProductId) => void;
}) {
  const collectedCount = STAR_PRODUCTS.reduce(
    (count, def) => count + (gameState.starIndustry.codex.includes(def.id) ? 1 : 0),
    0,
  );
  const progressPct = Math.round((collectedCount / STAR_PRODUCTS.length) * 100);
  const selected = STAR_PRODUCT_BY_ID[selectedId];
  const selectedCollected = gameState.starIndustry.codex.includes(selected.id);
  const requiredTechId = getStarRecipeRequiredTech(selected.id);
  const requiredTech = STAR_TECH_BY_ID[requiredTechId as StarTechId];
  const building = STAR_BUILDING_BY_ID[selected.buildingId];
  const sameBuildingChain = STAR_PRODUCTS
    .filter((def) => def.buildingId === selected.buildingId)
    .sort((a, b) => a.tier - b.tier);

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
              <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-3">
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
                          <span className={`font-mono text-[10px] ${collected ? 'text-amber-200' : 'text-slate-400'}`}>{product.id}</span>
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

      <aside className="w-full shrink-0 lg:sticky lg:top-2 lg:w-[380px] xl:w-[440px]">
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
            <span className="mr-2 font-mono text-cyan-300">{selected.id}</span>
            {selected.name}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{selected.description}</p>

          <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-2">
              <dt className="text-[10px] text-slate-500">制造建筑</dt>
              <dd className="mt-0.5 font-medium leading-snug text-slate-200">{building.id} {building.name}</dd>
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
                {requiredTechId}{requiredTech ? ` ${requiredTech.name}` : ''}
              </dd>
            </div>
          </dl>

          <div className="mt-3">
            <div className="text-[11px] font-bold text-slate-300">配方关系</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {selected.inputs.map((input) => (
                <span
                  key={`${input.source}-${input.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/50 px-1.5 py-1 text-[10px] text-slate-300"
                >
                  <StarArt kind="input" id={input.id} code={getInputMark(input)} tier={getInputTier(input)} />
                  <span>{getInputName(input)} ×{input.amount}</span>
                </span>
              ))}
              <span className="text-slate-500" aria-hidden="true">→</span>
              <span className="inline-flex items-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-200">
                {selected.id} ×1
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
                    <span className="mr-1 font-mono">{item.id}</span>
                    {item.name}
                  </button>
                </span>
              ))}
            </div>
          </div>

          <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/40 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500">
            图鉴只读：首次造出即永久收录，不随出售或消耗熄灭。全收集无战力加成，仅纪念展示。
          </p>
        </div>
      </aside>
    </div>
  );
}

function StarTechPanel({
  gameState,
  onSetRecipe,
  onStartBatch,
  onStopLine,
  onStopAll,
}: StarTechPanelProps) {
  const [view, setView] = useState<StarTechMainView>('lines');
  const [warehouseCategory, setWarehouseCategory] = useState<WarehouseCategoryId>('m1');
  const [codexSelectedId, setCodexSelectedId] = useState<StarProductId>('SP01');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const entries = getStarLineEntries(gameState);
  const activeEntries = entries.filter((entry) => entry.instance.active);
  const inactiveCount = entries.length - activeEntries.length;
  const activeViews = activeEntries.map((entry) => getStarLineView(gameState, entry.instance.uid));
  const counts = {
    continuous: activeViews.filter((item) => item.status === 'continuous').length,
    single: activeViews.filter((item) => item.status === 'single').length,
    waiting: activeViews.filter((item) => item.status === 'continuous-waiting').length,
    stopped: activeViews.filter((item) => (
      item.status === 'idle-unselected'
      || item.status === 'idle-selected'
      || item.status === 'stop-after-current'
    )).length,
  };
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

      {feedback && (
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
            onClick={() => setFeedback(null)}
            className="shrink-0 font-bold underline decoration-dotted underline-offset-2 hover:text-white"
          >
            关闭
          </button>
        </div>
      )}

      {view === 'lines' && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/60 p-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-teal-300">
                <span className={`h-2 w-2 rounded-full ${LINE_TONE_META.continuous.dot}`} aria-hidden="true" />
                连产中 <b className="font-mono text-sm">{counts.continuous}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-blue-300">
                <span className={`h-2 w-2 rounded-full ${LINE_TONE_META.single.dot}`} aria-hidden="true" />
                单批在制 <b className="font-mono text-sm">{counts.single}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-300">
                <span className={`h-2 w-2 rounded-full ${LINE_TONE_META.waiting.dot}`} aria-hidden="true" />
                连产等待 <b className="font-mono text-sm">{counts.waiting}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                <span className={`h-2 w-2 rounded-full ${LINE_TONE_META.stop.dot}`} aria-hidden="true" />
                停机 <b className="font-mono text-sm">{counts.stopped}</b>
              </span>
              <span className="text-[10px] text-slate-500">
                共 {activeEntries.length} 条已建成产线{inactiveCount > 0 ? ` · 另有 ${inactiveCount} 座未完工` : ''}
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
              <div className="grid gap-3 xl:grid-cols-2">
                {entries.map((entry) => (
                  <StarLineCard
                    key={entry.instance.uid}
                    gameState={gameState}
                    entry={entry}
                    onSetRecipe={onSetRecipe}
                    onStartBatch={onStartBatch}
                    onStopLine={onStopLine}
                    onFeedback={showFeedback}
                  />
                ))}
              </div>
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
          onSelectProduct={setCodexSelectedId}
        />
      )}
    </section>
  );
}

export default memo(StarTechPanel);
