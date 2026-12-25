// ==================== 价格波动（纯逻辑，从 useTurn 抽离） ====================
// 股票多因子（基础随机 + 均值回归 + 动量 + 板块联动 + 供需）；computePriceFluctuation
// 直接作为 FUNCTIONAL_UPDATE 的 updater。
// ⚠ **股票有休市**（回合尾数 3/4/7/8）：休市日整块冻结（不结算、不掷退市骰、不能买卖），
//   判据唯一真值 = isStockMarketClosed；原料与产品不受影响。
// ⚠ 「供需」因子当前恒为 0（死代码），原因与修复前提见 calculateDemandEffect 上方注释。
// ⚠ 事件系统不参与市场价格：历史上的"情报"（事件发放 → 下回合定向偏移）已彻底移除，
//   新增的市场影响一律走独立的态势/消息面机制（见本文件股票因子的接入点），勿再从事件回接。
// ⚠ 星工制品行情（starIndustry.productPrices）同样每回合独立波动、**不受股票休市影响**；
//   它的随机抽取统一排在原料 / 产品 / 股票（含退市骰）的全部既有随机调用之后（见文件末尾），
//   只在末尾追加，不改变旧系统在同一随机序列下的结果。

import type { GameState, Mothership, Product, RawMaterial, Stock } from '@/types/game';
import { MAT_MAX_UP, PRODUCT_PRICE_LIMITS, EVENT_LOG_LIMIT, createStockRefill } from '@/data/gameData';
import { getStockRefill } from '@/data/stockRefills';
import { pushGoldLog } from './goldLog';
import { fluctuateStarProductPrices } from '@/lib/starTech/sell';

// ===== 股票：地板与退市（2026-10 用户口径：不要保管费；退市给 10% 残值，且必须有预警出口） =====
/** 价格地板 = 基准价的 2%（原 20%）。⚠ 必须再钳 ≥1：公式里有 (price−ref)/ref 与 cost=price×1.03，价格归零会除以 0 */
const STOCK_FLOOR_RATIO = 0.02;
/** 退市风险区与每回合概率（越深越危险；蒙特卡洛定档：无脑抄底 10 回合从 +75% 降到 ≈0）
 *   跌破基准价 65%（MID）→ 每回合 3%；跌破 85%（DEEP）→ 每回合 12% */
const DELIST_DEEP = -0.85, DELIST_MID = -0.65, DELIST_P_DEEP = 0.12, DELIST_P_MID = 0.03;
/** 退市清算：按退市时的价格折 10% 返还持仓者（不是归零） */
const DELIST_RESIDUAL = 0.1;
/** 重整上限：一只股票最多重整 5 次（第 6 次退市即彻底关闭，由 data/stockRefills.ts 的全新公司补位） */
const MAX_RESTRUCTURES = 5;
/** 退市/重整唯一真值（UI 与"下一回合预告"都读它，别硬编码任何阈值或概率） */
export const STOCK_DELIST = {
  DEEP: DELIST_DEEP,
  MID: DELIST_MID,
  P_DEEP: DELIST_P_DEEP,
  P_MID: DELIST_P_MID,
  RESIDUAL: DELIST_RESIDUAL,
  MAX_RESTRUCTURES,
};

// 板块列表（用于生成板块风气）
const SECTORS = ['能源', '科技', '军工', '生物', '医疗', '金融', '资源', '科研教育', '基建设施', '娱乐服务'];

// ==================== 休市（唯一真值） ====================
/** 休市判据：**第 fromTurn 回合结束、进入下一回合**时，股票不结算。
 *  尾数 3 / 4 / 7 / 8 = 休市（10 回合一轮：开 1/2 → 停 3/4 → 开 5/6 → 停 7/8 → 开 9/0）。
 *  ⚠ 休市日同时**禁止买卖**（`getStockTradingBlock`）；原料与产品**不**休市（它们不是股票）。 */
export const STOCK_MARKET_CLOSED_REMAINDERS: readonly number[] = [3, 4, 7, 8];

/** 第 fromTurn 回合结束 → 下一回合，股票是否休市（不结算、不掷退市骰）。 */
export function isStockMarketClosed(fromTurn: number): boolean {
  const digit = ((Math.trunc(fromTurn) % 10) + 10) % 10;
  return STOCK_MARKET_CLOSED_REMAINDERS.includes(digit);
}

/** 从 turn 起（含）第一个**开市日**：当天可以交易，且当天结束时股价会结算。
 *  休市日对应的 `nextStockOpenTurn` 就是"第 N 回合开市"那句文案的唯一来源。 */
export function nextStockOpenTurn(turn: number): number {
  let t = Math.max(1, Math.trunc(turn));
  while (isStockMarketClosed(t)) t += 1;
  return t;
}

