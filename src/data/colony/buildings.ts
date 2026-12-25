import type { BuildingDef } from '@/types/colony';
import { MATERIAL_NAME_MAP } from '@/data/materialNames';
import { STAR_BUILDINGS as STAR_TECH_BUILDING_DEFS } from '@/data/starTech/buildings';
import { STAR_RECIPES } from '@/data/starTech/index';

// 建筑 ID 常量（单一真值：逻辑层按建筑效果判断一律引用）
export const BUILDING_QUANTUM_LAB = 'B26';  // 量子实验室（研究产出翻倍）
export const BUILDING_SOLAR_ARRAY = 'B29';  // 太阳能阵列
export const BUILDING_FUSION_PLANT = 'B30'; // 聚变电站
// 船坞（V1.5 §8.2；可产稀有度与船坞等级的对应关系唯一真值 = lib/battle/shipyard.RARITY_DOCK_LEVEL）
export const BUILDING_DOCK_1 = 'B32';       // 一级船坞（白）
export const BUILDING_DOCK_2 = 'B33';       // 二级船坞（蓝）
export const BUILDING_DOCK_3 = 'B34';       // 三级船坞（紫、橙）

// ===== 星产专属建筑 B35~B44（M2）=====
// ⚠ 「哪种星产对应哪座建筑」的唯一真值 = `data/planetGoods.PLANET_GOODS[].buildingId`；
//   本块只导出**逻辑层按建筑判断效果时要用的 id 常量**，不要另立一张"星产 ↔ 建筑"映射表。
// ⚠ 效果生效的判据只有一个：`lib/colony/starBuildings.isStarBuildingActive`
//   （已建成 + 已入驻 + **本回合星产供料到位**），各处效果开关都读它，不许自己再看 `assignedPop`/`starved`。
export const BUILDING_FROST_ARRAY = 'B35';   // 寒晶跃迁阵列：所有跃迁 −1 回合（下限 1）
export const BUILDING_TIDE_TRADE = 'B36';    // 潮汐贸易站：特产卖出 +10%
export const BUILDING_FIBER_FARM = 'B37';    // 纤维农场：食物产出 +30%
export const BUILDING_SAND_REFINERY = 'B38'; // 棱砂精炼厂：船坞同时建造 +1（2 → 3）
export const BUILDING_SALT_REFINERY = 'B39'; // 盐化精炼厂：建筑与造船成本 −10%
export const BUILDING_NURSERY = 'B40';       // 育幼温室：殖民地建筑工期 −1 回合（最低 1）
export const BUILDING_MAGNET_ARMOR = 'B41';  // 磁轨装甲：玩家本体血量 +5（25 → 30）
export const BUILDING_LUMEN_LAB = 'B42';     // 荧光生物室：所有星产产出 +1 / 回合
export const BUILDING_MYCELIUM = 'B43';      // 菌丝保温层：殖民地电力消耗 −20%
export const BUILDING_OUTPOST = 'B44';       // 前哨指挥所：所有星产库存上限 +20

/** 船坞等级 → 可产稀有度文案。⚠ 这里**故意不 import lib/battle/shipyard**：
 *  shipyard.ts 需要 getBuildingDef（船坞等级从建筑列表读），若此处反向 import 就成环。
 *  口径的唯一真值是 shipyard.RARITY_DOCK_LEVEL（1=白 / 2=蓝 / 3=紫与橙），改它要同步改这一行。 */
function dockRarityText(level: 1 | 2 | 3): string {
  if (level === 1) return '白';
  if (level === 2) return '蓝';
  return '紫、橙';
}

