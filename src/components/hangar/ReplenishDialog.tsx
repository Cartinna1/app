import { memo, useCallback, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { GameState } from '@/types/game';
import type { ReplenishPick, ShipCardId } from '@/types/battle';
import { quoteReplenish, replenishView } from '@/lib/battle/replenish';
import { formatBuildCost } from '@/lib/battle/shipyard';
import {
  defaultSeriesFilter,
  filterBySeries,
  pickSeriesFilter,
  resolveSeriesFilter,
  seriesGroups,
} from '@/lib/battle/seriesFilter';
import SeriesChipRow from './SeriesChipRow';

// ============================================================================
// 机库 · 舰队补充自选清单（全部自选口径）
//   · 战损提醒：lostShips 里每一条只用于显示“原来损了什么舰 + 小图”；
//     不再限制只能补同型，也不再因为损失是缴获舰而挡入口。
//   · 每个空位从「当前已解锁的可建造舰」里选一艘；可只选一部分。
//   · 判定与报价唯一真值 = lib/battle/replenish.quoteReplenish（与 reducer 同一份）。
//   · 本组件只持有选择态（哪个空位 / 选了哪艘 / 搜索词 / 系列页签），不自己判能不能造。
// ============================================================================

interface ReplenishDialogProps {
  state: GameState;
  fleetId: string;
  onCancel: () => void;
  onConfirm: (picks: ReplenishPick[]) => void;
}

function ReplenishDialogBase({ state, fleetId, onCancel, onConfirm }: ReplenishDialogProps) {
  const view = useMemo(() => replenishView(state, fleetId), [state, fleetId]);
  const slotCount = view.slots.length;
  /** 每个空位当前选的舰（null = 还没选）；下标对应 view.slots */
  const [picks, setPicks] = useState<Array<ShipCardId | null>>(() => view.slots.map(() => null));
  const [activeSlot, setActiveSlot] = useState(0);
  const [query, setQuery] = useState('');
  /** 系列页签：与船坞 / 卡库共用 seriesFilter 的同一套判定与配色（永远恰好选中一个系列） */
  const groups = useMemo(() => seriesGroups(view.candidates), [view.candidates]);
  const [seriesFilter, setSeriesFilter] = useState<string>(() => defaultSeriesFilter(groups));
  const activeSeries = resolveSeriesFilter(seriesFilter, groups);
  const pickSeries = useCallback((series: string) => {
    setSeriesFilter((prev) => pickSeriesFilter(prev, series));
  }, []);

  const activeIndex = Math.min(activeSlot, Math.max(0, slotCount - 1));
  const selectedPicks: ReplenishPick[] = [];
  picks.forEach((cardId, i) => {
    const slot = view.slots[i];
    if (cardId && slot) selectedPicks.push({ fromLost: slot.lostCardId, cardId });
  });
  const quote = selectedPicks.length > 0 ? quoteReplenish(state, fleetId, selectedPicks) : null;
  const canSubmit = view.ok && !!quote && quote.ok;
  const pickedCount = selectedPicks.length;

  const candidateOf = (id: ShipCardId) => view.candidates.find((c) => c.id === id);
  const seriesCandidates = filterBySeries(view.candidates, activeSeries);
  const q = query.trim().toLowerCase();
  const visibleCandidates = q
    ? seriesCandidates.filter((c) => `${c.name} ${c.series} ${c.rarity}`.toLowerCase().includes(q))
    : seriesCandidates;

  function pickCandidate(cardId: ShipCardId) {
    const next = picks.slice();
    next[activeIndex] = cardId;
    setPicks(next);
    const nextEmpty = next.findIndex((x) => !x);
    if (nextEmpty >= 0) setActiveSlot(nextEmpty);
  }

  function clearSlot(index: number) {
    const next = picks.slice();
    next[index] = null;
    setPicks(next);
    setActiveSlot(index);
  }

  function submit() {
    if (!quote || !quote.ok) return;
    onConfirm(quote.orders.map((o) => ({ ...o })));
  }

  const failReason = !view.ok
    ? view.reason || '现在不能补充'
    : quote && !quote.ok
      ? quote.reason
      : pickedCount === 0
        ? '请至少为 1 个空位选择一艘可建造舰。'
        : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="replenish-dialog-title"
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/80 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-cyan-400/20 bg-slate-950 shadow-[0_28px_80px_-22px_rgba(34,211,238,0.38)] sm:rounded-2xl">
        <div className="h-[2px] shrink-0 bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-400" aria-hidden="true" />

        <div className="flex items-start gap-3 px-4 pb-2 pt-4 md:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cyan-200">
                舰队补充
              </span>
            </div>
            <h3 id="replenish-dialog-title" className="mt-1.5 text-base font-bold tracking-wide text-slate-50">
              {view.fleetName || '舰队'} · 补位清单
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              已编入 {view.total} / {view.fleetSize} 艘
              {view.inflight > 0 ? ` · 在途补给 ${view.inflight} 艘已预留舰位` : ''}
              {' · '}可补 {view.capacityLeft} 个舰位
              {view.garrisonTravelTurns !== null
                ? ` · 舰队驻守矿点：造好后还需运输 ${view.garrisonTravelTurns} 回合到矿点`
                : ' · 舰队当前不在矿点驻守：造好后按现有投递规则入队'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="关闭补充清单"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#2b3550] bg-[#0f1729] text-slate-400 hover:text-slate-200"
          >
            <X size={15} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 md:px-5">
          {!view.ok ? (
            <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-amber-300">
              现在不能补充：{view.reason || '状态已变化'}。
            </p>
          ) : null}

          <section className="mt-1">
            <h4 className="text-[12px] font-bold text-slate-200">战损提醒</h4>
            {slotCount === 0 ? (
              <p className="mt-1.5 rounded-lg border border-dashed border-[#33405f] px-3 py-2 text-[11px] text-slate-500">
                当前没有待补位的战损空位。
              </p>
            ) : (
              <div className="mt-1.5 space-y-1.5">
                {view.slots.map((slot, i) => {
                  const chosen = picks[i] ? candidateOf(picks[i] as ShipCardId) : undefined;
                  const active = i === activeIndex;
                  return (
                    <div
                      key={slot.key}
                      className={`flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 ${
                        active ? 'border-cyan-400/70 bg-cyan-500/[0.07]' : 'border-[#2b3550] bg-[#0f1729]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveSlot(i)}
                        aria-pressed={active}
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left"
                      >
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                          空位 {i + 1}
                        </span>
                        <span className="text-[10px] text-slate-500">战损</span>
                        <img
                          src={slot.artSrc}
                          alt={slot.name}
                          className="h-8 w-14 rounded border border-[#2b3550] bg-slate-950 object-cover"
                        />
                        <span className="text-[12px] font-bold text-slate-200">{slot.name}</span>
                        <span className="text-[10px] text-slate-500">×1</span>
                        <span className="text-slate-600">→</span>
                        <span className="text-[10.5px] text-slate-500">补位</span>
                        {chosen ? (
                          <span className="inline-flex items-center gap-1.5">
                            <img
                              src={chosen.artSrc}
                              alt={chosen.name}
                              className="h-8 w-14 rounded border border-cyan-500/35 bg-slate-950 object-cover"
                            />
                            <span className="text-[12px] font-bold text-cyan-200">{chosen.name}</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-amber-300">未选择 · 点下方可建造舰</span>
                        )}
                      </button>
                      {picks[i] ? (
                        <button
                          type="button"
                          onClick={() => clearSlot(i)}
                          className="rounded border border-[#33405f] px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-slate-200"
                        >
                          清除
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-3">
            <h4 className="text-[12px] font-bold text-slate-200">
              {slotCount > 0 ? `为空位 ${activeIndex + 1} 选择可建造舰` : '可建造舰'}
            </h4>

            {view.candidates.length === 0 ? (
              <p className="mt-1.5 rounded-lg border border-dashed border-[#33405f] px-3 py-2 text-[11px] leading-relaxed text-slate-500">
                当前没有已解锁的可建造舰。
                {view.lockHint ? ` ${view.lockHint}` : ' 可到「船坞」页查看解锁条件。'}
              </p>
            ) : (
              <>
                <div className="mt-1.5">
                  <SeriesChipRow groups={groups} active={activeSeries} onPick={pickSeries} />
                </div>
                <div className="relative mt-1.5">
                  <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-600" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索当前系列的舰名 / 稀有度"
                    className="w-full rounded-lg border border-[#33405f] bg-[#0b1322] py-1.5 pl-7 pr-2 text-[11.5px] text-slate-200 outline-none placeholder:text-slate-600 focus:border-cyan-500"
                  />
                </div>
                <div className="mt-1.5 grid max-h-[300px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3 lg:grid-cols-4">
                  {visibleCandidates.map((c) => {
                    const selected = picks[activeIndex] === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pickCandidate(c.id)}
                        aria-pressed={selected}
                        title={c.reason || formatBuildCost(c.price)}
                        className={`min-w-0 rounded-lg border p-1 text-left transition-colors ${
                          selected
                            ? 'border-cyan-400 bg-cyan-900/25 ring-1 ring-cyan-400/40'
                            : c.ok
                              ? 'border-[#2b3550] bg-[#111a2d] hover:border-[#3f5c82]'
                              : 'border-amber-700/50 bg-[#111a2d]'
                        }`}
                      >
                        <div className="flex h-[52px] items-center justify-center overflow-hidden rounded border border-[#2b3550] bg-slate-950">
                          <img src={c.artSrc} alt={c.name} loading="lazy" className="h-full w-full object-cover" />
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-1">
                          <span className="truncate text-[11.5px] font-bold text-slate-200">{c.name}</span>
                          {selected ? <span className="shrink-0 text-[10px] font-bold text-cyan-300">已选</span> : null}
                        </div>
                        <div className="text-[9.5px] text-slate-500">{c.series} · {c.rarity} · {c.cost} 费</div>
                        <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                          {c.price.gold} 金币 · {c.turns} 回合
                        </div>
                        {!c.ok ? (
                          <div className="mt-0.5 text-[9.5px] leading-tight text-amber-400">{c.reason}</div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {visibleCandidates.length === 0 ? (
                  <p className="mt-1.5 text-[11px] text-amber-400">
                    当前系列下没有匹配的舰名 / 稀有度——可切换上方系列页签，或清空搜索词。
                  </p>
                ) : null}
                {view.lockedCount > 0 ? (
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-600">
                    还有 {view.lockedCount} 型未解锁，可到「船坞」页查看解锁条件。
                    {view.lockHint ? ` ${view.lockHint}` : ''}
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>

        <div className="shrink-0 border-t border-[#1d2a44] bg-slate-950 px-4 pb-4 pt-2.5 md:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-slate-400">
            <span>
              已选 <b className="text-cyan-200">{pickedCount}</b> / {slotCount} 个空位
            </span>
            <span>
              已占舰位 {view.committed} / {view.fleetSize}
              {view.inflight > 0 ? `（含在途 ${view.inflight}）` : ''}
            </span>
          </div>
          {quote && quote.ok ? (
            <p className="mt-1 text-[11px] text-amber-300">
              本次预计花费：{formatBuildCost(quote.cost)}
            </p>
          ) : null}
          {failReason ? (
            <p className="mt-1 text-[11px] leading-relaxed text-amber-400">{failReason}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-[#33405f] bg-[#101a2c] px-3 py-1.5 text-[12px] font-bold text-slate-300 hover:bg-[#16243b]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={submit}
              className="rounded-lg border border-cyan-600 bg-cyan-700 px-4 py-1.5 text-[12px] font-bold text-white hover:enabled:bg-cyan-600 disabled:cursor-not-allowed disabled:border-[#2b3550] disabled:bg-[#1b2740] disabled:text-slate-600"
            >
              确认补充 {pickedCount} 艘
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(ReplenishDialogBase);
