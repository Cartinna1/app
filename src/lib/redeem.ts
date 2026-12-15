// ==================== 兑换码奖励文案（唯一产出口） ====================
// 奖励数据在 `data/gameData.ts` 的 `REDEEM_CODES`（RedeemReward 对象）；
// 这里只负责把奖励拼成一句玩家可读的话（兑换成功提示、以后要放日志/图鉴都走这里）。
import type { RedeemReward } from '@/types/game';
import { getMaterialName } from '@/data/materialNames';
import { getPlanetGoodName } from '@/data/planetGoods';

/** `20000 金币` / `星尘 ×8` / `量子簇 ×40 + 碳块 ×40`（顺序：金币 → 星尘 → 食物 → 原料 → 星产） */
export function formatRedeemReward(reward: RedeemReward): string {
  const parts: string[] = [];
  if (reward.gold) parts.push(`${reward.gold} 金币`);
  if (reward.stardust) parts.push(`星尘 ×${reward.stardust}`);
  if (reward.food) parts.push(`食物 ×${reward.food}`);
  for (const [matId, amount] of Object.entries(reward.materials || {})) {
    if (amount) parts.push(`${getMaterialName(matId)} ×${amount}`);
  }
  for (const [goodId, amount] of Object.entries(reward.planetGoods || {})) {
    if (amount) parts.push(`${getPlanetGoodName(goodId)} ×${amount}`);
  }
  return parts.join(' + ');
}
