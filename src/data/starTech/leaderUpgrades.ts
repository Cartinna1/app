import type { StarLeaderUpgradeDef, StarLeaderUpgradeMap } from '@/types/starTech';

/** 22 位领袖的专属升级费用（阶段 1 数据；唯一数值来源：工作簿「领袖升级方案」第 6–27 行）。
 *  · tier1 = Lv1→Lv2 的指定一阶制品×1；tier2 = Lv2→Lv3 的指定二阶制品×1；
 *  · 阶段 4A 起是 `getLeaderUpgradeCost(leaderId, level)` 的唯一费用来源（旧的按等级金币/合金/星尘成本已删除）。 */
export const STAR_LEADER_UPGRADES: StarLeaderUpgradeDef[] = [
  { leaderId: 'L1', tier1: { SP03: 1 }, tier2: { SP13: 1 } },
  { leaderId: 'L2', tier1: { SP05: 1 }, tier2: { SP15: 1 } },
  { leaderId: 'L3', tier1: { SP04: 1 }, tier2: { SP14: 1 } },
  { leaderId: 'L4', tier1: { SP02: 1 }, tier2: { SP12: 1 } },
  { leaderId: 'L5', tier1: { SP07: 1 }, tier2: { SP11: 1 } },
  { leaderId: 'L6', tier1: { SP03: 1 }, tier2: { SP16: 1 } },
  { leaderId: 'L7', tier1: { SP08: 1 }, tier2: { SP09: 1 } },
  { leaderId: 'L8', tier1: { SP08: 1 }, tier2: { SP15: 1 } },
  { leaderId: 'L9', tier1: { SP04: 1 }, tier2: { SP11: 1 } },
  { leaderId: 'L10', tier1: { SP08: 1 }, tier2: { SP11: 1 } },
  { leaderId: 'L11', tier1: { SP07: 1 }, tier2: { SP12: 1 } },
  { leaderId: 'L12', tier1: { SP01: 1 }, tier2: { SP11: 1 } },
  { leaderId: 'L13', tier1: { SP08: 1 }, tier2: { SP10: 1 } },
  { leaderId: 'L14', tier1: { SP06: 1 }, tier2: { SP12: 1 } },
  { leaderId: 'L15', tier1: { SP05: 1 }, tier2: { SP10: 1 } },
  { leaderId: 'L16', tier1: { SP01: 1 }, tier2: { SP12: 1 } },
  { leaderId: 'L17', tier1: { SP06: 1 }, tier2: { SP13: 1 } },
  { leaderId: 'L18', tier1: { SP03: 1 }, tier2: { SP15: 1 } },
  { leaderId: 'L19', tier1: { SP02: 1 }, tier2: { SP15: 1 } },
  { leaderId: 'L20', tier1: { SP07: 1 }, tier2: { SP14: 1 } },
  { leaderId: 'L21', tier1: { SP04: 1 }, tier2: { SP09: 1 } },
  { leaderId: 'L22', tier1: { SP02: 1 }, tier2: { SP13: 1 } },
];

export const STAR_LEADER_UPGRADE_BY_ID = Object.fromEntries(
  STAR_LEADER_UPGRADES.map((def) => [def.leaderId, def]),
) as StarLeaderUpgradeMap;
