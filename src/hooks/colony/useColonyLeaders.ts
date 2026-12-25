import { useCallback } from 'react';
import type { GameState } from '@/types/game';
import { getLeaderDef, rollLeaders, getRecruitRollCost } from '@/data/colony/leaders';
import { applyUpgradeLeader } from '@/lib/colony/colonyActions';

/** 殖民地领袖招募 / 升级 / 招募池（从 useColony 拆出） */
export function useColonyLeaders(
  gameState: GameState,
  dispatch: React.Dispatch<{ type: 'FUNCTIONAL_UPDATE'; updater: (state: GameState) => GameState }>
) {
  /** 招募领袖（添加+清池合一） */
  const recruitLeader = useCallback((leaderId: string) => {
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const ships = [...prev.ships]; const s = { ...ships[0] };
        if (!s.colony || s.colony.phase !== 'active') return prev;
        const ld = getLeaderDef(leaderId);
        if (!ld) return prev;
        if (s.colony.leaders.some(l => l.id === leaderId)) return prev;
        if (s.colony.leaders.length >= s.colony.leaderCap) return prev;
        s.colony = {
          ...s.colony,
          leaders: [...s.colony.leaders, { id: ld.id, name: ld.name, rarity: ld.rarity, description: ld.description, abilityName: ld.abilityName, level: 1 }],
          recruitPool: undefined,
        };
        ships[0] = s; return { ...prev, ships };
      },
    });
  }, [dispatch]);

  /** 领袖升级：外部先用当前 gameState 做同源预检（缺料/等级原因同步返回），
   *  updater 内再对 prev 重验一次（状态只扣一次；失败不扣、不升）。
   *  成本 / 校验 / 扣减都在纯函数 applyUpgradeLeader（lib/colony/colonyActions），
   *  费用来源 = getLeaderUpgradeCost(leaderId, level) 的专属星工制品（lib/starTech/inventory 判足/扣减）。 */
  const upgradeLeader = useCallback((leaderIndex: number): { success: boolean; message: string } => {
    const preview = applyUpgradeLeader(gameState, leaderIndex);
    if (!preview.result.success) return preview.result;
    let result = preview.result;
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const applied = applyUpgradeLeader(prev, leaderIndex);
        result = applied.result;
        return applied.state;
      },
    });
    return result;
  }, [dispatch, gameState]);

  /** 领袖招募：扣星尘+生成选项存入 colony.recruitPool */
  const rollAndRecruit = useCallback(() => {
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        const ships = [...prev.ships]; const s = { ...ships[0] };
        if (!s.colony) return prev;
        if (s.colony.leaders.length >= s.colony.leaderCap) return prev;
        const rollCost = getRecruitRollCost(s.colony.leaders);
        if (s.stardust < rollCost) return prev;
        s.stardust -= rollCost;
        s.colony = { ...s.colony, recruitPool: rollLeaders(3, s.colony.leaders.map((l) => l.id)) };
        ships[0] = s; return { ...prev, ships };
      },
    });
  }, [dispatch]);

  /** 清空招募池 */
  const clearRecruitPool = useCallback(() => {
    dispatch({
      type: 'FUNCTIONAL_UPDATE',
      updater: (prev) => {
        if (!prev.ships[0].colony) return prev;
        const ships = [...prev.ships]; const s = { ...ships[0] };
        s.colony = { ...s.colony!, recruitPool: undefined };
        ships[0] = s; return { ...prev, ships };
      },
    });
  }, [dispatch]);

  return { recruitLeader, upgradeLeader, rollAndRecruit, clearRecruitPool };
}
