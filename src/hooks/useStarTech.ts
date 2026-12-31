import { useCallback, useRef } from 'react';
import type { GameState } from '@/types/game';
import type { StarRecipeId } from '@/types/starTech';
import { getStarStartGate } from '@/lib/starTech/powerGate';
import { getStarRecipeName } from '@/lib/starTech/inventory';
import {
  starSetRecipe as applyStarSetRecipe,
  starStartBatch as applyStarStartBatch,
  starSetLineMode as applyStarSetLineMode,
  starStopLine as applyStarStopLine,
  starStopAll as applyStarStopAll,
} from '@/lib/starTech/turn';

/** 星工产线动作的统一回执（面板只负责显示 message，不重算规则）。 */
export interface StarTechActionFeedback {
  success: boolean;
  message: string;
}

export interface UseStarTechReturn {
  starSetRecipe: (uid: string, recipeId: StarRecipeId) => StarTechActionFeedback;
  starStartBatch: (
    uid: string,
    recipeId: StarRecipeId,
    mode: 'single' | 'continuous',
  ) => StarTechActionFeedback;
  starSetLineMode: (uid: string, mode: 'single' | 'continuous') => StarTechActionFeedback;
  starStopLine: (uid: string) => StarTechActionFeedback;
  starStopAll: () => StarTechActionFeedback;
}

/**
 * 星工制造 · 产线动作（阶段 5A）。
 * 纯函数结算全部在 lib/starTech；本 hook 只包进 FUNCTIONAL_UPDATE 并返回中文回执。
 *
 * ⚠ 回执必须在 dispatch 之前用当前 state 预演纯函数，不能 `dispatch(...); return result`：
 * React 的 updater 要等下一次渲染才执行，放进去写的外部变量读到时仍是初始的失败值，
 * 于是界面会误报“操作未通过”（实际已成功）。
 * ⚠ starStartBatch 的纯函数本身不含供电门；预演与 updater 内都必须先过
 * getStarStartGate（完整开工门：实例/科技/人员/三类库存 + 供电）。
 */
export function useStarTech(
  gameState: GameState,
  dispatch: React.Dispatch<{
    type: 'FUNCTIONAL_UPDATE';
    updater: (state: GameState) => GameState;
  }>,
): UseStarTechReturn {
  const stateRef = useRef(gameState);
  stateRef.current = gameState;

  const starSetRecipe = useCallback(
    (uid: string, recipeId: StarRecipeId): StarTechActionFeedback => {
      const prev = stateRef.current;
      const applied = applyStarSetRecipe(prev, uid, recipeId);
      if (!applied.ok) return { success: false, message: applied.reason };
      if (applied.state !== prev) {
        dispatch({
          type: 'FUNCTIONAL_UPDATE',
          updater: (cur) => {
            const latest = applyStarSetRecipe(cur, uid, recipeId);
            return latest.ok ? latest.state : cur;
          },
        });
      }
      return { success: true, message: `已选择配方「${getStarRecipeName(recipeId)}」` };
    },
    [dispatch],
  );

  const starStartBatch = useCallback(
    (
      uid: string,
      recipeId: StarRecipeId,
      mode: 'single' | 'continuous',
    ): StarTechActionFeedback => {
      const prev = stateRef.current;
      const gate = getStarStartGate(prev, uid, recipeId, mode);
      if (!gate.ok) return { success: false, message: gate.reason };
      const applied = applyStarStartBatch(prev, uid, recipeId, mode);
      if (!applied.ok) return { success: false, message: applied.reason };

      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (cur) => {
          const latestGate = getStarStartGate(cur, uid, recipeId, mode);
          if (!latestGate.ok) return cur;
          const latest = applyStarStartBatch(cur, uid, recipeId, mode);
          return latest.ok ? latest.state : cur;
        },
      });
      return {
        success: true,
        message: mode === 'continuous'
          ? `已开始连产：「${getStarRecipeName(recipeId)}」`
          : `已开始单批：「${getStarRecipeName(recipeId)}」`,
      };
    },
    [dispatch],
  );

  const starSetLineMode = useCallback(
    (uid: string, mode: 'single' | 'continuous'): StarTechActionFeedback => {
      const prev = stateRef.current;
      const applied = applyStarSetLineMode(prev, uid, mode);
      if (!applied.ok) return { success: false, message: applied.reason };
      if (applied.state !== prev) {
        dispatch({
          type: 'FUNCTIONAL_UPDATE',
          updater: (cur) => {
            const latest = applyStarSetLineMode(cur, uid, mode);
            return latest.ok ? latest.state : cur;
          },
        });
      }
      return {
        success: true,
        message: mode === 'single'
          ? '已改为单批：当前批完成后停机'
          : '已改为连产：当前批完成后继续',
      };
    },
    [dispatch],
  );

  const starStopLine = useCallback(
    (uid: string): StarTechActionFeedback => {
      const prev = stateRef.current;
      const applied = applyStarStopLine(prev, uid);
      if (!applied.ok) return { success: false, message: applied.reason };
      if (applied.state !== prev) {
        dispatch({
          type: 'FUNCTIONAL_UPDATE',
          updater: (cur) => applyStarStopLine(cur, uid).state,
        });
      }
      const line = prev.starIndustry.lines[uid];
      if (!line) return { success: true, message: '该生产线已处于停机状态' };
      if (line.mode === 'stop') {
        return {
          success: true,
          message: line.batch ? '已安排停机：当前批完成后生效' : '该生产线已处于停机状态',
        };
      }
      return {
        success: true,
        message: line.batch
          ? '已停机：当前批完成后生效'
          : '已取消连产等待',
      };
    },
    [dispatch],
  );

  const starStopAll = useCallback((): StarTechActionFeedback => {
    const prev = stateRef.current;
    const applied = applyStarStopAll(prev);
    if (!applied.ok) return { success: false, message: applied.reason };
    if (applied.state !== prev) {
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (cur) => applyStarStopAll(cur).state,
      });
    }
    return {
      success: true,
      message: applied.state === prev
        ? '当前没有运行中的产线'
        : '已全部停机（当前批完成后生效）',
    };
  }, [dispatch]);

  return { starSetRecipe, starStartBatch, starSetLineMode, starStopLine, starStopAll };
}
