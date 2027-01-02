# 航空生涯之旅 · 代码修改准则（附录）

> 本文是 `AGENTS.md` 的附录（第十节）。**改战斗 / 数值 / 存档 / 星图之前必须一并阅读。**
> 正文（§〇–§九）在 `AGENTS.md`；本文收录第十节全文（唯一真值表、10.1 修过的坑、10.2 口径、10.3 魔法数、10.4 未做项）。

**⚠ 生成物与 DEMO 必须一致（2026-10-26 事故与善后）**：曾有一批修复**直接手改生成物**（`pirates.ts` / `cards.ts`）并声明"重跑导出会回滚、勿跑"——代价是 `verify-battle-data` 与 `audit-battle-port` **永久变红**，等于把"移植保真"这道唯一的守门人关掉了 ✗。已于 2026-10-26 把那批改动**回灌进 `carddemo/engine.js`** 并重导出，两道哨兵恢复绿。
**纪律**：① 改卡 / 改敌人 / 改常量**一律先改 DEMO 再导出**（`scripts/apply-a*.py` 是"补丁怎么落到 DEMO"的可复现记录，幂等）；② 生成物永不手改；③ 若哪天又出现"有意分叉"，`verify-battle-data.cjs` 的锚点要写成**预期分叉清单**而不是一律红 ✗（红灯疲劳会让真问题被忽略）；④ `audit-battle-port.cjs` 必须带 `--import ./scripts/register-ts.mjs` 跑（它 import `@/lib`，裸跑会报 `ERR_MODULE_NOT_FOUND`，别误判成脚本坏了）。

---

## 十、2026-08 全代码自检：新增/变更的唯一真值

> 自检结论一律记入本文档，不另建报告文件。下表每条都可用 `src/` 全库 grep 复现：符号出现次数应与"唯一位置"一一对应（除数据结构声明、类型注释与真值定义本身）。改相关逻辑必须从它们取值，别在 hook/UI 里再写一份。

| 逻辑 | 唯一位置 |
|---|---|
| 资源兑换价（食物 800 / 1 合金→2 食物 / 1 星尘→20 食物） | `data/exchangeRates.ts` |
| 星尘集市价格与效果（随机原料 4、刷新政策 15、售价加成 8/15 与 5 回合；金币兑换为自由数量，1 星尘 = 2,500 金币） | `data/exchangeRates.ts` → `STARDUST_SHOP`（固定价条目）与 `GOLD_PER_STARDUST`（UI 数值与实扣同源） |
| 投资与黑市倍率（固定 8000 金币→+1 声望、每回合 10 次；黑市默认 3.2、浮动 1.3） | `data/exchangeRates.ts` → `INVEST_GOLD_PER_REP` / `INVEST_MAX_PER_TURN` / `BLACK_MARKET_DEFAULT` / `BLACK_MARKET_SPREAD` |
| 股票买卖手续费 | `data/gameData.ts` → `getStockFeeMult`（买入）/ `getStockSellFeeMult`（卖出），费率由同一个 `STOCK_FEE_RATE=0.03` 派生（黄金集团 0、万众一心减半 = 0.985）。**显示侧禁止再用 `2 − 买入费率` 反推卖出倍率**（会得到 1.015，与实收差 4.6%） |
| 股票 T+1 冷却 | `hooks/useStock.ts` → `isStockCooling(buyTurn, turn)` / `getStockCooldownHint`（结算 + 桌面/移动面板共用） |
| 股票地板 / 退市概率 / 残值 / 重整上限 | `lib/turn/priceFluctuation.ts` → 常量块 + 导出 `STOCK_DELIST = { DEEP: −0.85, MID: −0.65, P_DEEP: 0.12, P_MID: 0.03, RESIDUAL: 0.1, MAX_RESTRUCTURES: 5 }`（地板 = 基准价 2%）；判据出口 = `lib/turn/nextTurnHints.ts` → `getStockDelistRisk`（含 `restructures` / `restructuresLeft` / `permanentlyClosed`）；补位公司 = `data/stockRefills.ts`（取号 `getStockRefill`）+ `data/gameData.ts` → `createStockRefill`（初始价与开局 `createStocks` 同一份 `generateInitialPrices`）。**UI 与预告都读 `STOCK_DELIST`，勿硬编码阈值/概率/次数** |
| 金币流水写入与上限 | `lib/turn/goldLog.ts` → `pushGoldLog(ship, turn, amount, reason)`（内部裁到 `GOLD_LOG_LIMIT=200`）。**调用前必须已经改完金币**（函数读当前金币作为 balanceAfter） |
| 事件日志上限 | `data/gameData.ts` → `EVENT_LOG_LIMIT=100`（reducer 与 useTurn 的回合日志都按它裁剪） |
| 破产/饥荒倒计时 | `lib/turn/shipTurn.ts` → `BANKRUPT_TURNS` / `FAMINE_TURNS`（=10） |
| 领袖容量基数与科技加成 | `data/colony/leaders.ts` → `LEADER_CAP_BASE=3`；科技加成读 `techs.ts` 的 `leaderCapBonus` 字段（**勿再按 T23/T24 硬编码**） |
| 停电保护与停电判定 | `lib/colony/colonyTurn.ts` → `resolveBlackout(colony, projectedEnergy, hasProtection, span)`（结算写回计数，`nextTurnHints` 用同一次调用做预告） |
| 建筑返还（取消/拆除） | `lib/colony/costs.ts` → `getBuildingRefundProfile(def, colony)`：按**实付成本**×0.4 金币 / ×0.7 合金与原料 |
| 建筑人口上限 / 克隆中心间隔 | `BuildingDef.popCapBonus`（B1=5 / B2=20）+ `planets.buffs.housingCapDelta`（遗落 B1 +3）/ `BuildingDef.cloneInterval`（B28=2） |
| 建筑效果描述 | `data/colony/buildings.ts` → `getBuildingEffect`（科技解锁提示与建筑卡片共用；`ColonyPanel` 里那份 `getOutputDesc` 已删除） |
| 手动装置的消耗/产出 | `ModuleDefinition.manualCost` / `manualGain`（结算走 `resourceCost` 的 `firstMissing`/`payCost`，面板置灰读同一字段） |
| 原料购买成本 | `data/modules.ts` → `getMaterialBuyCost`（末尾一次 round；实扣与面板显示/置灰共用） |
| 产品卖出单价 | `data/modules.ts` → `getProductSellUnitPrice` |
| 产品保质期与过期回合 | `data/modules.ts` → `PRODUCT_SHELF_LIFE` / `RESERVE_BAY_EXPIRY_BONUS` / `getProductExpiry(turn, installedModuleIds)`（立即完成与队列完成两条路径共用） |
| 产品原料成本快照 | `data/modules.ts` → `computeProductMaterialCost(recipe, materials)`（入库记账与面板展示共用） |
| 「还剩几回合」 | `lib/turn/expiry.ts` → `getTurnsUntil(turn, expiresAt)`；合同用 `lib/turn/contracts.ts` → `getContractRemainingTurns(contract, turn)` |
| buff 连乘倍率 | `lib/turn/factionTurn.ts` → `getBuffMultiplier(list)` |
| 市场库存/需求区间 | `lib/turn/factionTurn.ts` → `rollMarketBuyStock()`（500~800）/ `rollMarketSellDemand()`（500~700）——**开局（SELECT_SHIP）与每回合刷新共用同一套** |
| 奇观阶段投入 | `data/colony/wonders.ts` → `toStageCost(stage)`（11 个扁平字段 → cost 对象），校验/扣减走 `resourceCost`，面板显示同源 |
| 免费人口 | `lib/colony/colonyTurn.ts` → `getFreePopGains(colony, turn)`（结算与「下一回合预告」共用，含人口上限钳制） |
| 远征付费层 | `lib/colony/expeditionTurn.ts` → `isPaidStage(stage)`（B/C/D = 3~5） |
| 走私成功率 | `lib/turn/contracts.ts` → `SMUGGLING_SUCCESS_RATE=0.65`（贸易面板给出口） |
| 原料 id 全集 | `data/materialNames.ts` → `ALL_MATERIAL_IDS` / `BASIC_MATERIAL_IDS` |
| 唯一 id 生成 | `lib/id.ts` → `createUid(prefix)`（建筑/生产/贷款/事件日志/考古日志）。**有意保留的例外**：合同 id `c_回合_势力_序号`（自解释、可定位）与遗落星球赠品 `B7_ruin_1` 等初始化字面量 |
| 总资产百分比收益 / 随机原料数量 / 动态收益清单 | `lib/turn/shipIncome.ts` → `ASSET_INCOME_PCT` / `getAssetPercentIncome` / `DYNAMIC_INCOME_AMOUNTS` / `getDynamicIncomeLines(ship, assets)`（总览文案与结算同源；金币类显示前套 `famineHalveGold`） |
| 读档字段归一化（`galaxy` 子字段兜底） | `lib/save.ts` → `stateFromSave`（**唯一**归一化点：先铺完整 `createGalaxyState(...)` 再覆盖存档字段，末尾单独兜 `archaeology`）。两个 LOAD_SAVE 入口（`useSave.loadSave` / `importSave`）都经过它；`migrateSave` 只做结构/语义改写（`selecting→scouting`、`expeditionVisited` 回填），**勿再加第二处字段级兜底**（死代码，判空永不成立） |

