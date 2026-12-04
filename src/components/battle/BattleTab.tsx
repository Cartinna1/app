import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { GameState } from '@/types/game';
import type { BattleAction, BattleFleet, BattleState, PirateBossId, ShipCardId } from '@/types/battle';
import { BATTLE_TUNING } from '@/data/battle/tuning';
import { BATTLE_CARDS } from '@/data/battle/cards';
import { PIRATE_BOSSES } from '@/data/battle/pirates';
import { bossArtSrc } from '@/lib/battle/view';
import {
  battleBoard,
  canStartExpedition,
  discoveredLairs,
  expeditionView,
  travelTurnsText,
} from '@/lib/battle/expedition';
import { raidCardView } from '@/lib/battle/raid';
import { libraryShipCount } from '@/lib/battle/hangar';
import { LAIR_REWARD_GOLD, LAIR_REWARD_STARDUST } from '@/lib/battle/rewards';
import BattleScreen from './BattleScreen';
import type { BattleScreenContext } from './BattleScreen';
import { BossAvatar } from './parts';
import MercenaryBoard from './MercenaryBoard';

// ============================================================================
// 战斗页签
//   有进行中的战斗（lib/battle/expedition.battleBoard 非空）→ BattleScreen（整屏编排）
//   没有战斗 → 出征入口（**已探明**的老巢 + 出征舰队 → START_EXPEDITION）
//               ＋ 出征**已抵达但没有战斗**时的「开战」入口 → onStartExpeditionBattle
//               ＋ 掠夺**阶段 B**（海盗已抵达）时的「开战」入口 → onStartRaidBattle
// 敌人选择与「怎么凑出参战舰队」是主游戏侧的规则（V1.5 §10.1 出征 / §10.2 掠夺防守），
// 战斗内部的一切判定都在引擎与 lib/battle/view.ts，本文件不重算任何战斗规则。
// 出征可用性 / 耗时 / 老巢探明 / 战利品预期金额一律读 lib/battle/expedition 与 lib/battle/rewards（唯一真值）。
//
// ⚠ **没有"直接开战"入口**（用户 2026-08 裁定）：产生战斗的路只有三条，且目标 / 编制全由 reducer 侧的
//   lib 判据组装（UI 只调无参窄回调）：
//     ① 出征倒计时归零 → `useTurn` 自动派发 START_BATTLE（P5，**自动**，这条不许因为加了按钮就丢）；
//     ② 出征**已抵达**（倒计时归零但还没有战斗）时的「开战」→ START_EXPEDITION_BATTLE
//        （`battle` 不入档 → 读档 / 从老存档继续时这一帧没有它就是个死状态）；
//     ③ 掠夺**阶段 B** 的「开战」→ START_RAID_BATTLE。
//   "选择敌人"那份手动清单（5 个老巢 + 掠夺队）与旧的通用"开战"按钮**已删除**：
//     · 老巢只能通过「出征」（本页签唯一的出征发起流程）打；
//     · 掠夺队**只在掠夺事件把它送到门口时**出现（阶段 B），且阶段 A 只显示预警、不给开战入口。
//   出征可用性仍走 canStartExpedition（已探明 + 有殖民地 + 有非空且非防守的舰队）。
// ============================================================================

