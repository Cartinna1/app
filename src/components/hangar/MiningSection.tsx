import { memo, useMemo, useState } from 'react';
import { Pickaxe, AlertTriangle, Package, ArrowLeft } from 'lucide-react';
import type { PlanetGoodId } from '@/types/mining';
import type { MiningOverviewView, PlanetGoodTradeRow } from '@/lib/mining/miningView';

/**
 * 机库 · 总览 底部的「矿点」区块（M1-C）。
 *
 * ⚠ 这里**只渲染** `miningOverview` / `planetGoodTradeRows` 给出的东西 —— 状态文案、能不能点、
 *   原因、在途文案、**哪支舰队能派**全在 `lib/mining/*`（AGENTS §三：组件不许自己判断）。
 * ⚠ 本区块是"矿点总台"，**不是页签**：机库仍然是四个标签（总览 / 卡库 / 船坞 / 编队）。
 */
interface MiningSectionProps {
  /** 矿点区块的整份渲染模型（含 `fleets`：可派舰队 + 不可派原因） */
  view: MiningOverviewView;
  /** 星产库存（卖出用；数量与可卖上限都来自 mining.goods） */
  tradeRows: PlanetGoodTradeRow[];
  onClaim: (nodeId: string, fleetId: string) => void;
  onRedeploy: (nodeId: string, fleetId: string) => void;
  onRescue: (nodeId: string, fleetId: string) => void;
  onRecall: (nodeId: string) => void;
  onAbandon: (nodeId: string) => void;
  onSell: (goodId: PlanetGoodId, quantity: number) => void;
}

const TONE_CLASS: Record<string, string> = {
  danger: 'border-red-500/60 bg-red-500/10 text-red-300',
  warn: 'border-amber-500/60 bg-amber-500/10 text-amber-300',
  info: 'border-sky-500/50 bg-sky-500/10 text-sky-300',
  ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  muted: 'border-[#2b3550] bg-[#0f1729] text-slate-400',
};