### 10.1 本轮修掉的坑（对应第九节坑表的补充）

| 坑 | 根因 | 防线 |
|---|---|---|
| **构建报 3 个类型错（2026-12 星产 M2，用户跑 `npm run build` 抓到的）** | ① `Object.entries(tech.costGoods)`：`tech` 是 `any`（研究选项混了循环科技），TS 把 `Object.entries` 的 `T` 推成 **`unknown`**（不是 `any`）→ `need \|\| 0` 的类型是 `{} \| number` → `have >= actualNeed` 报 **TS2365**、`{actualNeed}` 报 **TS2322**；② `computeColonyPower` 里还有一个 `sources: Record<EcoSourceField, number>` 字面量（发电），新增 `starPct` 时只补了产出侧的 4 个、漏了它 → **TS2741**（`Record` 强制全键，这正是该类型的设计意图） | ① `Object.entries(x as Record<string, number>)` 显式标注，或干脆把该 map 的入参从 `any` 换成具体类型；**判据：对 `any` 调泛型可推导 API（`Object.entries` / `Object.keys` 链式取值）时，先假设 T 会被推成 `unknown`**；② 新增 `EcoSourceField` 字段时 grep `Record<EcoSourceField, number>` **全部 5 处**（4 个产出分支 + 1 个发电分支），别只改产出；③ 教训：**grep 类自检 + 运行时脚本都抓不到类型错**，`tsc` 才是唯一出口——本轮 3 个错全是构建抓的，check 脚本全绿 |
| **"同一支舰队能占所有矿点 / 在途舰队还能打防守标签"**（2026-12-04 用户实测） | ① 采矿侧互斥**只认舰队 id**（`deployFleetId` / `garrisonFleetId` / `rescueFleetId`），而**旧版数据形状把占用位写成 `site.fleets = {deployId, garrisonId}`**（docs/04 §16.4 草案）→ 当前 `normalizeMining` 只读扁平字段，读档后占用位丢失 → 守卫认不出"这支舰队正在采矿"（→ 反复占点；舰队也能被打防守标签，因为 `findMiningAssignment` 同样读不到）。② 另有真 bug：**占点抵达后 `deployFleetId` 从不清空**，舰队会被永久当作"在途"（不能出征/编成/再占点，也看不到召回按钮） | ① `normalizeMining` 读一次旧形状（`s.fleets.deployId/garrisonId/rescueId`）并迁移；"在途但没有舰队"的幽灵在途**自愈成 `normal`**（不可归属的占点记录不该有占用者）；"在途倒计时已归零"读档即算抵达。② **抵达即驻守**：`processMiningTurn` 抵达时 `garrisonFleetId = deployFleetId`、`deployFleetId = null`（舰队留在矿点当守军，要回家点「召回」）—— 这是"留舰驻守 / 召回"两种玩法的入口，顺带修掉永久占用。③ 断言 = `check-mining.cjs`：抵达后"在途位清空 + 占用类型 = garrison + 召回后可用"，旧形状迁移四条。**判据：互斥规则依赖的字段若来自存档，必须同时处理旧形状与"字段缺失"两种数据** |
| **「开采中」徽章与下方"正在前往矿点的航路上"自相矛盾 / 机库里能卖星产 / 不在势力也能卖星产**（2026-12-04 用户实测） | ① `FleetRow.onMining` 只是布尔，UI 一律写「开采中」——**在途（deploy）也被说成"已开采"**，与 `canEditReason` 的"正在前往…"打架；② 星产卖出入口同时存在于机库矿点区块与贸易面板，而机库是"矿点总台"不是市场；③ 星产卖出没走贸易前置守卫（跃迁中 / 不在势力星系都能卖，且按基准价结算，与"受声望/距离折价"的口径自相矛盾） | ① 新增 `miningTurn.miningAssignmentLabel(kind)`（前往矿点 / 驻守矿点 / 清剿中）+ `FleetRow.miningLabel`，徽章只渲染它——**在途 ≠ 已开采**；② 机库**删掉星产库存与卖出整块**（用户 2026-12-04 裁定），唯一卖出出口 = 贸易面板「星产」分组；③ 贸易前置守卫抽到 `lib/galaxy/access.tradeHereBlock`（`useTrade.requireFactionHere` 与 reducer `SELL_PLANET_GOODS` 共用同一句原因），贸易面板不在势力/跃迁中时只给琥珀色提示、不出卖出按钮。断言：`check-mining.cjs` 的卖出守卫 2 条（不在势力/跃迁中卖不动）+ ⑲ 静态组（机库无贩卖、reducer 走 tradeHereBlock、徽章三种 kind） |
| 极地星球科研回合数"说 3 回合、实际 2 回合" | 动作层提示与面板进度分母读 `tech.researchTurns` 原值，而结算与预告走 `getResearchTargetTurns`（极地 −1） | 全部改读 `colonyTurn.getResearchTargetTurns`（`useColonyResearch` + `ColonyPanel` 三处）。**先问结算那边算的是哪个函数** |
| 停电预告撒谎（保护计数耗尽那一回合） | 预告只判"有没有保护"，不读保护**计数**；结算在计数递减到 0 的那回合会真的停电 | 判定抽成 `colonyTurn.resolveBlackout`，结算与预告共用。**"有没有保护"和"还剩几次"是两件事** |
| 加 import 重复 import 同一符号（TS2300） | 追加符号时文件下方原本已有一行等价 import | 加 import 前 grep 该文件是否已有同一模块的 import；改完检出重复绑定 |
| **出征"回合结束后没开战、界面也没有开战入口"**（2026-08 用户报，1 回合的卡尔戈出征；与 P7 掠夺同一类根因） | `useTurn` 读的是 TICK **之前**的快照，于是 `readyExpedition(state, afterTick=true)` 用"猜一位"（`turnsRemaining <= 1`）代替"已抵达"；TICK 的算式还散在 reducer 里（lib 没有投影函数）。猜一位 = 把抵达判定押在「TICK 与 START_BATTLE 必须同批且真的被派发」上；界面同时因为 `expeditionEtaText` 没有下限而渲染「还有 0 回合抵达」 | `lib/battle/expedition.ts` → **`tickExpedition`（TICK 唯一真值，reducer 与 useTurn 投影共用）/ `expeditionArrived`（`turnsRemaining <= 0`，只看状态）/ `readyExpedition(state)`（删掉 `afterTick` 参数）/ `expeditionView`（界面唯一出口，`turnsRemaining` 显示下限 1）**；`useTurn` 先投影 `tickExpedition`/`tickRaid` 再判；`expeditionEtaText` 内部 `Math.max(1, n)`。断言钉在 check-battle-expedition.cjs 的 [3b]/[3c]/[3d]（投影与 reducer 逐字段一致 / 1 回合出征当回合开战 / 绝不出现「还有 0 回合抵达」/ 与掠夺同时归零两条都对） |
| **"手动点点不了"（点了没反应）**（2026-08 用户报：自动战斗一切正常、手动部署与攻击全无反应） | **组件点击闸门与 DEMO 的"整块棋盘委托"语义分叉**：`BoardSide` 的 `onClick` 首行是 `if (!s.clickable) return`，而 `boardView` 当时只把「待选择候选」与「BOSS 侧合法目标」标成 `clickable` → 玩家侧空格/战舰的 `clickable` **恒假**，手动第一跳就被拦在组件里（reducer / 引擎 / action 派发全是好的）；自动战斗走 `useEffect → sysAction` 直接派发、绕过闸门 → "自动能跑、手动全死"。⚠ 空格当时 `tone='can'` 已高亮（视觉对但点不动），更迷惑 | `lib/battle/view.ts` 的 `boardView`：`clickable` 是**"点得动"**而非视觉分类（tone 只管配色）——己方空格在「已选卡牌 + 玩家回合 + 无 pending」为 true，己方战舰在「玩家回合 + 无 pending」一律 true（**含不能攻击的**，否则信息条说不出"为什么不能攻击"），pending 下己方仍恒 false（铁律③）。断言 = `check-battle-view.cjs` 的 **[3b] 手动操作链** |
| **`useTurn.nextTurn` 的 useCallback 闭包陈旧**（2026-08 用户二次报障：真实存档与测试存档都一样；用户原话"我已经推进了好几个回合了，战斗在哪里"） | 它读状态参数（原名 `_gameState`，看起来像未使用参数），依赖数组却是 `[dispatch, fluctuatePrices, autoSave]` —— 三个引用都稳定 → `useCallback` 永不重建 → 闭包里**永远是首帧状态**（见第三节同名行）。于是 `readyExpedition(投影)` 恒 null、`shouldStartRaid(roll, …)` 恒 false；而 `TICK_BATTLE_STATE` 不读状态、照常派发，倒计时照样减到 **0** 并停在那里，界面又按下限 1 显示 → 看起来就是"一格都没动"。⚠ 两处误导性表象：**① 回合数照加**，所以"守卫把结束回合静默吞了"的推断是错的；**② 显示是 1 而不是 2**，证明 TICK 其实落库了，"TICK 没到 reducer"的推断也是错的 | `hooks/useTurn.ts` → 读状态一律走 `stateRef.current`（每次渲染刷新，**结构性**保证读最新状态，与 `useStableActions` 同一套做法），依赖数组同时保留 `gameState` 把契约写显式；派发计划抽成 `hooks/battleTurnPlan.ts` → `planBattleTurn(state)`（纯函数、不吃随机数），让脚本能用**真实 reducer** 回放整批派发；UI 侧 `endTurnView` 给静默 return 一个可见出口（按钮换「回到战斗」+ 原因）。断言钉在 `check-battle-expedition.cjs` 的 [3f]：结构断言（原生 dispatch / 无 `_gameState` / `stateRef` 刷新 / 依赖含 gameState / 守卫在第一个 dispatch 前）+ 行为回放（倒计时递减、阶段 A 归零转 B、出征归零自动开战、battle 非空时状态逐字段不变且有原因）+ **反向复现**（计划若吃首帧状态则倒计时归零却永不转段） |
| **「上了一艘战舰后指挥度还剩 2/4，却再也上不了任何卡」+ 底部写着「（自动战斗）正在替你行动…」而按钮是「自动战斗」（= 没开自动）**（2026-08 用户截图实证） | 移植时**新加了 DEMO 没有的组件态 `busy`**（"这一跳已派发出去、等状态回来"的节奏位），并把它同时当成 ① 输入闸门（`if (battle.over \|\| busy \|\| battle.active !== 'player') return;`）② 底部文案的分支条件 ③「结束回合」的禁用条件。而 `setBusy(false)` **只写在两条自动推进的 effect 里**（BOSS 回合结束 / 自动战斗出手）→ 玩家在自己回合手动部署一次就 `setBusy(true)`，部署是回合内动作（`active` 仍是 player）、BOSS effect 不触发 → **没有任何代码清它**：之后点谁都被静默吞掉，底部还渲染成"自动战斗正在替你行动"。⚠ 同一形状第三次出现：**同一个值派生了多份判定**（`boardView.clickable` 恒假、机库改名读 `canEdit`）—— 且这一次是"组件态 vs 状态不同源"，脚本够不到、只能靠静态断言钉住 | `lib/battle/view.ts` → **`manualActionView(st, auto)`**（`{ canAct, reason, autoHint }`）："此刻谁在操作"的**唯一真值**。手动输入闸门（`onPoolClick` / `onPlayerSlot` / `onBossTarget` / `endTurn` / `tryResolvePending`）、底部文案、自动提示**五处全读它**；**组件里的 `busy` 整个删除**（组件不再持有任何"谁在行动"的状态）。口径：`canAct = 未结束 && !auto && 无 pending && active==='player'`；被拦时 `reason` **必须非空**（点了没反应是最坏结果）；`autoHint` **未开自动时恒为空串**（渲染串不许撒谎）。断言 = 新增的 `scripts/check-battle-manual.cjs`（静态：代码里不许再有 `busy`／「正在替你行动」只许来自 lib／4 个处理器第一步都读 `manual.canAct`；行为：部署 2 费后指挥度 2/4 那一帧 `canAct` 仍为 true、`autoHint` 为空、`endTurn` 后回到玩家 `canAct` 恢复 true；反向：开自动时 `canAct=false` 且给原因、BOSS 回合/待选择/结束时 `autoHint` 都为空） |
| **灰卡（指挥度不足）点不动 → 该卡的技能在手机上无处可看**（2026-08 用户实测：可上的卡 ✓ 能选中看技能；灰卡 ✗ 只弹一句原因、选不中） | **「能不能读它」与「能不能出它」被合成一个值**：`FleetPool` 把 `playable=false` 的卡设成 `cursor-not-allowed`，`onPoolClick` 首行 `if (!card.playable) { hint(...); return; }` 直接 return → 灰卡永远选不中、信息条永远不显示它的技能；而卡面的 `title` 是**桌面专属的悬浮提示**（手机没有 hover）→ 那张卡的技能在全游戏里**没有任何出口**（铁律①说信息条才是手机端唯一出口） | `lib/battle/view.ts` 的 `CardView` 拆成两个字段：**`selectable`（能不能读 = `!over && active==='player'`，与费用/空位无关）** 与 **`playable`（能不能出 = `canDeploy`）**；`FleetPool` 的 `cursor-pointer` 读 `selectable`、`opacity` 读 `playable`（灰只是"出不去"的视觉，照旧可点）；`onPoolClick` 只过 `manual.canAct` 闸门并**照样选中**（灰卡顺带 flash 一句原因），**出不去改在"点空格部署"那一步拦**并给同一句「指挥度不够（需要 X，现有 Y）」。顺带修掉 `FleetPool` 对已是缩略图路径的 `artSrc` **再套一层 `getThumbPath`** 的重复拼接。断言 = `check-battle-view.cjs` 的 **[3c]**（灰卡 `selectable===true && playable===false`、信息条给出技能全文、`deploy` 被拦且原因非空、可出的卡两个都为 true、模板不许读 `playable` 决定能不能点、不许再套 `getThumbPath`） |
| **文档说"缩略图由脚本生成"，但全仓库（含全部 git 历史）都没有那个脚本** + 大厅 BOSS 头像多套了一层缩略图（2026-08 出战斗美术时发现） | ① `AGENTS.md` 第三节与 `lib/assetThumb.ts` 的注释都写"缩略图由脚本统一生成" → `scripts/` 下只有 `.cjs`，没有任何生成脚本：**这句话是文档撒谎**，迟早会有人手搓一套命名（正是第三列禁止的事）。② `BattleTab.tsx` 的出征列表把 `bossArtSrc(bossId)` 又套了一层 `getThumbPath`，而 `bossArtSrc` 的注释本来就写着"56×56 小图直接用原图"——**同一张图的出口大小在两处被判成两个值**，结果白生成一套没人用的 BOSS 缩略图 | ① 新增 **`scripts/gen-thumbs.py`**（仓库自带 Python + Pillow，不装依赖）：规则**照抄** `getThumbPath`（唯一真值仍是那个函数，脚本不另立命名表），默认目录 = archaeology / expeditions / wonders / buildings / battle，默认宽度按既有缩略图实测（192/480/256/160/192），`--dir`/`--width`/`--force`/`--list` 可调，**默认跳过已存在**（绝不重写既有 31 张 buildings/thumbs）。跑一遍即产出本任务的 53 张（50 舰船 + 3 船坞）。② `BattleTab` 那层 `getThumbPath` 删除（连 import 一并去掉，`noUnusedLocals` 会拦残留），BOSS 头像统一 112px 原图、**省 6 张缩略图**；判据写进 `assetThumb.ts` 注释：出口只有 64px 级的图直接用原图 |
| **战斗文案与实装大面积失同步**（2026-10 排查清单，用户裁定逐项修复）：b1 冻结文案写"随机"、代码按攻击力点名最痛的（topEnemies）；g3 贸易货轮 / r5 黑市走私艇的「+1 指挥度」被下回合开局 `cur = cap` 全量重置**整卡空转**；g2 判据修了一半（`manaBefore` 管道建了、行为表没切，实际要求 ≥6）；y4 两次独立随机撞同一艘（冻结不叠加 → 实冻 1 艘）；h5/p3/b1 引用衍生单位身材的文案还是体 0 时代旧值；m01 召唤物"噬星幼虫"与卡面真名"孢子浮囊"两套名字；m01~m04 个体名（噬星母巢/残响总控/忆潮主祭/旧律裁决官）为上轮方案期**自行设计、未按文档**的遗留，与势力名并存；金币流水 reason 泄漏 `b1` 内部代号 | 方案 B 改属性后引用文案没跟；「本回合 / 给对方」类 +N 天然会被 startTurn 重置；上轮做方案时没按文档来、自行再次设计 | 2026-10 批量修复（**用户授权绕过 carddemo 直改**）：文案与代码逐条对齐；新增 `manaCarry` 指挥度结转（`startTurn` 时 `cur = cap + manaCarry` 后清零）、b1 随机不重复抽取、y4 第二次从未选中目标里抽、m01~m04 显示名统一为势力名（噬星虫群 / 残响智械 / 忆潮灵能者 / 旧律军团）、流水 reason 改用 `lairDisplayName`。**重跑 export-battle-data / verify-battle-data / parity-battle-engine 会红——预期内，勿据此回滚**（pirates.ts / cards.ts / engine.ts 头部已加手改标记；`gainManaFoe` / `topEnemies` 自此无行为消费方，保留作 DEMO 接口面） |

