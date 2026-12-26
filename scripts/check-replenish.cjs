'use strict';
/* ============================================================================
   舰队战损补充（存档 v11）验收
   用法：node --import ./scripts/register-ts.mjs scripts/check-replenish.cjs
   覆盖（与任务书逐条对应）：
     ① 拒绝：开战 / 出征在途 / 占点在途 / 清剿在途（+ 无战损 / 无船坞 / 满编）
     ② 精确归队：两队都有 h4，出征队损失 1 艘 → **只从出征队扣**（旧实现会扣第一支队）
     ③ 掠夺多队归队：Σ 各队 lostShips == 损失总数，且每型守恒、只落到真有该型的舰队
     ④ 尽力补：资源不足 / 缴获卡 / 未解锁 → 部分入队 + skipped 原因；全部跳过 → ok:false
     ⑤ 补单 FIFO：队列顺序 == lostShips 顺序（reducer 的 REPLENISH_FLEET 全链路）
     ⑥ 完工四情形投递（立即 / travel / hold→到货 / 退卡库）+ tick 到货/转待命/舰队已删
     ⑦ 拆坞作废 → 退料 + 清单回到 lostShips；CANCEL_BUILD 同理
     ⑧ 手动 ADD_SHIP_TO_FLEET 同型 → lostShips 减 1
     ⑨ 存档 v11 往返 + v10 旧档兜底（lostShips / reinforcements 为空数组）
     ⑩ 源码级：useTurn 里真的 dispatch TICK_REINFORCEMENTS；两个新 action 都有人派发
     ⑪ 补给提示：补单队列（建造中/排队/矿点运输）计入 fleetReplenishNote（不再 lostShips 清空就无提示）
   ============================================================================ */
const fails = [];
const fs = require('fs');
const path = require('path');
const check = (ok, label, detail) => {
  if (ok) console.log('  ✓ ' + label);
  else { fails.push(label + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + label + (detail ? '  → ' + detail : '')); }
};
const J = (v) => JSON.stringify(v);
const eq = (a, b) => J(a) === J(b);
const ROOT = path.resolve(__dirname, '..');

