import { useCallback } from 'react';
import type { GameState } from '@/types/game';
import {
  applyBuildColonyBuilding,
  applyCancelBuilding,
  applyDemolishBuilding,
} from '@/lib/colony/colonyActions';

/** 殖民地建筑建造 / 取消 / 拆除（从 useColony 拆出）：
 *  星工实物扣减 / 全额返还 / 在制拆除守卫全部在 lib/colony/colonyActions（纯函数、可回归）。 */
export function useColonyBuildings(
  dispatch: React.Dispatch<{ type: 'FUNCTIONAL_UPDATE'; updater: (state: GameState) => GameState }>
) {
  /** 建造建筑 */
  const buildColonyBuilding = useCallback((defId: string): { success: boolean; message: string } => {
    let result = { success: false, message: '' };
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const applied = applyBuildColonyBuilding(prev, defId);
        result = applied.result;
        return applied.state;
      },
    });
    return result;
  }, [dispatch]);

  /** 取消建造 */
  const cancelBuilding = useCallback((uid: string) => {
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => applyCancelBuilding(prev, uid).state,
    });
  }, [dispatch]);

  /** 拆除已建成建筑 */
  const demolishBuilding = useCallback((uid: string): { success: boolean; message: string } => {
    let result = { success: false, message: '' };
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const applied = applyDemolishBuilding(prev, uid);
        result = applied.result;
        return applied.state;
      },
    });
    return result;
  }, [dispatch]);

  return { buildColonyBuilding, cancelBuilding, demolishBuilding };
}
