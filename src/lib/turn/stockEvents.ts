import type { ChoiceEvent, Mothership, Stock, StockEffect, StockEventKind } from '@/types/game';
import { getStockSellFeeMult } from '@/data/gameData';

// ==================== 股票事件结算（唯一真值） ====================
// 事件卡只写数据（data/stockEvents.ts），"改谁、改多少、怎么改"全部在这里。
//
// ⚠ 这是「事件与股票隔绝」的唯一例外：
//   · 允许：改持仓数量 / 加停牌 / 收罚金；
//   · 禁止：写 currentPrice / prices（价格只能由 lib/turn/priceFluctuation.ts 改），
//           也禁止在事件文案里承诺股价涨跌。
//
// ⚠ 本模块**假定**事件自身的 resources 为空（当前四张卡都是）。若将来给股票事件加金币奖励，
//   罚金结算会和 useEvent 的资源结算抢同一个 gold 字段，需要改成「一次 updater 里串行结算」。

/** 当前持股（数量 > 0）的股票 id 列表 */
export function getHeldStockIds(ship: Mothership): string[] {
  return Object.entries(ship.stockHoldings)
    .filter(([, qty]) => qty > 0)
    .map(([id]) => id);
}

/** 持仓市值（按当前价；找不到价格按 0 计） */
export function getHoldingsValue(ship: Mothership, stocks: Stock[]): number {
  return getHeldStockIds(ship).reduce((sum, id) => {
    const price = stocks.find((s) => s.id === id)?.currentPrice ?? 0;
    return sum + price * (ship.stockHoldings[id] || 0);
  }, 0);
}

/** 持仓市值最大的那只；没有持仓返回 null */
export function getLargestHoldingId(ship: Mothership, stocks: Stock[]): string | null {
  let best: string | null = null;
  let bestValue = -1;
  for (const id of getHeldStockIds(ship)) {
    const price = stocks.find((s) => s.id === id)?.currentPrice ?? 0;
    const value = price * (ship.stockHoldings[id] || 0);
    if (value > bestValue) { bestValue = value; best = id; }
  }
  return best;
}

/** 持仓市值最大的板块；没有持仓返回 null */
export function getLargestHeldSector(ship: Mothership, stocks: Stock[]): string | null {
  const bySector = new Map<string, number>();
  for (const id of getHeldStockIds(ship)) {
    const stock = stocks.find((s) => s.id === id);
    if (!stock) continue;
    const value = stock.currentPrice * (ship.stockHoldings[id] || 0);
    bySector.set(stock.sector, (bySector.get(stock.sector) || 0) + value);
  }
  let best: string | null = null;
  let bestValue = -1;
  for (const [sector, value] of bySector) {
    if (value > bestValue) { bestValue = value; best = sector; }
  }
  return best;
}

/** 停牌剩余回合（0 = 未停牌）。唯一判据：`解冻回合 > 当前回合` 即停牌中。 */
export function getStockFreezeRemaining(ship: Mothership, stockId: string, turn: number): number {
  const until = ship.stockFreeze?.[stockId] ?? 0;
  return until > turn ? until - turn : 0;
}

/** 停牌时禁止卖出的中文原因（null = 可以卖）；结算守卫与面板禁用态共用 */
export function getStockFreezeBlock(ship: Mothership, stockId: string, turn: number, stockName?: string): string | null {
  const until = ship.stockFreeze?.[stockId] ?? 0;
  if (until <= turn) return null;
  const name = stockName || stockId;
  return `「${name}」停牌中：第 ${until} 回合复牌（还剩 ${until - turn} 回合），期间不能卖出`;
}

/** 事件目标：按效果选出要处理的股票 id（空数组 = 没有可处理持仓） */
export function resolveStockEventTargets(ship: Mothership, stocks: Stock[], effect: StockEffect): string[] {
  const held = getHeldStockIds(ship);
  if (held.length === 0) return [];
  if (effect.kind === 'sector') {
    const sector = getLargestHeldSector(ship, stocks);
    if (!sector) return [];
    return held.filter((id) => stocks.find((s) => s.id === id)?.sector === sector);
  }
  if (effect.kind === 'all') return held;
  const largest = getLargestHoldingId(ship, stocks);
  return largest ? [largest] : [];
}

export interface StockEffectResult {
  ship: Mothership;
  /** 给结果卡与事件记录看的结算摘要（含股票名、股数、金额） */
  summary: string;
  /** 是否真的改了什么（没有持仓 / 无效果 = false，调用方可不派发） */
  changed: boolean;
}