(async () => {
  const { gameReducer, createInitialGameState } = await import('@/hooks/gameReducer');
  const { buildSaveData, stateFromSave, migrateSave, SAVE_VERSION } = await import('@/lib/save');
  const R = await import('@/lib/battle/replenish');
  const SY = await import('@/lib/battle/shipyard');
  const MT = await import('@/lib/mining/miningTurn');
  const G = await import('@/lib/galaxy/graph');
  const ACCESS = await import('@/lib/galaxy/access');
  const { getBuildingDef } = await import('@/data/colony/buildings');
  const D = (st, action) => gameReducer(st, action);
  const ALL_TECH = ['T28', 'T29', 'T30', 'T31', 'T32', 'T33', 'T34', 'T35', 'T36',
    'T37', 'T38', 'T39', 'T40', 'T41', 'T42', 'T43', 'T44', 'T45', 'T46'];

  /** 有殖民地 + 船坞（1~3 级）+ 科技 + 资源充足的状态（与 check-battle-shipyard 的 docked 同形） */
  const docked = (level, opts) => {
    const o = opts || {};
    const staffByLevel = o.staffByLevel || {};
    const buildings = [];
    let assigned = 0;
    for (let i = 1; i <= level; i++) {
      const defId = 'B3' + (i + 1);
      const def = getBuildingDef(defId);
      const assignedPop = staffByLevel[i] !== undefined ? staffByLevel[i] : def.minPop;
      assigned += assignedPop;
      buildings.push({ defId, uid: 'u' + i, assignedPop, buildProgress: 9, active: true });
    }
    return {
      ...createInitialGameState(),
      phase: 'playing',
      turn: 5,
      ships: [{
        id: 1,
        gold: o.gold !== undefined ? o.gold : 9999999,
        alloy: o.alloy !== undefined ? o.alloy : 999999,
        food: 9999,
        stardust: 9999,
        materials: o.materials || { silicon: 99999, quantum: 99999, dark_matter: 99999, carbon: 99999 },
        relics: [],
        galaxy: { permaBonuses: [] },
        colony: {
          phase: 'active',
          planetType: 'terran',
          buildings,
          population: { total: Math.max(assigned, 1), available: 0, cap: 20 },
          leaders: [],
          leaderCap: 3,
          energy: 100,
          techState: {
            researched: o.techs || ALL_TECH.slice(),
            currentResearch: null,
            currentProgress: 0,
            researchPoints: 0,
            researchSeed: 1,
            repeatableLevels: {},
          },
        },
      }],
    };
  };

  /**
   * 建舰队（按 spec 顺序）：`[{ name, ships, defending?, lostShips? }]`。
   * ⚠ 卡库必须先给足份数（ADD_SHIP_TO_FLEET 的守卫查卡库份数）。
   * `defending` / `lostShips` 直接写：测试夹具不需要走"打标签"的交互路径。
   */
  const buildFleets = (base, spec) => {
    let st = base;
    for (const s of spec) {
      st = D(st, { type: 'CREATE_BATTLE_FLEET', name: s.name });
      const id = st.fleets[st.fleets.length - 1].id;
      for (const cardId of s.ships) st = D(st, { type: 'ADD_SHIP_TO_FLEET', fleetId: id, shipId: cardId });
    }
    const fleets = st.fleets.map((f, i) => ({
      ...f,
      defending: !!(spec[i] && spec[i].defending),
      lostShips: (spec[i] && spec[i].lostShips ? spec[i].lostShips : []).slice(),
    }));
    return { ...st, fleets };
  };

  const fleetIdOf = (st, name) => st.fleets.find((f) => f.name === name).id;
  /** 给战斗"钉死"损失（END_BATTLE 的输入是 battle.player.lost；这里只改这一份，不改 prev） */
  const withLoss = (st, lost, winner) => ({
    ...st,
    battle: { ...st.battle, over: true, winner, player: { ...st.battle.player, lost: lost.slice() } },
  });
  const siteWith = (nodeId, patch) => ({
    ...MT.createEmptySite(),
    state: 'normal',
    source: 'claimed',
    ...patch,
  });

  // ==========================================================================
  // [1] 拒绝（ok:false + 中文原因）
  // ==========================================================================
  console.log('\n[1] 拒绝：开战 / 出征在途 / 占点在途 / 清剿在途');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const fid = fleetIdOf(base, '甲队');

    const noLoss = R.replenishPlan({ ...base, fleets: base.fleets.map((f) => ({ ...f, lostShips: [] })) }, fid);
    check(!noLoss.ok && /没有战损/.test(noLoss.reason), '①-0 无战损 → 拒绝', noLoss.ok ? 'ok' : noLoss.reason);

    const fighting = R.replenishPlan({
      ...base,
      battle: { fleetContributions: [{ fleetId: fid, cardIds: ['h1'] }] },
    }, fid);
    check(!fighting.ok && /正在开战/.test(fighting.reason) && fighting.reason.length > 0, '①-1 正在开战 → 拒绝且原因非空', fighting.ok ? 'ok' : fighting.reason);

    const onExpedition = R.replenishPlan({
      ...base,
      expedition: { bossId: 'b1', fleetId: fid, turnsRemaining: 3 },
    }, fid);
    check(!onExpedition.ok && /出征航路/.test(onExpedition.reason) && onExpedition.reason.length > 0, '①-2 出征跃迁中 → 拒绝', onExpedition.ok ? 'ok' : onExpedition.reason);

    const deploying = R.replenishPlan({
      ...base,
      mining: {
        ...base.mining,
        sites: { ...base.mining.sites, c_polar: siteWith('c_polar', { state: 'deploying', deployFleetId: fid, deployTurnsLeft: 2 }) },
      },
    }, fid);
    check(!deploying.ok && /前往矿点/.test(deploying.reason) && deploying.reason.length > 0, '①-3 占点在途 → 拒绝', deploying.ok ? 'ok' : deploying.reason);

    const rescuing = R.replenishPlan({
      ...base,
      mining: {
        ...base.mining,
        sites: { ...base.mining.sites, c_polar: siteWith('c_polar', { rescueFleetId: fid, rescueTurnsLeft: 1 }) },
      },
    }, fid);
    check(!rescuing.ok && /清剿航路/.test(rescuing.reason) && rescuing.reason.length > 0, '①-4 清剿在途 → 拒绝', rescuing.ok ? 'ok' : rescuing.reason);

    const noDockBase = buildFleets(docked(0), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const noDockPlan = R.replenishPlan(noDockBase, fleetIdOf(noDockBase, '甲队'));
    check(!noDockPlan.ok && /船坞|殖民地/.test(noDockPlan.reason), '①-5 没船坞 → 拒绝（复用 lockGate 的原因）', noDockPlan.ok ? 'ok' : noDockPlan.reason);
  }

  // ==========================================================================
  // [2] 精确归队（旧实现会扣错队）
  // ==========================================================================
  console.log('\n[2] 精确归队：两队都有 h4，出征队损失 1 艘只扣出征队');
  {
    const base = { ...docked(3), cardLibrary: ['h4', 'h4', 'h4'] };
    // ⚠ 顺序：乙队（含 h4）在前、出征的甲队在后 —— 旧实现"找第一支含该 id 的舰队"会扣到乙队
    const st = buildFleets(base, [
      { name: '乙队', ships: ['h4'] },
      { name: '甲队', ships: ['h4', 'h4'] },
    ]);
    const yi = fleetIdOf(st, '乙队');
    const jia = fleetIdOf(st, '甲队');
    let s = D(st, { type: 'START_EXPEDITION', bossId: 'b1', fleetId: jia, turns: 0 });
    s = D(s, { type: 'START_BATTLE', bossId: 'b1', fleet: s.fleets.find((f) => f.id === jia).shipIds.slice(), kind: 'expedition', seed: 20261209 });
    check(eq(s.battle.fleetContributions, [{ fleetId: jia, cardIds: ['h4', 'h4'] }]),
      '②-0 战斗记下了归属（出征队 = 甲队）', J(s.battle && s.battle.fleetContributions));
    s = withLoss(s, ['h4'], 'boss');
    s = D(s, { type: 'END_BATTLE' });
    const jiaAfter = s.fleets.find((f) => f.id === jia);
    const yiAfter = s.fleets.find((f) => f.id === yi);
    check(eq(jiaAfter.lostShips, ['h4']), '②-1 出征队 lostShips = [h4]', J(jiaAfter.lostShips));
    check(eq(yiAfter.lostShips, []), '②-2 **乙队 lostShips 仍为空（旧实现会在这里扣错）**', J(yiAfter.lostShips));
    check(yiAfter.shipIds.includes('h4') && yiAfter.shipIds.length === 1, '②-3 乙队的 h4 原样保留', J(yiAfter.shipIds));
    check(jiaAfter.shipIds.length === 1 && s.cardLibrary.length === 2, '②-4 出征队少 1 艘、卡库少 1 份',
      J({ jia: jiaAfter.shipIds.length, lib: s.cardLibrary.length }));
  }

  // ==========================================================================
  // [3] 掠夺多队归队（最大余数法分摊）
  // ==========================================================================
  console.log('\n[3] 掠夺多队归队：Σ lostShips == 损失总数、每型守恒');
  {
    const base = { ...docked(3), cardLibrary: ['h4', 'h4', 'h4', 'h4', 'h4', 'c1'] };
    const st0 = buildFleets(base, [
      { name: '乙队', ships: ['h4', 'h4', 'h4'], defending: true },
      { name: '甲队', ships: ['h4', 'h4'], defending: true },
      { name: '丙队', ships: ['c1'], defending: true },
    ]);
    const yi = fleetIdOf(st0, '乙队');
    const jia = fleetIdOf(st0, '甲队');
    const bing = fleetIdOf(st0, '丙队');
    const st = {
      ...st0,
      raid: { inTurns: null, arrivedTurns: 3, immuneTurns: 0, raiders: 1, arrived: true },
    };
    let s = D(st, { type: 'START_RAID_BATTLE' });
    check(!!s.battle, '③-0 掠夺战已建场');
    check(eq(s.battle.fleetContributions, [
      { fleetId: yi, cardIds: ['h4', 'h4', 'h4'] },
      { fleetId: jia, cardIds: ['h4', 'h4'] },
      { fleetId: bing, cardIds: ['c1'] },
    ]), '③-1 归属按「舰队顺序 → 队内顺序」拆开', J(s.battle && s.battle.fleetContributions));
    s = withLoss(s, ['h4', 'h4'], 'boss');
    s = D(s, { type: 'END_BATTLE' });
    const after = (id) => s.fleets.find((f) => f.id === id);
    const sum = s.fleets.reduce((n, f) => n + (f.lostShips || []).length, 0);
    check(sum === 2, '③-2 Σ 各队 lostShips == 损失总数（2）', String(sum));
    check(eq(after(bing).lostShips, []), '③-3 没有 h4 的丙队不会被分摊到 h4（只落到真有该型的舰队）', J(after(bing).lostShips));
    const h4Lost = s.fleets.reduce((n, f) => n + (f.lostShips || []).filter((x) => x === 'h4').length, 0);
    check(h4Lost === 2, '③-4 每型守恒：h4 共损失 2 份', String(h4Lost));
    check(eq([after(yi).lostShips, after(jia).lostShips], [['h4'], ['h4']]),
      '③-5 最大余数法：3:2 贡献、损失 2 → 1:1', J([after(yi).lostShips, after(jia).lostShips]));
    const h4Left = s.fleets.reduce((n, f) => n + f.shipIds.filter((x) => x === 'h4').length, 0);
    check(h4Left === 3 && s.cardLibrary.filter((x) => x === 'h4').length === 3, '③-6 舰队与卡库各少 2 份 h4', J({ h4Left, lib: s.cardLibrary.filter((x) => x === 'h4').length }));
  }

  // ==========================================================================
  // [4] 尽力补（部分入队 / 全部跳过 / 资源不足 / 未解锁 / 满编）
  // ==========================================================================
  console.log('\n[4] 尽力补：能补的补、补不了的给原因');
  {
    // 只研了 T28（蓝图解析），没研 T29（精锐改装）→ 橙卡 h7 未解锁
    const base = buildFleets(docked(3, { techs: ['T28'] }), [
      { name: '甲队', ships: ['h1'], lostShips: ['h1', 'r1', 'h7'] },
    ]);
    const fid = fleetIdOf(base, '甲队');
    const plan = R.replenishPlan(base, fid);
    check(plan.ok, '④-1 至少有一张能补 → ok:true（尽力补，不整单拒绝）', plan.ok ? 'ok' : plan.reason);
    if (plan.ok) {
      check(eq(plan.enqueue, ['h1']), '④-2 只把能造且买得起的 h1 入队', J(plan.enqueue));
      check(plan.skipped.length === 2, '④-3 另外两张进 skipped', String(plan.skipped.length));
      check(/缴获/.test(plan.skipped.find((x) => x.cardId === 'r1').reason), '④-4 缴获的敌方战舰 → 「这是缴获的敌方战舰，无法建造」', plan.skipped.find((x) => x.cardId === 'r1').reason);
      check(/更高等级船坞|科技/.test(plan.skipped.find((x) => x.cardId === 'h7').reason), '④-5 未解锁 → 「需要更高等级船坞或相应科技」', plan.skipped.find((x) => x.cardId === 'h7').reason);
      check(plan.cost.gold === SY.buildCost('h1').gold && plan.cost.alloy === SY.buildCost('h1').alloy, '④-6 cost = 已入队那几张的造价之和', J(plan.cost));
    }

    const allSkipped = buildFleets(docked(3), [{ name: '甲队', ships: [], lostShips: ['r1'] }]);
    const p2 = R.replenishPlan(allSkipped, fleetIdOf(allSkipped, '甲队'));
    check(!p2.ok && /缴获/.test(p2.reason), '④-7 全部被跳过 → ok:false 且说明首条跳过原因', p2.ok ? 'ok' : p2.reason);

    // 资源只够造 1 艘白卡（h1 = 1600 金币 + 16 合金 + 4 硅片）
    const poor = buildFleets(docked(3, { gold: 1600, alloy: 16, materials: { silicon: 4 } }), [
      { name: '甲队', ships: ['h1'], lostShips: ['h1', 'h1'] },
    ]);
    const p3 = R.replenishPlan(poor, fleetIdOf(poor, '甲队'));
    check(p3.ok && p3.enqueue.length === 1 && p3.skipped.length === 1 && /不足/.test(p3.skipped[0].reason),
      '④-8 资源不足 → 只补得起 1 艘，第 2 艘 skipped 且原因含「不足」',
      p3.ok ? J({ enqueue: p3.enqueue, skipped: p3.skipped }) : p3.reason);

    const locked = buildFleets(docked(1), [{ name: '甲队', ships: ['h3'], lostShips: ['h3'] }]);
    const p4 = R.replenishPlan(locked, fleetIdOf(locked, '甲队'));
    check(!p4.ok && /更高等级船坞/.test(p4.reason), '④-9 船坞等级不够 → 未解锁原因', p4.ok ? 'ok' : p4.reason);

    const noStaff = buildFleets(docked(1, { staffByLevel: { 1: 0 } }), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const p5 = R.replenishPlan(noStaff, fleetIdOf(noStaff, '甲队'));
    check(!p5.ok && /入驻/.test(p5.reason), '④-10 船坞没入驻 → 复用 dockStaffGate 的原因', p5.ok ? 'ok' : p5.reason);

    const bigLib = [];
    for (let i = 0; i < 30; i++) bigLib.push('c1');
    const full = buildFleets({ ...docked(3), cardLibrary: bigLib }, [
      { name: '甲队', ships: bigLib.slice(), lostShips: ['h1'] },
    ]);
    const p6 = R.replenishPlan(full, fleetIdOf(full, '甲队'));
    check(!p6.ok && /满编/.test(p6.reason), '④-11 编制满 → 「这支队满编了，先拆一艘再补」', p6.ok ? 'ok' : p6.reason);
  }

  // ==========================================================================
  // [5] FIFO 顺序 + REPLENISH_FLEET 全链路（扣费 / 入队 / lostShips / 事件）
  // ==========================================================================
  console.log('\n[5] 补单 FIFO == lostShips 顺序；REPLENISH_FLEET 扣费与入队');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['c1'], lostShips: ['c2', 'h1', 'c3'] }]);
    const fid = fleetIdOf(base, '甲队');
    const plan = R.replenishPlan(base, fid);
    check(plan.ok && eq(plan.enqueue, ['c2', 'h1', 'c3']), '⑤-1 预检按 lostShips 原序入队', plan.ok ? J(plan.enqueue) : plan.reason);

    const beforeGold = base.ships[0].gold;
    const expectedGold = SY.buildCost('c2').gold + SY.buildCost('h1').gold + SY.buildCost('c3').gold;
    const s = D(base, { type: 'REPLENISH_FLEET', fleetId: fid });
    check(s.buildQueue.length === 3, '⑤-2 三艘都进造船队列', String(s.buildQueue.length));
    check(eq(s.buildQueue.map((it) => it.cardId), ['c2', 'h1', 'c3']), '⑤-3 队列顺序 == lostShips 顺序（FIFO）', J(s.buildQueue.map((it) => it.cardId)));
    check(s.buildQueue.every((it) => it.replenishFor === fid), '⑤-4 每一项都打了 replenishFor（补单标记）', J(s.buildQueue.map((it) => it.replenishFor)));
    check(s.buildQueue[0].active === true && s.buildQueue[1].active === true && s.buildQueue[2].active === false,
      '⑤-5 同时建造位 2 个：前两艘开工、第三艘排队', J(s.buildQueue.map((it) => it.active)));
    check(s.ships[0].gold === beforeGold - expectedGold, '⑤-6 按三艘造价之和扣金币', String(beforeGold - s.ships[0].gold));
    check(eq(s.fleets.find((f) => f.id === fid).lostShips, []), '⑤-7 已入队的从 lostShips 扣掉（清单清空）', J(s.fleets.find((f) => f.id === fid).lostShips));
    check(/补充舰队：排队 3 艘（跳过 0 艘）/.test(s.eventLog[0].detail), '⑤-8 事件记录：补充舰队：排队 3 艘（跳过 0 艘）', s.eventLog[0].detail);

    // 部分跳过时，只扣掉真正入队的那几份、跳过的留在清单里
    const mix = buildFleets(docked(3, { techs: ['T28'] }), [{ name: '甲队', ships: ['h1'], lostShips: ['h1', 'r1'] }]);
    const mixId = fleetIdOf(mix, '甲队');
    const mixAfter = D(mix, { type: 'REPLENISH_FLEET', fleetId: mixId });
    check(eq(mixAfter.fleets.find((f) => f.id === mixId).lostShips, ['r1']), '⑤-9 跳过的战损留在 lostShips（下次再补）', J(mixAfter.fleets.find((f) => f.id === mixId).lostShips));
    check(/跳过 1 艘/.test(mixAfter.eventLog[0].detail), '⑤-10 事件写明跳过数', mixAfter.eventLog[0].detail);

    // 被拒时：不改状态、但写一条事件（不静默失败）
    const noLoss = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const nid = fleetIdOf(noLoss, '甲队');
    const rejected = D(noLoss, { type: 'REPLENISH_FLEET', fleetId: nid });
    check(eq(rejected.buildQueue, []) && rejected.fleets === noLoss.fleets && /没有战损/.test(rejected.eventLog[0].detail),
      '⑤-11 被拒：状态原样 + 事件记录写明原因', rejected.eventLog[0] && rejected.eventLog[0].detail);
  }

  // ==========================================================================
  // [6] 完工四情形投递 + tick
  // ==========================================================================
  console.log('\n[6] 完工投递（立即 / travel / hold / 退卡库）与补给推进');
  {
    // ① 立即入队
    const idle = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const idleId = fleetIdOf(idle, '甲队');
    const item = { cardId: 'c2', active: true, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: idleId };
    const deliver = R.deliverCompletedBuild(idle, item);
    check(deliver.state.fleets.find((f) => f.id === idleId).shipIds.includes('c2') && deliver.state.cardLibrary.length === idle.cardLibrary.length,
      '⑥-1 舰队空闲 → 立即入队（不进卡库）', J(deliver.events));
    check(deliver.events.some((e) => e.event === '补给到达'), '⑥-2 立即投递写「补给到达」事件', J(deliver.events));

    // ② 驻守矿点 → travel（回合 = 真实距离，下限 1）
    let garrison = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const gid = fleetIdOf(garrison, '甲队');
    garrison = {
      ...garrison,
      mining: { ...garrison.mining, sites: { ...garrison.mining.sites, c_polar: siteWith('c_polar', { garrisonFleetId: gid }) } },
    };
    const expectedTurns = Math.max(1, G.getGalaxyTurns('c_terran', 'c_polar', ACCESS.getBlockedNodeIds(garrison.factionReputation)));
    const gDeliver = R.deliverCompletedBuild(garrison, { ...item, replenishFor: gid });
    const rt = gDeliver.state.reinforcements[0];
    check(rt && rt.waiting === 'travel' && rt.turnsRemaining === expectedTurns && rt.fleetId === gid,
      '⑥-3 矿点驻守 → travel（turnsRemaining = 真实距离，下限 1）', J(rt));
    check(gDeliver.state.cardLibrary.length === garrison.cardLibrary.length && gDeliver.events.some((e) => e.event === '补给出发'),
      '⑥-4 travel 投递不进卡库、写「补给出发」', J(gDeliver.events));

    // ③ 跃迁中 → hold
    let moving = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const mid = fleetIdOf(moving, '甲队');
    moving = { ...moving, expedition: { bossId: 'b1', fleetId: mid, turnsRemaining: 3 } };
    const hDeliver = R.deliverCompletedBuild(moving, { ...item, replenishFor: mid });
    const rh = hDeliver.state.reinforcements[0];
    check(rh && rh.waiting === 'hold' && rh.turnsRemaining === 0, '⑥-5 跃迁中 → hold（turnsRemaining 0）', J(rh));
    check(/待命/.test(hDeliver.events[0].detail), '⑥-6 hold 投递写明「待命」', hDeliver.events[0].detail);

    // ④ 舰队已不存在 / 满编 → 退卡库
    const missing = R.deliverCompletedBuild(idle, { ...item, replenishFor: '不存在的舰队' });
    check(missing.state.cardLibrary.filter((x) => x === 'c2').length === idle.cardLibrary.filter((x) => x === 'c2').length + 1,
      '⑥-7 舰队已不存在 → 补给退回卡库', J(missing.events));
    const bigLib = [];
    for (let i = 0; i < 30; i++) bigLib.push('c1');
    const full = buildFleets({ ...docked(3), cardLibrary: bigLib }, [{ name: '甲队', ships: bigLib.slice() }]);
    const fullId = fleetIdOf(full, '甲队');
    const fullDeliver = R.deliverCompletedBuild(full, { ...item, replenishFor: fullId });
    check(fullDeliver.state.fleets.find((f) => f.id === fullId).shipIds.length === 30
      && fullDeliver.state.cardLibrary.filter((x) => x === 'c2').length === 1
      && fullDeliver.events.some((e) => e.event === '补给退回'),
      '⑥-8 满编 → 塞不下的退回卡库 + 事件', J(fullDeliver.events));

    // ⑤ travel 到货（舰队已停下 → 入队）
    const arrive = R.tickReinforcements({
      ...garrison,
      reinforcements: [{ id: 'r1', fleetId: gid, cardIds: ['c2'], turnsRemaining: 1, waiting: 'travel' }],
    });
    check(arrive.reinforcements.length === 0 && arrive.fleets.find((f) => f.id === gid).shipIds.includes('c2'),
      '⑥-9 travel 倒计时归零 → 重新判定舰队状态后入队', J(arrive.fleets.find((f) => f.id === gid).shipIds));
    check(/补给到达/.test(arrive.eventLog[0] && arrive.eventLog[0].event), '⑥-10 到货写事件', J(arrive.eventLog[0]));

    // ⑥ travel 途中舰队又上路了 → 转 hold
    const convert = R.tickReinforcements({
      ...garrison,
      expedition: { bossId: 'b1', fleetId: gid, turnsRemaining: 2 },
      reinforcements: [{ id: 'r2', fleetId: gid, cardIds: ['c2'], turnsRemaining: 1, waiting: 'travel' }],
    });
    check(convert.reinforcements.length === 1 && convert.reinforcements[0].waiting === 'hold' && convert.reinforcements[0].turnsRemaining === 0,
      '⑥-11 travel 到货时舰队仍在跃迁 → 转 hold（不丢货）', J(convert.reinforcements));

    // ⑦ hold 到货（舰队不跃迁了）
    const holdArrive = R.tickReinforcements({
      ...idle,
      reinforcements: [{ id: 'r3', fleetId: idleId, cardIds: ['c2'], turnsRemaining: 0, waiting: 'hold' }],
    });
    check(holdArrive.reinforcements.length === 0 && holdArrive.fleets.find((f) => f.id === idleId).shipIds.includes('c2'),
      '⑥-12 hold → 舰队停下后直接入队', J(holdArrive.fleets.find((f) => f.id === idleId).shipIds));

    // ⑧ hold 继续等（舰队还在跃迁）
    const holdWait = R.tickReinforcements({
      ...moving,
      reinforcements: [{ id: 'r4', fleetId: mid, cardIds: ['c2'], turnsRemaining: 0, waiting: 'hold' }],
    });
    check(holdWait.reinforcements.length === 1 && holdWait.reinforcements[0].waiting === 'hold',
      '⑥-13 hold 且舰队仍在跃迁 → 继续等', J(holdWait.reinforcements));

    // ⑨ 舰队已被删 → 到货时退卡库
    const gone = R.tickReinforcements({
      ...idle,
      reinforcements: [{ id: 'r5', fleetId: '不存在的舰队', cardIds: ['c2'], turnsRemaining: 0, waiting: 'hold' }],
    });
    check(gone.reinforcements.length === 0 && gone.cardLibrary.filter((x) => x === 'c2').length === idle.cardLibrary.filter((x) => x === 'c2').length + 1,
      '⑥-14 舰队已删 → 退回卡库 + 事件', J(gone.eventLog[0]));

    // ⑩ 没有在途补给时 TICK 返回同一个对象（不制造无意义重渲染）
    check(R.tickReinforcements(idle) === idle, '⑥-15 没有在途补给时 tick 原样返回', 'different ref');

    // ⑪ 灰字文案
    const noteState = {
      ...garrison,
      fleets: garrison.fleets.map((f) => (f.id === gid ? { ...f, lostShips: ['h1', 'h1', 'c2'] } : f)),
      reinforcements: [{ id: 'r6', fleetId: gid, cardIds: ['c2'], turnsRemaining: 2, waiting: 'travel' }],
    };
    check(/战损 3 艘待补充/.test(R.fleetReplenishNote(noteState, gid)) && /补给在途 2 回合/.test(R.fleetReplenishNote(noteState, gid)),
      '⑥-16 灰字：战损 3 艘待补充 · 补给在途 2 回合', R.fleetReplenishNote(noteState, gid));
  }

  // ==========================================================================
  // [6b] 补给提示：REPLENISH 后还在 queue → fleetReplenishNote 必须给出等待提示
  // ==========================================================================
  console.log('\n[6b] 补给提示：补单队列（建造中 / 排队）计入 fleetReplenishNote');
  {
    // 真实 reducer 链路：点「补充」→ 三艘进 queue（前两艘开工、第三艘排队），lostShips 立即清空
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['c4', 'h1', 'c2'] }]);
    const fid = fleetIdOf(base, '甲队');
    const afterReplenish = D(base, { type: 'REPLENISH_FLEET', fleetId: fid });
    const ownQueue = afterReplenish.buildQueue.filter((it) => it.replenishFor === fid);
    const building = ownQueue.filter((it) => it.active);
    const waiting = ownQueue.filter((it) => !it.active);
    check(ownQueue.length === 3 && building.length === 2 && waiting.length === 1,
      '⑥b-1 REPLENISH 后 3 艘都在 queue：2 艘建造中 + 1 艘排队',
      J(afterReplenish.buildQueue.map((it) => ({ cardId: it.cardId, active: it.active, replenishFor: it.replenishFor }))));
    check(eq(afterReplenish.fleets.find((f) => f.id === fid).lostShips, []),
      '⑥b-2 lostShips 已清空（已入队的补单不在战损行里）');
    const fastest = Math.min(...building.map((it) => it.turnsLeft));
    check(fastest === SY.buildTurns('h1') && fastest === 1 && SY.buildTurns('c4') > fastest,
      '⑥b-3 最短工期取建造中项的最小 turnsLeft（h1=1；首项 c4=2 不是最快）',
      J(building.map((it) => [it.cardId, it.turnsLeft])));
    const noteAfterReplenish = R.fleetReplenishNote(afterReplenish, fid);
    check(noteAfterReplenish.length > 0 && /补给建造中 2 艘/.test(noteAfterReplenish)
      && /最快还需 1 回合/.test(noteAfterReplenish) && /补充排队中 1 艘/.test(noteAfterReplenish),
      '⑥b-4 REPLENISH 后还在 queue：fleetReplenishNote 非空，含建造中 / 排队 / 剩余回合提示', noteAfterReplenish);
    check(!/战损 \d+ 艘待补充/.test(noteAfterReplenish) && !/运往矿点/.test(noteAfterReplenish),
      '⑥b-5 空闲舰队只提示建造 / 排队，不误报战损或矿点运输', noteAfterReplenish);

    // 只统计本队补单：普通订单与别队补单不显示；最快工期只取本队 active 项
    const ordinaryOnly = {
      ...afterReplenish,
      fleets: afterReplenish.fleets.map((f) => ({ ...f, lostShips: [] })),
      buildQueue: [
        { cardId: 'c1', active: true, turnsLeft: 1, cost: SY.buildCost('c1') },
        { cardId: 'c2', active: true, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: 'other-fleet' },
      ],
      reinforcements: [],
    };
    check(R.fleetReplenishNote(ordinaryOnly, fid) === '',
      '⑥b-6 仅普通订单 / 别队补单 → 本队提示为空（不串队）', R.fleetReplenishNote(ordinaryOnly, fid));
    const mixed = {
      ...ordinaryOnly,
      buildQueue: [
        { cardId: 'c4', active: true, turnsLeft: 3, cost: SY.buildCost('c4'), replenishFor: fid },
        { cardId: 'c1', active: true, turnsLeft: 1, cost: SY.buildCost('c1') },
        { cardId: 'h1', active: true, turnsLeft: 2, cost: SY.buildCost('h1'), replenishFor: fid },
        { cardId: 'c2', active: false, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: fid },
        { cardId: 'c3', active: false, turnsLeft: 1, cost: SY.buildCost('c3'), replenishFor: 'other-fleet' },
      ],
    };
    const mixedNote = R.fleetReplenishNote(mixed, fid);
    check(/补给建造中 2 艘（最快还需 2 回合）/.test(mixedNote) && /补充排队中 1 艘/.test(mixedNote),
      '⑥b-7 本队两类补单计数正确（建造中 2 / 排队 1），最短工期排除普通订单的 1 回合', mixedNote);

    // 目标驻守矿点：提示造好后还要真实跃迁回合才能运到；完工后切回「补给在途 N 回合」提示
    let gBase = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const gid = fleetIdOf(gBase, '甲队');
    gBase = {
      ...gBase,
      mining: { ...gBase.mining, sites: { ...gBase.mining.sites, c_polar: siteWith('c_polar', { garrisonFleetId: gid }) } },
    };
    const travelTurns = Math.max(1, G.getGalaxyTurns('c_terran', 'c_polar', ACCESS.getBlockedNodeIds(gBase.factionReputation)));
    const garrisonQueueItem = { cardId: 'h1', active: true, turnsLeft: 2, cost: SY.buildCost('h1'), replenishFor: gid };
    const garrisonBuilding = { ...gBase, buildQueue: [garrisonQueueItem] };
    const garrisonBuildNote = R.fleetReplenishNote(garrisonBuilding, gid);
    check(/补给建造中 1 艘（最快还需 2 回合）/.test(garrisonBuildNote)
      && new RegExp(`造好后还需跃迁 ${travelTurns} 回合运往矿点`).test(garrisonBuildNote),
      '⑥b-8 目标驻守矿点：提示造好后需真实跃迁回合运往矿点', garrisonBuildNote);
    const deliveredGarrison = R.deliverCompletedBuild({ ...garrisonBuilding, buildQueue: [] }, garrisonQueueItem);
    const deliveredNote = R.fleetReplenishNote(deliveredGarrison.state, gid);
    check(deliveredGarrison.state.reinforcements.length === 1
      && deliveredGarrison.state.reinforcements[0].waiting === 'travel'
      && deliveredGarrison.state.reinforcements[0].turnsRemaining === travelTurns
      && new RegExp(`补给在途 ${travelTurns} 回合`).test(deliveredNote),
      '⑥b-9 完工后 travel note 仍工作（补给在途 N 回合，N = 真实跃迁回合）', deliveredNote);
  }

  // ==========================================================================
  // [7] 作废与取消（退料 + 清单回到 lostShips）
  // ==========================================================================
  console.log('\n[7] 拆坞作废 / 取消排队：退料 + 清单回到 lostShips');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const queue = [
      { cardId: 'c2', active: true, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: fid },
      { cardId: 'c3', active: false, turnsLeft: 1, cost: SY.buildCost('c3'), replenishFor: fid },
    ];
    const adv = SY.advanceQueue(queue, 0);
    check(adv.cancelled.length === 2 && adv.cancelled.every((it) => it.replenishFor === fid),
      '⑦-1 拆坞：补单项全部进 cancelled（带 replenishFor）', J(adv.cancelled.map((it) => it.cardId)));
    check(SY.buildRefund(adv.cancelled[0]).gold > 0, '⑦-2 退料走 buildRefund（同一份口径）');
    let fleets = base.fleets;
    for (const it of adv.cancelled) fleets = R.restoreLostShips(fleets, it.replenishFor, [it.cardId]);
    check(eq(fleets.find((f) => f.id === fid).lostShips, ['c2', 'c3']),
      '⑦-3 作废的补单项把卡退回 lostShips', J(fleets.find((f) => f.id === fid).lostShips));

    // CANCEL_BUILD：退料 + 退回 lostShips
    const cancelState = {
      ...base,
      buildQueue: [{ cardId: 'h1', active: false, turnsLeft: 1, cost: SY.buildCost('h1'), replenishFor: fid }],
    };
    const goldBefore = cancelState.ships[0].gold;
    const cancelled = D(cancelState, { type: 'CANCEL_BUILD', index: 0 });
    check(cancelled.buildQueue.length === 0, '⑦-4 CANCEL_BUILD 清掉队列项');
    check(cancelled.ships[0].gold > goldBefore, '⑦-5 CANCEL_BUILD 按实付退料', String(cancelled.ships[0].gold - goldBefore));
    check(eq(cancelled.fleets.find((f) => f.id === fid).lostShips, ['h1']),
      '⑦-6 取消补单 → 退回该队 lostShips', J(cancelled.fleets.find((f) => f.id === fid).lostShips));
  }

  // ==========================================================================
  // [8] 手动核销（ADD_SHIP_TO_FLEET 同型）
  // ==========================================================================
  console.log('\n[8] 手动编入同型舰 → lostShips 减 1');
  {
    const base = { ...docked(3), cardLibrary: ['h1', 'h1'] };
    const st = buildFleets(base, [{ name: '甲队', ships: ['h1'], lostShips: ['h1', 'h1'] }]);
    const fid = fleetIdOf(st, '甲队');
    const after = D(st, { type: 'ADD_SHIP_TO_FLEET', fleetId: fid, shipId: 'h1' });
    const f = after.fleets.find((x) => x.id === fid);
    check(f.shipIds.filter((x) => x === 'h1').length === 2, '⑧-1 正常编入第二艘 h1');
    check(eq(f.lostShips, ['h1']), '⑧-2 lostShips 划掉一份（避免重复补给）', J(f.lostShips));

    const other = buildFleets({ ...docked(3), cardLibrary: ['c1'] }, [{ name: '甲队', ships: ['c1'], lostShips: ['c1'] }]);
    const oid = fleetIdOf(other, '甲队');
    const mismatch = D(other, { type: 'ADD_SHIP_TO_FLEET', fleetId: oid, shipId: 'h1' });
    check(eq(mismatch, other), '⑧-3 卡库里没有的船：编不进也不动 lostShips', 'state changed');
  }

  // ==========================================================================
  // [9] 存档 v11 往返 + v10 旧档兜底
  // ==========================================================================
  console.log('\n[9] 存档 v11 往返 / v10 旧档兜底');
  {
    check(SAVE_VERSION === 12, '⑨-1 SAVE_VERSION = 12（当前版本；本组继续回归 v11 战损补充）', String(SAVE_VERSION));
    const init = createInitialGameState();
    check(eq(init.reinforcements, []), '⑨-2 新开局 reinforcements = []', J(init.reinforcements));

    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['h1', 'c2'] }]);
    const fid = fleetIdOf(base, '甲队');
    const st = {
      ...base,
      buildQueue: [{ cardId: 'c2', active: false, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: fid }],
      reinforcements: [
        { id: 'r1', fleetId: fid, cardIds: ['c2'], turnsRemaining: 2, waiting: 'travel' },
        { id: 'r2', fleetId: fid, cardIds: ['h1'], turnsRemaining: 0, waiting: 'hold' },
      ],
    };
    const save = buildSaveData(st);
    check('reinforcements' in save, '⑨-3 buildSaveData 写入 reinforcements');
    const round = stateFromSave(JSON.parse(JSON.stringify(save)));
    check(eq(round.reinforcements, st.reinforcements), '⑨-4 往返后 reinforcements 一致', J(round.reinforcements));
    check(eq(round.fleets, st.fleets), '⑨-5 往返后舰队（含 lostShips / 补单 replenishFor）一致');
    check(eq(round.buildQueue, st.buildQueue), '⑨-6 往返后 queue 的 replenishFor 一致', J(round.buildQueue));

    // v10 旧档：没有 reinforcements，舰队也没有 lostShips
    const v10 = JSON.parse(JSON.stringify(save));
    v10.saveVersion = 10;
    delete v10.reinforcements;
    v10.fleets = v10.fleets.map((f) => {
      const copy = { ...f };
      delete copy.lostShips;
      return copy;
    });
    const oldState = migrateSave(stateFromSave(v10));
    check(eq(oldState.reinforcements, []), '⑨-7 v10 旧档 → reinforcements 兜底 []', J(oldState.reinforcements));
    check(oldState.fleets.every((f) => eq(f.lostShips, [])), '⑨-8 v10 旧档 → 每支舰队 lostShips 兜底 []', J(oldState.fleets.map((f) => f.lostShips)));
  }

  // ==========================================================================
  // [10] 源码级：派发点存在、没有死 action
  // ==========================================================================
  console.log('\n[10] 源码级：TICK_REINFORCEMENTS 真的被派发 / 两个 action 都有接应');
  {
    const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const useTurn = read('src/hooks/useTurn.ts');
    const useGameState = read('src/hooks/useGameState.ts');
    const reducer = read('src/hooks/gameReducer.ts');
    const hangarTab = read('src/components/hangar/HangarTab.tsx');
    const fleetList = read('src/components/hangar/FleetList.tsx');
    const gameScreen = read('src/components/GameScreen.tsx');
    const app = read('src/App.tsx');
    const types = read('src/types/game.ts');
    const battleTypes = read('src/types/battle.ts');
    const shipyardSrc = read('src/lib/battle/shipyard.ts');
    const save = read('src/lib/save.ts');

    check(/dispatch\(\{\s*type:\s*'TICK_REINFORCEMENTS'\s*\}\)/.test(useTurn),
      '⑩-1 useTurn 里存在 dispatch({ type: \'TICK_REINFORCEMENTS\' })（不许"注释写了、派发漏了"）');
    check(/type:\s*'REPLENISH_FLEET'/.test(useGameState),
      '⑩-2 useGameState 派发 REPLENISH_FLEET（不是死 action）');
    check(/case 'REPLENISH_FLEET'/.test(reducer) && /case 'TICK_REINFORCEMENTS'/.test(reducer),
      '⑩-3 reducer 两个新 action 都有 case');
    check(/deliverCompletedBuild\(/.test(useTurn) && /restoreLostShips\(/.test(useTurn),
      '⑩-4 useTurn 接上了完工投递与取消退清单');
    check(/replenishPlan\(/.test(hangarTab) && /onReplenish/.test(hangarTab),
      '⑩-5 机库「补充」按钮读 replenishPlan（UI 不自己判）');
    check(/reinforcements:\s*Reinforcement\[\]/.test(types) && /lostShips\?: ShipCardId\[\]/.test(battleTypes) && /replenishFor\?: string/.test(shipyardSrc),
      '⑩-6 类型三处同步之一：GameState.reinforcements + BattleFleet.lostShips + BuildQueueItem.replenishFor 已声明');
    check(/reinforcements:\s*prev\.reinforcements/.test(save) && /reinforcements:\s*d\.reinforcements \|\| \[\]/.test(save),
      '⑩-7 存档三处同步：buildSaveData 写入 + stateFromSave 兜底');
    check(/reinforcements:\s*\[\]/.test(reducer), '⑩-8 createInitialGameState 初始化 reinforcements = []');
    check(/onReplenish=\{onReplenishFleet\}/.test(gameScreen) && /onReplenishFleet=\{replenishFleet\}/.test(app),
      '⑩-9 动作真的接到界面：App → GameScreen → HangarTab（不是死 action）');
    check(/onReplenish\(f\.id\)/.test(fleetList) && /补充/.test(fleetList),
      '⑩-10 舰队条目里有「补充」按钮（onClick 派发 onReplenish）');
  }

  console.log('\n=== 舰队战损补充验收结果 ===');
  if (fails.length === 0) console.log('  全部通过 ✓');
  else { console.log('  ' + fails.length + ' 条失败 ✗'); process.exitCode = 1; }
})().catch((e) => {
  console.error('验收脚本自身出错：', e && e.stack ? e.stack.split('\n').slice(0, 12).join('\n') : e);
  process.exitCode = 2;
});
