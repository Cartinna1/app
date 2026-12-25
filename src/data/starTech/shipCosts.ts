import type { StarShipCostMap } from '@/types/starTech';

/** 13 艘可建紫/橙舰的追加星工制品（阶段 1 注册表；唯一数值来源：工作簿「战舰星工材料方案」第 5–17 行）。
 *  · 9 紫各一阶 SP×1；4 橙各只加工作簿材料列列出的那件二阶 SP×1（h7/i7/p7/g6）；
 *  · 阶段 4A 已接入 `shipyard.buildCost / canBuild`、建舰扣减与取消/拆坞全额返还；固定整件、不吃折扣。 */
export const STAR_SHIP_COSTS: StarShipCostMap = {
  h5: { SP06: 1 },
  h6: { SP05: 1 },
  h8: { SP04: 1 },
  i5: { SP03: 1 },
  i6: { SP02: 1 },
  p5: { SP08: 1 },
  p6: { SP07: 1 },
  g4: { SP01: 1 },
  g5: { SP04: 1 },
  // ===== 橙舰（只加一列二阶制品，无三阶、无一阶）=====
  h7: { SP16: 1 },
  i7: { SP09: 1 },
  p7: { SP14: 1 },
  g6: { SP13: 1 },
};
