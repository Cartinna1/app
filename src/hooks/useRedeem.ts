import { useCallback } from 'react';
import type { GameState } from '@/types/game';
import type { PlanetGoodId } from '@/types/mining';
import { REDEEM_CODES } from '@/data/gameData';
import { pushGoldLog } from '@/lib/turn/goldLog';
import { formatRedeemReward } from '@/lib/redeem';

export function useRedeem(
  gameState: GameState,
  dispatch: React.Dispatch<{ type: 'FUNCTIONAL_UPDATE'; updater: (state: GameState) => GameState }>
) {
  const redeemCode = useCallback(
    (shipIndex: number, code: string): { success: boolean; message: string } => {
      const ship = gameState.ships[shipIndex];
      if (!ship) return { success: false, message: '舰队不存在' };

      // 奖励是 RedeemReward 对象（金币 / 星尘 / 食物 / 原料 / 星产，字段都可选）
      const reward = REDEEM_CODES[code];
      if (!reward) return { success: false, message: '无效的兑换码' };
      if (gameState.redeemedCodes.includes(code)) {
        return { success: false, message: '该兑换码已在本局游戏中使用过' };
      }

      dispatch({
        type: 'FUNCTIONAL_UPDATE',
        updater: (prev) => {
          const ships = [...prev.ships];
          const s = { ...ships[shipIndex] };
          if (!s) return prev;

          // 金币：与旧版同口径（先改金币、再写流水；破产标记随金币回正清除）
          if (reward.gold) {
            s.gold += reward.gold;
            pushGoldLog(s, prev.turn, reward.gold, `兑换码兑换`);
            if (s.bankrupt && s.gold > 0) s.bankrupt = false;
          }
          if (reward.stardust) s.stardust += reward.stardust;
          if (reward.food) {
            s.food += reward.food;
            // 与食物配方同口径：食物回到非负就清掉饥荒计时
            if (s.food >= 0 && s.famineTimer > 0 && !s.isRebellion) s.famineTimer = 0;
          }
          if (reward.materials) {
            s.materials = { ...s.materials };
            for (const [matId, amount] of Object.entries(reward.materials)) {
              s.materials[matId] = (s.materials[matId] || 0) + amount;
            }
          }
          ships[shipIndex] = s;
          const next: GameState = { ...prev, ships, redeemedCodes: [...prev.redeemedCodes, code] };

          // 星产：数量唯一真值是 `state.mining.goods`（不进 `materials`）。
          // ⚠ 不按库存上限截断：上限只用于「仓满停产」，兑换是实打实的面值，不能悄悄少给。
          if (reward.planetGoods) {
            const goods = { ...prev.mining.goods };
            for (const [goodId, amount] of Object.entries(reward.planetGoods)) {
              if (!amount) continue;
              const id = goodId as PlanetGoodId;
              goods[id] = (goods[id] ?? 0) + amount;
            }
            return { ...next, mining: { ...prev.mining, goods } };
          }
          return next;
        },
      });
      return { success: true, message: `兑换成功！获得 ${formatRedeemReward(reward)}` };
    },
    [gameState.ships, gameState.redeemedCodes, dispatch]
  );

  return { redeemCode };
}