/** 一次结算的口径 —— 股票列表「涨跌」列的**唯一真值**（桌面表格与手机卡片共用）。
 *  `closed: true` = 上一次结算因休市没跑，UI 应显示「休市」而不是把上一次的涨跌幅再摆一遍。 */
export interface StockDayChange {
  closed: boolean;
  pct: number;
}

export function getStockDayChange(stock: Stock, turn: number): StockDayChange {
  if (isStockMarketClosed(turn - 1)) return { closed: true, pct: 0 };
  const prevPrice = stock.prices[stock.prices.length - 2];
  if (!prevPrice) return { closed: false, pct: 0 };
  return { closed: false, pct: ((stock.currentPrice - prevPrice) / prevPrice) * 100 };
}

/** 休市日禁止交易（买入/卖出动作层的唯一判据）：null = 可交易，否则是给玩家看的中文原因。 */
export function getStockTradingBlock(turn: number): string | null {
  if (!isStockMarketClosed(turn)) return null;
  return `休市日暂停买卖（回合尾数 ${STOCK_MARKET_CLOSED_REMAINDERS.join(' / ')}），第 ${nextStockOpenTurn(turn)} 回合开市`;
}

// 供需影响计算（简化版：统计本回合净买入量）
// ⚠ **本因子当前恒为 0，是死代码，不要"顺手修"**：买卖记账写的是点击那一刻的回合 N，
//   而本函数是在回合 +1 之后才跑的（prev.turn = N+1），`buyTurn === currentTurn` 永远不成立。
//   更麻烦的是即使回合对上，买入侧加的是 `stockHoldings`（买入后的**总持仓**）而不是当回合买入量，
//   且没有上限：100 股就 +2%、1000 股 +20% —— 一修就成"大额买入→次日卖出"的印钞机。
//   要启用必须另做：记录当回合买入数量 + 单回合效应上限 + 只作用于下一开盘日。见 AGENTS 股票段。
function calculateDemandEffect(ships: Mothership[], stockId: string, currentTurn: number): number {
  const CIRCULATION_BASE = 100; // 虚拟基准流通量
  const DEMAND_COEFF = 0.02; // 每100股净买入推价2%

  let netBuy = 0;
  ships.forEach((ship) => {
    // 买入：如果本回合买入了这只股票
    const buyTurn = ship.stockBuyTurn[stockId];
    if (buyTurn === currentTurn) {
      netBuy += ship.stockHoldings[stockId] || 0;
    }
    // 卖出：如果本回合卖出了这只股票
    const sellTurn = ship.stockSellThisTurn?.[stockId];
    if (sellTurn === currentTurn) {
      netBuy -= ship.stockSellQtyThisTurn?.[stockId] || 0;
    }
  });

  return (netBuy / CIRCULATION_BASE) * DEMAND_COEFF;
}

/** 原料价格波动（每回合完全独立、直接基于基准价计算）——**不受股票休市影响**。
 *  从 computePriceFluctuation 逐字搬出，只把 `prev.materials` 改成入参。 */
function fluctuateMaterials(prevMaterials: RawMaterial[]): RawMaterial[] {
  // 例：基准500，涨→随机147%→500×1.147=573.5；跌→随机10%→500×0.9=450
  const MAT_MAX_DOWN = 0.15;
  return prevMaterials.map((m) => {
    const base = m.basePrice;
    const maxUp = MAT_MAX_UP[m.id] || 2.0;

    let multiplier: number;
    if (Math.random() < 0.5) {
      // 50%概率跌：基准价 × (1 - 随机0%~15%)
      multiplier = 1 - Math.random() * MAT_MAX_DOWN;
    } else {
      // 50%概率涨：基准价 × (1 + 随机0%~maxUp%)
      multiplier = 1 + Math.random() * maxUp;
    }

    let newPrice = Math.round(base * multiplier);

    // 上下限保护
    const upperLimit = Math.round(base * (1 + maxUp));
    const lowerLimit = Math.round(base * (1 - MAT_MAX_DOWN));
    newPrice = Math.max(lowerLimit, Math.min(upperLimit, newPrice));
    newPrice = Math.max(10, newPrice);
    return { ...m, prices: [...m.prices, newPrice].slice(-30), currentPrice: newPrice };
  });
}

/** 产品售价波动（每回合完全独立、直接基于基准价计算）——**不受股票休市影响**。
 *  从 computePriceFluctuation 逐字搬出，只把 `prev.products` 改成入参。 */