/** 全部建筑定义（含科技要求） */
export const FULL_BUILDINGS: BuildingDef[] = [
  // ===== 居住类 =====
  { id: 'B1', name: '居住舱', description: '标准化殖民者居住单元，每间容纳5人。模块化设计，可堆叠扩建。', category: 'housing', costGold: 5000, buildTurns: 1, minPop: 0, maxPop: 0, powerConsumption: 2, popCapBonus: 5 },
  { id: 'B2', name: '穹顶都市', description: '巨型穹顶覆盖的完整社区，含内部生态循环。殖民地的骄傲。', category: 'housing', costGold: 15000, costMaterials: { silicon: 30 }, buildTurns: 3, minPop: 0, maxPop: 0, requiresTech: 'T1', powerConsumption: 4, popCapBonus: 20 },

  // ===== 食物生产 =====
  { id: 'B3', name: '气雾栽培舱', description: '悬浮在雾化营养液中的作物矩阵，利用大气氮氧循环种植，是殖民地的第一口粮仓。', category: 'food', costGold: 500, costMaterials: { carbon: 80 }, buildTurns: 2, minPop: 1, maxPop: 5, outputType: 'food', baseOutput: 5, popFactor: 4, powerConsumption: 1 },
  { id: 'B4', name: '蛋白质重组塔', description: '高塔内亿万纳米机器将碳基原料重组为美味蛋白，一条生产线可养活一个城镇。', category: 'food', costGold: 0, costMaterials: { carbon: 200, quantum: 10 }, buildTurns: 3, minPop: 2, maxPop: 7, outputType: 'food', baseOutput: 15, popFactor: 6, requiresTech: 'T2', powerConsumption: 2 },
  { id: 'B5', name: '生态穹顶', description: '全封闭的微型世界，拥有自循环大气与模拟季节，是荒芜星球上的翡翠。', category: 'food', costGold: 0, costMaterials: { carbon: 500, quantum: 5, dark_matter: 5 }, buildTurns: 4, minPop: 3, maxPop: 10, outputType: 'food', baseOutput: 20, popFactor: 8, requiresTech: 'T3', powerConsumption: 3 },

  // ===== 合金生产 =====
  { id: 'B6', name: '电弧熔炼炉', description: '通过可控电弧将原矿瞬间熔化，提纯出高强度结构金属，熔炉的蓝光彻夜不息。', category: 'alloy', costGold: 3000, costMaterials: { silicon: 40 }, buildTurns: 2, minPop: 1, maxPop: 3, outputType: 'alloy', baseOutput: 2, popFactor: 1, powerConsumption: 3 },
  { id: 'B7', name: '纳米铸造阵列', description: '数万枚微型机械在真空中编织金属晶格，每件成品都拥有完美分子排列。', category: 'alloy', costGold: 6000, costMaterials: { silicon: 100 }, buildTurns: 3, minPop: 2, maxPop: 4, outputType: 'alloy', baseOutput: 2, popFactor: 3, requiresTech: 'T4', powerConsumption: 4 },
  { id: 'B8', name: '星核熔炉', description: '利用微型人造奇点产生的极端重力与温度，将物质直接压锻为恒星合金。', category: 'alloy', costGold: 12000, costMaterials: { dark_matter: 10, silicon: 150 }, buildTurns: 5, minPop: 3, maxPop: 8, outputType: 'alloy', baseOutput: 5, popFactor: 5, requiresTech: 'T5', powerConsumption: 5 },

  // ===== 星尘生产 =====
  { id: 'B9', name: '星尘捕获网', description: '一张由超导丝线编织的太空巨网，专门捕捉恒星风与虚空中飘浮的星尘微粒。', category: 'stardust', costGold: 15000, buildTurns: 3, maxCount: 3, minPop: 5, maxPop: 5, outputType: 'stardust', baseOutput: 2, requiresTech: 'T6', powerConsumption: 10 },
  { id: 'B10', name: '星尘共鸣尖塔', description: '一座刺破云层的共振晶体塔，与宇宙背景辐射同频，直接召唤星尘向自身汇聚。', category: 'stardust', costGold: 30000, buildTurns: 6, maxCount: 1, minPop: 8, maxPop: 8, outputType: 'stardust', baseOutput: 4, requiresTech: 'T7', powerConsumption: 15 },

  // ===== 贸易类 =====
  { id: 'B11', name: '星际贸易节点', description: '连接超光速通讯网络的终端，在此每一笔跨星系交易都能让你抽成。', category: 'trade', costGold: 0, costAlloy: 350, costMaterials: { carbon: 100 }, buildTurns: 3, maxCount: 5, minPop: 4, maxPop: 4, outputType: 'gold', goldOutputMin: 500, goldOutputMax: 1000, powerConsumption: 2 },
  { id: 'B12', name: '泛星系金融交易所', description: '悬浮在同步轨道的环形市场，商船无需着陆即可完成交割，你从中征收星港税。', category: 'trade', costGold: 0, costAlloy: 600, costMaterials: { carbon: 200 }, buildTurns: 5, maxCount: 3, minPop: 6, maxPop: 6, outputType: 'gold', goldOutputMin: 1000, goldOutputMax: 2000, requiresTech: 'T8', powerConsumption: 3 },

  // ===== 原料生产（全部需要科技，每种限1） =====
  { id: 'B13', name: '碳氢化合物泵站', description: '钻入沉积层抽取液态碳氢化合物的脉动泵，仿佛在汲取星球黑色的血液。', category: 'material', costGold: 15000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 3, outputType: 'material', outputMaterialId: 'oil', popFactor: 1, requiresTech: 'T9', powerConsumption: 3 },
  { id: 'B14', name: '贵金属提取器', description: '通过声波共振粉碎岩层分离出金砂，随后被磁力线俘获并铸成金条。', category: 'material', costGold: 30000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 2, outputType: 'material', outputMaterialId: 'gold_ore', popFactor: 1, requiresTech: 'T10', powerConsumption: 3 },
  { id: 'B15', name: '碳沉积采集器', description: '竖立于冻土或古老森林中的吸碳塔，收集空气中与地表沉积的固态碳块。', category: 'material', costGold: 5000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 3, outputType: 'material', outputMaterialId: 'carbon', popFactor: 1, requiresTech: 'T11', powerConsumption: 2 },
  { id: 'B16', name: '暗物质捕获阱', description: '深埋于行星内部的探测器阵列，捕捉那些穿透一切物质的暗物质微闪。', category: 'material', costGold: 50000, buildTurns: 3, maxCount: 2, minPop: 1, maxPop: 1, outputType: 'material', outputMaterialId: 'dark_matter', popFactor: 1, requiresTech: 'T12', powerConsumption: 4 },
  { id: 'B17', name: '量子谐振器', description: '共振晶体发出与量子涨落同频的声波，从虚空中震出亚稳态量子簇。', category: 'material', costGold: 50000, buildTurns: 3, maxCount: 2, minPop: 1, maxPop: 1, outputType: 'material', outputMaterialId: 'quantum', popFactor: 1, requiresTech: 'T13', powerConsumption: 4 },
  { id: 'B18', name: '硅晶提取站', description: '扫描整个沙漠或岩层，用激光选择性地熔化含硅矿物，冷却后即得到高纯硅晶。', category: 'material', costGold: 10000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 3, outputType: 'material', outputMaterialId: 'silicon', popFactor: 1, requiresTech: 'T14', powerConsumption: 3 },
  { id: 'B19', name: '地壳深钻平台', description: '一座钻透地壳的移动堡垒，触及蕴藏亿万年的古老油藏。', category: 'material', costGold: 40000, buildTurns: 4, maxCount: 2, minPop: 2, maxPop: 4, outputType: 'material', outputMaterialId: 'oil', popFactor: 2, requiresTech: 'T15', powerConsumption: 5 },
  { id: 'B20', name: '碳基材料合成器', description: '将任何有机物快速热解并重组为纯碳结构材料，甚至杂草都能转化为坚固的碳块。', category: 'material', costGold: 10000, buildTurns: 3, maxCount: 2, minPop: 1, maxPop: 4, outputType: 'material', outputMaterialId: 'carbon', popFactor: 2, requiresTech: 'T16', powerConsumption: 4 },
  { id: 'B21', name: '暗物质压缩阱', description: '利用引力透镜将弥散的暗物质聚集压缩，使其变得可见并可用于提取。', category: 'material', costGold: 100000, buildTurns: 4, maxCount: 2, minPop: 1, maxPop: 2, outputType: 'material', outputMaterialId: 'dark_matter', popFactor: 2, requiresTech: 'T17', powerConsumption: 5 },
  { id: 'B22', name: '地核贵金属熔炼厂', description: '直抵地幔的深井，利用行星内热将分散的黄金熔聚成纯矿脉，再抽取至地表。', category: 'material', costGold: 60000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 3, outputType: 'material', outputMaterialId: 'gold_ore', popFactor: 2, requiresTech: 'T18', powerConsumption: 5 },
  { id: 'B23', name: '量子晶格锻炉', description: '将谐振器捕获的量子簇放入晶格场中培育生长，最终得到稳定的大块量子晶体。', category: 'material', costGold: 80000, buildTurns: 2, maxCount: 2, minPop: 1, maxPop: 3, outputType: 'material', outputMaterialId: 'quantum', popFactor: 2, requiresTech: 'T19', powerConsumption: 5 },
  { id: 'B24', name: '硅基晶圆制造矩阵', description: '全自动的真空光刻巨构，将硅晶打磨成原子级平整的晶圆，是任何高算力芯片的母体。', category: 'material', costGold: 20000, buildTurns: 3, maxCount: 2, minPop: 2, maxPop: 4, outputType: 'material', outputMaterialId: 'silicon', popFactor: 2, requiresTech: 'T20', powerConsumption: 4 },

  // ===== 功能类 =====
  { id: 'B25', name: '研究实验室', description: '装备了最先进分析仪器的研究中心，每一位科学家都在推进文明的知识边界。', category: 'functional', costGold: 8000, buildTurns: 1, minPop: 1, maxPop: 5, outputType: 'research', baseOutput: 0, popFactor: 20, powerConsumption: 6 },
  { id: BUILDING_QUANTUM_LAB, name: '量子实验室', description: '接近绝对零度的量子计算与实验设施，将研究实验室的产出效率倍增。', category: 'functional', costGold: 15000, buildTurns: 3, maxCount: 1, minPop: 5, maxPop: 5, requiresTech: 'T21', powerConsumption: 8 },
  { id: 'B27', name: '星河议政厅', description: '殖民地行政中枢，解锁招募领袖的功能。', category: 'functional', costGold: 10000, buildTurns: 1, maxCount: 1, minPop: 0, maxPop: 0, powerConsumption: 2 },
  { id: 'B28', name: '克隆中心', description: '生物克隆设施，加速人口增长。存在伦理争议——但在殖民前线，实用主义压倒一切。', category: 'functional', costGold: 30000, buildTurns: 3, maxCount: 1, minPop: 1, maxPop: 1, requiresTech: 'T22', powerConsumption: 8, cloneInterval: 2 },

  // ===== 电能生产 =====
  { id: BUILDING_SOLAR_ARRAY, name: '太阳能阵列', description: '铺设在殖民地外围的巨型光伏矩阵，利用恒星辐射为基地提供基础电力。转化效率不高，但建造简单、无需原料。电能产出 = 5 + 3×人口。', category: 'power', costGold: 10000, costMaterials: { silicon: 300 }, buildTurns: 2, minPop: 1, maxPop: 3, outputType: 'power', baseOutput: 5, popFactor: 3, powerConsumption: 0 },
  { id: BUILDING_FUSION_PLANT, name: '聚变电站', description: '磁约束等离子体核心反应炉，将轻元素直接转化为巨量热能发电。殖民地从矿石社会迈向工业文明的真正标志。电能产出 = 10 + 10×人口。', category: 'power', costGold: 25000, costMaterials: { quantum: 150 }, buildTurns: 4, maxCount: 3, minPop: 2, maxPop: 5, outputType: 'power', baseOutput: 10, popFactor: 10, requiresTech: 'T26', powerConsumption: 0 },
  { id: 'B31', name: '反物质反应堆', description: '悬浮在真空舱内的反质子环——每一毫克反物质湮灭释放的能量足以驱动整座城市。建造代价极高，但让电能不再成为制约。电能产出 = 20 + 16×人口。', category: 'power', costGold: 80000, costMaterials: { dark_matter: 300 }, buildTurns: 6, maxCount: 2, minPop: 3, maxPop: 8, outputType: 'power', baseOutput: 20, popFactor: 16, requiresTech: 'T27', powerConsumption: 0 },

  // ===== 船坞（V1.5 §8.2 / §11 #16：电力 6 / 10 / 18；造价、工期、入驻人口逐条取 §8.2 的表）=====
  // 可产稀有度由船坞等级决定（白 / 蓝 / 紫+橙），能造哪个系列由**科技**决定（§9），
  // 所以三座船坞本身都不写 requiresTech：白卡默认可造，蓝/紫/橙卡的门槛在科技树上。
  { id: BUILDING_DOCK_1, name: '一级船坞', description: '最简的轨道装配台，桁架吊臂沿龙骨移动，把标准舰体一节节焊接成型。能造出白卡战舰。', category: 'shipyard', costGold: 8000, costAlloy: 100, buildTurns: 2, maxCount: 1, minPop: 2, maxPop: 2, powerConsumption: 6 },
  { id: BUILDING_DOCK_2, name: '二级船坞', description: '封闭式装配车间，恒温无尘，晶格焊接机在舰体上织出精良的装甲层。能造出蓝卡战舰。', category: 'shipyard', costGold: 20000, costAlloy: 200, costMaterials: { silicon: 50 }, buildTurns: 3, maxCount: 1, minPop: 3, maxPop: 3, powerConsumption: 10 },
  { id: BUILDING_DOCK_3, name: '三级船坞', description: '环绕行星的巨型船台，暗物质约束环与量子晶格炉同时点火，只为打造一支舰队的旗舰。能造出紫卡与橙卡战舰。', category: 'shipyard', costGold: 60000, costAlloy: 300, costMaterials: { dark_matter: 10, quantum: 10 }, buildTurns: 4, maxCount: 1, minPop: 4, maxPop: 4, powerConsumption: 18 },

  // ===== 星产专属建筑（M2；B35~B44，每座对应一种星产）=====
  // 口径：docs/04 §15.2 / §16.5；docs/05 M2-1。
  //  · `category: 'functional'`（现有「功能」分组，不新增分组）；
  //  · `maxCount: 1`（专项设施，不量产）；`minPop = maxPop`（固定岗位，入驻才生效）；
  //  · **每回合吃自己那种星产**（消耗量唯一算法 = `lib/colony/starBuildings.starBuildingUpkeepOf`，
  //    即产出区间的下位中位数，不在这里写死，避免两处真值）；
  //  · 星产不足 → 本回合停摆（不拆不降级），效果开关统一读 `isStarBuildingActive`。
  { id: BUILDING_FROST_ARRAY, name: '寒晶跃迁阵列', description: '以寒晶的超导相变撑起一圈跃迁校准环，把每一次跃迁的头尾各缩短一段。', category: 'functional', costGold: 50000, costAlloy: 300, costGoods: { frost_crystal: 12 }, buildTurns: 4, maxCount: 1, minPop: 2, maxPop: 2, requiresTech: 'T37', powerConsumption: 8 },
  { id: BUILDING_TIDE_TRADE, name: '潮汐贸易站', description: '把潮髓的缓流做成谈判桌上的节拍器，客商在这里总会多让一分利。', category: 'functional', costGold: 40000, costAlloy: 200, costGoods: { tide_marrow: 12 }, buildTurns: 3, maxCount: 1, minPop: 3, maxPop: 3, requiresTech: 'T38', powerConsumption: 6 },
  { id: BUILDING_FIBER_FARM, name: '纤维农场', description: '芽胞丝在无土槽架上层层铺开，把贫瘠星球的第一口粮食织出来。', category: 'functional', costGold: 40000, costAlloy: 200, costGoods: { spore_fiber: 12 }, buildTurns: 3, maxCount: 1, minPop: 2, maxPop: 2, requiresTech: 'T39', powerConsumption: 6 },
  { id: BUILDING_SAND_REFINERY, name: '棱砂精炼厂', description: '把棱砂压成高纯基板，船台的龙门吊从此可以同时伺候三条龙骨。', category: 'functional', costGold: 45000, costAlloy: 250, costGoods: { sand_crystal: 12 }, buildTurns: 4, maxCount: 1, minPop: 2, maxPop: 2, requiresTech: 'T40', powerConsumption: 10 },
  { id: BUILDING_SALT_REFINERY, name: '盐化精炼厂', description: '盐核在高压釜里析出工业级催化盐，让每一份建材都省下一成料。', category: 'functional', costGold: 50000, costAlloy: 250, costGoods: { salt_core: 12 }, buildTurns: 4, maxCount: 1, minPop: 2, maxPop: 2, requiresTech: 'T41', powerConsumption: 8 },
  { id: BUILDING_NURSERY, name: '育幼温室', description: '生机素喂养的育苗舱昼夜不熄灯，工程队进场时总能少等一季。', category: 'functional', costGold: 45000, costAlloy: 200, costGoods: { vita_essence: 12 }, buildTurns: 4, maxCount: 1, minPop: 3, maxPop: 3, requiresTech: 'T42', powerConsumption: 6 },
  { id: BUILDING_MAGNET_ARMOR, name: '磁轨装甲', description: '磁重岩碾成纳米叠层，一块块贴到母舰的本体舱壁上，硬得像一段山脊。', category: 'functional', costGold: 55000, costAlloy: 350, costGoods: { magnet_stone: 15 }, buildTurns: 4, maxCount: 1, minPop: 3, maxPop: 3, requiresTech: 'T43', powerConsumption: 12 },
  { id: BUILDING_LUMEN_LAB, name: '荧光生物室', description: '荧光藻在暗室里连成一条发光的带子，把矿脉里剩余的那点东西也照出来。', category: 'functional', costGold: 50000, costAlloy: 250, costGoods: { lumen_algae: 12 }, buildTurns: 3, maxCount: 1, minPop: 2, maxPop: 2, requiresTech: 'T44', powerConsumption: 8 },
  { id: BUILDING_MYCELIUM, name: '菌丝保温层', description: '冻菌毯在厂房外壁铺成活着的一层被，热量跑不出去，电表也慢下来。', category: 'functional', costGold: 40000, costAlloy: 200, costGoods: { tundra_mat: 10 }, buildTurns: 3, maxCount: 1, minPop: 1, maxPop: 1, requiresTech: 'T45', powerConsumption: 4 },
  { id: BUILDING_OUTPOST, name: '前哨指挥所', description: '以遗构核为心脏的前沿指挥中枢，替整颗星球的矿脉重新划线。', category: 'functional', costGold: 60000, costAlloy: 400, costGoods: { ruin_core: 8 }, buildTurns: 5, maxCount: 1, minPop: 4, maxPop: 4, requiresTech: 'T46', powerConsumption: 12 },

  // ===== 星工制造建筑（阶段 4A：B45~B54，由 data/starTech/buildings 并入）=====
  // 定义对象与 STAR_BUILDINGS 是同一份引用（只读数据，不复制字段）；category = 'starTech'。
  // ⚠ 常驻耗电不走通用循环（economy.ts 对 starTech 跳过）；在制耗电由 starIndustry 动态计。
  ...STAR_TECH_BUILDING_DEFS,
];