/** 结算一个股票事件效果：改持仓 / 收罚金 / 加停牌，返回新的 ship 与摘要（纯函数）。 */
export function applyStockEffect(ship: Mothership, stocks: Stock[], effect: StockEffect, turn: number): StockEffectResult {
  const targets = resolveStockEventTargets(ship, stocks, effect);
  if (targets.length === 0) {
    return { ship, summary: '你当前没有相关股票持仓，这件事与你无关。', changed: false };
  }

  const nameOf = (id: string) => stocks.find((s) => s.id === id)?.name || id;
  const priceOf = (id: string) => stocks.find((s) => s.id === id)?.currentPrice ?? 0;
  const holdings: Record<string, number> = { ...ship.stockHoldings };
  const costs: Record<string, number> = { ...ship.stockCosts };
  let gold = ship.gold;

  // ===== ① 持仓按比例变化（暴雷 / 板块危机 / 利好） =====
  if (typeof effect.pct === 'number' && effect.pct !== 0) {
    const parts: string[] = [];
    for (const id of targets) {
      const qty = holdings[id] || 0;
      if (qty <= 0) continue;
      const delta = Math.round((qty * effect.pct) / 100);
      if (delta === 0) continue;
      const price = priceOf(id);
      const newQty = Math.max(0, qty + delta);
      const movedQty = Math.abs(newQty - qty);
      const movedValue = Math.round(movedQty * price);
      if (newQty <= 0) {
        delete holdings[id];
        delete costs[id];
      } else {
        holdings[id] = newQty;
        if (delta > 0) {
          // 获利加仓：新份额按现价折入成本
          const oldCost = costs[id] || price;
          costs[id] = Math.round(((oldCost * qty + price * delta) / newQty) * 100) / 100;
        }
      }
      parts.push(`${delta < 0 ? '减' : '增'} ${movedQty} 股「${nameOf(id)}」（约 ${movedValue.toLocaleString()} 金币）`);
    }
    return {
      ship: { ...ship, stockHoldings: holdings, stockCosts: costs },
      summary: parts.length
        ? `${effect.pct < 0 ? '持仓受损' : '持仓获利'}：${parts.join('；')}`
        : '你的持仓太少，这次没有实际影响。',
      changed: parts.length > 0,
    };
  }

  // ===== ② 折价转让（强制卖出） =====
  if (effect.sell) {
    const parts: string[] = [];
    let goldDelta = 0;
    for (const id of targets) {
      const qty = holdings[id] || 0;
      if (qty <= 0) continue;
      const sellQty = Math.max(0, Math.min(qty, Math.round((qty * effect.sell.pct) / 100)));
      if (sellQty <= 0) continue;
      const revenue = Math.round(
        priceOf(id) * sellQty * (effect.sell.priceFactor ?? 1) * getStockSellFeeMult(ship),
      );
      goldDelta += revenue;
      const left = qty - sellQty;
      if (left <= 0) {
        delete holdings[id];
        delete costs[id];
      } else {
        holdings[id] = left;
      }
      parts.push(`卖出 ${sellQty} 股「${nameOf(id)}」，到账 ${revenue.toLocaleString()} 金币`);
    }
    if (parts.length === 0) {
      return { ship, summary: '你没有可卖的持仓。', changed: false };
    }
    gold += goldDelta;
    return {
      ship: { ...ship, stockHoldings: holdings, stockCosts: costs, gold },
      summary: `折价转让：${parts.join('；')}`,
      changed: true,
    };
  }

  // ===== ③ 监管罚金（金币不足按现价强制卖出补缴） =====
  if (typeof effect.finePct === 'number' && effect.finePct > 0) {
    const base = getHoldingsValue(ship, stocks);
    const fine = Math.round((base * effect.finePct) / 100);
    if (fine <= 0) {
      return { ship, summary: '罚金计算为 0，你没有损失。', changed: false };
    }
    let goldDelta = -fine;
    const forced: string[] = [];
    if (ship.gold < fine) {
      let shortfall = fine - ship.gold;
      // 按市值从大到小强平，只卖到够交罚款为止（按现价、不额外收手续费）
      const sorted = [...targets].sort((a, b) => priceOf(b) * (holdings[b] || 0) - priceOf(a) * (holdings[a] || 0));
      for (const id of sorted) {
        if (shortfall <= 0) break;
        const qty = holdings[id] || 0;
        const price = priceOf(id);
        if (qty <= 0 || price <= 0) continue;
        const needed = Math.min(qty, Math.ceil(shortfall / price));
        const proceeds = needed * price;
        const left = qty - needed;
        if (left <= 0) {
          delete holdings[id];
          delete costs[id];
        } else {
          holdings[id] = left;
        }
        goldDelta += proceeds;
        shortfall -= proceeds;
        forced.push(`卖出 ${needed} 股「${nameOf(id)}」补缴 ${proceeds.toLocaleString()} 金币`);
      }
    }
    gold += goldDelta;
    const fineText = `罚金 ${fine.toLocaleString()} 金币（持仓市值 ${base.toLocaleString()} 的 ${effect.finePct}%）`;
    return {
      ship: { ...ship, stockHoldings: holdings, stockCosts: costs, gold },
      summary: forced.length ? `${fineText}；金币不足，${forced.join('；')}` : fineText,
      changed: true,
    };
  }

  // ===== ④ 停牌（只锁不扣） =====
  if (typeof effect.freezeTurns === 'number' && effect.freezeTurns > 0) {
    const freeze: Record<string, number> = { ...(ship.stockFreeze || {}) };
    const parts: string[] = [];
    for (const id of targets) {
      const until = turn + effect.freezeTurns;
      freeze[id] = until;
      parts.push(`「${nameOf(id)}」停牌 ${effect.freezeTurns} 回合（第 ${until} 回合复牌）`);
    }
    return {
      ship: { ...ship, stockFreeze: freeze },
      summary: parts.join('；'),
      changed: parts.length > 0,
    };
  }

  return { ship, summary: '这件事没有对你的股票造成影响。', changed: false };
}

