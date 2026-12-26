'use strict';
/* ============================================================================
   星产与开采（M1-A/M1-B/M1-C）验收：数据 / 状态机 / 产出 / 仓满 / 劫掠 / 停产 / 清剿 / 存档 / reducer / 战斗接线 / 渲染模型
   用法：node --import ./scripts/register-ts.mjs scripts/check-mining.cjs
   口径：docs/04-星产与开采.md §十六（方案甲 · 库存上限模型；无枯竭、无恢复）
   覆盖：
     ① 数据完整性（10 星产 ↔ 10 个 c_* 节点，一一对应、无缺无重）
     ② 初始状态（全部未占有 / 库存全 0 / 键齐全）
     ③ 占点守卫与在途（在途不产、抵达那一回合才产）
     ④ 产出区间与殖民地 +1
     ⑤ 仓满暂停（且每 5 回合才提示一次）
     ⑥ 矿区劫掠：全局 8%、无守军进宽限、有守军自动开战
     ⑦ 宽限归零 → 停产
     ⑧ 清剿：胜负判定（新裁定：胜利自动驻守并恢复产出、失败维持；旧存档 legacy 重新部署兼容）
     ⑧b 清剿到点可重试待战（战斗位被占不丢请求）/ battleBusy 跳过劫掠掷点
     ⑨ 虫洞固定 1 回合 + 同矿点 10 回合冷却
     ⑩ 殖民地星球：自动占有、不被矿区劫掠
     ⑪ 存档：v10 / buildSaveData 带 mining / 旧档兜底 / 非法值清洗
   ============================================================================ */