/** 根据ID获取建筑定义 */
export function getBuildingDef(id: string): BuildingDef | undefined {
  return FULL_BUILDINGS.find((b) => b.id === id);
}

/** 获取当前可建造的建筑（已满足科技要求） */
export function getBuildableBuildings(researchedIds: string[]): BuildingDef[] {
  return FULL_BUILDINGS.filter((b) => !b.requiresTech || researchedIds.includes(b.requiresTech));
}

/** 星产专属建筑（B35~B44）的效果文案（`getBuildingEffect` 的唯一来源）。
 *  ⚠ 停摆（星产不足）不改变这句话 —— 停摆状态由建筑卡片另行标注（cell 的 starved 位）。 */
const STAR_BUILDING_EFFECTS: Record<string, string> = {
  [BUILDING_FROST_ARRAY]: '所有跃迁 −1 回合（下限 1）',
  [BUILDING_TIDE_TRADE]: '特产卖出 +10%',
  [BUILDING_FIBER_FARM]: '食物产出 +30%',
  [BUILDING_SAND_REFINERY]: '船坞同时生产 +1（2 → 3）',
  [BUILDING_SALT_REFINERY]: '建筑与造船成本 −10%',
  [BUILDING_NURSERY]: '殖民地建筑工期 −1 回合（最低 1）',
  [BUILDING_MAGNET_ARMOR]: '玩家本体血量 +5（25 → 30）',
  [BUILDING_LUMEN_LAB]: '所有星产产出 +1/回合',
  [BUILDING_MYCELIUM]: '殖民地电力消耗 −20%',
  [BUILDING_OUTPOST]: '所有星产库存上限 +20',
};

