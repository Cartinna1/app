import { useState, useCallback, useRef, useLayoutEffect } from 'react';
import type { GameState, GameAction, ChoiceEvent, EventOption, EventOutcome, ResourceChange, EventSubChoice } from '@/types/game';
import { ALL_EVENTS } from '@/data/choiceEvents';
import { RESOURCE_EVENTS } from '@/data/resourceEvents';
import { RELIC_DICE, RELIC_VOID_SAFE } from '@/data/relics';
import { STOCK_EVENTS, STOCK_EVENT_WEIGHTS } from '@/data/stockEvents';
import { applyStockEffect, getHoldingsValue } from '@/lib/turn/stockEvents';
import { famineHalveGold, BANKRUPT_TURNS } from '@/lib/turn/shipTurn';
import { MOTHERSHIP_ID_HOLY_GLORY } from '@/data/gameData';
import { pushGoldLog } from '@/lib/turn/goldLog';

export interface EventResult {
  description: string;
  message: string;
  subMessage?: string;
  /** 股票事件的结算摘要（扣了多少股 / 罚了多少金币 / 停牌几回合），没有则是 undefined */
  stockSummary?: string;
  goldChange: number;
  foodChange: number;
  alloyChange: number;
  stardustChange: number;
}

export type ChooseResult =
  | { type: 'subChoice'; subChoice: EventSubChoice; accumulator: ResourceChange }
  | { type: 'final'; result: EventResult; accumulator: ResourceChange };

export type DodgeReason = false | 'jumper';

interface UseEventReturn {
  activeEvent: ChoiceEvent | null;
  eventDodged: DodgeReason;
  drawEvent: (shipIndex: number) => ChoiceEvent | null;
  chooseOption: (shipIndex: number, option: EventOption, accumulator: ResourceChange) => ChooseResult | null;
  applyResources: (shipIndex: number, res: ResourceChange, reason: string) => void;
  /** 写事件日志（展示位置唯一：事件面板底部的「事件记录」） */
  logEvent: (event: string, detail: string) => void;
  clearActiveEvent: () => void;
  clearDodged: () => void;
  /**
   * 结果卡复位信号：每次 clearEventCard() 自增。
   * 结果卡状态（result / goldHalved / choiceStack / pendingResources / choicePath）是 EventPanel 的组件态，
   * 本 hook 不持有它，只发信号让面板复位（避免把整份展示态提升到这里）。
   */
  eventCardResetSignal: number;
  /** 清空事件结果卡（读档成功后由 App 层调用；面板看到信号自增即复位） */
  clearEventCard: () => void;
}

function isRewardOutcome(res: ResourceChange): boolean {
  return (res.goldChange || 0) > 0 || (res.foodChange || 0) > 0 || (res.alloyChange || 0) > 0 || (res.stardustChange || 0) > 0;
}

function isPenaltyOutcome(res: ResourceChange): boolean {
  return (res.goldChange || 0) < 0 || (res.foodChange || 0) < 0 || (res.alloyChange || 0) < 0 || (res.stardustChange || 0) < 0 || !!res.productLoss;
}

