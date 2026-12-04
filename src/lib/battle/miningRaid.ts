// ==================== 采矿劫掠队（矿区战斗的建场口径，唯一真值） ====================
// 设计口径：`docs/04-星产与开采.md` §14.1 A9 / §2.7 —— 采矿劫掠队 = **掠夺队的 60%**
//   （1 支小队、无头目），名字「采矿劫掠队」（与殖民地掠夺队区分）。
//
// 实现方式（**零引擎改动**）：`createBattle({ bossId: 'raid' })` 原样建场一次（随机数消耗次数不变），
//   然后按 60% **收窄场景参数**：敌方本体血量 / 卡池。规则引擎（判定顺序、随机数）一个字节都不动，
//   所以 `verify-battle-data` / `audit-battle-port` / 行为对拍全部不受影响。
//
// ⚠ 名字走 `BattleState.enemyNameOverride`（运行期字段、不进存档），BattleTab 只渲染它；
//   唯一文案真值仍是 `lib/mining/miningTurn.MINING_RAID_ENEMY_NAME`。
// ⚠ 与殖民地掠夺的区别（§2.7）：掠夺扣资源、矿区只造成停产；两者都以 `bossId: 'raid'` 建场，
//   靠 reducer 的 `miningBattleId` / `miningBattleKind` 运行期字段区分收尾分支。

import type { BattleState } from '@/types/battle';
import { MINING_RAID_ENEMY_NAME } from '@/lib/mining/miningTurn';

/** 采矿劫掠队相对掠夺队的规模（血量与卡池都按它收窄） */
export const MINING_RAID_SCALE = 0.6;

/** 把一场 `bossId: 'raid'` 的战斗收窄成「采矿劫掠队」：敌方本体血量与卡池 = 掠夺队的 60%，
 *  并挂上显示名。纯函数（返回新对象，不改入参）。 */
export function asMiningRaidBattle(base: BattleState): BattleState {
  const scale = (n: number): number => Math.max(1, Math.ceil(n * MINING_RAID_SCALE));
  const boss = base.boss;
  const bodyMax = scale(boss.bodyMax);
  return {
    ...base,
    boss: {
      ...boss,
      bodyMax,
      body: Math.min(bodyMax, scale(boss.body)),
      pool: boss.pool.slice(0, scale(boss.pool.length)),
    },
    enemyNameOverride: MINING_RAID_ENEMY_NAME,
  };
}
