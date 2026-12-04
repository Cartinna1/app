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
     ⑧ 清剿：宽限内赢 = 直接恢复；停产期赢 = 仍停产（需重新部署）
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
  console.log('\n=== ⑧ 清剿（两段） ===');
  const haltedSite = g2.mining;
  check(MT.canStartRescue(haltedSite, 'c_polar', 3).ok === true, '停产且有劫掠队 → 可以清剿');
  const rescuing = MT.startRescue(haltedSite, 'c_polar', 'fleet-r', 3);
  check(rescuing.sites.c_polar.rescueTurnsLeft === MT.MINING_RESCUE_TURNS, '虫洞固定 1 回合');
  check(rescuing.sites.c_polar.rescueCooldownUntil === 3 + MT.MINING_RESCUE_COOLDOWN, '虫洞冷却 10 回合');
  check(MT.canStartRescue(rescuing, 'c_polar', 4).ok === false, '冷却期内拒绝再次清剿');
  const rescueTick = MT.processMiningTurn(rescuing, { turn: 4, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(rescueTick.rescueBattles.length === 1 && rescueTick.rescueBattles[0].fleetId === 'fleet-r', '抵达 → 需要开清剿战');
  const wonHalted = MT.resolveRescue(rescueTick.mining, 'c_polar', true);
  check(wonHalted.sites.c_polar.state === 'halted', '停产期打赢 → **仍停产**');
  check(wonHalted.sites.c_polar.raidersCleared === true, '但劫掠队已清剿');
  check(MT.needsRedeploy(wonHalted.sites.c_polar) === true, 'needsRedeploy = true');
  check(MT.canStartRescue(wonHalted, 'c_polar', 20).ok === false, '已清剿 → 拒绝再清剿（给出重新部署原因）');
  // 停产且**未清剿** → 不能直接重新部署；停产但**已清剿** → 可以（重新部署就是恢复途径）
  check(MT.canStartDeploy(g2.mining, 'c_polar', null).ok === false, '停产未清剿前不能直接重新部署');
  check(MT.canStartDeploy(wonHalted, 'c_polar', null).ok === true, '停产但已清剿 → 允许重新部署');

  // 宽限内清剿 → 直接恢复
  let alert = clone(onlyPolarNormal);
  alert.sites.c_polar.graceTurns = 2;
  const wonAlert = MT.resolveRescue(alert, 'c_polar', true);
  check(wonAlert.sites.c_polar.state === 'normal' && wonAlert.sites.c_polar.graceTurns === 0, '宽限内打赢 → 直接恢复 normal');

  // 重新部署 → 抵达 → 恢复产出
  const redeployed = MT.startDeploy(wonHalted, 'c_polar', 'fleet-2', 1);
  const redeployArrive = MT.processMiningTurn(redeployed, { turn: 21, colonyNodeId: null, hasOutpost: false, rng: noRaid });
  check(redeployArrive.mining.sites.c_polar.state === 'normal', '重新部署抵达 → 恢复正常');
  check(redeployArrive.mining.sites.c_polar.raidersCleared === false, '恢复后清剿标记复位');

  // 打输 → 维持停产
  const lostRescue = MT.resolveRescue(rescueTick.mining, 'c_polar', false);
  check(lostRescue.sites.c_polar.state === 'halted' && lostRescue.sites.c_polar.raidersCleared === false, '清剿打输 → 仍停产');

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
  console.log('\n=== ⑩ 存档（v10） ===');
  check(SV.SAVE_VERSION === 10, 'SAVE_VERSION = 10', String(SV.SAVE_VERSION));
  const gs = createInitialGameState();
  check(!!gs.mining, 'createInitialGameState 带 mining');
  const saved = SV.buildSaveData(gs);
  check(!!saved.mining, 'buildSaveData 写入 mining');
  check(saved.saveVersion === 10, '存档版本写入 10');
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
  check((tick2.mining.goods.frost_crystal || 0) > 0, 'TICK_MINING 会产星产');
  check(tick2.eventLog.some((e) => e.event === '矿点抵达'), '写「矿点抵达」事件');

  // 召回
  const garrisoned = {
    ...tick2,
    mining: { ...tick2.mining, sites: { ...tick2.mining.sites, c_polar: { ...tick2.mining.sites.c_polar, garrisonFleetId: 'fl-1' } } },
  };
  const recalled = D(garrisoned, { type: 'RECALL_MINING', nodeId: 'c_polar' });
  check(recalled.mining.sites.c_polar.garrisonFleetId === null, 'RECALL_MINING 清掉驻守舰队');
  check(recalled.mining.sites.c_polar.state === 'normal', '召回后矿点仍正常（继续产）');

  // 弃占
  const abandoned = D(recalled, { type: 'ABANDON_MINING', nodeId: 'c_polar' });
  check(abandoned.mining.sites.c_polar.state === 'unclaimed', 'ABANDON_MINING → 未占有');
  check(abandoned.mining.goods.frost_crystal > 0, '弃占不动库存');
  const colonyClaimed = { ...mk(), mining: MT.refreshColonySite(mk().mining, 'c_ocean') };
  const colonyAbandon = D(colonyClaimed, { type: 'ABANDON_MINING', nodeId: 'c_ocean' });
  check(colonyAbandon.mining.sites.c_ocean.source === 'colony' && colonyAbandon.mining.sites.c_ocean.state === 'normal',
    '殖民地矿点不能弃占（source 仍为 colony、仍产）');

  // 卖星产：数量与上限同源、超量只卖持有的
  const withGoods = {
    ...mk(),
    mining: { ...MT.createInitialMiningState(), goods: { ...PG.createEmptyPlanetGoods(), frost_crystal: 5 } },
  };
  const sold3 = D(withGoods, { type: 'SELL_PLANET_GOODS', goodId: 'frost_crystal', quantity: 3 });
  check(sold3.mining.goods.frost_crystal === 2, '卖 3 → 剩 2（同源于 goods）', String(sold3.mining.goods.frost_crystal));
  check(sold3.ships[0].gold === withGoods.ships[0].gold + PG.getPlanetGood('frost_crystal').basePrice * 3, '卖价 = basePrice × 数量');
  const oversell = D(withGoods, { type: 'SELL_PLANET_GOODS', goodId: 'frost_crystal', quantity: 99 });
  check(oversell.mining.goods.frost_crystal === 0, '超量卖出 → 只卖掉持有的 5');
  const sellZero = D(withGoods, { type: 'SELL_PLANET_GOODS', goodId: 'ruin_core', quantity: 3 });
  check(sellZero.mining.goods.ruin_core === 0 && sellZero.ships[0].gold === withGoods.ships[0].gold, '没有库存 → 卖不动');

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
  check(endedGarrison.eventLog[0].event === '矿区战斗胜利', '写「矿区战斗胜利」事件');
  check(endedGarrison.raid.immuneTurns === 0, '**没有**给殖民地掠夺 20 回合免疫（关键：没被当成掠夺战）');

  // 打输守军防守战 → 进宽限（2 回合），且不是"直接停产"
  const loseBattle = { ...combat.battle, winner: 'enemy', player: { ...combat.battle.player, lost: [] } };
  const endedLose = D({ ...combat, battle: loseBattle }, { type: 'END_BATTLE' });
  check(endedLose.mining.sites.c_polar.graceTurns === MT.MINING_GRACE_TURNS, '守军防守战打输 → 宽限 2 回合', String(endedLose.mining.sites.c_polar.graceTurns));
  check(endedLose.eventLog[0].event === '矿区战斗失利', '写「矿区战斗失利」事件');

  // 虫洞清剿战：停产期打赢 → 仍停产 + raidersCleared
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
  check(rescueState.eventLog[0].event === '紧急虫洞跃迁', '写虫洞事件');
  const rndBackup2 = Math.random;
  Math.random = () => 0.99; // 不触发新的劫掠
  const rescueTick2 = D(rescueState, { type: 'TICK_MINING' });
  Math.random = rndBackup2;
  check(!!rescueTick2.battle, '虫洞抵达 → 建清剿战');
  check(rescueTick2.miningBattleKind === 'rescue', 'miningBattleKind = rescue');
  const winRescue = { ...rescueTick2.battle, winner: 'player', player: { ...rescueTick2.battle.player, lost: [] } };
  const endedRescue = D({ ...rescueTick2, battle: winRescue }, { type: 'END_BATTLE' });
  check(endedRescue.mining.sites.c_polar.state === 'halted', '停产期清剿打赢 → **仍停产**');
  check(endedRescue.mining.sites.c_polar.raidersCleared === true, '但劫掠队已清剿（等重新部署）');
  check(/仍需重新部署/.test(endedRescue.eventLog[0].detail), '事件文案点明「仍需重新部署」', endedRescue.eventLog[0].detail);

  // ============ ⑬ 渲染模型 ============
  console.log('\n=== ⑬ 矿点区块渲染模型 ===');
  const { miningOverview, miningEtaText, miningStockText, planetGoodTradeRows } = await import('@/lib/mining/miningView');
  const viewState = {
    ...tick2,
    ships: [{ ...tick2.ships[0], galaxy: { ...(tick2.ships[0].galaxy || {}), colonizedNodeId: 'c_ocean', visitedNodes: ['c_ocean', 'c_polar'] } }],
  };
  const view = miningOverview(viewState);
  check(Array.isArray(view.rows), 'miningOverview 返回 rows');
  check(view.rows.length >= 1, '至少列出 1 个已探明矿点', String(view.rows.length));
  check(view.rows.every((r) => !!r.stateLabel && !!r.detailText), '每行都有状态与明细文案');
  check(view.totalText.includes('已占有'), 'totalText 带已占有数量', view.totalText);
  check(miningEtaText(3) === '还有 3 回合抵达', 'etaText 正常值', miningEtaText(3));
  check(miningEtaText(0) === '', 'etaText 0 → 空串（不渲染"还有 0 回合"）');
  check(/星产 \d+\/\d+/.test(miningStockText(viewState)), 'stockText 形如「星产 n/m」', miningStockText(viewState));
  const tradeRows = planetGoodTradeRows(withGoods);
  check(tradeRows.length === 1 && tradeRows[0].sellable === 5 && tradeRows[0].amount === 5, 'tradeRows 的 amount / sellable 都等于仓库数量');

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
  for (const t of ['CLAIM_MINING', 'RECALL_MINING', 'ABANDON_MINING', 'START_MINING_RESCUE', 'TICK_MINING', 'SELL_PLANET_GOODS']) {
    check(new RegExp("case '" + t + "'").test(reducerSrc), 'reducer 处理 ' + t);
  }
  // 每个新 action 都必须**真的有人派发**（AGENTS §九：别留死 action）
  const gameStateSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/hooks/useGameState.ts'), 'utf8');
  for (const t of ['CLAIM_MINING', 'RECALL_MINING', 'ABANDON_MINING', 'START_MINING_RESCUE', 'SELL_PLANET_GOODS']) {
    check(new RegExp("type: '" + t + "'").test(gameStateSrc), 'useGameState 派发 ' + t);
  }
  // 机库总览挂了矿点区块；GameScreen 把动作透传下去
  const hangarSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/hangar/HangarTab.tsx'), 'utf8');
  check(/<MiningSection/.test(hangarSrc), '机库总览挂载 MiningSection');
  const screenSrc = fs.readFileSync(pathMod.join(ROOT2, 'src/components/GameScreen.tsx'), 'utf8');
  check(/onClaimMining=\{onClaimMining\}/.test(screenSrc), 'GameScreen 把 onClaimMining 传给机库');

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
