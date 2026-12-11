import { memo } from 'react';
import type { SlotView, UnitView } from '@/lib/battle/view';
import { UnitArt } from './parts';

// ============================================================================
// 一侧战场（6 槽）。视觉逐条对齐 carddemo/index.html 的 .board / .slot / .unit / .badge。
// 判定全部来自 lib/battle/view.ts 的 boardView（纯函数）：只有 clickable 的格子可点。
// ============================================================================

// ---------------- 视觉映射（类名是静态字面量，Tailwind 才能扫到） ----------------

/** 攻击状态的左边条 + 整卡明暗：ready 绿 / used 灰+变暗 / blocked 琥珀 / idle 无 */
function unitStateClass(state: UnitView['attackState']): string {
  if (state === 'ready') return 'border-l-[3px] border-l-green-500';
  if (state === 'used') return 'border-l-[3px] border-l-slate-600 opacity-50';
  if (state === 'blocked') return 'border-l-[3px] border-l-amber-500';
  return '';
}

/** 底部状态字的颜色 */
function attackTextClass(state: string): string {
  if (state === 'ready') return 'text-green-500';
  if (state === 'used') return 'text-slate-400';
  if (state === 'blocked') return 'text-amber-500';
  return '';
}

/** 徽章配色（DEMO：冻结蓝 / 锁链棕 / 失调灰） */
function badgeClass(kind: 'taunt' | 'frozen' | 'sick' | 'subm' | 'hitAtk' | 'guardOnce'): string {
  if (kind === 'taunt') return 'bg-orange-900 text-orange-200';
  if (kind === 'frozen') return 'bg-blue-800 text-blue-100';
  if (kind === 'sick') return 'bg-zinc-700 text-zinc-300';
  if (kind === 'hitAtk') return 'bg-rose-900 text-rose-200';
  if (kind === 'guardOnce') return 'bg-amber-800 text-amber-100';
  return 'bg-slate-700 text-slate-300';
}

/** 槽位框（DEMO：虚线边 / 可部署蓝 / 可攻击可点 / 目标红） */
function slotClass(tone: SlotView['tone']): string {
  if (tone === 'can') return 'border border-dashed border-blue-500 bg-[#132039] cursor-pointer';
  if (tone === 'tgt') return 'border border-solid border-red-500 bg-[#2a1418] cursor-pointer';
  if (tone === 'act') return 'border border-dashed border-[#2f3b58] bg-[#101728] cursor-pointer';
  return 'border border-dashed border-[#2f3b58] bg-[#101728]';
}

// ---------------- 单位卡 ----------------