/** 获取建筑产出效果描述（**唯一真值**：科技解锁提示与殖民地建筑卡片共用，勿再另写一份）。
 *  数值一律读 BuildingDef（popCapBonus / cloneInterval / 产出公式），不要在本函数里写死数字。 */
export function getBuildingEffect(bd: BuildingDef): string {
  const min = bd.minPop, max = bd.maxPop;
  // 星工制造建筑（B45–B54）：从 STAR_RECIPES 的 buildingId / tier 推导配方数与阶位，不写死数字
  if (bd.category === 'starTech') {
    const recipes = STAR_RECIPES.filter((r) => r.buildingId === bd.id);
    if (recipes.length === 0) return '星工制造专用建筑（在「星工制造」页安排产线）';
    const tierLabel = (t: number) => (t === 1 ? '一阶' : t === 2 ? '二阶' : '三阶');
    const tiers = Array.from(new Set(recipes.map((r) => r.tier))).sort((a, b) => a - b);
    const tierNames = tiers.map(tierLabel);
    if (recipes.every((r) => r.id.startsWith('M'))) {
      return `星工材料基座：可生产 ${recipes.length} 种${tierNames.join('/')}特材配方（${recipes[0].id}–${recipes[recipes.length - 1].id}）`;
    }
    const tierCounts = tiers.map((t) => recipes.filter((r) => r.tier === t).length);
    const allSame = tierCounts.every((n) => n === tierCounts[0]);
    const productText = allSame
      ? `${tierNames.join('/')}制品各 ${tierCounts[0]} 种`
      : tiers.map((t, i) => `${tierNames[i]}制品 ${tierCounts[i]} 种`).join('、');
    return `星工研究院：可生产${productText}（共 ${recipes.length} 种配方）`;
  }
  // 居住类：人口上限一律读 BuildingDef.popCapBonus（唯一真值，与 calcPopCap 同源；
  // 历史上这里手写「B1 提供5 / B2 提供额外10」，而结算给 B2 +20 → 玩家看到 10 实得 20）
  if (bd.category === 'housing') {
    return bd.popCapBonus ? `提供${bd.popCapBonus}人口上限` : '提供居住空间，提升人口上限';
  }
  // 功能类特殊建筑
  if (bd.id === BUILDING_QUANTUM_LAB) return '使所有研究实验室产出 +50%（领袖的量子实验室加成可再提高）';
  if (bd.id === 'B27') return '解锁领袖招募功能';
  if (bd.id === 'B28') return `每${bd.cloneInterval ?? 2}回合免费+1人口（需1人入驻）`;
  // 星产建筑（M2）：效果文案的唯一真值（数值口径见 docs/04 §16.5；停摆在建筑卡片另标）
  const starEffect = STAR_BUILDING_EFFECTS[bd.id];
  if (starEffect) return starEffect;
  // 船坞：可产稀有度读本文件的 dockRarityText（口径与 lib/battle/shipyard.RARITY_DOCK_LEVEL 一致）
  if (bd.category === 'shipyard') {
    const lv = bd.id === BUILDING_DOCK_3 ? 3 : bd.id === BUILDING_DOCK_2 ? 2 : 1;
    return `可建造${dockRarityText(lv)}卡战舰（造舰在机库页签的船坞面板）`;
  }
  if (bd.category === 'power') {
    const lo = (bd.baseOutput || 0) + (bd.popFactor || 0) * bd.minPop;
    const hi = (bd.baseOutput || 0) + (bd.popFactor || 0) * bd.maxPop;
    return bd.minPop === bd.maxPop ? `每回合产出${lo}电能` : `${bd.minPop}人产出${lo}电能，满人${bd.maxPop}人产出${hi}电能`;
  }
  if (min === 0 && max === 0) return '功能建筑';

  const base = bd.baseOutput || 0;
  const pf = bd.popFactor || 0;

  switch (bd.outputType) {
    case 'food':
    case 'alloy': {
      const unit = bd.outputType === 'food' ? '食物' : '合金';
      const lo = base + pf * min, hi = base + pf * max;
      return min === max ? `每回合产出${lo}${unit}` : `${min}人产出${lo}${unit}，满人${max}人产出${hi}${unit}`;
    }
    case 'stardust':
      return `每回合产出${base}星尘（固定产出）`;
    case 'gold':
      return `每回合产出${bd.goldOutputMin}~${bd.goldOutputMax}金币`;
    case 'material': {
      const mat = MATERIAL_NAME_MAP[bd.outputMaterialId || ''] || '原料';
      const lo = base + pf * min, hi = base + pf * max;
      return min === max ? `每回合产出${lo}${mat}` : `${min}人产出${lo}${mat}，满人${max}人产出${hi}${mat}`;
    }
    case 'research': {
      const lo = base + pf * min, hi = base + pf * max;
      return `${min}人产出${lo}科研点，满人${max}人产出${hi}科研点`;
    }
    default:
      return '功能建筑';
  }
}