### 10.2 口径补充

- **机库（P6）的四条铁律**：① **技能不上卡面**，机库在标签栏下方留一块**技能详情固定区域**（点选一张卡读全文与数值）——手机端没有 hover，这是机库看技能的唯一出口。拆成四个内部标签后（总览 / 卡库 / 船坞 / 编队），它与「编入当前舰队」操作条一起**在能点卡的三个标签（卡库 / 船坞 / 编队）里渲染同一份**（总览不点卡，故不渲染）；② **动作不可用必须写明原因**（文案来自 `lib/battle/hangar` 的 `reason`，不是只置灰，也不能只有 `title`）；③ **出征中的舰队要有明显标记**，且该队编成/改名/打标签/删除**全部禁用并给出同一条原因**（`canEdit=false`）；④ **卡库网格与编成清单都遍历完整数组**，不许 `slice`/`filter` 静默截断（机库最容易犯：只渲染"可编的"等于把信息藏起来）。**"测试用：填入示例舰队"按钮属卡库，在机库页签**（P8 船坞上线后连同 `DEBUG_FILL_SAMPLE_LIBRARY` 一起删）。
- **卡牌战斗的三条铁律**（都是 DEMO 踩坑换来的，改动前先读 `carddemo/README.md`）：① **信息条是手机端看技能的唯一出口**（卡面只放名字/系列·稀有度/攻盾体与费用，**技能不上卡面**）；② **攻击状态必须三重区分**（可攻击 / 已攻击 / 不能攻击+原因），且**不是这一方的回合时不显示状态**；③ **待选择时只有候选可点**（点本体无效）。
- **「能不能读它」≠「能不能出它」**（通用口径，卡牌战斗只是第一个踩到的）：**可点选（读）**与**可执行（出）**必须是两个值，**合成一个值的后果是信息在手机端彻底没有出口**（`title` 悬浮提示在触屏上等于不存在）。判据：① 一个入口"点得动"只取决于**此刻该不该让玩家操作**（不是费用/资源/上限）；② 资源/上限/条件不足一律推迟到**真正执行那一步**拦，并**写出中文原因**；③ 渲染给玩家的文字不许比状态更乐观（未开自动就不许说"正在替你行动"）。同类先例：`boardView.clickable`（点得动 ≠ 视觉分类 tone）、机库改名（按钮读 `canRenameFleet`，不是 `canEdit`）、`endTurnView`（静默 return 改成按钮换文案 + 原因）。
- **「谁在操作」这类判定不许放组件态**：组件态的库存活（`setXxx(false)`）只在某几条 effect 里，一旦那条 effect 不再触发就**永久卡死**，而且脚本够不到（`check-battle-*` 全是纯函数层）。凡是"能不能操作 / 显示什么"的判据，一律进 `lib/**` 做成纯函数模型（如 `view.manualActionView`），组件只渲染；组件里剩下的 `useState` 只许是**选择态与临时提示**（`selCard` / `selUnit` / `flash` / `auto`）。

