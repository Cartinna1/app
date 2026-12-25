import { memo, useState } from 'react';
import type { GameState } from '@/types/game';
import type { StarProductId, StarTier } from '@/types/starTech';
import { STAR_PRODUCT_BY_ID, STAR_PRODUCT_IDS } from '@/data/starTech/index';
import { getSellPriceBreakdown } from '@/data/modules';
import { tradeHereBlock } from '@/lib/galaxy/access';
import {
  STAR_PRICE_LIMITS,
  getStarProductMarketPrice,
  getStarProductSellGate,
  getStarProductSellRevenue,
  getStarProductSellUnitPrice,
} from '@/lib/starTech/sell';
import { getStarItemCount } from '@/lib/starTech/inventory';
import StarArt from './StarArt';

export interface StarExportPanelProps {
  /** 出口的门禁 / 行情 / 预览单价 / 到账全部读这一份完整 GameState（与 useTrade 结算同源） */
  state: GameState;
  /** 出售（稳定回调 = useStableActions 的 sellStarProduct）；回执原样显示，组件不重算收益 */
  onSell: (productId: StarProductId, quantity: number) => { success: boolean; message: string };
}

const TIER_BADGE: Record<StarTier, { label: string; className: string }> = {
  1: { label: '一阶', className: 'border-cyan-500/50 bg-cyan-900/40 text-cyan-200' },
  2: { label: '二阶', className: 'border-violet-500/50 bg-violet-900/40 text-violet-200' },
  3: { label: '三阶', className: 'border-amber-500/50 bg-amber-900/40 text-amber-200' },
};

interface ExportFeedback {
  ok: boolean;
  text: string;
}

/**
 * 贸易 →「星工出口」子页（阶段 5B2）。
 * 只列星工仓库里库存 > 0 的 SP 成品（按 STAR_PRODUCT_IDS 固定顺序），不列特材 / 原料 / 星产。
 * 行情价、预览单价、预计到账与可卖门禁全部调 lib/starTech/sell.ts 的纯函数（唯一真值），
 * 数量这里只存输入框文本与临时回执，不复制库存；出售后以 props.state 的新库存重新派生。
 */
