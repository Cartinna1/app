'use strict';
/* ============================================================================
   舰船卡牌战斗 · 一键复验（改规则/改数据后都跑它）
   用法：node scripts/check-battle.cjs
   依次跑（17 步）：
     1. 数据校验    src/data/battle/*.ts ↔ carddemo/engine.js 逐字段
     2. 静态审计    导出面 / 每张卡的 kw·fx / 敌人 / 编制 / 常量 ↔ DEMO
     3. 规则断言    DEMO 的 129 处定点断言跑在【移植版引擎】上
     4. 行为对拍    同 seed 逐场比对（含完整战斗日志）
     ...（见下面 STEPS；含手动操作闸门：未开自动时手动必须可点、底部不许谎称自动）
   样本量：PARITY_N=200（默认），例如 PARITY_N=50 node scripts/check-battle.cjs
   ============================================================================ */
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const IMP = ['--import', './scripts/register-ts.mjs'];

const STEPS = [
  ['数据校验（data/battle ↔ DEMO 引擎）', ['scripts/verify-battle-data.cjs'], false],
  ['类型风险扫描（未使用 import / any / 非空断言 / 未使用参数）', ['scripts/audit-battle-types.cjs'], false],
  ['参数扫描（noUnusedParameters）', ['scripts/audit-battle-params.cjs'], false],
  ['静态审计（导出面 / 卡牌行为 / 常量）', ['scripts/audit-battle-port.cjs'], true],
  ['规则断言（DEMO 的 129 处定点断言 → 移植版）', ['scripts/parity-rules-test.cjs'], true],
  ['行为对拍（同 seed 逐场 + 完整日志）', ['scripts/parity-battle-engine.cjs'], true],
  ['战斗状态与存档（版本 / 默认值一致 / 往返 / 旧档 / 舰队不变量 / 不改 prev / 损失写回）', ['scripts/check-battle-state.cjs'], true],
  ['战斗界面展示逻辑（信息条 / 攻击状态三重区分 / 待选择只有候选可点 / 费用 / 墓地）', ['scripts/check-battle-view.cjs'], true],
  ['手动操作闸门（未开自动时必须可点 + 底部不许谎称"正在替你行动" + 被拦必给原因）', ['scripts/check-battle-manual.cjs'], true],
  ['出征闭环（五个老巢节点 / 出征耗时 / 探明门槛 / 全流程 / 战利品与饥荒减半 / 回合守卫）', ['scripts/check-battle-expedition.cjs'], true],
  ['机库（卡库聚合 / 舰队视图 / 编成守卫 / 出征舰队不许动）', ['scripts/check-battle-hangar.cjs'], true],
  ['掠夺循环（触发前提 / 8% / 防守池合并 / 损失不为负 / 20 回合免疫 / 可预告）', ['scripts/check-battle-raid.cjs'], true],
  ['船坞与科技（造价 / 船坞等级 / 门槛 / 同时 2 艘+无限排队 / 取消返还 / 电力 6-10-18 / T28-T36）', ['scripts/check-battle-shipyard.cjs'], true],
  ['星图海盗老巢（迷雾：未探明与普通节点逐字节相同 / 已探明才变红 / 标签不出现空星系）', ['scripts/check-galaxy-lair.cjs'], true],
  ['雇佣兵协会（悬赏 14 条数据 / 批次确定性 / 换批 / 头目冷却 / 期限 / 报酬与剩余回合文案）', ['scripts/check-mercenary.cjs'], true],
  ['星产与开采（10 星产数据 / 占点与在途 / 产出与殖民地加成 / 仓满 / 8% 劫掠与宽限 / 停产 / 清剿两段 / 存档 v10）', ['scripts/check-mining.cjs'], true],
  ['舰队战损补充（拒绝 / 精确归队 / 掠夺多队分摊 / 尽力补 / FIFO / 四种投递 / 作废与核销 / 存档 v11 / 派发点源码断言）', ['scripts/check-replenish.cjs'], true],
];

let bad = 0;
for (const [name, args, needLoader] of STEPS) {
  console.log('\n########## ' + name + ' ##########');
  const argv = (needLoader ? IMP : []).concat(args);
  const r = spawnSync(NODE, argv, { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) {
    console.log('  ✗ 失败（exit ' + (r.status === null ? 'spawn 失败' : r.status) + '）—— 后续步骤跳过');
    bad++;
    break;
  }
  console.log('  ✓ 通过');
}
console.log('\n=== 复验' + (bad ? '未通过 ✗' : '全部通过 ✓') + ' ===');
if (bad) process.exitCode = 1;