- **黑市受迷雾约束**（`TradePanel` 黑市势力选择器）：未探明势力只显示 `?` 锁定占位，不露名称/特产/市场价——与「势力列表」同口径（`lib/galaxy/knowledge.getKnownFactionIds`）。这是第三节迷雾条目的适用面，不是例外。
- **饥荒减半（`famineHalveGold`）消费点补齐**：除股息/誊录仪/招财猫/投资收益/打探/事件外，还有**声望被动收入**（`factionTurn.applyPassiveIncome`）与**量子生物反应器转化**（`useModule`，文案标注"（饥荒减半）"）。**新增任何金币收益都要问一句"饥荒时该不该减半"**。
- **旧投资系统已退役**：`invested` 不再有写入点（读档时一次性折成声望后清零），`shipTurn` 的"投资收益/档位6补给"分支与总览的投资区块已删除；投资回报统一走 `REPUTATION_TIERS` 被动收入与买价折扣。

- **星产建筑（M2，B35~B44）的口径与读取点**（2026-12 落码）：
  - **唯一判据** = `lib/colony/starBuildings.isStarBuildingActive(colony, defId)` = **已建成（`BuildingInstance.active`）+ 已入驻（`assignedPop >= BuildingDef.minPop`）+ 本回合供料到位（`starved !== true`）**。别处不许自己看 `active` / `assignedPop` / `starved`。
  - **结算顺序固定：先扣星产 → 再算效果**。`lib/mining/miningTurn.processMiningTurn` 的 ⑤ 段（产出 ④ 之后）按 `ctx.starBuildings` 扣料并返回 `starBuildingFed: Record<defId, boolean>`；reducer 的 `TICK_MINING` **唯一写回** `colony.buildings[].starved = !fed`，并写「星产建筑停摆 / 恢复」事件。效果读取者在同一批里都晚于它（`useTurn` 先 `TICK_MINING`，再 `FUNCTIONAL_UPDATE` 里跑殖民地/船坞）。
  - **每回合消耗** = `starBuildingUpkeepOf(def)` = `floor((outputMin+outputMax)/2)`（§15.2：2~4→3 / 3~5→4 / 4~6→5 / 2~3→2 / 1~2→1）。**不要在建筑数据里再写一份消耗表**。
  - **10 个效果各自的读取点**（改效果只动这一处，且都读 `isStarBuildingActive`）：
    B35 跃迁 −1 → `lib/galaxy/travel.getTravelReduction`（`STAR_TRAVEL_TURN_REDUCE`，并入现有减免链，合计后 `Math.max(1, …)`）；
    B36 特产卖出 +10% → `lib/turn/tradePrice.getSpecialtySellRevenue` 的第 6 参 `colony`（`STAR_TRADE_SELL_PCT`，与反垄断/套利/贸易枢纽同一乘区，末尾一次 round）；
    B37 食物 +30% → `lib/colony/economy.computeColonyEconomy` 的 `sources.starPct`（`EcoSourceField` 新增 `starPct`，`ECO_SOURCE_FIELDS` 显示名「星产建筑」，四个 `sources` 字面量必须写全该键）；
    B38 船坞同时建造 +1 → `lib/battle/shipyard.maxConcurrentBuilds(state)`（**三处读取全走它**：`enqueueStartsNow` / `advanceQueue` 第 4 参（`useTurn` 传值）/ `queueView`；常量 `MAX_CONCURRENT_BUILDS` 仍保留为基础值 2）；
    B39 建筑与造船成本 −10% → `lib/colony/costs.getBuildingCostMult`（`STAR_BUILDING_COST_PCT`）+ `lib/battle/shipyard.buildCost(cardId, colony?)`；**返还 `getBuildingRefundProfile` 也走同一 profile**（返还比例 0.4/0.7 远低于实付，不构成"建了拆"套利，实测每轮净亏 ≥50%）；
    B40 建筑工期 −1 → `lib/colony/costs.getBuildingTurns`（`STAR_BUILDING_TURN_REDUCE`，下限 1）——**`colonyTurn` 的建造进度推进也必须调它**（此前那里手写 `def.buildTurns + turnDelta`，只改 costs 会出现"显示 2 回合、实际 3 回合"）；
    B41 本体血量 +5 → `lib/colony/starBuildings.playerBodyHp(base, colony)`（`STAR_BODY_HP_BONUS`）→ reducer 四处建场都传 `createBattle({ bodyHp })`（出征/掠夺防守/矿区/悬赏 `createBountyBattle` 第 4 参）；**建场时定死，战斗中不追溯**（§15.3 战斗类例外），`engine.createBattle` 的 `opts.bodyHp` 与 `carddemo/engine.js` 同步；
    B42 所有星产 +1 → `processMiningTurn` 的 `ctx.outputBonus`（reducer 用 `starOutputBonusOf(colony)` 算；与殖民地 +1 并列，都是 `Math.max(1, rolled + bonus)` 的一部分）；
    B43 电力消耗 −20% → `economy.computeColonyPower` 的 `starUsePct`（`STAR_POWER_USE_PCT`，**不许并进 `l21Pct`**——ColonyPanel 把 l21 显示成「L21 -X%」；与 l21 相乘、只 ceil 一次）；
    B44 星产库存上限 +20 → `hasOutpostOf(colony)` → `getStockCap(def, hasOutpost)`（`OUTPOST_STOCK_BONUS`）。
  - **星产成本**（`BuildingDef.costGoods` / `ResearchTech.costGoods`，可选字段）：校验/扣减唯一真值 = `lib/mining/miningTurn.firstMissingGoods(goods, cost)` / `payGoods(goods, cost)` / `formatGoodsCost(cost)`；调用点 = `useColonyBuildings.buildColonyBuilding` 与 `useColonyResearch.startResearch`（**先校验再扣，返回时必须把 `mining` 一起写回**，漏写会白扣）。星产**不计入取消/拆除返还**（§12.7 S2）。
  - **面板与预告**：建筑卡片读 `starUpkeepView(colony, goods, defId)`（`status: unbuilt/unstaffed/starved/running` + 「消耗 X/回合 · 库存 N · 可维持 M 回合」+ `<2 回合或停摆标红`）；`nextTurnHints` 的 A0c 段读 `starUpkeepViews`（停摆 danger / 下回合将停摆 warn）。科技卡片显示 `costGoods`（不足标红，与科研点**一起显示**）。
  - **存档**：`BuildingInstance.starved` 是**可选字段**，`colony.buildings` 整体入档 → **不升 `SAVE_VERSION`、不需要迁移分支**（与 `Stock.delisted` 同规矩）；`costGoods` 是纯数据字段，不涉及存档。
  - **美术（共 30 张，统一 WebP，2026-12-08 已全部落位）**：星产图标 10（120×120 透明底，`public/planet-goods/<id>.webp`，唯一出口 = `data/planetGoods.getPlanetGoodIcon`，缺图回落色块+首字）+ 建筑图 10（400×400，`public/buildings/B35~B44.webp`；既有 B1~B34 仍是 JPG，代码 `lib/colony/starBuildings.getBuildingArtSrc` 分流）+ 科技图标 10（300×300 满幅插画，`public/techs/T37~T46.webp`）；建筑缩略图 160×160 由 `python scripts/gen-thumbs.py` 生成，**科技图标不生成缩略图**。T37~T46 已于 2026-12-08 换稿，与既有 42 张同为满幅插画风格。