function StarExportPanel({ state, onSell }: StarExportPanelProps) {
  /** 每个制品一条输入框文本（默认 '1'）；库存本身不作为 state 保存 */
  const [qtyInput, setQtyInput] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null);

  const ship = state.ships[0];
  const hereBlock = tradeHereBlock(ship);
  const breakdown = ship ? getSellPriceBreakdown(ship) : null;
  /** 只列在库的 SP 成品（STAR_PRODUCT_IDS 固定顺序 → 过滤库存 > 0） */
  const owned = STAR_PRODUCT_IDS
    .map((id) => ({ id, def: STAR_PRODUCT_BY_ID[id], stock: getStarItemCount(state.starIndustry, id) }))
    .filter((row) => row.stock > 0);

  const handleSell = (productId: StarProductId) => {
    const raw = qtyInput[productId] ?? '1';
    const qty = /^\d+$/.test(raw) ? Number(raw) : 0;
    const gate = getStarProductSellGate(state, productId, qty);
    if (!gate.ok) {
      setFeedback({ ok: false, text: gate.reason ?? '星工出口失败' });
      return;
    }
    const res = onSell(productId, qty);
    setFeedback({ ok: res.success, text: res.message });
    if (res.success) setQtyInput((prev) => ({ ...prev, [productId]: '1' }));
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/60 p-4 md:p-5">
      <div>
        <h3 className="text-lg font-bold text-slate-200">星工出口</h3>
        <p className="mt-1 text-xs text-slate-400">
          只收购深空科技制品（SP 成品）。单价 = 本回合行情价 × 母舰/事件/联盟卖价加成；停靠势力星系才能卖；没有出售数量上限，可卖到库存为 0。
        </p>
        <p className="mt-1 text-xs text-slate-500">
          星工行情每回合滚动（单回合涨跌上限 ±{Math.round(STAR_PRICE_LIMITS.maxUp * 100)}%），这里只显示当前回合的行情价。
        </p>
      </div>

      {hereBlock && (
        <p className="rounded-lg border border-red-700/50 bg-red-900/20 px-3 py-2 text-xs text-red-300">{hereBlock}</p>
      )}

      {owned.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-700 bg-slate-800/40 px-4 py-8 text-center text-sm text-slate-400">
          仓库里还没有深空科技制品——先到「星工制造」生产
        </p>
      ) : (
        <div className="space-y-3">
          {owned.map(({ id, def, stock }) => {
            const raw = qtyInput[id] ?? '1';
            const qty = /^\d+$/.test(raw) ? Number(raw) : 0;
            const marketPrice = getStarProductMarketPrice(state.starIndustry, id);
            const unitPrice = getStarProductSellUnitPrice(state, id);
            const revenue = getStarProductSellRevenue(state, id, qty);
            const gate = getStarProductSellGate(state, id, qty);
            const diffPct = Math.round((marketPrice / def.basePrice - 1) * 100);
            const tier = TIER_BADGE[def.tier];
            return (
              <div key={id} className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                <div className="flex gap-3">
                  <StarArt kind="warehouse" id={def.id} tier={def.tier} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-slate-400">{def.id}</span>
                      <span className="text-sm font-bold text-slate-100">{def.name}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${tier.className}`}>{tier.label}</span>
                      <span className="ml-auto text-xs font-bold text-cyan-300">持有 {stock}</span>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="text-slate-500">基准收购价</dt>
                        <dd className="text-slate-300">{def.basePrice.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">本回合行情价</dt>
                        <dd className="text-slate-300">
                          {marketPrice.toLocaleString()}
                          <span className={`ml-1 ${diffPct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            ({diffPct >= 0 ? '+' : ''}{diffPct}%)
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">卖价加成</dt>
                        <dd className="text-slate-300">×{breakdown ? breakdown.multiplier.toFixed(2) : '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">预览单价</dt>
                        <dd className="font-bold text-yellow-400">{unitPrice.toLocaleString()}</dd>
                      </div>
                    </dl>
                    {breakdown && (
                      <p className="mt-1 text-[10px] text-slate-500">
                        加成明细：母舰 +{breakdown.skillPercent}% · 事件 +{breakdown.eventPercent}% · 联盟 +{breakdown.alliancePercent}%
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-400">数量</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={raw}
                    aria-label={`${def.name} 出售数量`}
                    onChange={(e) => {
                      const next = e.target.value.replace(/[^0-9]/g, '');
                      setQtyInput((prev) => ({ ...prev, [id]: next }));
                      setFeedback(null);
                    }}
                    className="w-20 rounded-lg border border-slate-600 bg-slate-800 px-2 py-1.5 text-right text-sm text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setQtyInput((prev) => ({ ...prev, [id]: String(stock) }));
                      setFeedback(null);
                    }}
                    className="rounded-lg bg-slate-700 px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:bg-slate-600"
                  >
                    全部
                  </button>
                  <span className="text-xs text-slate-400">
                    预计到账 <span className="font-bold text-yellow-400">{revenue.toLocaleString()}</span> 金币（1..{stock}）
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-xs ${gate.ok ? 'text-slate-500' : 'text-red-400'}`}>
                    {gate.ok ? `可出售，最多 ${stock} 件` : gate.reason}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSell(id)}
                    disabled={!gate.ok}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-500"
                  >
                    确认出售
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feedback && (
        <p
          className={`rounded-lg border px-3 py-2 text-sm ${
            feedback.ok
              ? 'border-green-700/50 bg-green-900/20 text-green-400'
              : 'border-red-700/50 bg-red-900/20 text-red-400'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}

export default memo(StarExportPanel);