function MiningSectionBase({ view, tradeRows, onClaim, onRedeploy, onRescue, onRecall, onAbandon, onSell }: MiningSectionProps) {
  /** 当前选中的舰队（占点 / 清剿共用；null = 还没选） */
  const [fleetId, setFleetId] = useState<string>('');
  const [sellQty, setSellQty] = useState<Record<string, number>>({});

  /** 可派 / 不可派：**全部来自 view.fleets**（lib 判过：防守标签 / 已在别的矿点 / 出征中） */
  const pickable = useMemo(() => view.fleets.filter((f) => f.ok), [view.fleets]);
  const blocked = useMemo(() => view.fleets.filter((f) => !f.ok), [view.fleets]);
  const selected = pickable.find((f) => f.id === fleetId) ?? null;

  const fleetHint = !view.fleets.length
    ? '还没有舰队 —— 先到「编队」标签建一支'
    : !pickable.length
      ? '没有可派的舰队（原因见下）'
      : selected
        ? `将派出：${selected.name}（${selected.shipCount} 艘）`
        : '先选一支舰队，再点矿点上的按钮';

  const run = (kind: 'claim' | 'redeploy' | 'rescue', nodeId: string) => {
    if (!selected) return;
    if (kind === 'rescue') onRescue(nodeId, selected.id);
    else if (kind === 'redeploy') onRedeploy(nodeId, selected.id);
    else onClaim(nodeId, selected.id);
  };

  return (
    <div className="mt-3 rounded-[10px] border border-[#2b3550] bg-[#141b2e] px-2.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-slate-200">
          <Pickaxe size={14} className="text-amber-400" /> 矿点
        </h3>
        <span className="text-[11px] text-slate-500">{view.totalText}</span>
      </div>

      {!view.hasColony ? (
        <p className="mt-2 rounded-lg border border-dashed border-[#33405f] px-3 py-2 text-[11px] leading-relaxed text-amber-400">
          还没有殖民地 —— 建立殖民地后才能开采星产（殖民地所在星球的矿点会**自动产出**，不需要占点）。
        </p>
      ) : null}

      {/* 选舰队（占点 / 重新部署 / 清剿共用一支） */}
      {pickable.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500">派哪支舰队：</span>
          <select
            value={fleetId}
            onChange={(e) => setFleetId(e.target.value)}
            className="rounded-[6px] border border-[#33405f] bg-[#0f1729] px-2 py-1 text-[12px] text-slate-200"
          >
            <option value="">（未选择）</option>
            {pickable.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}（{f.shipCount} 艘）
              </option>
            ))}
          </select>
          <span className={`text-[11px] ${selected ? 'text-emerald-400' : 'text-amber-400'}`}>{fleetHint}</span>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-amber-400">{fleetHint}</p>
      )}

      {/* 不可派的舰队 + 原因（防守标签 / 已在别的矿点 / 出征中）—— 行内说明，手机端没有 hover */}
      {blocked.length > 0 ? (
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          不可派：{blocked.map((f) => `${f.name}（${f.reason}）`).join('；')}
        </p>
      ) : null}

      {/* 矿点列表 */}
      {view.rows.length === 0 ? (
        <p className="mt-2 text-[11px] text-slate-500">
          还没有探明任何宜居星球 —— 到「星图」跃迁过去，回来这里就能看到它的矿点。
        </p>
      ) : (
        <div className="mt-2 space-y-1.5">
          {view.rows.map((r) => (
            <div key={r.nodeId} className="rounded-[8px] border border-[#2b3550] bg-[#0f1729] px-2 py-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[12px] font-bold text-slate-200">
                  {r.planetName} · {r.goodName}
                </span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${TONE_CLASS[r.tone] || TONE_CLASS.muted}`}>
                  {r.stateLabel}
                </span>
                {r.etaText ? <span className="text-[11px] text-sky-300">{r.etaText}</span> : null}
                {r.actionKind !== 'none' ? (
                  <button
                    type="button"
                    disabled={!selected || r.claimTurns === null}
                    onClick={() => run(r.actionKind as 'claim' | 'redeploy' | 'rescue', r.nodeId)}
                    className="rounded-[6px] border border-amber-500/70 bg-amber-600/80 px-2 py-0.5 text-[11px] font-bold text-white hover:enabled:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {r.actionLabel}
                  </button>
                ) : null}
                {r.secondary.map((s) => (
                  <button
                    key={s.kind}
                    type="button"
                    onClick={() => (s.kind === 'recall' ? onRecall(r.nodeId) : onAbandon(r.nodeId))}
                    className="rounded-[6px] border border-[#3d4a68] bg-[#1b2537] px-2 py-0.5 text-[11px] text-slate-300 hover:bg-[#232f45]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{r.detailText}</p>
              {/* 不可用原因 + 航线（手机端没有 hover，原因必须写在行内） */}
              {r.actionKind !== 'none' ? (
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  {r.routeText}
                  {r.actionHint ? ` · ${r.actionHint}` : ''}
                  {!selected ? ' · 还没选舰队' : ''}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {/* 星产库存 + 卖出（贸易面板的「星产」分组接入前，这里是唯一出口） */}
      <div className="mt-3 border-t border-[#2b3550] pt-2">
        <div className="flex items-center gap-1.5">
          <Package size={13} className="text-cyan-400" />
          <span className="text-[12px] font-bold text-slate-200">星产库存</span>
          <span className="text-[11px] text-slate-500">卖出换成金币（数量与上限同源于仓库）</span>
        </div>
        {tradeRows.length === 0 ? (
          <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
            <ArrowLeft size={11} /> 还没有星产 —— 占有矿点后每回合自动产出。
          </p>
        ) : (
          <div className="mt-1 space-y-1">
            {tradeRows.map((t) => {
              const qty = Math.max(1, Math.min(sellQty[t.goodId] ?? 1, t.sellable));
              return (
                <div key={t.goodId} className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="w-16 text-slate-300">{t.name}</span>
                  <span className="text-slate-500">
                    ×{t.amount} · 单价 {t.unitPrice}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={t.sellable}
                    value={qty}
                    onChange={(e) =>
                      setSellQty((prev) => ({ ...prev, [t.goodId]: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="w-14 rounded-[5px] border border-[#33405f] bg-[#0f1729] px-1.5 py-0.5 text-right text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => onSell(t.goodId, qty)}
                    className="rounded-[6px] border border-emerald-600/70 bg-emerald-700/70 px-2 py-0.5 font-bold text-white hover:bg-emerald-600"
                  >
                    卖出（+{t.unitPrice * qty}）
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 一句提醒：矿点不是一次性收益（避免玩家以为挖一次就完了） */}
      <p className="mt-2 flex items-start gap-1 text-[11px] leading-relaxed text-slate-600">
        <AlertTriangle size={11} className="mt-0.5 shrink-0" />
        矿点占有后**每回合**产出，舰队可以召回；被劫掠会先宽限 2 回合、然后停产 —— 打退劫掠队并重新部署才恢复。
        带「防守」标签的舰队不能派去开采，同一支舰队也只能守一处矿点。
      </p>
    </div>
  );
}

export default memo(MiningSectionBase);
