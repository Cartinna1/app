import { useCallback } from 'react';
import type { GameState } from '@/types/game';
import type { StarRecipeId } from '@/types/starTech';
import { getStarStartGate } from '@/lib/starTech/powerGate';
import { getStarRecipeName } from '@/lib/starTech/inventory';
import {
  starSetRecipe as applyStarSetRecipe,
  starStartBatch as applyStarStartBatch,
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
  starStopLine: (uid: string) => StarTechActionFeedback;
  starStopAll: () => StarTechActionFeedback;
}

/**
 * 星工制造 · 产线动作（阶段 5A）。
 * 纯函数结算全部在 lib/starTech；本 hook 只包进 FUNCTIONAL_UPDATE 并返回中文回执。
 *
 * ⚠ starStartBatch 的纯函数本身不含供电门；这里必须在 updater 内先过
 * getStarStartGate（完整开工门：实例/科技/人员/三类库存 + 供电），通过后才能真正开工。
 */
export function useStarTech(
  dispatch: React.Dispatch<{
    type: 'FUNCTIONAL_UPDATE';
    updater: (state: GameState) => GameState;
  }>,
): UseStarTechReturn {
  const starSetRecipe = useCallback(
    (uid: string, recipeId: StarRecipeId): StarTechActionFeedback => {
      let result: StarTechActionFeedback = { success: false, message: '' };
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => {
          const applied = applyStarSetRecipe(prev, uid, recipeId);
          result = applied.ok
            ? { success: true, message: `已选择配方「${getStarRecipeName(recipeId)}」` }
            : { success: false, message: applied.reason };
          return applied.state;
        },
      });
      return result;
    },
    [dispatch],
  );

  const starStartBatch = useCallback(
    (
      uid: string,
      recipeId: StarRecipeId,
      mode: 'single' | 'continuous',
    ): StarTechActionFeedback => {
      let result: StarTechActionFeedback = { success: false, message: '' };
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => {
          const gate = getStarStartGate(prev, uid, recipeId, mode);
          if (!gate.ok) {
            result = { success: false, message: gate.reason };
            return prev;
          }
          const applied = applyStarStartBatch(prev, uid, recipeId, mode);
          if (!applied.ok) {
            result = { success: false, message: applied.reason };
            return applied.state;
          }
          result = {
            success: true,
            message: mode === 'continuous'
              ? `已开始连产：「${getStarRecipeName(recipeId)}」`
              : `已开始单批：「${getStarRecipeName(recipeId)}」`,
          };
          return applied.state;
        },
      });
      return result;
    },
    [dispatch],
  );

  const starStopLine = useCallback(
    (uid: string): StarTechActionFeedback => {
      let result: StarTechActionFeedback = { success: false, message: '' };
      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => {
          const applied = applyStarStopLine(prev, uid);
          result = applied.ok
            ? { success: true, message: '已停机（当前批完成后生效）' }
            : { success: false, message: applied.reason };
          return applied.state;
        },
      });
      return result;
    },
    [dispatch],
  );

  const starStopAll = useCallback((): StarTechActionFeedback => {
    let result: StarTechActionFeedback = { success: false, message: '' };
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const applied = applyStarStopAll(prev);
        result = applied.ok
          ? { success: true, message: '已全部停机（当前批完成后生效）' }
          : { success: false, message: applied.reason };
        return applied.state;
      },
    });
    return result;
  }, [dispatch]);

  return { starSetRecipe, starStartBatch, starStopLine, starStopAll };
}