- **股票休市（2026-12 用户裁定，尾数 3/4/7/8）**：第 N 回合结束时若 `N % 10 ∈ {3,4,7,8}` → 该回合是休市日：**不结算股价、不掷退市骰、禁止买卖**；原料与产品**不**休市。唯一判据 = `lib/turn/priceFluctuation.isStockMarketClosed(fromTurn)`（`fromTurn` = **正在结束的那一回合**，由 `useTurn.fluctuatePrices(fromTurn)` 显式传入 —— 波动在回合 +1 之后才派发，`prev.turn` 已是 N+1，**不要写 `prev.turn - 1` 猜**）。配套：`nextStockOpenTurn`（「第 N 回合开市」文案的唯一来源）、`getStockDayChange`（股票列表涨跌列唯一真值，休市日返回 `closed` 让 UI 显示「休市」）、`getStockTradingBlock`（休市禁买卖，`useStock` 买入/卖出守卫与面板禁用态共用）。休市日 **`prices` 一个点都不写**（"数据不变"的字面口径）。⚠ 数值影响（蒙特卡洛：100 股 × 100 回合 × 6 seeds）：结算次数 100→60，全市场退市事件 6.35→3.65（−42%），单只股票退市概率 5.9%→3.5%，长期价格分布（p10 / 中位 / p90）基本不变 —— **单次结算的风险没变，减少的只是掷骰次数**。⚠ 供需因子 `calculateDemandEffect` **恒为 0（死代码）**：买卖记账写的是点击那一刻的回合 N，而它读到 N+1；且买入侧取的是**总持仓**、没有上限（100 股 +2%、1000 股 +20%）—— **不要"顺手修"**（一修就是"大额买入→次日卖出"的印钞机），要启用须先做「当回合买入量 + 单回合效应上限 + 只作用于下一开盘日」。⚠ 休市只拦**交易所撮合**（`useStock` 的买卖），**不拦**股票事件的公司行为/场外处置（见下一条"股票事件"）。
- **装置 / 产品配图路径（唯一真值）**：`lib/moduleArt.ts` → `getModuleArtPath` / `getModuleArtThumbPath`（`public/modules/<id>.webp` 1440×300；手机 `<picture><source media>` 读 960×200 缩略图）；`lib/productArt.ts` → `getProductArtPath`（`public/products/<id>.webp` 256×256，出口 ≤48px ⇒ **不出缩略图、组件也不许套 `getThumbPath`**）。组件里不许自己拼路径（与 `lib/galaxy/nodeImage.ts` 同一纪律）。

- **股票事件（2026-12，四张卡 · 唯一允许改持仓的事件）**：`category: 'market'`，数据 `data/stockEvents.ts`（m01 个股暴雷 / m02 行业危机 / m03 监管罚单 / m04 停牌），**结算唯一入口 = `lib/turn/stockEvents.ts`**（`applyStockEffect` / `pickTargets` / `getStockFreezeBlock` / `getHoldingsSummary`）。抽取规则：**只有持仓市值 ≥ 事件 `requiresHoldingsMin` 才进池**，且抽事件时有 25% 概率优先抽市场事件，四类权重 `STOCK_EVENT_WEIGHTS` = 40/20/25/15。档位与期望：m01 −100/−40/−30/+10（5/40/50/5%，期望 **−35.5%**）、m02 −100/−80/−50/+15（10/35/45/10%，期望 **−59%**）、m03 认罚固定 −10% 市值 / 上诉 15% 免罚、50% −20、30% −50、5% −70（期望 −28.5%，**刻意弱于认罚 = 贪心陷阱**）、m04 停牌 3/5/7 回合（50/35/15%）或 80% 折价清仓。设计铁律：① m01/m02 **不给"立刻逃跑"选项**（否则理性玩家永远卖，事件退化成 3% 手续费税）；② 目标一律"持仓市值最大的一只/板块"（惩罚集中，奖励分散）；③ 停牌只锁**卖出**，用 `Mothership.stockFreeze`（stockId → 解冻回合，`currentTurn < 解冻回合` 即停牌），随 ships 整体入档、旧档缺省 `{}`、**不升 saveVersion**；④ 股票事件**不参与**跃迁者闪避（resources 为空 → `isPenaltyEvent` 为 false）；⑤ 罚金/折价卖出会动金币，`useEvent` 里补 `pushGoldLog('股票事件结算')`。UI 出口：市场事件卡顶部显示"当前持仓 N 只 / 市值 X"、选项描述里写死档位概率、结果卡显示 `stockSummary`、股票列表与交易面板显示「停牌 N 回合」并禁用卖出。⚠ **与休市的边界（2026-12 定稿）**：股票事件是**公司行为/场外处置**，不经过交易所撮合，**休市日照常触发与结算**——m04「折价转让」= 场外转让、m03 罚金 = 监管强制扣缴、m01/m02 减股 = 公司行为/板块重估；休市只拦 `useStock` 的交易所买卖，两边互不覆盖。⚠ **m03 与破产（2026-12 用户裁定"按现在的机制"）**：罚金只吃「金币 + 按现价强平持仓」，强平**可处置停牌股**（否则 m04 停牌 + m03 罚单会成无解连招），且罚金上限 ≤ 持仓市值的 70%、强平最多卖到 100% 市值 → **金币不会变负，不会触发破产倒计时**；不要改成"欠款负数"（那会让随机事件可能直接结束一局）。停牌与休市叠加时两道守卫各给各的原因（`sellStock` 先判休市、再判停牌），面板会同时显示两条提示（都是真的，不合并）。⚠ **卡片要点名目标**：描述里的 `{stock}` / `{sector}` / `{count}` / `{value}` 由 `formatStockEventText` 用**当前持仓实时替换**（目标由 `describeStockEventTarget` 算），顶部再显示 `formatStockEventTargetLine` 的「本次涉及：…（占持仓 X%）」。**实时算而不是抽取时锁死**：效果在点击那一刻才结算，展示与结算必须同源；玩家中途卖掉重仓股，卡片会跟着改口（不会"说扣 A、实际扣 B"），卖光则事件空转（结算摘要写"没有相关持仓"）。