function UnitCardBase({ u, selected, slotNo }: { u: UnitView | null; selected: boolean; slotNo: number }) {
  if (!u) return null;
  return (
    <div
      title={u.tooltip}
      /* 手机 = 图在上（占满格子宽，`UnitArt` 里切）、文字在下；`sm` 起 = 改前的竖格子。同一条 JSX，
         只靠断点类调内边距 —— 手机要让图**顶满格子宽**，故卡内左右/上下内边距挪到文字块上。 */
      className={`relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border border-[#3a4767] bg-[#1b2438] px-0 py-0 sm:px-1.5 sm:py-1 ${
        selected ? 'border-amber-400 ring-2 ring-amber-400/25' : ''
      } ${unitStateClass(u.attackState)}`}
    >
      {/* 徽章（右上角）—— 位置与改前一致（绝对定位，不参与排版） */}
      <div className="absolute right-1 top-[3px] flex gap-[3px]">
        {u.badges.map((b) => (
          <i
            key={b.kind}
            className={`rounded px-1 py-px text-[9px] not-italic leading-[1.4] ${badgeClass(b.kind)}`}
          >
            {b.text}
          </i>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center px-1.5 py-1 sm:flex-none sm:justify-start sm:px-0 sm:py-0">
        {/* 名字行 = **[编号 chip] 名字**（同一行的前后关系 ⇒ **永远不可能重叠** ✗✗ 曾经的坑：
            编号绝对定位在卡面左上角、名字本来也在左上角 ⇒ 手机 111px 格宽下数字正压住名字前两个字）。
            ⚠ 编号 `flex-none` 自带宽度把名字挤开；名字 `min-w-0 flex-1 truncate` ⇒ 过长的名字只出省略号
              （不换行、不撑破卡片）；**不给卡片加左内边距腾地方**（那会白掉一块本就很窄的宽度）。 */}
        <div className="flex min-w-0 items-baseline gap-1">
          <span className="flex-none rounded bg-[#0b1020]/85 px-1 text-[9px] font-bold leading-[1.5] text-slate-400">
            {slotNo}
          </span>
          <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-bold leading-tight">
            {u.name}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-[9px] gap-y-0.5 text-[13px] md:text-base">
          <span className="whitespace-nowrap text-[#fca5a5]">
            <i className="mr-px text-[10px] not-italic opacity-80 md:text-[13px]">攻</i>
            <b className={`font-extrabold leading-none ${u.attackState === 'ready' ? '' : 'text-slate-500'}`}>
              {u.atk}
            </b>
          </span>
          <span className="whitespace-nowrap text-[#7dd3fc]">
            <i className="mr-px text-[10px] not-italic opacity-80 md:text-[13px]">盾</i>
            <b className="font-extrabold leading-none">{u.shield}</b>
            <u className="text-[10px] text-slate-500 no-underline md:text-[11px]">/{u.maxShield}</u>
          </span>
          <span className="whitespace-nowrap text-[#fcd34d]">
            <i className="mr-px text-[10px] not-italic opacity-80 md:text-[13px]">体</i>
            <b className="font-extrabold leading-none">{u.structure}</b>
            <u className="text-[10px] text-slate-500 no-underline md:text-[11px]">/{u.maxStructure}</u>
          </span>
        </div>
        {/* 关键词 + 状态：手机同排一行（格子小、省高度）；`sm` 起各自成行 = 改前的样子 */}
        <div className="mt-[3px] flex flex-wrap items-baseline gap-x-2 sm:block">
          <span className="text-[9.5px] leading-[1.3] text-amber-400">{u.keywords}</span>
          {u.attackStateLabel ? (
            <span
              className={`text-[9.5px] font-extrabold tracking-wide md:text-[11px] sm:mt-[3px] sm:block ${attackTextClass(u.attackState)}`}
            >
              {u.attackStateLabel}
            </span>
          ) : null}
        </div>
      </div>
      <UnitArt src={u.artSrc} />
    </div>
  );
}

const UnitCard = memo(UnitCardBase);

// ---------------- 一侧战场 ----------------

interface BoardSideProps {
  side: 'player' | 'boss';
  slots: SlotView[];
  selUnit: string | null;
  /** 被点开看信息的**敌方**单位（高亮用；点敌方看技能，与"攻击目标"是两件事） */
  selFoe: string | null;
  /** 待选择效果**已选中**的单位（读 `battle.pending.picked`，唯一来源；UI 不自己计数） */
  pickedUids: readonly string[];
  onPlayerSlot: (i: number) => void;
  onBossTarget: (uid: string) => void;
}

function BoardSideBase({ side, slots, selUnit, selFoe, pickedUids, onPlayerSlot, onBossTarget }: BoardSideProps) {
  return (
    /* 手机（<`sm`）：**3 列 × 2 行**（用户 2026-08：「好像是太高了，改成 3 列 × 2 行试试」）——
       格子 ≈111px ⇒ 图位 2:1 ≈109×55、零裁切；两侧棋盘合计 ≈460px（"1 条 × 6 行"那版是 ≈756px）。
       `sm` 起：原来的 6 列竖格子（DEMO 布局，**一个字不改**）。 */
    <div className="grid grid-cols-3 gap-1.5 sm:min-h-[156px] sm:grid-cols-6">
      {slots.map((s) => (
        <div
          key={s.i}
          onClick={() => {
            if (!s.clickable) return;
            if (side === 'player') onPlayerSlot(s.i);
            else if (s.unit) onBossTarget(s.unit.uid);
          }}
          /* 空位在手机上也要看得见、点得动（部署目标）⇒ 给一个最小高度；`sm` 起回到 156px。 */
          className={`flex min-h-[46px] min-w-0 items-center justify-center rounded-lg sm:min-h-[156px] ${slotClass(s.tone)}`}
        >
          {s.unit ? (
            /* 占用格：编号**不是**绝对定位的小角标（那会压住名字），而是交给卡面、排在名字前面（见 UnitCard）
               ⚠ 待选择已选中的单位：外层再套一圈翡翠绿 + 右上角 ✓（**不改 UnitCard**，避免压住血条/攻击力）。 */
            <div className={`relative min-w-0 ${pickedUids.indexOf(s.unit.uid) >= 0 ? 'rounded-lg ring-2 ring-emerald-400/80' : ''}`}>
              <UnitCard
                u={s.unit}
                slotNo={s.i + 1}
                selected={side === 'boss' ? !!selFoe && selFoe === s.unit.uid : !!selUnit && selUnit === s.unit.uid}
              />
              {pickedUids.indexOf(s.unit.uid) >= 0 ? (
                <span className="pointer-events-none absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-bold leading-none text-[#0d1424]">
                  ✓
                </span>
              ) : null}
            </div>
          ) : (
            /* 空位编号：**按槽位下标 0→5 显示 1→6**（= 引擎 `adjacent` 用的那个下标 ±1）
               —— 手机 3 列 × 2 行时"2 与 3 相邻"看起来跨了排，编号让规则自洽（规则本身没改）。 */
            <span className="text-[11px] text-slate-500">空位{s.i + 1}</span>
          )}
        </div>
      ))}
    </div>
  );
}

export default memo(BoardSideBase);
