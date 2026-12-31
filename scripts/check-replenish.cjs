'use strict';
/* ============================================================================
   舰队战损补充（全部自选口径）
   用法：node --import ./scripts/register-ts.mjs scripts/check-replenish.cjs
   覆盖：
     ① 入口：无战损 / 开战 / 出征在途 / 占点在途 / 清剿在途 / 满编
     ② 清单：战损提醒（名字 + 小图，含缴获舰）+ 可建造候选（不含缴获舰）
     ③ 自选报价：可补任意可建造舰；不可建造 / 无此名额 / 容量 / 解锁 / 驻地 / 资源
     ④ reducer 全链路：一次原子提交、逐张 replenishFrom、按 fromLost 核销、可部分补
     ⑤ 手动编入任意舰也核销一个空位；在途补给计入容量（canAddShip + FleetRow）
     ⑥ 取消 / 拆坞作废：恢复原战损提醒（replenishFrom），不是玩家所选舰
     ⑦ 完工投递 / 在途推进仍沿用既有链路
     ⑧ 存档往返：replenishFrom 可选字段；旧订单 fallback；旧 lostShips 变待选空位
     ⑨ 源码级：补充入口 / 确认 / 取消 / TICK 派发点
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
  const H = await import('@/lib/battle/hangar');
  const MT = await import('@/lib/mining/miningTurn');
  const G = await import('@/lib/galaxy/graph');
  const ACCESS = await import('@/lib/galaxy/access');
  const { getBuildingDef } = await import('@/data/colony/buildings');
  const D = (st, action) => gameReducer(st, action);
  const ALL_TECH = ['T28', 'T29', 'T30', 'T31', 'T32', 'T33', 'T34', 'T35', 'T36',
    'T37', 'T38', 'T39', 'T40', 'T41', 'T42', 'T43', 'T44', 'T45', 'T46'];

  /** 有殖民地 + 船坞（1~3 级）+ 科技 + 资源充足的状态 */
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

  /** 建舰队（按 spec 顺序）：{ name, ships, defending?, lostShips? } */
  const buildFleets = (base, spec) => {
    // 给卡库补足这些舰各一份（测试夹具的卡库初始为空；不补则 ADD_SHIP_TO_FLEET 会被“卡库只剩 0 份”拒绝）
    let st = { ...base, cardLibrary: [...base.cardLibrary, ...spec.flatMap((s) => s.ships)] };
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
  const pick = (fromLost, cardId) => ({ fromLost, cardId });
  const siteWith = (nodeId, patch) => ({
    ...MT.createEmptySite(),
    state: 'normal',
    source: 'claimed',
    ...patch,
  });

  // ==========================================================================
  // [1] 入口 gate：只判能不能开清单，不判缴获战损
  // ==========================================================================
  console.log('\n[1] 入口 gate + replenishView：战损提醒 / 候选分开');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['r1', 'h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const gate = R.replenishGate(base, fid);
    check(gate.ok, '①-1 有战损（含缴获舰 r1）→ 可以打开补充清单', gate.ok ? 'ok' : gate.reason);

    const view = R.replenishView(base, fid);
    check(view.ok && view.slots.length === 2, '①-2 view.slots 每一条 lostShips 一个空位', J(view.slots));
    check(view.slots[0].lostCardId === 'r1' && /掠夺者快艇/.test(view.slots[0].name) && /r1/.test(view.slots[0].artSrc),
      '①-3 缴获舰也生成战损提醒：名字 + 小图', J(view.slots[0]));
    check(view.slots[1].lostCardId === 'h1' && /圣火巡逻艇/.test(view.slots[1].name) && /h1/.test(view.slots[1].artSrc),
      '①-4 可建造舰损失也是同一种空位提醒', J(view.slots[1]));
    check(view.candidates.some((c) => c.id === 'h1') && view.candidates.every((c) => c.id !== 'r1'),
      '①-5 候选只含可建造舰（r1 缴获舰不在候选里）');
    check(view.total === 1 && view.inflight === 0 && view.committed === 1 && view.capacityLeft === 29,
      '①-6 view 容量口径：total + inflight = committed；capacityLeft = 30 − committed', J({ total: view.total, inflight: view.inflight, capacityLeft: view.capacityLeft }));

    const noLoss = { ...base, fleets: base.fleets.map((f) => ({ ...f, lostShips: [] })) };
    check(!R.replenishGate(noLoss, fid).ok && /没有战损/.test(R.replenishGate(noLoss, fid).reason || ''),
      '①-7 无战损 → 拒绝', R.replenishGate(noLoss, fid).reason);

    const fighting = { ...base, battle: { fleetContributions: [{ fleetId: fid, cardIds: ['h1'] }] } };
    check(!R.replenishGate(fighting, fid).ok && /正在开战/.test(R.replenishGate(fighting, fid).reason || ''),
      '①-8 正在开战 → 拒绝');
    const onExpedition = { ...base, expedition: { bossId: 'b1', fleetId: fid, turnsRemaining: 3 } };
    check(!R.replenishGate(onExpedition, fid).ok && /出征航路/.test(R.replenishGate(onExpedition, fid).reason || ''),
      '①-9 出征在途 → 拒绝');
    const deploying = { ...base, mining: { ...base.mining, sites: { ...base.mining.sites, c_polar: siteWith('c_polar', { state: 'deploying', deployFleetId: fid, deployTurnsLeft: 2 }) } } };
    check(!R.replenishGate(deploying, fid).ok && /前往矿点/.test(R.replenishGate(deploying, fid).reason || ''),
      '①-10 占点在途 → 拒绝');
    const rescuing = { ...base, mining: { ...base.mining, sites: { ...base.mining.sites, c_polar: siteWith('c_polar', { rescueFleetId: fid, rescueTurnsLeft: 1 }) } } };
    check(!R.replenishGate(rescuing, fid).ok && /清剿航路/.test(R.replenishGate(rescuing, fid).reason || ''),
      '①-11 清剿在途 → 拒绝');

    const bigLib = Array(30).fill('h1');
    const full = buildFleets({ ...docked(3), cardLibrary: bigLib }, [{ name: '甲队', ships: bigLib.slice(), lostShips: ['h1'] }]);
    const fullId = fleetIdOf(full, '甲队');
    check(!R.replenishGate(full, fullId).ok && /满编|先拆/.test(R.replenishGate(full, fullId).reason || ''),
      '①-12 满编（0 个剩余舰位）→ 拒绝', R.replenishGate(full, fullId).reason);

    const garrison = {
      ...base,
      mining: { ...base.mining, sites: { ...base.mining.sites, c_polar: siteWith('c_polar', { garrisonFleetId: fid }) } },
    };
    const gView = R.replenishView(garrison, fid);
    const expectTurns = G.getGalaxyTurns('c_terran', 'c_polar', ACCESS.getBlockedNodeIds(garrison.factionReputation));
    check(gView.ok && gView.garrisonTravelTurns === Math.max(1, expectTurns),
      '①-13 驻守矿点仍可打开；view 带真实运输回合', J({ turns: gView.garrisonTravelTurns, expectTurns }));
    check(gView.candidates.every((c) => c.id !== 'r1'), '①-14 缴获舰损失后也能从可建造候选里选任何已解锁舰');
  }

  // ==========================================================================
  // [2] quoteReplenish：玩家选什么就报什么价（同型 / 异型 / 缴获来源都可）
  // ==========================================================================
  console.log('\n[2] quoteReplenish：全部自选');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['r1', 'h1'] }]);
    const fid = fleetIdOf(base, '甲队');

    const diff = R.quoteReplenish(base, fid, [pick('r1', 'h2')]);
    check(diff.ok && diff.count === 1 && eq(diff.orders, [pick('r1', 'h2')])
      && diff.cost.gold === SY.buildCost('h2').gold && diff.cost.alloy === SY.buildCost('h2').alloy,
      '②-1 来自缴获舰的空位可选任意可建造舰（如 h2），按所选舰的 buildCost 报价', diff.ok ? J(diff.orders) : diff.reason);

    const same = R.quoteReplenish(base, fid, [pick('h1', 'h1')]);
    check(same.ok && same.orders[0].cardId === 'h1', '②-2 也可以选原型号（只是普通自选）', same.ok ? 'ok' : same.reason);

    const capturedTarget = R.quoteReplenish(base, fid, [pick('r1', 'r1')]);
    check(!capturedTarget.ok && /无法建造|可建造舰船/.test(capturedTarget.reason || ''),
      '②-3 候选只能是可建造舰；缴获舰不能作为补位目标', capturedTarget.ok ? 'ok' : capturedTarget.reason);

    const badSlot = R.quoteReplenish(base, fid, [pick('c2', 'h1')]);
    check(!badSlot.ok && /补位空位/.test(badSlot.reason || ''), '②-4 不存在的 fromLost 名额 → 拒绝', badSlot.ok ? 'ok' : badSlot.reason);

    const dupSlot = R.quoteReplenish(base, fid, [pick('r1', 'h1'), pick('r1', 'h2')]);
    check(!dupSlot.ok, '②-5 同一个名额不能重复核销（两个 pick 只对应一条 r1 损失）', dupSlot.ok ? 'ok' : dupSlot.reason);

    const partial = R.quoteReplenish(base, fid, [pick('h1', 'c2')]);
    check(partial.ok && partial.count === 1, '②-6 可以只补一部分空位；没选的留在 lostShips 下次再补', partial.ok ? 'ok' : partial.reason);

    const empty = R.quoteReplenish(base, fid, []);
    check(!empty.ok && /还没有选择/.test(empty.reason || ''), '②-7 没有选择 → 不能确认');

    const poor = buildFleets(docked(3, { gold: 1600, alloy: 16, materials: { silicon: 4 } }), [
      { name: '甲队', ships: [], lostShips: ['h1', 'h1'] },
    ]);
    const poorId = fleetIdOf(poor, '甲队');
    const one = R.quoteReplenish(poor, poorId, [pick('h1', 'h1')]);
    const twice = R.quoteReplenish(poor, poorId, [pick('h1', 'h1'), pick('h1', 'h1')]);
    check(one.ok && !twice.ok && /不足/.test(twice.reason || ''),
      '②-8 多艘的预算要一起投影：钱只够 1 艘时不能下 2 张单', twice.ok ? 'ok' : twice.reason);

    const locked = buildFleets(docked(1), [{ name: '甲队', ships: ['h3'], lostShips: ['h3'] }]);
    const lockedId = fleetIdOf(locked, '甲队');
    const lockedQ = R.quoteReplenish(locked, lockedId, [pick('h3', 'h3')]);
    check(!lockedQ.ok && !!(lockedQ.reason || ''), '②-9 未解锁的舰型不能确认（沿用 lockGate 的中文原因）', lockedQ.ok ? 'ok' : lockedQ.reason);

    const noStaff = buildFleets(docked(1, { staffByLevel: { 1: 0 } }), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const noStaffId = fleetIdOf(noStaff, '甲队');
    const noStaffQ = R.quoteReplenish(noStaff, noStaffId, [pick('h1', 'h1')]);
    check(!noStaffQ.ok && /入驻/.test(noStaffQ.reason || ''), '②-10 船坞无人入驻 → 不能确认并写明原因', noStaffQ.ok ? 'ok' : noStaffQ.reason);

    const lib29 = Array(30).fill('h1');
    const cap29 = buildFleets({ ...docked(3), cardLibrary: lib29 }, [{ name: '甲队', ships: lib29.slice(0, 29), lostShips: ['h1', 'h1'] }]);
    const cap29Id = fleetIdOf(cap29, '甲队');
    const capQ = R.quoteReplenish(cap29, cap29Id, [pick('h1', 'h1'), pick('h1', 'h1')]);
    check(!capQ.ok && /舰位只剩 1 个/.test(capQ.reason || ''), '②-11 多挂超出容量 → 拒绝并说明只剩几个舰位', capQ.ok ? 'ok' : capQ.reason);
  }

  // ==========================================================================
  // [3] reducer：一次原子提交；按 fromLost 核销；可部分补
  // ==========================================================================
  console.log('\n[3] REPLENISH_FLEET 全链路');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1', 'c1'], lostShips: ['r1', 'h1', 'c2'] }]);
    const fid = fleetIdOf(base, '甲队');
    const picks = [pick('r1', 'c2'), pick('h1', 'h2')];
    const q = R.quoteReplenish(base, fid, picks);
    const after = D(base, { type: 'REPLENISH_FLEET', fleetId: fid, picks });
    check(q.ok && after.buildQueue.length === 2, '③-1 选 2 个空位 → 两张造船订单', J(after.buildQueue));
    check(after.buildQueue[0].replenishFor === fid && after.buildQueue[0].replenishFrom === 'r1'
      && after.buildQueue[0].cardId === 'c2',
      '③-2 订单 1：replenishFor=舰队，replenishFrom=r1（原损失），cardId=c2（玩家自选）', J(after.buildQueue[0]));
    check(after.buildQueue[1].replenishFor === fid && after.buildQueue[1].replenishFrom === 'h1'
      && after.buildQueue[1].cardId === 'h2',
      '③-3 订单 2：来源 h1 → 自选 h2（不复用原型号）', J(after.buildQueue[1]));
    check(eq(after.fleets.find((f) => f.id === fid).lostShips, ['c2']),
      '③-4 只核销被选中的 fromLost；未选的 c2 留在 lostShips', J(after.fleets.find((f) => f.id === fid).lostShips));
    check(after.ships[0].gold === base.ships[0].gold - q.cost.gold
      && after.ships[0].alloy === base.ships[0].alloy - q.cost.alloy,
      '③-5 按所选两艘的聚合报价一次扣费', J({ before: base.ships[0].gold, after: after.ships[0].gold }));
    check(eq(base.fleets.find((f) => f.id === fid).lostShips, ['r1', 'h1', 'c2']) && base.buildQueue.length === 0,
      '③-6 reducer 不 mutate 入参');
    check(after.eventLog[0].event === '舰队补充' && /自选补位 2 艘/.test(after.eventLog[0].detail),
      '③-7 写「舰队补充」事件（自选补位 2 艘）', after.eventLog[0].detail);

    const again = D(after, { type: 'REPLENISH_FLEET', fleetId: fid, picks });
    check(again.buildQueue.length === 2 && again.ships[0].gold === after.ships[0].gold
      && again.eventLog[0].event === '舰队补充被拒',
      '③-8 相同 picks 再点一次：名额已核销 → 被拒，不重复扣费/入队', again.eventLog[0].detail);

    const sameBase = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['r1', 'h1'] }]);
    const sameId = fleetIdOf(sameBase, '甲队');
    const samePicks = [pick('r1', 'c2'), pick('h1', 'c2')];
    const sameAfter = D(sameBase, { type: 'REPLENISH_FLEET', fleetId: sameId, picks: samePicks });
    check(sameAfter.buildQueue.length === 2 && sameAfter.buildQueue.every((it) => it.cardId === 'c2')
      && sameAfter.buildQueue[0].replenishFrom === 'r1' && sameAfter.buildQueue[1].replenishFrom === 'h1',
      '③-9 两个空位都选同一型 → 两张独立订单（不按 cardId 合并）；各自来源仍正确', J(sameAfter.buildQueue.map((it) => [it.cardId, it.replenishFrom])));

    const badBase = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const badId = fleetIdOf(badBase, '甲队');
    const badAfter = D(badBase, { type: 'REPLENISH_FLEET', fleetId: badId, picks: [pick('h1', 'r1')] });
    check(badAfter.buildQueue.length === 0 && badAfter.ships[0].gold === badBase.ships[0].gold
      && eq(badAfter.fleets, badBase.fleets) && badAfter.eventLog[0].event === '舰队补充被拒',
      '③-10 校验失败：原样返回（不扣费、不核销、不入队）+ 写拒绝事件', badAfter.eventLog[0].detail);
  }

  // ==========================================================================
  // [4] 手动编入任意舰 → 核销一个空位；容量必须算在途
  // ==========================================================================
  console.log('\n[4] 手动编入核销 / 在途补给容量');
  {
    const base0 = docked(3);
    const base = buildFleets({ ...base0, cardLibrary: [...base0.cardLibrary, 'h2'] }, [{ name: '甲队', ships: ['h1'], lostShips: ['r1', 'h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const after = D(base, { type: 'ADD_SHIP_TO_FLEET', fleetId: fid, shipId: 'h2' });
    const af = after.fleets.find((f) => f.id === fid);
    check(af.shipIds.includes('h2') && af.lostShips.length === 1 && af.lostShips[0] === 'h1',
      '④-1 手动编入 h2（与 r1 不同型）也核销最早一条空位 r1；不是同型才核销', J(af.lostShips));
    check(after.buildQueue.length === 0, '④-2 手动编入不产生补位订单');

    const lib = Array(30).fill('h1');
    const capBase = buildFleets({ ...docked(3), cardLibrary: lib }, [{ name: '甲队', ships: lib.slice(0, 28), lostShips: ['h1'] }]);
    const capId = fleetIdOf(capBase, '甲队');
    const cost = SY.buildCost('c2');
    const inflight = [
      { cardId: 'c2', active: true, turnsLeft: 1, cost, replenishFor: capId, replenishFrom: 'h1' },
      { cardId: 'c2', active: false, turnsLeft: 1, cost, replenishFor: capId, replenishFrom: 'h1' },
    ];
    const capState = { ...capBase, buildQueue: inflight };
    const addCheck = H.canAddShip(capState, capId, 'h1');
    check(!addCheck.ok && /在途|预留/.test(addCheck.reason || ''),
      '④-3 28 已编 + 2 在途 = 30 → canAddShip 拒绝（不能只看到 28/30 就编入）', addCheck.reason);
    const row = H.fleetRows(capState).find((r) => r.id === capId);
    check(row.capacityLeft === 0 && row.inflight === 2 && row.committed === 30,
      '④-4 FleetRow.capacityLeft 扣掉在途：committed=30 / inflight=2 / 还能再编 0', J({ cap: row.capacityLeft, i: row.inflight, c: row.committed }));
    const blocked = D(capState, { type: 'ADD_SHIP_TO_FLEET', fleetId: capId, shipId: 'h1' });
    check(blocked.fleets.find((f) => f.id === capId).shipIds.length === 28,
      '④-5 reducer 同样拒绝超额手动编入（走同一个 canAddShip）');
    const view = R.replenishView(capState, capId);
    check(view.capacityLeft === 0 && !R.replenishGate(capState, capId).ok && !R.quoteReplenish(capState, capId, [pick('h1', 'h1')]).ok,
      '④-6 补位入口与报价读同一 committed：在途占满后不能再补', R.replenishGate(capState, capId).reason);
  }

  // ==========================================================================
  // [5] 取消 / 拆坞作废：按 replenishFrom 恢复原战损提醒
  // ==========================================================================
  console.log('\n[5] 取消 / 拆坞：退原损失，不退玩家所选舰');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const item = {
      cardId: 'c2', active: false, turnsLeft: 1, cost: SY.buildCost('c2'),
      replenishFor: fid, replenishFrom: 'r1',
    };
    const st = { ...base, buildQueue: [item] };
    const cancelled = D(st, { type: 'CANCEL_BUILD', index: 0 });
    const cf = cancelled.fleets.find((f) => f.id === fid);
    check(eq(cf.lostShips, ['h1', 'r1']), '⑤-1 CANCEL_BUILD：lostShips 恢复的是原损失 r1（不是所选 c2）', J(cf.lostShips));
    check(cancelled.buildQueue.length === 0 && cancelled.ships[0].gold > st.ships[0].gold,
      '⑤-2 取消排队项：退资源（buildRefund）并移除队列项');

    const legacy = { ...st, buildQueue: [{ ...item, replenishFrom: undefined }] };
    const legacyCancelled = D(legacy, { type: 'CANCEL_BUILD', index: 0 });
    check(eq(legacyCancelled.fleets.find((f) => f.id === fid).lostShips, ['h1', 'c2']),
      '⑤-3 旧订单没有 replenishFrom → 回退 cardId 恢复', J(legacyCancelled.fleets.find((f) => f.id === fid).lostShips));

    let adv = SY.advanceQueue(st.buildQueue, 0).cancelled;
    let fleets = st.fleets;
    for (const it of adv) fleets = R.restoreLostShips(fleets, it.replenishFor, [it.replenishFrom ?? it.cardId]);
    check(adv.length === 1 && eq(fleets.find((f) => f.id === fid).lostShips, ['h1', 'r1']),
      '⑤-4 拆坞作废（advanceQueue cancelled）也用 replenishFrom 恢复');
    check(/replenishFrom \?\? item\.cardId/.test(fs.readFileSync(path.join(ROOT, 'src/hooks/useTurn.ts'), 'utf8'))
      && /replenishFrom \?\? item\.cardId/.test(fs.readFileSync(path.join(ROOT, 'src/hooks/gameReducer.ts'), 'utf8')),
      '⑤-5 CANCEL_BUILD 与 useTurn 拆坞两条路径都传 replenishFrom（源码断言）');
  }

  // ==========================================================================
  // [6] 完工投递 / 补给推进（既有链路的回归）
  // ==========================================================================
  console.log('\n[6] 完工投递 / 在途推进');
  {
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const item = {
      cardId: 'c2', active: true, turnsLeft: 1, cost: SY.buildCost('c2'),
      replenishFor: fid, replenishFrom: 'r1',
    };
    const idleDeliver = R.deliverCompletedBuild(base, item);
    check(idleDeliver.state.fleets.find((f) => f.id === fid).shipIds.length === 2
      && idleDeliver.state.cardLibrary.length === base.cardLibrary.length,
      '⑥-1 空闲舰队完工 → 立刻入队，不进卡库');

    const site = siteWith('c_polar', { garrisonFleetId: fid });
    const garrison = { ...base, mining: { ...base.mining, sites: { ...base.mining.sites, c_polar: site } } };
    const travel = R.deliverCompletedBuild(garrison, item);
    const expectTurns = Math.max(1, G.getGalaxyTurns('c_terran', 'c_polar', ACCESS.getBlockedNodeIds(garrison.factionReputation)));
    check(travel.state.reinforcements.length === 1 && travel.state.reinforcements[0].waiting === 'travel'
      && travel.state.reinforcements[0].turnsRemaining === expectTurns,
      '⑥-2 驻守矿点完工 → reinforcement travel（真实星图回合）', J(travel.state.reinforcements));

    let ticked = travel.state;
    for (let i = 0; i < expectTurns; i++) ticked = R.tickReinforcements(ticked);
    check(ticked.reinforcements.length === 0
      && ticked.fleets.find((f) => f.id === fid).shipIds.length === 2,
      '⑥-3 travel 倒计时归零 → 补给自动入队', J(ticked.reinforcements));

    const held = { ...base, expedition: { bossId: 'b1', fleetId: fid, turnsRemaining: 2 } };
    const hold = R.deliverCompletedBuild(held, item);
    check(hold.state.reinforcements.length === 1 && hold.state.reinforcements[0].waiting === 'hold'
      && hold.state.reinforcements[0].turnsRemaining === 0,
      '⑥-4 舰队在出征跃迁中 → hold 待命', J(hold.state.reinforcements));

    const missing = R.deliverCompletedBuild(base, { ...item, replenishFor: '不存在的舰队' });
    check(missing.state.cardLibrary.filter((x) => x === 'c2').length === base.cardLibrary.filter((x) => x === 'c2').length + 1,
      '⑥-5 舰队已不存在 → 补给退回卡库');
  }

  // ==========================================================================
  // [7] 存档：replenishFrom 是可选字段；旧 lostShips 变成可选空位
  // ==========================================================================
  console.log('\n[7] 存档往返 / 旧档兼容');
  {
    check(SAVE_VERSION === 12, '⑦-1 SAVE_VERSION 仍为 12（本改动不新增存档版本）', String(SAVE_VERSION));
    const base = buildFleets(docked(3), [{ name: '甲队', ships: ['h1'], lostShips: ['r1', 'h1'] }]);
    const fid = fleetIdOf(base, '甲队');
    const st = {
      ...base,
      buildQueue: [
        { cardId: 'c2', active: true, turnsLeft: 1, cost: SY.buildCost('c2'), replenishFor: fid, replenishFrom: 'r1' },
      ],
      reinforcements: [{ id: 'r1', fleetId: fid, cardIds: ['h2'], turnsRemaining: 2, waiting: 'travel' }],
    };
    const save = buildSaveData(st);
    const round = stateFromSave(JSON.parse(JSON.stringify(save)));
    check(eq(round.buildQueue, st.buildQueue) && eq(round.fleets, st.fleets) && eq(round.reinforcements, st.reinforcements),
      '⑦-2 buildQueue.replenishFrom / lostShips / reinforcements 往返一致');

    const legacySave = JSON.parse(JSON.stringify(save));
    legacySave.saveVersion = 10;
    delete legacySave.reinforcements;
    legacySave.fleets = legacySave.fleets.map((f) => { const c = { ...f }; delete c.lostShips; return c; });
    legacySave.buildQueue = legacySave.buildQueue.map((it) => { const c = { ...it }; delete c.replenishFrom; return c; });
    const oldState = migrateSave(stateFromSave(legacySave));
    check(eq(oldState.reinforcements, []) && oldState.fleets.every((f) => eq(f.lostShips, []))
      && oldState.buildQueue.length === 1 && oldState.buildQueue[0].replenishFrom === undefined,
      '⑦-3 v10 旧档：reinforcements=[]、lostShips=[]；无 replenishFrom 的旧队列原样读入');

    const oldView = R.replenishView(oldState, oldState.fleets[0].id);
    check(oldView.ok === false && oldState.fleets.every((f) => f.lostShips.length === 0),
      '⑦-4 旧档无 lostShips 时 gate 关闭（不凭空补位）');

    // 旧档已有 lostShips（旧规则）→ 全部视为可自选空位
    const legacyLost = { ...base, fleets: base.fleets.map((f) => (f.id === fid ? { ...f, lostShips: ['r1', 'h1'] } : f)) };
    const legacyQuote = R.quoteReplenish(legacyLost, fid, [pick('r1', 'h2')]);
    check(legacyQuote.ok, '⑦-5 旧 lostShips（缴获舰+可建造舰）直接变成自选空位，不按旧同型规则限制', legacyQuote.ok ? 'ok' : legacyQuote.reason);
  }

  // ==========================================================================
  // [8] 源码级：派发点/入口/类型/取消两处
  // ==========================================================================
  console.log('\n[8] 源码断言');
  {
    const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const useTurn = read('src/hooks/useTurn.ts');
    const useGameState = read('src/hooks/useGameState.ts');
    const reducer = read('src/hooks/gameReducer.ts');
    const hangarTab = read('src/components/hangar/HangarTab.tsx');
    const dialog = read('src/components/hangar/ReplenishDialog.tsx');
    const gameScreen = read('src/components/GameScreen.tsx');
    const app = read('src/App.tsx');
    const types = read('src/types/game.ts');
    const battleTypes = read('src/types/battle.ts');
    const shipyardSrc = read('src/lib/battle/shipyard.ts');

    check(/dispatch\(\{\s*type:\s*'TICK_REINFORCEMENTS'\s*\}\)/.test(useTurn),
      '⑧-1 useTurn 里仍派发 TICK_REINFORCEMENTS');
    check(/dispatch\(\{\s*type:\s*'REPLENISH_FLEET',\s*fleetId,\s*picks\s*\}\)/.test(useGameState),
      '⑧-2 useGameState 按 picks 派发 REPLENISH_FLEET（不是旧的无参 action）');
    check(/case 'REPLENISH_FLEET'/.test(reducer) && /quoteReplenish\(state, action\.fleetId, action\.picks\)/.test(reducer),
      '⑧-3 reducer 的 REPLENISH_FLEET 以 quoteReplenish 为唯一判定');
    check(/quoteReplenish\(state, fleetId, selectedPicks\)/.test(dialog) && /onConfirm\(quote\.orders/.test(dialog),
      '⑧-4 机库补充弹窗确认前读 quoteReplenish（UI 不自己判）');
    check(/replenishGate\(state, id\)/.test(hangarTab) && /ReplenishDialog/.test(hangarTab),
      '⑧-5 HangarTab 的入口原因读 replenishGate；补充弹窗已接到挂载点');
    check(/replenishFor\?: string/.test(shipyardSrc) && /replenishFrom\?: ShipCardId/.test(shipyardSrc),
      '⑧-6 BuildQueueItem 同时有 replenishFor / replenishFrom');
    check(/lostShips\?: ShipCardId\[\]/.test(battleTypes) && /type: 'REPLENISH_FLEET'; fleetId: string; picks: ReplenishPick\[\]/.test(types),
      '⑧-7 BattleFleet.lostShips 与 REPLENISH_FLEET picks 类型已声明');
    check(/onReplenish=\{onReplenishFleet\}/.test(gameScreen) && /onReplenishFleet=\{replenishFleet\}/.test(app),
      '⑧-8 App → GameScreen → HangarTab 的补充回调仍接上');
    check(/onReplenish\(f\.id\)/.test(read('src/components/hangar/FleetList.tsx'))
      && /onReplenish=\{openReplenish\}/.test(hangarTab) && /ReplenishDialog/.test(hangarTab),
      '⑧-9 舰队条目的「补充」按钮仍存在，打开的是自选清单');
    check(/replenishFrom \?\? item\.cardId/.test(useTurn) && /replenishFrom \?\? item\.cardId/.test(reducer),
      '⑧-10 取消 / 拆坞两条恢复路径都使用 replenishFrom');
    check(/const lostShips = lost\.length > 0 \? lost\.slice\(1\) : lost;/.test(reducer),
      '⑧-11 手动编入任意舰按序核销一个空位（不再 indexOf 同型）');
    check(/fleetCommittedCount\(state, fleetId\)/.test(read('src/lib/battle/hangar.ts'))
      && /fleetCommittedCount\(state, fleetId\)/.test(read('src/lib/battle/replenish.ts')),
      '⑧-12 fleetCommittedCount 是容量唯一口径的接入点已声明');
    check(/SeriesChipRow/.test(dialog) && /seriesGroups\(view\.candidates\)/.test(dialog)
      && /filterBySeries\(view\.candidates, activeSeries\)/.test(dialog),
      '⑧-13 补充清单复用船坞同款系列页签：seriesGroups / SeriesChipRow / filterBySeries');
  }

  console.log('\n=== 舰队战损补充（全部自选）验收结果 ===');
  if (fails.length === 0) console.log('  全部通过 ✓');
  else { console.log('  ' + fails.length + ' 条失败 ✗'); process.exitCode = 1; }
})().catch((e) => {
  console.error('验收脚本自身出错：', e && e.stack ? e.stack.split('\n').slice(0, 12).join('\n') : e);
  process.exitCode = 2;
});