- **12 张玩家卡的 2026-12 用户表格口径（`docs/战舰属性表.xlsx` 黄格）**：h5 `入场：相邻友舰赋予锁链`（新 api `taunt(u)`）、h7 `回合开始：本体 +5 结构 / 其余友舰回 1 盾；抵挡一次被击毁的伤害并满状态回复`、i2 `受到攻击时攻击 +2（可累计）`（`kw.hitAtk`，取消原狂怒）、i3 本体伤害 2→3、i6 亡语 2→3、i7 **8/8** + `pierce`+`brk`（取消 recoil）、p5 复制范围 `any`→**`enemy`**、p6 护盾加成 2→1、p7 控制阈值 4→5、g1（**费用保持 1**）`入场：敌方指挥度停止增长 1 回合`（`api.holdFoeCap()`）、g2 加攻 1→2、g4 `入场：敌方下回合指挥度固定为 2`（`api.fixFoeCap(2)`，取消 `capUp`）。
  ⚠ **h7 的"抵挡致死伤害"必须挂在 `damageUnit`**（所有伤害的唯一入口：攻击 / 技能 / AOE / 反噬 / 亡语都过它），**不要再写回 `attack()`** —— 2026-12 先按"只挡攻击"落地、随后用户裁定"任何致命伤害"，根因就是判定挂错层。它一次性（`u.guardUsed`）、回满 `shield/maxShield` 与 `structure/maxStructure`、**不溢出**（`overflow: 0`，贯穿不打本体）、**非致死的伤害不消耗**。
  ⚠ **g1 / g4 的指挥度压制** = `BattleSideState.capHold` / `capFixed`（**运行期**、不入档、各活 1 个回合），在 `startTurn` **算完正常 cap 之后**覆盖；**两者同时存在时 `capFixed` 优先**并把 `capHold` 一并清掉；g1 语义 = "**沿用上一回合的 cap**"（不是清零），日志写「本回合上限 X，本来会到 Y」。
  ⚠ **i2 的受击加成不进同一次攻击的互伤**（`retal` 在伤害前快照）；被这次攻击击毁则不触发；叠加**无上限**（卡面"可以累计"）。
  ⚠ 两个新关键词**必须有场上徽章**（`view.unitView` 的 `badges` + `BoardSide.badgeClass`：`hitAtk`「受击+N」/ `guardOnce`「免死一次」→ 用过变「免死（已用）」），否则只有日志、玩家会漏（与 §九「注释里写了 ≠ 代码里有」同族）。
- **战舰技能有效性测试 = `carddemo/skill-validity-test.js`**（`node carddemo/skill-validity-test.js`）：遍历 `E.CARDS` **全部卡**（不手写清单），逐张摆场触发技能、断言**可观测变化**（攻/盾/结构/场上数/本体血/指挥度/墓地/关键词行为）；有 fx 的卡用"临时摘掉 fx 做对照 + 比对整场快照"，随机目标用多 seed 取并集；结果写 `carddemo/_skill-validity-output.txt`。**改任何卡的技能后都要跑它**（与 `rules-test.js` 互补：那边钉单条规则，这边保证"每张卡都真的有点用"）。

### 10.3 本轮登记的单点魔法数（改前先出前后对比表）

政策时长 3~5 回合（`factionTurn`）、合同档位表 `[16, 26, 30000, 40000]`（`contracts.ts`）、声望阈值表（`factions.REPUTATION_TIERS`）、`RECRUIT_BASE_COST=2000`、`BLACKOUT_GUARD_TURNS=10`、`PRODUCT_SHELF_LIFE=3`、市场区间 500~800 / 500~700、股票费率 3%（万众一心 1.5%、黄金集团 0）、`EXPEDITION_UNLOCK_COUNT=12`、`GOLD_LOG_LIMIT=200` / `EVENT_LOG_LIMIT=100`、考古成功率常数（第七节）、`BOUNTY_REST_TURNS=6`（雇佣兵协会全局休息，`lib/turn/bounties.ts`；**取代**已退役的「每头目 10 回合冷却」）、老巢清剿冷却 10 回合（`lib/battle/lairCooldown.ts`）、敌方卡掉落权重 白 100 / 蓝 45 / 紫 15 / 橙 6（`lib/turn/bossDrops.ts`）。

**雇佣兵四头目 + 老巢 b3 的数值（2026-10 方案 A + 方案 B，勿随手改）**

⚠ **2026-10 追加：AI 攻击段已改成「斩杀优先」**（`aiTurn` 里、部署与待选择之后：对方无锁链且本回合全军总攻 ≥ 对方本体 → 全军打脸）。这条对**双方**生效，所以下面这张表是"旧 AI"的历史值，**不能当现行难度**：新 AI 下 AI 对 AI 只剩 m04 39 / m05 45 / b3 45 / b5 37 / b4 12 / m01 7 / m02 5 / m03 5 / b2 6 / b1 0（raid 100）。**玩家侧本来就是同一套 AI，所以它现在既是"更会收尾的 BOSS"，也仍是"不会算交换的 BOT 玩家"**——这张表只能当相对比较，不能当真人胜率；玩家 AI 计划删除，之后需要"人形替身"或实机验证。

⚠ **前提：敌人卡必须是 `docs/03` §4.2~§4.5 那一套**（24 张的名字/属性/稀有度/kw·fx 照表）。曾经发生过"24 张卡被重新发明"的事故（1 费 4/5/2、6 费 2/2/2 过载 2 之类）→ 在错卡池上调了一整轮参 ✗，教训：**验收卡牌不能只看数量/系列/稀有度分布，必须与设计表逐张对属性**。
⚠ **敌池不是"每支 18 张"了（方案 A）**：**m01 / m04 = 12 张（6 张卡 × 2 份）**，m02 / m03 = 18 张（6×3）。池容量仍是这批头目最强的单一杠杆：24 张时 m01 0% / m04 13.7%，12 张时 65% / 93%（starter 26）。**调难度先动池容量，别先动技能/血量。**
⚠ **实测口径（方案 A 起）**：两套基准编队 = **starter 26**（设计口径，`FLEET_STARTER`）与 **满编 30**（`STARTER + i2/c3/i4/i5`，4/5/8/4/6/3，保留重复）。**旧表的 mid / full（按身材取 top26/top30）已弃用**——那套"满编"其实是 33 张里按身材删 3 张，曲线畸形、结果反直觉。主表脚本 `scripts/sim-boss-winrates.cjs`（`node --import ./scripts/register-ts.mjs scripts/sim-boss-winrates.cjs 300 [seed起点]`）。

⚠ **方案 B（2026-10 用户定，两条一起才成立）**：
① **11 张「体 0」卡全部改成「体+1 / 盾−1」**（总耐久不变，卡面不再出现体 0）：`i1/r1 2/0/1 · r2/t_claw/t_grunt 1/1/1 · r4 2/1/1 · r6 4/1/1 · q1 2/1/1 · t_monk 1/0/1 · t_mirage 3/1/1 · t_wreck 2/0/1`。
② **击毁判据从「结构≤0 且 盾≤0」改成「结构≤0」**（`damageUnit` 的 `destroyed` 与 `cleanup` 两处同源）：护盾只吸收普通伤害，**破甲/神罚打穿结构就直接击毁**（用户原话："破甲/神罚当初就是为了对付高盾低体"）。原「无视护盾打零结构直接击毁」的特例已删（规则本身覆盖）。
⚠ **只做①不做② = 零平衡变化**（实测 11 个敌人 × 2 套编队，22 格与改前完全一致）；只做②不做① = 体 0 的卡在出生瞬间就死，**绝对不行**。**①+②一起，实际影响只有"破甲/神罚变处决"**：m01 因为神罚能处决它的场，从 65% 涨到 95%（它现在是这张表里最轻松的一支）；b3 因为海盗池的 r6 破甲能处决玩家单位，从 81.7% 掉到 69.3%。
⚠ **`damageUnit` 别再加"零结构"的特殊分支**：判据只有一条（结构≤0），加第二份判据就会分叉（这次就是靠删掉旧特例收敛的）。

| 头目 | 血 | 技能（机制） | 实测胜率（starter / 满编30） | 均值 | 均回合 |
|---|---|---|---|---|---|
| m01 噬星虫群 | **24** | 开场自带 **1** 艘 `q1`；每回合末不足 2 艘补 1；**敌池 12 张** | 95.0 / 100 | **97.5%** | 10.4 |
| m02 残响智械 | 32 | 每回合开始全体攻 +1（**上限 2 层**）+ 给结构最低的补 1 盾 | 72.7 / 89.0 | **80.8%** | 11.3 |
| m03 忆潮灵能者 | 28 | 每回合开始**随机冻结玩家 1 艘** | 100 / 100 | **100%** | 13.2 |
| m04 旧律军团 | **24** | **开场一次性：己方全体护盾 +2**（首回合铺的那批）；**敌池 12 张** | 74.3 / 57.3 | **65.8%** | 8.7 |
| b3「深海阎王」巴罗萨 | 30 | 本体 ≤**22** 时全体己方 +4 攻（仅一次）；**每 3 个 BOSS 回合**玩家本体 −1 | 69.3 / 75.3 | **72.3%** | 12.7 |
| b5「苍白歌者」塞壬 | 30 | **每 2 个 BOSS 回合**：对随机一艘玩家战舰 1 点伤害（不打本体） | 76.7 / 76.7 | **76.7%** | 11.0 |
| b2「黑寡妇」玛拉 | 30 | （未改）回合末补到 3 艘 + 全体 +1 盾（上限比原始高 2） | 59.7 / 92.7 | **76.2%** | 16.8 |