// ==================== 事件卡上的"点名"（展示用，实时跟随当前持仓） ====================
// 为什么实时算而不是在抽取时锁死：事件效果在**选择那一刻**才结算（applyStockEffect 也按当前持仓选目标），
// 卡片上显示的名字必须与结算目标同源；玩家中途卖掉重仓股再回来，卡片会跟着改口，不会出现"说扣 A、实际扣 B"。

export interface StockEventTarget {
  kind: StockEventKind;
  /** single/freeze：持仓市值最大的那只的名字 */
  stockName?: string;
  /** single/freeze：该股股数 */
  qty?: number;
  /** sector：持仓市值最大的板块 */
  sector?: string;
  /** 涉及的股票只数 */
  count: number;
  /** 涉及市值 */
  value: number;
  /** 组合总市值（算占比用） */
  totalValue: number;
}

/** 取事件里第一个带 stockEffect 的 outcome 的效果（四张卡各自同一种 kind，取第一个即可） */
export function findStockEffect(event: ChoiceEvent): StockEffect | null {
  for (const opt of event.options) {
    for (const oc of opt.outcomes) {
      if (oc.stockEffect) return oc.stockEffect;
    }
  }
  return null;
}

/** 事件卡"点名"用的目标描述；没有持仓 / 不是股票事件返回 null */
export function describeStockEventTarget(ship: Mothership, stocks: Stock[], event: ChoiceEvent): StockEventTarget | null {
  const effect = findStockEffect(event);
  if (!effect) return null;
  const held = getHeldStockIds(ship);
  if (held.length === 0) return null;
  const totalValue = getHoldingsValue(ship, stocks);
  const priceOf = (id: string) => stocks.find((s) => s.id === id)?.currentPrice ?? 0;

  if (effect.kind === 'sector') {
    const sector = getLargestHeldSector(ship, stocks);
    if (!sector) return null;
    const ids = held.filter((id) => stocks.find((s) => s.id === id)?.sector === sector);
    const value = ids.reduce((sum, id) => sum + priceOf(id) * (ship.stockHoldings[id] || 0), 0);
    return { kind: 'sector', sector, count: ids.length, value, totalValue };
  }
  if (effect.kind === 'all') {
    return { kind: 'all', count: held.length, value: totalValue, totalValue };
  }
  const id = getLargestHoldingId(ship, stocks);
  if (!id) return null;
  const qty = ship.stockHoldings[id] || 0;
  return {
    kind: effect.kind,
    stockName: stocks.find((s) => s.id === id)?.name || id,
    qty,
    count: 1,
    value: priceOf(id) * qty,
    totalValue,
  };
}

/** 卡片顶部那行"本次涉及"（唯一文案出处；与 describeStockEventTarget 同源） */
export function formatStockEventTargetLine(target: StockEventTarget): string {
  const pct = target.totalValue > 0 ? Math.round((target.value / target.totalValue) * 100) : 0;
  if (target.kind === 'sector') {
    return `本次涉及：「${target.sector}」板块 ${target.count} 只，市值约 ${target.value.toLocaleString()} 金币（占持仓 ${pct}%）`;
  }
  if (target.kind === 'all') {
    return `本次涉及：全部 ${target.count} 只持仓，市值约 ${target.value.toLocaleString()} 金币`;
  }
  return `本次涉及：「${target.stockName}」${(target.qty || 0).toLocaleString()} 股，市值约 ${target.value.toLocaleString()} 金币（占持仓 ${pct}%）`;
}

/** 把事件描述里的 {stock} / {sector} / {count} / {value} 换成当前目标；没有目标时用兜底措辞 */
export function formatStockEventText(text: string, target: StockEventTarget | null): string {
  if (!text.includes('{')) return text;
  return text
    .replace(/\{stock\}/g, target?.stockName || '那只股票')
    .replace(/\{sector\}/g, target?.sector || '那个板块')
    .replace(/\{count\}/g, String(target?.count ?? 0))
    .replace(/\{value\}/g, (target?.value ?? 0).toLocaleString());
}