function fluctuateProducts(prevProducts: Product[]): Product[] {
  // 例：基准1000，涨→随机20%→1000×1.2=1200；跌→随机15%→1000×0.85=850
  return prevProducts.map((p) => {
    const base = p.baseSellPrice;
    const limits = PRODUCT_PRICE_LIMITS[p.id] || { maxUp: 0.20, maxDown: 0.15 };

    let multiplier: number;
    if (Math.random() < 0.5) {
      // 50%概率跌：基准价 × (1 - 随机0%~maxDown%)
      multiplier = 1 - Math.random() * limits.maxDown;
    } else {
      // 50%概率涨：基准价 × (1 + 随机0%~maxUp%)
      multiplier = 1 + Math.random() * limits.maxUp;
    }

    let newPrice = Math.round(base * multiplier);

    // 上下限保护
    const upperLimit = Math.round(base * (1 + limits.maxUp));
    const lowerLimit = Math.round(base * (1 - limits.maxDown));
    newPrice = Math.max(lowerLimit, Math.min(upperLimit, newPrice));
    newPrice = Math.max(10, newPrice);
    return { ...p, sellPrices: [...p.sellPrices, newPrice], currentSellPrice: newPrice };
  });
}

/** 价格波动 updater：股票多因子模型 + 原料/产品独立波动。
 *  `fromTurn` = **正在结束的那一回合**（由 `useTurn.fluctuatePrices` 显式传入）。
 *  ⚠ 本函数是在回合已经 +1 之后才派发的，所以里面的 `prev.turn` 是 N+1：
 *    判休市**只能用入参 fromTurn**，不要拿 prev.turn 判、更不要写 `prev.turn - 1` 去猜。 */