const fails = [];
const check = (ok, label, detail) => {
  if (ok) console.log('  ✓ ' + label);
  else { fails.push(label + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + label + (detail ? '  → ' + detail : '')); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const PG = await import('@/data/planetGoods');
  const MT = await import('@/lib/mining/miningTurn');
  const SV = await import('@/lib/save');
  const { createInitialGameState } = await import('@/hooks/gameReducer');
  const { GALAXY_NODES } = await import('@/data/galaxy/nodes');

  /** 队列式随机源：用完后回落到 fallback */
  const seq = (vals, fallback) => {
    let i = 0;
    return () => (i < vals.length ? vals[i++] : fallback);
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ============ ① 数据 ============
  console.log('\n=== ① 数据完整性 ===');
  const goods = PG.PLANET_GOODS;
  check(goods.length === 10, '10 种星产', String(goods.length));
  const colonyNodes = GALAXY_NODES.filter((n) => n.type === 'colony').map((n) => n.id);
  check(colonyNodes.length === 10, '10 个宜居星球节点', String(colonyNodes.length));
  const nodeSet = new Set(goods.map((g) => g.nodeId));
  check(nodeSet.size === goods.length, '矿点节点无重复');
  check(colonyNodes.every((id) => nodeSet.has(id)), '每个宜居星球都有星产', [...colonyNodes].filter((id) => !nodeSet.has(id)).join(','));
  check(new Set(goods.map((g) => g.id)).size === goods.length, '星产 id 无重复');
  check(goods.every((g) => g.name && g.name.length > 0), '星产名非空');
  check(goods.every((g) => g.basePrice > 0), '卖价为正');
  check(goods.every((g) => g.outputMin >= 1 && g.outputMax >= g.outputMin), '产出区间合法（min ≥ 1 且 min ≤ max）');
  check(goods.every((g) => g.stockCap >= 10), '库存上限 ≥ 10');
  check(goods.every((g) => g.buildingId && g.techId), '每种星产都登记了建筑与科技');
  check(PG.ALL_PLANET_GOOD_IDS.length === 10, 'ALL_PLANET_GOOD_IDS = 10');
  check(PG.getPlanetGood('ruin_core').name === '遗构核', 'getPlanetGood 可取');
  check(PG.getPlanetGoodByNode('c_ruin').id === 'ruin_core', 'getPlanetGoodByNode 可取');
  check(PG.getPlanetGoodName('nonexistent') === 'nonexistent', '未知 id 回落到 id 本身（不返回 undefined）');
  check(eq(PG.createEmptyPlanetGoods(), PG.createEmptyPlanetGoods()), 'createEmptyPlanetGoods 稳定');
  check(Object.keys(PG.createEmptyPlanetGoods()).length === 10, '空库存 10 个键齐全');
  check(PG.getStockCap(PG.getPlanetGood('ruin_core'), false) === 20, '遗构核基础上限 20');
  check(PG.getStockCap(PG.getPlanetGood('ruin_core'), true) === 40, '前哨指挥所后遗构核上限 40（+20）');

  // ============ ② 初始状态 ============
  console.log('\n=== ② 初始状态 ===');
  const init = MT.createInitialMiningState();
  check(Object.keys(init.sites).length === 10, '10 个矿点', String(Object.keys(init.sites).length));
  check(Object.values(init.sites).every((s) => s.state === 'unclaimed' && s.source === null), '全部未占有');
  check(Object.values(init.goods).every((v) => v === 0), '库存全 0');
  check(Object.keys(init.goods).length === 10, '库存 10 键齐全');
  check(init !== MT.createInitialMiningState(), '每次调用新建对象（不共享引用）');

  // ============ ③ 占点守卫 + 在途 ============
  console.log('\n=== ③ 占点守卫与在途 ===');
  const COLONY = 'c_terran';
  check(MT.canStartDeploy(init, 'c_polar', null).ok === true, '未占有 → 可占点');
  check(MT.canStartDeploy(init, COLONY, COLONY).ok === false, '殖民地星球 → 拒绝占点');
  check(MT.canStartDeploy(init, 'f01', null).ok === false, '非宜居节点 → 拒绝');
  const deployed = MT.startDeploy(init, 'c_polar', 'fleet-1', 2);
  check(deployed.sites.c_polar.state === 'deploying', 'startDeploy → deploying');
  check(deployed.sites.c_polar.deployTurnsLeft === 2, '在途回合数写入', String(deployed.sites.c_polar.deployTurnsLeft));
  check(MT.canStartDeploy(deployed, 'c_polar', null).ok === false, '在途 → 拒绝再次占点');

  const noRaid = () => 0.99; // 永不触发劫掠
  const t1 = MT.processMiningTurn(deployed, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(t1.mining.sites.c_polar.deployTurnsLeft === 1, '第 1 回合后还剩 1 回合');
  check((t1.mining.goods.frost_crystal || 0) === 0, '在途**不产**（第 1 回合库存 0）', String(t1.mining.goods.frost_crystal));
  check(t1.deployArrived.length === 0, '第 1 回合未抵达');
  const t2 = MT.processMiningTurn(t1.mining, { turn: 2, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(t2.mining.sites.c_polar.state === 'normal', '第 2 回合抵达 → normal');
  check(t2.deployArrived.includes('c_polar'), 'deployArrived 报出该矿点');
  check((t2.mining.goods.frost_crystal || 0) > 0, '抵达那一回合**就产**', String(t2.mining.goods.frost_crystal));
  // 抵达即驻守 + 清空在途位（否则舰队被永久判定为"在途"：不能出征/编成/再占点，也没有召回按钮）
  check(t2.mining.sites.c_polar.deployFleetId === null, '抵达后清空 deployFleetId（不会永久占用舰队）');
  check(t2.mining.sites.c_polar.garrisonFleetId === 'fleet-1', '抵达即驻守（舰队留在矿点当守军）');
  const arrivedState = {
    fleets: [{ id: 'fleet-1', name: '占点队', shipIds: ['i1'], defending: false }],
    expedition: null,
    mining: t2.mining,
  };
  check(MT.findMiningAssignment(arrivedState, 'fleet-1')?.kind === 'garrison', '抵达后占用类型 = 驻守（不是"在途"）');
  check(MT.canUseFleetForMining(arrivedState, 'fleet-1').ok === false, '抵达后要再占别的点必须先召回');
  const recalledForReuse = { ...arrivedState, mining: MT.recallGarrison(t2.mining, 'c_polar') };
  check(MT.canUseFleetForMining(recalledForReuse, 'fleet-1').ok === true, '召回后舰队恢复可用');

  // ============ ④ 产出区间 + 殖民地 +1 ============
  console.log('\n=== ④ 产出区间与殖民地加成 ===');
  const polar = PG.getPlanetGood('frost_crystal');    // 2~4
  const terran = PG.getPlanetGood('vita_essence');    // 4~6
  // rng=0.99 → 取 max；殖民地站点再 +1
  const onlyPolarNormal = { goods: PG.createEmptyPlanetGoods(), sites: { ...init.sites, c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed' } } };
  const maxOut = MT.processMiningTurn(onlyPolarNormal, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: () => 0.99 });
  check(maxOut.mining.goods.frost_crystal === polar.outputMax, 'rng=0.99 → 取上限产出', String(maxOut.mining.goods.frost_crystal));
  const minOut = MT.processMiningTurn(onlyPolarNormal, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: () => 0 });
  check(minOut.mining.goods.frost_crystal === polar.outputMin, 'rng=0 → 取下限产出', String(minOut.mining.goods.frost_crystal));

  const colonyState = MT.refreshColonySite(init, COLONY);
  check(colonyState.sites[COLONY].source === 'colony', '殖民地矿点自动占有（source=colony）');
  check(colonyState.sites[COLONY].state === 'normal', '殖民地矿点直接 normal');
  const colonyOut = MT.processMiningTurn(colonyState, { turn: 1, colonyNodeId: COLONY, hasOutpost: false, rng: () => 0.99 });
  check(colonyOut.mining.goods.vita_essence === terran.outputMax + 1, '殖民地星球产出 +1', String(colonyOut.mining.goods.vita_essence));

  // ============ ⑤ 仓满 ============
  console.log('\n=== ⑤ 仓满暂停 ===');
  const nearFull = clone(onlyPolarNormal);
  nearFull.goods.frost_crystal = polar.stockCap - 1;
  const filled = MT.processMiningTurn(nearFull, { turn: 3, colonyNodeId: null, hasOutpost: false, rng: () => 0.99 });
  check(filled.mining.goods.frost_crystal === polar.stockCap, '产出会被夹到库存上限', String(filled.mining.goods.frost_crystal));
  const cappedRun = MT.processMiningTurn(filled.mining, { turn: 4, colonyNodeId: null, hasOutpost: false, rng: () => 0.99 });
  check(cappedRun.mining.goods.frost_crystal === polar.stockCap, '仓满后不再增长');
  check(!cappedRun.events.some((e) => e.kind === 'capped'), '仓满提示不在非 5 倍数回合刷出');
  const cappedAt5 = MT.processMiningTurn(filled.mining, { turn: 5, colonyNodeId: null, hasOutpost: false, rng: () => 0.99 });
  check(cappedAt5.events.some((e) => e.kind === 'capped'), '第 5 回合给出仓满提示');

  // ============ ⑥ 劫掠 ============
  console.log('\n=== ⑥ 矿区劫掠 ===');
  // rng 序列：第一个给产出（0.99），第二个给劫掠掷点（0.0 < 8%），第三个给抽中哪个
  const raidNoGarrison = MT.processMiningTurn(onlyPolarNormal, {
    turn: 1, colonyNodeId: null, hasOutpost: false,
    rng: seq([0.99, 0.0, 0.0], 0.99),
  });
  check(raidNoGarrison.mining.sites.c_polar.graceTurns === MT.MINING_GRACE_TURNS, '无守军被袭 → 宽限 2 回合', String(raidNoGarrison.mining.sites.c_polar.graceTurns));
  check(raidNoGarrison.garrisonBattles.length === 0, '无守军 → 不自动开战');
  check(raidNoGarrison.events.some((e) => e.kind === 'raid_incoming'), '有「劫掠队接近」事件');

  const withGarrison = clone(onlyPolarNormal);
  withGarrison.sites.c_polar.garrisonFleetId = 'fleet-g';
  const raidGarrison = MT.processMiningTurn(withGarrison, {
    turn: 1, colonyNodeId: null, hasOutpost: false,
    rng: seq([0.99, 0.0, 0.0], 0.99),
  });
  check(raidGarrison.garrisonBattles.length === 1 && raidGarrison.garrisonBattles[0].fleetId === 'fleet-g', '有守军 → 自动防守战（带舰队 id）');
  check(raidGarrison.mining.sites.c_polar.graceTurns === 0, '有守军时不进宽限');

  const noRaidRoll = MT.processMiningTurn(onlyPolarNormal, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: seq([0.99, 0.5], 0.5) });
  check(noRaidRoll.mining.sites.c_polar.graceTurns === 0, '掷点 0.5 > 8% → 无劫掠');

  // ============ ⑦ 宽限归零 → 停产 ============
  console.log('\n=== ⑦ 停厖 ===');
  let grace = clone(onlyPolarNormal);
  grace.sites.c_polar.graceTurns = 2;
  const g1 = MT.processMiningTurn(grace, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(g1.mining.sites.c_polar.graceTurns === 1, '宽限 2 → 1');
  check(g1.mining.sites.c_polar.state === 'normal', '宽限内仍是 normal（还在产）');
  const g2 = MT.processMiningTurn(g1.mining, { turn: 2, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(g2.mining.sites.c_polar.state === 'halted', '宽限归零 → halted 停产');
  check(g2.mining.sites.c_polar.raidersCleared === false, '停产时劫掠队仍在');
  check(g2.events.some((e) => e.kind === 'halted'), '有「停产」事件');
  const beforeGoods = g2.mining.goods.frost_crystal;
  const g3 = MT.processMiningTurn(g2.mining, { turn: 3, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(g3.mining.goods.frost_crystal === beforeGoods, '停产期间不产');

  // ============ ⑧ 清剿 ============
  console.log('\n=== ⑧ 清剿（新裁定：胜利自动驻守并恢复；失败维持；legacy 重新部署兼容） ===');
  const haltedSite = g2.mining;
  check(MT.canStartRescue(haltedSite, 'c_polar', 3).ok === true, '停产且有劫掠队 → 可以清剿');
  const rescuing = MT.startRescue(haltedSite, 'c_polar', 'fleet-r', 3);
  check(rescuing.sites.c_polar.rescueTurnsLeft === MT.MINING_RESCUE_TURNS, '虫洞固定 1 回合');
  check(rescuing.sites.c_polar.rescueCooldownUntil === 3 + MT.MINING_RESCUE_COOLDOWN, '虫洞冷却 10 回合');
  check(MT.canStartRescue(rescuing, 'c_polar', 4).ok === false, '冷却期内拒绝再次清剿');
  const rescueTick = MT.processMiningTurn(rescuing, { turn: 4, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(rescueTick.rescueBattles.length === 1 && rescueTick.rescueBattles[0].fleetId === 'fleet-r', '抵达 → 需要开清剿战');
  const wonHalted = MT.resolveRescue(rescueTick.mining, 'c_polar', true);
  check(wonHalted.sites.c_polar.state === 'normal', '停产期清剿打赢 → 直接恢复 normal（不再需重新部署）');
  check(wonHalted.sites.c_polar.graceTurns === 0 && wonHalted.sites.c_polar.raidersCleared === false
    && wonHalted.sites.c_polar.rescueTurnsLeft === 0, '胜利清掉宽限 / 清剿标记 / 倒计时');
  check(wonHalted.sites.c_polar.garrisonFleetId === 'fleet-r' && wonHalted.sites.c_polar.rescueFleetId === null,
    '清剿舰队自动驻守、清剿槽位清空');
  check(MT.needsRedeploy(wonHalted.sites.c_polar) === false, 'needsRedeploy = false（新流程不进 legacy 待重新部署态）');
  check(MT.findMiningAssignment({ mining: wonHalted }, 'fleet-r')?.kind === 'garrison', 'win 后 findMiningAssignment → garrison');
  check(MT.canStartRescue(wonHalted, 'c_polar', 20).ok === false, '已恢复且无劫掠 → 拒绝再清剿');
  check(MT.canStartDeploy(g2.mining, 'c_polar', null).ok === false, '停产未清剿前不能直接重新部署');
  check(MT.canStartDeploy(wonHalted, 'c_polar', null).ok === false, '已恢复 normal → 不需要也不能重新部署');

  // 旧存档 legacy：停产 + raidersCleared=true 仅可能来自旧流程。人工构造它验证兼容路径仍能重新部署。
  const legacySite = { ...wonHalted.sites.c_polar, state: 'halted', raidersCleared: true, garrisonFleetId: null };
  const legacyWon = { ...wonHalted, sites: { ...wonHalted.sites, c_polar: legacySite } };
  check(MT.needsRedeploy(legacySite) === true, 'legacy：人工构造的 halted + raidersCleared 仍视为待重新部署');
  const legacyRescue = MT.canStartRescue(legacyWon, 'c_polar', 20);
  check(legacyRescue.ok === false && /重新部署/.test(legacyRescue.reason || ''),
    'legacy：拒绝重复清剿，并提示重新部署', legacyRescue.reason);
  check(MT.canStartDeploy(legacyWon, 'c_polar', null).ok === true, 'legacy：停产但已清剿 → 允许重新部署');

  // 宽限内清剿打赢 → 同样直接恢复并自动驻守
  const alertWinMining = clone(onlyPolarNormal);
  alertWinMining.sites.c_polar.graceTurns = 2;
  const alertRescuing = MT.startRescue(alertWinMining, 'c_polar', 'fleet-a', 3);
  const wonAlert = MT.resolveRescue(alertRescuing, 'c_polar', true);
  check(wonAlert.sites.c_polar.state === 'normal' && wonAlert.sites.c_polar.graceTurns === 0, '宽限内打赢 → 直接恢复 normal');
  check(wonAlert.sites.c_polar.garrisonFleetId === 'fleet-a' && wonAlert.sites.c_polar.rescueFleetId === null
    && wonAlert.sites.c_polar.raidersCleared === false, '宽限内打赢同样自动驻守、清空清剿标记');

  // 清剿的就是当前驻守舰队本人：startRescue 必须先腾出 garrison 位，否则一直显示驻守 / 清剿中
  const selfGarrisonMining = {
    ...alertWinMining,
    sites: { ...alertWinMining.sites, c_polar: { ...alertWinMining.sites.c_polar, garrisonFleetId: 'fleet-g' } },
  };
  const selfRescue = MT.startRescue(selfGarrisonMining, 'c_polar', 'fleet-g', 3);
  check(selfRescue.sites.c_polar.garrisonFleetId === null && selfRescue.sites.c_polar.rescueFleetId === 'fleet-g',
    'startRescue 派出驻守舰队本人 → 先清 garrison，改记清剿在途');
  check(MT.findMiningAssignment({ mining: selfRescue }, 'fleet-g')?.kind === 'rescue',
    '出征清剿时 findMiningAssignment 不再先命中 garrison（显示清剿中）');
  const selfRescueTick = MT.processMiningTurn(selfRescue, { turn: 4, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  const selfWon = MT.resolveRescue(selfRescueTick.mining, 'c_polar', true);
  check(selfWon.sites.c_polar.garrisonFleetId === 'fleet-g' && selfWon.sites.c_polar.rescueFleetId === null
    && selfWon.sites.c_polar.state === 'normal', '同 id 清剿成功 → 自动回到 garrison（幂等）');
  const selfWonAgain = MT.resolveRescue(selfWon, 'c_polar', true);
  check(eq(selfWonAgain.sites.c_polar, selfWon.sites.c_polar), 'resolveRescue 胜利重复调用幂等');

  // 派另一支清剿：旧 garrison 保留到战斗；胜利后清剿舰队成为新驻守、旧驻守释放；失败保留旧驻守
  const otherGarrisonMining = {
    ...alertWinMining,
    sites: { ...alertWinMining.sites, c_polar: { ...alertWinMining.sites.c_polar, garrisonFleetId: 'fleet-old' } },
  };
  const rescueByOther = MT.startRescue(otherGarrisonMining, 'c_polar', 'fleet-new', 3);
  check(rescueByOther.sites.c_polar.garrisonFleetId === 'fleet-old' && rescueByOther.sites.c_polar.rescueFleetId === 'fleet-new',
    '派另一支清剿 → 旧驻守保留到结算');
  const otherRescueTick = MT.processMiningTurn(rescueByOther, { turn: 4, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  const otherWon = MT.resolveRescue(otherRescueTick.mining, 'c_polar', true);
  check(otherWon.sites.c_polar.garrisonFleetId === 'fleet-new' && otherWon.sites.c_polar.rescueFleetId === null,
    '清剿胜利者成为新驻守');
  check(MT.findMiningAssignment({ mining: otherWon }, 'fleet-old') === null, '旧驻守被释放（不再占任何矿点）');
  const otherLost = MT.resolveRescue(otherRescueTick.mining, 'c_polar', false);
  check(otherLost.sites.c_polar.state === 'normal' && otherLost.sites.c_polar.graceTurns === 1
    && otherLost.sites.c_polar.garrisonFleetId === 'fleet-old' && otherLost.sites.c_polar.rescueFleetId === null
    && otherLost.sites.c_polar.rescueTurnsLeft === 0,
    '清剿失败 → 保留原有宽限与旧驻守，不自动换人，清掉清剿占位/倒计时');

  // legacy 重新部署 → 抵达 → 恢复产出
  const redeployed = MT.startDeploy(legacyWon, 'c_polar', 'fleet-2', 1);
  const redeployArrive = MT.processMiningTurn(redeployed, { turn: 21, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(redeployArrive.mining.sites.c_polar.state === 'normal', 'legacy 重新部署抵达 → 恢复正常');
  check(redeployArrive.mining.sites.c_polar.raidersCleared === false, '恢复后旧清剿标记复位');

  // 打输 → 维持停产
  const lostRescue = MT.resolveRescue(rescueTick.mining, 'c_polar', false);
  check(lostRescue.sites.c_polar.state === 'halted' && lostRescue.sites.c_polar.raidersCleared === false
    && lostRescue.sites.c_polar.garrisonFleetId === null && lostRescue.sites.c_polar.rescueFleetId === null
    && lostRescue.sites.c_polar.rescueTurnsLeft === 0,
    '停产期清剿打输 → 仍停产，清掉清剿舰队/倒计时，不自动驻守');
  const failedAlert = MT.resolveRescue({
    ...alertWinMining,
    sites: { ...alertWinMining.sites, c_polar: { ...alertWinMining.sites.c_polar, rescueFleetId: 'fleet-b', rescueTurnsLeft: 1 } },
  }, 'c_polar', false);
  check(failedAlert.sites.c_polar.state === 'normal' && failedAlert.sites.c_polar.graceTurns === 2
    && failedAlert.sites.c_polar.rescueFleetId === null && failedAlert.sites.c_polar.rescueTurnsLeft === 0
    && failedAlert.sites.c_polar.garrisonFleetId === null,
    '宽限期清剿打输 → 保持 normal + 宽限，清占位且不自动驻守');

  // ============ ⑨ 殖民地星球不被劫掠 ============
  console.log('\n=== ⑨ 殖民地星球 ===');
  const colonyOnly = MT.refreshColonySite(clone(init), COLONY);
  let raids = 0;
  for (let i = 0; i < 40; i++) {
    const r = MT.processMiningTurn(colonyOnly, { turn: i, colonyNodeId: COLONY, hasOutpost: false, rng: () => 0 }); // 必触发
    if (r.mining.sites[COLONY].graceTurns > 0) raids++;
  }
  check(raids === 0, '殖民地矿点 40 次"必触发"掷点中 0 次被劫掠', String(raids));
  check(MT.canStartRescue(colonyOnly, COLONY, 1).ok === false, '殖民地矿点不能清剿（没有劫掠）');

  // ============ ⑩ 存档 ============
  console.log('\n=== ⑩ 存档（v12） ===');
  check(SV.SAVE_VERSION === 12, 'SAVE_VERSION = 12', String(SV.SAVE_VERSION));
  const gs = createInitialGameState();
  check(!!gs.mining, 'createInitialGameState 带 mining');
  const saved = SV.buildSaveData(gs);
  check(!!saved.mining, 'buildSaveData 写入 mining');
  check(saved.saveVersion === 12, '存档版本写入 12');
  const oldSave = { turn: 5, ships: [] };
  const loaded = SV.stateFromSave(oldSave);
  check(!!loaded.mining && Object.keys(loaded.mining.sites).length === 10, '旧档（无 mining）→ 兜底 10 个矿点');
  check(Object.values(loaded.mining.goods).every((v) => v === 0), '旧档兜底库存全 0');
  const dirty = {
    turn: 1, ships: [],
    mining: {
      goods: { frost_crystal: -5, tide_marrow: 'x', ruin_core: 3.7, sand_crystal: 12, bogus: 9 },
      sites: { c_polar: { state: 'weird', graceTurns: -2, rescueTurnsLeft: 'nope' }, c_ruin: { state: 'normal', source: 'claimed' } },
    },
  };
  const clean = SV.stateFromSave(dirty);
  check(clean.mining.goods.frost_crystal === 0, '负库存 → 0');
  check(clean.mining.goods.tide_marrow === 0, '非数字库存 → 0');
  check(clean.mining.goods.ruin_core === 3, '小数库存 → 向下取整');
  check(clean.mining.goods.sand_crystal === 12, '合法库存保留');
  check(clean.mining.sites.c_polar.state === 'unclaimed', '非法状态 → unclaimed');
  check(clean.mining.sites.c_polar.graceTurns === 0, '负回合 → 0');
  check(clean.mining.sites.c_ruin.state === 'normal', '合法矿点保留');
  check(!('bogus' in clean.mining.goods), '未知星产键被丢弃');

  // 旧版数据形状兼容 + 读档自愈（用户 2026-12-04 报「同一支舰队能反复占点 / 在途还能打防守标签」的根因：
  // 早期草案把占用位写成 site.fleets={deployId,garrisonId}，读档丢了 id → 守卫认不出占用者）
  const legacy = SV.stateFromSave({
    turn: 3, ships: [],
    mining: {
      goods: {},
      sites: {
        c_polar: { state: 'deploying', source: 'claimed', deployTurnsLeft: 5, fleets: { deployId: 'fl-legacy', garrisonId: 'fl-g' } },
        c_arid: { state: 'deploying', source: 'claimed', deployTurnsLeft: 4 },
        c_ruin: { state: 'normal', source: 'claimed', deployFleetId: 'fl-arrived' },
        c_desert: { state: 'deploying', source: 'claimed', deployTurnsLeft: 0, deployFleetId: 'fl-zero' },
      },
    },
  });
  check(legacy.mining.sites.c_polar.deployFleetId === 'fl-legacy', '旧版 fleets.deployId → 迁移成 deployFleetId（占用位不丢）');
  check(legacy.mining.sites.c_polar.garrisonFleetId === 'fl-g', '旧版 fleets.garrisonId → 迁移成 garrisonFleetId');
  check(legacy.mining.sites.c_arid.state === 'normal' && legacy.mining.sites.c_arid.deployTurnsLeft === 0,
    '「在途但没有舰队」的幽灵在途 → 读档直接算已占有（不会再被反复占点）');
  check(legacy.mining.sites.c_ruin.garrisonFleetId === 'fl-arrived' && legacy.mining.sites.c_ruin.deployFleetId === null,
    '旧版抵达后残留的在途舰队 → 转为驻守并清空在途位');
  check(legacy.mining.sites.c_desert.state === 'normal' && legacy.mining.sites.c_desert.garrisonFleetId === 'fl-zero',
    '在途倒计时已归零 → 读档即算抵达（舰队转驻守）');

  const roundTrip = SV.stateFromSave(SV.buildSaveData(gs));
  check(eq(roundTrip.mining, gs.mining), '存档往返一致（mining）');

  // 节点全量：旧档兜底后 10 个 key 与 PLANET_GOODS 对应
  check(PG.PLANET_GOODS.every((g) => clean.mining.sites[g.nodeId]), '兜底后 10 个矿点节点齐全');

  // ============ ⑪ M1-B：reducer 动作 ============
  console.log('\n=== ⑪ reducer 动作（占点/召回/弃占/清剿/卖星产） ===');
  const { gameReducer } = await import('@/hooks/gameReducer');
  const { getGalaxyTurns } = await import('@/lib/galaxy/graph');
  const D = (st, action) => gameReducer(st, action);

  /** 造一份"有殖民地 + 一支舰队 + 钱够"的状态（形状照 check-battle-shipyard 的 docked()） */
  const mk = (opts = {}) => {
    const o = opts;
    const colonyNode = o.colonyNodeId || 'c_ocean';
    return {
      ...createInitialGameState(),
      phase: 'playing',
      turn: 5,
      ships: [{
        id: 1,
        gold: o.gold !== undefined ? o.gold : 50000,
        alloy: 9999,
        food: 999,
        stardust: 99,
        materials: {},
        relics: [],
        galaxy: { permaBonuses: [], colonizedNodeId: colonyNode, visitedNodes: ['c_ocean', 'c_polar', 'c_ruin'] },
        colony: {
          phase: 'active',
          planetType: 'ocean',
          nodeId: colonyNode,
          buildings: [],
          population: { total: 5, available: 5, cap: 20 },
          leaders: [],
          leaderCap: 3,
          energy: 100,
          techState: { researched: [], currentResearch: null, currentProgress: 0, researchPoints: 0, researchSeed: 1, repeatableLevels: {} },
        },
      }],
      fleets: [{ id: 'fl-1', name: '舰队 1', shipIds: ['i1', 'i2'], defending: false }],
      cardLibrary: ['i1', 'i2'],
      mining: o.mining ? o.mining : MT.createInitialMiningState(),
    };
  };

  const gold0 = mk().ships[0].gold;
  // 在途回合数的唯一真值 = getGalaxyTurns（reducer 自己算，UI 不传）
  const expectTurns = getGalaxyTurns('c_ocean', 'c_polar', []) || 0;
  const claimed = D(mk(), { type: 'CLAIM_MINING', nodeId: 'c_polar', fleetId: 'fl-1' });
  check(claimed.mining.sites.c_polar.state === 'deploying', 'CLAIM_MINING → 进入在途');
  check(claimed.mining.sites.c_polar.deployTurnsLeft === expectTurns,
    '在途回合数 = getGalaxyTurns（真实跃迁）', `${claimed.mining.sites.c_polar.deployTurnsLeft} vs ${expectTurns}`);
  check(claimed.ships[0].gold === gold0 - MT.MINING_CLAIM_GOLD, '扣占点费 15000', String(claimed.ships[0].gold));
  check(claimed.eventLog[0].event === '派舰队占点', '写占点事件');
  check((claimed.ships[0].goldLog || []).some((l) => /派舰队占点/.test(l.reason || '')), '写金币流水');

  // 缺钱 / 舰队不存在 / 殖民地星球 → 一律不动
  const poor = D(mk({ gold: 100 }), { type: 'CLAIM_MINING', nodeId: 'c_polar', fleetId: 'fl-1' });
  check(poor.mining.sites.c_polar.state === 'unclaimed', '钱不够 → 不占点（状态不变）');
  const noFleet = D(mk(), { type: 'CLAIM_MINING', nodeId: 'c_polar', fleetId: 'nope' });
  check(noFleet.mining.sites.c_polar.state === 'unclaimed', '舰队不存在 → 不占点');
  const mkColony = mk();
  const onColony = D(mkColony, { type: 'CLAIM_MINING', nodeId: 'c_ocean', fleetId: 'fl-1' });
  check(
    onColony.mining.sites.c_ocean.state === 'unclaimed' && onColony.ships[0].gold === mkColony.ships[0].gold,
    '殖民地星球拒绝占点（状态与金币都不变）',
  );

  // TICK_MINING：占点抵达 + 产出
  let ticked = claimed;
  for (let i = 0; i < expectTurns; i++) ticked = D(ticked, { type: 'TICK_MINING' });
  const tick1 = D(claimed, { type: 'TICK_MINING' });
  const tick2 = ticked;
  check(tick1.mining.sites.c_polar.deployTurnsLeft === expectTurns - 1, 'TICK_MINING 递减 1 回合',
    `${tick1.mining.sites.c_polar.deployTurnsLeft}`);
  check(tick2.mining.sites.c_polar.deployTurnsLeft === 0, 'TICK_MINING 跑满回合数后归零');
  check(tick2.mining.sites.c_polar.state === 'normal', 'TICK_MINING 抵达 → normal');
  check(tick2.mining.sites.c_polar.deployFleetId === null && tick2.mining.sites.c_polar.garrisonFleetId === 'fl-1',
    'TICK_MINING 抵达 → 在途位清空、舰队转驻守（可召回）');
  check((tick2.mining.goods.frost_crystal || 0) > 0, 'TICK_MINING 会产星产');
  check(tick2.eventLog.some((e) => e.event === '矿点抵达'), '写「矿点抵达」事件');

  // 召回（先清掉上一组"矿区防守战"残留的 battle —— 那正是本组新规则要拦的东西 ✗）
  const noBattle = { ...tick2, battle: null, miningBattleId: null, miningBattleKind: null };
  const garrisoned = {
    ...noBattle,
    mining: { ...noBattle.mining, sites: { ...noBattle.mining.sites, c_polar: { ...noBattle.mining.sites.c_polar, garrisonFleetId: 'fl-1' } } },
  };
  const recalled = D(garrisoned, { type: 'RECALL_MINING', nodeId: 'c_polar' });
  check(recalled.mining.sites.c_polar.garrisonFleetId === null, 'RECALL_MINING 清掉驻守舰队');
  check(recalled.mining.sites.c_polar.state === 'normal', '召回后矿点仍正常（继续产）');

  // ★ 新规则（2026-12 用户实测：矿区防守战打到一半还能召回 ✗）：**开战中不许召回 / 弃占**
  const battleState = {
    ...garrisoned,
    battle: { bossId: 'raid', over: false },
    miningBattleId: 'c_polar',
    miningBattleKind: 'garrison',
  };
  const rGate = MT.canRecallGarrison(battleState, 'c_polar');
  check(rGate.ok === false, '开战中 canRecallGarrison = 拒绝');
  check(/开战/.test(rGate.reason || ''), '拒绝原因写明"矿点正在开战"', rGate.reason);
  check(MT.canRecallGarrison(garrisoned, 'c_polar').ok === true, '对照：没在打 → 可以召回');
  const aGate = MT.canAbandonSite(battleState, 'c_polar');
  check(aGate.ok === false && /开战/.test(aGate.reason || ''), '开战中 canAbandonSite = 拒绝且写明原因', aGate.reason);
  const recalledInBattle = D(battleState, { type: 'RECALL_MINING', nodeId: 'c_polar' });
  check(recalledInBattle.mining.sites.c_polar.garrisonFleetId === 'fl-1', '开战中 RECALL_MINING 被 reducer 拦下（舰队仍驻守）');
  const abandonedInBattle = D(battleState, { type: 'ABANDON_MINING', nodeId: 'c_polar' });
  check(abandonedInBattle.mining.sites.c_polar.source === 'claimed', '开战中 ABANDON_MINING 被拦下（仍占有）');
  // （视图层的"禁用 + 原因"断言放在后面 miningOverview 已定义之后 —— const 不提升）

  // 弃占
  const abandoned = D(recalled, { type: 'ABANDON_MINING', nodeId: 'c_polar' });
  check(abandoned.mining.sites.c_polar.state === 'unclaimed', 'ABANDON_MINING → 未占有');
  check(abandoned.mining.goods.frost_crystal > 0, '弃占不动库存');
  const colonyClaimed = { ...mk(), mining: MT.refreshColonySite(mk().mining, 'c_ocean') };
  const colonyAbandon = D(colonyClaimed, { type: 'ABANDON_MINING', nodeId: 'c_ocean' });
  check(colonyAbandon.mining.sites.c_ocean.source === 'colony' && colonyAbandon.mining.sites.c_ocean.state === 'normal',
    '殖民地矿点不能弃占（source 仍为 colony、仍产）');
  // H5：在途期间不能弃占（与出征"在途不可取消"同口径）
  const abandonInTransit = D(claimed, { type: 'ABANDON_MINING', nodeId: 'c_polar' });
  check(abandonInTransit.mining.sites.c_polar.state === 'deploying', '在途期间不能弃占（reducer 守卫）');

  // 星产现金直销已移除（阶段5B2）：SELL_PLANET_GOODS / sellPlanetGoods 全链删除，
  // 不再存在把 mining.goods 换成金币的 reducer 路径（旧夹具保留在势力星系，确认也卖不动）。
  const withGoods = {
    ...mk(),
    ships: [{ ...mk().ships[0], galaxy: { ...(mk().ships[0].galaxy || {}), currentNodeId: 'f01' } }],
    mining: { ...MT.createInitialMiningState(), goods: { ...PG.createEmptyPlanetGoods(), frost_crystal: 5 } },
  };
  const staleSell = D(withGoods, { type: 'SELL_PLANET_GOODS', goodId: 'frost_crystal', quantity: 3 });
  check(staleSell === withGoods, '星产直销已移除：reducer 无 SELL_PLANET_GOODS case，dispatch 原样返回同一 state');
  check(staleSell.mining.goods.frost_crystal === 5 && staleSell.ships[0].gold === withGoods.ships[0].gold,
    '已移除的星产卖出 action 不扣库存、不加金币（无旁路）');
  const movedShip = (galaxy) => ({ ...withGoods, ships: [{ ...withGoods.ships[0], galaxy: { ...(withGoods.ships[0].galaxy || {}), ...galaxy } }] });
  const sellNoFaction = D(movedShip({ currentNodeId: 'c_polar' }), { type: 'SELL_PLANET_GOODS', goodId: 'frost_crystal', quantity: 2 });
  check(sellNoFaction.mining.goods.frost_crystal === 5 && sellNoFaction.ships[0].gold === withGoods.ships[0].gold,
    '非势力星系也没有旧的星产卖出分支（库存与金币都不变）');
  const sellTraveling = D(movedShip({ currentNodeId: 'f01', travelTurnsRemaining: 2 }), { type: 'SELL_PLANET_GOODS', goodId: 'frost_crystal', quantity: 2 });
  check(sellTraveling.mining.goods.frost_crystal === 5 && sellTraveling.ships[0].gold === withGoods.ships[0].gold,
    '跃迁中也没有旧的星产卖出分支（库存与金币都不变）');

  // ============ ⑫ 矿区战斗接线 ============
  console.log('\n=== ⑫ 矿区战斗接线（TICK_MINING 建场 + END_BATTLE 收尾） ===');
  // 造一个"正常 + 有驻守"的矿点，然后强制触发劫掠（把 Math.random 钉死为 0）
  const rndBackup = Math.random;
  const combatState = () => {
    const base = mk();
    return {
      ...base,
      mining: {
        ...base.mining,
        sites: {
          ...base.mining.sites,
          c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed', garrisonFleetId: 'fl-1' },
        },
      },
    };
  };
  Math.random = () => 0; // 必触发劫掠（0 < 8%），且抽第 0 个目标
  const combat = D(combatState(), { type: 'TICK_MINING' });
  Math.random = rndBackup;
  check(!!combat.battle, '有守军 + 触发劫掠 → TICK_MINING 直接建场');
  check(combat.miningBattleId === 'c_polar', 'miningBattleId 指向该矿点', String(combat.miningBattleId));
  check(combat.miningBattleKind === 'garrison', 'miningBattleKind = garrison', String(combat.miningBattleKind));
  check(combat.battle && combat.battle.player.pool.length === 2, '参战池 = 驻守舰队的舰船');
  check(JSON.stringify(combat.raid) === JSON.stringify(mk().raid), '矿区战**不动**殖民地掠夺状态（raid 整对象未变）');

  // 打赢守军防守战 → 矿点保持正常、清掉运行期标记、写事件
  const winBattle = { ...combat.battle, winner: 'player', player: { ...combat.battle.player, lost: [] } };
  const endedGarrison = D({ ...combat, battle: winBattle }, { type: 'END_BATTLE' });
  check(endedGarrison.miningBattleId === null, 'END_BATTLE 清掉 miningBattleId');
  check(endedGarrison.mining.sites.c_polar.state === 'normal', '守军防守战打赢 → 矿点仍正常');
  check(endedGarrison.mining.sites.c_polar.garrisonFleetId === 'fl-1', '对照：守军尚在 → garrisonFleetId 保留（不误清）');
  check(endedGarrison.eventLog[0].event === '矿区战斗胜利', '写「矿区战斗胜利」事件');
  check(endedGarrison.raid.immuneTurns === 0, '**没有**给殖民地掠夺 20 回合免疫（关键：没被当成掠夺战）');

  // 打输守军防守战 → 进宽限（2 回合），且不是"直接停产"
  const loseBattle = { ...combat.battle, winner: 'enemy', player: { ...combat.battle.player, lost: [] } };
  const endedLose = D({ ...combat, battle: loseBattle }, { type: 'END_BATTLE' });
  check(endedLose.mining.sites.c_polar.graceTurns === MT.MINING_GRACE_TURNS, '守军防守战打输 → 宽限 2 回合', String(endedLose.mining.sites.c_polar.graceTurns));
  check(endedLose.eventLog[0].event === '矿区战斗失利', '写「矿区战斗失利」事件');

  // 守军全灭：战损写回后清掉 garrison 位（不留空壳舰队当幽灵守军）；原防守战「打输进宽限」口径不变
  const wipeBattle = { ...combat.battle, winner: 'enemy', player: { ...combat.battle.player, lost: ['i1', 'i2'] } };
  const endedWipe = D({ ...combat, battle: wipeBattle }, { type: 'END_BATTLE' });
  check(endedWipe.fleets.find((f) => f.id === 'fl-1').shipIds.length === 0, '夹具：守军 fl-1 两艘全灭');
  check(endedWipe.mining.sites.c_polar.garrisonFleetId === null, '守军全灭 → 清空 garrisonFleetId（不留空壳幽灵守军）');
  check(endedWipe.mining.sites.c_polar.graceTurns === MT.MINING_GRACE_TURNS, '守军全灭仍按原防守战口径进宽限 2 回合');

  // 虫洞清剿战完整回放：START_MINING_RESCUE → TICK_MINING → END_BATTLE 胜利。
  // 新口径（用户 2026-12 裁定）：无论停产 / 宽限，胜利后清剿舰队自动驻守、矿点立刻恢复产出，不需要重新部署。
  const haltedBase = {
    ...mk(),
    mining: {
      ...mk().mining,
      sites: {
        ...mk().mining.sites,
        c_polar: { ...MT.createEmptySite(), state: 'halted', source: 'claimed', raidersCleared: false },
      },
    },
  };
  const rescueState = D(haltedBase, { type: 'START_MINING_RESCUE', nodeId: 'c_polar', fleetId: 'fl-1' });
  check(rescueState.mining.sites.c_polar.rescueTurnsLeft === MT.MINING_RESCUE_TURNS, 'START_MINING_RESCUE → 虫洞在途 1 回合');
  check(rescueState.mining.sites.c_polar.garrisonFleetId === null && rescueState.mining.sites.c_polar.rescueFleetId === 'fl-1',
    'START_MINING_RESCUE → rescueFleetId=fl-1（不占 garrison 槽）');
  check(MT.findMiningAssignment(rescueState, 'fl-1')?.kind === 'rescue', '在途时占用类型 = rescue（不是驻守）');
  check(rescueState.eventLog[0].event === '紧急虫洞跃迁', '写虫洞事件');
  const rndBackup2 = Math.random;
  Math.random = () => 0.99; // 不触发新的劫掠
  const rescueTick2 = D(rescueState, { type: 'TICK_MINING' });
  Math.random = rndBackup2;
  check(!!rescueTick2.battle, '虫洞抵达 → 建清剿战');
  check(rescueTick2.miningBattleKind === 'rescue', 'miningBattleKind = rescue');
  const winRescue = { ...rescueTick2.battle, winner: 'player', player: { ...rescueTick2.battle.player, lost: [] } };
  const endedRescue = D({ ...rescueTick2, battle: winRescue }, { type: 'END_BATTLE' });
  const rescueSiteAfter = endedRescue.mining.sites.c_polar;
  check(rescueSiteAfter.state === 'normal', '停产期清剿打赢 → 直接 normal（不再停产）');
  check(rescueSiteAfter.graceTurns === 0 && rescueSiteAfter.raidersCleared === false && rescueSiteAfter.rescueTurnsLeft === 0,
    '胜利后 graceTurns=0 / raidersCleared=false / rescueTurnsLeft=0');
  check(rescueSiteAfter.garrisonFleetId === 'fl-1' && rescueSiteAfter.rescueFleetId === null,
    '清剿舰队 fl-1 自动驻守、清剿槽位清空');
  check(MT.findMiningAssignment(endedRescue, 'fl-1')?.kind === 'garrison', 'findMiningAssignment → garrison');
  check(MT.needsRedeploy(rescueSiteAfter) === false, 'needsRedeploy = false（新流程不再进入 legacy 待重新部署态）');
  check(MT.canStartRescue(endedRescue.mining, 'c_polar', endedRescue.turn).ok === false, '胜利后 canStartRescue = false（已恢复 / 冷却中）');
  check(MT.canStartDeploy(endedRescue.mining, 'c_polar', 'c_ocean').ok === false, '胜利后 canStartDeploy = false（不需要重新部署）');
  check(endedRescue.eventLog[0].event === '矿区战斗胜利'
    && /清剿舰队自动驻守/.test(endedRescue.eventLog[0].detail)
    && /矿点恢复产出/.test(endedRescue.eventLog[0].detail),
    'END_BATTLE 胜利事件文案：击退劫掠队，清剿舰队自动驻守，矿点恢复产出', endedRescue.eventLog[0].detail);
  check(endedRescue.miningBattleId === null && endedRescue.miningBattleKind === null && endedRescue.bountyBattleId === null,
    '第一次 END_BATTLE 已清运行期标记（miningBattleId/Kind、bountyBattleId）');
  check(!!endedRescue.battle && !!endedRescue.battle.settlement, '第一段结算保留战斗结算面板（battle.settlement）');

  // 第二次 END_BATTLE 只关结算画面；矿点状态与驻守不丢
  const closedRescue = D(endedRescue, { type: 'END_BATTLE' });
  check(closedRescue.battle === null, '第二次 END_BATTLE 关闭结算画面');
  const closedRescueSite = closedRescue.mining.sites.c_polar;
  check(closedRescueSite.state === 'normal' && closedRescueSite.garrisonFleetId === 'fl-1'
    && closedRescueSite.rescueFleetId === null && closedRescueSite.raidersCleared === false,
    '第二次关闭后仍在：normal + fl-1 驻守 + 无清剿占位');
  const HG12 = await import('@/lib/battle/hangar');
  const rescuedRow = HG12.fleetRows(closedRescue).find((r) => r.id === 'fl-1');
  check(!!rescuedRow && rescuedRow.miningLabel === '驻守矿点' && rescuedRow.onMining === true,
    '胜利后 garrison 舰队的占用徽章 = 驻守矿点（不再显示清剿中）', rescuedRow && rescuedRow.miningLabel);
  check(MT.canRecallGarrison(closedRescue, 'c_polar').ok === true, '战斗关闭后可正常召回驻守舰队');
  const recalledAfterRescue = D(closedRescue, { type: 'RECALL_MINING', nodeId: 'c_polar' });
  check(recalledAfterRescue.mining.sites.c_polar.garrisonFleetId === null
    && MT.findMiningAssignment(recalledAfterRescue, 'fl-1') === null
    && HG12.fleetRows(recalledAfterRescue).find((r) => r.id === 'fl-1')?.miningLabel === '',
    'RECALL_MINING 清掉驻守位、舰队恢复空闲（徽章清空）');

  // 恢复产出：不需要任何 startDeploy，胜利后的下一个 TICK_MINING 就产矿
  const rndBackupProduce = Math.random;
  Math.random = () => 0.99; // 取产出上限；不触发新劫掠
  const producedAfterRescue = D(closedRescue, { type: 'TICK_MINING' });
  Math.random = rndBackupProduce;
  check(producedAfterRescue.mining.goods.frost_crystal > 0,
    '胜利后下一个 TICK_MINING 真的恢复产矿（无需 startDeploy）', String(producedAfterRescue.mining.goods.frost_crystal));
  check(producedAfterRescue.mining.sites.c_polar.state === 'normal'
    && producedAfterRescue.mining.sites.c_polar.garrisonFleetId === 'fl-1', '恢复产出后仍 normal + fl-1 自动驻守');

  // 清剿失败：维持停产、清掉清剿占位/倒计时、不自动驻守
  const loseRescueBattle = { ...rescueTick2.battle, winner: 'enemy', player: { ...rescueTick2.battle.player, lost: [] } };
  const endedRescueLose = D({ ...rescueTick2, battle: loseRescueBattle }, { type: 'END_BATTLE' });
  const loseRescueSite = endedRescueLose.mining.sites.c_polar;
  check(loseRescueSite.state === 'halted' && loseRescueSite.raidersCleared === false
    && loseRescueSite.garrisonFleetId === null && loseRescueSite.rescueFleetId === null
    && loseRescueSite.rescueTurnsLeft === 0, '清剿失败 → 停产维持，清掉清剿占位/倒计时，不自动驻守');
  check(endedRescueLose.eventLog[0].event === '矿区战斗失利' && /清剿失利/.test(endedRescueLose.eventLog[0].detail),
    'END_BATTLE 清剿失败文案保持', endedRescueLose.eventLog[0].detail);

  // 清剿判胜但舰队全灭：恢复产出，但 garrison 位必须清空（不留空壳幽灵守军）；事件不谎称自动驻守
  const winRescueWiped = { ...winRescue, player: { ...winRescue.player, lost: ['i1', 'i2'] } };
  const endedWipeRescue = D({ ...rescueTick2, battle: winRescueWiped }, { type: 'END_BATTLE' });
  const wipeRescueSite = endedWipeRescue.mining.sites.c_polar;
  check(endedWipeRescue.fleets.find((f) => f.id === 'fl-1').shipIds.length === 0, '夹具：清剿舰队两艘全灭但战斗判胜');
  check(wipeRescueSite.state === 'normal' && wipeRescueSite.garrisonFleetId === null && wipeRescueSite.rescueFleetId === null,
    '清剿胜利但清剿舰队全灭 → normal 恢复产出但 garrisonFleetId 清空（不留空壳）');
  check(/矿点恢复产出/.test(endedWipeRescue.eventLog[0].detail) && !/自动驻守/.test(endedWipeRescue.eventLog[0].detail),
    '清剿全灭时胜利事件不谎称自动驻守', endedWipeRescue.eventLog[0].detail);

  // 直接验 pruneInvalidGarrisons：舰队已不存在 → 清空；舰队有舰 → 原样返回同一引用（不误伤）
  const orphanMining = MT.createInitialMiningState();
  orphanMining.sites.c_polar = {
    ...MT.createEmptySite(), state: 'normal', source: 'claimed', garrisonFleetId: 'ghost',
  };
  check(MT.pruneInvalidGarrisons(orphanMining, []).sites.c_polar.garrisonFleetId === null,
    'pruneInvalidGarrisons：驻守舰队已不存在 → 清空 garrisonFleetId');
  const liveGarrisonMining = {
    ...orphanMining,
    sites: { ...orphanMining.sites, c_polar: { ...orphanMining.sites.c_polar, garrisonFleetId: 'fl-live' } },
  };
  check(MT.pruneInvalidGarrisons(liveGarrisonMining, [{ id: 'fl-live', shipIds: ['i1'] }]) === liveGarrisonMining,
    'pruneInvalidGarrisons：驻守舰队仍有战舰 → 无变化、原样返回同一引用');

  // ============ ⑫b 清剿到点待战 / 战斗位冲突 / battleBusy ============
  console.log('\n=== ⑫b 清剿到点可重试待战 / battleBusy 跳劫掠 ===');
  const r2Backup = Math.random;
  const r2Rng = (val) => () => val;

  // a) 清剿到点但已有 battle（如同批出征自动开战先占了唯一战斗位）：不覆盖、不丢请求
  const r2PendingInput = { ...rescueState, battle: { ...combat.battle } };
  Math.random = r2Rng(0.99);
  const r2PendingTick = D(r2PendingInput, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(r2PendingTick.battle === r2PendingInput.battle
    && !r2PendingTick.miningBattleId && !r2PendingTick.miningBattleKind,
    'a1) 已有 battle 时 TICK_MINING：不覆盖现有战斗，也不起矿点战');
  const r2PendingSite = r2PendingTick.mining.sites.c_polar;
  check(r2PendingSite.rescueFleetId === 'fl-1' && r2PendingSite.rescueTurnsLeft === 0
    && r2PendingSite.state === 'halted',
    'a2) 到点但没抢到战斗位：rescueFleetId 保留、rescueTurnsLeft=0、矿点仍停产');
  check(MT.findMiningAssignment(r2PendingTick, 'fl-1')?.kind === 'rescue',
    'a3) 待战期间舰队仍算清剿占用');
  const r2PendingCleared = { ...r2PendingTick, battle: null };
  Math.random = r2Rng(0.99);
  const r2PendingOpened = D(r2PendingCleared, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(!!r2PendingOpened.battle && r2PendingOpened.miningBattleId === 'c_polar'
    && r2PendingOpened.miningBattleKind === 'rescue'
    && eq(r2PendingOpened.battle.player.pool, ['i1', 'i2']),
    'a4) 已有战斗清空后下一次 TICK_MINING 重试并建清剿战（miningBattleKind=rescue）');
  check(r2PendingOpened.mining.sites.c_polar.rescueFleetId === 'fl-1'
    && r2PendingOpened.mining.sites.c_polar.rescueTurnsLeft === 0,
    'a5) 清剿战真正开始前 rescueFleetId 仍保留（由 END_BATTLE→resolveRescue 清）');

  // c) 读档/丢 battle 形态：battle=null + rescueTurnsLeft=0 + rescueFleetId 非空 → 再次请求开战
  const r2ReloadInput = {
    ...haltedBase,
    battle: null,
    mining: {
      ...haltedBase.mining,
      sites: {
        ...haltedBase.mining.sites,
        c_polar: { ...haltedBase.mining.sites.c_polar, rescueFleetId: 'fl-1', rescueTurnsLeft: 0 },
      },
    },
  };
  Math.random = r2Rng(0.99);
  const r2ReloadTick = D(r2ReloadInput, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(!!r2ReloadTick.battle && r2ReloadTick.miningBattleId === 'c_polar'
    && r2ReloadTick.miningBattleKind === 'rescue'
    && eq(r2ReloadTick.battle.player.pool, ['i1', 'i2']),
    'c) 读档形态 battle=null + rescueTurnsLeft=0 + rescueFleetId 非空 → TICK_MINING 重新开清剿战');
  check(r2ReloadTick.mining.sites.c_polar.rescueTurnsLeft === 0,
    'c2) 待战倒计时保持 0（不会减成负数）');

  // b) 两个矿点同回合清剿到点：每回合只开一场，未开的那处仍待战，下一 TICK 再开它
  const r2TwoHaltedBase = {
    ...haltedBase,
    fleets: [...haltedBase.fleets, { id: 'fl-2', name: '舰队 2', shipIds: ['i3', 'i4'], defending: false }],
    cardLibrary: [...haltedBase.cardLibrary, 'i3', 'i4'],
    mining: {
      ...haltedBase.mining,
      sites: {
        ...haltedBase.mining.sites,
        c_polar: { ...MT.createEmptySite(), state: 'halted', source: 'claimed' },
        c_ruin: { ...MT.createEmptySite(), state: 'halted', source: 'claimed' },
      },
    },
  };
  let r2TwoState = D(r2TwoHaltedBase, { type: 'START_MINING_RESCUE', nodeId: 'c_polar', fleetId: 'fl-1' });
  r2TwoState = D(r2TwoState, { type: 'START_MINING_RESCUE', nodeId: 'c_ruin', fleetId: 'fl-2' });
  check(r2TwoState.mining.sites.c_polar.rescueTurnsLeft === 1
    && r2TwoState.mining.sites.c_ruin.rescueTurnsLeft === 1,
    'b0) 夹具：两个矿点同回合各有一支清剿舰队到点（倒计时 1）');
  Math.random = r2Rng(0.99);
  const r2TwoTick1 = D(r2TwoState, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(r2TwoTick1.miningBattleId === 'c_polar' && r2TwoTick1.miningBattleKind === 'rescue'
    && eq(r2TwoTick1.battle.player.pool, ['i1', 'i2']),
    'b1) 两矿点同回合到点：本回合只开一场（迭代顺序第一处 c_polar）');
  check(r2TwoTick1.mining.sites.c_ruin.rescueFleetId === 'fl-2'
    && r2TwoTick1.mining.sites.c_ruin.rescueTurnsLeft === 0
    && r2TwoTick1.mining.sites.c_ruin.state === 'halted',
    'b2) 第二处没抢到战斗位：fl-2 仍待战（rescueFleetId 保留、倒计时 0），请求不丢');
  const r2TwoWin1 = { ...r2TwoTick1.battle, winner: 'player', player: { ...r2TwoTick1.battle.player, lost: [] } };
  const r2TwoEnd1 = D({ ...r2TwoTick1, battle: r2TwoWin1 }, { type: 'END_BATTLE' });
  const r2TwoClosed1 = D(r2TwoEnd1, { type: 'END_BATTLE' });
  check(r2TwoClosed1.battle === null && r2TwoClosed1.mining.sites.c_polar.state === 'normal'
    && r2TwoClosed1.mining.sites.c_polar.garrisonFleetId === 'fl-1',
    'b3) 第一场清剿结算并关闭后：c_polar normal + fl-1 驻守');
  Math.random = r2Rng(0.99);
  const r2TwoTick2 = D(r2TwoClosed1, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(r2TwoTick2.miningBattleId === 'c_ruin' && r2TwoTick2.miningBattleKind === 'rescue'
    && eq(r2TwoTick2.battle.player.pool, ['i3', 'i4']),
    'b4) 下一次 TICK_MINING 再开第二处清剿战（fl-2 / c_ruin）');
  check(r2TwoTick2.mining.sites.c_polar.state === 'normal'
    && r2TwoTick2.mining.sites.c_polar.garrisonFleetId === 'fl-1',
    'b5) 开第二场不影响第一处已恢复 normal + 驻守');
  const r2TwoWin2 = { ...r2TwoTick2.battle, winner: 'player', player: { ...r2TwoTick2.battle.player, lost: [] } };
  const r2TwoEnd2 = D({ ...r2TwoTick2, battle: r2TwoWin2 }, { type: 'END_BATTLE' });
  check(r2TwoEnd2.mining.sites.c_ruin.state === 'normal'
    && r2TwoEnd2.mining.sites.c_ruin.garrisonFleetId === 'fl-2',
    'b6) 第二场清剿胜利 → c_ruin normal + fl-2 自动驻守（两场依次都能结算）');

  // d) 待战期间 canStartRescue 拒绝再派（不覆盖原清剿舰队），view actionHint 同口径
  const r2GuardBase = {
    ...haltedBase,
    fleets: [...haltedBase.fleets, { id: 'fl-2', name: '备用队', shipIds: ['i3'], defending: false }],
    cardLibrary: [...haltedBase.cardLibrary, 'i3'],
  };
  const r2GuardSite = {
    ...MT.createEmptySite(), state: 'halted', source: 'claimed',
    rescueFleetId: 'fl-1', rescueTurnsLeft: 0, rescueCooldownUntil: 0,
  };
  const r2GuardState = {
    ...r2GuardBase,
    mining: { ...r2GuardBase.mining, sites: { ...r2GuardBase.mining.sites, c_polar: r2GuardSite } },
  };
  const r2GuardCheck = MT.canStartRescue(r2GuardState.mining, 'c_polar', 5);
  check(r2GuardCheck.ok === false && /清剿舰队还在虫洞里|虫洞|清剿/.test(r2GuardCheck.reason || ''),
    'd1) 待战期间（rescueTurnsLeft=0 但 rescueFleetId 非空）canStartRescue 拒绝再派', r2GuardCheck.reason);
  const r2GuardDispatch = D(r2GuardState, { type: 'START_MINING_RESCUE', nodeId: 'c_polar', fleetId: 'fl-2' });
  check(r2GuardDispatch.mining.sites.c_polar.rescueFleetId === 'fl-1'
    && r2GuardDispatch.mining.sites.c_polar.rescueTurnsLeft === 0,
    'd2) 待战期间派另一支舰队会被 reducer 守卫拒绝（不覆盖原 rescueFleetId）');
  const r2MV = await import('@/lib/mining/miningView');
  const r2PendingRow = r2MV.miningOverview(r2GuardState).rows.find((r) => r.nodeId === 'c_polar');
  check(!!r2PendingRow && r2PendingRow.actionKind === 'rescue'
    && /虫洞|清剿/.test(r2PendingRow.actionHint || ''),
    'd3) 待战时 miningView 的 actionHint 与守卫同口径（仍给清剿占用提示）', r2PendingRow && r2PendingRow.actionHint);
  const r2GuardGraceState = {
    ...r2GuardState,
    mining: {
      ...r2GuardState.mining,
      sites: {
        ...r2GuardState.mining.sites,
        c_polar: { ...r2GuardSite, state: 'normal', graceTurns: 2 },
      },
    },
  };
  const r2GraceCheck = MT.canStartRescue(r2GuardGraceState.mining, 'c_polar', 5);
  check(r2GraceCheck.ok === false && /虫洞|清剿/.test(r2GraceCheck.reason || ''),
    'd4) 宽限期待战同样拒绝再派（两种状态同一守卫）', r2GraceCheck.reason);
  const r2GraceRow = r2MV.miningOverview(r2GuardGraceState).rows.find((r) => r.nodeId === 'c_polar');
  check(!!r2GraceRow && r2GraceRow.actionKind === 'rescue'
    && /虫洞|清剿/.test(r2GraceRow.actionHint || ''),
    'd5) 宽限期待战 miningView actionHint 同步', r2GraceRow && r2GraceRow.actionHint);

  // e) battleBusy 跳过 ⑥ 劫掠掷点（不改产出/倒计时，不消耗 raid rng、不生成会白丢的 garrisonBattles）
  let r2BusyCalls = 0;
  const r2BusyNoGarrison = clone(onlyPolarNormal);
  const r2BusyResult = MT.processMiningTurn(r2BusyNoGarrison, {
    turn: 1, colonyNodeId: null, hasOutpost: false, battleBusy: true,
    rng: () => { r2BusyCalls += 1; return 0; },
  });
  check(r2BusyResult.garrisonBattles.length === 0 && r2BusyResult.rescueBattles.length === 0
    && !r2BusyResult.events.some((e) => e.kind === 'raid_incoming')
    && r2BusyResult.mining.sites.c_polar.graceTurns === 0,
    'e1) battleBusy=true：rng=0 也不产生 raid_incoming / garrisonBattles / 宽限');
  check(r2BusyResult.mining.goods.frost_crystal > 0
    && r2BusyResult.events.some((e) => e.kind === 'produced') && r2BusyCalls === 1,
    'e2) battleBusy 只跳过 ⑥ 劫掠掷点：产矿 / 产出事件照旧，rng 只用于产出（不消耗 raid rng）',
    `calls=${r2BusyCalls}, goods=${r2BusyResult.mining.goods.frost_crystal}`);
  const r2BusyGarrison = clone(onlyPolarNormal);
  r2BusyGarrison.sites.c_polar.garrisonFleetId = 'fleet-g';
  const r2BusyGarrisonResult = MT.processMiningTurn(r2BusyGarrison, {
    turn: 1, colonyNodeId: null, hasOutpost: false, battleBusy: true, rng: () => 0,
  });
  check(r2BusyGarrisonResult.garrisonBattles.length === 0
    && !r2BusyGarrisonResult.events.some((e) => e.kind === 'raid_incoming')
    && r2BusyGarrisonResult.mining.goods.frost_crystal > 0,
    'e3) battleBusy=true + 有守军 + rng=0：不生成会白丢的 garrisonBattles，产出照旧');
  let r2ControlCalls = 0;
  const r2ControlRaid = MT.processMiningTurn(clone(onlyPolarNormal), {
    turn: 1, colonyNodeId: null, hasOutpost: false,
    rng: () => { r2ControlCalls += 1; return 0; },
  });
  check(r2ControlRaid.events.some((e) => e.kind === 'raid_incoming') && r2ControlCalls > r2BusyCalls,
    'e4) 对照：battleBusy 缺省 false → 同一 rng=0 会触发劫掠并额外消耗 raid rng',
    `controlCalls=${r2ControlCalls}`);

  // reducer 真的传 battleBusy=!!state.battle：已有 battle 时 rng=0 不掷劫掠、不写警报、产出照旧
  const r2ReducerBusyBase = mk();
  r2ReducerBusyBase.mining = {
    ...r2ReducerBusyBase.mining,
    sites: {
      ...r2ReducerBusyBase.mining.sites,
      c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed' },
    },
  };
  const r2ExistingBattle = { ...combat.battle };
  const r2ReducerBusyInput = { ...r2ReducerBusyBase, battle: r2ExistingBattle };
  Math.random = r2Rng(0);
  const r2ReducerBusyTick = D(r2ReducerBusyInput, { type: 'TICK_MINING' });
  Math.random = r2Backup;
  check(r2ReducerBusyTick.battle === r2ExistingBattle
    && r2ReducerBusyTick.mining.sites.c_polar.graceTurns === 0
    && !r2ReducerBusyTick.eventLog.some((e) => e.event === '矿区警报')
    && r2ReducerBusyTick.mining.goods.frost_crystal > 0,
    'e5) reducer TICK_MINING 传 battleBusy=!!state.battle：已有战斗时 rng=0 不产生劫掠/警报，产出照常');

  // ============ ⑬ 渲染模型 ============
  console.log('\n=== ⑬ 矿点区块渲染模型 ===');
  const miningViewMod = await import('@/lib/mining/miningView');
  const { miningOverview, miningEtaText, miningStockText } = miningViewMod;
  const viewState = {
    ...tick2,
    ships: [{ ...tick2.ships[0], galaxy: { ...(tick2.ships[0].galaxy || {}), colonizedNodeId: 'c_ocean', visitedNodes: ['c_ocean', 'c_polar'] } }],
  };
  const view = miningOverview(viewState);
  check(Array.isArray(view.rows), 'miningOverview 返回 rows');
  // ★ 视图层（2026-12 新规则）：矿点开战时「召回 / 弃占」按钮必须 disabled + 带原因（UI 只渲染）
  const battleViewRow = miningOverview(battleState).rows.find((r) => r.nodeId === 'c_polar');
  const battleRecall = battleViewRow && battleViewRow.secondary.find((s) => s.kind === 'recall');
  check(!!battleRecall && battleRecall.disabled === true && /开战/.test(battleRecall.reason || ''),
    '开战时「召回驻守舰队」按钮 disabled + 写明原因', JSON.stringify(battleRecall));
  const battleAbandon = battleViewRow && battleViewRow.secondary.find((s) => s.kind === 'abandon');
  check(!!battleAbandon && battleAbandon.disabled === true, '开战时「弃占」按钮同样禁用');
  const calmViewRow = miningOverview(garrisoned).rows.find((r) => r.nodeId === 'c_polar');
  const calmRecall = calmViewRow && calmViewRow.secondary.find((s) => s.kind === 'recall');
  check(!!calmRecall && calmRecall.disabled !== true, '对照：没在打 → 「召回」按钮可用');
  check(view.rows.length >= 1, '至少列出 1 个已探明矿点', String(view.rows.length));
  check(view.rows.every((r) => !!r.stateLabel && !!r.detailText), '每行都有状态与明细文案');
  check(view.totalText.includes('已占有'), 'totalText 带已占有数量', view.totalText);
  check(miningEtaText(3) === '还有 3 回合抵达', 'etaText 正常值', miningEtaText(3));
  check(miningEtaText(0) === '', 'etaText 0 → 空串（不渲染"还有 0 回合"）');
  check(/星产 \d+\/\d+/.test(miningStockText(viewState)), 'stockText 形如「星产 n/m」', miningStockText(viewState));
  check(miningViewMod.planetGoodTradeRows === undefined, '旧星产直销行模型 planetGoodTradeRows 已从 miningView 导出中删除（不再有行模型）');
  check(view.rows.every((r) => r.iconSrc === PG.getPlanetGoodIcon(r.goodId)), '矿点行的星产图标同源（getPlanetGoodIcon）');
  // H5：在途矿点的渲染模型里不出现「弃占」按钮（与 reducer 守卫同口径）
  const depRow = miningOverview({ ...mk(), mining: MT.startDeploy(mk().mining, 'c_polar', 'fl-1', 3) })
    .rows.find((r) => r.nodeId === 'c_polar');
  check(!!depRow && depRow.secondary.every((s) => s.kind !== 'abandon'), '在途矿点不显示「弃占」（H5）');

  // ============ ⑭ 下一回合预告（H2） ============
  console.log('\n=== ⑭ 下一回合预告接入 ===');
  const { getNextTurnHints } = await import('@/lib/turn/nextTurnHints');
  // 用**真实母舰**（SELECT_SHIP 造出来的），否则 getNextTurnHints 会缺 products/stocks 等字段
  const realBase = D(createInitialGameState(), { type: 'SELECT_SHIP', shipId: 1 });
  const hintState = (opts) => {
    const ship = realBase.ships[0];
    return {
      ...realBase,
      mining: opts.mining,
      ships: [{
        ...ship,
        colony: {
          ...(ship.colony || {}),
          phase: 'active',
          nodeId: 'c_ocean',
          planetType: 'ocean',
          buildings: [],
          leaders: [],
          leaderCap: 3,
          energy: 100,
          population: { total: 5, available: 5, cap: 20 },
          techState: { researched: [], currentResearch: null, currentProgress: 0, researchPoints: 0, researchSeed: 1, repeatableLevels: {} },
        },
        galaxy: { ...(ship.galaxy || {}), colonizedNodeId: 'c_ocean', visitedNodes: ['c_ocean', 'c_polar'] },
      }],
    };
  };
  const alertMining = {
    ...MT.createInitialMiningState(),
    sites: {
      ...MT.createInitialMiningState().sites,
      c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed', graceTurns: 2 },
    },
  };
  const hintsAlert = getNextTurnHints(hintState({ mining: alertMining }));
  check(hintsAlert.some((h) => h.id === 'mining_alert_frost_crystal'), '宽限期 → 预告里有矿点警报');
  check(hintsAlert.some((h) => h.severity === 'danger'), '矿点警报是 danger 级');

  const haltedMining = {
    ...MT.createInitialMiningState(),
    sites: { ...MT.createInitialMiningState().sites, c_polar: { ...MT.createEmptySite(), state: 'halted', source: 'claimed' } },
  };
  const hintsHalted = getNextTurnHints(hintState({ mining: haltedMining }));
  check(hintsHalted.some((h) => h.id === 'mining_halted_frost_crystal'), '停产（劫掠队仍在）→ 预告提示清剿');

  const redeployMining = {
    ...MT.createInitialMiningState(),
    sites: { ...MT.createInitialMiningState().sites, c_polar: { ...MT.createEmptySite(), state: 'halted', source: 'claimed', raidersCleared: true } },
  };
  const hintsRedeploy = getNextTurnHints(hintState({ mining: redeployMining }));
  check(hintsRedeploy.some((h) => h.id === 'mining_redeploy_frost_crystal'), '已清剿待重新部署 → 预告提示');

  const cappedMining = {
    ...PG.createEmptyPlanetGoods(),
    frost_crystal: PG.getPlanetGood('frost_crystal').stockCap,
  };
  const hintsCapped = getNextTurnHints(
    hintState({ mining: { ...MT.createInitialMiningState(), goods: cappedMining, sites: { ...MT.createInitialMiningState().sites, c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed' } } } }),
  );
  check(hintsCapped.some((h) => h.id === 'mining_capped_frost_crystal'), '仓满 → 预告提示');

  const quietMining = getNextTurnHints(hintState({ mining: MT.createInitialMiningState() }));
  check(!quietMining.some((h) => /^mining_/.test(h.id)), '没有矿点时不留噪音');

  // ============ ⑮ 接线静态断言（防"注释里写了、代码里没有"） ============
  console.log('\n=== ⑮ 接线静态断言（useTurn 真的派发 TICK_MINING） ===');
  const fs = require('fs');
  const pathMod = require('path');
  const ROOT2 = pathMod.resolve(__dirname, '..');
  const useTurnSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/useTurn.ts'), 'utf8');
  check(/dispatch\(\{\s*type:\s*'TICK_MINING'\s*\}\)/.test(useTurnSrc), 'useTurn 里有 `dispatch({ type: \'TICK_MINING\' })` 调用（不是只有注释）');
  check(/Extract<GameAction, \{ type: 'TICK_MINING' \}>/.test(useTurnSrc), "useTurn 的 dispatch 窄联合里列了 TICK_MINING（否则 tsc 会报 TS2322）");
  const reducerSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/gameReducer.ts'), 'utf8');
  for (const t of ['CLAIM_MINING', 'RECALL_MINING', 'ABANDON_MINING', 'START_MINING_RESCUE', 'TICK_MINING']) {
    check(new RegExp("case '" + t + "'").test(reducerSrc), 'reducer 处理 ' + t);
  }
  check(!/SELL_PLANET_GOODS/.test(reducerSrc), 'reducer 无 SELL_PLANET_GOODS case / 注释残留（星产直销已移除）');
  check(/battleBusy:\s*!!state\.battle/.test(reducerSrc),
    'reducer TICK_MINING 把 battleBusy: !!state.battle 传给 processMiningTurn（已有战斗同批不白丢劫掠）');
  // 每个新 action 都必须**真的有人派发**（AGENTS §九：别留死 action）
  const gameStateSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/useGameState.ts'), 'utf8');
  for (const t of ['CLAIM_MINING', 'RECALL_MINING', 'ABANDON_MINING', 'START_MINING_RESCUE']) {
    check(new RegExp("type: '" + t + "'").test(gameStateSrc), 'useGameState 派发 ' + t);
  }
  check(!/SELL_PLANET_GOODS|sellPlanetGoods/.test(gameStateSrc), 'useGameState 不再派发 / 引用 SELL_PLANET_GOODS（无死 action 包装）');
  // 机库总览挂了矿点区块；GameScreen 把动作透传下去
  const hangarSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/hangar/HangarTab.tsx'), 'utf8');
  check(/<MiningSection/.test(hangarSrc), '机库总览挂载 MiningSection');
  const screenSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/GameScreen.tsx'), 'utf8');
  check(/onClaimMining=\{onClaimMining\}/.test(screenSrc), 'GameScreen 把 onClaimMining 传给机库');

  // ============ ⑯ 舰队可用性（用户 2026-12-04 两条规则） ============
  console.log('\n=== ⑯ 舰队可用性（防守标签 / 一队只能守一处） ===');
  // ① 带防守标签的舰队不能占点
  const defendState = mk();
  defendState.fleets = [{ id: 'fl-d', name: '守家队', shipIds: ['i1'], defending: true }];
  check(MT.canUseFleetForMining(defendState, 'fl-d').ok === false, '带防守标签 → 不能派去开采');
  check(/防守标签/.test(MT.canUseFleetForMining(defendState, 'fl-d').reason || ''), '原因写明"防守标签"');
  const defendClaim = D(defendState, { type: 'CLAIM_MINING', nodeId: 'c_polar', fleetId: 'fl-d' });
  check(defendClaim.mining.sites.c_polar.state === 'unclaimed', '带防守标签的舰队 → 占点被拒（状态不变）');
  check(defendClaim.ships[0].gold === defendState.ships[0].gold, '被拒时不扣 15000');

  // ② 同一支舰队不能同时挂在两个矿点，也不能在途中被重复派出（占点在途 / 驻守 / 清剿在途 三种占用都算）
  const busyState = mk();
  busyState.mining = MT.startDeploy(busyState.mining, 'c_polar', 'fl-1', 3);
  check(MT.canUseFleetForMining(busyState, 'fl-1').ok === false, '已在占点在途 → 不能再派');
  const busyDeploySame = MT.canUseFleetForMining(busyState, 'fl-1', 'c_polar');
  check(busyDeploySame.ok === false, '占点在途 → allowNodeId 是同一矿点也不允许再次派出（旧的整槽跳过已修）');
  check(/前往.*矿点.*航路|抵达前/.test(busyDeploySame.reason || ''), '在途拒派原因写明正在前往矿点 / 抵达前不能派出', busyDeploySame.reason);
  check(MT.canUseFleetForMining(busyState, 'fl-1', 'c_ruin').ok === false, '在途舰队去别的矿点也不允许');
  const secondClaim = D(busyState, { type: 'CLAIM_MINING', nodeId: 'c_ruin', fleetId: 'fl-1' });
  check(secondClaim.mining.sites.c_ruin.state === 'unclaimed', '同一舰队占第二个矿点 → 被拒');
  check(secondClaim.ships[0].gold === busyState.ships[0].gold, '被拒时不扣钱');

  const busyRescueState = mk();
  busyRescueState.mining = {
    ...busyRescueState.mining,
    sites: {
      ...busyRescueState.mining.sites,
      c_polar: { ...MT.createEmptySite(), state: 'halted', source: 'claimed', rescueTurnsLeft: 1, rescueFleetId: 'fl-1' },
    },
  };
  const busyRescueSame = MT.canUseFleetForMining(busyRescueState, 'fl-1', 'c_polar');
  check(busyRescueSame.ok === false, '清剿在途 → 同一矿点也不允许再次派出（不能重新部署 / 再清剿）');
  check(/清剿|虫洞|紧急/.test(busyRescueSame.reason || ''), '清剿在途拒派原因写明虫洞 / 清剿中', busyRescueSame.reason);

  const garrisedState = mk();
  garrisedState.mining = {
    ...garrisedState.mining,
    sites: { ...garrisedState.mining.sites, c_ruin: { ...MT.createEmptySite(), state: 'normal', source: 'claimed', garrisonFleetId: 'fl-1' } },
  };
  check(MT.canUseFleetForMining(garrisedState, 'fl-1').ok === false, '已在别处驻守 → 不能再派');
  check(/一支舰队只能守一处/.test(MT.canUseFleetForMining(garrisedState, 'fl-1').reason || ''), '原因写明"只能守一处"');
  check(MT.canUseFleetForMining(garrisedState, 'fl-1', 'c_ruin').ok === true,
    '同一矿点自己的驻守舰队 → allowNodeId 例外仍放行（可去清剿自己）');
  check(MT.canUseFleetForMining(garrisedState, 'fl-1', 'c_polar').ok === false,
    '驻守舰队带别矿点的 allowNodeId → 仍拒绝（例外不放宽到别处）');

  // 守军自己出清剿：reducer 接受，并先释放 garrison 位（之后 findMiningAssignment 显示 rescue）
  const selfGarrisonState = mk();
  selfGarrisonState.mining = {
    ...selfGarrisonState.mining,
    sites: {
      ...selfGarrisonState.mining.sites,
      c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed', graceTurns: 2, garrisonFleetId: 'fl-1' },
    },
  };
  const selfRescueAction = D(selfGarrisonState, { type: 'START_MINING_RESCUE', nodeId: 'c_polar', fleetId: 'fl-1' });
  check(selfRescueAction.mining.sites.c_polar.rescueFleetId === 'fl-1'
    && selfRescueAction.mining.sites.c_polar.garrisonFleetId === null,
    'START_MINING_RESCUE 派本矿驻守舰队 → 先清 garrison、改记清剿在途');
  check(MT.findMiningAssignment(selfRescueAction, 'fl-1')?.kind === 'rescue',
    '本矿驻守舰队出清剿时占用类型变为 rescue');
  check((reducerSrc.match(/canUseFleetForMining\(state, action\.fleetId, action\.nodeId\)/g) || []).length === 2,
    'CLAIM_MINING / START_MINING_RESCUE 共用 canUseFleetForMining 且都传 allowNodeId');
  const viewSrcForFleetGate = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/mining/miningView.ts'), 'utf8');
  check(/canUseFleetForMining\(state, f\.id\)/.test(viewSrcForFleetGate),
    'miningOverview.fleets 读同一守卫（不带 allowNodeId：全局舰队池保持严格，不放宽在途）');
  const busyViewFleet = miningOverview(busyState).fleets.find((f) => f.id === 'fl-1');
  check(!!busyViewFleet && busyViewFleet.ok === false && /前往|航路|在途/.test(busyViewFleet.reason || ''),
    'miningOverview 对占点在途舰队仍下发 ok=false（视图与守卫同源）', busyViewFleet && busyViewFleet.reason);

  // ③ 出征中的舰队不能派
  const onExpState = mk();
  onExpState.expedition = { bossId: 'b1', fleetId: 'fl-1', turnsRemaining: 3, fleetName: '舰队 1' };
  check(MT.canUseFleetForMining(onExpState, 'fl-1').ok === false, '出征中的舰队 → 不能派去开采');

  // ④ 渲染模型把"可派 / 不可派 + 原因"下发（UI 不自己判）
  const viewFleetState = mk({ mining: MT.refreshColonySite(mk().mining, 'c_ocean') });
  viewFleetState.fleets = [
    { id: 'fl-ok', name: '开采队', shipIds: ['i1'], defending: false },
    { id: 'fl-def', name: '守家队', shipIds: ['i1'], defending: true },
  ];
  const viewFleets = miningOverview(viewFleetState).fleets;
  check(viewFleets.length === 2, 'miningOverview 下发 2 支舰队');
  check(viewFleets.find((f) => f.id === 'fl-ok').ok === true, '可派舰队 ok=true');
  const defOpt = viewFleets.find((f) => f.id === 'fl-def');
  check(defOpt.ok === false && !!defOpt.reason, '不可派舰队带中文原因', defOpt.reason);

  // ============ ⑰ 互斥反方向（G1：被开采占用的舰队不能出征 / 打防守标签 / 编成） ============
  console.log('\n=== ⑰ 互斥反方向（G1） ===');
  const { canStartExpedition } = await import('@/lib/battle/expedition');
  const { canToggleDefending, canDeleteFleet, canRenameFleet, canAddShip, canRemoveShip, fleetRows } =
    await import('@/lib/battle/hangar');

  // 用真实状态（有殖民地 + 已探明老巢 e06=b1），保证 canStartExpedition 的前置检查都过得去
  const g1Base = mk();
  g1Base.ships = [{
    ...g1Base.ships[0],
    galaxy: { ...(g1Base.ships[0].galaxy || {}), visitedNodes: ['c_ocean', 'c_polar', 'c_ruin', 'e06'] },
  }];
  const withSite = (site) => ({
    ...g1Base,
    mining: { ...g1Base.mining, sites: { ...g1Base.mining.sites, ...site } },
  });
  const garrisonSite = { ...MT.createEmptySite(), state: 'normal', source: 'claimed', garrisonFleetId: 'fl-1' };
  const deploySite = { ...MT.createEmptySite(), state: 'deploying', source: 'claimed', deployTurnsLeft: 3, deployFleetId: 'fl-1' };
  const rescueSite = { ...MT.createEmptySite(), state: 'halted', source: 'claimed', rescueTurnsLeft: 1, rescueFleetId: 'fl-1' };
  const gGarrison = withSite({ c_ruin: garrisonSite });
  const gDeploy = withSite({ c_ruin: deploySite });
  const gRescue = withSite({ c_ruin: rescueSite });

  // 判据本身（唯一真值 = mining.findMiningAssignment）
  check(MT.findMiningAssignment(gGarrison, 'fl-1')?.kind === 'garrison', 'findMiningAssignment 认出驻守');
  check(MT.findMiningAssignment(gDeploy, 'fl-1')?.kind === 'deploy', 'findMiningAssignment 认出占点在途');
  check(MT.findMiningAssignment(gRescue, 'fl-1')?.kind === 'rescue', 'findMiningAssignment 认出清剿在途');
  check(MT.findMiningAssignment(g1Base, 'fl-1') === null, '没有被开采占用 → null');
  check(!!MT.miningAssignmentReason(MT.findMiningAssignment(gGarrison, 'fl-1')), '占用原因非空');

  // ① 出征（canStartExpedition + reducer 守卫两条路）
  const expGarrison = canStartExpedition(gGarrison, 'b1', 'fl-1');
  check(expGarrison.ok === false, '驻守矿点的舰队 → 不能出征');
  check(/驻守|召回/.test(expGarrison.reason || ''), '出征被拒的原因写明驻守 / 召回', expGarrison.reason);
  check(canStartExpedition(gDeploy, 'b1', 'fl-1').ok === false, '占点在途的舰队 → 不能出征');
  check(canStartExpedition(gRescue, 'b1', 'fl-1').ok === false, '清剿在途的舰队 → 不能出征');
  check(canStartExpedition(g1Base, 'b1', 'fl-1').ok === true, '对照：没被占用的舰队 → 可以出征',
    JSON.stringify(canStartExpedition(g1Base, 'b1', 'fl-1')));
  const startExp = D(gGarrison, { type: 'START_EXPEDITION', bossId: 'b1', fleetId: 'fl-1', turns: 5 });
  check(startExp.expedition === null, 'START_EXPEDITION 被 reducer 守卫拒绝（不会偷偷出发）');

  // ② 防守标签（CAN 与 reducer 两条路）
  check(canToggleDefending(gGarrison, 'fl-1').ok === false, '驻守矿点的舰队 → 不能打防守标签');
  check(/驻守/.test(canToggleDefending(gGarrison, 'fl-1').reason || ''), '打标签被拒的原因写明驻守');
  const toggled = D(gGarrison, { type: 'TOGGLE_FLEET_DEFENDING', fleetId: 'fl-1' });
  check(toggled.fleets[0].defending === false, 'TOGGLE_FLEET_DEFENDING 被 reducer 守卫拒绝');
  check(canToggleDefending(g1Base, 'fl-1').ok === true, '对照：没被占用的舰队 → 可以打标签');

  // ③ 编成 / 改名 / 删除
  check(canAddShip(gGarrison, 'fl-1', 'i1').ok === false, '驻守矿点的舰队 → 不能编入战舰');
  check(canRemoveShip(gGarrison, 'fl-1', 'i1').ok === false, '驻守矿点的舰队 → 不能卸下战舰');
  check(canDeleteFleet(gGarrison, 'fl-1').ok === false, '驻守矿点的舰队 → 不能删除');
  check(canRenameFleet(gGarrison, 'fl-1').ok === false, '驻守矿点的舰队 → 不能改名');
  const deleted = D(gGarrison, { type: 'DELETE_BATTLE_FLEET', fleetId: 'fl-1' });
  check(deleted.fleets.length === 1, 'DELETE_BATTLE_FLEET 被 reducer 守卫拒绝（舰队还在）');

  // ④ 渲染模型：canEdit=false + 原因（UI 直接渲染，不许自己拼）
  const rowsG1 = fleetRows(gGarrison);
  check(rowsG1.length === 1 && rowsG1[0].canEdit === false, 'FleetRow.canEdit = false（开采中）');
  check(!!rowsG1[0].canEditReason, 'FleetRow.canEditReason 非空', rowsG1[0].canEditReason);
  check(rowsG1[0].onMining === true, 'FleetRow.onMining = true');
  const rowsFree = fleetRows(g1Base);
  check(rowsFree[0].canEdit === true && rowsFree[0].canEditReason === '' && rowsFree[0].onMining === false,
    '对照：没被占用的舰队 → canEdit 仍为 true、无原因');

  // ⑤ 静态断言：判定只有一份（战斗侧读 mining 侧的函数，不许自己扫 mining.sites）
  const expSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/battle/expedition.ts'), 'utf8');
  check(/findMiningAssignment/.test(expSrc), 'canStartExpedition 读 mining.findMiningAssignment');
  const hangarSrc2 = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/battle/hangar.ts'), 'utf8');
  check(/findMiningAssignment/.test(hangarSrc2), 'hangar 的 canEdit / canToggleDefending 读同一个判定');
  check(/findMiningAssignment\(state, fleetId\)/.test(reducerSrc), 'reducer 的 START_EXPEDITION 也读同一个判定');

  // ============ ⑱ 资源收支星产行（L2 / H1）+ 星产计入总资产（L3 / §12.7 S1） ============
  console.log('\n=== ⑱ 资源收支星产行 + 总资产 ===');
  const { miningIncomeView } = await import('@/lib/mining/miningView');
  const { getShipTotalAssets } = await import('@/lib/game/assets');

  // 殖民地 c_ocean（潮髓 3~5，殖民地 +1 → 4~6）+ 占有的 c_polar（寒晶 2~4）
  const incomeState = {
    ...mk(),
    mining: {
      ...mk().mining,
      sites: {
        ...mk().mining.sites,
        c_ocean: { ...MT.createEmptySite(), state: 'normal', source: 'colony' },
        c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed' },
      },
    },
  };
  const inc = miningIncomeView(incomeState);
  check(inc.show === true, '有在产矿点 → 显示星产产出行');
  check(inc.min === 4 + 2 && inc.max === 6 + 4, '区间 = 潮髓(4~6) + 寒晶(2~4)', `${inc.min}~${inc.max}`);
  check(/6~10 \/ 回合/.test(inc.rangeText), 'rangeText = 合计区间「6~10 / 回合」', inc.rangeText);
  check(/潮髓/.test(inc.detailText) && /寒晶/.test(inc.detailText), '明细写出每种星产', inc.detailText);
  check(miningIncomeView(mk()).show === false, '没有在产矿点 → 不显示该行');

  const frostCap = PG.getPlanetGood('frost_crystal').stockCap;
  const tideCap = PG.getPlanetGood('tide_marrow').stockCap;
  const incCap = miningIncomeView({
    ...incomeState,
    mining: { ...incomeState.mining, goods: { ...PG.createEmptyPlanetGoods(), frost_crystal: frostCap } },
  });
  check(incCap.cappedSites === 1 && incCap.min === 4, '仓满矿点不计入产出区间', `${incCap.min}~${incCap.max}`);
  check(/仓满暂停/.test(incCap.detailText), '明细标出仓满暂停', incCap.detailText);
  const incAllCap = miningIncomeView({
    ...incomeState,
    mining: {
      ...incomeState.mining,
      goods: { ...PG.createEmptyPlanetGoods(), frost_crystal: frostCap, tide_marrow: tideCap },
    },
  });
  check(/全部仓满暂停/.test(incAllCap.rangeText), '全部仓满 → 区间文案写「全部仓满暂停」', incAllCap.rangeText);

  // 总资产：星产按 basePrice 计入（§12.7 S1 用户裁定「算」）
  const assetShip = { ...realBase.ships[0], gold: 1000, loans: [], stockHoldings: {}, materials: {}, products: [] };
  const assetsNoGoods = getShipTotalAssets(assetShip, [], [], []);
  const assetsWithGoods = getShipTotalAssets(assetShip, [], [], [], { frost_crystal: 3, ruin_core: 2 });
  check(assetsNoGoods === 1000, '没有星产 → 总资产 = 金币');
  check(assetsWithGoods === 1000 + PG.getPlanetGood('frost_crystal').basePrice * 3 + PG.getPlanetGood('ruin_core').basePrice * 2,
    '星产按 basePrice 计入总资产', String(assetsWithGoods));
  check(getShipTotalAssets(assetShip, [], [], [], {}) === assetsNoGoods, '缺省星产参数不影响旧口径');

  // 接线静态断言：结算与总览都必须把 mining.goods 传进去（否则"算"等于没算）
  check(/processShipTurn\([^)]*prev\.mining\.goods/.test(useTurnSrc), 'useTurn 把 mining.goods 传给 processShipTurn（股息同口径）');
  check(/getShipTotalAssets\([^)]*gameState\.mining\.goods/.test(gameStateSrc), 'useGameState 的总资产含星产');

  // ============ ⑲ M2：10 座建筑 B35~B44 + 10 个科技 T37~T46 + 每回合吃料 + 效果 ============
  console.log('\n=== ⑲ M2 建筑与科技 ===');
  const SB = await import('@/lib/colony/starBuildings');
  const BD = await import('@/data/colony/buildings');
  const TH = await import('@/data/colony/techs');
  const SY = await import('@/lib/battle/shipyard');
  const EN = await import('@/lib/battle/engine');
  const MR = await import('@/lib/battle/miningRaid');
  const TP = await import('@/lib/turn/tradePrice');
  const { BATTLE_CARD_IDS } = await import('@/data/battle/cards');

  // ---- 数据：建筑 / 科技 / 消耗表 ----
  const starIds = PG.PLANET_GOODS.map((g) => g.buildingId);
  check(starIds.every((id) => !!BD.getBuildingDef(id)), '10 座星产建筑都已落数据', starIds.filter((id) => !BD.getBuildingDef(id)).join(','));
  check(BD.FULL_BUILDINGS.filter((b) => /^B(3[5-9]|4[0-4])$/.test(b.id)).length === 10, 'B35~B44 连续 10 座');
  const starDefs = PG.PLANET_GOODS.map((g) => BD.getBuildingDef(g.buildingId));
  check(starDefs.every((d) => d.category === 'functional'), '全部落在「功能」分组（不新增分组）');
  check(starDefs.every((d) => d.maxCount === 1), '每座 maxCount = 1');
  check(starDefs.every((d) => d.minPop >= 1 && d.minPop <= 4 && d.maxPop >= d.minPop), '入驻 1~4 人');
  check(starDefs.every((d) => (d.powerConsumption || 0) >= 4 && (d.powerConsumption || 0) <= 12), '耗电 4~12');
  check(starDefs.every((d) => d.buildTurns >= 3 && d.buildTurns <= 5), '工期 3~5 回合');
  check(starDefs.every((d) => d.costGold >= 40000 && d.costGold <= 60000), '金币 40k~60k');
  check(starDefs.every((d) => (d.costAlloy || 0) >= 200 && (d.costAlloy || 0) <= 400), '合金 200~400');
  check(starDefs.every((d) => !!d.costGoods && Object.keys(d.costGoods).length === 1), '每座都带星产造价（costGoods）');
  check(PG.PLANET_GOODS.every((g) => {
    const d = BD.getBuildingDef(g.buildingId);
    return d && d.requiresTech === g.techId && !!d.costGoods[g.id];
  }), '建筑 ↔ 星产 ↔ 科技 一一对应（requiresTech / costGoods 都指对）');
  check(starDefs.every((d) => BD.getBuildingEffect(d) !== '功能建筑'), '建筑效果文案已登记（不是「功能建筑」占位）');

  check(TH.ALL_TECHS.filter((t) => /^T(3[7-9]|4[0-6])$/.test(t.id)).length === 10, 'T37~T46 连续 10 个科技');
  check(PG.PLANET_GOODS.every((g) => {
    const t = TH.getTechById(g.techId);
    return t && t.unlocksBuilding === g.buildingId && !!t.costGoods && !!t.costGoods[g.id];
  }), '科技 ↔ 建筑 ↔ 星产 一一对应（unlocksBuilding / costGoods 都指对）');
  check(TH.getTechById('T46').prerequisites.join(',') === 'T37,T43', 'T46 前置 = T37 + T43（最深）');
  check(TH.getTechById('T43').prerequisites.join(',') === 'T4,T41', 'T43 前置 = T4 + T41');
  const techDescBad = TH.ALL_TECHS.filter((t) => /^T(3[7-9]|4[0-6])$/.test(t.id) && !/^".*"$/.test(t.description));
  check(techDescBad.length === 0, '星产科技描述只保留引号台词', techDescBad.map((t) => t.id).join(','));

  // 每回合消耗 = 产出区间下位中位数（§15.2 表逐格一致）
  const upkeepTable = Object.fromEntries(SB.STAR_BUILDINGS.map((b) => [b.defId, b.perTurn]));
  const upkeepExpected = { B35: 3, B36: 4, B37: 4, B38: 2, B39: 2, B40: 5, B41: 3, B42: 4, B43: 2, B44: 1 };
  check(Object.keys(upkeepExpected).every((k) => upkeepTable[k] === upkeepExpected[k]),
    '每回合消耗 = §15.2 定稿表', JSON.stringify(upkeepTable));

  // ---- 效果生效闸门（建成 + 入驻 + 本回合供料） ----
  const col = (buildings, over = {}) => ({ ...mk().ships[0].colony, planetType: null, buildings, ...over });
  const inst = (defId, assignedPop = 10, extra = {}) => ({ defId, uid: 'u-' + defId, assignedPop, buildProgress: 9, active: true, ...extra });
  check(SB.isStarBuildingActive(col([inst('B38')]), 'B38') === true, 'B38 建成 + 入驻 + 未停摆 → 生效');
  check(SB.isStarBuildingActive(col([inst('B38', 0)]), 'B38') === false, '没入驻 → 不生效');
  check(SB.isStarBuildingActive(col([inst('B38', 10, { starved: true })]), 'B38') === false, '停摆（starved）→ 不生效');
  check(SB.isStarBuildingActive(col([]), 'B38') === false, '没建成 → 不生效');
  check(SB.isStarBuildingActive(undefined, 'B38') === false, '没有殖民地 → 不生效（不抛错）');

  // ---- B38：船坞同时建造 +1（三处读取统一到一个函数） ----
  const mkWithColony = (buildings) => {
    const base = mk();
    return { ...base, ships: [{ ...base.ships[0], colony: col(buildings) }] };
  };
  check(SY.maxConcurrentBuilds(mkWithColony([])) === 2, '没有 B38 → 同时建造 2');
  check(SY.maxConcurrentBuilds(mkWithColony([inst('B38')])) === 3, 'B38 生效 → 同时建造 3');
  check(SY.maxConcurrentBuilds(mkWithColony([inst('B38', 10, { starved: true })])) === 2, 'B38 停摆 → 回到 2');
  check(SY.queueView(mkWithColony([inst('B38')])).maxConcurrent === 3, 'queueView 的下限与函数同源（面板显示 3 格）');
  const waitingQueue = BATTLE_CARD_IDS.slice(0, 4).map((cardId) => ({
    cardId, active: false, turnsLeft: SY.buildTurns(cardId), cost: { gold: 0, alloy: 0, materials: {} },
  }));
  const adv2 = SY.advanceQueue(waitingQueue, 1, true, SY.maxConcurrentBuilds(mkWithColony([])));
  const adv3 = SY.advanceQueue(waitingQueue, 1, true, SY.maxConcurrentBuilds(mkWithColony([inst('B38')])));
  check(adv2.queue.filter((q) => q.active).length === 2, '补位：上限 2 时只开工 2 艘');
  check(adv3.queue.filter((q) => q.active).length === 3, '补位：B38 生效时开工 3 艘（不会"显示 3 格实际 2 格"）');

  // ---- B39：建筑 / 造船成本 −10%；B40：建筑工期 −1 ----
  const baseCost = (await import('@/lib/colony/costs')).getBuildingCostProfile;
  const b37 = BD.getBuildingDef('B37');
  const costPlain = baseCost(b37, col([]));
  const costB39 = baseCost(b37, col([inst('B39')]));
  check(costPlain.gold === b37.costGold, '无 B39 → 造价 = 基础价', String(costPlain.gold));
  check(costB39.gold === Math.ceil(b37.costGold * 0.9), 'B39 生效 → 金币造价 −10%', String(costB39.gold));
  check(costB39.alloy === Math.ceil((b37.costAlloy || 0) * 0.9), 'B39 生效 → 合金造价 −10%');
  check(baseCost(b37, col([inst('B39', 10, { starved: true })])).gold === b37.costGold, 'B39 停摆 → 造价回到原价');
  check(costPlain.turns === b37.buildTurns, '无 B40 → 工期 = 基础', String(costPlain.turns));
  check(baseCost(b37, col([inst('B40')])).turns === Math.max(1, b37.buildTurns - 1), 'B40 生效 → 工期 −1（最低 1）');
  check((await import('@/lib/colony/costs')).getBuildingTurns(b37, col([inst('B40')])) === Math.max(1, b37.buildTurns - 1),
    'colonyTurn 的建造进度读同一个工期口径（costs.getBuildingTurns）');
  const cheaperShip = SY.buildCost(BATTLE_CARD_IDS[0], col([inst('B39')]));
  check(cheaperShip.gold < SY.buildCost(BATTLE_CARD_IDS[0], col([])).gold, 'B39 也作用于造船成本');

  // ---- B35：跃迁减免链；B36：特产卖出 +10%；B42 / B44：星产产出与上限 ----
  const { getTravelReduction } = await import('@/lib/galaxy/travel');
  const travelShip = (buildings) => ({ ...realBase.ships[0], colony: col(buildings) });
  const reducePlain = getTravelReduction(travelShip([]));
  check(getTravelReduction(travelShip([inst('B35')])) === reducePlain + 1, 'B35 生效 → 跃迁减免 +1');
  check(getTravelReduction(travelShip([inst('B35', 10, { starved: true })])) === reducePlain, 'B35 停摆 → 减免消失');
  const sellPlain = TP.getSpecialtySellRevenue(10, 1000, 1, [], [], col([]));
  check(TP.getSpecialtySellRevenue(10, 1000, 1, [], [], col([inst('B36')])) === Math.round(sellPlain * 1.1),
    'B36 生效 → 特产卖出 +10%');
  check(TP.getSpecialtySellRevenue(10, 1000, 1, [], [], col([inst('B36', 10, { starved: true })])) === sellPlain,
    'B36 停摆 → 无加成');
  check(SB.starOutputBonusOf(col([inst('B42')])) === 1, 'B42 生效 → 星产产出 +1');
  check(SB.starOutputBonusOf(col([inst('B42', 10, { starved: true })])) === 0, 'B42 停摆 → 无加成');
  check(SB.hasOutpostOf(col([inst('B44')])) === true, 'B44 生效 → 星产库存上限 +20');
  check(SB.hasOutpostOf(col([inst('B44', 10, { starved: true })])) === false, 'B44 停摆 → 上限加成消失');

  // ---- B37：食物 +30%；B43：电力 −20%（来源拆解里也要落字段） ----
  const { computeColonyEconomy, computeColonyPower } = await import('@/lib/colony/economy');
  const foodColony = (buildings) => col([inst('B3', 2), ...buildings]);
  const foodPlain = computeColonyEconomy(foodColony([]), { relics: [], permaBonuses: [] }).food;
  const foodStar = computeColonyEconomy(foodColony([inst('B37')]), { relics: [], permaBonuses: [] });
  check(foodStar.food > foodPlain, 'B37 生效 → 食物产出提高', `${foodPlain} → ${foodStar.food}`);
  check(foodStar.buildings.some((e) => e.starPct === 0.3), '来源拆解里落了 starPct（明细查得到）');
  // 对照必须用**另一种同样耗电 4 的建筑**做基线（B43 自己也要吃 4 电），否则会误读成"耗电变高"
  const powerColony = (buildings) => col([inst('B29', 1), inst('B1'), inst('B25', 1), ...buildings]);
  const powerPlain = computeColonyPower(powerColony([inst('B2')]), { relics: [], permaBonuses: [] });
  const powerStar = computeColonyPower(powerColony([inst('B43')]), { relics: [], permaBonuses: [] });
  check(powerStar.starUsePct === 0.2, 'B43 生效 → starUsePct = 0.2');
  check(powerPlain.use === 12 && powerStar.use === 10, 'B43 生效 → 同样 4 电的建筑，实际耗电 12 → 10',
    `${powerPlain.use} → ${powerStar.use}`);
  check(computeColonyPower(powerColony([inst('B43', 10, { starved: true })]), { relics: [], permaBonuses: [] }).starUsePct === 0,
    'B43 停摆 → 无折扣');

  // ---- 每回合吃料：processMiningTurn（先扣星产 → 再算效果） ----
  const upkeepCtx = (goods, wasStarved = false) => ({
    turn: 1, colonyNodeId: null, hasOutpost: false, rng: () => 0.99,
    starBuildings: [{ defId: 'B44', defName: '前哨指挥所', goodId: 'ruin_core', goodName: '遗构核', perTurn: 1, wasStarved }],
    mining: { ...MT.createInitialMiningState(), goods: { ...PG.createEmptyPlanetGoods(), ruin_core: goods } },
  });
  const upOk = MT.processMiningTurn(upkeepCtx(5).mining, upkeepCtx(5));
  check(upOk.mining.goods.ruin_core === 4, '供料到位 → 扣 1（5 → 4）', String(upOk.mining.goods.ruin_core));
  check(upOk.starBuildingFed.B44 === true, 'starBuildingFed.B44 = true');
  check(!upOk.events.some((e) => /停摆/.test(e.text)), '没停摆时不刷事件');
  const upBad = MT.processMiningTurn(upkeepCtx(0).mining, upkeepCtx(0));
  check(upBad.mining.goods.ruin_core === 0, '不足 → 不扣');
  check(upBad.starBuildingFed.B44 === false, '不足 → starBuildingFed.B44 = false');
  check(upBad.events.some((e) => e.kind === 'star_halted'), '刚停摆 → 写一条事件');
  const upResume = MT.processMiningTurn(upkeepCtx(3).mining, upkeepCtx(3, true));
  check(upResume.events.some((e) => e.kind === 'star_resumed'), '补上料 → 写「恢复运转」事件');
  // B42 的产出加成落在 processMiningTurn 的产出分支
  const onlyPolar2 = { goods: PG.createEmptyPlanetGoods(), sites: { ...MT.createInitialMiningState().sites, c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed' } } };
  const withBonus = MT.processMiningTurn(onlyPolar2, { turn: 1, colonyNodeId: null, hasOutpost: false, outputBonus: 1, rng: () => 0.99 });
  check(withBonus.mining.goods.frost_crystal === MT.processMiningTurn(onlyPolar2, { turn: 1, colonyNodeId: null, hasOutpost: false, rng: () => 0.99 }).mining.goods.frost_crystal + 1,
    'outputBonus=1 → 每矿点 +1 产出');

  // ---- reducer：TICK_MINING 把供料结果写回 BuildingInstance.starved ----
  const withColonyBuildings = (buildings, goods) => {
    const base = mk();
    return {
      ...base,
      ships: [{ ...base.ships[0], colony: col(buildings) }],
      mining: { ...base.mining, goods: { ...PG.createEmptyPlanetGoods(), ...goods } },
    };
  };
  const tickStarved = D(withColonyBuildings([inst('B44', 4)], { ruin_core: 0 }), { type: 'TICK_MINING' });
  check(tickStarved.ships[0].colony.buildings[0].starved === true, 'TICK_MINING：缺料 → 写 starved=true');
  check(tickStarved.eventLog.some((e) => e.event === '星产建筑停摆'), 'TICK_MINING 写「星产建筑停摆」事件');
  const tickFed = D(withColonyBuildings([inst('B44', 4)], { ruin_core: 5 }), { type: 'TICK_MINING' });
  check(tickFed.ships[0].colony.buildings[0].starved === false, 'TICK_MINING：供料到位 → 写 starved=false');
  check(tickFed.mining.goods.ruin_core <= 5, 'TICK_MINING：真的扣了星产', String(tickFed.mining.goods.ruin_core));

  // ---- 科技 / 建造的星产成本校验（纯函数唯一真值） ----
  const goodsNow = { ...PG.createEmptyPlanetGoods(), ruin_core: 8 };
  check(MT.firstMissingGoods(goodsNow, { ruin_core: 10 }) !== null, 'firstMissingGoods：不足 → 给中文原因');
  check(/遗构核/.test(MT.firstMissingGoods(goodsNow, { ruin_core: 10 }) || ''), '原因写明缺哪种星产');
  check(MT.firstMissingGoods(goodsNow, { ruin_core: 8 }) === null, 'firstMissingGoods：刚好够 → null');
  check(MT.firstMissingGoods(goodsNow, undefined) === null, '没有 costGoods 的老科技/老建筑 → null');
  check(MT.payGoods(goodsNow, { ruin_core: 8 }).ruin_core === 0, 'payGoods 扣星产');
  check(goodsNow.ruin_core === 8, 'payGoods 不改入参');
  check(MT.formatGoodsCost({ ruin_core: 10 }) === '遗构核×10', 'formatGoodsCost 文案', MT.formatGoodsCost({ ruin_core: 10 }));

  // ---- B41：本体血量 +5（建场参数，战斗内不追溯） ----
  check(SB.playerBodyHp(25, col([])) === 25, '没有 B41 → 本体 25');
  check(SB.playerBodyHp(25, col([inst('B41')])) === 30, 'B41 生效 → 本体 30');
  check(SB.playerBodyHp(25, col([inst('B41', 10, { starved: true })])) === 25, 'B41 停摆 → 回到 25');
  check(EN.createBattle({ seed: 1, bossId: 'raid', playerFirst: true }).player.body === 25, 'createBattle 缺省本体 25');
  check(EN.createBattle({ seed: 1, bossId: 'raid', playerFirst: true, bodyHp: 30 }).player.body === 30, 'createBattle 接受 bodyHp 覆盖');

  // ---- G2/G3：采矿劫掠队 = 掠夺队的 60% + 名字 ----
  const raidBase = EN.createBattle({ seed: 7, bossId: 'raid', playerFirst: true });
  const miningRaid = MR.asMiningRaidBattle(raidBase);
  check(miningRaid.boss.bodyMax === Math.ceil(raidBase.boss.bodyMax * 0.6), '采矿劫掠队本体 = 掠夺队的 60%',
    `${raidBase.boss.bodyMax} → ${miningRaid.boss.bodyMax}`);
  check(miningRaid.boss.pool.length === Math.ceil(raidBase.boss.pool.length * 0.6), '采矿劫掠队卡池 = 掠夺队的 60%',
    `${raidBase.boss.pool.length} → ${miningRaid.boss.pool.length}`);
  check(miningRaid.enemyNameOverride === MT.MINING_RAID_ENEMY_NAME, '显示名 = 采矿劫掠队', String(miningRaid.enemyNameOverride));
  check(raidBase.enemyNameOverride === undefined, '原掠夺队不受影响（不改入参）');
  const rndBackup3 = Math.random;
  Math.random = () => 0;
  const miningBattleState = withColonyBuildings([], {});
  miningBattleState.mining = {
    ...miningBattleState.mining,
    sites: { ...miningBattleState.mining.sites, c_polar: { ...MT.createEmptySite(), state: 'normal', source: 'claimed', garrisonFleetId: 'fl-1' } },
  };
  const tickMiningBattle = D(miningBattleState, { type: 'TICK_MINING' });
  Math.random = rndBackup3;
  check(tickMiningBattle.battle && tickMiningBattle.battle.enemyNameOverride === MT.MINING_RAID_ENEMY_NAME,
    'TICK_MINING 建的矿区战带「采矿劫掠队」名字');
  check(tickMiningBattle.battle && tickMiningBattle.battle.boss.bodyMax === 12,
    'TICK_MINING 建的矿区战本体 12（20 × 60%）', String(tickMiningBattle.battle && tickMiningBattle.battle.boss.bodyMax));

  // ---- L4（阶段5B2 改写）：星产现金直销已移除，旧卖价 helper 也一并删除 ----
  check(TP.getPlanetGoodSellUnitPrice === undefined && TP.getPlanetGoodSellRevenue === undefined,
    'tradePrice 的星产卖出单价 / 收益 helper 已随直销入口删除（不再保留第二份卖价口径）');

  // ---- 静态断言：效果都有人读（"数据里有 + UI 显示了 ≠ 规则生效"） ----
  const costSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/colony/costs.ts'), 'utf8');
  check(/isStarBuildingActive/.test(costSrc), 'costs.ts 读 B39/B40 的生效闸门');
  const econSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/colony/economy.ts'), 'utf8');
  check(/isStarBuildingActive/.test(econSrc) && /starPct/.test(econSrc), 'economy.ts 读 B37/B43 并落 starPct');
  const travelSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/galaxy/travel.ts'), 'utf8');
  check(/isStarBuildingActive/.test(travelSrc), 'travel.ts 读 B35');
  const tradeSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/turn/tradePrice.ts'), 'utf8');
  check(/isStarBuildingActive/.test(tradeSrc), 'tradePrice.ts 读 B36');
  const yardSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/battle/shipyard.ts'), 'utf8');
  check(/isStarBuildingActive/.test(yardSrc) && /maxConcurrentBuilds/.test(yardSrc), 'shipyard.ts 读 B38（maxConcurrentBuilds）');
  check(!/MAX_CONCURRENT_BUILDS\s*-\s*activeBuildCount/.test(yardSrc), 'shipyard 不再直接用常量算空闲位（读函数）');
  check(/playerBodyHp/.test(reducerSrc) && /asMiningRaidBattle/.test(reducerSrc), 'reducer 传 bodyHp 且矿区战走采矿劫掠队');
  const useTurnSrc2 = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/useTurn.ts'), 'utf8');
  check(/maxConcurrentBuilds\((?:afterColony|afterStar)\)/.test(useTurnSrc2), 'useTurn 把 maxConcurrentBuilds 传给 advanceQueue');
  const panelSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/colony/ColonyPanel.tsx'), 'utf8');
  check(/starUpkeepView/.test(panelSrc) && /costGoods/.test(panelSrc), '殖民地面板显示星产消耗 / 可维持回合');
  const tradePanelSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/TradePanel.tsx'), 'utf8');
  const starExportSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/starTech/StarExportPanel.tsx'), 'utf8');
  check(/star-export/.test(tradePanelSrc) && /label: '星工出口'/.test(tradePanelSrc) && /<StarExportPanel\b/.test(tradePanelSrc)
    && /onSellStarProduct/.test(tradePanelSrc) && /starSellState/.test(tradePanelSrc),
    '贸易面板新增「星工出口」子页（StarExportPanel + onSellStarProduct + starSellState），旧「星产」分组已删除');
  check(!/planetGoodRows|onSellPlanetGoods|getPlanetGoodSellRevenue|StarGoodIcon|PlanetGoodId|PlanetGoodTradeRow/.test(tradePanelSrc),
    'TradePanel 不再有星产直销的行模型 / 回调 / 图标 / 旧卖价 helper 引用');
  const miningViewSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/lib/mining/miningView.ts'), 'utf8');
  check(!/planetGoodTradeRows|PlanetGoodTradeRow|getPlanetGoodSellUnitPrice|getPlanetGoodSellRevenue|SELL_PLANET_GOODS/.test(miningViewSrc),
    'miningView 已移除星产直销行模型与旧卖价 import / 注释（只保留矿点视图）');
  check(/tradeHereBlock/.test(starExportSrc) && /getStarProductSellGate/.test(starExportSrc)
    && /getStarProductSellUnitPrice/.test(starExportSrc) && /getStarProductSellRevenue/.test(starExportSrc),
    '星工出口面板走 lib/starTech/sell.ts 的同一套门禁 / 单价 / 到账纯函数（含 tradeHereBlock 位置提示）');
  const gameScreenSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/GameScreen.tsx'), 'utf8');
  check(/setMiningFocusTick/.test(gameScreenSrc), '资源行「星产」可点击跳转（L5）');
  check(/starSellState: gameState/.test(gameScreenSrc) && /onSellStarProduct/.test(gameScreenSrc)
    && !/planetGoodRows|planetGoodTradeRows|onSellPlanetGoods|PlanetGoodTradeRow/.test(gameScreenSrc)
    && !/import type \{ PlanetGoodId \}/.test(gameScreenSrc),
    'GameScreen 已移除星产直销 props / 行模型，改为透传 starSellState + onSellStarProduct');
  const appSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/App.tsx'), 'utf8');
  check(/onSellStarProduct=\{sellStarProduct\}/.test(appSrc) && !/sellPlanetGoods|onSellPlanetGoods/.test(appSrc),
    'App 已把 sellStarProduct 接到 onSellStarProduct，旧 sellPlanetGoods 已删除');
  const gameTypesSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/types/game.ts'), 'utf8');
  check(!/SELL_PLANET_GOODS/.test(gameTypesSrc), 'GameAction 联合不再包含 SELL_PLANET_GOODS');
  // 卖出出口唯一 = 贸易面板；机库不做贩卖（用户 2026-12-04 裁定）+ 与特产同一条前置守卫
  const miningSectionSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/hangar/MiningSection.tsx'), 'utf8');
  check(!/onSell/.test(miningSectionSrc) && !/卖出（/.test(miningSectionSrc), '机库矿点区块不再有贩卖功能');
  const hangarSrc3 = fs.readFileSync(pathMod.join(ROOT2, 'src/components/hangar/HangarTab.tsx'), 'utf8');
  check(!/onSellPlanetGoods/.test(hangarSrc3), '机库不再透传卖星产动作');
  check(!/onSellPlanetGoods/.test(gameScreenSrc) && !/onSellPlanetGoods/.test(tradePanelSrc), 'GameScreen / TradePanel 均无 onSellPlanetGoods 透传');
  check(!/tradeHereBlock/.test(reducerSrc), 'reducer 不再有星产直销的 tradeHereBlock 守卫分支');
  const useTradeSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/useTrade.ts'), 'utf8');
  check(/tradeHereBlock/.test(useTradeSrc) && /tradeHereBlock/.test(starExportSrc), '特产买卖与星工出口共用同一条贸易前置守卫（access.tradeHereBlock）');
  check(!/getPlanetGoodSellUnitPrice|getPlanetGoodSellRevenue/.test(tradeSrc), 'tradePrice 已删除星产卖出专属 helper（无第二份卖价口径）');
  // 舰队徽章：在途 ≠ 已开采（用户误以为"开采中 = 已到达"）
  check(rowsFree[0].miningLabel === '' && rowsG1[0].miningLabel === '驻守矿点', 'FleetRow.miningLabel：没占用=空串 / 驻守=驻守矿点');
  const deployLabelState = fleetRows(gDeploy)[0];
  check(deployLabelState.miningLabel === '前往矿点', '占点在途徽章 = 「前往矿点」（不是"开采中"）');
  const rescueLabelState = fleetRows(gRescue)[0];
  check(rescueLabelState.miningLabel === '清剿中', '清剿在途徽章 = 「清剿中」');
  // ---- L6 美术落位（2026-12-08：30 张原图 → WebP 并按规格缩放） ----
  const l6StarIds = ['frost_crystal', 'tide_marrow', 'spore_fiber', 'sand_crystal', 'salt_core', 'vita_essence', 'magnet_stone', 'lumen_algae', 'tundra_mat', 'ruin_core'];
  check(l6StarIds.every((id) => fs.existsSync(pathMod.join(ROOT2, 'public', 'planet-goods', id + '.webp'))), '10 张星产图标已落位（webp）');
  const l6BuildIds = ['B35', 'B36', 'B37', 'B38', 'B39', 'B40', 'B41', 'B42', 'B43', 'B44'];
  check(l6BuildIds.every((id) => fs.existsSync(pathMod.join(ROOT2, 'public', 'buildings', id + '.webp'))), '10 张星产建筑图已落位（webp）');
  check(l6BuildIds.every((id) => fs.existsSync(pathMod.join(ROOT2, 'public', 'buildings', 'thumbs', id + '.webp'))), '10 张星产建筑缩略图已生成（160×160）');
  const l6TechIds = ['T37', 'T38', 'T39', 'T40', 'T41', 'T42', 'T43', 'T44', 'T45', 'T46'];
  check(l6TechIds.every((id) => fs.existsSync(pathMod.join(ROOT2, 'public', 'techs', id + '.webp'))), '10 张星产科技图标已落位（webp）');
  check(/getPlanetGoodIcon/.test(fs.readFileSync(pathMod.join(ROOT2, 'src/data/planetGoods.ts'), 'utf8')), '星产图标路径唯一出口 = getPlanetGoodIcon');
  const starIconSrcFile = fs.readFileSync(pathMod.join(ROOT2, 'src/components/StarGoodIcon.tsx'), 'utf8');
  check(/onError/.test(starIconSrcFile) && /slice\(0, 1\)/.test(starIconSrcFile), '星产图标缺图时保留色块+首字（不整块隐藏，H8）');
  check(/StarGoodIcon/.test(miningSectionSrc) && /r\.iconSrc/.test(miningSectionSrc), '矿点行渲染星产图标');
  check(!/StarGoodIcon/.test(tradePanelSrc), '贸易面板不再渲染星产图标行（StarGoodIcon 只在矿点行使用）');

  // ============ 汇总 ============
  console.log('\n=== 星产与开采（M1-A / M1-B / M1-C）验收结果 ===');
  if (fails.length === 0) {
    console.log('  全部通过 ✓');
  } else {
    console.log('  失败 ' + fails.length + ' 条：');
    fails.forEach((f) => console.log('   · ' + f));
    process.exitCode = 1;
  }
})();
