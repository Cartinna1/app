import type { WonderDef, WonderStageDef } from '@/types/colony';

/** 五座奇观完整定义
 *  ⚠ 阶段成本都是「每回合交一份」：totalLines 已经乘过阶段 turns。
 *    星工制品（costStarItems）同样是每回合量，阶段合计 = 每回合数量 × turns；
 *    每座奇观在阶段 2、5、8 各消耗一种星工制品（最后阶段均为 3 回合）。 */
export const ALL_WONDERS: WonderDef[] = [
  // ===== 戴森球 =====
  {
    id: 'dyson', name: '戴森球', subtitle: '工业霸权',
    description: '一千亿块镜面环绕着一颗恒星，在虚空中缓缓展开成一道吞噬光明的环。每一缕星光穿透镜阵后都被转化为永恒的能量——你的熔炉从此不再需要燃料，因为整颗恒星都在为你燃烧。这不是发电站，这是你给宇宙写下的第一条工业宣言。',
    preferredPlanets: '沙漠/干旱',
    totalLines: ['1460万金币', '合金 91,500', '硅片 5,550', '量子簇 12,300', '暗物质 8,600', '深空相变蓄热器 6 件', '固态光子储能器 5 件', '恒星光子凝聚核 3 件'],
    stages: [
      { name:'选址勘察', turns:3, gold:100000, alloy:2000, silicon:100, quantum:0, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'轨道平台', turns:3, gold:200000, alloy:2000, silicon:150, quantum:0, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP02: 2 } },
      { name:'结构骨架', turns:4, gold:250000, alloy:2000, silicon:200, quantum:300, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'镜面铺设', turns:5, gold:250000, alloy:2500, silicon:300, quantum:400, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'能量管路', turns:5, gold:500000, alloy:3500, silicon:500, quantum:500, dark_matter:300, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP04: 1 } },
      { name:'聚变点火', turns:3, gold:650000, alloy:3500, silicon:0, quantum:600, dark_matter:500, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'等离子约束', turns:4, gold:1000000, alloy:4000, silicon:0, quantum:600, dark_matter:800, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'恒星触燃', turns:3, gold:1000000, alloy:5000, silicon:0, quantum:800, dark_matter:800, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP23: 1 } },
    ],
  },
  // ===== 银河之门 =====
  {
    id: 'gate', name: '银河之门', subtitle: '星海拓荒者',
    description: '在宇宙最古老的虫洞遗迹上，你建起了一道违反所有物理法则的巨门。暗物质在门框中流动如静脉中的血，星尘在奇点核心凝聚成通路的锚点。推开它，三千光年坍缩成一步的距离。',
    preferredPlanets: '极地/苔原',
    totalLines: ['1659万金币', '合金 72,000', '量子簇 13,200', '暗物质 12,050', '星尘 5,800', '跨维度观测透镜 6 件', '自愈式巨构缆束 5 件', '超空间双向锚 3 件'],
    stages: [
      { name:'虫洞测绘', turns:3, gold:100000, alloy:0, silicon:0, quantum:0, dark_matter:100, stardust:100, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'引力锚定', turns:3, gold:150000, alloy:1000, silicon:0, quantum:0, dark_matter:150, stardust:100, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP08: 2 } },
      { name:'奇点开凿', turns:4, gold:160000, alloy:2000, silicon:0, quantum:200, dark_matter:300, stardust:150, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'门框铸造', turns:5, gold:600000, alloy:3000, silicon:0, quantum:350, dark_matter:400, stardust:150, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'维度支架', turns:5, gold:700000, alloy:4000, silicon:0, quantum:500, dark_matter:500, stardust:200, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP16: 1 } },
      { name:'能量矩阵', turns:3, gold:800000, alloy:4000, silicon:0, quantum:650, dark_matter:500, stardust:200, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'相位校准', turns:4, gold:900000, alloy:2000, silicon:0, quantum:800, dark_matter:500, stardust:300, food:0, carbon:0, oil:0, gold_ore:0, research:0 },
      { name:'深渊激活', turns:3, gold:900000, alloy:2000, silicon:0, quantum:1000, dark_matter:700, stardust:350, food:0, carbon:0, oil:0, gold_ore:0, research:0, costStarItems: { SP19: 1 } },
    ],
  },
  // ===== 创世引擎 =====
  {
    id: 'engine', name: '创世引擎', subtitle: '生命播种者',
    description: '你建造的不是机器，是一颗可以编程的行星心脏。它吸入灰烬、岩屑和死寂的大气，呼出雨林、洋流和漫天飞鸟。三十个回合前这里还是一片沉默的岩石，现在风里有了泥土的气味。',
    preferredPlanets: '海洋/热带',
    totalLines: ['930万金币', '食物 128,000', '碳块 83,000', '石油 5,750', '暗物质 5,900', '黄金 5,600', '细胞再生诱导剂 6 件', '闭环生态培养球 4 件', '行星生态重启核 3 件'],
    stages: [
      { name:'生态测绘', turns:4, gold:150000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:3000, carbon:2000, oil:0, gold_ore:0, research:0 },
      { name:'地壳预热', turns:3, gold:200000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:5000, carbon:2500, oil:100, gold_ore:0, research:0, costStarItems: { SP05: 2 } },
      { name:'大气注入', turns:5, gold:200000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:4000, carbon:2500, oil:150, gold_ore:0, research:0 },
      { name:'海洋催生', turns:4, gold:200000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:5000, carbon:3000, oil:200, gold_ore:500, research:0 },
      { name:'微生物播撒', turns:4, gold:200000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:3000, carbon:3500, oil:300, gold_ore:0, research:0, costStarItems: { SP12: 1 } },
      { name:'森林序曲', turns:4, gold:400000, alloy:0, silicon:0, quantum:0, dark_matter:500, stardust:0, food:4000, carbon:3500, oil:300, gold_ore:0, research:0 },
      { name:'物种觉醒', turns:3, gold:600000, alloy:0, silicon:0, quantum:0, dark_matter:600, stardust:0, food:5000, carbon:4000, oil:300, gold_ore:500, research:0 },
      { name:'盖亚降临', turns:3, gold:700000, alloy:0, silicon:0, quantum:0, dark_matter:700, stardust:0, food:6000, carbon:1000, oil:200, gold_ore:700, research:0, costStarItems: { SP17: 1 } },
    ],
  },
  // ===== 时间档案馆 =====
  {
    id: 'archive', name: '时间档案馆', subtitle: '智识永存',
    description: '一座纯粹由硅晶与量子晶格构成的知识圣殿。你把整个文明从第一个钻木取火的夜晚到最后一艘母舰的蓝图，一座不落地压缩进这枚永不衰变的水晶。告诉宇宙——我们活过。',
    preferredPlanets: '高山/极地',
    totalLines: ['894万金币', '合金 129,000', '硅片 13,500', '量子簇 7,220', '暗物质 3,280', '科研点 742,000', '磁记忆自愈蒙皮 6 件', '全姿态惯性补偿器 5 件', '上古文明记忆核 3 件'],
    stages: [
      { name:'基座铸造', turns:3, gold:100000, alloy:1000, silicon:500, quantum:0, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:5000 },
      { name:'晶格生长', turns:3, gold:120000, alloy:1000, silicon:500, quantum:100, dark_matter:0, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:5000, costStarItems: { SP03: 2 } },
      { name:'时空锚定', turns:4, gold:120000, alloy:2000, silicon:500, quantum:180, dark_matter:50, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:8000 },
      { name:'数据洪流', turns:5, gold:180000, alloy:3000, silicon:500, quantum:180, dark_matter:100, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:10000 },
      { name:'维度编织', turns:5, gold:180000, alloy:4000, silicon:500, quantum:200, dark_matter:150, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:20000, costStarItems: { SP09: 1 } },
      { name:'因果织网', turns:3, gold:300000, alloy:6000, silicon:500, quantum:300, dark_matter:170, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:30000 },
      { name:'永恒凝固', turns:4, gold:600000, alloy:8000, silicon:500, quantum:400, dark_matter:180, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:50000 },
      { name:'智识永存', turns:3, gold:900000, alloy:10000, silicon:0, quantum:600, dark_matter:200, stardust:0, food:0, carbon:0, oil:0, gold_ore:0, research:80000, costStarItems: { SP18: 1 } },
    ],
  },
  // ===== 统一信标 =====
  {
    id: 'beacon', name: '统一信标', subtitle: '万邦来朝',
    description: '黄金铸成的信标核心悬浮在十道势力舰队的交汇点上，每秒向全银河播送一段翻译成所有语言的信息。你不需要征服银河，你只需要让银河听见自己。',
    preferredPlanets: '草原/陆地',
    totalLines: ['1740万金币', '合金 20,000', '碳块 8,160', '黄金 33,100', '星尘 1,470', '暗物质 3,900', '古环境声学重构仪 8 件', '全感官记忆晶片 4 件', '跨物种共感矩阵 3 件'],
    stages: [
      { name:'外交筹备', turns:5, gold:200000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:0, food:0, carbon:600, oil:0, gold_ore:400, research:0 },
      { name:'信标地基', turns:4, gold:200000, alloy:5000, silicon:0, quantum:0, dark_matter:0, stardust:0, food:0, carbon:900, oil:0, gold_ore:300, research:0, costStarItems: { SP07: 2 } },
      { name:'星联邀请', turns:5, gold:400000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:50, food:0, carbon:110, oil:0, gold_ore:500, research:0 },
      { name:'联邦宪章', turns:3, gold:600000, alloy:0, silicon:0, quantum:0, dark_matter:0, stardust:50, food:0, carbon:130, oil:0, gold_ore:600, research:0 },
      { name:'势力调和', turns:4, gold:1000000, alloy:0, silicon:0, quantum:0, dark_matter:150, stardust:50, food:0, carbon:80, oil:0, gold_ore:1000, research:0, costStarItems: { SP14: 1 } },
      { name:'利益共约', turns:3, gold:1000000, alloy:0, silicon:0, quantum:0, dark_matter:250, stardust:50, food:0, carbon:60, oil:0, gold_ore:4000, research:0 },
      { name:'万邦签署', turns:3, gold:800000, alloy:0, silicon:0, quantum:0, dark_matter:350, stardust:120, food:0, carbon:40, oil:0, gold_ore:1400, research:0 },
      { name:'银河纪元', turns:3, gold:800000, alloy:0, silicon:0, quantum:0, dark_matter:500, stardust:120, food:0, carbon:0, oil:0, gold_ore:1800, research:0, costStarItems: { SP22: 1 } },
    ],
  },
];

