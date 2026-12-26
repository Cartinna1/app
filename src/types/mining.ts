/** 星产与开采（M1 地基）
 *
 * 口径唯一真值：`docs/04-星产与开采.md` §十六（**方案甲 · 库存上限模型**）
 *   · 「储量」= **库存上限**（每种星产一个上限），**没有枯竭、没有恢复**；
 *   · 矿点每回合产矿；库存到上限 → 该矿点**暂停产出**（不是状态，是 `goods >= cap` 的判定）；
 *   · 矿点四态：`unclaimed` / `deploying` / `normal` / `halted`；
 *   · `halted` 只由**矿区劫掠**造成（宽限期 2 回合归零 → 停产）。
 *
 * ⚠ 本文件只放类型：数据在 `data/planetGoods.ts`，推进逻辑在 `lib/mining/miningTurn.ts`。
 */

/** 10 种星产（一种星球一种；`data/planetGoods.PLANET_GOODS` 是唯一真值表） */
export type PlanetGoodId =
  | 'frost_crystal'   // 寒晶（极地）
  | 'tide_marrow'     // 潮髓（海洋）
  | 'spore_fiber'     // 芽胞丝（草原）
  | 'sand_crystal'    // 砂晶（沙漠）
  | 'salt_core'       // 盐核（干旱）
  | 'vita_essence'    // 生机素（类地）
  | 'magnet_stone'    // 磁重岩（高山）
  | 'lumen_algae'     // 荧光藻（热带）
  | 'tundra_mat'      // 冻菌毯（苔原）
  | 'ruin_core';      // 遗构核（遗落，最稀有）

/** 矿点四态（§16.3）
 *  ⚠ 没有「枯竭」态：`goods` 到上限只是**暂停产出**，状态仍是 `normal` */
export type MiningSiteState = 'unclaimed' | 'deploying' | 'normal' | 'halted';

/** 星产来源：殖民地星球的矿点自动产出（不需要也不允许占点） */
export type MiningSiteSource = 'colony' | 'claimed';

export interface MiningSite {
  state: MiningSiteState;
  /** 来源：`colony` = 殖民地所在星球的矿点（自动产 / 不占舰队 / 不被矿区劫掠）；
   *  `claimed` = 派舰队占有；`null` = 未占有 */
  source: MiningSiteSource | null;
  /** 占点 / 重新部署剩余回合（0 = 不在途；>0 = 在途，抵达那一回合才开始产） */
  deployTurnsLeft: number;
  /** 在途中的舰队 id（null = 无） */
  deployFleetId: string | null;
  /** 驻留舰队 id（null = 已召回；召回**不影响产出**，只影响能不能自动防守） */
  garrisonFleetId: string | null;
  /** 劫掠宽限剩余回合：>0 = 警戒中（**仍在产矿**）；归零 → `halted` */
  graceTurns: number;
  /** 旧存档 legacy 兼容：`halted` + 已清剿（true = 还需重新部署）。
   *  新流程清剿胜利直接恢复 normal 并自动驻守，**不再写入 true**。 */
  raidersCleared: boolean;
  /** 清剿（紧急虫洞）剩余回合：1 = 下回合到点；0 = 已到点待战（看 `rescueFleetId`）或不在途 */
  rescueTurnsLeft: number;
  /** 清剿（虫洞）在途 / 到点待战的舰队 id（null = 无）—— 与 `deployFleetId` **分开**，一个槽位只放一件事。
   *  到点后 `rescueTurnsLeft` 为 0 但此字段非空 = 等待战斗位，TICK 会继续请求；结算由 `resolveRescue` 清空。 */
  rescueFleetId: string | null;
  /** 虫洞冷却：到该回合才能再次紧急跳（0 = 可立即用） */
  rescueCooldownUntil: number;
}

export interface MiningState {
  /** 手持星产 —— **数量唯一真值**（贸易面板显示 / 可卖上限 / 扣减三处都读它） */
  goods: Record<PlanetGoodId, number>;
  /** 矿点，按**星球节点 id** 建索引（只存 10 个宜居星球） */
  sites: Record<string, MiningSite>;
}
