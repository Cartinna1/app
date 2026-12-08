import type { ChoiceEvent } from '@/types/game';

// ==================== 股票事件库（category: 'market'） ====================
// 只在**持有股票**时进入抽取池（门槛见各事件的 requiresHoldingsMin，判定在 useEvent.drawEvent）。
// 结算唯一入口 = lib/turn/stockEvents.ts；这里只写数据。
//
// ⚠ 这是「事件与股票隔绝」的唯一例外：允许改持仓 / 加停牌 / 收罚金，
//    **禁止**写股价字段、**禁止**文案承诺股价涨跌（价格只能由 priceFluctuation 改）。
//
// 档位（outcomes 的概率）即随机档位，玩家在选项描述里能直接看到概率（风险参数必须有 UI 出口）。

/** 抽取权重：只有满足 requiresHoldingsMin 的事件参与加权（见 useEvent.drawEvent） */
export const STOCK_EVENT_WEIGHTS: Record<string, number> = {
  m01: 40, // 个股暴雷
  m02: 20, // 行业危机
  m03: 25, // 监管罚单
  m04: 15, // 停牌
};

export const STOCK_EVENTS: ChoiceEvent[] = [
  // ============================================================
  // m01 个股暴雷（目标：持仓市值最大的一只）
  // ============================================================
  {
    id: 'm01',
    name: '持仓公司暴雷',
    category: 'market',
    requiresHoldingsMin: 10000,
    description:
      '你持仓的「{stock}」突然停牌。晚间，银河证券监管委员会挂出一份调查报告：连续四个季度的营收是伪造的，仓库里的货物只是全息投影。你手里握着的这些股票，下一次开盘时还会值多少？\n\n消息已经公布，散户没有出逃窗口——只能等复牌后的定价（公司行为，休市日照常结算）。',
    options: [
      {
        label: '听天由命',
        description: '复牌定价由市场决定：5% 全灭 / 40% 减 40% / 50% 减 30% / 5% 反赚 10%。持仓越重，伤得越深。',
        outcomes: [
          {
            probability: 5,
            description: '调查结果坐实，公司进入清算程序，股票直接作废。你甚至连残值都没拿到。',
            message: '这家公司彻底没了。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', pct: -100 },
          },
          {
            probability: 40,
            description: '造假金额触目惊心，复牌当天直接腰斩再腰斩，你的持仓被拦腰砍断。',
            message: '复牌暴跌，持仓重创。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', pct: -40 },
          },
          {
            probability: 50,
            description: '造假只涉及部分业务，公司还能维持，复牌后跌了一截但没有崩。',
            message: '复牌下跌，损失尚可承受。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', pct: -30 },
          },
          {
            probability: 5,
            description: '调查报告是竞争对手伪造的。澄清公告发出后，公司反而因为这场风波获得了关注，股价小幅上涨。',
            message: '虚惊一场，反而小赚。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', pct: 10 },
          },
        ],
      },
    ],
  },

  // ============================================================
  // m02 行业危机（目标：持仓市值最大的板块）
  // ============================================================
  {
    id: 'm02',
    name: '行业雪崩',
    category: 'market',
    requiresHoldingsMin: 20000,
    description:
      '你重仓的「{sector}」板块出事了。一份跨星系的技术评估报告泄露：该板块所依赖的核心技术，被证明存在无法修复的物理缺陷。整条产业链的估值模型在同一夜之间被推翻。\n\n板块里所有公司的股票一起跳水，没有哪一家能独善其身（板块重估属公司行为，休市日照常结算）。',
    options: [
      {
        label: '看看跌幅',
        description: '板块内所有持仓一起受损：10% 全灭 / 35% 减 80% / 45% 减 50% / 10% 政策补贴反涨 15%。',
        outcomes: [
          {
            probability: 10,
            description: '技术缺陷被彻底证实，板块内所有公司集体破产清算，你的持仓全部归零。',
            message: '整个板块被抹掉了。',
            resources: {},
            stockEffect: { kind: 'sector', target: 'largestSector', pct: -100 },
          },
          {
            probability: 35,
            description: '产业链被迫重组，大部分公司股价崩到只剩下零头，你的持仓被削去八成。',
            message: '板块重创，持仓大幅缩水。',
            resources: {},
            stockEffect: { kind: 'sector', target: 'largestSector', pct: -80 },
          },
          {
            probability: 45,
            description: '市场恐慌大于实际影响，板块整体腰斩，但底层需求还在。',
            message: '板块腰斩，损失过半。',
            resources: {},
            stockEffect: { kind: 'sector', target: 'largestSector', pct: -50 },
          },
          {
            probability: 10,
            description: '银河议会紧急通过产业救助法案，向该板块注入补贴，股价不跌反涨。',
            message: '政策补贴救了整个板块。',
            resources: {},
            stockEffect: { kind: 'sector', target: 'largestSector', pct: 15 },
          },
        ],
      },
    ],
  },

  // ============================================================
  // m03 监管罚单（目标：全部持仓市值；有选择）
  // ============================================================
  {
    id: 'm03',
    name: '监管调查',
    category: 'market',
    requiresHoldingsMin: 30000,
    description:
      '银河证券监管委员会敲开了你的舱门。一份协查通知显示，你持有的 {count} 只股票（市值约 {value} 金币）近期有大额交易，被怀疑涉及内幕信息。委员会给你两个选择：交钱认罚，或者走完漫长的申诉程序。\n\n罚金按你的股票持仓市值计算，由监管直接扣缴——休市日也照常执行。',
    options: [
      {
        label: '认罚',
        description: '按持仓市值的 10% 缴纳罚金（监管强制扣缴，不受休市限制；金币不足时按现价强制卖出补缴，停牌中的股票也会被强制处置）。确定但不算伤筋动骨。',
        outcomes: [
          {
            probability: 100,
            description: '你签下认罚书，委员会的人带着罚金离开。案子到此为止。',
            message: '破财消灾。',
            resources: {},
            stockEffect: { kind: 'all', target: 'all', finePct: 10 },
          },
        ],
      },
      {
        label: '上诉',
        description: '15% 胜诉免罚 / 50% 罚 20% / 30% 罚 50% / 5% 顶格罚 70%（同样由监管强制扣缴）。赌一把，输了翻倍。',
        outcomes: [
          {
            probability: 15,
            description: '你的律师团找到了程序漏洞，指控被当庭撤销，一分钱没罚。',
            message: '胜诉，免罚。',
            resources: {},
            stockEffect: { kind: 'all', target: 'all', finePct: 0 },
          },
          {
            probability: 50,
            description: '申诉失败，但委员会接受了部分解释，按较低标准处罚。',
            message: '申诉失败，吃了张轻罚单。',
            resources: {},
            stockEffect: { kind: 'all', target: 'all', finePct: 20 },
          },
          {
            probability: 30,
            description: '委员会认为你在拖延时间，罚款按上限执行。',
            message: '重罚。',
            resources: {},
            stockEffect: { kind: 'all', target: 'all', finePct: 50 },
          },
          {
            probability: 5,
            description: '更糟的是，调查顺带查出了别的账目。顶格处罚，连本带利。',
            message: '顶格处罚，亏大了。',
            resources: {},
            stockEffect: { kind: 'all', target: 'all', finePct: 70 },
          },
        ],
      },
    ],
  },

  // ============================================================
  // m04 突然停牌（目标：持仓市值最大的一只；只锁不扣）
  // ============================================================
  {
    id: 'm04',
    name: '突然停牌',
    category: 'market',
    requiresHoldingsMin: 10000,
    description:
      '开盘前，交易所对「{stock}」发出了停牌通知：公司涉嫌重大未披露事项，即刻停牌。复牌时间不明，而你手上的仓位被冻结了。\n\n停牌期间无法卖出。你可以等，也可以找场外对手方折价转让（场外转让不受休市限制）。',
    options: [
      {
        label: '等待复牌',
        description: '50% 停 3 回合 / 35% 停 5 回合 / 15% 停 7 回合。期间不能卖出，但不用割肉。',
        outcomes: [
          {
            probability: 50,
            description: '只是例行问询，公司三个交易日后就复牌了。',
            message: '停牌 3 回合。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', freezeTurns: 3 },
          },
          {
            probability: 35,
            description: '调查范围扩大，复牌一拖再拖。',
            message: '停牌 5 回合。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', freezeTurns: 5 },
          },
          {
            probability: 15,
            description: '公司迟迟交不出材料，交易所启动了长期停牌程序。',
            message: '停牌 7 回合。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', freezeTurns: 7 },
          },
        ],
      },
      {
        label: '折价转让',
        description: '立刻以现价的 80% 找场外对手方卖掉全部持仓：不受停牌限制，也不受休市限制（场外转让）。割肉换现金。',
        outcomes: [
          {
            probability: 100,
            description: '你在场外找到愿意接盘的买家，按八折把仓位清了。',
            message: '折价清仓，落袋为安。',
            resources: {},
            stockEffect: { kind: 'single', target: 'largest', sell: { pct: 100, priceFactor: 0.8 } },
          },
        ],
      },
    ],
  },
];