export function getWonderDef(id: string): WonderDef | undefined {
  return ALL_WONDERS.find((w) => w.id === id);
}

/** 把「11 个扁平资源字段」的阶段投入摊平成资源成本对象（**唯一真值**）：
 *  useWonder 的校验/扣减与 WonderPanel 的显示共用，勿再各写 11 项判断。
 *  科研点扣殖民地、其余扣母舰，与 lib/turn/resourceCost 的口径一致。 */
export function toStageCost(stage: WonderStageDef): Record<string, number> {
  const cost: Record<string, number> = {};
  if (stage.gold > 0) cost.gold = stage.gold;
  if (stage.food > 0) cost.food = stage.food;
  if (stage.alloy > 0) cost.alloy = stage.alloy;
  if (stage.stardust > 0) cost.stardust = stage.stardust;
  if (stage.research > 0) cost.researchPoints = stage.research;
  if (stage.silicon > 0) cost.silicon = stage.silicon;
  if (stage.quantum > 0) cost.quantum = stage.quantum;
  if (stage.dark_matter > 0) cost.dark_matter = stage.dark_matter;
  if (stage.carbon > 0) cost.carbon = stage.carbon;
  if (stage.oil > 0) cost.oil = stage.oil;
  if (stage.gold_ore > 0) cost.gold_ore = stage.gold_ore;
  return cost;
}