export function computePriceFluctuation(prev: GameState, fromTurn: number): GameState {
  // 原料 / 产品：每回合独立波动，**与股票休市无关**（它们不是股票；交易与生产都依赖它们）
  const materials = fluctuateMaterials(prev.materials);
  const products = fluctuateProducts(prev.products);

  // 休市：股票整块冻结 —— 价格、走势、退市骰、清算、重整/补位、事件记录全部不动，
  // 只带回原料与产品的新价格（船的持仓、金币流水也保持不变）；星工行情照常滚动（不是股票）。
  if (isStockMarketClosed(fromTurn)) {
    return {
      ...prev,
      materials,
      products,
      starIndustry: fluctuateStarProductPrices(prev.starIndustry),
    };
  }

  // 1. 先计算板块风气（每回合一次性生成，同板块共享）
  const sectorBiases: Record<string, number> = {};
  SECTORS.forEach((sector) => {
    sectorBiases[sector] = (Math.random() - 0.5) * 2 * 0.05; // ±5%
  });

  // 2. 股票波动（四因子：基础随机 + 均值回归 + 动量 + 板块联动 + 供需）
  let stocks = prev.stocks.map((s) => {
    if (s.delisted) return s;                                    // 已退市：价格冻结，不再参与波动
    const baseChange = (Math.random() - 0.5) * 2 * s.volatility;
    const deviation = (s.currentPrice - s.basePrice) / s.basePrice;
    const meanReversion = -deviation * 0.2; // 减弱回拉（旧0.4→新0.2）
    const lastChange = s.prices.length >= 2 ? (s.prices[s.prices.length - 1] - s.prices[s.prices.length - 2]) / s.prices[s.prices.length - 2] : 0;
    const momentum = lastChange * 0.25; // 加强趋势（旧0.15→新0.25）
    const sectorBias = sectorBiases[s.sector] || 0; // 板块联动
    const demandEffect = calculateDemandEffect(prev.ships, s.id, prev.turn); // 供需影响

    // ===== 市场态势接入点：将来新增的板块/个股影响因子（政策、局势、财报等）在此处加算 =====
    const totalChange = baseChange + meanReversion + momentum + sectorBias + demandEffect;
    const rawPrice = Math.round(s.currentPrice * (1 + totalChange));
    // 价格保护：下限 basePrice*2%（且 ≥1），上限 basePrice*3.0
    const newPrice = Math.max(1, Math.max(Math.round(s.basePrice * STOCK_FLOOR_RATIO), Math.min(Math.round(s.basePrice * 3.0), rawPrice)));
    // 退市判定：跌得越深，每回合退市概率越高（命中则价格冻结在当回合、标记 delisted）
    const dev = (newPrice - s.basePrice) / s.basePrice;
    const p = dev < DELIST_DEEP ? DELIST_P_DEEP : dev < DELIST_MID ? DELIST_P_MID : 0;
    const delisted = p > 0 && Math.random() < p;
    return { ...s, prices: [...s.prices, newPrice].slice(-30), currentPrice: newPrice, delisted: delisted || undefined };
  });

  // 2b. 退市清算：本回合**新**退市的股票，按最后价的 10% 折成金币返给持仓者，持仓清零并写金币流水
  const newlyDelisted = stocks.filter((s, i) => s.delisted && !prev.stocks[i]?.delisted);
  let ships = prev.ships;
  if (newlyDelisted.length > 0) {
    ships = prev.ships.map((ship) => {
      const next = { ...ship };
      let gained = 0;
      for (const s of newlyDelisted) {
        const qty = next.stockHoldings[s.id] || 0;
        if (qty <= 0) continue;
        gained += Math.round(s.currentPrice * qty * DELIST_RESIDUAL);
        next.stockHoldings = { ...next.stockHoldings, [s.id]: 0 };
        next.stockCosts = { ...next.stockCosts, [s.id]: 0 };
      }
      if (gained > 0) {
        next.gold += gained;                                     // ⚠ 先改金币再写流水（pushGoldLog 读当前金币作为余额）
        pushGoldLog(next, prev.turn, gained, `股票退市清算（${Math.round(DELIST_RESIDUAL * 100)}% 残值）`);
      }
      return next;
    });
  }

  // 2c. 重整再上市 / 彻底关闭（2026-10 口径）
  //   · 重整次数 < 5：重整再上市——restructures+1、价格重置回 basePrice、prices 清空为 [basePrice]、清掉 delisted
  //     （玩家持仓**不恢复**，退市当回合已按 10% 残值清算 = 上面那块，重整与否不影响清算）；
  //   · 已重整 5 次（第 6 次退市）：彻底关闭——保持 delisted 并标 permanentlyClosed，
  //     再从 data/stockRefills.ts 取一家全新公司补位（市场股票总数不变）。
  //   ⚠ 补位顺序**不新增存档字段**：本局已补过几次 = 市场里 `permanentlyClosed` 的个数，
  //     它本身就是"每关一只补一只"的账本，读档后自洽（旧档没有该字段 → 0 → 从第 1 家开始）。
  //     重整/关闭各写一条事件记录（与 ADD_EVENT_LOG 共用 EVENT_LOG_LIMIT 上限）。
  const restructured: { id: string; name: string; count: number }[] = [];
  const closed: Stock[] = [];
  let eventLog = prev.eventLog;
  if (newlyDelisted.length > 0) {
    const closedCount = stocks.filter((s) => s.permanentlyClosed).length;
    const nextStocks = [...stocks];
    newlyDelisted.forEach((s) => {
      const idx = nextStocks.findIndex((t) => t.id === s.id);   // ⚠ 用 id 找位（filter 出来的 i 是"新数组中已退市者的序号"，不是原数组下标）
      if (idx < 0) return;
      const used = s.restructures || 0;
      if (used < MAX_RESTRUCTURES) {
        // 重整再上市：回到正常交易，历史走势清空（只留基准价这一个点，走势图对 <2 点不绘制）
        nextStocks[idx] = {
          ...s,
          currentPrice: s.basePrice,
          prices: [s.basePrice],
          restructures: used + 1,
          delisted: undefined,
        };
        restructured.push({ id: s.id, name: s.name, count: used + 1 });
      } else {
        // 彻底关闭：记录证据（保留 delisted），位置由全新公司补上
        nextStocks[idx] = { ...s, permanentlyClosed: true };
        closed.push(nextStocks[idx]);
      }
    });
    // 补位：按顺序取下一家（用尽则从第 1 家循环 + 名字后加「·二代」这类后缀，见 stockRefills.getStockRefill）
    closed.forEach((dead, n) => {
      const idx = nextStocks.findIndex((t) => t.id === dead.id);
      if (idx < 0) return;
      const refill = createStockRefill(getStockRefill(closedCount + n));
      nextStocks[idx] = refill;
      eventLog = [
        { id: `stock_refill_${prev.turn}_${dead.id}`, turn: prev.turn, event: '股市动态', detail: `「${dead.name}」重整失败彻底关闭，新公司「${refill.name}」上市` },
        ...eventLog,
      ].slice(0, EVENT_LOG_LIMIT);
    });
    restructured.forEach((r) => {
      eventLog = [
        { id: `stock_restructure_${prev.turn}_${r.id}`, turn: prev.turn, event: '股市动态', detail: `「${r.name}」退市后重整再上市（第 ${r.count}/${MAX_RESTRUCTURES} 次），价格回到基准价` },
        ...eventLog,
      ].slice(0, EVENT_LOG_LIMIT);
    });
    stocks = nextStocks;
  }

  // 3/4 原料与产品已在函数开头结算（fluctuateMaterials / fluctuateProducts）——
  //     它们每回合都波动，休市只冻结股票，别把它们塞进上面的早退分支。

  // 5. 星工制品行情：放在全部既有随机调用（原料 → 产品 → 板块 → 股票 / 退市骰 / 重整补位）之后，
  //    只在末尾追加 24×2 次抽取，不改变旧系统在同一随机序列下的结果。
  const starIndustry = fluctuateStarProductPrices(prev.starIndustry);

  return { ...prev, stocks, materials, products, ships, eventLog, starIndustry };
}