interface BattleTabProps {
  fleets: BattleFleet[];
  cardLibrary: ShipCardId[];
  /** 整份存档状态：出征的可用性 / 耗时 / 探明判定（lib/battle/expedition）、
   *  掠夺卡片的全部内容（lib/battle/raid.raidCardView，读 state.raid）
   *  与**战斗主板本身**（lib/battle/expedition.battleBoard）都从它推导 ——
   *  ⚠ 故意**不再单独收 battle prop**：prop 与 state 一旦不同源，就会出现"战斗已经在进行、
   *  界面上却没有战斗"（玩家 2026-08 报的"推进了好几个回合，战斗在哪里"）。 */
  state: GameState;
  /** 发起出征（START_EXPEDITION：登记目标老巢 + 出征舰队 + 耗时回合数） */
  onStartExpedition: (bossId: PirateBossId, fleetId: string, turns: number) => void;
  /** 取消在途的出征 */
  onCancelExpedition: () => void;
  /** **已抵达的出征「开战」**（START_EXPEDITION_BATTLE）：无参窄回调 ——
   *  目标 / 编制 / seed 全在 reducer 侧按 lib/battle/expedition.readyExpedition 装配。 */
  onStartExpeditionBattle: () => void;
  /** **掠夺阶段 B 的「开战」**（START_RAID_BATTLE）：同样是无参窄回调。 */
  onStartRaidBattle: () => void;
  /** 雇佣兵协会：接一条悬赏（守卫 = lib/turn/bounties.canAcceptBounty，与本页签的按钮可用性同源） */
  onAcceptBounty: (defId: string) => void;
  /** 雇佣兵协会：放弃一条已接的悬赏（不扣钱、不扣声望） */
  onAbandonBounty: (defId: string) => void;
  /** 雇佣兵协会：当场出击（守卫 = canStartBountyBattle；敌方由 BountyDef 决定，UI 不指定） */
  onStartBountyBattle: (defId: string, fleetId: string) => void;
  onAction: (action: BattleAction) => void;
  onEndBattle: () => void;
  onCreateFleet: (name?: string) => void;
}

/** 页签内的两个子标签（模块级常量：不在渲染里每次新建） */
const SUB_TABS: readonly { id: 'expedition' | 'mercenary'; label: string }[] = [
  { id: 'expedition', label: '出征 / 防守' },
  { id: 'mercenary', label: '雇佣兵' },
];

/** 参战舰队的摘要：同型合并计数，按池内出现顺序（出征舰队与防守合并池共用） */
function summarize(shipIds: ShipCardId[]): { id: string; n: number }[] {  const counts: Record<string, number> = {};
  const order: string[] = [];
  for (const id of shipIds) {
    if (counts[id] === undefined) order.push(id);
    counts[id] = (counts[id] || 0) + 1;
  }
  return order.map((id) => ({ id, n: counts[id] }));
}

/** 战斗结算旁注的**空值**（模块级常量：props 里不许出现新造的空对象字面量，AGENTS 第五节） */
const EMPTY_BATTLE_CONTEXT: BattleScreenContext = { squadsLeft: 0, squadsLeftText: '', outcomeText: '' };