export function useEvent(
  gameState: GameState,
  dispatch: React.Dispatch<GameAction>,
): UseEventReturn {
  const [activeEvent, setActiveEvent] = useState<ChoiceEvent | null>(null);
  const [eventDodged, setEventDodged] = useState<DodgeReason>(false);
  const drawingRef = useRef(false);

  // 回合推进时自动清除所有事件状态，防止旧事件残留
  const prevTurnRef = useRef(gameState.turn);
  useLayoutEffect(() => {
    if (gameState.turn !== prevTurnRef.current) {
      prevTurnRef.current = gameState.turn;
      setActiveEvent(null);
      setEventDodged(false);
    }
  }, [gameState.turn]);

  // 统一应用资源变动
  const applyResources = useCallback(
    (shipIndex: number, res: ResourceChange, prev: GameState, turn: number, reason: string) => {
      const ships = [...prev.ships];
      const s = { ...ships[shipIndex] };

      const actualGoldChange = res.goldChange || 0;
      const checkBk = () => { if (s.gold < 0 && !s.bankrupt) { s.bankrupt = true; s.bankruptTimer = BANKRUPT_TURNS; } };

      if (actualGoldChange) {
        // 饥荒减半的唯一真值在 lib/turn/shipTurn.ts（勿就地再写一份）
        const halved = famineHalveGold(s.food, actualGoldChange);
        s.gold += halved;
        checkBk();
        if (s.gold >= 0 && s.bankrupt) { s.bankrupt = false; s.bankruptTimer = 0; }
        pushGoldLog(s, turn, halved, reason);
      }
      if (res.foodChange) s.food += res.foodChange;
      if (res.alloyChange) s.alloy = Math.max(0, s.alloy + res.alloyChange);
      if (res.stardustChange) s.stardust = Math.max(0, s.stardust + res.stardustChange);
      if (res.materialCost) {
        s.materials = { ...s.materials };
        for (const mc of res.materialCost) {
          s.materials[mc.materialId] = Math.max(0, (s.materials[mc.materialId] || 0) - mc.amount);
        }
      }
      if (res.materialBuys) {
        s.materials = { ...s.materials };
        for (const mb of res.materialBuys) {
          const mat = prev.materials.find((m) => m.id === mb.materialId);
          const cost = Math.round((mat ? mat.currentPrice : 100) * mb.amount * mb.discount);
          s.gold -= cost;
          checkBk();
          s.materials[mb.materialId] = (s.materials[mb.materialId] || 0) + mb.amount;
        }
      }
      if (res.materialDrops) {
        s.materials = { ...s.materials };
        for (const drop of res.materialDrops) {
          const amount = Math.floor(Math.random() * (drop.max - drop.min + 1)) + drop.min;
          s.materials[drop.materialId] = (s.materials[drop.materialId] || 0) + amount;
        }
      }
      if (res.productLoss && s.products.length > 0) {
        s.products = s.products.slice(0, Math.max(0, s.products.length - res.productLoss));
      }
      if (res.setBonus) {
        s.sellBonuses = [...(s.sellBonuses || []), { bonus: res.setBonus.bonus, remainingTurns: res.setBonus.turns, source: res.setBonus.source }];
      }
      if (res.allianceRounds) s.allianceRounds = (s.allianceRounds || 0) + res.allianceRounds;

      ships[shipIndex] = s;
      return ships;
    },
    []
  );

  // 掷一个 outcome，应用所有加成，返回处理后的 ResourceChange + outcome 信息
  const processOutcome = useCallback(
    (outcome: EventOutcome, shipIndex: number): { res: ResourceChange; description: string; message: string; subMessage?: string } => {
      const ship = gameState.ships[shipIndex];
      const turnMul = 1 + gameState.turn * 0.08;

      // 神圣荣耀
      const isReward = isRewardOutcome(outcome.resources);
      const isPenalty = isPenaltyOutcome(outcome.resources);
      const isHolyGlory = ship?.id === MOTHERSHIP_ID_HOLY_GLORY;
      let gloryMul = 1;
      if (isHolyGlory && isPenalty && !isReward) gloryMul = 0.5;
      if (isHolyGlory && isReward) gloryMul = 1.25;

      // 命运之骰
      const hasDice = ship?.relics.some((r) => r.id === RELIC_DICE) || false;
      let diceMul = 1;
      if (hasDice && (outcome.resources.goldChange || 0) !== 0) {
        diceMul = (outcome.resources.goldChange || 0) > 0 ? 1.2 : 0.8;
      }

      // 应用加成
      const res: ResourceChange = { ...outcome.resources };
      if (res.goldChange) res.goldChange = Math.round(res.goldChange * turnMul * diceMul * gloryMul);
      if (res.foodChange) res.foodChange = Math.round(res.foodChange * gloryMul);
      if (res.alloyChange) res.alloyChange = Math.round(res.alloyChange * gloryMul);
      if (res.stardustChange) res.stardustChange = Math.round(res.stardustChange * gloryMul);

      // 处理随机子结果（subOutcomes）
      let subMessage: string | undefined;
      if (outcome.subOutcomes && outcome.subOutcomes.length > 0) {
        const subRoll = Math.random() * 100;
        let subCum = 0;
        for (const sub of outcome.subOutcomes) {
          subCum += sub.probability;
          if (subRoll <= subCum) {
            if (sub.resources.goldChange) sub.resources.goldChange = Math.round(sub.resources.goldChange * turnMul * diceMul * gloryMul);
            if (sub.resources.foodChange) sub.resources.foodChange = Math.round(sub.resources.foodChange * gloryMul);
            if (sub.resources.alloyChange) sub.resources.alloyChange = Math.round(sub.resources.alloyChange * gloryMul);
            if (sub.resources.stardustChange) sub.resources.stardustChange = Math.round(sub.resources.stardustChange * gloryMul);
            // 合并子结果资源到主结果
            if (sub.resources.goldChange) res.goldChange = (res.goldChange || 0) + sub.resources.goldChange;
            if (sub.resources.foodChange) res.foodChange = (res.foodChange || 0) + sub.resources.foodChange;
            if (sub.resources.alloyChange) res.alloyChange = (res.alloyChange || 0) + sub.resources.alloyChange;
            if (sub.resources.stardustChange) res.stardustChange = (res.stardustChange || 0) + sub.resources.stardustChange;
            if (sub.resources.materialDrops) res.materialDrops = [...(res.materialDrops || []), ...sub.resources.materialDrops];
            if (sub.resources.materialCost) res.materialCost = [...(res.materialCost || []), ...sub.resources.materialCost];
            if (sub.resources.productLoss) res.productLoss = (res.productLoss || 0) + sub.resources.productLoss;
            if (sub.resources.setBonus) {
              const existing = res.setBonus;
              res.setBonus = existing ? { ...existing, bonus: existing.bonus + sub.resources.setBonus.bonus } : sub.resources.setBonus;
            }
            subMessage = sub.message;
            break;
          }
        }
      }

      // 虚空保险箱：免疫惩罚事件的金币损失（结算与显示同步归零，并给出提示）
      if ((res.goldChange || 0) < 0 && ship?.relics.some((r) => r.id === RELIC_VOID_SAFE)) {
        res.goldChange = 0;
        subMessage = subMessage ? `${subMessage}（虚空保险箱免疫金币损失）` : '虚空保险箱免疫了金币损失！';
      }

      return { res, description: outcome.description, message: outcome.message, subMessage };
    },
    [gameState]
  );

  // 判断事件是否为"有风险的事件"——只要任意选项的任意outcome包含资源损失就算
  const isPenaltyEvent = (event: ChoiceEvent): boolean => {
    // 战斗和灾难类直接判定为有风险
    if (event.category === 'combat' || event.category === 'disaster') return true;
    // 其他类别：检查是否有任何outcome包含资源损失
    return event.options.some((opt) =>
      opt.outcomes.some((oc) => {
        const r = oc.resources;
        return (r.goldChange && r.goldChange < 0) ||
               (r.foodChange && r.foodChange < 0) ||
               (r.alloyChange && r.alloyChange < 0) ||
               (r.stardustChange && r.stardustChange < 0) ||
               (r.productLoss && r.productLoss > 0);
      })
    );
  };

  /**
   * 写一条事件日志（展示位置唯一：事件面板底部的「事件记录」，显示最近 30 条）。
   * ⚠ 此前只有 useTurn 的「游戏结束 / 考古」在写，普通选择事件全程没有接线——
   *   ADD_EVENT_LOG action 与 reducer 分支早就存在但全库无人 dispatch。事件结算时务必调用本函数。
   */
  const logEvent = useCallback((event: string, detail: string) => {
    dispatch({ type: 'ADD_EVENT_LOG', entry: { turn: gameState.turn, event, detail } });
  }, [gameState.turn, dispatch]);

  // 抽取事件（先抽事件，确认是惩罚事件后再判定闪避）
  const drawEvent = useCallback(
    (shipIndex: number): ChoiceEvent | null => {
      if (drawingRef.current) return null;
      drawingRef.current = true;

      const ship = gameState.ships[shipIndex];
      if (!ship || ship.eventTriggeredThisTurn) { drawingRef.current = false; return null; }

      // 先抽取事件
      let event: ChoiceEvent;
      // 股票事件：只在**持仓市值达到门槛**时参与（25% 优先抽，权重见 data/stockEvents）
      const holdingsValue = getHoldingsValue(ship, gameState.stocks);
      const stockPool = STOCK_EVENTS.filter((e) => holdingsValue >= (e.requiresHoldingsMin || 0));
      if (stockPool.length > 0 && Math.random() < 0.25) {
        const totalWeight = stockPool.reduce((sum, e) => sum + (STOCK_EVENT_WEIGHTS[e.id] || 1), 0);
        let r = Math.random() * totalWeight;
        let picked = stockPool[stockPool.length - 1];
        for (const e of stockPool) {
          r -= STOCK_EVENT_WEIGHTS[e.id] || 1;
          if (r <= 0) { picked = e; break; }
        }
        event = picked;
      } else if (Math.random() < 0.4) {
        const categories = ['combat', 'opportunity', 'disaster', 'social', 'mystery', 'business'];
        const cat = categories[Math.floor(Math.random() * categories.length)];
        const pool = ALL_EVENTS.filter((e) => e.category === cat);
        event = pool[Math.floor(Math.random() * pool.length)] || ALL_EVENTS[0];
      } else {
        event = RESOURCE_EVENTS[Math.floor(Math.random() * RESOURCE_EVENTS.length)] || RESOURCE_EVENTS[0];
      }

      // 如果是惩罚事件，判定闪避
      if (isPenaltyEvent(event)) {
        // 跃迁者闪避（30%概率）
        if ((ship.eventDodgeChance || 0) > 0 && Math.random() < ship.eventDodgeChance) {
          dispatch({ type: 'FUNCTIONAL_UPDATE', updater: (prev) => { const ships = [...prev.ships]; ships[0] = { ...ships[0], eventTriggeredThisTurn: true }; return { ...prev, ships }; } });
          logEvent('事件躲避', `成功避开「${event.name}」（母舰闪避技能）`);
          setEventDodged('jumper');
          drawingRef.current = false;
          return null;
        }
      }

      // 非惩罚事件 或 闪避失败 → 正常展示
      setActiveEvent(event);
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => { const ships = [...prev.ships]; ships[0] = { ...ships[0], eventTriggeredThisTurn: true }; return { ...prev, ships }; },
      });

      drawingRef.current = false;
      return event;
    },
    [gameState, dispatch, setActiveEvent, setEventDodged, logEvent]
  );

  // 选择选项（支持多级嵌套）
  const chooseOption = useCallback(
    (shipIndex: number, option: EventOption, accumulator: ResourceChange): ChooseResult | null => {
      const ship = gameState.ships[shipIndex];
      if (!ship) return null;

      // 掷 outcome
      const roll = Math.random() * 100;
      let cum = 0;
      let outcome = option.outcomes[option.outcomes.length - 1];
      for (const o of option.outcomes) {
        cum += o.probability;
        if (roll <= cum) { outcome = o; break; }
      }

      const processed = processOutcome(outcome, shipIndex);

      // 累积资源：金币用替换（二级选择覆盖一级），其他资源用累加
      const newAcc: ResourceChange = { ...accumulator };
      // 金币：如果当前层级有goldChange，替换（不是累加），避免"+5000 then -4000 = +1000"的荒谬结果
      if (processed.res.goldChange !== undefined) newAcc.goldChange = processed.res.goldChange;
      if (processed.res.foodChange) newAcc.foodChange = (newAcc.foodChange || 0) + processed.res.foodChange;
      if (processed.res.alloyChange) newAcc.alloyChange = (newAcc.alloyChange || 0) + processed.res.alloyChange;
      if (processed.res.stardustChange) newAcc.stardustChange = (newAcc.stardustChange || 0) + processed.res.stardustChange;
      if (processed.res.materialDrops) newAcc.materialDrops = [...(newAcc.materialDrops || []), ...processed.res.materialDrops];
      if (processed.res.materialCost) newAcc.materialCost = [...(newAcc.materialCost || []), ...processed.res.materialCost];
      if (processed.res.materialBuys) newAcc.materialBuys = [...(newAcc.materialBuys || []), ...processed.res.materialBuys];
      if (processed.res.productLoss) newAcc.productLoss = (newAcc.productLoss || 0) + (processed.res.productLoss || 0);
      if (processed.res.setBonus) newAcc.setBonus = processed.res.setBonus;
      if (processed.res.allianceRounds) newAcc.allianceRounds = (newAcc.allianceRounds || 0) + (processed.res.allianceRounds || 0);

      // 股票事件：结算持仓改动（唯一入口 lib/turn/stockEvents.applyStockEffect）。
      // ⚠ 摘要同步算一次给结果卡用；实际落库在 updater 里按 **prev** 重算（两者输入相同，数值一致）。
      let stockSummary: string | undefined;
      const stockEffect = outcome.stockEffect;
      if (stockEffect) {
        const preview = applyStockEffect(ship, gameState.stocks, stockEffect, gameState.turn);
        stockSummary = preview.summary;
        if (preview.changed) {
          dispatch({
            type: 'FUNCTIONAL_UPDATE',
            updater: (prev) => {
              const targetShip = prev.ships[shipIndex];
              if (!targetShip) return prev;
              const applied = applyStockEffect(targetShip, prev.stocks, stockEffect, prev.turn);
              if (!applied.changed) return prev;
              // 罚金 / 折价卖出会动金币：按"先改钱、后记账"补一条流水（pushGoldLog 读当前金币当余额）
              const goldDelta = applied.ship.gold - targetShip.gold;
              if (goldDelta !== 0) pushGoldLog(applied.ship, prev.turn, goldDelta, '股票事件结算');
              const ships = [...prev.ships];
              ships[shipIndex] = applied.ship;
              return { ...prev, ships };
            },
          });
        }
      }

      // 如果有二级选择，返回 subChoice
      if (outcome.subChoice) {
        return {
          type: 'subChoice',
          subChoice: outcome.subChoice,
          accumulator: newAcc,
        };
      }

      // 最终结果
      return {
        type: 'final',
        result: {
          description: processed.description,
          message: processed.message,
          subMessage: processed.subMessage,
          stockSummary,
          goldChange: newAcc.goldChange || 0,
          foodChange: newAcc.foodChange || 0,
          alloyChange: newAcc.alloyChange || 0,
          stardustChange: newAcc.stardustChange || 0,
        },
        accumulator: newAcc,
      };
    },
    [gameState, processOutcome]
  );

  // 清除躲避提示
  const clearDodged = useCallback(() => {
    setEventDodged(false);
  }, []);

  const clearActiveEvent = useCallback(() => {
    setActiveEvent(null);
  }, []);

  // 结果卡的复位扳机（见 UseEventReturn.eventCardResetSignal）：只自增一个数，不碰任何游戏状态
  const [eventCardResetSignal, setEventCardResetSignal] = useState<number>(0);
  const clearEventCard = useCallback((): void => {
    setEventCardResetSignal((n: number) => n + 1);
  }, []);

  return {
    activeEvent,
    eventDodged,
    drawEvent,
    chooseOption,
    logEvent,
    applyResources: (shipIndex: number, res: ResourceChange, reason: string) => {
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => {
          const ships = applyResources(shipIndex, res, prev, prev.turn, reason);
          ships[shipIndex] = { ...ships[shipIndex], eventProcessedThisTurn: true };
          return { ...prev, ships };
        },
      });
    },
    clearActiveEvent,
    clearDodged,
    eventCardResetSignal,
    clearEventCard,
  };
}