- **难度梯度（方案 B 后）**：m01 97.5%（最轻松）> m02 80.8 ≈ b5 76.7 ≈ b2 76.2 > b3 72.3 > **m04 65.8（那一个 60）** > 其余 100。
- ⚠ **m01 现在没有中间档**：神罚能处决它的场之后，唯一能拉动它的旋钮是"起手几艘 q1"——1 艘 = 95/100，2 艘 = 30/34.7，池 18 = 32.7/42.7。**±1 盾 / ±4 血都无效**（q1 2/2/1 与 hp 36 实测都是 95/100）。要它变难只能重做 kit（例如把 q1 的亡语改成"召唤 1 艘"或给池子加结构），不能靠微调。
- ⚠ **m02 的"上限 2 层"是数字上的上限，实际只生效 +1**：第 1 层落在 BOSS 首次铺场之前（空场，`bossTurnStart` 早于 `aiTurn` 部署）。**如果以后修这个空场 bug，m02 会变强，必须回来重标上限**（否则胜率会从 72.7 掉回 60 附近）。
- ⚠ **m04 的 +2 是"阶跃"不是"旋钮"**：同一条技能 +1 盾实测 **0/300 局变化**、+2 直接翻 102/300 局（starter 58.7% → 74.3%）。原因是首轮那一笔交换（传令官 4 盾/6 盾 vs 圣龛战列舰）正好卡在阈值上。**别再拿 ±1 盾去微调它**。
- ⚠ **b3 的 +4 攻只值 ~6 点**（关掉 +4 只回到 50%），难度几乎全在"本体 −1"的时钟（关掉时钟直接 100%）。所以这次是时钟降速（每回合 → 每 3 个 BOSS 回合）+ 阈值 25→22，+4 保留。**别只调 +4 的数值，它不决定成败。**
- ⚠ **b2 的新手列 59.7 是"钩爪墙 + 回合上限"造成的**（均 16.8 回合）；满编 92.7。**别用 hp 去压它**：hp 26 → 52/97.3、hp 20 → 70/98.7，都是拿满编的体验换新手列。
- **旧表的数（m01 39.7 / m02 55.2 / m04 61.8 / m03 99.3）作废**：那是 mid/full 用"按身材 top30"跑出来的，且 m04 当时技能空转。
- **到此为止，后续以实机手感为准** ✓ —— 模拟用的是 `autoTurn` 自动对局（不会弃牌/留费），与真人强度差异大。
- ⚠ 源码级断言：m02 的层数 / m03 的冻 1 艘仍在 `bossTurnStart` 里（未导出）；`check-mercenary` 的 [15b] 只对 m04 的"盾不再增长"做行为断言；`carddemo/rules-test.js` 的 [1] 现在断言的是「结构≤0 即击毁」（体 0 的旧断言已删）。

**两条待产品决定 / 约定（2026-10 记）**

- **高影响事件是否置顶或高亮**（殖民地被掠夺、悬赏完成这类）：现状**只在事件记录里**（面板只显示最近 30 条，可能被同回合其它日志挤出视野）。可选方案：① `eventLog` 加 `pinned` 标记并单独置顶一行（要动存档形状）；② 结算当回合在战斗页签顶部给一次性横幅（`eventLog[0].turn === state.turn` 判断，**不新增存档字段**，推荐）；③ 只给这两类事件加粗配色。**都没做，等用户定**。
- **`_*.md` 是"一次性交接物"**：为把改动落到工作区外（`carddemo/`、`docs/`）而临时生成的补丁文档，**落地即删、不入库**；对应的可复现脚本（`scripts/apply-a3-demo.py` / `scripts/apply-bounty-rest.py`）**留在 `scripts/`**，它们是"补丁怎么落下去"的唯一记录，幂等且重复跑无害。

**掠夺循环（P7，全部在 `lib/battle/raid.ts`）**：触发概率 `RAID_CHANCE=0.08`、预警窗口 `RAID_WARNING_TURNS=5`（§10.2 原文「5 回合后掠夺成功」）、**抵达后待战窗口 `RAID_ARRIVED_TURNS=5`（2026-08 用户口径；与前者语义不同、故意分成两个常量）**、免疫 `RAID_IMMUNE_TURNS=20`、触发门槛 `RAID_MIN_SHIPS=10`（卡库战舰数）、1-2 支的 `RAID_SQUAD_SPLIT=0.5`、**防守合并池无上限**（2026-12 用户裁定 B：「掠夺嘛…自己准备的充分无可厚非」—— 所有带防守标签的舰队**全数参战**；旧常量 `RAID_POOL_CAP=30` 已删除，`BATTLE_TUNING.fleetSize` 只表示**单队编队上限**，两者别混用）。
**本体血量口径（2026-10 用户裁定，两处一起改的）**：① 玩家本体结构值 **15 → 25**（唯一真值 `data/battle/tuning.ts` 的 `bodyHp`，引擎与组件全动态读）；② **2 支掠夺队连打的第二场血量回满**（gameReducer 的 END_BATTLE 第二场建场**不再覆盖** `body`——覆盖旧"一条血不重置"的 2026-08 口径；第一场幸存舰带进第二场不变）。⚠ 平衡影响：所有战斗玩家存活能力 +10 血，附录难度胜率表全部作废（本就标了"旧 AI 历史值，不能当现行难度"）。
**掠夺队三条裁定（用户 2026-08，优先于 §10.2 原文）**：
① **掠夺队永远存在** —— §10.2 的「从尚未被打败的海盗星系里取（全部打败后不再有掠夺）」**不再实现**（"星际海盗不可能打光"）：`shouldStartRaid` 的四个条件（≥10 舰 / 有殖民地 / 没有在途掠夺 / 不在免疫期）里**没有任何一条**与老巢进度有关，**也不要再加**这道门槛。
② **老巢打光只改名「海盗残兵」** —— 新增存档字段 `defeatedLairs`（`PirateBossId[]`，**SAVE_VERSION 5 → 6**，旧档兜底 `[]` = 一个都没打败）；**写入点唯一** = `hooks/gameReducer.ts` 的 `END_BATTLE` **出征战胜利**分支（判据 = 既有的 `battle.winner === 'player'`，与发奖同一次胜负判定，**不新造一套**），幂等走 `lib/battle/raid.recordDefeatedLair`（已在账本 → 原样返回同一数组；非老巢 id 不记）。**命名唯一真值 = `lib/battle/raid.raidEnemyName(state)`**：平时「海盗旗舰（掠夺队）」（字符串取自 `PIRATE_BOSSES.raid.name`，**不另抄字面量**）、**5 个老巢全被打败后**「海盗残兵」（`RAID_REMNANT_NAME`）。⚠ 判据**数据驱动**：`LAIR_BOSS_IDS_FROM_NODES` = `GALAXY_NODES` 里带 `pirateLair` 标记的节点（**不硬编码 5**）。⚠ **大厅与战场同一份**：大厅卡片 `raidCardView(state).enemyName`（标题行 / 预告行都用它）与战斗界面 BOSS 面板（BattleTab 下发 `raidCard.enemyName` → BattleScreen → BossPanel 的 `nameOverride`）读同一个函数，**组件里不许再写一份名字规则**。引擎自己的战况日志（`BOSS：<名字>`）仍用生成数据里的静态名（逐字对齐 DEMO，对拍脚本按它断言），不受影响。
③ **掠夺队自有卡组 15 张**（减半）且构成本身更偏低阶 —— 数据 = `data/battle/pirates.ts` 的 `RAID_POOL`（由 `scripts/export-battle-data.cjs` 从 DEMO 的 `RAID_POOL` 导出，**勿手改生成物**）；引擎只在 `bossId === 'raid'` 时用它（DEMO 与 `lib/battle/engine.ts` 是同一处分支），5 个老巢仍用 30 张的 `PIRATE_POOL`。

| 池 | 张数 | 构成 | 最高费 | 总战力 Σ(攻+盾+体) | 总费用 Σ费 | 实测下场舰数（20 seed 均值 · 新手编制） |
|---|---|---|---|---|---|---|
| 老巢 `PIRATE_POOL`（b1~b5） | 30 | r1×4 r2×3 r3×3 r4×4 r5×3 r6×3 r7×3 r8×2 r9×4 r10×1 | 6 | 216 | 85 | 30 |
| 掠夺队 `RAID_POOL` | 15 | r1×4 r2×3 r3×2 r4×3 r5×1 r6×1 r7×1 | 4 | 65 | 27 | 15 |