function BattleTabBase({
  fleets,
  cardLibrary,
  state,
  onStartExpedition,
  onCancelExpedition,
  onStartExpeditionBattle,
  onStartRaidBattle,
  onAcceptBounty,
  onAbandonBounty,
  onStartBountyBattle,
  onAction,
  onEndBattle,
  onCreateFleet,
}: BattleTabProps) {
  /** 页签内两个子标签：出征/防守（原有内容）与雇佣兵（悬赏板）。
   *  ⚠ 子标签是**选择态**（允许的 useState），不是"能不能操作"的判据 —— 后者一律在 lib。 */
  const [subTab, setSubTab] = useState<'expedition' | 'mercenary'>('expedition');
  /** 出征选中的老巢（null = 用列表第一个已探明的老巢，见 activeLair） */
  const [lairBossId, setLairBossId] = useState<PirateBossId | null>(null);
  /** 选中的出征舰队 id（'' = 还没选） */
  const [fleetId, setFleetId] = useState<string>('');

  /** 已探明的老巢（未探明的一律不出现，也不做占位提示；没有殖民地时列表为空 —— V1.5 §10.1） */
  const lairs = useMemo(() => discoveredLairs(state), [state]);
  /** 生效的老巢：玩家点过的优先，否则回落到列表第一个 */
  const activeLair = lairs.find((l) => l.bossId === lairBossId) ?? lairs[0] ?? null;
  /** 出征不可用的原因（同步可判的拦截全在 lib/battle/expedition.canStartExpedition，UI 只负责显示） */
  const expeditionCheck = useMemo(
    () => (activeLair ? canStartExpedition(state, activeLair.bossId, fleetId) : null),
    [state, activeLair, fleetId]
  );
  /** 已建立殖民地？（出征的前提，V1.5 §10.2；`scouting` 是旧存档的建设期，也算已建立） */
  const colonyPhase = state.ships[0]?.colony?.phase ?? 'inactive';
  // ColonyPhase = 'inactive' | 'scouting' | 'active'（'selecting' 属奇观阶段，勿混）
  const hasColony = colonyPhase !== 'inactive';

  /** 带防守标签的舰队（V1.5 §10.2：掠夺战 = 所有防守舰队一起接战）。
   *  合并顺序与池上限的**唯一真值**是 lib/battle/raid.raidDefensePool（与 useTurn 自动开战同源）——
   *  这里只数条数、给玩家一句"留守有几支"，不再手写 flatMap、也不参与任何手动开战。 */
  const defenders = useMemo(() => fleets.filter((f) => f.defending), [fleets]);
  const selected = fleets.find((f) => f.id === fleetId) || null;
  /** 掠夺的两段窗口（阶段 A 预警 / 阶段 B 已抵达待战 / idle + 免疫期）——
   *  判定、文案与开战按钮的可用性**全部**来自 lib/battle/raid.raidCardView（唯一真值），
   *  本组件只渲染：不许自己判 inTurns / arrivedTurns，也不许自己拼文案。 */
  const raidCard = useMemo(() => raidCardView(state), [state]);
  /** 战斗结算旁注（与掠夺队战斗时的"还剩 N 支掠夺队"）：**内容全来自 raidCardView**，
   *  本组件只把它原样交给 BattleScreen —— 不在组件里判 `raid.raiders`、也不自己拼那句话。 */
  const battleContext = useMemo<BattleScreenContext>(
    () => {
      // 不在掠夺战里（打老巢）→ 复用模块级空常量，避免每次渲染新造一个等价对象
      if (raidCard.squadsLeft <= 0 && !raidCard.outcomeText) return EMPTY_BATTLE_CONTEXT;
      return {
        squadsLeft: raidCard.squadsLeft,
        squadsLeftText: raidCard.squadsLeft > 1 ? `这一波还剩 ${raidCard.squadsLeft} 支掠夺队` : '',
        outcomeText: raidCard.outcomeText,
      };
    },
    [raidCard]
  );
  /** 出征卡片的整份渲染模型（唯一真值）：剩余回合的**显示下限 1**、「还有 N 回合抵达」文案、
   *  目标名与老巢名都从它取 —— 本组件不读 `expedition.turnsRemaining` 原值，也不自己拼文案
   *  （那正是"还有 0 回合抵达"死界面的来源，与 raidCardView 同一条纪律）。 */
  const expeditionCard = useMemo(() => expeditionView(state), [state]);

  // 稳定引用：按钮共用同一个处理器（onCreateFleet 已是稳定引用）
  const newFleet = useCallback(() => {
    onCreateFleet();
  }, [onCreateFleet]);

  /** 发起出征：拦截至此为止的唯一真值是 canStartExpedition（已在进行中 / 没有舰队 / 舰队空手都会被拦） */
  const startExpedition = useCallback(() => {
    if (!activeLair) return;
    if (!expeditionCheck || !expeditionCheck.ok) return;
    onStartExpedition(activeLair.bossId, fleetId, activeLair.turns);
  }, [activeLair, expeditionCheck, onStartExpedition, fleetId]);

  const cancelExpedition = useCallback(() => {
    onCancelExpedition();
  }, [onCancelExpedition]);

  /** 阶段 B 的「开战」：只转发，判定（阶段 / 战斗进行中 / 防守池非空）全在 reducer 侧的 readyRaidBattle */
  const startRaidBattle = useCallback(() => {
    onStartRaidBattle();
  }, [onStartRaidBattle]);

  /** 已抵达的出征「开战」：只转发，判定（已抵达 / 战斗进行中 / 舰队健在）全在 reducer 侧的 readyExpedition */
  const startExpeditionBattle = useCallback(() => {
    onStartExpeditionBattle();
  }, [onStartExpeditionBattle]);

  // ---------------- 战斗主板（战斗实例序号 = BattleScreen 的 key） ----------------
  // ⚠ **唯一判据**：lib/battle/expedition.battleBoard(state)（= `state.battle` 非空就必须整屏渲染战斗界面）。
  //   本组件故意不接 `battle` prop —— prop 与 state 一旦不同源，玩家就会看到"战斗已经在进行、
  //   界面上却没有战斗"（2026-08 排查过的整类分叉）。
  const board = battleBoard(state);
  // 换**一场新的**战斗就整体重挂载 BattleScreen → 清掉上一场残留的「已选卡 / 已选舰 / 临时提示 /
  // 自动战斗」。为什么需要它：2 支海盗掠夺队"连打两场"时第二场由 reducer 的 END_BATTLE 直接接上，
  // 主游戏侧的 seed 不变（seed 由 useTurn 在开战时取 Date.now()），只靠 seed 会把第一场的选择态带进第二场。
  // ⚠ 判据不能用"battle 对象身份变了"：每次 BATTLE_ACTION 都会克隆出新对象，那会把玩家每次操作的
  //   选择态都清掉。只有「上一场已结束（或还没有过战斗）→ 现在这场没结束」才算新的一场；
  //   没有战斗时把记录清空，下一场必然算新的。
  // ⚠ 开战有三条路（useTurn 自动 / 已抵达的出征按钮 / 掠夺阶段 B 按钮），传下去的 seed 是常量，
  //   靠 battleSeq 重挂载切场。
  const battleSeq = useRef(0);
  const lastBattle = useRef<BattleState | null>(null);
  if (board) {
    const prev = lastBattle.current;
    if (!prev || (prev.over && !board.over)) battleSeq.current += 1;
    lastBattle.current = board;
  } else {
    lastBattle.current = null;
  }

  // ---------------- 有战斗：整屏战斗界面 ----------------
  if (board) {
    return (
      <BattleScreen
        key={battleSeq.current}
        battle={board}
        seed={0}
        // BOSS 面板要显示的名字：掠夺战用**同一份**名字规则（raidCardView.enemyName
        // = lib/battle/raid.raidEnemyName，老巢打光后是「海盗残兵」）；出征战给空串
        // → BossPanel 回落到数据里的静态老巢名（b1~b5）。
        // 矿区劫掠战（同为 bossId 'raid'）走**运行期覆盖** `battle.enemyNameOverride`
        // （唯一写入点 lib/battle/miningRaid.asMiningRaidBattle → 「采矿劫掠队」），UI 只渲染。
        enemyName={board.enemyNameOverride || (board.bossId === 'raid' ? raidCard.enemyName : '')}
        // ⚠ 战斗结算画面上**不再有**"掠夺战利品 / 被抢了什么"那一条（用户 2026-08 最终口径：
        // 显示出口 = 事件记录）。原先下发的 `campaignText` / `settlement` 两个 prop 已一并删除。
        // 战果旁注（"还有 1 支掠夺队" / "这场没顶住…"）：来自 raidCardView，只做渲染。
        context={battleContext}
        onAction={onAction}
        onEnd={onEndBattle}
      />
    );
  }

  // ---------------- 没有战斗：只列已探明的老巢 + 选择出征舰队 ----------------
  // ⚠ 这里**没有**"选择敌人"清单，也**没有**"开战"按钮：战斗只能由出征/掠夺的倒计时归零自动产生
  //   （发起出征是本页签唯一的入口）。掠夺队不出现在任何手动列表里。
  const optionBase =
    'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors';
  const cardBase = 'mb-2.5 rounded-[10px] border border-[#2b3550] bg-[#141b2e] px-2.5 py-2.5';

  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="mb-1.5 text-lg font-bold text-slate-100">战斗</h2>

      {/* 子标签（照机库页签的内部标签写法：可点 / 当前项高亮 / 手机端横向滚动不换行）。
          ⚠ 只是**选择态**：切到「雇佣兵」不影响任何战斗状态；有战斗时上面已经整屏渲染 BattleScreen。 */}
      <div className="mb-2 flex gap-1.5 overflow-x-auto whitespace-nowrap pb-1 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-600 [&::-webkit-scrollbar-track]:bg-slate-800 [scrollbar-width:thin]">
        {SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex-none rounded-[8px] border px-3 py-1.5 text-[12.5px] font-bold transition-colors ${
                active
                  ? 'border-cyan-400 bg-cyan-700 text-white'
                  : 'border-[#33405f] bg-[#161f36] text-slate-400 hover:bg-[#1d2740]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ⚠ 掠夺奖励 / 被抢的显示出口 = **事件记录**（事件面板底部「事件记录」），本页签**不放任何结算行**
          （用户 2026-08 最终口径：「是不是就相当于事件记录了，那干脆不要再战斗页签加东西了，
          直接放事件记录好了哇，打赢也一样。」）。原先那两条常驻行（打赢「上次掠夺战果：…」/
          打输「殖民地被掠夺：…」）与它们依赖的 `lastRaidSettlement` 快照字段**已全部删除** ——
          事件记录本身就在存档里（`eventLog`），打赢/打输各留一条，内容与实扣值同源。 */}

      {/* 子标签内容：雇佣兵（悬赏板）与出征/防守互斥显示。
          ⚠ 有战斗时上面已经 return 整屏 BattleScreen，轮不到这两个分支。 */}
      {subTab === 'mercenary' ? (
        <MercenaryBoard
          state={state}
          fleets={fleets}
          onAccept={onAcceptBounty}
          onAbandon={onAbandonBounty}
          onStart={onStartBountyBattle}
        />
      ) : (
        <>
      {/* ==================== 出征（V1.5 §10.1：本页签唯一的发起入口） ====================
           目标只列**已探明**的老巢（discoveredLairs：未探明的一律不出现，也不做占位提示，
           且没有殖民地 / 航线被封锁时列表为空），耗时与可用性全部来自 lib/battle/expedition。 */}
      <div className={`${cardBase} border-cyan-800/60`}>
        <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-200">
          出征
          <span className="text-[11px] font-normal text-slate-500">
            探明老巢后派 1 支舰队出征，抵达即自动开战
          </span>
        </h3>

        {expeditionCard.onExpedition ? (
          <div>
            <p className={`text-[12.5px] font-bold ${expeditionCard.arrived ? 'text-red-300' : 'text-amber-300'}`}>
              {expeditionCard.headline}
              <span className="ml-1 font-normal text-slate-300">{expeditionCard.bossLabel}</span>
              <span className="ml-1 text-[11px] font-normal text-slate-500">
                （目标 {expeditionCard.lairName}）
              </span>
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{expeditionCard.detailText}</p>
            {/* 已抵达 + 没有战斗 → 开战入口（**唯一判据**在 lib：expeditionView.showFightButton
                = readyExpedition 非空；倒计时归零那一回合本来会自动开战，读档回到这一帧才需要手动点）。
                不可用时（出征舰队被删/被掏空）入口不渲染，改由 lib 给出原因 —— UI 不自己判 turnsRemaining。 */}
            {expeditionCard.showFightButton ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={startExpeditionBattle}
                  className="rounded-[7px] border border-red-500 bg-red-700 px-3 py-1.5 text-[12.5px] font-bold text-white hover:bg-red-600"
                >
                  开战
                </button>
                <span className="text-[10.5px] leading-relaxed text-emerald-300">{expeditionCard.fightHint}</span>
              </div>
            ) : expeditionCard.fightHint ? (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-400">{expeditionCard.fightHint}</p>
            ) : null}
            <button
              type="button"
              onClick={cancelExpedition}
              className="mt-2 rounded-[7px] border border-[#39507d] bg-[#22304d] px-3 py-1.5 text-[12px] text-slate-200 hover:bg-[#2c3d61]"
            >
              取消出征
            </button>
          </div>
        ) : lairs.length === 0 ? (
          <p className="text-xs leading-relaxed text-amber-400">
            还没有探明任何海盗老巢 —— 去星图里探索吧（只有到访过的星系才算探明）。
            {hasColony ? '' : ' 出征还以「已建立殖民地」为前提，先去殖民页签建一颗星球。'}
          </p>
        ) : (
          <div>
            <div className="grid gap-1.5 md:grid-cols-2">
              {lairs.map((l) => {
                const on = activeLair?.bossId === l.bossId;
                return (
                  <button
                    key={l.bossId}
                    type="button"
                    onClick={() => setLairBossId(l.bossId)}
                    className={`${optionBase} ${
                      on ? 'border-cyan-500 bg-cyan-900/20' : 'border-[#2b3550] bg-[#1b2438] hover:border-[#3a4767]'
                    }`}
                  >
                    {/* BOSS 头像最大出口就是 112px（BossAvatar 渲染 56×56）→ 直接用原图，
                        不再套 getThumbPath（AGENTS 第五节：只有详情/全宽/大图鉴卡位才用原图，
                        而"只有 64px 出口的图直接把源文件改小即可"）。 */}
                    <BossAvatar src={bossArtSrc(l.bossId)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-bold text-slate-100">
                        {PIRATE_BOSSES[l.bossId]?.name || '未知老巢'}
                        <span className="ml-1 text-[11px] font-normal text-slate-500">
                          {l.name} · {PIRATE_BOSSES[l.bossId]?.hp ?? '?'} 血
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                        {travelTurnsText(state, l.bossId)} · 战利品 {LAIR_REWARD_GOLD} 金币 + {LAIR_REWARD_STARDUST} 星尘
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {expeditionCheck && !expeditionCheck.ok && (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-400">{expeditionCheck.reason}</p>
            )}
            <button
              type="button"
              onClick={startExpedition}
              disabled={!expeditionCheck || !expeditionCheck.ok}
              className="mt-2 rounded-[7px] border border-cyan-500 bg-cyan-700 px-3 py-1.5 text-[12.5px] font-bold text-white hover:enabled:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              出征
            </button>
          </div>
        )}
      </div>

      {/* ==================== 殖民地掠夺（V1.5 §10.2，两段窗口） ====================
           阶段 A（预警 CD）只报"还有 N 回合抵达"，**不给开战入口**；
           阶段 B（已抵达）海盗停在门口等玩家点「开战」，并给"还有 N 回合不迎战就自动失败"的倒计时。
           ⚠ **本卡片一个判定都不做**：显示哪一段、文案写什么、开战按钮出不出来，全部来自
           lib/battle/raid.raidCardView（唯一真值，可被 check-battle 的纯函数验收覆盖）。
           这里只把字段摆上去 —— 不许自己判 inTurns / arrivedTurns，也不许自己写文案。 */}
      {raidCard.showCard && (
        <div className={`${cardBase} ${
          raidCard.tone === 'arrived' ? 'border-red-700/70' : raidCard.tone === 'warning' ? 'border-amber-700/70' : 'border-[#2b3550]'
        }`}>
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-200">
            殖民地掠夺
            <span className="text-[11px] font-normal text-slate-500">{raidCard.subtitle}</span>
          </h3>

          {raidCard.phase === 'warning' ? (
            <>
              <p className="text-[12.5px] font-bold text-amber-300">
                {raidCard.headline}
                {raidCard.squadNote}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{raidCard.detail}</p>
            </>
          ) : raidCard.phase === 'arrived' ? (
            <>
              <p className="text-[12.5px] font-bold text-red-300">
                {raidCard.headline}
                <span className="ml-1 font-normal text-slate-400">（到时你还不迎战，就会被掠夺成功）</span>
                {raidCard.squadNote}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{raidCard.detail}</p>
              {/* 开战入口：只有 raidCardView 说该出现时才渲染（阶段 A 永远没有） */}
              {raidCard.showFightButton ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={startRaidBattle}
                    disabled={!raidCard.canFight}
                    className="rounded-[7px] border border-red-500 bg-red-700 px-3 py-1.5 text-[12.5px] font-bold text-white hover:enabled:bg-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    开战
                  </button>
                  {/* 不能开战的原因写在行内（手机端没有 hover）——文案同样来自 lib */}
                  <span className="text-[10.5px] leading-relaxed text-amber-400">{raidCard.fightHint}</span>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-[12.5px] text-slate-300">{raidCard.idleText}</p>
          )}
        </div>
      )}

      {/* ==================== 选择出征舰队 ====================
           出征战：1 支舰队出征，带防守标签的舰队不能出征。
           "不带防守标签""编制非空"这两条由 canStartExpedition 判（上面的按钮已置灰并给原因）。 */}
      <div className={cardBase}>
        <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-200">
          选择出征舰队
          <span className="text-[11px] font-normal text-slate-500">
            出征战：1 支舰队出征，带防守标签的舰队不能出征
          </span>
        </h3>
        {fleets.length === 0 ? (
          <div>
            <p className="mb-2 text-xs leading-relaxed text-amber-400">
              还没有舰队 —— 先建一支，然后去机库页签里编成（卡库与编队都在机库）。
            </p>
            <button
              type="button"
              onClick={newFleet}
              className="rounded-[7px] border border-blue-500 bg-blue-700 px-3 py-1 text-[12px] text-white hover:bg-blue-600"
            >
              新建舰队
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {fleets.map((f) => {
              const on = fleetId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFleetId(f.id)}
                  className={`${optionBase} w-auto ${
                    on ? 'border-cyan-500 bg-cyan-900/20' : 'border-[#2b3550] bg-[#1b2438] hover:border-[#3a4767]'
                  }`}
                >
                  <span className="text-[12.5px] font-bold text-slate-100">{f.name}</span>
                  <span className="text-[11px] text-slate-500">{f.shipIds.length} 艘</span>
                  {f.defending ? <span className="text-[10px] text-amber-400">防守</span> : null}
                </button>
              );
            })}
          </div>
        )}

        {selected && (
          <p className="mt-2 text-[11px] text-slate-500">
            出征舰队：{selected.name} —— 编制上限 {BATTLE_TUNING.fleetSize} 艘，当前 {selected.shipIds.length} 艘
            {selected.shipIds.length > 0 ? '' : '（这支队里还没有战舰 —— 出征不能空手，去机库页签里把战舰编进来）'}
          </p>
        )}
        {selected && selected.shipIds.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {summarize(selected.shipIds).map((s) => (
              <span
                key={s.id}
                className="rounded-[5px] border border-[#2b3550] bg-[#161f36] px-1.5 py-px text-[10.5px] text-slate-400"
              >
                {BATTLE_CARDS[s.id]?.name || '未知战舰'}
                {s.n > 1 ? ` ×${s.n}` : ''}
              </span>
            ))}
          </div>
        ) : null}

        {expeditionCard.onExpedition && (
          <p className="mt-2 text-[11px] leading-relaxed text-amber-400">
            {/* ⚠ 这里渲染 headline（状态文案），**不是** etaText（在途文案）：
                已抵达时 etaText 为空、headline 写「舰队已抵达」—— 界面绝不许在已抵达时说「还有 N 回合抵达」。 */}
            已有出征在途：{expeditionCard.bossLabel}
            （{expeditionCard.headline}）—— 同时只能出征 1 个老巢；先打完这一场，或在上面的「出征」里取消。
          </p>
        )}

        {libraryShipCount(cardLibrary) === 0 && (
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            卡库是空的 —— 去机库页签的船坞面板建成船坞、下单造舰，完工后自动进卡库。
          </p>
        )}

        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          卡库共 {libraryShipCount(cardLibrary)} 艘 · 留守（带「防守」标签）{defenders.length} 支
        </p>
      </div>
        </>
      )}
    </div>
  );
}

export default memo(BattleTabBase);
