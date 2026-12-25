import { useCallback } from 'react';
import type { GameState } from '@/types/game';
import { applyStartResearch } from '@/lib/colony/colonyActions';

/** 殖民地科技研究（从 useColony 拆出）：校验/扣减全部在 lib/colony/colonyActions.applyStartResearch */
export function useColonyResearch(
  dispatch: React.Dispatch<{ type: 'FUNCTIONAL_UPDATE'; updater: (state: GameState) => GameState }>
) {
  /** 开始研究科技（含循环科技） */
  const startResearch = useCallback((techId: string): { success: boolean; message: string } => {
    let result = { success: false, message: '' };
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const applied = applyStartResearch(prev, techId);
        result = applied.result;
        return applied.state;
      },
    });
    return result;
  }, [dispatch]);

  return { startResearch };
}