⚠ 两池都「用光不补充」，所以最后一列 = **玩家一局实际要打掉的敌舰数**（15 vs 30，正是"减半"）；掠夺池还砍掉了 r8 海盗头目舰 / r9 嗜血旗舰 / r10 深海阎王号（召唤 / 亡命 / 锁链+贯穿）三个强点，总战力与总费用各降到老巢池的 30% / 32%。要调只改 **DEMO 的 `RAID_POOL`** 再重跑导出与 `node scripts/check-battle.cjs`。
**掠夺损失口径（2026-08 用户裁定，优先于 §10.2 原文）**：只扣 **金币 = 持有量 20%** 与 **原料 = 各自持有 1/3（四舍五入）**，**不动星尘**（§10.2 原文含星尘，已被用户覆盖）。常量：`RAID_LOOT_GOLD_RATIO=0.2` / `RAID_LOOT_MATERIAL_RATIO=1/3`，都在 `lib/battle/raid.ts`，各自一行可改。
**船坞与科技（P8）**：三级船坞 B32/B33/B34 电力 **6 / 10 / 18**（§11 #16，从 `def.powerConsumption` 真进 `computeColonyPower`）；单舰造价基准 白 2000+20+5硅片 / 蓝 6000+100+20硅片 / 紫 15000+300+5量子簇 / 橙 50000+800+10暗物质+10量子簇；基础工期 1/2/3/4 回合；**同时建造 2 艘 + 排队无限**（§11 #5）；稀有度→船坞等级 白1/蓝2/紫3/橙3；科技 T28–T36 共 9 个（科研点 400/1200、2/3 回合）。新增存档字段 `buildQueue`（`SAVE_VERSION 3→4`）。
⚠ **「卡牌系数」是"文档无值"的占位**：V1.5 全文**没有**这一列（grep「系数」零命中）。现取 `max(0.7, round2(1 + (cost − 3) × 0.1))`，锚点是"3 费 = 1.00，正好等于 §8.3 的稀有度基准表"。要改只改这一个函数。
⚠ **每级船坞 `maxCount: 1` 也是文档没写的判断**（三级覆盖低级产出，重复建造无意义）；文档未给船坞的殖民地等级/科技前置 → 未加额外门槛。
⚠ **「船坞入驻才开工」也是"文档无值"的判断**（§8.2 只给了入驻人口列 = `BuildingDef.minPop`；§8.3 通篇没写"开工要不要入驻"）：照**既有模型**办——船坞与其它生产建筑**同口径、同字段**（`assignedPop ≥ minPop`，判据在 `economy.ts`）。唯一真值 = `lib/battle/shipyard.dockStaffGate` / `dockStaffed` / `dockStaffText`，**UI 只渲染 `canBuild` 给的 `reason`**。**口径：等级 ≥ 需要级的船坞里有一座入驻达标即可**。⚠ 入驻**不算** `lockGate.unlocked`；**没入驻 = 按钮禁用 + 一句话原因，不是卡片消失。**

**掠夺奖励与掠夺损失（`lib/battle/rewards.ts` / `lib/battle/raid.ts`）——用户 2026-08 裁定（优先于原占位）**：
① **原料 = 随机 40 个**（`RAID_REWARD_MATERIAL_AMOUNT = 40`，覆盖原占位 5；文案里的数量由该常量拼出，改它文案自动跟着变）；
② **声望只给已探明的势力** —— 候选**只**来自既有唯一真值 `lib/galaxy/knowledge.getKnownFactionIds(ship)`（与黑市 / 势力列表同雾），**不许自己写过滤**；**一个已探明势力都没有时不发声望，回退到金币**（`kind: 'gold'` + `RAID_REWARD_GOLD`，绝不发一条空奖励；旧口径「某个势力的声望 +5」已整条删除）；
③ **掠夺结算的显示出口 = 事件记录**（用户 2026-08 最终口径，原话：「是不是就相当于事件记录了，那干脆不要再战斗页签加东西了，直接放事件记录好了哇，打赢也一样。」）：
  · **2026-10 更新**：结算画面**另有一份**运行期明细「本场得失」（`battle.settlement`，挂在 `battle` 上、
    不进存档、随战斗一起消失；写入点 = gameReducer 的 `makeSettlement` / `withSettlement`）→
    **两处出口并存**：事件记录是**持久**那份（事件面板底部「事件记录」，本来就在存档清单里，
    上限 100 条 / 展示最近 30 条），结算面板是当次那份；「不另加常驻行 / 快照存档字段」的旧结论仍然成立
    （settlement 不是存档字段，`lastRaidSettlement` 仍是已删除状态）；
  · 打赢 → `event: '掠夺战果'`、`detail = rollRaidReward(...).text`（**四类各自写明类型 + 数量**：`缴获 20000 金币` / `缴获 10 星尘` / `缴获 <原料名> ×40` / `与「<势力名>」的声望 +5`；每次只给抽中的那一类）；
  · 打输（`END_BATTLE` 防守战打输）/ 阶段 B 超时被抢（`APPLY_RAID_LOOT`，玩家什么都没做）→ `event: RAID_LOOT_EVENT`（「殖民地被掠夺」）、`detail = raidLootText(loss)`：**逐项列出实际扣到的资源与数量**（`损失 金币 20000、硅片 100、量子簇 30、黄金 40（各项以当前持有量为上限）`），**扣 0 的项不列**，什么都没扣到就给一句完整的话（`殖民地里已经没什么可抢的了…`）；
  · **同一个 `loss` 既交给 `payCost`/`pushGoldLog` 去扣、也交给 `raidLootText` 拼 detail** → **日志写的 = 账上真扣的**（AGENTS 第九节）；`raidLootLoss` 在 reducer 里**恰好 2 次**（两条失败路各一次，没有"重算一遍给显示用"）；
  · **曾经的 `lastRaidSettlement` 快照字段已整个删除**（仓库硬规矩：不留死字段）：`types/game.ts` 的字段、`SaveData` 清单、`lib/save.ts` 的 `readRaidSettlement`、`raidCardView` 的 `settlementOutcome` / `rewardAwardText` / `settlementLoot`、`BattleScreen` 的 `campaignText` / `settlement` 两个 prop 与那一块 JSX，全部清掉；`rewards.ts` 只剩 `RAID_LOOT_EVENT` / `raidLootItems`（逐项串的唯一产出口）与 `rollRaidReward().text`；
  · ⚠ **`SAVE_VERSION` 保持 8 不动**：用户机器上跑的已是 v8，本次只是**少读一个字段** → 旧档（v8 残留 `lastRaidSettlement`、v7 残留 `lastRaidReward`、v6 及更早没有）**一律照常读入**，残留键在 `stateFromSave` 里**被忽略**，不需要任何迁移分支（断言按 v6/v7/v8 三档逐一验证"不抛错 + 键被忽略 + 既有字段一字不差"）；
  · ⚠ **教训（两次返工都出在"显示位置与状态解耦"上）**：第一版把结算行塞进「殖民地掠夺」卡片 → 免疫期一过卡片消失、玩家什么都看不到（用户报障）；第二版提到卡片外的常驻行 → 用户改主意要"只留事件记录"。**结论：这类"最近一次结算"的正确归宿是事件记录（它天生持久、已在存档、不依赖任何界面分支）**，不要为它新造存档字段与常驻行。
  · 顺带修掉一条显示缺陷：掠夺事件日志原先 `event='击退海盗'` + `detail`（自带「击退海盗：」）在 EventPanel 里并排渲染成**双前缀**「击退海盗：击退海盗：缴获 …」→ 现在 `event` 用中性词**「掠夺战果」**，`detail` 仍是 `reward.text` 原句。
剩余占位：`RAID_REWARD_GOLD = 20000`（**0 已探明势力时的回退奖励也用它**）/ `RAID_REWARD_STARDUST = 10` / `RAID_REWARD_REPUTATION = 5`（四类仍等概率，§10.2 未给数值）。

### 10.4 已知未做项（有意留待）

- **掠夺队的卡池来源（已落地 → 见 10.3「掠夺队三条裁定」）**：§10.2 原文「掠夺队从尚未被打败的海盗星系里取（全部打败后不再有掠夺）」**被用户 2026-08 裁定覆盖**——掠夺队**永远存在**，并有**自己的 15 张低阶卡组**（`data/battle/pirates.ts` 的 `RAID_POOL`，不再与老巢共用 `PIRATE_POOL`）；老巢全被打败只把显示名改成「海盗残兵」（账本字段 `defeatedLairs`，`SAVE_VERSION 6`）。本条从"未做项"移出。
- `hasSave()` 仍每次渲染读一次 localStorage（改动会影响"导入存档后按钮是否立刻刷新"的交互）。
- 星球特性文案（`ColonyPanel.getBuffList`）仍是手写 14 组，与 `planets.buffs` 逐条核对一致但未数据化——**改星球数值时要同步改文案**。
- `TradePanel` 逐条 buff 行未用 `isBuffExpiringSoon` 高亮（只有势力列表徽章有）。
- `permaBonuses.getPermaBonusDef` 暂无调用方（留给将来的"永久加成图鉴"）。
