'use strict';
/* ============================================================================
   星工制造 · 阶段 1（M1 数据底座）+ 阶段 2（M2 核心纯逻辑）+ 阶段 3（M3 接入真实回合与供电）+ 阶段 4A（M4 数据面接入）+ 阶段 4B（星工出口 / 行情 / 总资产）+ 阶段 5A（顶层页签 / 三视图 / 产线动作接线）+ 阶段 5B1（殖民面板科研/建筑星工门槛与新美术占位）+ 阶段 5B2（贸易·星工出口接线 / 星产直销全链移除）验收
   用法：node --import ./scripts/register-ts.mjs scripts/check-star-industry.cjs

   阶段 1 验证数据底座与存档骨架（原有 247 项原样保留）；阶段 2 追加星工纯逻辑测试；
   阶段 3 追加真实供电门、economy/colonyTurn/useTurn 接线、自动连产与真实回合顺序回放；
   阶段 4A 追加 19 科技/10 建筑并入现有数据表、研究样件扣费、建筑成本/上限/取消/拆除、
   领袖专属制品升级、造舰/补舰扣减与取消/拆坞全额返还（不含星工出口行情与 UI 新页面，留给 4B/5）。
   阶段 4B 追加星工行情每回合独立波动（±25%、按 basePrice、股票休市也滚、随机抽取排在旧随机之后）、
   星工出口单价/门禁/出售纯函数、总资产按基准价计星工库存、useTrade/useGameState 稳定 action 接线。
   阶段 5A 追加星工制造顶层页签、StarTechPanel 三视图（生产线 / 仓库 / 图谱）、useStarTech 四动作与
   App → GameScreen → StarTechPanel 的稳定 props 接线源码断言（不改 ColonyPanel / TradePanel / 数值 / 存档）。
   阶段 5B1 只改展示层（ColonyPanel / StarArt / data/colony/buildings 的效果文案）：科研样件徽章与库存门槛、
   建筑「深空制造」分类与星工实物门槛、B45–B54 与新科技美术占位；不改数值、存档、纯逻辑与其他面板。
   阶段 5B2 只接贸易·星工出口（StarExportPanel + TradePanel / GameScreen / App 稳定 props 链路）并移除
   星产现金直销全链（SELL_PLANET_GOODS 类型 / reducer / hook / UI / miningView 行模型 / 旧卖价 helper）；
   不改数值、存档、纯算法与 StarTechPanel / ColonyPanel。
   数值基准：`航空生涯之旅_星工制造_生产公式与利润表_V4.1.xlsx`（2026-12-25 更新版）。
   下方 WORKBOOK 是从工作簿逐格导出的冻结快照，用于逐条核对全部静态数据；它不是第二份业务真值。
   覆盖：
     ① 数量 / 唯一 ID / 导出映射
     ② 输入合法性、阶位与来源（含 SP01–SP08 绝无 planetGood）
     ③ 24 特材 + 24 制品逐条对工作簿（名称/阶位/描述/E列输入/F列周期/J列价/八院归属）
     ④ 19 科技：131,600 RP、99 回合、四阶段分组合计、T49、八院三阶映射
     ⑤ 10 建筑：完整快照、三类成本 id、固定人员、阶段 4A 已并入 FULL_BUILDINGS（54 座）
     ⑥ 22 领袖两档费用、13 舰追加制品
     ⑦ 初始态 / GameState / SAVE_VERSION=12 / 存档往返 / 旧档兜底 / migrateSave
     ⑧ normalize：空值、非法 id、负数、非整数、行情回落、codex 去重、lines/batch 结构、引用隔离
     ⑨ 阶段 2：inventory 缺料/扣减、科技解锁与唯一开工门、开工/停机/stopAll、回合推进冻结与连产、
        在制耗电、视图六态 + 暂停标记
     ⑩ 阶段 3：星工在制耗电计入 computeColonyPower/computeColonyEconomy、processColonyTurn 返回真实
        blackout、getStarStartGate 供电门与保护、自动连产、真实回合顺序回放、useTurn/预告/ColonyPanel 接线
     ⑪ 阶段 4A：ALL_TECHS=65 / FULL_BUILDINGS=54 与旧数据指纹不变；研究/建造/领袖/造舰/补舰的
        星工实物校验、扣减、失败零改动、取消/拆除/拆坞全额返还、在制拆除守卫、旧队列兼容
     ⑫ 阶段 4B：行情 50/50±25%、不累计、休市照滚、旧随机顺序与旧字段基线哈希不变、不 mutate；
        出口公式（声望/需求/特产 buff 不参与）、位置门禁、非法输入零改动、成功扣库存并记正数金币流水；
        总资产按 basePrice 计 24+24 库存（不用 productPrices、不计卖价加成）、processShipTurn 股息/誊录仪接线
     ⑬ 阶段 5A：TabId/tabs 位置（production→starTech→products）/shortLabel 星工；手机底栏仍全渲染无 slice；
        useStarTech 四动作先过 getStarStartGate 再调纯 starStartBatch；稳定引用经 useGameState/App/GameScreen
        直达已 memo 的 StarTechPanel；三视图、五分类、所有配方门禁/在制锁定/进度/预计产出与美术占位尺寸源码锁
     ⑭ 阶段 5B1：ColonyPanel 科研/建筑/人口分类含 starTech；科研选项带 costStarItems/starPhase、阶段徽章、
        星工样件现有/需要、研究按钮 disabled 加样件门槛；建筑卡固定整件星工实物、按钮 missingStar 门槛、
        B45–B54 用 StarArt building 占位（带 aria）；StarArt tech 64px 图标位；getBuildingEffect 星工分支
     ⑮ 阶段 5B2：TradePanel 增「星工出口」子页（star-export）；StarExportPanel 只列在库 SP（STAR_PRODUCT_IDS 顺序）、
        价格 / 门禁 / 到账走 lib/starTech/sell.ts、不读 sellDemands 与声望；App → GameScreen → TradePanel 的
        onSellStarProduct + starSellState 透传；全 src 无 SELL_PLANET_GOODS / sellPlanetGoods / planetGoodRows /
        planetGoodTradeRows / onSellPlanetGoods 与旧卖价 helper 残留
   ============================================================================ */
const { isDeepStrictEqual } = require('node:util');

let passed = 0;
const fails = [];
function check(ok, label, detail) {
  if (ok) {
    passed++;
    console.log('  ✓ ' + label);
  } else {
    fails.push(label + (detail ? ' → ' + detail : ''));
    console.log('  ✗ ' + label + (detail ? ' → ' + detail : ''));
  }
}
const J = (v) => JSON.stringify(v);
const eq = (a, b) => isDeepStrictEqual(a, b);
const clone = (v) => JSON.parse(JSON.stringify(v));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const sum = (arr) => arr.reduce((a, b) => a + b, 0);
function idRange(prefix, from, to) {
  const out = [];
  for (let n = from; n <= to; n++) out.push(prefix + String(n).padStart(2, '0'));
  return out;
}

/** 工作簿冻结快照（字段名已按 TS 定义命名）。 */
const WORKBOOK = {
  "materials": [
    {
      "id": "M01",
      "name": "星纹碳金",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "carbon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "gold_ore",
          "amount": 1
        }
      ],
      "turns": 1,
      "basePrice": 850,
      "buildingId": "B45"
    },
    {
      "id": "M02",
      "name": "芳烃碳晶",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "carbon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "oil",
          "amount": 1
        }
      ],
      "turns": 1,
      "basePrice": 750,
      "buildingId": "B45"
    },
    {
      "id": "M03",
      "name": "碳化硅晶须",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "carbon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "silicon",
          "amount": 1
        }
      ],
      "turns": 1,
      "basePrice": 650,
      "buildingId": "B45"
    },
    {
      "id": "M04",
      "name": "量子碳笼",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "carbon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "quantum",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2100,
      "buildingId": "B45"
    },
    {
      "id": "M05",
      "name": "暗质碳海绵",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "carbon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "dark_matter",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2150,
      "buildingId": "B45"
    },
    {
      "id": "M06",
      "name": "金烃润滑晶",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "gold_ore",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "oil",
          "amount": 1
        }
      ],
      "turns": 1,
      "basePrice": 1000,
      "buildingId": "B45"
    },
    {
      "id": "M07",
      "name": "金硅晶格",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "gold_ore",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "silicon",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 1400,
      "buildingId": "B45"
    },
    {
      "id": "M08",
      "name": "量子金丝",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "gold_ore",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "quantum",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2350,
      "buildingId": "B45"
    },
    {
      "id": "M09",
      "name": "暗金屏蔽膜",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "gold_ore",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "dark_matter",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2400,
      "buildingId": "B45"
    },
    {
      "id": "M10",
      "name": "光芯树脂",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "oil",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "silicon",
          "amount": 1
        }
      ],
      "turns": 1,
      "basePrice": 800,
      "buildingId": "B45"
    },
    {
      "id": "M11",
      "name": "量子流变液",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "oil",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "quantum",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2250,
      "buildingId": "B45"
    },
    {
      "id": "M12",
      "name": "暗质相变膜",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "oil",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "dark_matter",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2300,
      "buildingId": "B45"
    },
    {
      "id": "M13",
      "name": "量子点硅晶",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "silicon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "quantum",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2150,
      "buildingId": "B45"
    },
    {
      "id": "M14",
      "name": "暗硅光子晶体",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "silicon",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "dark_matter",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 2200,
      "buildingId": "B45"
    },
    {
      "id": "M15",
      "name": "暗量子凝露",
      "tier": 1,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "raw",
          "id": "quantum",
          "amount": 1
        },
        {
          "source": "raw",
          "id": "dark_matter",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 3350,
      "buildingId": "B45"
    },
    {
      "id": "M16",
      "name": "星纹超导骨架",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M01",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M08",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 6200,
      "buildingId": "B46"
    },
    {
      "id": "M17",
      "name": "暗金屏蔽陶瓷",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M03",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M09",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 6050,
      "buildingId": "B46"
    },
    {
      "id": "M18",
      "name": "零耗散光子晶格",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M07",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M13",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 8050,
      "buildingId": "B46"
    },
    {
      "id": "M19",
      "name": "暗质相变储能芯",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M05",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M12",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 8950,
      "buildingId": "B46"
    },
    {
      "id": "M20",
      "name": "全息光芯母料",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M10",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M14",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 6000,
      "buildingId": "B46"
    },
    {
      "id": "M21",
      "name": "量子自旋玻璃",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M04",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M15",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 9950,
      "buildingId": "B46"
    },
    {
      "id": "M22",
      "name": "芳烃自愈凝胶",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M02",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M11",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 6000,
      "buildingId": "B46"
    },
    {
      "id": "M23",
      "name": "相变润滑膜",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M06",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M12",
          "amount": 1
        }
      ],
      "turns": 2,
      "basePrice": 6300,
      "buildingId": "B46"
    },
    {
      "id": "M24",
      "name": "拓扑量子线阵",
      "tier": 2,
      "description": "中间材料（内部流转，不直接外售）",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M08",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M15",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 10200,
      "buildingId": "B46"
    }
  ],
  "products": [
    {
      "id": "SP01",
      "name": "光谱自适应织物",
      "tier": 1,
      "description": "可吸收环境辐射并调整发光光谱的柔性材料，用于舱内显示、低功耗照明、航天服标识与可折叠光幕。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M02",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M10",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M14",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 46000,
      "buildingId": "B47"
    },
    {
      "id": "SP02",
      "name": "深空相变蓄热器",
      "tier": 1,
      "description": "以暗质相变材料吸收并封存热能，在需要时稳定释放，用于极地基地、深空舱段与工业余热回收。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M03",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M05",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M12",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 48000,
      "buildingId": "B48"
    },
    {
      "id": "SP03",
      "name": "磁记忆自愈蒙皮",
      "tier": 1,
      "description": "由星纹碳金、芳烃碳晶与碳化硅晶须构成的结构蒙皮，受损后可通过磁记忆与晶格重构恢复连续性，适用于船体和轨道设施。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M01",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M02",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M03",
          "amount": 1
        }
      ],
      "turns": 3,
      "basePrice": 52000,
      "buildingId": "B49"
    },
    {
      "id": "SP04",
      "name": "固态光子储能器",
      "tier": 1,
      "description": "将多波段辐射压缩存储于晶格中，无需外部供电即可长期输出照明，适用于舱段、信标和应急设备。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M01",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M10",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M14",
          "amount": 1
        }
      ],
      "turns": 4,
      "basePrice": 68000,
      "buildingId": "B50"
    },
    {
      "id": "SP05",
      "name": "细胞再生诱导剂",
      "tier": 1,
      "description": "以量子流变液递送量子碳笼封装的修复信号，并由量子点硅晶调谐，在细胞尺度启动再生程序，用于创伤治疗、组织再生和深空医疗。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M04",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M11",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M13",
          "amount": 1
        }
      ],
      "turns": 4,
      "basePrice": 84000,
      "buildingId": "B51"
    },
    {
      "id": "SP06",
      "name": "极低温相变冷却器",
      "tier": 1,
      "description": "以金烃润滑晶降低界面热阻，配合暗质相变膜与暗金屏蔽膜吸收并封存热量，为精密设备、样本运输和高温作业提供无运动部件的冷却。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M06",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M09",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M12",
          "amount": 1
        }
      ],
      "turns": 4,
      "basePrice": 96000,
      "buildingId": "B52"
    },
    {
      "id": "SP07",
      "name": "古环境声学重构仪",
      "tier": 1,
      "description": "从矿物应力纹、分子残留与量子涨落中重建古代环境声场，用于考古、行星地质研究和遗构调查。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M04",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M08",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M13",
          "amount": 1
        }
      ],
      "turns": 4,
      "basePrice": 108000,
      "buildingId": "B53"
    },
    {
      "id": "SP08",
      "name": "跨维度观测透镜",
      "tier": 1,
      "description": "以暗量子凝露和量子金丝构成观测界面，可读取邻近维度的微弱信息泄漏，用于异常空间研究与高能物理实验。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M07",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M08",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M15",
          "amount": 1
        }
      ],
      "turns": 4,
      "basePrice": 150000,
      "buildingId": "B54"
    },
    {
      "id": "SP09",
      "name": "全姿态惯性补偿器",
      "tier": 2,
      "description": "利用磁重岩与相变膜抵消外部加速度和姿态扰动，为精密仪器、货运容器和零重力实验提供稳定基准。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M17",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M23",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "magnet_stone",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "salt_core",
          "amount": 2
        }
      ],
      "turns": 4,
      "basePrice": 240000,
      "buildingId": "B54"
    },
    {
      "id": "SP10",
      "name": "神经再生医疗舱",
      "tier": 2,
      "description": "结合全息神经映射与自愈凝胶，对中枢神经系统进行低损伤修复，并维持治疗期间的意识与代谢稳定。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M22",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M04",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "vita_essence",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 2
        }
      ],
      "turns": 4,
      "basePrice": 320000,
      "buildingId": "B51"
    },
    {
      "id": "SP11",
      "name": "深空引力波成像仪",
      "tier": 2,
      "description": "通过光子晶格与超导骨架探测微弱引力波并重建波源图像，用于深空测绘、不可见大质量天体定位和异常天体研究。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M15",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "sand_crystal",
          "amount": 3
        }
      ],
      "turns": 5,
      "basePrice": 360000,
      "buildingId": "B53"
    },
    {
      "id": "SP12",
      "name": "闭环生态培养球",
      "tier": 2,
      "description": "将生产者、消费者、分解者与水热循环封闭在球体内，用于长期生态实验、行星环境预演和生物样本保存。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M22",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M19",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "spore_fiber",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "vita_essence",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tundra_mat",
          "amount": 2
        }
      ],
      "turns": 5,
      "basePrice": 400000,
      "buildingId": "B52"
    },
    {
      "id": "SP13",
      "name": "零点能供热核心",
      "tier": 2,
      "description": "利用超导骨架和暗质储能芯从真空涨落中提取热能，为深空前哨和极端环境设备提供无需常规燃料的热源。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M19",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 2
        }
      ],
      "turns": 5,
      "basePrice": 420000,
      "buildingId": "B48"
    },
    {
      "id": "SP14",
      "name": "全感官记忆晶片",
      "tier": 2,
      "description": "将视觉、听觉、嗅觉及神经状态同步写入晶片，用于训练、外交记录、记忆备份与事故调查。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 2
        }
      ],
      "turns": 5,
      "basePrice": 460000,
      "buildingId": "B47"
    },
    {
      "id": "SP15",
      "name": "生物时序控制器",
      "tier": 2,
      "description": "通过局部时序场调节细胞代谢和胚胎发育，不改变外部环境时间，适用于农业、医疗和生物工程。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "sand_crystal",
          "amount": 2
        }
      ],
      "turns": 5,
      "basePrice": 480000,
      "buildingId": "B50"
    },
    {
      "id": "SP16",
      "name": "自愈式巨构缆束",
      "tier": 2,
      "description": "由超导骨架和自愈陶瓷构成的承力缆束，可在微裂纹阶段重新分配载荷，用于太空电梯、轨道环和大型居住结构。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M17",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M23",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "magnet_stone",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 2
        }
      ],
      "turns": 6,
      "basePrice": 520000,
      "buildingId": "B49"
    },
    {
      "id": "SP17",
      "name": "行星生态重启核",
      "tier": 3,
      "description": "将微生物、孢子、光合生物和储能循环封装为可部署核心，用于修复死寂行星表层生态，是行星改造的前置设备。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M22",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M19",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "vita_essence",
          "amount": 6
        },
        {
          "source": "planetGood",
          "id": "spore_fiber",
          "amount": 6
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tundra_mat",
          "amount": 3
        }
      ],
      "turns": 8,
      "basePrice": 1080000,
      "buildingId": "B52"
    },
    {
      "id": "SP18",
      "name": "上古文明记忆核",
      "tier": 3,
      "description": "以遗构核为索引，将多个文明的神经记录、语言模型与文化档案封装为可读取晶核，是考古、外交与科技逆向工程的重要资料体。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 3
        }
      ],
      "turns": 8,
      "basePrice": 1200000,
      "buildingId": "B53"
    },
    {
      "id": "SP19",
      "name": "超空间双向锚",
      "tier": 3,
      "description": "成对部署的超空间装置，可在两个锚点之间建立短时通道，供人员、小型货物和紧急通信跨星传输。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M17",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 2
        }
      ],
      "turns": 8,
      "basePrice": 1320000,
      "buildingId": "B49"
    },
    {
      "id": "SP20",
      "name": "曲率折叠运输舱",
      "tier": 3,
      "description": "利用折痕式曲率场将舱体与货物投送至远端坐标，适用于跨星物资运输、高价值样本回收和战略后勤。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M17",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 4
        }
      ],
      "turns": 12,
      "basePrice": 1480000,
      "buildingId": "B50"
    },
    {
      "id": "SP21",
      "name": "文明演化推演核",
      "tier": 3,
      "description": "以遗构数据为初始条件，对技术、人口、生态与社会结构进行多路径推演，为长期政策和文明风险评估提供依据。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 3
        }
      ],
      "turns": 10,
      "basePrice": 1520000,
      "buildingId": "B47"
    },
    {
      "id": "SP22",
      "name": "跨物种共感矩阵",
      "tier": 3,
      "description": "将语言、情绪与感知模式转换为可跨物种接收的谐振信号，用于首次接触、外交谈判和大规模危机协调。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M20",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 1
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 4
        }
      ],
      "turns": 10,
      "basePrice": 1680000,
      "buildingId": "B51"
    },
    {
      "id": "SP23",
      "name": "恒星光子凝聚核",
      "tier": 3,
      "description": "将恒星辐射压缩为可稳定输运的高能光子体，作为深空设施、生态舱和行星农业的长效供能单元。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M19",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M23",
          "amount": 1
        },
        {
          "source": "planetGood",
          "id": "sand_crystal",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "lumen_algae",
          "amount": 3
        }
      ],
      "turns": 10,
      "basePrice": 1900000,
      "buildingId": "B48"
    },
    {
      "id": "SP24",
      "name": "星系引力调控阵列",
      "tier": 3,
      "description": "由多组超导节点和遗构核组成的可部署阵列，用于测量并微调恒星系尺度的引力分布，稳定航道、轨道与巨构施工环境。",
      "inputs": [
        {
          "source": "starMaterial",
          "id": "M16",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M18",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M21",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M23",
          "amount": 2
        },
        {
          "source": "starMaterial",
          "id": "M24",
          "amount": 2
        },
        {
          "source": "planetGood",
          "id": "ruin_core",
          "amount": 3
        },
        {
          "source": "planetGood",
          "id": "frost_crystal",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "tide_marrow",
          "amount": 4
        },
        {
          "source": "planetGood",
          "id": "sand_crystal",
          "amount": 4
        }
      ],
      "turns": 12,
      "basePrice": 2800000,
      "buildingId": "B54"
    }
  ],
  "techs": [
    {
      "id": "T47",
      "name": "双元材料合成学",
      "phase": "材料基座",
      "rp": 3600,
      "turns": 4,
      "prerequisites": [
        "T18"
      ],
      "costStarItems": {},
      "unlocksRecipeIds": [
        "M01",
        "M02",
        "M03",
        "M04",
        "M05",
        "M06",
        "M07",
        "M08",
        "M09",
        "M10",
        "M11",
        "M12",
        "M13",
        "M14",
        "M15"
      ],
      "description": "研读六种基础原料两两合成的规律，解锁双元材料合成炉与15种一阶特材的全部配方。",
      "unlocksBuilding": "B45"
    },
    {
      "id": "T48",
      "name": "高阶特材叠合学",
      "phase": "材料基座",
      "rp": 6000,
      "turns": 6,
      "prerequisites": [
        "T47",
        "T21"
      ],
      "costStarItems": {
        "M01": 2,
        "M15": 1
      },
      "unlocksRecipeIds": [
        "M16",
        "M17",
        "M18",
        "M19",
        "M20",
        "M21",
        "M22",
        "M23",
        "M24"
      ],
      "description": "把两种已合成的一阶特材作为新单元再叠合，解锁高阶特材叠合炉与9种二阶特材。",
      "unlocksBuilding": "B46"
    },
    {
      "id": "T49",
      "name": "二阶制品集成总则",
      "phase": "集成总则",
      "rp": 7000,
      "turns": 5,
      "prerequisites": [
        "T47",
        "T48"
      ],
      "costStarItems": {
        "M16": 1,
        "M18": 1
      },
      "unlocksRecipeIds": [
        "SP09",
        "SP10",
        "SP11",
        "SP12",
        "SP13",
        "SP14",
        "SP15",
        "SP16"
      ],
      "description": "规定从材料到系统设备的集成、封装与验收规范；统一解锁全部二阶深空科技制品的配方。"
    },
    {
      "id": "T50",
      "name": "光谱自适应材料工程",
      "phase": "中心建设",
      "rp": 4200,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M02": 1,
        "M10": 1
      },
      "unlocksRecipeIds": [
        "SP01"
      ],
      "description": "从环境辐射响应到柔性发光，建立光谱自适应织物制程；开启光信息与文明计算方向。",
      "unlocksBuilding": "B47"
    },
    {
      "id": "T51",
      "name": "深空相变蓄热工程",
      "phase": "中心建设",
      "rp": 4200,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M03": 1,
        "M12": 1
      },
      "unlocksRecipeIds": [
        "SP02"
      ],
      "description": "让相变材料稳定吸收、封存并按需释放热能；开启深空能源与热控方向。",
      "unlocksBuilding": "B48"
    },
    {
      "id": "T52",
      "name": "磁记忆自愈材料学",
      "phase": "中心建设",
      "rp": 4500,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M01": 1,
        "M06": 1
      },
      "unlocksRecipeIds": [
        "SP03"
      ],
      "description": "以磁记忆与晶格重构让表面裂纹自识别、自闭合；开启自愈结构与空间基础设施方向。",
      "unlocksBuilding": "B49"
    },
    {
      "id": "T53",
      "name": "固态光子储能工程",
      "phase": "中心建设",
      "rp": 4500,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M10": 1,
        "M14": 1
      },
      "unlocksRecipeIds": [
        "SP04"
      ],
      "description": "把多波段辐射压缩进晶格长期保存并按需释放；开启先进运载与生命保障方向。",
      "unlocksBuilding": "B50"
    },
    {
      "id": "T54",
      "name": "细胞再生诱导工程",
      "phase": "中心建设",
      "rp": 4800,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M04": 1,
        "M13": 1
      },
      "unlocksRecipeIds": [
        "SP05"
      ],
      "description": "用量子流变液把修复信号送入细胞，启动组织再生程序；开启生命科学与认知工程方向。",
      "unlocksBuilding": "B51"
    },
    {
      "id": "T55",
      "name": "极低温相变冷却工程",
      "phase": "中心建设",
      "rp": 4800,
      "turns": 4,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M09": 1,
        "M12": 1
      },
      "unlocksRecipeIds": [
        "SP06"
      ],
      "description": "以暗质相变膜与暗金屏蔽膜封存热量，为精密设备和样本提供无运动部件冷却；开启行星环境与生态工程方向。",
      "unlocksBuilding": "B52"
    },
    {
      "id": "T56",
      "name": "古环境声学重构技术",
      "phase": "中心建设",
      "rp": 5000,
      "turns": 5,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M08": 1,
        "M13": 1
      },
      "unlocksRecipeIds": [
        "SP07"
      ],
      "description": "从矿物应力纹、分子残留与量子涨落重建古代环境声场；开启深空探测与文明档案方向。",
      "unlocksBuilding": "B53"
    },
    {
      "id": "T57",
      "name": "跨维度观测工程",
      "phase": "中心建设",
      "rp": 5500,
      "turns": 5,
      "prerequisites": [
        "T47"
      ],
      "costStarItems": {
        "M07": 1,
        "M15": 1
      },
      "unlocksRecipeIds": [
        "SP08"
      ],
      "description": "用暗量子凝露与量子金丝构筑观测界面，读取邻近维度的信息泄漏；开启时空与引力工程方向。",
      "unlocksBuilding": "B54"
    },
    {
      "id": "T58",
      "name": "文明演化推演工程",
      "phase": "尖端攻关",
      "rp": 9000,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T50"
      ],
      "costStarItems": {
        "SP14": 1
      },
      "unlocksRecipeIds": [
        "SP21"
      ],
      "description": "以全感官记忆晶片提供高保真社会样本，建立技术、人口、生态与社会结构的多路径模型，解锁文明演化推演核。"
    },
    {
      "id": "T59",
      "name": "恒星光子凝聚工程",
      "phase": "尖端攻关",
      "rp": 9500,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T51"
      ],
      "costStarItems": {
        "SP13": 1
      },
      "unlocksRecipeIds": [
        "SP23"
      ],
      "description": "以零点能供热核心校验高能热管理，推进恒星辐射的低温压缩与稳定输运，解锁恒星光子凝聚核。"
    },
    {
      "id": "T60",
      "name": "超空间锚定工程",
      "phase": "尖端攻关",
      "rp": 10000,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T52"
      ],
      "costStarItems": {
        "SP16": 1
      },
      "unlocksRecipeIds": [
        "SP19"
      ],
      "description": "以自愈式巨构缆束验证承力、微裂纹修复与超长尺度稳定性，建立成对双向通道，解锁超空间双向锚。"
    },
    {
      "id": "T61",
      "name": "曲率折叠运载工程",
      "phase": "尖端攻关",
      "rp": 9000,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T53"
      ],
      "costStarItems": {
        "SP15": 1
      },
      "unlocksRecipeIds": [
        "SP20"
      ],
      "description": "以生物时序控制器维持折叠航程中的生命节律并校准时序，完成舱体与货物的远距投送，解锁曲率折叠运输舱。"
    },
    {
      "id": "T62",
      "name": "跨物种共感工程",
      "phase": "尖端攻关",
      "rp": 9500,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T54"
      ],
      "costStarItems": {
        "SP10": 1
      },
      "unlocksRecipeIds": [
        "SP22"
      ],
      "description": "以神经再生医疗舱取得稳定的神经活动基线，把语言、情绪与感知模式转成跨物种谐振信号，解锁跨物种共感矩阵。"
    },
    {
      "id": "T63",
      "name": "行星生态重启工程",
      "phase": "尖端攻关",
      "rp": 9000,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T55"
      ],
      "costStarItems": {
        "SP12": 1
      },
      "unlocksRecipeIds": [
        "SP17"
      ],
      "description": "以闭环生态培养球验证多营养级与水热循环，放大为可部署的生态重启核心，解锁行星生态重启核。"
    },
    {
      "id": "T64",
      "name": "上古文明记忆解析学",
      "phase": "尖端攻关",
      "rp": 9500,
      "turns": 6,
      "prerequisites": [
        "T49",
        "T56"
      ],
      "costStarItems": {
        "SP11": 1
      },
      "unlocksRecipeIds": [
        "SP18"
      ],
      "description": "以深空引力波成像仪对遗构晶核做无损层析，归档多个文明的神经记录、语言模型与文化档案，解锁上古文明记忆核。"
    },
    {
      "id": "T65",
      "name": "星系引力调控学",
      "phase": "尖端攻关",
      "rp": 12000,
      "turns": 8,
      "prerequisites": [
        "T49",
        "T57"
      ],
      "costStarItems": {
        "SP09": 1
      },
      "unlocksRecipeIds": [
        "SP24"
      ],
      "description": "以全姿态惯性补偿器校准恒星系尺度的稳定基准，用超导节点与遗构核测量并微调引力分布，解锁星系引力调控阵列。"
    }
  ],
  "buildings": [
    {
      "id": "B45",
      "name": "双元材料合成炉",
      "description": "六种基础原料各取其一、按配方两两入炉；一座炉可切换十五种一阶特材制程，为深空材料工业提供标准原料。",
      "category": "starTech",
      "costGold": 80000,
      "costAlloy": 300,
      "buildTurns": 5,
      "maxCount": 3,
      "minPop": 4,
      "maxPop": 4,
      "powerConsumption": 14,
      "requiresTech": "T47",
      "costMaterials": {
        "silicon": 120,
        "quantum": 20
      }
    },
    {
      "id": "B46",
      "name": "高阶特材叠合炉",
      "description": "把已合成的一阶特材视作新的结构单元再叠合；九条高阶制程产出二阶特材，为深空设备提供结构、储能、光学与功能材料。",
      "category": "starTech",
      "costGold": 160000,
      "costAlloy": 650,
      "buildTurns": 8,
      "maxCount": 2,
      "minPop": 6,
      "maxPop": 6,
      "powerConsumption": 28,
      "requiresTech": "T48",
      "costMaterials": {
        "quantum": 60,
        "dark_matter": 40
      },
      "costStarItems": {
        "M01": 4,
        "M07": 2
      }
    },
    {
      "id": "B47",
      "name": "钦天演算院",
      "description": "从可编程光谱织物，到全感官记忆晶片，再到文明演化推演核；研究光子信息如何被记录、复用，并最终用于推演文明的长期路径。",
      "category": "starTech",
      "costGold": 220000,
      "costAlloy": 650,
      "buildTurns": 7,
      "maxCount": 1,
      "minPop": 6,
      "maxPop": 6,
      "powerConsumption": 20,
      "requiresTech": "T50",
      "costGoods": {
        "lumen_algae": 8
      },
      "costStarItems": {
        "M08": 4,
        "M07": 2,
        "M13": 2
      }
    },
    {
      "id": "B48",
      "name": "燧火能源院",
      "description": "从可充放热的相变蓄热器，到利用真空涨落的零点能供热核心，再到可输运的恒星光子凝聚核；覆盖深空能源的储存、提取与高密度输运。",
      "category": "starTech",
      "costGold": 220000,
      "costAlloy": 650,
      "buildTurns": 8,
      "maxCount": 1,
      "minPop": 6,
      "maxPop": 6,
      "powerConsumption": 24,
      "requiresTech": "T51",
      "costGoods": {
        "frost_crystal": 8
      },
      "costStarItems": {
        "M05": 2,
        "M12": 6
      }
    },
    {
      "id": "B49",
      "name": "天工营造院",
      "description": "自愈蒙皮让船体与轨道设施在损伤早期闭合裂纹，巨构缆束把自愈能力带到轨道环与太空电梯，超空间双向锚则把空间通道本身变成可部署基础设施。",
      "category": "starTech",
      "costGold": 280000,
      "costAlloy": 850,
      "buildTurns": 8,
      "maxCount": 1,
      "minPop": 7,
      "maxPop": 7,
      "powerConsumption": 24,
      "requiresTech": "T52",
      "costGoods": {
        "magnet_stone": 10
      },
      "costStarItems": {
        "M03": 6,
        "M09": 2
      }
    },
    {
      "id": "B50",
      "name": "星槎运载院",
      "description": "固态光子储能器提供长时能源，生物时序控制器保障远距投送中的生命节律，曲率折叠运输舱把舱体与高价值货物投送至远端坐标。",
      "category": "starTech",
      "costGold": 230000,
      "costAlloy": 700,
      "buildTurns": 7,
      "maxCount": 1,
      "minPop": 6,
      "maxPop": 6,
      "powerConsumption": 20,
      "requiresTech": "T53",
      "costGoods": {
        "sand_crystal": 10
      },
      "costStarItems": {
        "M10": 4,
        "M14": 4
      }
    },
    {
      "id": "B51",
      "name": "灵枢生命院",
      "description": "从细胞尺度的再生诱导剂，到修复中枢神经的医疗舱，再到把语言、情绪与感知模式转换为跨物种信号的共感矩阵；沿着生命、神经与认知的尺度逐级上行。",
      "category": "starTech",
      "costGold": 300000,
      "costAlloy": 900,
      "buildTurns": 8,
      "maxCount": 1,
      "minPop": 7,
      "maxPop": 7,
      "powerConsumption": 26,
      "requiresTech": "T54",
      "costGoods": {
        "vita_essence": 12
      },
      "costStarItems": {
        "M04": 4,
        "M02": 4,
        "M11": 4
      }
    },
    {
      "id": "B52",
      "name": "后土生态院",
      "description": "以极低温冷却器提供精确温控，用闭环生态培养球验证自维持生物圈，最终把微生物、孢子、光合生物与储能循环封装为可部署的行星生态重启核。",
      "category": "starTech",
      "costGold": 280000,
      "costAlloy": 850,
      "buildTurns": 8,
      "maxCount": 1,
      "minPop": 7,
      "maxPop": 7,
      "powerConsumption": 26,
      "requiresTech": "T55",
      "costGoods": {
        "salt_core": 8
      },
      "costStarItems": {
        "M09": 4,
        "M05": 2,
        "M12": 6
      }
    },
    {
      "id": "B53",
      "name": "兰台档案院",
      "description": "古环境声学重构仪复原失落的声场，引力波成像仪测绘不可见的大质量天体，上古文明记忆核归档多个文明的语言与神经记录；对象从行星过去一直延伸到文明遗构。",
      "category": "starTech",
      "costGold": 340000,
      "costAlloy": 1000,
      "buildTurns": 9,
      "maxCount": 1,
      "minPop": 8,
      "maxPop": 8,
      "powerConsumption": 30,
      "requiresTech": "T56",
      "costGoods": {
        "tide_marrow": 8
      },
      "costStarItems": {
        "M08": 4,
        "M07": 3,
        "M13": 3,
        "M10": 3,
        "M14": 3
      }
    },
    {
      "id": "B54",
      "name": "浑天引力院",
      "description": "跨维度观测透镜读取邻近维度的微弱信息泄漏，全姿态惯性补偿器为极精密系统提供稳定基准，星系引力调控阵列把测量对象从局部姿态扩展到整个恒星系的引力分布。",
      "category": "starTech",
      "costGold": 420000,
      "costAlloy": 1200,
      "buildTurns": 12,
      "maxCount": 1,
      "minPop": 10,
      "maxPop": 10,
      "powerConsumption": 36,
      "requiresTech": "T57",
      "costGoods": {
        "ruin_core": 2
      },
      "costStarItems": {
        "M07": 4,
        "M13": 4,
        "M04": 2,
        "M08": 2,
        "M15": 4
      }
    }
  ],
  "leaders": [
    {
      "leaderId": "L1",
      "tier1": {
        "SP03": 1
      },
      "tier2": {
        "SP13": 1
      }
    },
    {
      "leaderId": "L2",
      "tier1": {
        "SP05": 1
      },
      "tier2": {
        "SP15": 1
      }
    },
    {
      "leaderId": "L3",
      "tier1": {
        "SP04": 1
      },
      "tier2": {
        "SP14": 1
      }
    },
    {
      "leaderId": "L4",
      "tier1": {
        "SP02": 1
      },
      "tier2": {
        "SP12": 1
      }
    },
    {
      "leaderId": "L5",
      "tier1": {
        "SP07": 1
      },
      "tier2": {
        "SP11": 1
      }
    },
    {
      "leaderId": "L6",
      "tier1": {
        "SP03": 1
      },
      "tier2": {
        "SP16": 1
      }
    },
    {
      "leaderId": "L7",
      "tier1": {
        "SP08": 1
      },
      "tier2": {
        "SP09": 1
      }
    },
    {
      "leaderId": "L8",
      "tier1": {
        "SP08": 1
      },
      "tier2": {
        "SP15": 1
      }
    },
    {
      "leaderId": "L9",
      "tier1": {
        "SP04": 1
      },
      "tier2": {
        "SP11": 1
      }
    },
    {
      "leaderId": "L10",
      "tier1": {
        "SP08": 1
      },
      "tier2": {
        "SP11": 1
      }
    },
    {
      "leaderId": "L11",
      "tier1": {
        "SP07": 1
      },
      "tier2": {
        "SP12": 1
      }
    },
    {
      "leaderId": "L12",
      "tier1": {
        "SP01": 1
      },
      "tier2": {
        "SP11": 1
      }
    },
    {
      "leaderId": "L13",
      "tier1": {
        "SP08": 1
      },
      "tier2": {
        "SP10": 1
      }
    },
    {
      "leaderId": "L14",
      "tier1": {
        "SP06": 1
      },
      "tier2": {
        "SP12": 1
      }
    },
    {
      "leaderId": "L15",
      "tier1": {
        "SP05": 1
      },
      "tier2": {
        "SP10": 1
      }
    },
    {
      "leaderId": "L16",
      "tier1": {
        "SP01": 1
      },
      "tier2": {
        "SP12": 1
      }
    },
    {
      "leaderId": "L17",
      "tier1": {
        "SP06": 1
      },
      "tier2": {
        "SP13": 1
      }
    },
    {
      "leaderId": "L18",
      "tier1": {
        "SP03": 1
      },
      "tier2": {
        "SP15": 1
      }
    },
    {
      "leaderId": "L19",
      "tier1": {
        "SP02": 1
      },
      "tier2": {
        "SP15": 1
      }
    },
    {
      "leaderId": "L20",
      "tier1": {
        "SP07": 1
      },
      "tier2": {
        "SP14": 1
      }
    },
    {
      "leaderId": "L21",
      "tier1": {
        "SP04": 1
      },
      "tier2": {
        "SP09": 1
      }
    },
    {
      "leaderId": "L22",
      "tier1": {
        "SP02": 1
      },
      "tier2": {
        "SP13": 1
      }
    }
  ],
  "shipCosts": {
    "h5": {
      "SP06": 1
    },
    "h6": {
      "SP05": 1
    },
    "h8": {
      "SP04": 1
    },
    "i5": {
      "SP03": 1
    },
    "i6": {
      "SP02": 1
    },
    "p5": {
      "SP08": 1
    },
    "p6": {
      "SP07": 1
    },
    "g4": {
      "SP01": 1
    },
    "g5": {
      "SP04": 1
    },
    "h7": {
      "SP16": 1
    },
    "i7": {
      "SP09": 1
    },
    "p7": {
      "SP14": 1
    },
    "g6": {
      "SP13": 1
    }
  },
  "phaseStats": {
    "材料基座": {
      "count": 2,
      "rp": 9600,
      "turns": 10
    },
    "集成总则": {
      "count": 1,
      "rp": 7000,
      "turns": 5
    },
    "中心建设": {
      "count": 8,
      "rp": 37500,
      "turns": 34
    },
    "尖端攻关": {
      "count": 8,
      "rp": 77500,
      "turns": 50
    }
  },
  "centers": {
    "B47": [
      "SP01",
      "SP14",
      "SP21"
    ],
    "B48": [
      "SP02",
      "SP13",
      "SP23"
    ],
    "B49": [
      "SP03",
      "SP16",
      "SP19"
    ],
    "B50": [
      "SP04",
      "SP15",
      "SP20"
    ],
    "B51": [
      "SP05",
      "SP10",
      "SP22"
    ],
    "B52": [
      "SP06",
      "SP12",
      "SP17"
    ],
    "B53": [
      "SP07",
      "SP11",
      "SP18"
    ],
    "B54": [
      "SP08",
      "SP09",
      "SP24"
    ]
  }
};

(async () => {
  const ST = await import('@/data/starTech/index');
  const S = await import('@/lib/starTech/state');
  const SV = await import('@/lib/save');
  const REDUCER = await import('@/hooks/gameReducer');
  const BD = await import('@/data/colony/buildings');
  const TECHS = await import('@/data/colony/techs');
  const LEADERS = await import('@/data/colony/leaders');
  const CARDS = await import('@/data/battle/cards');
  const SHIPYARD = await import('@/lib/battle/shipyard');
  const GD = await import('@/data/gameData');
  const PG = await import('@/data/planetGoods');
  const INV = await import('@/lib/starTech/inventory');
  const GATE = await import('@/lib/starTech/gates');
  const TURN = await import('@/lib/starTech/turn');
  const VIEW = await import('@/lib/starTech/view');
  const MT = await import('@/lib/mining/miningTurn');
  const ECON = await import('@/lib/colony/economy');
  const CT = await import('@/lib/colony/colonyTurn');
  const POWER_GATE = await import('@/lib/starTech/powerGate');
  const HINTS = await import('@/lib/turn/nextTurnHints');
  const SELL = await import('@/lib/starTech/sell');
  const ASSETS = await import('@/lib/game/assets');
  const PFL = await import('@/lib/turn/priceFluctuation');
  const SHIPTURN = await import('@/lib/turn/shipTurn');
  const MOD = await import('@/data/modules');
  const NODES = await import('@/data/galaxy/nodes');
  const RELICS = await import('@/data/relics');
  const SHIP_INCOME = await import('@/lib/turn/shipIncome');
  const ACCESS = await import('@/lib/galaxy/access');
  const fs = require('node:fs');
  const pathMod = require('node:path');

  const materialIds = idRange('M', 1, 24);
  const productIds = idRange('SP', 1, 24);
  const techIds = idRange('T', 47, 65);
  const buildingIds = idRange('B', 45, 54);
  const leaderIds = Array.from({ length: 22 }, (_, i) => 'L' + (i + 1));
  const shipIds = ['h5', 'h6', 'h8', 'i5', 'i6', 'p5', 'p6', 'g4', 'g5', 'h7', 'i7', 'p7', 'g6'];
  const rawIds = new Set(GD.INITIAL_MATERIALS.map((m) => m.id));
  const planetIds = new Set(PG.PLANET_GOODS.map((g) => g.id));
  const materialSet = new Set(materialIds);
  const productSet = new Set(productIds);
  const recipeSet = new Set([...materialIds, ...productIds]);
  const productTier = new Map(ST.STAR_PRODUCTS.map((p) => [p.id, p.tier]));
  const nonNegInt = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

  // ==========================================================================
  console.log('\n[1] 数量 / ID / 导出映射');
  check(ST.STAR_MATERIALS.length === 24, 'STAR_MATERIALS = 24 条', String(ST.STAR_MATERIALS.length));
  check(ST.STAR_PRODUCTS.length === 24, 'STAR_PRODUCTS = 24 条', String(ST.STAR_PRODUCTS.length));
  check(ST.STAR_TECHS.length === 19, 'STAR_TECHS = 19 条', String(ST.STAR_TECHS.length));
  check(ST.STAR_BUILDINGS.length === 10, 'STAR_BUILDINGS = 10 条', String(ST.STAR_BUILDINGS.length));
  check(ST.STAR_LEADER_UPGRADES.length === 22, 'STAR_LEADER_UPGRADES = 22 条', String(ST.STAR_LEADER_UPGRADES.length));
  check(Object.keys(ST.STAR_SHIP_COSTS).length === 13, 'STAR_SHIP_COSTS = 13 艘', String(Object.keys(ST.STAR_SHIP_COSTS).length));

  check(eq(ST.STAR_MATERIALS.map((x) => x.id), materialIds), '特材 id 唯一且为 M01–M24（顺序固定）');
  check(eq(ST.STAR_PRODUCTS.map((x) => x.id), productIds), '制品 id 唯一且为 SP01–SP24（顺序固定）');
  check(eq(ST.STAR_TECHS.map((x) => x.id), techIds), '科技 id 唯一且为 T47–T65（顺序固定）');
  check(eq(ST.STAR_BUILDINGS.map((x) => x.id), buildingIds), '建筑 id 唯一且为 B45–B54（顺序固定）');
  check(eq(ST.STAR_LEADER_UPGRADES.map((x) => x.leaderId), leaderIds), '领袖升级 id 唯一且为 L1–L22');
  check(eq(Object.keys(ST.STAR_SHIP_COSTS), shipIds), '战舰附加材料 id 恰为名单 13 艘（9 紫 + 4 橙）');

  check(ST.STAR_RECIPE_IDS.length === 48 && eq(ST.STAR_RECIPE_IDS, [...materialIds, ...productIds]), 'STAR_RECIPE_IDS = 48 条（M01–M24、SP01–SP24）');
  check(ST.STAR_RECIPES.length === 48 && eq(ST.STAR_RECIPES, [...ST.STAR_MATERIALS, ...ST.STAR_PRODUCTS]), 'STAR_RECIPES 统一顺序 = M + SP');
  check(ST.STAR_RECIPE_IDS.every((id) => ST.STAR_RECIPE_BY_ID[id] && ST.STAR_RECIPE_BY_ID[id].id === id), 'STAR_RECIPE_BY_ID 每个 id 都回指自身');
  check(materialIds.every((id) => ST.STAR_MATERIAL_BY_ID[id] && ST.STAR_MATERIAL_BY_ID[id].id === id), 'STAR_MATERIAL_BY_ID 与数组同源');
  check(productIds.every((id) => ST.STAR_PRODUCT_BY_ID[id] && ST.STAR_PRODUCT_BY_ID[id].id === id), 'STAR_PRODUCT_BY_ID 与数组同源');
  check(techIds.every((id) => ST.STAR_TECH_BY_ID[id] && ST.STAR_TECH_BY_ID[id].id === id), 'STAR_TECH_BY_ID 与数组同源');
  check(buildingIds.every((id) => ST.STAR_BUILDING_BY_ID[id] && ST.STAR_BUILDING_BY_ID[id].id === id), 'STAR_BUILDING_BY_ID 与数组同源');
  check(eq(ST.STAR_BUILDING_IDS, buildingIds), 'STAR_BUILDING_IDS = B45–B54');
  check(leaderIds.every((id) => ST.STAR_LEADER_UPGRADE_BY_ID[id] && ST.STAR_LEADER_UPGRADE_BY_ID[id].leaderId === id), 'STAR_LEADER_UPGRADE_BY_ID 与数组同源');

  // ==========================================================================
  console.log('\n[2] 配方输入 / 阶位 / 来源');
  check(eq(GD.INITIAL_MATERIALS.map((m) => m.id).sort(), ['carbon', 'dark_matter', 'gold_ore', 'oil', 'quantum', 'silicon']), '六种 raw id 当前存在（INITIAL_MATERIALS）');
  check(eq(PG.PLANET_GOODS.map((g) => g.id).sort(), ['frost_crystal', 'lumen_algae', 'magnet_stone', 'ruin_core', 'salt_core', 'sand_crystal', 'spore_fiber', 'tide_marrow', 'tundra_mat', 'vita_essence']), '十种 planetGood id 当前存在（PLANET_GOODS）');

  const badInputs = [];
  const usedInputSources = new Set();
  for (const def of ST.STAR_RECIPES) {
    const seen = new Set();
    for (const inp of def.inputs) {
      usedInputSources.add(inp.source);
      const sourceOk = inp.source === 'raw' ? rawIds.has(inp.id)
        : inp.source === 'starMaterial' ? materialSet.has(inp.id)
          : inp.source === 'planetGood' ? planetIds.has(inp.id) : false;
      const ok = sourceOk && Number.isSafeInteger(inp.amount) && inp.amount > 0
        && !seen.has(inp.source + ':' + inp.id);
      seen.add(inp.source + ':' + inp.id);
      if (!ok) badInputs.push(`${def.id || '?'}: ${J(inp)}`);
    }
  }
  check(badInputs.length === 0, '所有配方输入 source 与 id 对应、无重复、amount 为正整数', badInputs.slice(0, 6).join('; '));
  check(eq([...usedInputSources].sort(), ['planetGood', 'raw', 'starMaterial']), '三种输入来源都被用到');

  const mT1 = ST.STAR_MATERIALS.filter((x) => x.tier === 1);
  const mT2 = ST.STAR_MATERIALS.filter((x) => x.tier === 2);
  const spT1 = ST.STAR_PRODUCTS.filter((x) => x.tier === 1);
  const spT2 = ST.STAR_PRODUCTS.filter((x) => x.tier === 2);
  const spT3 = ST.STAR_PRODUCTS.filter((x) => x.tier === 3);
  check(mT1.length === 15 && eq(mT1.map((x) => x.id), idRange('M', 1, 15)), '特材阶位：一阶 15 条 M01–M15');
  check(mT2.length === 9 && eq(mT2.map((x) => x.id), idRange('M', 16, 24)), '特材阶位：二阶 9 条 M16–M24');
  check(spT1.length === 8 && spT2.length === 8 && spT3.length === 8, '制品阶位：一阶 8 / 二阶 8 / 三阶 8', `${spT1.length}/${spT2.length}/${spT3.length}`);
  check(mT1.every((x) => x.inputs.length === 2 && x.inputs.every((i) => i.source === 'raw')), '15 条一阶特材输入全部是 2 项 raw（六原料两两配对）');
  check(mT2.every((x) => x.inputs.length === 2 && x.inputs.every((i) => i.source === 'starMaterial')), '9 条二阶特材输入全部是 starMaterial（各 1）');
  check(ST.STAR_PRODUCTS.every((x) => x.inputs.every((i) => i.source === 'starMaterial' || i.source === 'planetGood')), '24 条制品输入仅 starMaterial / planetGood，绝不误写 raw');
  check(spT1.every((x) => !x.inputs.some((i) => i.source === 'planetGood')), 'SP01–SP08 配方不含任何 planetGood（E列定稿）');
  check([...spT2, ...spT3].every((x) => x.inputs.some((i) => i.source === 'planetGood')), 'SP09–SP24 每条都含 planetGood');
  check(mT1.every((x) => x.buildingId === 'B45') && mT2.every((x) => x.buildingId === 'B46'), '特材归属：M01–M15→B45，M16–M24→B46');
  check(spT1.every((x) => /^B4[7-9]$|^B5[0-4]$/.test(x.buildingId)) && [...spT2, ...spT3].every((x) => /^B4[7-9]$|^B5[0-4]$/.test(x.buildingId)), '24 制品均归属 B47–B54 的研究院');

  const usedMaterials = new Set();
  const usedGoodsInHigh = new Set();
  for (const p of ST.STAR_PRODUCTS) {
    for (const inp of p.inputs) {
      if (inp.source === 'starMaterial') usedMaterials.add(inp.id);
      if (inp.source === 'planetGood' && p.tier >= 2) usedGoodsInHigh.add(inp.id);
    }
  }
  check(materialIds.every((id) => usedMaterials.has(id)), '24 种特材都至少被一个 SP 配方使用');
  check(planetIds.size === 10 && [...planetIds].every((id) => usedGoodsInHigh.has(id)), '10 种星产在 SP09–SP24 中仍全部被用到');
  const usedRaw = new Set();
  for (const m of ST.STAR_MATERIALS) for (const i of m.inputs) if (i.source === 'raw') usedRaw.add(i.id);
  check(rawIds.size === 6 && [...rawIds].every((id) => usedRaw.has(id)), '六种基础原料都被一阶特材使用');

  // ==========================================================================
  console.log('\n[3] 逐条对照工作簿：24 特材 + 24 制品');
  const recipeSlice = (x) => ({
    id: x.id, name: x.name, tier: x.tier, description: x.description,
    inputs: x.inputs, turns: x.turns, basePrice: x.basePrice, buildingId: x.buildingId,
  });
  for (const exp of [...WORKBOOK.materials, ...WORKBOOK.products]) {
    const def = ST.STAR_RECIPE_BY_ID[exp.id];
    const ok = !!def && eq(recipeSlice(def), recipeSlice(exp));
    const label = `${exp.id} ${exp.name}：F=${exp.turns} / J=${exp.basePrice} / ${exp.inputs.length} 项输入 / 描述与归属均与工作簿一致`;
    check(ok, label, def ? '实际 ' + J(recipeSlice(def)) : '缺失');
  }
  check(eq(ST.STAR_MATERIALS, WORKBOOK.materials), 'STAR_MATERIALS 24 条整数组与工作簿冻结快照逐值一致');
  check(eq(ST.STAR_PRODUCTS, WORKBOOK.products), 'STAR_PRODUCTS 24 条整数组与工作簿冻结快照逐值一致');

  // ==========================================================================
  console.log('\n[4] 星工科技与八院映射');
  check(eq(ST.STAR_TECHS, WORKBOOK.techs), 'STAR_TECHS 19 条整数组与「新增科技」冻结快照逐值一致');
  check(sum(ST.STAR_TECHS.map((t) => t.rp)) === 131600, '全树科研点合计 = 131,600 RP', String(sum(ST.STAR_TECHS.map((t) => t.rp))));
  check(sum(ST.STAR_TECHS.map((t) => t.turns)) === 99, '全树基础回合合计 = 99', String(sum(ST.STAR_TECHS.map((t) => t.turns))));
  for (const [phase, exp] of Object.entries(WORKBOOK.phaseStats)) {
    const list = ST.STAR_TECHS.filter((t) => t.phase === phase);
    check(list.length === exp.count, `阶段「${phase}」数量 = ${exp.count}`, String(list.length));
    check(sum(list.map((t) => t.rp)) === exp.rp, `阶段「${phase}」RP = ${exp.rp}`, String(sum(list.map((t) => t.rp))));
    check(sum(list.map((t) => t.turns)) === exp.turns, `阶段「${phase}」回合 = ${exp.turns}`, String(sum(list.map((t) => t.turns))));
  }
  const t47 = ST.STAR_TECH_BY_ID.T47;
  check(Object.keys(t47.costStarItems).length === 0 && eq(t47.costStarItems, {}), 'T47 costStarItems 为空（无额外星工消耗）');
  check(t47.rp === 3600 && t47.turns === 4 && eq(t47.prerequisites, ['T18']), 'T47 = 3,600 RP / 4 回合 / 前置 T18（用户 2026-12-25 改）');
  check(t47.unlocksBuilding === 'B45' && eq(t47.unlocksRecipeIds, idRange('M', 1, 15)), 'T47 解锁 B45 与 M01–M15 全部 15 个一阶特材配方');
  const t48 = ST.STAR_TECH_BY_ID.T48;
  check(eq(t48.costStarItems, { M01: 2, M15: 1 }), 'T48 样件 = M01×2、M15×1');
  check(t48.unlocksBuilding === 'B46' && eq(t48.unlocksRecipeIds, idRange('M', 16, 24)), 'T48 解锁 B46 与 M16–M24 全部 9 个二阶特材配方');
  const t49 = ST.STAR_TECH_BY_ID.T49;
  check(eq(t49.costStarItems, { M16: 1, M18: 1 }), 'T49 样件 = M16×1、M18×1');
  check(eq(t49.unlocksRecipeIds, idRange('SP', 9, 16)) && !hasOwn(t49, 'unlocksBuilding'), 'T49 恰解锁 SP09–SP16，不赠建筑');
  check(eq([...t49.unlocksRecipeIds].sort(), ST.STAR_PRODUCTS.filter((p) => p.tier === 2).map((p) => p.id).sort()), 'T49 解锁集合 = 全部 8 个二阶制品');

  const badTechCost = [];
  for (const t of ST.STAR_TECHS) {
    for (const [id, amount] of Object.entries(t.costStarItems)) {
      if (!recipeSet.has(id) || !Number.isSafeInteger(amount) || amount <= 0) badTechCost.push(`${t.id}:${id}=${amount}`);
    }
  }
  check(badTechCost.length === 0, '所有 costStarItems 的 id 是合法 M/SP 且数量为正整数', badTechCost.join(', '));
  check(ST.STAR_TECHS.filter((t) => t.phase === '中心建设').every((t) => Object.keys(t.costStarItems).every((id) => materialSet.has(id))), 'T50–T57 的 costStarItems 全是特材 M');
  check(ST.STAR_TECHS.filter((t) => t.phase === '尖端攻关').every((t) => Object.keys(t.costStarItems).length === 1 && Object.keys(t.costStarItems).every((id) => productSet.has(id) && productTier.get(id) === 2 && t.costStarItems[id] === 1)), 'T58–T65 的样件恰为本院那件二阶 SP×1');
  const knownTechIds = new Set([...TECHS.ALL_TECHS.map((t) => t.id), ...techIds]);
  const badPrereq = [];
  for (const t of ST.STAR_TECHS) for (const p of t.prerequisites) if (!knownTechIds.has(p)) badPrereq.push(`${t.id}->${p}`);
  check(badPrereq.length === 0, '19 条科技的前置 id 都在现有 T1–T46 或新增 T47–T65 内', badPrereq.join(', '));
  const badUnlock = [];
  for (const t of ST.STAR_TECHS) for (const id of t.unlocksRecipeIds) if (!recipeSet.has(id)) badUnlock.push(`${t.id}->${id}`);
  check(badUnlock.length === 0, '所有 unlocksRecipeIds 都是合法 M/SP', badUnlock.join(', '));
  const unlockCounts = new Map();
  for (const t of ST.STAR_TECHS) for (const id of t.unlocksRecipeIds) unlockCounts.set(id, (unlockCounts.get(id) || 0) + 1);
  check(ST.STAR_RECIPE_IDS.every((id) => unlockCounts.get(id) === 1), '48 个配方每个都恰被一个星工科技解锁');
  const unlockingBuildings = ST.STAR_TECHS.filter((t) => t.unlocksBuilding).map((t) => t.unlocksBuilding).sort();
  check(eq(unlockingBuildings, buildingIds), '解锁建筑恰为 B45–B54 各一次（T47/T48/T50–T57）');

  const centerList = buildingIds.filter((b) => b >= 'B47');
  for (let ci = 0; ci < centerList.length; ci++) {
    const center = centerList[ci];
    const [p1, p2, p3] = WORKBOOK.centers[center];
    const ownProducts = ST.STAR_PRODUCTS.filter((p) => p.buildingId === center).map((p) => p.id);
    check(eq(ownProducts, [p1, p2, p3]), `${center} 的三件制品恰为 ${p1}（一阶）/ ${p2}（二阶）/ ${p3}（三阶）`, J(ownProducts));
    check(productTier.get(p1) === 1 && productTier.get(p2) === 2 && productTier.get(p3) === 3, `${center} 的三件制品阶位依次为 1 / 2 / 3`);
    const centerTech = ST.STAR_TECH_BY_ID['T' + (50 + ci)];
    const topTech = ST.STAR_TECH_BY_ID['T' + (58 + ci)];
    check(centerTech && centerTech.unlocksBuilding === center && eq(centerTech.unlocksRecipeIds, [p1]) && centerTech.phase === '中心建设', `T${50 + ci} → ${center} + ${p1}（中心建设）`);
    check(eq(topTech.costStarItems, { [p2]: 1 }) && eq(topTech.unlocksRecipeIds, [p3]) && !hasOwn(topTech, 'unlocksBuilding'), `T${58 + ci}：样件=${p2}×1，解锁=${p3}，不赠建筑`);
  }

  // ==========================================================================
  console.log('\n[5] 星工建筑 B45–B54');
  check(eq(ST.STAR_BUILDINGS, WORKBOOK.buildings), '10 条建筑整数组与「新增建筑」冻结快照逐值一致（含全部造价/工期/人数/耗电）');
  check(ST.STAR_BUILDINGS.every((b) => b.category === 'starTech' && b.minPop === b.maxPop), '10 条建筑均为 category=starTech，且 minPop=maxPop（固定人数）');
  const badStarBuildingCost = [];
  for (const b of ST.STAR_BUILDINGS) {
    for (const [id, amount] of Object.entries(b.costStarItems || {})) {
      if (!materialSet.has(id) || !Number.isSafeInteger(amount) || amount <= 0) badStarBuildingCost.push(`${b.id}:${id}=${amount}`);
    }
    for (const id of Object.keys(b.costMaterials || {})) if (!rawIds.has(id)) badStarBuildingCost.push(`${b.id}:raw:${id}`);
    for (const id of Object.keys(b.costGoods || {})) if (!planetIds.has(id)) badStarBuildingCost.push(`${b.id}:good:${id}`);
    if (b.requiresTech !== 'T47' && b.requiresTech !== 'T48' && b.requiresTech !== 'T50' && b.requiresTech !== 'T51' && b.requiresTech !== 'T52' && b.requiresTech !== 'T53' && b.requiresTech !== 'T54' && b.requiresTech !== 'T55' && b.requiresTech !== 'T56' && b.requiresTech !== 'T57') badStarBuildingCost.push(`${b.id}:tech:${b.requiresTech}`);
    if (!ST.STAR_TECH_BY_ID[b.requiresTech] || ST.STAR_TECH_BY_ID[b.requiresTech].unlocksBuilding !== b.id) badStarBuildingCost.push(`${b.id}:requiresTech:${b.requiresTech}`);
  }
  check(badStarBuildingCost.length === 0, '建筑三类成本（costMaterials/costGoods/costStarItems）id 合法且与解锁科技双向对应', badStarBuildingCost.slice(0, 8).join('; '));
  const starTierById = new Map(ST.STAR_RECIPES.map((r) => [r.id, r.tier]));
  const badCenterCostTier = [];
  for (const b of ST.STAR_BUILDINGS.filter((x) => x.id >= 'B47')) {
    for (const id of Object.keys(b.costStarItems || {})) {
      if (starTierById.get(id) !== 1) badCenterCostTier.push(`${b.id}:${id}`);
    }
  }
  check(badCenterCostTier.length === 0, '一阶研究院 B47–B54 的建造成本只耗一阶特材 M01–M15，不再要求二阶特材', badCenterCostTier.join(', '));
  check(ST.STAR_TECHS.filter((t) => t.phase === '中心建设').every((t) => eq(t.prerequisites, ['T47'])),
    '一阶制品科技 T50–T57 的前置统一为 T47，不被二阶科技 T48/T49 反向卡住');
  check(ST.STAR_TECH_BY_ID.T49.name === '二阶制品集成总则' && eq(t49.prerequisites, ['T47', 'T48']),
    'T49 明确命名为「二阶制品集成总则」，仍在二阶材料线 T47/T48 之后');
  check(ST.STAR_BUILDINGS.filter((b) => b.id === 'B45' || b.id === 'B46').every((b) => !b.costGoods) && ST.STAR_BUILDINGS.filter((b) => b.id >= 'B47').every((b) => !b.costMaterials), 'B45/B46 不耗星产（只 raw + 可选 M）；B47–B54 不耗 raw（改耗星产 + M）');
  check(ST.STAR_BUILDINGS[0].costStarItems === undefined && eq(ST.STAR_BUILDINGS[1].costStarItems, { M01: 4, M07: 2 }), 'B45 无星工实物成本；B46 = M01×4 + M07×2');
  // 阶段 4A 范围守卫（取代阶段 1 的“尚未并入”）：B45–B54 / T47–T65 已并入现有数据表，旧 44 / 46 项在前不动
  check(BD.FULL_BUILDINGS.length === 54
    && buildingIds.every((id, i) => BD.FULL_BUILDINGS[44 + i] === ST.STAR_BUILDINGS[i] && BD.getBuildingDef(id) === ST.STAR_BUILDINGS[i])
    && BD.getBuildingDef('B45').name === '双元材料合成炉' && BD.getBuildingDef('B54').name === '浑天引力院',
    '阶段4A：B45–B54 已追加进 FULL_BUILDINGS（54 座；末尾 10 项与 STAR_BUILDINGS 同源，可经 getBuildingDef 查到）');
  check(TECHS.ALL_TECHS.length === 65
    && eq(TECHS.ALL_TECHS.slice(0, 46).map((t) => t.id), Array.from({ length: 46 }, (_, i) => 'T' + (i + 1)))
    && eq(TECHS.ALL_TECHS.slice(46).map((t) => t.id), techIds)
    && TECHS.getTechById('T47').name === '双元材料合成学' && TECHS.getTechById('T65').name === '星系引力调控学',
    '阶段4A：T47–T65 已追加进 ALL_TECHS（65 项；旧 T1–T46 仍在最前，可经 getTechById 查到）');

  // ==========================================================================
  console.log('\n[6] 领袖升级 / 战舰追加星工材料');
  check(eq(ST.STAR_LEADER_UPGRADES, WORKBOOK.leaders), '22 位领袖升级配对整数组与「领袖升级方案」冻结快照逐值一致');
  check(eq(ST.STAR_LEADER_UPGRADES.map((u) => u.leaderId).sort(), LEADERS.ALL_LEADERS.map((l) => l.id).sort()), '22 位 leaderId 与现有 ALL_LEADERS 全部对应');
  check(new Set(ST.STAR_LEADER_UPGRADES.map((u) => J([u.tier1, u.tier2]))).size === 22, '22 组 (tier1, tier2) 组合两两不同（无串表）');
  for (const u of ST.STAR_LEADER_UPGRADES) {
    const t1 = Object.entries(u.tier1);
    const t2 = Object.entries(u.tier2);
    const ok1 = t1.length === 1 && t1[0][1] === 1 && productTier.get(t1[0][0]) === 1;
    const ok2 = t2.length === 1 && t2[0][1] === 1 && productTier.get(t2[0][0]) === 2;
    check(ok1 && ok2, `${u.leaderId}：Lv1→2=${J(u.tier1)}（一阶×1），Lv2→3=${J(u.tier2)}（二阶×1）`);
  }
  check(eq(LEADERS.getLeaderUpgradeCost('L1', 1), { SP03: 1 }) && eq(LEADERS.getLeaderUpgradeCost('L1', 2), { SP13: 1 })
    && eq(LEADERS.getLeaderUpgradeCost('L12', 1), { SP01: 1 }) && eq(LEADERS.getLeaderUpgradeCost('L12', 2), { SP11: 1 })
    && eq(LEADERS.getLeaderUpgradeCost('L22', 1), { SP02: 1 }) && eq(LEADERS.getLeaderUpgradeCost('L22', 2), { SP13: 1 })
    && LEADERS.getLeaderUpgradeCost('L1', 3) === null && LEADERS.getLeaderUpgradeCost('L1', 0) === null
    && LEADERS.getLeaderUpgradeCost('L99', 1) === null && LEADERS.getLeaderUpgradeCost('L99', 2) === null
    && LEADERS.LEADER_UPGRADE_COST === undefined,
    '阶段4A：getLeaderUpgradeCost(leaderId, level) 改为专属星工制品（L1/L12/L22 抽样；满级/其他等级/未知领袖 null；旧金币常量已删）');

  check(eq(ST.STAR_SHIP_COSTS, WORKBOOK.shipCosts), '13 艘战舰追加材料映射与「战舰星工材料方案」冻结快照逐值一致');
  const purpleShipIds = shipIds.filter((id) => CARDS.BATTLE_CARDS[id] && CARDS.BATTLE_CARDS[id].rarity === '紫');
  const orangeShipIds = shipIds.filter((id) => CARDS.BATTLE_CARDS[id] && CARDS.BATTLE_CARDS[id].rarity === '橙');
  check(purpleShipIds.length === 9 && orangeShipIds.length === 4, '13 艘全部存在于 BATTLE_CARDS，且为 9 紫 + 4 橙');
  for (const id of shipIds) {
    const extra = ST.STAR_SHIP_COSTS[id];
    const entries = Object.entries(extra);
    const card = CARDS.BATTLE_CARDS[id];
    const ok = entries.length === 1 && entries[0][1] === 1
      && productTier.get(entries[0][0]) === (card.rarity === '紫' ? 1 : 2);
    check(ok, `${id}（${card.rarity}，${card.name}）追加 ${J(extra)}`);
  }
  check(eq(orangeShipIds.map((id) => [id, Object.keys(ST.STAR_SHIP_COSTS[id])[0]]), [['h7', 'SP16'], ['i7', 'SP09'], ['p7', 'SP14'], ['g6', 'SP13']]), '四艘橙舰只加指定二阶制品：h7→SP16、i7→SP09、p7→SP14、g6→SP13');
  check(eq(SHIPYARD.buildCost('h5'), { gold: 16500, alloy: 330, materials: { quantum: 6 }, starItems: { SP06: 1 } }),
    '阶段4A：h5 原造价数字未变（16500/330/quantum 6），另追加固定 starItems SP06×1');

  // ==========================================================================
  console.log('\n[7] 初始态 / GameState / 存档（v12）');
  const init = S.createInitialStarIndustryState();
  const init2 = S.createInitialStarIndustryState();
  check(eq(init.materials, {}) && eq(init.products, {}) && eq(init.lines, {}) && eq(init.codex, []), '初始态：materials/products/lines 空对象，codex 空数组');
  check(eq(Object.keys(init.productPrices), productIds), '初始 productPrices 恰含全部 24 个 SP 键');
  check(productIds.every((id) => init.productPrices[id] === ST.STAR_PRODUCT_BY_ID[id].basePrice), '初始 productPrices 全部 24 个 = 各自 basePrice（工作簿 J）');
  check(productIds.every((id) => Number.isSafeInteger(init.productPrices[id]) && init.productPrices[id] > 0), '初始行情价都是正安全整数');
  check(init !== init2 && init.materials !== init2.materials && init.products !== init2.products && init.productPrices !== init2.productPrices && init.lines !== init2.lines && init.codex !== init2.codex, 'createInitialStarIndustryState 每次调用新建全部嵌套引用');
  init2.productPrices.SP01 = 1;
  check(init.productPrices.SP01 === 46000, '改动后一次初始态不污染前一次（无共享）');

  const g1 = REDUCER.createInitialGameState();
  const g2 = REDUCER.createInitialGameState();
  check(hasOwn(g1, 'starIndustry') && eq(g1.starIndustry, init), 'createInitialGameState 必填 starIndustry，值与初始工厂一致');
  check(g1.starIndustry !== g2.starIndustry && g1.starIndustry.productPrices !== g2.starIndustry.productPrices && g1.starIndustry.codex !== g2.starIndustry.codex, '两次 createInitialGameState 的 starIndustry 各层不共享引用');
  const reset = REDUCER.gameReducer(g1, { type: 'RESET_GAME' });
  check(reset.starIndustry && reset.starIndustry !== g1.starIndustry && eq(reset.starIndustry, init), 'RESET_GAME 经 createInitialGameState 获得全新 starIndustry');
  const selected = REDUCER.gameReducer(g1, { type: 'SELECT_SHIP', shipId: GD.MOTHERSHIP_ID_UNITY });
  check(selected.phase === 'playing' && eq(selected.starIndustry, init) && selected.starIndustry !== g1.starIndustry, 'SELECT_SHIP 的展开路径保留 starIndustry（全新默认态）');

  check(SV.SAVE_VERSION === 12, 'SAVE_VERSION === 12', String(SV.SAVE_VERSION));
  const save = SV.buildSaveData(g1);
  check(save.saveVersion === 12, 'buildSaveData 写入 saveVersion = 12', String(save.saveVersion));
  check(hasOwn(save, 'starIndustry') && eq(save.starIndustry, g1.starIndustry), 'buildSaveData 写出 starIndustry');
  const round = SV.stateFromSave(JSON.parse(JSON.stringify(save)));
  check(eq(round.starIndustry, init), '新档 createInitialGameState → buildSaveData → JSON → stateFromSave：starIndustry 默认值一致');
  check(round.starIndustry !== g1.starIndustry && round.starIndustry.productPrices !== g1.starIndustry.productPrices, '读档后的星工状态不共享原状态引用');

  const old1 = SV.stateFromSave({ turn: 5, ships: [] });
  const old2 = SV.stateFromSave({ turn: 5, ships: [], starIndustry: null });
  check(eq(old1.starIndustry, init), '旧档缺 starIndustry → 补全新默认态（24 个行情、空库存/产线/图鉴）');
  check(eq(old2.starIndustry, init) && old1.starIndustry !== old2.starIndustry, 'starIndustry=null → 默认态，且两次读档不共享引用');
  const missing = SV.stateFromSave({ turn: 5, ships: [] });
  delete missing.starIndustry;
  const migrated = SV.migrateSave(missing);
  check(eq(migrated.starIndustry, init), 'migrateSave 对绕过 stateFromSave 的缺字段对象也幂等补齐');
  const mig1 = SV.migrateSave(clone(g1));
  const mig2 = SV.migrateSave(clone(mig1));
  check(eq(mig2.starIndustry, mig1.starIndustry) && eq(mig1.starIndustry, init), 'migrateSave 两次结果一致（幂等）');

  const customPrices = { ...init.productPrices, SP01: 50001, SP24: 1234567 };
  const custom = {
    materials: { M01: 3, M24: 1 },
    products: { SP03: 2, SP24: 1 },
    productPrices: customPrices,
    lines: {
      'uid-1': { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 1, turns: 3 } },
      'uid-2': { recipeId: 'SP03', mode: 'stop', batch: null },
    },
    codex: ['SP03', 'SP01'],
  };
  const gs = { ...REDUCER.createInitialGameState(), starIndustry: custom };
  const customRound = SV.stateFromSave(JSON.parse(JSON.stringify(SV.buildSaveData(gs))));
  check(eq(customRound.starIndustry, S.normalizeStarIndustryState(custom)), '自定义星工存档往返（库存/行情/在制批/待机线/图鉴）逐值一致');
  check(eq(customRound.starIndustry.lines['uid-1'].batch, { recipeId: 'M01', progress: 1, turns: 3 }), '往返后在制 batch 的类型/进度/总回合原样保留');
  check(eq(customRound.starIndustry.productPrices.SP01, 50001) && eq(customRound.starIndustry.productPrices.SP24, 1234567), '往返后合法波动行情价保留，不被基准价覆盖');

  // ==========================================================================
  console.log('\n[8] normalizeStarIndustryState 的兜底与非法值清洗');
  for (const [label, raw] of [['undefined', undefined], ['null', null], ['number 42', 42], ['string', 'bad'], ['boolean', true], ['array', []]]) {
    check(eq(S.normalizeStarIndustryState(raw), init), `normalize(${label}) → 全新默认态`);
  }
  check(eq(S.normalizeStarIndustryState({}), init) && eq(S.normalizeStarIndustryState({ materials: {}, products: {}, productPrices: {}, lines: {}, codex: [] }), init), 'normalize(缺字段 / 空字段) → 完整默认态（24 个行情仍补齐）');

  const messyInv = {
    M01: 10, M02: 0, M03: -1, M04: 1.5, M05: '3', M06: NaN, M07: Infinity, M08: null, M09: true, M24: 2, M99: 9,
    SP03: 3, P01: 4,
  };
  const cleanInv = S.normalizeStarIndustryState({ materials: messyInv, products: messyInv });
  check(eq(cleanInv.materials, { M01: 10, M02: 0, M24: 2 }), 'materials：合法 id + 非负整数保留（含 0）；负数/小数/字符串/NaN/Infinity/null/未知 id 全丢弃', J(cleanInv.materials));
  check(eq(cleanInv.products, { SP03: 3 }), 'products：只留合法 SP id + 非负整数（M 键与未知键不进 products）', J(cleanInv.products));
  check(eq(S.normalizeStarIndustryState({ materials: { M25: 1, m01: 2 }, products: { SP00: 1, sp01: 2 } }).products, {}), '非法 id（M25 / SP00 / 小写）全部丢弃');
  check(eq(S.normalizeStarIndustryState({ materials: { M01: 1.5 }, products: { SP01: 0.2 } }).products, {}) && eq(S.normalizeStarIndustryState({ materials: { M01: -0.5 } }).materials, {}), '非整数 / 负数数量不会写入库存');

  const messyPrices = {
    SP01: 50000, SP02: -1, SP03: 1.5, SP04: 0, SP05: '9', SP06: NaN, SP07: Infinity, SP08: null,
    SP24: 3000000, SP99: 999,
  };
  const cleanPrice = S.normalizeStarIndustryState({ productPrices: messyPrices });
  const expectPrices = { ...init.productPrices, SP01: 50000, SP24: 3000000 };
  check(eq(Object.keys(cleanPrice.productPrices), productIds), '行情归一化后仍严格 24 个 SP 键');
  check(eq(cleanPrice.productPrices, expectPrices), '合法行情价保留；负数/0/小数/字符串/NaN/Infinity/缺失项全部回落到各自 basePrice', J(cleanPrice.productPrices));
  check(productIds.every((id) => Number.isSafeInteger(cleanPrice.productPrices[id]) && cleanPrice.productPrices[id] > 0), '归一化后行情价全为正安全整数，无 undefined/NaN');

  const codexClean = S.normalizeStarIndustryState({ codex: ['SP03', 'bad', 'SP03', 'M01', 'SP01', 7, null, ['SP02'], 'SP24', 'SP24'] });
  check(eq(codexClean.codex, ['SP03', 'SP01', 'SP24']), 'codex：只留合法 SP、按首次出现顺序去重，非法/重复/非字符串丢弃', J(codexClean.codex));
  check(!eq(S.normalizeStarIndustryState({ codex: 'SP01' }).codex, ['SP01']) && eq(S.normalizeStarIndustryState({ codex: 'SP01' }).codex, []), 'codex 非数组 → 空数组');

  const rawLines = {
    uStop: { recipeId: null, mode: 'stop', batch: null },
    uWait: { recipeId: 'M01', mode: 'continuous', batch: null },
    uRun: { recipeId: 'SP03', mode: 'continuous', batch: { recipeId: 'SP03', progress: 1, turns: 3, note: 'extra-should-drop' } },
    uStopBatch: { recipeId: 'M02', mode: 'stop', batch: { recipeId: 'M02', progress: 0, turns: 1 } },
    uZero: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 0 } },
    uNoBatchField: { recipeId: 'M01', mode: 'continuous' },
    uUndefinedBatch: { recipeId: 'M01', mode: 'stop', batch: undefined },
    '': { recipeId: null, mode: 'stop', batch: null },
    '   ': { recipeId: null, mode: 'stop', batch: null },
    uBadMode: { recipeId: 'M01', mode: 'run', batch: null },
    uBadRecipe: { recipeId: 'SP99', mode: 'stop', batch: null },
    uMissingRecipe: { mode: 'stop', batch: null },
    uBadBatchRecipe: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'SP99', progress: 1, turns: 2 } },
    uBadProgressFrac: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 1.5, turns: 2 } },
    uBadProgressNeg: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: -1, turns: 2 } },
    uBadTurnsFrac: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 1, turns: 1.5 } },
    uBadTurnsNeg: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 1, turns: -1 } },
    uBadProgressNaN: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: NaN, turns: 2 } },
    uBadProgressInf: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: Infinity, turns: 2 } },
    uOverdue: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 3, turns: 2 } },
    uMissingTurns: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 1 } },
    uBatchString: { recipeId: 'M01', mode: 'single', batch: 'oops' },
    uNonObject: 42,
    uNull: null,
  };
  const expectedLines = {
    uStop: rawLines.uStop,
    uWait: rawLines.uWait,
    uRun: { recipeId: 'SP03', mode: 'continuous', batch: { recipeId: 'SP03', progress: 1, turns: 3 } },
    uStopBatch: rawLines.uStopBatch,
    uZero: rawLines.uZero,
    uNoBatchField: { recipeId: 'M01', mode: 'continuous', batch: null },
    uUndefinedBatch: { recipeId: 'M01', mode: 'stop', batch: null },
  };
  const cleanLines = S.normalizeStarIndustryState({ lines: rawLines });
  check(eq(cleanLines.lines, expectedLines), 'lines 只留结构合法条目：mode/recipeId/batch 各字段逐一校验（空 uid、非法 mode/id、缺字段、非法 batch、progress>turns 全丢弃）', J(cleanLines.lines));
  check(Object.keys(cleanLines.lines.uRun).length === 3 && Object.keys(cleanLines.lines.uRun.batch).length === 3 && !hasOwn(cleanLines.lines.uRun.batch, 'note'), '合法 line/batch 只保留白名单字段（多余字段被剥掉）');
  check(!hasOwn(cleanLines.lines, 'uBadMode') && !hasOwn(cleanLines.lines, 'uOverdue') && !hasOwn(cleanLines.lines, 'uMissingRecipe') && !hasOwn(cleanLines.lines, ''), '非法 lines 不残留（含空 uid）');

  const protoLines = JSON.parse('{"__proto__":{"recipeId":null,"mode":"stop","batch":null},"uOk":{"recipeId":null,"mode":"stop","batch":null}}');
  const protoClean = S.normalizeStarIndustryState({ lines: protoLines });
  check(eq(Object.keys(protoClean.lines), ['uOk']) && !hasOwn(protoClean.lines, '__proto__') && Object.getPrototypeOf(protoClean.lines) === Object.prototype, 'lines 跳过 __proto__ 键，不污染普通对象原型');

  const rawState = {
    materials: { M01: 3 }, products: { SP01: 2 }, productPrices: { SP01: 47001 },
    lines: { u1: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 1, turns: 2 } } }, codex: ['SP01'],
  };
  const norm = S.normalizeStarIndustryState(rawState);
  check(norm !== rawState && norm.materials !== rawState.materials && norm.products !== rawState.products && norm.productPrices !== rawState.productPrices && norm.lines !== rawState.lines && norm.codex !== rawState.codex && norm.lines.u1 !== rawState.lines.u1 && norm.lines.u1.batch !== rawState.lines.u1.batch, 'normalize 返回全新对象，每一层都不共享 raw 引用');
  norm.materials.M01 = 99;
  norm.products.SP01 = 99;
  norm.lines.u1.batch.progress = 99;
  norm.codex.push('SP02');
  check(rawState.materials.M01 === 3 && rawState.products.SP01 === 2 && rawState.lines.u1.batch.progress === 1 && rawState.codex.length === 1, '修改归一化结果不会反写 raw 输入');
  const normIdem = S.normalizeStarIndustryState(rawState);
  check(eq(S.normalizeStarIndustryState(normIdem), normIdem), 'normalize 对归一化结果幂等');
  const again = S.normalizeStarIndustryState(rawState);
  check(again.lines.u1.batch.progress === 1 && again.materials.M01 === 3, '多次归一化不共享可变对象（上一份结果被改不会污染下一份）');
  const n1 = S.normalizeStarIndustryState(null);
  const n2 = S.normalizeStarIndustryState(null);
  check(n1 !== n2 && n1.materials !== n2.materials && n1.productPrices !== n2.productPrices && n1.codex !== n2.codex, '多次非法 raw 兜底也各自新建对象');

  // ==========================================================================
  // 阶段 2 · M2 星工核心纯逻辑（inventory / gates / turn / view）
  // ==========================================================================
  const allStarTechIds = [...techIds];
  const makeTechState = (researched = []) => ({
    researched: [...researched],
    currentResearch: null,
    currentProgress: 0,
    researchPoints: 0,
    researchSeed: 1,
    repeatableLevels: {},
  });
  const makeBuilding = (defId, uid, extra = {}) => {
    const def = ST.STAR_BUILDING_BY_ID[defId];
    return {
      defId,
      uid,
      assignedPop: def.minPop,
      buildProgress: def.buildTurns,
      active: true,
      ...extra,
    };
  };
  const stage2Base = REDUCER.gameReducer(
    REDUCER.createInitialGameState(),
    { type: 'SELECT_SHIP', shipId: GD.MOTHERSHIP_ID_UNITY },
  );
  const makeGame = (opts = {}) => {
    const ship = stage2Base.ships[0];
    const miningBase = MT.createInitialMiningState();
    return {
      ...stage2Base,
      ships: [{
        ...ship,
        materials: { ...ship.materials, ...(opts.materials || {}) },
        colony: {
          phase: 'active',
          scoutTurnsRemaining: 0,
          planetType: 'ocean',
          planetName: '星工测试星',
          buildings: opts.buildings || [],
          population: { total: 100, available: 100, cap: 100 },
          recruitedThisTurn: 0,
          techState: makeTechState(opts.researched || []),
          leaders: [],
          leaderCap: 3,
          energy: 100,
          blackoutGuardTurns: 0,
          ...(opts.colonyExtra || {}),
        },
      }],
      mining: { ...miningBase, goods: { ...miningBase.goods, ...(opts.goods || {}) } },
      starIndustry: opts.industry || S.createInitialStarIndustryState(),
    };
  };
  const withLine = (state, uid, line) => ({
    ...state,
    starIndustry: { ...state.starIndustry, lines: { ...state.starIndustry.lines, [uid]: line } },
  });
  const withMaterials = (state, patch) => ({
    ...state,
    ships: state.ships.map((s, i) => (i === 0 ? { ...s, materials: { ...s.materials, ...patch } } : s)),
  });
  const withBuilding = (state, uid, patch) => ({
    ...state,
    ships: state.ships.map((s, i) => (i === 0 ? {
      ...s,
      colony: {
        ...s.colony,
        buildings: s.colony.buildings.map((b) => (b.uid === uid ? { ...b, ...patch } : b)),
      },
    } : s)),
  });

  // --------------------------------------------------------------------------
  console.log('\n[9] 阶段2 · inventory 星工库存读写 / 缺料 / 扣减');
  const inv0 = {
    ...S.createInitialStarIndustryState(),
    materials: { M01: 3, M10: 0 },
    products: { SP01: 2 },
    codex: ['SP01'],
  };
  check(INV.getStarItemCount(inv0, 'M01') === 3, 'getStarItemCount 读特材（materials）');
  check(INV.getStarItemCount(inv0, 'SP01') === 2, 'getStarItemCount 读制品（products）');
  check(INV.getStarItemCount(inv0, 'M10') === 0 && INV.getStarItemCount(inv0, 'M02') === 0, '库存 0 / 缺键 → 0');
  check(INV.getStarItemCount(inv0, 'M99') === 0 && INV.getStarItemCount(inv0, 'SP00') === 0
    && INV.getStarItemCount(inv0, '__proto__') === 0 && INV.getStarItemCount(inv0, 'constructor') === 0,
    '非法 id（含原型键）getStarItemCount → 0');

  const needs0 = INV.getStarItemNeeds(inv0, { SP01: 5, M10: 1, M01: 5, M02: 0 });
  check(eq(needs0.map((x) => x.id), ['M01', 'M10', 'SP01']), 'getStarItemNeeds 只列 need>0 且按 M→SP 固定顺序（不受 cost 键序影响）', J(needs0));
  check(eq(needs0[0], { id: 'M01', need: 5, have: 3, missing: 2 }) && needs0[1].missing === 1 && needs0[2].missing === 3,
    'need/have/missing 计算正确（M01 缺 2 / M10 缺 1 / SP01 缺 3）');
  check(INV.getStarItemNeeds(inv0, { M01: 2, SP01: 2 }).every((x) => x.missing === 0),
    'getStarItemNeeds 对凑足项也列出（missing=0）');
  const short0 = INV.getStarItemShortfall(inv0, { SP01: 5, M10: 1, M01: 5, M02: 0 });
  check(eq(short0.map((x) => x.id), ['M01', 'M10', 'SP01']) && short0.every((x) => x.missing > 0), 'getStarItemShortfall 只列实际不足（need>0 且 missing>0）');
  check(eq(INV.getStarItemShortfall(inv0, { M01: 3, SP01: 2 }), []), '全部足量 → 缺料明细为空');
  check(INV.canAffordStarItems(inv0, { M01: 3, SP01: 2 }) === true && INV.canAffordStarItems(inv0, { M01: 4 }) === false, 'canAffordStarItems 足量 true / 不足 false');
  check(INV.canAffordStarItems(inv0, {}) === true && INV.canAffordStarItems(inv0, { M01: 0 }) === true, '空成本 / need=0 → 可负担');

  const reason10 = INV.firstMissingStarItems(inv0, { M10: 1 });
  check(reason10 === '星工库存不足：光芯树脂（一阶星工特材）不足（现有 0，需要 1）'
    && !reason10.includes('M10'), '缺料原因口吻（物品名 + 阶位 + 现有/需要，不含内部编号）', String(reason10));
  check(INV.firstMissingStarItems(inv0, { M01: 3 }) === null, '足量 → firstMissingStarItems 为 null');
  const multiReason = INV.firstMissingStarItems(inv0, { SP01: 5, M10: 1, M01: 5 });
  check(multiReason && /星纹碳金（一阶星工特材）/.test(multiReason)
    && !multiReason.includes('M01') && !multiReason.includes('SP01'),
  '多缺料时 firstMissingStarItems 固定报 M→SP 顺序的第一个（M01），文案不含编号', String(multiReason));

  const decSource = {
    ...S.createInitialStarIndustryState(),
    materials: { M01: 3, M24: 1 },
    products: { SP03: 2 },
    lines: { u1: { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 1, turns: 3 } } },
    codex: ['SP03'],
  };
  const decBefore = J(decSource);
  const dec = INV.deductStarItems(decSource, { M01: 2, SP03: 1 });
  check(eq(dec.materials, { M01: 1, M24: 1 }) && eq(dec.products, { SP03: 1 }), 'deductStarItems 余额正确（两类都扣）', J(dec.materials) + J(dec.products));
  check(dec !== decSource && dec.materials !== decSource.materials && dec.products !== decSource.products
    && dec.productPrices !== decSource.productPrices && dec.lines !== decSource.lines && dec.codex !== decSource.codex
    && dec.lines.u1 !== decSource.lines.u1 && dec.lines.u1.batch !== decSource.lines.u1.batch,
    'deductStarItems 返回全新顶层与各层对象（不共享引用）');
  check(J(decSource) === decBefore && decSource.materials.M01 === 3 && decSource.products.SP03 === 2 && decSource.lines.u1.batch.progress === 1, 'deductStarItems 不改入参（原始库存/在制/图鉴原样）');
  dec.materials.M01 = 999;
  dec.products.SP03 = 999;
  dec.lines.u1.batch.progress = 999;
  dec.codex.push('SP09');
  check(decSource.materials.M01 === 3 && decSource.products.SP03 === 2 && decSource.lines.u1.batch.progress === 1 && decSource.codex.length === 1, '改扣减结果不影响入参（深层无共享）');

  const decZero = INV.deductStarItems(decSource, { M01: 3, SP03: 2 });
  check(decZero.materials.M01 === 0 && decZero.products.SP03 === 0 && hasOwn(decZero.materials, 'M01') && hasOwn(decZero.products, 'SP03'), '扣到 0 允许：保留 0 值键');
  check(INV.getStarItemCount(decZero, 'M01') === 0 && !INV.canAffordStarItems(decZero, { M01: 1 }), '扣完为 0 后读取 0、不能再扣');

  let decErr = null;
  try { INV.deductStarItems(decSource, { M01: 2, SP03: 999 }); } catch (e) { decErr = e; }
  check(decErr instanceof Error && /星工库存不足/.test(decErr.message) && /一阶星工制品/.test(decErr.message)
    && !decErr.message.includes('SP03'), '不足时 deductStarItems 抛中文错误（不静默负数、不含内部编号）', decErr && decErr.message);
  check(J(decSource) === decBefore && decSource.materials.M01 === 3 && decSource.products.SP03 === 2, '不足抛错后入参一字节未改（整单原子，不存在扣一半）');

  const added = INV.addStarItem(decSource, 'M02', 4);
  check(added.materials.M02 === 4 && decSource.materials.M02 === undefined && added !== decSource && added.materials !== decSource.materials, 'addStarItem 入库 M（新对象、不改入参）');
  const added2 = INV.addStarItem(added, 'SP02', 2);
  check(added2.products.SP02 === 2 && added2.products.SP03 === 2 && added2.codex.length === 1, 'addStarItem 入库 SP（仅加库存；codex 由完工收录，不因通用入库自动点亮）');
  check(INV.addStarItem(decSource, 'M02', 0) === decSource, 'addStarItem amount=0 幂等返回原对象');

  // --------------------------------------------------------------------------
  console.log('\n[10] 阶段2 · 配方解锁门（从 STAR_TECHS 反推，不另存表）');
  const techUnlockMap = {};
  for (const tech of ST.STAR_TECHS) {
    for (const rid of tech.unlocksRecipeIds) {
      if (!techUnlockMap[rid]) techUnlockMap[rid] = [];
      techUnlockMap[rid].push(tech.id);
    }
  }
  check(eq(Object.keys(techUnlockMap).sort(), [...ST.STAR_RECIPE_IDS].sort())
    && Object.values(techUnlockMap).every((list) => list.length === 1),
  '48 个配方都由且仅由一个星工科技解锁（反推表无漏/重）');
  check(ST.STAR_RECIPE_IDS.every((rid) => GATE.getStarRecipeRequiredTech(rid) === techUnlockMap[rid][0]),
    'getStarRecipeRequiredTech 对全部 48 个配方与 STAR_TECHS.unlocksRecipeIds 完全一致');
  check(GATE.getStarRecipeRequiredTech('M01') === 'T47' && GATE.getStarRecipeRequiredTech('M16') === 'T48'
    && GATE.getStarRecipeRequiredTech('SP01') === 'T50' && GATE.getStarRecipeRequiredTech('SP09') === 'T49'
    && GATE.getStarRecipeRequiredTech('SP21') === 'T58', '关键映射：M01→T47、M16→T48、SP01→T50、SP09→T49、SP21→T58');
  check(GATE.getStarRecipeRequiredTech('SP99') === '', '未知配方 requiredTech → 空串（不误当 T 编号）');

  check(GATE.isStarRecipeUnlocked([], 'M01') === false, 'T47 前 M01 未解锁');
  check(materialIds.slice(0, 15).every((id) => GATE.isStarRecipeUnlocked(['T47'], id)), 'T47 后 M01–M15 全部解锁');
  check(GATE.isStarRecipeUnlocked(['T47'], 'M16') === false, '只有 T47 时 M16 仍锁');
  check(materialIds.slice(15).every((id) => GATE.isStarRecipeUnlocked(['T47', 'T48'], id)), 'T48 后 M16–M24 全部解锁');
  check(productIds.slice(8, 16).every((id) => GATE.isStarRecipeUnlocked(['T49'], id)), 'T49 后 SP09–SP16 全部解锁');
  check(GATE.isStarRecipeUnlocked(['T49'], 'SP01') === false, 'T49 不解锁 SP01（一阶制品仍需中心建设科技）');
  check(GATE.isStarRecipeUnlocked(['T50'], 'SP01') === true, 'T50 后 SP01 解锁');
  check(GATE.isStarRecipeUnlocked(['T49', 'T50'], 'SP21') === false, 'T58 前 SP21 仍锁');
  check(GATE.isStarRecipeUnlocked(['T49', 'T50', 'T58'], 'SP21') === true, 'T58 后 SP21 解锁');
  const topPairs = [['T58', 'SP21'], ['T59', 'SP23'], ['T60', 'SP19'], ['T61', 'SP20'], ['T62', 'SP22'], ['T63', 'SP17'], ['T64', 'SP18'], ['T65', 'SP24']];
  check(topPairs.every(([tid, sp]) => GATE.isStarRecipeUnlocked([tid], sp))
    && productIds.slice(0, 8).every((id, i) => GATE.isStarRecipeUnlocked(['T' + (50 + i)], id)),
  'T50–T57 → SP01–SP08；T58–T65 → 各自三阶 SP（与数据一致）');

  const lockM01 = GATE.getStarRecipeLockReason([], 'M01');
  check(typeof lockM01 === 'string' && lockM01.includes('双元材料合成学') && !lockM01.includes('T47'),
    'getStarRecipeLockReason 含科技名称但不含内部编号', String(lockM01));
  check(GATE.getStarRecipeLockReason(['T47'], 'M01') === null, '已解锁 → getStarRecipeLockReason 为 null');
  const lockSp21 = GATE.getStarRecipeLockReason(['T47', 'T48', 'T49', 'T50'], 'SP21');
  check(typeof lockSp21 === 'string' && lockSp21.includes('文明演化推演工程') && !lockSp21.includes('T58'),
    'SP21 的未解锁原因指向文明演化推演工程（无内部编号）', String(lockSp21));
  check(GATE.getStarRecipeLockReason([], 'SP99') !== null && GATE.isStarRecipeUnlocked(['T47'], 'SP99') === false, '未知配方：锁原因非空 / 解锁 false');

  for (const bid of buildingIds) {
    const expected = ST.STAR_RECIPES.filter((d) => d.buildingId === bid).map((d) => d.id);
    check(eq(GATE.getStarRecipesForBuilding(bid).map((d) => d.id), expected),
      `${bid} 的配方列表 = STAR_RECIPES 数据顺序（${expected.length} 条）`);
  }
  check(eq(GATE.getStarRecipesForBuilding('B45').map((d) => d.id), materialIds.slice(0, 15)), 'B45 配方 = M01–M15（编号顺序）');
  check(eq(GATE.getStarRecipesForBuilding('B46').map((d) => d.id), materialIds.slice(15)), 'B46 配方 = M16–M24（编号顺序）');
  check(eq(GATE.getStarRecipesForBuilding('B47').map((d) => d.id), ['SP01', 'SP14', 'SP21']), 'B47 配方 = SP01 / SP14 / SP21');
  check(eq(GATE.getStarRecipesForBuilding('B54').map((d) => d.id), ['SP08', 'SP09', 'SP24']), 'B54 配方 = SP08 / SP09 / SP24');

  // --------------------------------------------------------------------------
  console.log('\n[11] 阶段2 · getStarLineGate 唯一开工门');
  const uid45 = 's2-b45';
  const uid46 = 's2-b46';
  const uid54 = 's2-b54';
  const uid47 = 's2-b47';
  const baseB45 = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: allStarTechIds,
    materials: { carbon: 10, gold_ore: 10, oil: 10, silicon: 10, quantum: 10, dark_matter: 10 },
  });
  check(GATE.getStarLineGate(baseB45, uid45, 'M01').ok === true, '足量（T47、人齐、carbon/gold_ore 足）→ 开工门 ok');

  const gateMissingInst = GATE.getStarLineGate(baseB45, 'no-such-uid', 'M01');
  check(gateMissingInst.ok === false && gateMissingInst.code === 'instance-missing'
    && gateMissingInst.reason === '找不到对应的星工建筑', '实例不存在 → 拒绝（code=instance-missing，原因不含 uid）', J(gateMissingInst));
  const noShip = GATE.getStarLineGate({ ...baseB45, ships: [] }, uid45, 'M01');
  check(noShip.ok === false && noShip.code === 'instance-missing', '无殖民地/无舰船 → 实例不存在');

  const nonStarState = makeGame({
    buildings: [{ defId: 'B1', uid: 'legacy-1', assignedPop: 0, buildProgress: 1, active: true }],
    researched: allStarTechIds,
  });
  const gateNotStar = GATE.getStarLineGate(nonStarState, 'legacy-1', 'M01');
  check(gateNotStar.ok === false && gateNotStar.code === 'not-star-building' && gateNotStar.reason.includes('不是星工建筑'), '非星工建筑实例 → 拒绝', J(gateNotStar));

  const inactiveState = makeGame({
    buildings: [makeBuilding('B45', uid45, { active: false })],
    researched: allStarTechIds,
    materials: { carbon: 10, gold_ore: 10 },
  });
  const gateInactive = GATE.getStarLineGate(inactiveState, uid45, 'M01');
  check(gateInactive.ok === false && gateInactive.code === 'inactive' && gateInactive.reason.includes('尚未建成'), 'active=false（未完工）→ 拒绝');

  const zeroStaffState = makeGame({
    buildings: [makeBuilding('B45', uid45, { assignedPop: 0 })],
    researched: allStarTechIds,
    materials: { carbon: 10, gold_ore: 10 },
  });
  const gateStaff = GATE.getStarLineGate(zeroStaffState, uid45, 'M01');
  check(gateStaff.ok === false && gateStaff.code === 'missing-staff' && gateStaff.reason.includes('人员不足')
    && gateStaff.reason.includes('4') && gateStaff.reason.includes('0'), '未入驻（assignedPop < minPop）→ 缺员原因含需要/当前人数', String(gateStaff.reason));

  const noTechState = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: [],
    materials: { carbon: 10, gold_ore: 10 },
  });
  const gateLocked = GATE.getStarLineGate(noTechState, uid45, 'M01');
  check(gateLocked.ok === false && gateLocked.code === 'tech-locked' && gateLocked.reason.includes('双元材料合成学')
    && !gateLocked.reason.includes('T47'), '科技未解锁 → 拒绝并给出科技名（不含编号）', String(gateLocked.reason));

  const wrongBuilding = GATE.getStarLineGate(baseB45, uid45, 'SP01');
  check(wrongBuilding.ok === false && wrongBuilding.code === 'wrong-building' && wrongBuilding.reason.includes('不属于'), '不是本建筑的配方（B45 做 SP01）→ 拒绝', String(wrongBuilding.reason));

  const missRawState = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: allStarTechIds,
    materials: { carbon: 1, gold_ore: 0 },
  });
  const gateRaw = GATE.getStarLineGate(missRawState, uid45, 'M01');
  check(gateRaw.ok === false && gateRaw.code === 'missing-raw' && gateRaw.reason.includes('黄金')
    && gateRaw.reason.includes('现有 0') && gateRaw.reason.includes('需要 1'), '缺基础原料 → 原因含 原料名/现有/需要', String(gateRaw.reason));
  const noneRaw = makeGame({ buildings: [makeBuilding('B45', uid45)], researched: allStarTechIds });
  const gateRawFirst = GATE.getStarLineGate(noneRaw, uid45, 'M01');
  check(gateRawFirst.ok === false && gateRawFirst.code === 'missing-raw' && gateRawFirst.reason.includes('碳块')
    && !gateRawFirst.reason.includes('carbon') && !gateRawFirst.reason.includes('黄金'),
  '多缺料按配方 inputs 顺序报第一个（M01 先报碳块再黄金，不含内部编号）', String(gateRawFirst.reason));

  const b46State = makeGame({ buildings: [makeBuilding('B46', uid46)], researched: allStarTechIds });
  const gateStarMat = GATE.getStarLineGate(b46State, uid46, 'M16');
  check(gateStarMat.ok === false && gateStarMat.code === 'missing-star-material' && gateStarMat.reason.includes('星纹碳金')
    && gateStarMat.reason.includes('一阶星工特材') && !gateStarMat.reason.includes('M01')
    && gateStarMat.reason.includes('现有 0') && gateStarMat.reason.includes('需要 1'),
  '缺星工特材（M16 的 M01）→ 原因含物品名/阶位/现有/需要（不含编号）', String(gateStarMat.reason));

  const b54Sparse = makeGame({ buildings: [makeBuilding('B54', uid54)], researched: allStarTechIds });
  const gateSp09Mat = GATE.getStarLineGate(b54Sparse, uid54, 'SP09');
  check(gateSp09Mat.ok === false && gateSp09Mat.code === 'missing-star-material' && gateSp09Mat.reason.includes('暗金屏蔽陶瓷')
    && gateSp09Mat.reason.includes('二阶星工特材') && !gateSp09Mat.reason.includes('M17')
    && !gateSp09Mat.reason.includes('磁重岩'), 'SP09 缺料按 inputs 顺序：先报星工特材暗金屏蔽陶瓷，不跳到后面的星产', String(gateSp09Mat.reason));

  const b54StarReady = makeGame({
    buildings: [makeBuilding('B54', uid54)],
    researched: allStarTechIds,
    industry: { ...S.createInitialStarIndustryState(), materials: { M17: 2, M23: 1 } },
  });
  const gateSp09Goods = GATE.getStarLineGate(b54StarReady, uid54, 'SP09');
  check(gateSp09Goods.ok === false && gateSp09Goods.code === 'missing-planet-good' && gateSp09Goods.reason.includes('磁重岩')
    && !gateSp09Goods.reason.includes('magnet_stone') && gateSp09Goods.reason.includes('现有 0') && gateSp09Goods.reason.includes('需要 3'),
  '缺星产（SP09 的磁重岩）→ 原因含星产名/现有/需要', String(gateSp09Goods.reason));

  const b54Ready = makeGame({
    buildings: [makeBuilding('B54', uid54)],
    researched: allStarTechIds,
    industry: { ...S.createInitialStarIndustryState(), materials: { M17: 2, M23: 1 } },
    goods: { magnet_stone: 3, salt_core: 2 },
  });
  check(GATE.getStarLineGate(b54Ready, uid54, 'SP09').ok === true, 'SP09 三类库存足 + B54 科技齐 → ok');

  const b47Ready = makeGame({
    buildings: [makeBuilding('B47', uid47)],
    researched: allStarTechIds,
    industry: { ...S.createInitialStarIndustryState(), materials: { M02: 1, M10: 1, M14: 1 } },
  });
  check(GATE.getStarLineGate(b47Ready, uid47, 'SP01').ok === true, 'B47 / SP01 足量 → ok');

  const noCenterTech = makeGame({
    buildings: [makeBuilding('B54', uid54)],
    researched: allStarTechIds.filter((id) => id !== 'T57'),
    industry: { ...S.createInitialStarIndustryState(), materials: { M17: 2, M23: 1 } },
    goods: { magnet_stone: 3, salt_core: 2 },
  });
  const gateCenter = GATE.getStarLineGate(noCenterTech, uid54, 'SP09');
  check(gateCenter.ok === false && gateCenter.code === 'tech-locked' && !gateCenter.reason.includes('T57')
    && gateCenter.reason.includes('跨维度观测工程'),
  'B54 的建筑 requiresTech T57 未满足时，即使 T49 已解锁 SP09 也拒绝（建筑科技+配方科技同时成立）', String(gateCenter.reason));

  const deadPowerState = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: allStarTechIds,
    materials: { carbon: 10, gold_ore: 10 },
    colonyExtra: { energy: -99999 },
  });
  check(GATE.getStarLineGate(deadPowerState, uid45, 'M01').ok === true, '开工门不判电（energy 为负也 ok；供电接线留阶段 3）');

  const busyState = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: allStarTechIds,
    materials: { carbon: 10, gold_ore: 10 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [uid45]: { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 1, turns: 3 } } },
    },
  });
  check(GATE.getStarLineGate(busyState, uid45, 'M01').ok === true, 'gate 不判 batch/mode（在制态仍只看资源/科技/人员）');

  const allRawRichState = makeGame({
    buildings: [makeBuilding('B45', uid45)],
    researched: allStarTechIds,
    materials: { carbon: 100, gold_ore: 100, oil: 100, silicon: 100, quantum: 100, dark_matter: 100 },
  });
  check(materialIds.slice(0, 15).every((id) => GATE.getStarLineGate(allRawRichState, uid45, id).ok), 'M01–M15 全配方在足量 raw 下通过 gate');

  const richBuildings = buildingIds.map((bid) => makeBuilding(bid, `rich-${bid}`));
  const richState = makeGame({
    buildings: richBuildings,
    researched: allStarTechIds,
    materials: { carbon: 100, gold_ore: 100, oil: 100, silicon: 100, quantum: 100, dark_matter: 100 },
    industry: {
      ...S.createInitialStarIndustryState(),
      materials: Object.fromEntries(materialIds.map((id) => [id, 100])),
    },
    goods: Object.fromEntries([...planetIds].map((id) => [id, 100])),
  });
  const gateFailures = ST.STAR_RECIPE_IDS.filter((id) => !GATE.getStarLineGate(
    richState,
    `rich-${ST.STAR_RECIPE_BY_ID[id].buildingId}`,
    id,
  ).ok);
  check(gateFailures.length === 0, '富资源 + 全科技下 48 条配方都在各自建筑通过 gate', gateFailures.join(','));

  // --------------------------------------------------------------------------
  console.log('\n[12] 阶段2 · starSetRecipe / starStartBatch / starStopLine / starStopAll');
  const rawRich = { carbon: 20, gold_ore: 20, oil: 20, silicon: 20, quantum: 20, dark_matter: 20 };
  const uidS = 's2-start45';
  const startBase = makeGame({
    buildings: [makeBuilding('B45', uidS)],
    researched: allStarTechIds,
    materials: rawRich,
  });
  const startBefore = J(startBase);

  const set1 = TURN.starSetRecipe(startBase, uidS, 'M01');
  check(set1.ok === true && eq(set1.state.starIndustry.lines[uidS], { recipeId: 'M01', mode: 'stop', batch: null }), 'starSetRecipe：停机 + 无 batch → 写入已选配方（mode stop）');
  check(J(startBase) === startBefore && !hasOwn(startBase.starIndustry.lines, uidS), 'starSetRecipe 不改入参（原来无 line 仍无）');
  check(set1.state !== startBase && set1.state.starIndustry !== startBase.starIndustry, 'starSetRecipe 返回新 state / 新 starIndustry');
  const set2 = TURN.starSetRecipe(set1.state, uidS, 'M01');
  check(set2.ok === true && set2.state === set1.state, '重复选同一配方 → ok 且幂等（同 state 引用）');
  const setChange = TURN.starSetRecipe(set1.state, uidS, 'M15');
  check(setChange.ok === true && setChange.state.starIndustry.lines[uidS].recipeId === 'M15'
    && setChange.state.starIndustry.lines[uidS].mode === 'stop' && setChange.state.starIndustry.lines[uidS].batch === null,
  '停机·已选配方可改选其它（仍 stop / 无 batch）');
  const setWrong = TURN.starSetRecipe(startBase, uidS, 'SP01');
  check(setWrong.ok === false && /不属于/.test(setWrong.reason) && setWrong.state === startBase, 'starSetRecipe：不是本建筑配方 → 拒绝、原 state 不变');
  const setBadUid = TURN.starSetRecipe(startBase, 'missing-uid', 'M01');
  check(setBadUid.ok === false && /找不到/.test(setBadUid.reason) && setBadUid.state === startBase, 'starSetRecipe：实例不存在 → 拒绝');

  const startSingle = TURN.starStartBatch(startBase, uidS, 'M01', 'single');
  check(startSingle.ok === true, 'starStartBatch(single) 成功');
  check(eq(startSingle.state.starIndustry.lines[uidS], { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 1 } }), '开工写入 batch{progress:0,turns:F} 与 mode=single');
  check(startSingle.state.ships[0].materials.carbon === 19 && startSingle.state.ships[0].materials.gold_ore === 19
    && startSingle.state.ships[0].materials.oil === 20, '开工一次性扣 raw（carbon -1、gold_ore -1，其他不动）');
  check(!hasOwn(startSingle.state.starIndustry.materials, 'M01'), '开工不提前入库');
  check(J(startBase) === startBefore, '开工成功也不改入参 state');
  check(startSingle.state.ships !== startBase.ships && startSingle.state.starIndustry !== startBase.starIndustry
    && startSingle.state.mining === startBase.mining, '开工只替换 ships / starIndustry，mining 等未变引用');
  check(startSingle.state.ships[0].colony === startBase.ships[0].colony
    && startSingle.state.ships[0].colony.energy === startBase.ships[0].colony.energy, '开工不改殖民地对象 / 能源');

  const startAgain = TURN.starStartBatch(startSingle.state, uidS, 'M01', 'single');
  check(startAgain.ok === false && /已有在制批次|在制/.test(startAgain.reason) && startAgain.state === startSingle.state, '在制中重复 start 同一配方 → 拒绝，state 不变');
  const changeWhileBusy = TURN.starSetRecipe(startSingle.state, uidS, 'M15');
  check(changeWhileBusy.ok === false && /在制/.test(changeWhileBusy.reason) && changeWhileBusy.state === startSingle.state, '在制中 starSetRecipe 换配方 → 拒绝');
  const startOtherWhileBusy = TURN.starStartBatch(startSingle.state, uidS, 'M15', 'single');
  check(startOtherWhileBusy.ok === false && /不能更换配方|在制/.test(startOtherWhileBusy.reason) && startOtherWhileBusy.state === startSingle.state, '在制中 start 另一配方 → 拒绝（reason 明说不能换配方）');
  const startContinuousAgain = TURN.starStartBatch(startSingle.state, uidS, 'M01', 'continuous');
  check(startContinuousAgain.ok === false && startContinuousAgain.state === startSingle.state, '在制中也不能把 single 改 continuous 再开一次');

  const waitLineState = withLine(startBase, uidS, { recipeId: 'M15', mode: 'continuous', batch: null });
  const setWhileWaiting = TURN.starSetRecipe(waitLineState, uidS, 'M01');
  check(setWhileWaiting.ok === false && /停机/.test(setWhileWaiting.reason) && setWhileWaiting.state === waitLineState, '连产等待（无 batch）也不允许直接换配方：先停机');
  const startOtherWhileWaiting = TURN.starStartBatch(waitLineState, uidS, 'M01', 'continuous');
  check(startOtherWhileWaiting.ok === false && /更换配方/.test(startOtherWhileWaiting.reason) && startOtherWhileWaiting.state === waitLineState, '连产等待中 start 另一个配方 → 拒绝');
  const startSameWhileWaiting = TURN.starStartBatch(waitLineState, uidS, 'M15', 'continuous');
  check(startSameWhileWaiting.ok === true && startSameWhileWaiting.state.starIndustry.lines[uidS].batch.progress === 0, '连产等待中可以重试开工同一配方（成功写 batch）');

  const poorStart = makeGame({
    buildings: [makeBuilding('B45', uidS)],
    researched: allStarTechIds,
    materials: { carbon: 1, gold_ore: 0 },
  });
  const poorBefore = J(poorStart);
  const poorRes = TURN.starStartBatch(poorStart, uidS, 'M01', 'single');
  check(poorRes.ok === false && /黄金/.test(poorRes.reason) && /现有 0/.test(poorRes.reason) && /需要 1/.test(poorRes.reason), '缺料 start → 失败原因来自 gate（黄金不足）');
  check(poorRes.state === poorStart && J(poorStart) === poorBefore && !hasOwn(poorStart.starIndustry.lines, uidS), 'start 失败：原 state 同引用、无任何字节变化、不写 line');
  const noTechStart = TURN.starStartBatch(noTechState, uid45, 'M01', 'single');
  check(noTechStart.ok === false && noTechStart.state === noTechState
    && /双元材料合成学/.test(noTechStart.reason) && !/T47/.test(noTechStart.reason), '科技未解锁时 start 失败（走同一 gate，原因只给科技名）');
  const inactiveStart = TURN.starStartBatch(inactiveState, uid45, 'M01', 'single');
  check(inactiveStart.ok === false && inactiveStart.state === inactiveState, '未建成的建筑 start 失败');

  const b46Inv = { ...S.createInitialStarIndustryState(), materials: { M01: 1, M08: 1 } };
  const b46StartBase = makeGame({
    buildings: [makeBuilding('B46', uid46)],
    researched: allStarTechIds,
    industry: b46Inv,
  });
  const b46Started = TURN.starStartBatch(b46StartBase, uid46, 'M16', 'single');
  check(b46Started.ok === true && b46Started.state.starIndustry.materials.M01 === 0
    && b46Started.state.starIndustry.materials.M08 === 0
    && eq(b46Started.state.starIndustry.lines[uid46].batch, { recipeId: 'M16', progress: 0, turns: 2 }),
  'B46 开工成功：扣两份星工特材（M01/M08 1→0），batch.turns=M16 F=2');
  check(b46Inv.materials.M01 === 1 && b46Inv.materials.M08 === 1, 'B46 开工不改传入的 starIndustry 对象');

  const b54BeforeStart = J(b54Ready);
  const sp09Started = TURN.starStartBatch(b54Ready, uid54, 'SP09', 'single');
  check(sp09Started.ok === true && sp09Started.state.starIndustry.materials.M17 === 0
    && sp09Started.state.starIndustry.materials.M23 === 0
    && sp09Started.state.mining.goods.magnet_stone === 0 && sp09Started.state.mining.goods.salt_core === 0
    && eq(sp09Started.state.starIndustry.lines[uid54].batch, { recipeId: 'SP09', progress: 0, turns: 4 }),
  'SP09 开工成功：三类库存同时扣（M17/M23、磁重岩 3、盐核 2），batch.turns=4');
  check(J(b54Ready) === b54BeforeStart, 'SP09 开工不改原 state（三类库存原样）');

  const started15 = TURN.starStartBatch(startBase, uidS, 'M15', 'single');
  const stopTick = TURN.processStarIndustryTurn(started15.state, { blackout: false });
  check(stopTick.starIndustry.lines[uidS].batch.progress === 1, '准备：M15（F=3）开工并 tick 一次 → progress 1');
  const stopInBatch = TURN.starStopLine(stopTick, uidS);
  check(stopInBatch.ok === true && stopInBatch.state.starIndustry.lines[uidS].mode === 'stop'
    && eq(stopInBatch.state.starIndustry.lines[uidS].batch, { recipeId: 'M15', progress: 1, turns: 3 })
    && stopInBatch.state.starIndustry.lines[uidS].recipeId === 'M15', 'starStopLine：mode→stop，保留 recipeId 与 batch（进度 1/3 不清）');
  check(stopInBatch.state.ships[0].materials.quantum === started15.state.ships[0].materials.quantum
    && stopInBatch.state.ships[0].materials.dark_matter === started15.state.ships[0].materials.dark_matter, 'starStopLine 不退款 / 不改库存');
  const stopAgain = TURN.starStopLine(stopInBatch.state, uidS);
  check(stopAgain.ok === true && stopAgain.state === stopInBatch.state, 'starStopLine 幂等：已停 → 原 state');
  const stopMissing = TURN.starStopLine(startBase, 'no-such');
  check(stopMissing.ok === true && stopMissing.state === startBase, 'starStopLine：无此 line / 建筑不存在也安全幂等');

  const stopAllBase = makeGame({
    buildings: [makeBuilding('B45', 'u-a'), makeBuilding('B45', 'u-b'), makeBuilding('B45', 'u-c')],
    researched: allStarTechIds,
    materials: rawRich,
  });
  const stopAllNone = TURN.starStopAll(stopAllBase);
  check(stopAllNone.ok === true && stopAllNone.state === stopAllBase, 'starStopAll：没有任何 line → 无变化（同 state）');
  const stopAllSeed = {
    ...stopAllBase,
    starIndustry: {
      ...stopAllBase.starIndustry,
      lines: {
        'u-a': { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 1 } },
        'u-b': { recipeId: 'M15', mode: 'single', batch: { recipeId: 'M15', progress: 2, turns: 3 } },
        'u-c': { recipeId: 'M10', mode: 'stop', batch: null },
      },
    },
  };
  const stopAllSeedBefore = J(stopAllSeed);
  const stopAllRes = TURN.starStopAll(stopAllSeed);
  check(stopAllRes.ok === true && stopAllRes.state !== stopAllSeed
    && Object.values(stopAllRes.state.starIndustry.lines).every((line) => line.mode === 'stop'), 'starStopAll：全部 line mode→stop');
  check(eq(stopAllRes.state.starIndustry.lines['u-a'].batch, stopAllSeed.starIndustry.lines['u-a'].batch)
    && eq(stopAllRes.state.starIndustry.lines['u-b'].batch, stopAllSeed.starIndustry.lines['u-b'].batch)
    && stopAllRes.state.starIndustry.lines['u-a'].recipeId === 'M01'
    && stopAllRes.state.starIndustry.lines['u-b'].recipeId === 'M15'
    && eq(stopAllRes.state.starIndustry.lines['u-c'], stopAllSeed.starIndustry.lines['u-c']),
  'starStopAll 保留 batch / recipeId，已停的 u-c 原样');
  check(J(stopAllSeed) === stopAllSeedBefore && stopAllRes.state.ships === stopAllSeed.ships
    && stopAllRes.state.mining === stopAllSeed.mining, 'starStopAll 不改入参、不碰库存/舰船');
  check(TURN.starStopAll(stopAllRes.state).state === stopAllRes.state, 'starStopAll 幂等：第二次同 state 引用');

  // --------------------------------------------------------------------------
  console.log('\n[13] 阶段2 · processStarIndustryTurn（单批 / 连产 / 冻结 / 顺序）');
  const uidP = 's2-turn45';
  const turnBase = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: rawRich,
  });
  const turnBefore = J(turnBase);
  const lifeStart = TURN.starStartBatch(turnBase, uidP, 'M15', 'single');
  check(lifeStart.ok === true && lifeStart.state.starIndustry.lines[uidP].batch.turns === 3, '准备：M15（F=3）single 开工，batch.turns=3');
  const tick1 = TURN.processStarIndustryTurn(lifeStart.state, { blackout: false });
  const t1Before = J(tick1);
  check(tick1.starIndustry.lines[uidP].batch.progress === 1 && tick1.starIndustry.lines[uidP].mode === 'single'
    && !hasOwn(tick1.starIndustry.materials, 'M15'), 'tick1：progress 0→1，尚未完工，不入库');
  const tick2 = TURN.processStarIndustryTurn(tick1, { blackout: false });
  check(tick2.starIndustry.lines[uidP].batch.progress === 2 && !hasOwn(tick2.starIndustry.materials, 'M15'), 'tick2：progress 1→2，少一次不完成');
  check(J(tick1) === t1Before, 'processStarIndustryTurn 不改入参（tick1 原文保持）');
  const t2Before = J(tick2);
  const tick3 = TURN.processStarIndustryTurn(tick2, { blackout: false });
  check(tick3.starIndustry.lines[uidP].batch === null && tick3.starIndustry.lines[uidP].mode === 'stop', 'tick3：F 回合正好完工，清 batch，single → stop');
  check(tick3.starIndustry.lines[uidP].recipeId === 'M15' && tick3.starIndustry.materials.M15 === 1, '完工产物入库 materials.M15 = 1 且保留上次配方');
  check(tick3.ships[0].materials.quantum === 19 && tick3.ships[0].materials.dark_matter === 19, '完工不再扣料（只开工时扣了一次）');
  check(J(tick2) === t2Before, 'processStarIndustryTurn 不改入参（tick2 原文保持）');
  const tick4 = TURN.processStarIndustryTurn(tick3, { blackout: false });
  check(tick4 === tick3 && tick4.starIndustry.materials.M15 === 1, 'single 完成后回 stop：下一次 tick 不再开新批、不重复入库（同 state 引用）');
  check(tick3.turn === turnBase.turn && tick3.ships[0].colony === turnBase.ships[0].colony
    && tick3.ships[0].colony.energy === turnBase.ships[0].colony.energy && tick3.mining === turnBase.mining,
  'processStarIndustryTurn 不改 turn / colony / energy / mining 等其它字段');
  check(J(turnBase) === turnBefore, 'processStarIndustryTurn 不改原始 state 字节');

  const contStart = TURN.starStartBatch(turnBase, uidP, 'M15', 'continuous');
  let c = contStart.state;
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  check(c.starIndustry.lines[uidP].batch.progress === 2 && !hasOwn(c.starIndustry.materials, 'M15'), '连产 tick1–2：progress 2，无产出');
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  check(c.starIndustry.materials.M15 === 1 && c.starIndustry.lines[uidP].mode === 'continuous'
    && c.starIndustry.lines[uidP].batch !== null && c.starIndustry.lines[uidP].batch.progress === 0
    && c.starIndustry.lines[uidP].batch.turns === 3,
  '连产第 F 回合：完工 1 件、mode 保留 continuous，同回合立即开下一批（progress=0，新批不推进）');
  check(c.ships[0].materials.quantum === 18 && c.ships[0].materials.dark_matter === 18, '第 F 回合已为新批扣料（已扣两批：20→18）');
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  check(c.starIndustry.lines[uidP].batch.progress === 1 && c.starIndustry.materials.M15 === 1, 'next tick：新批 progress 0→1，不是立刻再完工');
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  c = TURN.processStarIndustryTurn(c, { blackout: false });
  check(c.starIndustry.materials.M15 === 2 && c.starIndustry.lines[uidP].mode === 'continuous'
    && c.starIndustry.lines[uidP].batch.progress === 0, '连续两批正好 2F=6 回合完工 2 件（中间无空转），第三批同回合开 progress=0');
  check(c.ships[0].materials.quantum === 17 && c.ships[0].materials.dark_matter === 17, '第三批在完工同回合扣料（三次开工共扣 3 份 raw）');

  const waitStartRaw = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: { quantum: 1, dark_matter: 1 },
  });
  const waitLineStart = TURN.starStartBatch(waitStartRaw, uidP, 'M15', 'continuous');
  check(waitLineStart.ok === true, '准备：只够一批的 raw，M15 连产开工');
  let w = waitLineStart.state;
  for (let i = 0; i < 3; i++) w = TURN.processStarIndustryTurn(w, { blackout: false });
  check(w.starIndustry.lines[uidP].batch === null && w.starIndustry.lines[uidP].mode === 'continuous'
    && w.starIndustry.materials.M15 === 1, '连产完工后缺料 → 进入 continuous-waiting（batch null，mode continuous）');
  const wBefore = J(w);
  const wTick = TURN.processStarIndustryTurn(w, { blackout: false });
  check(wTick === w && J(w) === wBefore, '缺料等待 tick 无变化（不扣料、不产出、同 state 引用）');
  check(VIEW.getStarLineStatus(w, uidP) === 'continuous-waiting', '视图：缺料连产 → continuous-waiting');
  const wView = VIEW.getStarLineView(w, uidP);
  check(wView.waitingReason === GATE.getStarLineGate(w, uidP, 'M15').reason && /量子簇/.test(wView.waitingReason), '等待 reason 来自 gate（量子簇不足）');

  const wRefilled = withMaterials(w, { quantum: 1, dark_matter: 1 });
  const wOpen = TURN.processStarIndustryTurn(wRefilled, { blackout: false });
  check(wOpen.starIndustry.lines[uidP].batch !== null && wOpen.starIndustry.lines[uidP].batch.progress === 0
    && wOpen.ships[0].materials.quantum === 0 && wOpen.ships[0].materials.dark_matter === 0
    && wOpen.starIndustry.materials.M15 === 1, '补齐后下一次 tick 开新批：progress=0、立刻扣料、本轮不入库');
  const wAdvance = TURN.processStarIndustryTurn(wOpen, { blackout: false });
  check(wAdvance.starIndustry.lines[uidP].batch.progress === 1 && wAdvance.starIndustry.materials.M15 === 1, '新批再下一次 tick 才 progress 0→1');

  let b = TURN.processStarIndustryTurn(lifeStart.state, { blackout: false });
  const bFrozen = TURN.processStarIndustryTurn(b, { blackout: true });
  check(bFrozen.starIndustry.lines[uidP].batch.progress === 1 && bFrozen.starIndustry.lines[uidP].mode === 'single'
    && !hasOwn(bFrozen.starIndustry.materials, 'M15'), 'blackout=true 冻结已有 batch：progress 原样、不产出');
  check(bFrozen.ships[0].materials.quantum === b.ships[0].materials.quantum, 'blackout 冻结不扣料/不退款');
  const bFrozenMany = TURN.processStarIndustryTurn(bFrozen, { blackout: true });
  check(bFrozenMany.starIndustry.lines[uidP].batch.progress === 1, 'blackout 连续多回合仍冻结（不丢进度）');
  const bResumed = TURN.processStarIndustryTurn(bFrozen, { blackout: false });
  check(bResumed.starIndustry.lines[uidP].batch.progress === 2, 'blackout 恢复后进度继续 +1');

  const waitReady = withLine(turnBase, uidP, { recipeId: 'M15', mode: 'continuous', batch: null });
  const waitReadyBefore = J(waitReady);
  const waitBlackout = TURN.processStarIndustryTurn(waitReady, { blackout: true });
  check(waitBlackout === waitReady && J(waitReady) === waitReadyBefore, 'blackout=true 时连产等待线不开新批（不扣料）');
  const waitStartResume = TURN.processStarIndustryTurn(waitReady, { blackout: false });
  check(waitStartResume.starIndustry.lines[uidP].batch !== null && waitStartResume.starIndustry.lines[uidP].batch.progress === 0
    && waitStartResume.ships[0].materials.quantum === 19, 'blackout=false 时等待线自动开新批（立即扣料，progress=0）');

  const understaff = withBuilding(b, uidP, { assignedPop: 0 });
  const staffFrozen = TURN.processStarIndustryTurn(understaff, { blackout: false });
  check(staffFrozen.starIndustry.lines[uidP].batch.progress === 1, '缺员（assignedPop < minPop）冻结已有 batch 进度');
  const staffBack = withBuilding(staffFrozen, uidP, { assignedPop: 4 });
  const staffResumed = TURN.processStarIndustryTurn(staffBack, { blackout: false });
  check(staffResumed.starIndustry.lines[uidP].batch.progress === 2, '补齐人员后进度继续');
  const inactiveBatch = withBuilding(b, uidP, { active: false });
  const inactiveBatchOut = TURN.processStarIndustryTurn(inactiveBatch, { blackout: false });
  check(inactiveBatchOut.starIndustry.lines[uidP].batch.progress === 1, '未 active 的星工建筑已有 batch 也冻结');

  let callbackCalls = 0;
  const noStart = TURN.processStarIndustryTurn(waitReady, {
    blackout: false,
    canAutoStart: () => { callbackCalls++; return false; },
  });
  check(noStart === waitReady && callbackCalls === 1, 'canAutoStart 返回 false：不 start、state 不变（回调被调用一次）');
  const seenArgs = [];
  const yesStart = TURN.processStarIndustryTurn(waitReady, {
    blackout: false,
    canAutoStart: (_s, uid, rid) => { seenArgs.push([uid, rid]); return true; },
  });
  check(yesStart.starIndustry.lines[uidP].batch !== null && eq(seenArgs, [[uidP, 'M15']]), 'canAutoStart 返回 true（且回调参数 uid/recipeId）→ 开工');

  const freshBuildingState = makeGame({
    buildings: [makeBuilding('B45', 'fresh-45')],
    researched: allStarTechIds,
    materials: rawRich,
  });
  const freshTick = TURN.processStarIndustryTurn(freshBuildingState, { blackout: false });
  check(freshTick === freshBuildingState && !hasOwn(freshTick.starIndustry.lines, 'fresh-45'), '刚建成的新建筑（无 line）默认停机，tick 不会自动开批/加 line');
  const stopSelectedState = withLine(freshBuildingState, 'fresh-45', { recipeId: 'M01', mode: 'stop', batch: null });
  const stopSelectedTick = TURN.processStarIndustryTurn(stopSelectedState, { blackout: false });
  check(stopSelectedTick === stopSelectedState, '停机·已选配方不会自动开工');

  let stopAfterRun = TURN.starStartBatch(turnBase, uidP, 'M15', 'continuous').state;
  stopAfterRun = TURN.processStarIndustryTurn(stopAfterRun, { blackout: false });
  stopAfterRun = TURN.starStopLine(stopAfterRun, uidP).state;
  stopAfterRun = TURN.processStarIndustryTurn(stopAfterRun, { blackout: false });
  check(stopAfterRun.starIndustry.lines[uidP].mode === 'stop' && stopAfterRun.starIndustry.lines[uidP].batch.progress === 2, 'stop-after-current：停机后当前批继续推进');
  stopAfterRun = TURN.processStarIndustryTurn(stopAfterRun, { blackout: false });
  check(stopAfterRun.starIndustry.lines[uidP].batch === null && stopAfterRun.starIndustry.lines[uidP].mode === 'stop'
    && stopAfterRun.starIndustry.materials.M15 === 1, '当前批完成后生效：入库 1，batch 清空、mode 保持 stop');
  const afterStopTick = TURN.processStarIndustryTurn(stopAfterRun, { blackout: false });
  check(afterStopTick === stopAfterRun && afterStopTick.starIndustry.materials.M15 === 1, '完成后不再自动开新批（有足够 raw 也不开）');

  const stoppedWait = TURN.starStopLine(w, uidP).state;
  check(stoppedWait.starIndustry.lines[uidP].mode === 'stop' && stoppedWait.starIndustry.lines[uidP].batch === null, '连产等待点停机 → 立即取消等待（mode stop, batch null）');
  const stoppedWaitRich = withMaterials(stoppedWait, { quantum: 1, dark_matter: 1 });
  const stoppedWaitTick = TURN.processStarIndustryTurn(stoppedWaitRich, { blackout: false });
  check(stoppedWaitTick === stoppedWaitRich, '等待取消后即使补齐资源，tick 也不再自动开工');

  const uidA = 's2-order-a';
  const uidB = 's2-order-b';
  const twoOrder = makeGame({
    buildings: [makeBuilding('B45', uidA), makeBuilding('B45', uidB)],
    researched: allStarTechIds,
    materials: { carbon: 1, gold_ore: 1 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: {
        [uidA]: { recipeId: 'M01', mode: 'continuous', batch: null },
        [uidB]: { recipeId: 'M01', mode: 'continuous', batch: null },
      },
    },
  });
  const twoOrderOut = TURN.processStarIndustryTurn(twoOrder, { blackout: false });
  check(twoOrderOut.starIndustry.lines[uidA].batch !== null && twoOrderOut.starIndustry.lines[uidB].batch === null, '多条连产等待按 colony.buildings 顺序：第一座拿到料先开，第二座保持等待');
  check(twoOrderOut.ships[0].materials.carbon === 0 && twoOrderOut.ships[0].materials.gold_ore === 0, '仅第一座扣料（carbon/gold_ore 1→0）');
  const reversedOrder = {
    ...twoOrder,
    ships: twoOrder.ships.map((s) => ({ ...s, colony: { ...s.colony, buildings: [...s.colony.buildings].reverse() } })),
  };
  const reversedOut = TURN.processStarIndustryTurn(reversedOrder, { blackout: false });
  check(reversedOut.starIndustry.lines[uidB].batch !== null && reversedOut.starIndustry.lines[uidA].batch === null, '调换 buildings 顺序后换成 uidB 先开（顺序固定、不随机）');

  const snapshotState = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: { quantum: 5, dark_matter: 5 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [uidP]: { recipeId: 'M15', mode: 'single', batch: { recipeId: 'M15', progress: 0, turns: 2 } } },
    },
  });
  const snap1 = TURN.processStarIndustryTurn(snapshotState, { blackout: false });
  check(snap1.starIndustry.lines[uidP].batch.progress === 1, 'batch.turns 用快照：M15 数据 F=3，但 batch.turns=2 时第1回合 progress 1');
  const snap2 = TURN.processStarIndustryTurn(snap1, { blackout: false });
  check(snap2.starIndustry.lines[uidP].batch === null && snap2.starIndustry.materials.M15 === 1, 'batch.turns=2 的旧快照在第2回合完工（不拿当前 data 的 turns=3）');

  const snapshotContState = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: { quantum: 5, dark_matter: 5 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [uidP]: { recipeId: 'M15', mode: 'continuous', batch: { recipeId: 'M15', progress: 0, turns: 2 } } },
    },
  });
  let snapshotCont = TURN.processStarIndustryTurn(snapshotContState, { blackout: false });
  snapshotCont = TURN.processStarIndustryTurn(snapshotCont, { blackout: false });
  check(snapshotCont.starIndustry.materials.M15 === 1 && snapshotCont.starIndustry.lines[uidP].batch !== null
    && snapshotCont.starIndustry.lines[uidP].batch.turns === 3 && snapshotCont.starIndustry.lines[uidP].batch.progress === 0,
  '完工后下一批用当前配方 F=3（新快照），不是旧 batch.turns=2');

  const zeroBatchState = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: { quantum: 5, dark_matter: 5 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [uidP]: { recipeId: 'M15', mode: 'single', batch: { recipeId: 'M15', progress: 0, turns: 0 } } },
    },
  });
  const zeroOut = TURN.processStarIndustryTurn(zeroBatchState, { blackout: false });
  check(zeroOut.starIndustry.lines[uidP].batch === null && zeroOut.starIndustry.lines[uidP].mode === 'stop'
    && zeroOut.starIndustry.materials.M15 === 1, '防御：batch.turns=0 → 立即完工（single 回 stop）');

  const zeroContState = makeGame({
    buildings: [makeBuilding('B45', uidP)],
    researched: allStarTechIds,
    materials: { quantum: 5, dark_matter: 5 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [uidP]: { recipeId: 'M15', mode: 'continuous', batch: { recipeId: 'M15', progress: 0, turns: 0 } } },
    },
  });
  const zeroContOut = TURN.processStarIndustryTurn(zeroContState, { blackout: false });
  check(zeroContOut.starIndustry.materials.M15 === 1 && zeroContOut.starIndustry.lines[uidP].batch !== null
    && zeroContOut.starIndustry.lines[uidP].batch.progress === 0 && zeroContOut.starIndustry.lines[uidP].batch.turns === 3,
  '防御：turns=0 连产只完工一次并用当前 F=3 开一批（不无限循环、本轮不再推进）');

  const uidSP = 's2-turn47';
  const spBaseState = makeGame({
    buildings: [makeBuilding('B47', uidSP)],
    researched: allStarTechIds,
    industry: {
      ...S.createInitialStarIndustryState(),
      materials: { M02: 2, M10: 2, M14: 2 },
    },
  });
  const spStarted = TURN.starStartBatch(spBaseState, uidSP, 'SP01', 'single');
  check(spStarted.ok === true && spStarted.state.starIndustry.materials.M02 === 1
    && spStarted.state.starIndustry.materials.M10 === 1 && spStarted.state.starIndustry.materials.M14 === 1
    && spStarted.state.starIndustry.lines[uidSP].batch.turns === 3, 'SP01 开工成功：扣三件星工特材各 1，batch.turns=3');
  let spDone = spStarted.state;
  for (let i = 0; i < 3; i++) spDone = TURN.processStarIndustryTurn(spDone, { blackout: false });
  check(spDone.starIndustry.products.SP01 === 1 && spDone.starIndustry.materials.M02 === 1, 'SP01 完工：products.SP01=1，不再扣料');
  check(eq(spDone.starIndustry.codex, ['SP01']), 'SP 首次完工 codex 收录 SP01');
  check(spDone.starIndustry.lines[uidSP].mode === 'stop' && spDone.starIndustry.lines[uidSP].batch === null, 'SP single 完工回 stop');

  const soldIndustry = INV.deductStarItems(spDone.starIndustry, { SP01: 1 });
  check(INV.getStarItemCount(soldIndustry, 'SP01') === 0 && eq(soldIndustry.codex, ['SP01']), '制品卖空/扣到 0 后 codex 仍保留 SP01');
  const soldState = { ...spDone, starIndustry: soldIndustry };
  const spRestart = TURN.starStartBatch(soldState, uidSP, 'SP01', 'single');
  check(spRestart.ok === true, '卖空后可再次开工 SP01');
  let spDone2 = spRestart.state;
  for (let i = 0; i < 3; i++) spDone2 = TURN.processStarIndustryTurn(spDone2, { blackout: false });
  check(spDone2.starIndustry.products.SP01 === 1 && eq(spDone2.starIndustry.codex, ['SP01']), '第二次完工 codex 不重复（去重），库存回 1');

  const legacyState = makeGame({
    buildings: [{ defId: 'B1', uid: 'legacy-x', assignedPop: 0, buildProgress: 1, active: true }],
    researched: allStarTechIds,
    materials: rawRich,
  });
  check(TURN.processStarIndustryTurn(legacyState, { blackout: false }) === legacyState, '非星工建筑不被 processStarIndustryTurn 触碰（没有星工建筑时原 state）');
  check(TURN.canAutoStartStarLine(waitReady, uidP) === true && TURN.canAutoStartStarLine(tick1, uidP) === false
    && TURN.canAutoStartStarLine(turnBase, uidP) === false, 'canAutoStartStarLine：连续等待且 gate 通过才 true（在制/无 line false）');

  // --------------------------------------------------------------------------
  console.log('\n[14] 阶段2 · getStarIndustryPowerUse 在制耗电');
  const powerUidA = 'pwr-45-a';
  const powerUidB = 'pwr-45-b';
  const colony45 = makeGame({ buildings: [makeBuilding('B45', powerUidA)] }).ships[0].colony;
  const indA = {
    ...S.createInitialStarIndustryState(),
    lines: { [powerUidA]: { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
  };
  check(TURN.getStarIndustryPowerUse(colony45, S.createInitialStarIndustryState()) === 0, '没有 line（未选配方）→ 耗电 0');
  check(TURN.getStarIndustryPowerUse(colony45, indA) === 14, 'B45 有 batch → powerConsumption 14');
  const colonyTwo45 = makeGame({
    buildings: [makeBuilding('B45', powerUidA), makeBuilding('B45', powerUidB)],
  }).ships[0].colony;
  const indTwo = {
    ...indA,
    lines: {
      ...indA.lines,
      [powerUidB]: { recipeId: 'M10', mode: 'single', batch: { recipeId: 'M10', progress: 0, turns: 1 } },
    },
  };
  check(TURN.getStarIndustryPowerUse(colonyTwo45, indTwo) === 28, 'B45 两处实例逐 uid 各计一次（28）');
  const colonyMixed = makeGame({
    buildings: [makeBuilding('B45', powerUidA), makeBuilding('B46', 'pwr-46')],
  }).ships[0].colony;
  check(TURN.getStarIndustryPowerUse(colonyMixed, indA) === 14, '同殖民地中无 batch 的星工建筑（B46）不计');
  const noBatchInd = {
    ...S.createInitialStarIndustryState(),
    lines: {
      [powerUidA]: { recipeId: 'M01', mode: 'stop', batch: null },
      [powerUidB]: { recipeId: 'M01', mode: 'continuous', batch: null },
    },
  };
  check(TURN.getStarIndustryPowerUse(colonyTwo45, noBatchInd) === 0, '停机 / 连产等待（无 batch）耗电 0');
  const understaffColony = { ...colony45, buildings: colony45.buildings.map((b) => ({ ...b, assignedPop: 0 })) };
  check(TURN.getStarIndustryPowerUse(understaffColony, indA) === 14, '有 batch 但缺员：仍按“在制”计 14（文档口径）');
  const inactiveColony = { ...colony45, buildings: colony45.buildings.map((b) => ({ ...b, active: false })) };
  check(TURN.getStarIndustryPowerUse(inactiveColony, indA) === 0, '未 active 的星工建筑即使脏数据带 batch 也不计电');
  const b46Line = {
    ...S.createInitialStarIndustryState(),
    lines: { 'pwr-46': { recipeId: 'M16', mode: 'continuous', batch: { recipeId: 'M16', progress: 0, turns: 2 } } },
  };
  check(TURN.getStarIndustryPowerUse(colonyMixed, b46Line) === 28, 'B46 有 batch → 28；B45 无 batch 不加');
  const legacyColony = {
    ...colony45,
    buildings: [...colony45.buildings, { defId: 'B1', uid: 'legacy-pwr', assignedPop: 0, buildProgress: 1, active: true }],
  };
  const legacyInd = {
    ...indA,
    lines: { ...indA.lines, 'legacy-pwr': { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
  };
  check(TURN.getStarIndustryPowerUse(legacyColony, legacyInd) === 14, '按 uid 仅计星工建筑；带 batch 的非星工 uid 不计（旧建筑口径不变）');
  check(TURN.getStarIndustryPowerUse(colony45, indA) === 14 && TURN.getStarIndustryPowerUse({ ...colony45, buildings: [] }, indA) === 0, '空建筑列表 0；普通无 batch 的 B45 0');

  // --------------------------------------------------------------------------
  console.log('\n[15] 阶段2 · getStarLineStatus / getStarLineView 七态派生');
  const vu = 'view45';
  const viewBase = makeGame({
    buildings: [makeBuilding('B45', vu)],
    researched: allStarTechIds,
    materials: rawRich,
  });
  check(VIEW.getStarLineStatus(viewBase, vu) === 'idle-unselected'
    && VIEW.getStarLineStatus(viewBase, 'no-line') === 'idle-unselected', 'idle-unselected：停机·未选配方（含未知 uid）');
  const vIdleSel = withLine(viewBase, vu, { recipeId: 'M01', mode: 'stop', batch: null });
  check(VIEW.getStarLineStatus(vIdleSel, vu) === 'idle-selected', 'idle-selected：停机·已选配方');
  const vStopAfter = withLine(viewBase, vu, { recipeId: 'M15', mode: 'stop', batch: { recipeId: 'M15', progress: 1, turns: 3 } });
  check(VIEW.getStarLineStatus(vStopAfter, vu) === 'stop-after-current', 'stop-after-current：停机·当前批完成后生效');
  const vSingle = withLine(viewBase, vu, { recipeId: 'M15', mode: 'single', batch: { recipeId: 'M15', progress: 1, turns: 3 } });
  check(VIEW.getStarLineStatus(vSingle, vu) === 'single', 'single：单批在制');
  const vCont = withLine(viewBase, vu, { recipeId: 'M15', mode: 'continuous', batch: { recipeId: 'M15', progress: 2, turns: 3 } });
  check(VIEW.getStarLineStatus(vCont, vu) === 'continuous', 'continuous：连产在制');
  const vWaiting = withLine(viewBase, vu, { recipeId: 'M15', mode: 'continuous', batch: null });
  check(VIEW.getStarLineStatus(vWaiting, vu) === 'continuous-waiting', 'continuous-waiting：连产等待（无 batch）');
  check(VIEW.getStarLineStatus(vSingle, vu) === 'single' && VIEW.getStarLineView(vSingle, vu).waitingReason === null, '不把 single 显示为等待（waitingReason null）');
  const vWeirdSingle = withLine(viewBase, vu, { recipeId: 'M01', mode: 'single', batch: null });
  check(VIEW.getStarLineStatus(vWeirdSingle, vu) === 'idle-selected', '脏数据 single + 无 batch → 归 idle-selected，不显示等待');

  const vSingleView = VIEW.getStarLineView(vSingle, vu);
  check(vSingleView.inProduction === true && vSingleView.powerUse === 14 && vSingleView.progress === 1
    && vSingleView.turns === 3 && vSingleView.remainingTurns === 2 && vSingleView.statusLabel.includes('单批')
    && vSingleView.label === vSingleView.statusLabel && /1\/3/.test(vSingleView.progressText),
  'getStarLineView(single)：在制 true / 耗电 14 / 进度 1/3 / 还需 2 / label 可取', J(vSingleView));
  check(vSingleView.gate === null && vSingleView.waitingReason === null, '在制视图不拿已扣料的库存误判 gate / waitingReason');
  const vIdleView = VIEW.getStarLineView(viewBase, vu);
  check(vIdleView.inProduction === false && vIdleView.powerUse === 0 && vIdleView.progressText === '未选择配方'
    && vIdleView.recipeName === '未选配方' && vIdleView.gate === null && vIdleView.instanceExists === true,
  'getStarLineView(idle-unselected)：不在制 / 耗电 0 / 显示未选择配方');
  const vIdleSelView = VIEW.getStarLineView(vIdleSel, vu);
  check(vIdleSelView.inProduction === false && vIdleSelView.gate && vIdleSelView.gate.ok === true
    && vIdleSelView.progressText === '已选配方，尚未开工' && vIdleSelView.powerUse === 0,
  'getStarLineView(idle-selected)：给出开工门、未在制、耗电 0');
  const vStopAfterView = VIEW.getStarLineView(vStopAfter, vu);
  check(vStopAfterView.inProduction === true && vStopAfterView.powerUse === 14 && /完成后停机/.test(vStopAfterView.progressText)
    && vStopAfterView.statusLabel.includes('完成后生效'), 'getStarLineView(stop-after-current)：在制耗电 + 完成后停机文案');
  const vContView = VIEW.getStarLineView(vCont, vu);
  check(vContView.inProduction === true && vContView.powerUse === 14 && vContView.progress === 2
    && vContView.remainingTurns === 1 && /2\/3/.test(vContView.progressText), 'getStarLineView(continuous)：进度 2/3、还需 1、耗电 14');
  const vWaitingView = VIEW.getStarLineView(vWaiting, vu);
  check(vWaitingView.waitingReason === null && vWaitingView.paused === false && /等待下一回合开工/.test(vWaitingView.progressText)
    && vWaitingView.powerUse === 0, '连产等待且 gate 通过：reason null（等下一回合），0 耗电');

  const viewPoor = makeGame({ buildings: [makeBuilding('B45', vu)], researched: allStarTechIds });
  const vWaitNoRaw = withLine(viewPoor, vu, { recipeId: 'M15', mode: 'continuous', batch: null });
  const vWaitNoRawView = VIEW.getStarLineView(vWaitNoRaw, vu);
  check(vWaitNoRawView.status === 'continuous-waiting' && vWaitNoRawView.gate && vWaitNoRawView.gate.ok === false
    && vWaitNoRawView.waitingReason === vWaitNoRawView.gate.reason && /量子簇/.test(vWaitNoRawView.waitingReason),
  '等待的 reason 来自 gate（缺量子簇）');
  check(vWaitNoRawView.pauseFlags.includes('paused-materials') && vWaitNoRawView.paused === true
    && /等待开工：/.test(vWaitNoRawView.progressText) && vWaitNoRawView.powerUse === 0,
  '缺料等待：paused-materials 标记、progressText 带原因、0 耗电');

  const vWaitStaff = withBuilding(vWaitNoRaw, vu, { assignedPop: 0 });
  const vWaitStaffView = VIEW.getStarLineView(vWaitStaff, vu);
  check(vWaitStaffView.pauseFlags.includes('paused-missing-staff') && vWaitStaffView.paused === true
    && /人员不足/.test(vWaitStaffView.waitingReason), '等待 · 缺员：paused-missing-staff 标记、reason 来自 gate');
  const vWaitInactive = withBuilding(vWaitNoRaw, vu, { active: false });
  const vWaitInactiveView = VIEW.getStarLineView(vWaitInactive, vu);
  check(vWaitInactiveView.pauseFlags.includes('paused-inactive') && vWaitInactiveView.paused === true
    && /尚未建成/.test(vWaitInactiveView.waitingReason), '等待 · 建筑未建成：paused-inactive 标记、reason 来自 gate');

  const vStaff = withBuilding(vSingle, vu, { assignedPop: 0 });
  const vStaffView = VIEW.getStarLineView(vStaff, vu);
  check(vStaffView.status === 'single' && vStaffView.inProduction === true && vStaffView.powerUse === 14
    && vStaffView.pauseFlags.includes('paused-missing-staff') && vStaffView.paused === true
    && vStaffView.waitingReason === null, '在制缺员暂停：状态仍 single + paused-missing-staff，耗电仍计、不是等待');

  const vBlackView = VIEW.getStarLineView(vSingle, vu, { blackout: true });
  check(vBlackView.status === 'single' && vBlackView.pauseFlags.includes('paused-blackout')
    && vBlackView.paused === true && vBlackView.waitingReason === null,
  '在制 + blackout：状态仍 single、paused-blackout 标记、耗电仍计');
  const vWaitBlack = VIEW.getStarLineView(vWaiting, vu, { blackout: true });
  check(vWaitBlack.pauseFlags.includes('paused-blackout') && vWaitBlack.paused === true && vWaitBlack.powerUse === 0,
  '等待 + blackout：paused-blackout 标记、仍 0 耗电');

  const viewBeforeView = J(vSingle);
  VIEW.getStarLineView(vSingle, vu);
  check(J(vSingle) === viewBeforeView, 'getStarLineView 只读，不改 state');
  check(Object.keys(VIEW.STAR_LINE_STATUS_LABELS).length === 6
    && Object.values(VIEW.STAR_LINE_STATUS_LABELS).every((s) => typeof s === 'string' && s.length > 0),
  '六个主状态的 label 映射齐全（第 7 态是 batch 状态 + pauseFlags）');
  const vUnknown = VIEW.getStarLineView(viewBase, 'no-line');
  check(vUnknown.instanceExists === false && vUnknown.status === 'idle-unselected' && vUnknown.buildingId === null,
    '未知 uid 的视图也安全（instanceExists false，status idle-unselected）');

  // ==========================================================================
  // 阶段 3（M3）：星工接入殖民地真实回合与供电
  // ==========================================================================
  const makeOldBuilding = (defId, uid, extra = {}) => {
    const def = BD.getBuildingDef(defId);
    if (!def) throw new Error('未知的旧建筑/星产建筑：' + defId);
    return {
      defId,
      uid,
      assignedPop: def.maxPop || 0,
      buildProgress: def.buildTurns,
      active: true,
      ...extra,
    };
  };
  const makePowerGame = (opts = {}) => makeGame({
    ...opts,
    colonyExtra: { planetType: 'terran', energy: 0, ...(opts.colonyExtra || {}) },
  });
  const withColonyPatch = (state, patch) => ({
    ...state,
    ships: state.ships.map((s, i) => (i === 0 ? { ...s, colony: { ...s.colony, ...patch } } : s)),
  });
  const solarOne = (uid) => makeOldBuilding('B29', uid, { assignedPop: 1 });

  // --------------------------------------------------------------------------
  console.log('\n[16] 阶段3 · computeColonyPower / computeColonyEconomy 计入星工在制耗电');
  const pwrUid = 'pwr-b45';
  const pwrBatchInd = {
    ...S.createInitialStarIndustryState(),
    lines: { [pwrUid]: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
  };
  const pwrGame = makePowerGame({
    buildings: [
      solarOne('pwr-solar'),
      makeOldBuilding('B1', 'pwr-hab'),
      makeBuilding('B45', pwrUid),
    ],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 20 },
  });
  const pwrColony = pwrGame.ships[0].colony;
  const pwrNone = ECON.computeColonyPower(pwrColony, { relics: [], permaBonuses: [] });
  check(pwrNone.gen === 9 && pwrNone.use === 2 && pwrNone.net === 7,
    '不传 starIndustry：旧口径不变（terran 太阳能 pop1 gen 9、B1 耗电 2、net 7）');
  const pwrEmpty = ECON.computeColonyPower(pwrColony, {
    relics: [], permaBonuses: [], starIndustry: S.createInitialStarIndustryState(),
  });
  check(pwrEmpty.use === 2 && pwrEmpty.net === 7, '传空 starIndustry（无 line）：与旧口径相同');
  const pwrStoppedGame = withLine(pwrGame, pwrUid, { recipeId: 'M01', mode: 'stop', batch: null });
  const pwrStopped = ECON.computeColonyPower(pwrStoppedGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrStoppedGame.starIndustry,
  });
  check(pwrStopped.use === 2 && pwrStopped.net === 7, '停机（有 line、无 batch）：不计耗电，旧值不变');
  const pwrWaitingGame = withLine(pwrGame, pwrUid, { recipeId: 'M01', mode: 'continuous', batch: null });
  const pwrWaiting = ECON.computeColonyPower(pwrWaitingGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrWaitingGame.starIndustry,
  });
  check(pwrWaiting.use === 2 && pwrWaiting.net === 7, '连产等待（continuous、无 batch）：不计耗电，旧值不变');

  const pwrSingle = ECON.computeColonyPower(pwrColony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  });
  check(pwrSingle.use === 16 && pwrSingle.net === -7,
    '单批在制：totalUse 2+14=16、net 9-16=-7（B45 powerConsumption 14）');
  const pwrContInd = withLine(pwrGame, pwrUid, {
    recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 3 },
  });
  check(ECON.computeColonyPower(pwrContInd.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrContInd.starIndustry,
  }).use === 16, '连产在制（continuous + batch）：同样计 14');
  const pwrUnderstaffGame = withBuilding(pwrGame, pwrUid, { assignedPop: 0 });
  check(ECON.computeColonyPower(pwrUnderstaffGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  }).use === 16, '有 batch 但缺员：仍计在制耗电 14（与 getStarIndustryPowerUse 口径一致）');
  const pwrInactiveGame = withBuilding(pwrGame, pwrUid, { active: false });
  check(ECON.computeColonyPower(pwrInactiveGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  }).use === 2, '未 active 的星工建筑带脏 batch：不计耗电（仍回到 2）');

  const pwrUid2 = 'pwr-b45-2';
  const pwrTwoGame = makePowerGame({
    buildings: [solarOne('pwr2-solar'), makeOldBuilding('B1', 'pwr2-hab'), makeBuilding('B45', pwrUid), makeBuilding('B45', pwrUid2)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 20 },
  });
  const pwrOneOfTwoInd = {
    ...S.createInitialStarIndustryState(),
    lines: { [pwrUid]: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
  };
  check(ECON.computeColonyPower(pwrTwoGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrOneOfTwoInd,
  }).use === 16, '两座 B45 仅一座有 batch：只加 14（use 16）');
  const pwrTwoBatchInd = {
    ...pwrOneOfTwoInd,
    lines: {
      ...pwrOneOfTwoInd.lines,
      [pwrUid2]: { recipeId: 'M10', mode: 'single', batch: { recipeId: 'M10', progress: 1, turns: 2 } },
    },
  };
  check(ECON.computeColonyPower(pwrTwoGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrTwoBatchInd,
  }).use === 30, '两座 B45 各有 batch：14+14 都加（use 30）');
  const pwrMixedGame = makePowerGame({
    buildings: [solarOne('pwr3-solar'), makeOldBuilding('B1', 'pwr3-hab'), makeBuilding('B45', pwrUid), makeBuilding('B46', 'pwr-b46')],
    researched: allStarTechIds,
    materials: rawRich,
  });
  const pwrMixedInd = {
    ...pwrOneOfTwoInd,
    lines: {
      ...pwrOneOfTwoInd.lines,
      'pwr-b46': { recipeId: 'M16', mode: 'single', batch: { recipeId: 'M16', progress: 0, turns: 2 } },
    },
  };
  check(ECON.computeColonyPower(pwrMixedGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrMixedInd,
  }).use === 44, 'B45(14)+B46(28)+B1(2) 多实例混合：use 44');

  const pwrL21Game = makePowerGame({
    buildings: [solarOne('pwr-l21-solar'), makeOldBuilding('B1', 'pwr-l21-hab'), makeBuilding('B45', pwrUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 20, leaders: [{ id: 'L21', level: 1 }] },
  });
  const pwrL21NoStar = ECON.computeColonyPower(pwrL21Game.ships[0].colony, { relics: [], permaBonuses: [] });
  const pwrL21Star = ECON.computeColonyPower(pwrL21Game.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  });
  check(pwrL21NoStar.use === 2 && pwrL21NoStar.l21Pct === 0.1, 'L21 Lv1 旧口径：ceil(2×0.9)=2（未传星工不变）');
  check(pwrL21Star.use === 15 && pwrL21Star.l21Pct === 0.1,
    'L21 -10%：星工 14 先并入 totalUse 再统一折扣（ceil(16×0.9)=15，不是 2+14=16）');

  const pwrB43Game = makePowerGame({
    buildings: [
      solarOne('pwr-b43-solar'),
      makeOldBuilding('B1', 'pwr-b43-hab'),
      makeOldBuilding('B43', 'pwr-b43'),
      makeBuilding('B45', pwrUid),
    ],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 20 },
  });
  const pwrB43NoStar = ECON.computeColonyPower(pwrB43Game.ships[0].colony, { relics: [], permaBonuses: [] });
  const pwrB43Star = ECON.computeColonyPower(pwrB43Game.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  });
  check(pwrB43NoStar.use === 5 && pwrB43NoStar.starUsePct === 0.2,
    'B43 菌丝保温层生效（旧口径）：ceil((2+4)×0.8)=5');
  check(pwrB43Star.use === 16 && pwrB43Star.starUsePct === 0.2,
    'B43 -20%：星工 14 并入后统一折扣（ceil((2+4+14)×0.8)=16，不是 5+14=19）');
  const pwrBothGame = withColonyPatch(pwrB43Game, { leaders: [{ id: 'L21', level: 1 }] });
  check(ECON.computeColonyPower(pwrBothGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  }).use === 15, 'L21 × B43 两个折扣相乘并 ceil 一次：ceil(20×0.9×0.8)=15');
  const pwrOceanGame = makePowerGame({
    buildings: [solarOne('pwr-ocean-solar'), makeOldBuilding('B1', 'pwr-ocean-hab'), makeBuilding('B45', pwrUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 20, planetType: 'ocean' },
  });
  const pwrOcean = ECON.computeColonyPower(pwrOceanGame.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  });
  check(pwrOcean.planetUseMult === 1.2 && pwrOcean.use === 20,
    '海洋星球 ×1.2：星工耗电一起乘（ceil(16×1.2)=20）');

  const pwrEcoNoStar = ECON.computeColonyEconomy(pwrColony, { relics: [], permaBonuses: [] });
  const pwrEcoStar = ECON.computeColonyEconomy(pwrColony, { relics: [], permaBonuses: [], starIndustry: pwrBatchInd });
  check(pwrEcoNoStar.power.use === 2 && pwrEcoNoStar.power.net === 7,
    'computeColonyEconomy 不传 starIndustry：power 旧值不变');
  check(pwrEcoStar.power.use === 16 && pwrEcoStar.power.net === -7,
    'computeColonyEconomy 传 starIndustry：power 字段包含星工在制耗电（use 16 / net -7）');
  check(eq(pwrEcoStar.power, ECON.computeColonyPower(pwrColony, {
    relics: [], permaBonuses: [], starIndustry: pwrBatchInd,
  })), 'computeColonyEconomy.power 与 computeColonyPower 同一结果（透传 opts，无第二份公式）');

  // --------------------------------------------------------------------------
  console.log('\n[17] 阶段3 · processColonyTurn 返回真实 blackout（所有早退 + 星工耗电参与结算）');
  const noColonyGame = makePowerGame();
  const noColonyShip = { ...noColonyGame.ships[0] };
  delete noColonyShip.colony;
  check(eq(CT.processColonyTurn(noColonyShip, 1), { blackout: false }), '无殖民地 → { blackout:false }');
  const inactiveColonyGame = makePowerGame({ colonyExtra: { phase: 'inactive' } });
  check(eq(CT.processColonyTurn(clone(inactiveColonyGame.ships[0]), 1), { blackout: false }),
    '未建立（inactive）→ { blackout:false }');
  const scoutingGame = makePowerGame({ colonyExtra: { phase: 'scouting', scoutTurnsRemaining: 2 } });
  const scoutingShip = clone(scoutingGame.ships[0]);
  const scoutingRes = CT.processColonyTurn(scoutingShip, 1);
  check(eq(scoutingRes, { blackout: false }) && scoutingShip.colony.scoutTurnsRemaining === 1,
    '建设期未完成 → { blackout:false }，倒计时照常推进');
  const scoutDoneGame = makePowerGame({ colonyExtra: { phase: 'scouting', scoutTurnsRemaining: 1, planetType: 'terran' } });
  const scoutDoneShip = clone(scoutDoneGame.ships[0]);
  const scoutDoneRes = CT.processColonyTurn(scoutDoneShip, 1);
  check(eq(scoutDoneRes, { blackout: false }) && scoutDoneShip.colony.phase === 'active',
    '建设期完成 → return { blackout:false }，且照常 applyColonyFounding 变 active');

  const goodGridGame = makePowerGame({ buildings: [solarOne('good-grid-solar')], colonyExtra: { energy: 0 } });
  const goodGridShip = clone(goodGridGame.ships[0]);
  const goodGridRes = CT.processColonyTurn(goodGridShip, 1);
  check(eq(goodGridRes, { blackout: false }) && goodGridShip.colony.energy === 9,
    '正常电网 → { blackout:false }，energy 0+9=9');
  const badGridGame = makePowerGame({ buildings: [makeOldBuilding('B1', 'bad-grid-hab')], colonyExtra: { energy: 0 } });
  const badGridShip = clone(badGridGame.ships[0]);
  const badGridRes = CT.processColonyTurn(badGridShip, 1);
  check(eq(badGridRes, { blackout: true }) && badGridShip.colony.energy === -1,
    '缺电 → { blackout:true }，energy 归到 -1');

  const sbUid = 'sb-b45';
  const sbInd = {
    ...S.createInitialStarIndustryState(),
    lines: { [sbUid]: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 3 } } },
  };
  const sbGame = makePowerGame({
    buildings: [solarOne('sb-solar'), makeOldBuilding('B1', 'sb-hab'), makeBuilding('B45', sbUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 4 },
    industry: sbInd,
  });
  const sbShipNoStar = clone(sbGame.ships[0]);
  const sbResNoStar = CT.processColonyTurn(sbShipNoStar, 1);
  check(eq(sbResNoStar, { blackout: false }) && sbShipNoStar.colony.energy === 11,
    '同一殖民地不传 starIndustry：旧口径 4+7=11、不停电（回归）');
  const sbShipStar = clone(sbGame.ships[0]);
  const sbResStar = CT.processColonyTurn(sbShipStar, 1, sbGame.starIndustry);
  check(eq(sbResStar, { blackout: true }) && sbShipStar.colony.energy === -1 && sbShipStar.colony.blackoutGuardTurns === 0,
    '星工在制 batch 让净电转负 → { blackout:true }、energy=-1（由它导致）');
  const sbPower = ECON.computeColonyPower(sbGame.ships[0].colony, {
    relics: sbGame.ships[0].relics,
    permaBonuses: sbGame.ships[0].galaxy?.permaBonuses || [],
    starIndustry: sbGame.starIndustry,
  });
  check(sbPower.use === 16 && sbPower.net === -7 && CT.projectColonyEnergy(4, sbPower.net) === -1,
    '与 computeColonyPower 对得上：use 16 / net -7 → projected -1');
  const sbProtGame = withColonyPatch(sbGame, { energy: 0, leaders: [{ id: 'L22', level: 3 }] });
  const sbProtShip = clone(sbProtGame.ships[0]);
  const sbProtRes = CT.processColonyTurn(sbProtShip, 1, sbProtGame.starIndustry);
  check(eq(sbProtRes, { blackout: false }) && sbProtShip.colony.energy === -1 && sbProtShip.colony.blackoutGuardTurns === 10,
    'L22 Lv3 保护：projected<0 但 resolveBlackout 判不停电 → 返回 false，guard 记 10');

  // --------------------------------------------------------------------------
  console.log('\n[18] 阶段3 · getStarStartGate 供电门（预演/缺料缺员/边界/保护/多座）');
  const gateUid = 'gate-b45';
  const gateBase = makePowerGame({
    buildings: [solarOne('gate-solar'), makeBuilding('B45', gateUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 10 },
  });
  const gateBaseBefore = J(gateBase);
  const gateOk = POWER_GATE.getStarStartGate(gateBase, gateUid, 'M01', 'single');
  check(gateOk.ok === true, '供电充足（energy 10，开批后 net -5 → projected 5）：门 ok');
  check(J(gateBase) === gateBaseBefore && !hasOwn(gateBase.starIndustry.lines, gateUid)
    && gateBase.ships[0].materials.carbon === 20,
  '完整预演后丢弃：入参 state 不变、原无 line、原 raw 未被扣');
  const gateStarted = TURN.starStartBatch(gateBase, gateUid, 'M01', 'single');
  const gateOkShip = clone(gateStarted.state.ships[0]);
  const gateOkRes = CT.processColonyTurn(gateOkShip, 1, gateStarted.state.starIndustry);
  check(gateStarted.ok === true && gateOkRes.blackout === false && gateOkShip.colony.energy === 5,
    '门放行 → 实际 starStartBatch 后下回合 processColonyTurn：不停电，energy 10→5（同源）');

  const gateNoGrid = withColonyPatch(gateBase, { energy: 0 });
  const gateNoGridBefore = J(gateNoGrid);
  const gatePowerBad = POWER_GATE.getStarStartGate(gateNoGrid, gateUid, 'M01', 'single');
  check(gatePowerBad.ok === false && gatePowerBad.code === 'power'
    && /供电不足/.test(gatePowerBad.reason) && /预计净电力 -5/.test(gatePowerBad.reason) && /将停电/.test(gatePowerBad.reason),
  '会真的停电 → code power，中文原因含「供电不足 / 预计净电力 -5 / 将停电」');
  check(J(gateNoGrid) === gateNoGridBefore && !hasOwn(gateNoGrid.starIndustry.lines, gateUid),
    '供电拒绝时同样不改入参、不写 line、不扣料');
  const gateBadStarted = TURN.starStartBatch(gateNoGrid, gateUid, 'M01', 'single');
  const gateBadShip = clone(gateBadStarted.state.ships[0]);
  const gateBadRes = CT.processColonyTurn(gateBadShip, 1, gateBadStarted.state.starIndustry);
  check(gateBadStarted.ok === true && gateBadRes.blackout === true && gateBadShip.colony.energy === -1,
    '门拒绝的情形若强行开工 → 下回合 processColonyTurn 真的 blackout（门与结算同源）');

  const gatePoor = withMaterials(gateBase, { carbon: 0 });
  const gatePoorRes = POWER_GATE.getStarStartGate(gatePoor, gateUid, 'M01', 'single');
  check(gatePoorRes.ok === false && gatePoorRes.code === 'precondition'
    && /原料不足/.test(gatePoorRes.reason) && /碳块/.test(gatePoorRes.reason) && !/carbon/.test(gatePoorRes.reason),
  '缺料 → code precondition，reason 原样透传阶段 2 开工门（碳不足）');
  const gateNoStaff = withBuilding(gateBase, gateUid, { assignedPop: 0 });
  const gateNoStaffRes = POWER_GATE.getStarStartGate(gateNoStaff, gateUid, 'M01', 'single');
  check(gateNoStaffRes.ok === false && gateNoStaffRes.code === 'precondition' && /人员不足/.test(gateNoStaffRes.reason),
    '缺员 → code precondition（人员不足）');
  const gateNoTech = makePowerGame({
    buildings: [solarOne('gate-notech-solar'), makeBuilding('B45', gateUid)],
    researched: [],
    materials: rawRich,
    colonyExtra: { energy: 10 },
  });
  const gateNoTechRes = POWER_GATE.getStarStartGate(gateNoTech, gateUid, 'M01', 'single');
  check(gateNoTechRes.ok === false && gateNoTechRes.code === 'precondition'
    && /双元材料合成学/.test(gateNoTechRes.reason) && !/T47/.test(gateNoTechRes.reason),
    '科技未解锁 → code precondition（只给科技名称，无内部编号）');
  const gateBusyRes = POWER_GATE.getStarStartGate(gateStarted.state, gateUid, 'M01', 'single');
  check(gateBusyRes.ok === false && gateBusyRes.code === 'precondition' && /已有在制批次/.test(gateBusyRes.reason),
    '已有在制批次 → code precondition（透传重复开工原因）');
  const gateMissingRes = POWER_GATE.getStarStartGate(gateBase, 'no-such-uid', 'M01', 'single');
  check(gateMissingRes.ok === false && gateMissingRes.code === 'precondition' && /找不到对应的星工建筑/.test(gateMissingRes.reason),
    '未知 uid → code precondition（找不到建筑实例）');

  const gateBoundary = withColonyPatch(gateBase, { energy: 5 });
  check(POWER_GATE.getStarStartGate(gateBoundary, gateUid, 'M01', 'single').ok === true,
    '边界：energy 5 + net -5 → projected 0（不停电）→ 允许');
  const gateTwoUid2 = 'gate-b45-2';
  const gateTwoState = makePowerGame({
    buildings: [solarOne('gate2-solar'), makeBuilding('B45', gateUid), makeBuilding('B45', gateTwoUid2)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 10 },
  });
  const gateTwoFirst = POWER_GATE.getStarStartGate(gateTwoState, gateUid, 'M01', 'single');
  const gateTwoFirstStarted = TURN.starStartBatch(gateTwoState, gateUid, 'M01', 'single');
  const gateTwoBefore = J(gateTwoFirstStarted.state);
  const gateTwoSecond = POWER_GATE.getStarStartGate(gateTwoFirstStarted.state, gateTwoUid2, 'M01', 'single');
  check(gateTwoFirst.ok === true && gateTwoSecond.ok === false && gateTwoSecond.code === 'power'
    && /预计净电力 -19/.test(gateTwoSecond.reason),
  '最后一座/再多一座：第一座 ok（开 1 批 net -5）；第二座叠加后 use 28、net -19 → 拒绝');
  check(J(gateTwoFirstStarted.state) === gateTwoBefore
    && !hasOwn(gateTwoFirstStarted.state.starIndustry.lines, gateTwoUid2),
  '第二座被供电门拒绝：不写它的 line、不扣它的料、已有第一座 batch 不变');

  const gateProtState = withColonyPatch(gateNoGrid, {
    leaders: [{ id: 'L22', level: 3 }],
    blackoutGuardTurns: 0,
  });
  const gateProtProbe = TURN.starStartBatch(gateProtState, gateUid, 'M01', 'single');
  const gateProtPower = ECON.computeColonyPower(gateProtProbe.state.ships[0].colony, {
    relics: [], permaBonuses: [], starIndustry: gateProtProbe.state.starIndustry,
  });
  const gateProtProj = CT.projectColonyEnergy(0, gateProtPower.net);
  const gateProtGate = POWER_GATE.getStarStartGate(gateProtState, gateUid, 'M01', 'single');
  check(gateProtPower.net < 0 && gateProtProj < 0 && gateProtGate.ok === true,
    'L22 Lv3 保护：同一 projected<0，但 resolveBlackout 判本次不停电 → 门允许（net -2、projected -1）');
  const gateProtResolve = CT.resolveBlackout(gateProtProbe.state.ships[0].colony, gateProtProj, true, CT.BLACKOUT_GUARD_TURNS);
  check(gateProtResolve.blackout === false && gateProtResolve.guardTurns === 10,
    '保护判定与 colonyTurn 同源：resolveBlackout → 不 blackout、guard 10');
  const gateLastGuard = withColonyPatch(gateNoGrid, {
    leaders: [{ id: 'L22', level: 3 }],
    blackoutGuardTurns: 1,
  });
  const gateLastGuardRes = POWER_GATE.getStarStartGate(gateLastGuard, gateUid, 'M01', 'single');
  check(gateLastGuardRes.ok === false && gateLastGuardRes.code === 'power',
    '保护耗尽的那一回合（guard=1 → next=0）：resolveBlackout 会 blackout → 门拒绝');

  const autoWaitGateGame = withLine(gateBase, gateUid, { recipeId: 'M01', mode: 'continuous', batch: null });
  check(POWER_GATE.canStarAutoStartWithPower(autoWaitGateGame, gateUid) === true,
    'canStarAutoStartWithPower：连产等待 + 供电够 → true');
  check(POWER_GATE.canStarAutoStartWithPower(withColonyPatch(autoWaitGateGame, { energy: 0 }), gateUid) === false,
    'canStarAutoStartWithPower：连产等待但供电不够 → false');
  check(POWER_GATE.canStarAutoStartWithPower(withLine(gateBase, gateUid, { recipeId: 'M01', mode: 'stop', batch: null }), gateUid) === false
    && POWER_GATE.canStarAutoStartWithPower(withLine(gateBase, gateUid, { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 1 } }), gateUid) === false
    && POWER_GATE.canStarAutoStartWithPower(withLine(gateBase, gateUid, { recipeId: null, mode: 'continuous', batch: null }), gateUid) === false
    && POWER_GATE.canStarAutoStartWithPower(gateBase, gateUid) === false,
  'canStarAutoStartWithPower：停机 / 有 batch / recipeId null / 无 line 一律 false');

  // --------------------------------------------------------------------------
  console.log('\n[19] 阶段3 · 真实回合顺序回放（colony → star）与自动连产');
  const canAutoWithPower = (s, uid, recipeId) => POWER_GATE.getStarStartGate(s, uid, recipeId, 'continuous').ok;
  const runColonyThenStar = (prev) => {
    const shipsNext = prev.ships.map((s) => ({ ...s }));
    let blackout = false;
    shipsNext.forEach((s, index) => {
      if (s.colony) s.colony = { ...s.colony };
      const res = CT.processColonyTurn(s, prev.turn + 1, prev.starIndustry);
      if (index === 0) blackout = res.blackout;
    });
    const afterStar = TURN.processStarIndustryTurn({ ...prev, ships: shipsNext }, {
      blackout,
      canAutoStart: canAutoWithPower,
    });
    return { afterStar, blackout };
  };
  const autoUid = 'auto-b45';
  const autoBase = makePowerGame({
    buildings: [solarOne('auto-solar'), makeBuilding('B45', autoUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 0 },
  });
  const autoWaitState = withLine(autoBase, autoUid, { recipeId: 'M01', mode: 'continuous', batch: null });
  const autoWaitBefore = J(autoWaitState);
  const autoWeak = TURN.processStarIndustryTurn(autoWaitState, { blackout: false, canAutoStart: canAutoWithPower });
  check(autoWeak === autoWaitState && J(autoWeak) === autoWaitBefore
    && autoWeak.starIndustry.lines[autoUid].batch === null && autoWeak.ships[0].materials.carbon === 20,
  '自动连产：力量不够时不开新批（state 原样、无 batch、不扣 raw、不耗电）');
  const autoWaitRich = withColonyPatch(autoWaitState, { energy: 10 });
  const autoRich = TURN.processStarIndustryTurn(autoWaitRich, { blackout: false, canAutoStart: canAutoWithPower });
  const autoRichLine = autoRich.starIndustry.lines[autoUid];
  check(eq(autoRichLine.batch, { recipeId: 'M01', progress: 0, turns: 1 })
    && autoRichLine.mode === 'continuous' && autoRich.ships[0].materials.carbon === 19
    && autoRich.ships[0].materials.gold_ore === 19 && autoWaitRich.ships[0].materials.carbon === 20,
  '自动连产：力量够时立即开新批（扣 raw、batch.progress=0，本轮不推进；原 state 不变）');
  const multiAutoUidA = 'multi-auto-a';
  const multiAutoUidB = 'multi-auto-b';
  const multiAutoBase = makePowerGame({
    buildings: [solarOne('multi-auto-solar'), makeBuilding('B45', multiAutoUidA), makeBuilding('B45', multiAutoUidB)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 10 },
  });
  const multiAutoWaitA = withLine(multiAutoBase, multiAutoUidA, { recipeId: 'M01', mode: 'continuous', batch: null });
  const multiAutoWait = withLine(multiAutoWaitA, multiAutoUidB, { recipeId: 'M01', mode: 'continuous', batch: null });
  const multiAutoOne = TURN.processStarIndustryTurn(multiAutoWait, { blackout: false, canAutoStart: canAutoWithPower });
  check(multiAutoOne.starIndustry.lines[multiAutoUidA].batch !== null
    && multiAutoOne.starIndustry.lines[multiAutoUidB].batch === null
    && multiAutoOne.ships[0].materials.carbon === 19 && multiAutoOne.ships[0].materials.gold_ore === 19,
  '多线依次自动开工：第一座启动后 work 已带它的 batch，第二座供电门看到更新 state 超电 → 不开（只扣 1 批料）');
  const multiAutoBoth = TURN.processStarIndustryTurn(
    withColonyPatch(multiAutoWait, { energy: 20 }),
    { blackout: false, canAutoStart: canAutoWithPower },
  );
  check(multiAutoBoth.starIndustry.lines[multiAutoUidA].batch !== null
    && multiAutoBoth.starIndustry.lines[multiAutoUidB].batch !== null
    && multiAutoBoth.ships[0].materials.carbon === 18 && multiAutoBoth.ships[0].materials.gold_ore === 18,
  '能量足够两座时依次开两批：每次都基于前面已开的 state，扣料 2 批');

  const completeWaitUid = 'auto-complete-b45';
  const completeState = makePowerGame({
    buildings: [solarOne('complete-solar'), makeBuilding('B45', completeWaitUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 9 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [completeWaitUid]: { recipeId: 'M01', mode: 'continuous', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
    },
  });
  const completeRun = runColonyThenStar(completeState);
  check(completeRun.blackout === false && completeRun.afterStar.starIndustry.lines[completeWaitUid].batch === null
    && completeRun.afterStar.starIndustry.lines[completeWaitUid].mode === 'continuous'
    && completeRun.afterStar.starIndustry.materials.M01 === 1,
  '回放：完工回一批（M01 入库）后本回合未停电，线回连产等待');
  check(completeRun.afterStar.ships[0].materials.carbon === 20 && completeRun.afterStar.ships[0].materials.gold_ore === 20
    && completeRun.afterStar.ships[0].colony.energy === 4,
  '完工后若此刻开机将超电（energy 4，开批后 net -5 → projected -1）→ 不开新批：下批 raw 不预扣');

  const completeEnoughState = withColonyPatch(completeState, { energy: 10 });
  const renewRun = runColonyThenStar(completeEnoughState);
  const renewLine = renewRun.afterStar.starIndustry.lines[completeWaitUid];
  check(renewRun.blackout === false && eq(renewLine.batch, { recipeId: 'M01', progress: 0, turns: 1 })
    && renewRun.afterStar.ships[0].materials.carbon === 19 && renewRun.afterStar.ships[0].materials.gold_ore === 19
    && renewRun.afterStar.starIndustry.materials.M01 === 1,
  '完工后再开一批（energy 10 → 结算后 5、projected 0 刚好够）：扣下批 raw，batch.progress=0（新批本轮不推进）');
  const thirdRun = runColonyThenStar({ ...renewRun.afterStar, turn: renewRun.afterStar.turn + 1 });
  check(thirdRun.blackout === false && thirdRun.afterStar.starIndustry.materials.M01 === 2
    && thirdRun.afterStar.starIndustry.lines[completeWaitUid].batch === null
    && thirdRun.afterStar.ships[0].colony.energy === 0,
  '再下一回合：在制批完成入库（M01=2），此时 energy 0 不够再开 → 停回连产等待');

  const freezeState = makePowerGame({
    buildings: [solarOne('freeze-solar'), makeBuilding('B45', autoUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 0 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [autoUid]: { recipeId: 'M04', mode: 'single', batch: { recipeId: 'M04', progress: 0, turns: 2 } } },
    },
  });
  const freezeRun = runColonyThenStar(freezeState);
  check(freezeRun.blackout === true && freezeRun.afterStar.starIndustry.lines[autoUid].batch.progress === 0
    && freezeRun.afterStar.starIndustry.lines[autoUid].batch.turns === 2,
  '回放：processColonyTurn 返回的 blackout=true 传给星工 → 在制批次进度冻结（0 原样、不丢料）');

  const spUid = 'auto-b47';
  const spBase = makePowerGame({
    buildings: [
      makeOldBuilding('B30', 'sp-fusion', { assignedPop: 2 }),
      makeOldBuilding('B10', 'sp-lamp'),
      makeOldBuilding('B1', 'sp-hab'),
      makeBuilding('B47', spUid),
    ],
    researched: allStarTechIds,
    materials: rawRich,
    goods: { lumen_algae: 10, frost_crystal: 10 },
    colonyExtra: { energy: 7 },
    industry: {
      ...S.createInitialStarIndustryState(),
      materials: { M18: 5, M21: 6 },
      lines: { [spUid]: { recipeId: 'SP14', mode: 'continuous', batch: { recipeId: 'SP14', progress: 4, turns: 5 } } },
    },
  });
  const spRun = runColonyThenStar(spBase);
  check(spRun.blackout === false && spRun.afterStar.starIndustry.products.SP14 === 1
    && spRun.afterStar.starIndustry.codex.includes('SP14')
    && spRun.afterStar.starIndustry.lines[spUid].batch === null
    && spRun.afterStar.mining.goods.lumen_algae === 10 && spRun.afterStar.mining.goods.frost_crystal === 10
    && spRun.afterStar.starIndustry.materials.M18 === 5 && spRun.afterStar.starIndustry.materials.M21 === 6,
  '星产配方 SP14 完工入库、codex 收录；此刻再开将超电（net -7）→ 停在连产等待，星产/特材都不预扣');
  const spEnoughState = withColonyPatch(spBase, { energy: 14 });
  const spEnoughRun = runColonyThenStar(spEnoughState);
  const spEnoughLine = spEnoughRun.afterStar.starIndustry.lines[spUid];
  check(spEnoughRun.blackout === false && eq(spEnoughLine.batch, { recipeId: 'SP14', progress: 0, turns: 5 })
    && spEnoughRun.afterStar.starIndustry.products.SP14 === 1
    && spEnoughRun.afterStar.starIndustry.materials.M18 === 4 && spEnoughRun.afterStar.starIndustry.materials.M21 === 4
    && spEnoughRun.afterStar.mining.goods.lumen_algae === 7 && spEnoughRun.afterStar.mining.goods.frost_crystal === 8,
  '够电时自动续开 SP14：扣星工特材与星产（M18 5→4 / M21 6→4 / 星产 10→7、10→8），mining.goods 保留在 afterStar');

  // --------------------------------------------------------------------------
  console.log('\n[20] 阶段3 · useTurn / 预告 / ColonyPanel 接线（行为 + 源码锁）');
  const rootDir = pathMod.resolve(__dirname, '..');
  const readSrc = (rel) => fs.readFileSync(pathMod.join(rootDir, rel), 'utf8').replace(/\r\n/g, '\n');
  const useTurnSrc = readSrc('src/hooks/useTurn.ts');
  check(/import\s*\{[^}]*\bprocessStarIndustryTurn\b[^}]*\}\s*from\s*['"]@\/lib\/starTech\/turn['"]/.test(useTurnSrc)
    && /import\s*\{[^}]*\bgetStarStartGate\b[^}]*\}\s*from\s*['"]@\/lib\/starTech\/powerGate['"]/.test(useTurnSrc),
  'useTurn import processStarIndustryTurn（turn.ts）与 getStarStartGate（powerGate.ts）');
  check(/processColonyTurn\(s,\s*prev\.turn\s*\+\s*1,\s*prev\.starIndustry\)/.test(useTurnSrc),
    'useTurn 调 processColonyTurn(s, prev.turn + 1, prev.starIndustry)（传上回合 starIndustry）');
  check(/const colonyResult = processColonyTurn\(/.test(useTurnSrc) && /colonyBlackout = colonyResult\.blackout/.test(useTurnSrc),
    'useTurn 捕获 processColonyTurn 返回值里的真实 blackout（只取 index 0）');
  check(/const afterStar = processStarIndustryTurn\(afterColony, \{/.test(useTurnSrc)
    && /blackout: colonyBlackout/.test(useTurnSrc)
    && /canAutoStart: \(starState, uid, recipeId\) => getStarStartGate\(starState, uid, recipeId, 'continuous'\)\.ok/.test(useTurnSrc),
  'useTurn 在殖民地结算之后调 processStarIndustryTurn(afterColony, {blackout, canAutoStart: getStarStartGate(...continuous)}）');
  const iColonyCall = useTurnSrc.indexOf('processColonyTurn(s, prev.turn + 1, prev.starIndustry)');
  const iStarCall = useTurnSrc.indexOf('processStarIndustryTurn(afterColony, {');
  const iYardCall = useTurnSrc.indexOf('advanceQueue(');
  const iMarketCall = useTurnSrc.indexOf('computeFactionTurn(afterStar');
  check(iColonyCall >= 0 && iColonyCall < iStarCall && iStarCall < iYardCall && iStarCall < iMarketCall,
    '顺序：processColonyTurn → processStarIndustryTurn → advanceQueue → computeFactionTurn');
  check(/let shipsAfterYard = afterStar\.ships;/.test(useTurnSrc)
    && /let fleetsAfterYard = afterStar\.fleets;/.test(useTurnSrc)
    && /let cardLibraryAfter = afterStar\.cardLibrary;/.test(useTurnSrc)
    && /let reinforcementsAfter = afterStar\.reinforcements;/.test(useTurnSrc)
    && /let starIndustryAfterYard = afterStar\.starIndustry;/.test(useTurnSrc),
  '星工之后所有分支以 afterStar 为起点（shipsAfterYard / fleets / cardLibrary / reinforcements / starIndustryAfterYard）');
  check(/starIndustryAfterYard = addStarItems\(starIndustryAfterYard, refund\.starItems\)/.test(useTurnSrc)
    && /const refund = buildRefund\(item\);[\s\S]{0,220}?starIndustryAfterYard = addStarItems\(starIndustryAfterYard, refund\.starItems\)/.test(useTurnSrc),
  '阶段4A：拆坞自动取消循环内把 buildRefund(item).starItems 全额退回 starIndustryAfterYard');
  check(/const dockLv = dockLevel\(afterStar\);/.test(useTurnSrc)
    && /afterStar\.buildQueue,/.test(useTurnSrc)
    && /maxConcurrentBuilds\(afterStar\)/.test(useTurnSrc)
    && /applyPassiveIncome\(afterStar, shipsAfterYard\)/.test(useTurnSrc)
    && /generateContracts\(afterStar\)/.test(useTurnSrc),
  '船坞/队列/被动收入/合同也读 afterStar（星工扣的 raw 与星产进入后续链路）');
  check(!/let\s+shipsAfterYard\s*=\s*ships\b/.test(useTurnSrc)
    && !/\{\s*\.\.\.ships\[0\]/.test(useTurnSrc)
    && !/\[head,\s*\.\.\.ships\.slice\(1\)\]/.test(useTurnSrc),
  '旧的 ships 闭包不再作为星工之后的起点（shipsAfterYard 不被旧 ships 覆盖）');
  const returnStart = useTurnSrc.indexOf('const bountiesNext');
  const finalReturn = returnStart >= 0
    ? useTurnSrc.slice(useTurnSrc.indexOf('return {', returnStart), useTurnSrc.indexOf('fluctuatePrices(cur.turn)'))
    : '';
  check(/ships:\s*shipsAfterYard/.test(finalReturn)
    && /starIndustry:\s*starIndustryAfterYard/.test(finalReturn)
    && /mining:\s*afterStar\.mining/.test(finalReturn),
  '阶段4A：最终 return 显式写回 ships: shipsAfterYard、starIndustry: starIndustryAfterYard（含拆坞退料）、mining: afterStar.mining');
  check((useTurnSrc.match(/starIndustry:\s*starIndustryAfterYard/g) || []).length >= 2
    && (useTurnSrc.match(/mining:\s*afterStar\.mining/g) || []).length >= 2,
  '阶段4A：游戏结束的提前 return 也写回 starIndustryAfterYard/mining（不丢星工推进与拆坞退料）');

  const hintStarUid = 'hint-b45';
  const hintStarGame = makePowerGame({
    buildings: [solarOne('hint-solar'), makeOldBuilding('B1', 'hint-hab'), makeBuilding('B45', hintStarUid)],
    researched: allStarTechIds,
    materials: rawRich,
    colonyExtra: { energy: 0 },
    industry: {
      ...S.createInitialStarIndustryState(),
      lines: { [hintStarUid]: { recipeId: 'M01', mode: 'single', batch: { recipeId: 'M01', progress: 0, turns: 1 } } },
    },
  });
  const hintWithStar = HINTS.getNextTurnHints(hintStarGame);
  const hintBlackout = hintWithStar.filter((h) => h.id === 'blackout');
  check(hintBlackout.length === 1 && hintBlackout[0].severity === 'danger' && /净电力 -7/.test(hintBlackout[0].text),
    '下一回合预告：星工在制耗电进 computeColonyPower（净电力 -7 → 将停电）');
  const hintNoStar = HINTS.getNextTurnHints({ ...hintStarGame, starIndustry: S.createInitialStarIndustryState() });
  check(!hintNoStar.some((h) => h.id === 'blackout'),
    '同一殖民地去掉在制批次后预告不报停电（证明预告确实用了 state.starIndustry）');
  const hintsSrc = readSrc('src/lib/turn/nextTurnHints.ts');
  check(/computeColonyPower\(colony, \{[\s\S]*?starIndustry:\s*state\.starIndustry/.test(hintsSrc),
    'nextTurnHints 的 computeColonyPower opts 显式传 state.starIndustry');

  const econSrc = readSrc('src/lib/colony/economy.ts');
  check(/starIndustry\?: StarIndustryState;/.test(econSrc)
    && /export interface ColonyPowerOptions/.test(econSrc)
    && /export interface ColonyEconomyOptions extends ColonyPowerOptions/.test(econSrc),
  'economy 类型：ColonyPowerOptions.starIndustry 可选，ColonyEconomyOptions 继承它（旧调用不必传）');
  check(/totalUse \+= opts\.starIndustry \? getStarIndustryPowerUse\(colony, opts\.starIndustry\) : 0;/.test(econSrc)
    && econSrc.indexOf('getStarIndustryPowerUse(colony, opts.starIndustry)') < econSrc.indexOf('let l21Pct = 0'),
  '星工在制耗电在 totalUse 后、l21Pct/starUsePct/planetUseMult 折扣前计入');
  check(/if \(def\.category === 'starTech'\) continue;/.test(econSrc.slice(econSrc.indexOf('// 耗电'), econSrc.indexOf('// 负载平衡'))),
    '耗电通用循环跳过 def.category===\'starTech\'（阶段4并入 FULL_BUILDINGS 后防双算）');
  check(/power: computeColonyPower\(colony, opts\)/.test(econSrc)
    && /starIndustry（可选）原样透传给 computeColonyPower/.test(econSrc),
  'computeColonyEconomy 注释/实现把 starIndustry 透传给 power');

  const colonyTurnSrc = readSrc('src/lib/colony/colonyTurn.ts');
  check(/export function processColonyTurn\([\s\S]*?starIndustry\?: StarIndustryState,[\s\S]*?\): \{ blackout: boolean \}/.test(colonyTurnSrc)
    && /return \{ blackout \};/.test(colonyTurnSrc),
  'processColonyTurn 签名：第三参 starIndustry?，返回 { blackout: boolean }（正常路径返回真实 blackout）');
  check((colonyTurnSrc.match(/return \{ blackout: false \};/g) || []).length >= 3,
    'processColonyTurn 三个早退分支（!colony/inactive、scouting、非 active）均返回 {blackout:false}');
  const powerGateSrc = readSrc('src/lib/starTech/powerGate.ts');
  check(!/powerGate/.test(readSrc('src/lib/starTech/turn.ts'))
    && /from '\.\/turn'/.test(powerGateSrc)
    && /from '@\/lib\/colony\/colonyTurn'/.test(powerGateSrc)
    && /from '@\/lib\/colony\/economy'/.test(powerGateSrc),
  'powerGate 单向依赖（turn.ts 不 import powerGate；不产生循环导入）');
  check(/starStartBatch\(state, uid, recipeId, mode\)/.test(powerGateSrc)
    && /computeColonyPower\(colony, \{[\s\S]*?starIndustry: probe\.state\.starIndustry/.test(powerGateSrc)
    && /projectColonyEnergy\(prevEnergy, power\.net\)/.test(powerGateSrc)
    && /resolveBlackout\([\s\S]*?\)\.blackout/.test(powerGateSrc)
    && /hasBlackoutImmunity\(colony\)/.test(powerGateSrc)
    && /getPermaBonusValue\(permaBonuses, 'blackoutGuardTurns'\)/.test(powerGateSrc),
  'powerGate 只组合阶段 2 的 starStartBatch + computeColonyPower + projectColonyEnergy + resolveBlackout（无第二份公式）');

  const panelSrc = readSrc('src/components/colony/ColonyPanel.tsx');
  check(/import type \{[^}]*\bStarIndustryState\b[^}]*\} from '@\/types\/starTech';/.test(panelSrc)
    && /interface ColonyPanelProps \{[\s\S]*?starIndustry:\s*StarIndustryState;/.test(panelSrc)
    && /const \{[^}]*starIndustry[^}]*\} = props;/.test(panelSrc),
  'ColonyPanel：required prop starIndustry: StarIndustryState，并从 props 解构');
  check((panelSrc.match(/computeColony(?:Power|Economy)\(colony, \{[^}]*starIndustry[^}]*\}\)/g) || []).length === 3,
    'ColonyPanel 330/390/508 三处 computeColonyPower/ Economy opts 全部传 starIndustry');
  const screenSrc = readSrc('src/components/GameScreen.tsx');
  check(/<ColonyPanel[\s\S]{0,2000}?starIndustry=\{gameState\.starIndustry\}/.test(screenSrc),
    'GameScreen 渲染 ColonyPanel 时传 starIndustry={gameState.starIndustry}');
  check(/computeColonyEconomy\(ship\.colony, \{[^}]*starIndustry:\s*gameState\.starIndustry[^}]*\}\)/.test(screenSrc),
    'GameScreen 总览 1139 的 computeColonyEconomy opts 传 starIndustry: gameState.starIndustry');

  // ==========================================================================
  // 阶段 4A（M4 数据面接入）：星工实物接入研究 / 建筑 / 领袖 / 造舰 / 补舰
  // ==========================================================================
  const crypto = require('node:crypto');
  const ACTIONS = await import('@/lib/colony/colonyActions');
  const COSTS = await import('@/lib/colony/costs');
  const REPL = await import('@/lib/battle/replenish');

  console.log('\n[20] 阶段4A · 数据合并（65 科技 / 54 建筑）与旧数据不变');
  check(TECHS.ALL_TECHS.length === 65, 'ALL_TECHS = 65（旧 46 + 星工 19）', String(TECHS.ALL_TECHS.length));
  check(BD.FULL_BUILDINGS.length === 54, 'FULL_BUILDINGS = 54（旧 44 + 星工 10）', String(BD.FULL_BUILDINGS.length));
  check(eq(TECHS.ALL_TECHS.slice(0, 46).map((t) => t.id), Array.from({ length: 46 }, (_, i) => 'T' + (i + 1))), 'ALL_TECHS 前 46 项仍为 T1–T46（顺序不变）');
  check(eq(BD.FULL_BUILDINGS.slice(0, 44).map((b) => b.id), Array.from({ length: 44 }, (_, i) => 'B' + (i + 1))), 'FULL_BUILDINGS 前 44 项仍为 B1–B44（顺序不变）');
  const oldTechFingerprint = crypto.createHash('sha256').update(JSON.stringify(TECHS.ALL_TECHS.slice(0, 46))).digest('hex');
  const oldBuildFingerprint = crypto.createHash('sha256').update(JSON.stringify(BD.FULL_BUILDINGS.slice(0, 44))).digest('hex');
  check(oldTechFingerprint === '25a7a447b727efac16c863745d8d874e34aeba3f8e8f35179c392cfc265d81e5',
    '旧 46 条科技整数组指纹不变（描述/科研点/回合/前置/星产成本/顺序一字未改）', oldTechFingerprint);
  check(oldBuildFingerprint === 'be1383e9bd89dc037f730a4c913af4cca0a6a6ad7444f0a72ae56ab95ff5c110',
    '旧 44 条建筑整数组指纹不变（造价/工期/人口/电力/描述/顺序一字未改）', oldBuildFingerprint);
  check(TECHS.getTechById('T1').costRP === 300 && TECHS.getTechById('T1').researchTurns === 2
    && TECHS.getTechById('T1').costStarItems === undefined && TECHS.getTechById('T1').starPhase === undefined,
  '旧 T1 数值不变，且不带 costStarItems / starPhase');
  check(TECHS.getTechById('T37').costRP === 1200 && eq(TECHS.getTechById('T37').costGoods, { frost_crystal: 15 })
    && TECHS.getTechById('T37').costStarItems === undefined,
  '旧星产科技 T37 的科研点/星产成本不变、不带 costStarItems');
  check(BD.getBuildingDef('B39').costGold === 50000 && eq(BD.getBuildingDef('B39').costGoods, { salt_core: 12 })
    && BD.getBuildingDef('B39').costStarItems === undefined && BD.getBuildingDef('B39').maxCount === 1
    && BD.getBuildingDef('B39').powerConsumption === 8,
  '旧星产建筑 B39 的造价/星产/上限/耗电不变、不带 costStarItems');
  let s4BadAdapt = [];
  for (const t of ST.STAR_TECHS) {
    const a = TECHS.getTechById(t.id);
    const ok = !!a && a.name === t.name && a.description === t.description
      && a.costRP === t.rp && a.researchTurns === t.turns
      && eq(a.prerequisites, t.prerequisites) && a.unlocksBuilding === t.unlocksBuilding
      && eq(a.costStarItems, t.costStarItems) && a.starPhase === t.phase
      && a.costGoods === undefined && a.minResearchedCount === undefined && a.leaderCapBonus === undefined;
    if (!ok) s4BadAdapt.push(t.id);
  }
  check(s4BadAdapt.length === 0, '19 条星工科技适配：costRP=rp / researchTurns=turns / prerequisites / unlocksBuilding / costStarItems / starPhase=phase（不是直接 spread）', s4BadAdapt.join(','));
  check(TECHS.getTechById('T47').costRP === 3600 && TECHS.getTechById('T47').researchTurns === 4
    && TECHS.getTechById('T47').starPhase === '材料基座' && TECHS.getTechById('T47').unlocksBuilding === 'B45'
    && eq(TECHS.getTechById('T47').costStarItems, {}),
  'T47 适配值：3600 RP / 4 回合 / 材料基座 / B45 / 空样件成本');
  check(TECHS.getTechById('T65').costRP === 12000 && TECHS.getTechById('T65').researchTurns === 8
    && TECHS.getTechById('T65').starPhase === '尖端攻关' && eq(TECHS.getTechById('T65').costStarItems, { SP09: 1 }),
  'T65 适配值：12000 RP / 8 回合 / 尖端攻关 / SP09×1');
  const s4AvailNone = TECHS.getAvailableTechs([]).map((t) => t.id);
  check(!s4AvailNone.some((id) => /^T(4[7-9]|5\d|6[0-5])$/.test(id)), 'getAvailableTechs([]) 不含任何星工科技（前置未满足）');
  const s4Avail1 = TECHS.getAvailableTechs(['T18']).map((t) => t.id);
  check(s4Avail1.includes('T47') && !s4Avail1.includes('T48'), 'getAvailableTechs：T18 单独齐 → T47 出现；T48 仍被 T47/T21 前置挡住');
  const s4Avail2 = TECHS.getAvailableTechs(['T18', 'T47', 'T21']).map((t) => t.id);
  check(s4Avail2.includes('T48') && s4Avail2.includes('T50') && !s4Avail2.includes('T49'),
    'getAvailableTechs：T47+T21 齐 → T48 与一阶中心建设 T50–T57 均出现；T49 仍缺 T48');
  check(['T50','T51','T52','T53','T54','T55','T56','T57'].every((id) => {
    const t = TECHS.getTechById(id);
    return t.prerequisites.length === 1 && t.prerequisites[0] === 'T47';
  }), '一阶制品科技 T50–T57 只前置 T47，不被二阶科技 T49 反卡');
  const s4Avail3 = TECHS.getAvailableTechs(['T47', 'T48']).map((t) => t.id);
  check(s4Avail3.includes('T49') && s4Avail3.includes('T50'),
    'getAvailableTechs：T47+T48 齐 → T49 二阶集成总则与一阶中心建设科技都可用');
  const s4Buildable1 = BD.getBuildableBuildings(['T47']).map((b) => b.id);
  check(s4Buildable1.includes('B45') && !s4Buildable1.includes('B46') && !s4Buildable1.includes('B54'), 'getBuildableBuildings([T47]) 只含 B45，不含 B46/B54');
  const s4BuildableAll = BD.getBuildableBuildings(allStarTechIds).map((b) => b.id);
  check(buildingIds.every((id) => s4BuildableAll.includes(id)), 'getBuildableBuildings(allStarTechIds) 能找到 B45–B54 全部 10 座');
  check(ST.STAR_BUILDINGS.every((b) => BD.getBuildingDef(b.id) === b), 'getBuildingDef(B45–B54) 与 STAR_BUILDINGS 引用相等（同一份定义，不复制）');

  // --------------------------------------------------------------------------
  console.log('\n[21] 阶段4A · 科技研究：样件开始扣、失败不扣、完成不再扣');
  const s4Ind = (patch = {}) => {
    const base = S.createInitialStarIndustryState();
    return {
      ...base,
      ...patch,
      materials: { ...base.materials, ...(patch.materials || {}) },
      products: { ...base.products, ...(patch.products || {}) },
      lines: patch.lines || base.lines,
      codex: patch.codex || base.codex,
      productPrices: patch.productPrices || base.productPrices,
    };
  };
  const s4AllProducts = (n = 999) => Object.fromEntries(productIds.map((id) => [id, n]));
  const s4AllMaterials = (n = 999) => Object.fromEntries(materialIds.map((id) => [id, n]));
  const s4RichIndustry = (products = {}) => s4Ind({ materials: s4AllMaterials(), products: { ...s4AllProducts(), ...products } });
  const s4CostGame = (opts = {}) => {
    const g = makeGame({
      researched: opts.researched || [...allStarTechIds],
      buildings: opts.buildings || [],
      colonyExtra: opts.colonyExtra || {},
      industry: opts.industry || s4RichIndustry(),
      goods: opts.goods || {},
      materials: opts.materials || {},
    });
    const ship = g.ships[0];
    return {
      ...g,
      ships: [{
        ...ship,
        gold: opts.gold !== undefined ? opts.gold : 10000000,
        alloy: opts.alloy !== undefined ? opts.alloy : 1000000,
        stardust: opts.stardust !== undefined ? opts.stardust : 1000,
        materials: {
          silicon: 99999, quantum: 99999, dark_matter: 99999, carbon: 99999, gold_ore: 99999, oil: 99999,
          ...(opts.materials || {}),
        },
      }, ...g.ships.slice(1)],
      mining: { ...g.mining, goods: { ...g.mining.goods, ...(opts.goods || {}) } },
    };
  };
  const s4ResearchGame = (opts = {}) => {
    const g = s4CostGame({
      researched: opts.researched || ['T18', 'T21'],
      industry: opts.industry || s4Ind(),
      goods: opts.goods || {},
    });
    return {
      ...g,
      ships: [{
        ...g.ships[0],
        colony: {
          ...g.ships[0].colony,
          techState: {
            ...g.ships[0].colony.techState,
            researchPoints: opts.rp !== undefined ? opts.rp : 100000,
            currentResearch: opts.currentResearch !== undefined ? opts.currentResearch : null,
            currentProgress: opts.currentProgress !== undefined ? opts.currentProgress : 0,
            repeatableLevels: opts.repeatableLevels || {},
          },
        },
      }, ...g.ships.slice(1)],
    };
  };

  const rOld = s4ResearchGame();
  const rOldBefore = J(rOld);
  const rOldApplied = ACTIONS.applyStartResearch(rOld, 'T1');
  check(rOldApplied.result.success
    && rOldApplied.state.ships[0].colony.techState.researchPoints === 100000 - 300
    && rOldApplied.state.ships[0].colony.techState.currentResearch === 'T1'
    && rOldApplied.state.starIndustry === rOld.starIndustry
    && rOldApplied.state.mining === rOld.mining,
  '旧科技 T1：扣 300 科研点 / 开始研究；无 costStarItems 时 starIndustry 与 mining 原引用不变');
  check(J(rOld) === rOldBefore, 'applyStartResearch(T1) 不改入参');
  const rPoor = s4ResearchGame({ rp: 100 });
  const rPoorApplied = ACTIONS.applyStartResearch(rPoor, 'T48');
  check(!rPoorApplied.result.success && /科研点数不足/.test(rPoorApplied.result.message)
    && rPoorApplied.state === rPoor,
  '科研点不足的旧检查仍先于星工检查：拒绝原样返回，不扣星工样件');
  const r48Missing = s4ResearchGame({
    industry: s4Ind({ materials: { M01: 2, M10: 4 } }),
    goods: { frost_crystal: 5 },
  });
  const r48MissingBefore = J(r48Missing);
  const r48MissingApplied = ACTIONS.applyStartResearch(r48Missing, 'T48');
  check(!r48MissingApplied.result.success && r48MissingApplied.state === r48Missing
    && r48MissingApplied.result.message === INV.firstMissingStarItems(r48Missing.starIndustry, { M01: 2, M15: 1 })
    && /星工库存不足/.test(r48MissingApplied.result.message)
    && r48MissingApplied.result.message.includes('暗量子凝露（一阶星工特材）')
    && !r48MissingApplied.result.message.includes('M15'),
  'T48 缺 M15 → 拒绝（中文原因来自 firstMissingStarItems：物品名+现有/需要）', r48MissingApplied.result.message);
  check(J(r48Missing) === r48MissingBefore
    && r48Missing.ships[0].colony.techState.researchPoints === 100000
    && r48Missing.ships[0].colony.techState.currentResearch === null
    && r48Missing.starIndustry.materials.M01 === 2 && r48Missing.starIndustry.materials.M15 === undefined
    && eq(r48Missing.mining.goods.frost_crystal, 5),
  'T48 缺样件：科研点 / 星产 / 已有的 M01 全部不扣，currentResearch 不变（失败零改动）');
  const r48Base = s4ResearchGame({
    industry: s4Ind({ materials: { M01: 2, M15: 1, M10: 4 } }),
    goods: { frost_crystal: 5 },
  });
  const r48Applied = ACTIONS.applyStartResearch(r48Base, 'T48');
  const r48Tech = r48Applied.state.ships[0].colony.techState;
  check(r48Applied.result.success && r48Tech.researchPoints === 100000 - 6000
    && r48Tech.currentResearch === 'T48' && r48Tech.currentProgress === 0,
  'T48 足样件：开始研究成功，扣 6000 科研点且 currentResearch=T48');
  check(r48Applied.state.starIndustry.materials.M01 === 0 && r48Applied.state.starIndustry.materials.M15 === 0
    && r48Applied.state.starIndustry.materials.M10 === 4
    && hasOwn(r48Applied.state.starIndustry.materials, 'M01') && hasOwn(r48Applied.state.starIndustry.materials, 'M15'),
  'T48 足样件：一次性扣 M01×2、M15×1（其余 M10 不动；扣到 0 保留键，不为负）');
  check(r48Base.starIndustry.materials.M01 === 2 && r48Base.starIndustry.materials.M15 === 1
    && r48Applied.state.ships[0].materials === r48Base.ships[0].materials
    && eq(r48Applied.state.mining, r48Base.mining),
  'T48 成功不改入参（原库存仍 2/1）；无星产成本的科技 mining / 原料引用不变');
  const r48Again = ACTIONS.applyStartResearch(r48Applied.state, 'T48');
  check(!r48Again.result.success && /已经在研究/.test(r48Again.result.message) && r48Again.state === r48Applied.state,
  'T48 已开始研究：再次开始被拒，不重复扣科研点/样件');
  const r48Done = clone(r48Applied.state);
  r48Done.ships[0].colony.techState.currentProgress = 5;
  const r48DoneStar = J(r48Done.starIndustry);
  CT.processColonyTurn(r48Done.ships[0], r48Done.turn + 1, r48Done.starIndustry);
  check(r48Done.ships[0].colony.techState.researched.includes('T48')
    && r48Done.ships[0].colony.techState.currentResearch === null
    && J(r48Done.starIndustry) === r48DoneStar,
  'T48 研究完成回合：T48 进入 researched；不再次扣星工样件（完成不扣）');
  const r47Base = s4ResearchGame({ researched: ['T18'], industry: s4Ind(), rp: 4000 });
  const r47Applied = ACTIONS.applyStartResearch(r47Base, 'T47');
  check(r47Applied.result.success && r47Applied.state.ships[0].colony.techState.researchPoints === 400
    && r47Applied.state.ships[0].colony.techState.currentResearch === 'T47'
    && eq(r47Applied.state.starIndustry.materials, {}) && eq(r47Applied.state.starIndustry.products, {}),
  'T47 的 costStarItems 为 {}：空星工库存也能开始研究，扣 3600 科研点、星工库存无变化');
  const r37Base = s4ResearchGame({ researched: [], goods: { frost_crystal: 15 }, industry: s4Ind(), rp: 2000 });
  const r37Applied = ACTIONS.applyStartResearch(r37Base, 'T37');
  check(r37Applied.result.success && r37Applied.state.ships[0].colony.techState.researchPoints === 800
    && r37Applied.state.mining.goods.frost_crystal === 0
    && r37Applied.state.starIndustry === r37Base.starIndustry,
  '旧星产科技 T37：照旧扣 1200 科研点 + 15 寒晶；starIndustry 原引用不变（不受样件逻辑影响）');
  const r37GoodsPoor = s4ResearchGame({ researched: [], goods: {}, industry: s4Ind(), rp: 2000 });
  const r37Miss = ACTIONS.applyStartResearch(r37GoodsPoor, 'T37');
  check(!r37Miss.result.success && /资源不足/.test(r37Miss.result.message) && r37Miss.state === r37GoodsPoor
    && r37GoodsPoor.ships[0].colony.techState.researchPoints === 2000,
  '旧星产不足检查保留：T37 拒绝且科研点不扣（先星产后星工的顺序不变）');
  const rpBase = s4ResearchGame({ researched: [], industry: s4Ind(), rp: 100000 });
  const rpApplied = ACTIONS.applyStartResearch(rpBase, 'RP_FOOD');
  check(rpApplied.result.success && rpApplied.state.ships[0].colony.techState.researchPoints === 100000 - 2400
    && rpApplied.state.starIndustry === rpBase.starIndustry
    && rpApplied.state.ships[0].colony.techState.currentResearch === 'RP_FOOD',
  '循环科技 RP_FOOD 不受影响：可开始、扣 2400 科研点、starIndustry 原引用不变（无可选样件字段）');
  const rActionsSrc = readSrc('src/lib/colony/colonyActions.ts');
  const iRCurrent = rActionsSrc.indexOf("if (s.colony.techState.currentResearch)");
  const iRRp = rActionsSrc.indexOf('s.colony.techState.researchPoints < cost');
  const iRGoods = rActionsSrc.indexOf('firstMissingGoods(prev.mining.goods, tech?.costGoods)');
  const iRStar = rActionsSrc.indexOf('firstMissingStarItems(prev.starIndustry, tech?.costStarItems ?? {})');
  const iRStarDeduct = rActionsSrc.indexOf('deductStarItems(prev.starIndustry, tech.costStarItems)');
  check(iRCurrent >= 0 && iRCurrent < iRRp && iRRp < iRGoods && iRGoods < iRStar && iRStar < iRStarDeduct,
    '研究校验顺序：重复/currentResearch → 科研点 → 星产 → 星工样件 → 扣减（成功路径才扣）');
  check(/applyStartResearch\(prev, techId\)/.test(readSrc('src/hooks/colony/useColonyResearch.ts')),
    'useColonyResearch.startResearch 委托 applyStartResearch（hook 不另写扣费）');
  check(!/costStarItems|deductStarItems/.test(readSrc('src/lib/colony/colonyTurn.ts')),
    'colonyTurn 研究完成路径不引用星工样件（完成不再扣）');

  // --------------------------------------------------------------------------
  console.log('\n[22] 阶段4A · 建筑成本 / 上限 / 扣费 / 取消 / 拆除 / 在制守卫');
  const s4BaseColony = () => ({ ...makeGame().ships[0].colony, planetType: 'ocean' });
  const s4ModColony = () => ({
    ...s4BaseColony(),
    leaders: [{ id: 'L18', level: 3, name: '盖亚·行星之心' }],
    buildings: [makeOldBuilding('B39', 's4-b39-mod', { assignedPop: 2 })],
  });
  const s4B45Def = BD.getBuildingDef('B45');
  const s4B46Def = BD.getBuildingDef('B46');
  const s4B47Def = BD.getBuildingDef('B47');
  check(s4B45Def.maxCount === 3 && s4B46Def.maxCount === 2 && s4B47Def.maxCount === 1,
    '上限自数据生效：B45=3 / B46=2 / B47=1');
  check(s4B45Def.minPop === 4 && s4B45Def.maxPop === 4
    && s4B46Def.minPop === 6 && s4B46Def.maxPop === 6
    && s4B47Def.minPop === 6 && s4B47Def.maxPop === 6
    && ST.STAR_BUILDINGS.every((b) => b.minPop === b.maxPop),
  '固定人员自数据生效：B45=4 / B46=6 / B47=6，10 座建筑全部 minPop=maxPop');

  const s4MultOcean = COSTS.getBuildingCostMult('B47', s4BaseColony());
  const s4MultDisc = COSTS.getBuildingCostMult('B47', s4ModColony());
  check(Math.abs(s4MultOcean - 1.2) < 1e-9 && Math.abs(s4MultDisc - 0.756) < 1e-9,
    '折扣倍率夹具：海洋 1.2；海洋×L18 Lv3(-30%)×B39(-10%) = 0.756', `${s4MultOcean} / ${s4MultDisc}`);
  const s4P45 = COSTS.getBuildingCostProfile(s4B45Def, s4BaseColony());
  check(s4P45.gold === 96000 && s4P45.alloy === 360
    && eq(s4P45.materials, { silicon: 144, quantum: 24 })
    && eq(s4P45.starItems, {}) && s4P45.turns === 5,
  'B45 成本 profile：金币/合金/原料按海洋 1.2 倍；starItems={}；工期仍是基础 5', J({ gold: s4P45.gold, alloy: s4P45.alloy, mats: s4P45.materials, turns: s4P45.turns }));
  const s4P47Base = COSTS.getBuildingCostProfile(s4B47Def, s4BaseColony());
  const s4P47Disc = COSTS.getBuildingCostProfile(s4B47Def, s4ModColony());
  check(s4P47Base.gold === Math.ceil(220000 * 1.2) && s4P47Base.alloy === Math.ceil(650 * 1.2)
    && eq(s4P47Base.starItems, { M08: 4, M07: 2, M13: 2 }),
  'B47 基础 profile：金币 264000 / 合金 780 / starItems=M08×4+M07×2+M13×2');
  check(s4P47Disc.gold === Math.ceil(220000 * 0.756) && s4P47Disc.alloy === Math.ceil(650 * 0.756)
    && s4P47Disc.gold < s4P47Base.gold && s4P47Disc.alloy < s4P47Base.alloy
    && eq(s4P47Disc.starItems, s4P47Base.starItems) && eq(s4P47Disc.starItems, { M08: 4, M07: 2, M13: 2 }),
  'B47 折后 profile：金币 166320 / 合金 492（旧规则生效），starItems 仍固定 M08×4+M07×2+M13×2（不吃领袖/星球/B39 折扣）',
  J({ gold: s4P47Disc.gold, alloy: s4P47Disc.alloy, starItems: s4P47Disc.starItems }));
  const s4P45Copy = COSTS.getBuildingCostProfile(s4B45Def, s4BaseColony());
  s4P45Copy.starItems.M01 = 123;
  const s4P47Copy = COSTS.getBuildingCostProfile(s4B47Def, s4BaseColony());
  s4P47Copy.starItems.M08 = 999;
  check(s4B45Def.costStarItems === undefined && s4B47Def.costStarItems.M08 === 4 && s4B47Def.costStarItems.M07 === 2 && s4B47Def.costStarItems.M13 === 2,
    'cost profile 的 starItems 是拷贝：改返回值不会改 BuildingDef 数据');
  const s4Refund45 = COSTS.getBuildingRefundProfile(s4B45Def, s4BaseColony());
  check(eq(s4Refund45.starItems, {}) && s4Refund45.gold === Math.floor(s4P45.gold * 0.4)
    && s4Refund45.alloy === Math.floor(s4P45.alloy * 0.7),
  'getBuildingRefundProfile 输出含 starItems（旧建筑 = {}），旧金币/合金比例不变');

  // B46 缺星工（有 M01×3 / M07×2，缺 M01×1）：金币/合金/原料/实例均不动
  const s4B46Miss = s4CostGame({ industry: s4Ind({ materials: { M01: 3, M07: 2 } }) });
  const s4B46MissBefore = J(s4B46Miss);
  const s4B46MissApplied = ACTIONS.applyBuildColonyBuilding(s4B46Miss, 'B46');
  check(!s4B46MissApplied.result.success && s4B46MissApplied.state === s4B46Miss
    && /星工库存不足/.test(s4B46MissApplied.result.message)
    && s4B46MissApplied.result.message.includes(INV.getStarRecipeName('M01'))
    && s4B46MissApplied.result.message.includes(INV.getStarItemTierLabel('M01'))
    && !s4B46MissApplied.result.message.includes('M01')
    && /现有 3，需要 4/.test(s4B46MissApplied.result.message),
  'B46 缺 M01×1 → 拒绝，中文原因含物品名 / 现有 3 / 需要 4', s4B46MissApplied.result.message);
  check(J(s4B46Miss) === s4B46MissBefore && s4B46Miss.ships[0].colony.buildings.length === 0
    && s4B46Miss.ships[0].gold === 10000000 && s4B46Miss.starIndustry.materials.M01 === 3,
  'B46 缺星工：不扣金币/合金/原料、不生成实例、原状态零改动');

  // B47 缺星工但星产足够：星产也不能先扣
  const s4B47Miss = s4CostGame({ goods: { lumen_algae: 50 }, industry: s4Ind({ materials: { M08: 4, M07: 2, M13: 1 } }) });
  const s4B47MissBefore = J(s4B47Miss);
  const s4B47MissApplied = ACTIONS.applyBuildColonyBuilding(s4B47Miss, 'B47');
  check(!s4B47MissApplied.result.success && s4B47MissApplied.state === s4B47Miss
    && s4B47MissApplied.result.message.includes(INV.getStarRecipeName('M13'))
    && s4B47MissApplied.result.message.includes(INV.getStarItemTierLabel('M13'))
    && !s4B47MissApplied.result.message.includes('M13')
    && s4B47Miss.mining.goods.lumen_algae === 50 && s4B47Miss.starIndustry.materials.M08 === 4
    && J(s4B47Miss) === s4B47MissBefore,
  'B47 缺一阶 M13×1（星产 lumen_algae 50 足够）→ 拒绝；金币/星产/已有星工 M08/M07 全部不扣');

  // B46 成功（旧成本 + 星工）
  const s4B46Base = s4CostGame({ industry: s4Ind({ materials: { M01: 10, M07: 5 } }) });
  const s4B46Profile = COSTS.getBuildingCostProfile(s4B46Def, s4B46Base.ships[0].colony);
  const s4B46Applied = ACTIONS.applyBuildColonyBuilding(s4B46Base, 'B46');
  const s4B46State = s4B46Applied.state;
  const s4B46Inst = s4B46State.ships[0].colony.buildings.filter((b) => b.defId === 'B46');
  check(s4B46Applied.result.success
    && s4B46State.starIndustry.materials.M01 === 6 && s4B46State.starIndustry.materials.M07 === 3
    && s4B46Base.starIndustry.materials.M01 === 10 && s4B46Base.starIndustry.materials.M07 === 5,
  'B46 建造成功：星工 M01 10→6 / M07 5→3（各扣 4 / 2），入参不变');
  check(s4B46State.ships[0].gold === s4B46Base.ships[0].gold - s4B46Profile.gold
    && s4B46State.ships[0].alloy === s4B46Base.ships[0].alloy - s4B46Profile.alloy
    && s4B46State.ships[0].materials.quantum === s4B46Base.ships[0].materials.quantum - s4B46Profile.materials.quantum
    && s4B46State.ships[0].materials.dark_matter === s4B46Base.ships[0].materials.dark_matter - s4B46Profile.materials.dark_matter,
  'B46 成功：金币/合金/原料按 cost profile 扣（海洋 1.2 倍）');
  check(s4B46Inst.length === 1 && s4B46Inst[0].active === false && s4B46Inst[0].buildProgress === 0
    && s4B46Inst[0].assignedPop === 0 && typeof s4B46Inst[0].uid === 'string' && s4B46Inst[0].uid.length > 0,
  'B46 成功生成 1 个未建成实例（active=false / buildProgress=0 / assignedPop=0，带 uid）');

  // B47 成功（折扣 + 星产 + 星工）
  const s4B47Base = s4CostGame({
    goods: { lumen_algae: 50 },
    industry: s4Ind({ materials: { M08: 10, M07: 5, M13: 5 } }),
    colonyExtra: { planetType: 'ocean', leaders: [{ id: 'L18', level: 3, name: '盖亚·行星之心' }] },
    buildings: [makeOldBuilding('B39', 's4-b39', { assignedPop: 2 })],
  });
  const s4B47Profile = COSTS.getBuildingCostProfile(s4B47Def, s4B47Base.ships[0].colony);
  const s4B47Applied = ACTIONS.applyBuildColonyBuilding(s4B47Base, 'B47');
  check(s4B47Applied.result.success
    && eq(s4B47Applied.state.starIndustry.materials, { M08: 6, M07: 3, M13: 3 })
    && s4B47Applied.state.ships[0].gold === s4B47Base.ships[0].gold - s4B47Profile.gold
    && s4B47Applied.state.ships[0].alloy === s4B47Base.ships[0].alloy - s4B47Profile.alloy
    && s4B47Applied.state.mining.goods.lumen_algae === 50 - 8,
  'B47 成功：星工固定扣 M08×4/M07×2/M13×2（折扣不缩水）；金币/合金按 0.756 扣；星产扣 8');
  check(s4B47Base.starIndustry.materials.M08 === 10 && s4B47Base.mining.goods.lumen_algae === 50,
    'B47 建造成功不改入参（星工 10 与星产 50 原样）');

  // 上限：B45 最多 3 / B46 最多 2 / B47 最多 1（按实例数量，含在建）
  const s4AllGoods = { lumen_algae: 999, frost_crystal: 999, magnet_stone: 999, sand_crystal: 999, vita_essence: 999, salt_core: 999, tide_marrow: 999, ruin_core: 999 };
  const s4MaxRun = (defId, max) => {
    let st = s4CostGame({ industry: s4RichIndustry(), goods: s4AllGoods });
    let okCount = 0;
    for (let i = 0; i < max; i++) {
      const r = ACTIONS.applyBuildColonyBuilding(st, defId);
      if (!r.result.success) return { okCount, failAt: i, st };
      okCount++;
      st = r.state;
    }
    const over = ACTIONS.applyBuildColonyBuilding(st, defId);
    return { okCount, st, over };
  };
  const s4Max45 = s4MaxRun('B45', 3);
  check(s4Max45.okCount === 3 && s4Max45.st.ships[0].colony.buildings.filter((b) => b.defId === 'B45').length === 3
    && s4Max45.over && !s4Max45.over.result.success && /上限\(3\)/.test(s4Max45.over.result.message)
    && s4Max45.over.state === s4Max45.st,
  'B45 上限 3：第三次成功后第四次被拒，原因含 上限(3)，原状态不变');
  const s4Max46 = s4MaxRun('B46', 2);
  check(s4Max46.okCount === 2 && s4Max46.st.ships[0].colony.buildings.filter((b) => b.defId === 'B46').length === 2
    && s4Max46.over && !s4Max46.over.result.success && /上限\(2\)/.test(s4Max46.over.result.message)
    && s4Max46.over.state === s4Max46.st,
  'B46 上限 2：两次成功后第三次被拒，原因含 上限(2)');
  const s4Max47 = s4MaxRun('B47', 1);
  check(s4Max47.okCount === 1 && s4Max47.st.ships[0].colony.buildings.filter((b) => b.defId === 'B47').length === 1
    && s4Max47.over && !s4Max47.over.result.success && /上限\(1\)/.test(s4Max47.over.result.message)
    && s4Max47.over.state === s4Max47.st,
  'B47 上限 1：建成第一座后第二座被拒，原因含 上限(1)');

  // 取消建造：星工全额退、旧资源按比例退、星产不退
  const s4C46Base = s4CostGame({ industry: s4Ind({ materials: { M01: 10, M07: 5 } }) });
  const s4C46Paid = COSTS.getBuildingCostProfile(s4B46Def, s4C46Base.ships[0].colony);
  const s4C46Built = ACTIONS.applyBuildColonyBuilding(s4C46Base, 'B46').state;
  const s4C46Uid = s4C46Built.ships[0].colony.buildings.find((b) => b.defId === 'B46').uid;
  const s4C46Profile = COSTS.getBuildingRefundProfile(s4B46Def, s4C46Built.ships[0].colony);
  const s4C46Cancelled = ACTIONS.applyCancelBuilding(s4C46Built, s4C46Uid).state;
  check(s4C46Cancelled.ships[0].colony.buildings.length === 0
    && s4C46Cancelled.starIndustry.materials.M01 === 10 && s4C46Cancelled.starIndustry.materials.M07 === 5,
  'B46 取消建造：星工 M01/M07 全额退回 10/5（8 与 4 全部退回）');
  check(s4C46Profile.gold === Math.floor(s4C46Paid.gold * 0.4)
    && s4C46Profile.alloy === Math.floor(s4C46Paid.alloy * 0.7)
    && s4C46Profile.materials.quantum === Math.floor(s4C46Paid.materials.quantum * 0.7)
    && s4C46Profile.materials.dark_matter === Math.floor(s4C46Paid.materials.dark_matter * 0.7)
    && s4C46Cancelled.ships[0].gold === s4C46Built.ships[0].gold + s4C46Profile.gold
    && s4C46Cancelled.ships[0].alloy === s4C46Built.ships[0].alloy + s4C46Profile.alloy
    && s4C46Cancelled.ships[0].materials.quantum === s4C46Built.ships[0].materials.quantum + s4C46Profile.materials.quantum
    && s4C46Cancelled.ships[0].materials.dark_matter === s4C46Built.ships[0].materials.dark_matter + s4C46Profile.materials.dark_matter,
  'B46 取消：金币×0.4（floor）、合金/原料×0.7（floor）按实付退，写回金币/合金/原料');
  const s4C47Base = s4CostGame({ goods: { lumen_algae: 50 }, industry: s4Ind({ materials: { M08: 10, M07: 5, M13: 5 } }) });
  const s4C47Built = ACTIONS.applyBuildColonyBuilding(s4C47Base, 'B47').state;
  const s4C47Uid = s4C47Built.ships[0].colony.buildings.find((b) => b.defId === 'B47').uid;
  const s4C47Cancelled = ACTIONS.applyCancelBuilding(s4C47Built, s4C47Uid).state;
  check(s4C47Cancelled.starIndustry.materials.M08 === 10 && s4C47Cancelled.starIndustry.materials.M07 === 5 && s4C47Cancelled.starIndustry.materials.M13 === 5
    && s4C47Cancelled.ships[0].colony.buildings.length === 0
    && s4C47Cancelled.mining.goods.lumen_algae === s4C47Built.mining.goods.lumen_algae,
  'B47 取消：星工全额回 10/5；星产不退（42 保持），实例移除');
  const s4C46Again = ACTIONS.applyCancelBuilding(s4C46Cancelled, s4C46Uid).state;
  check(s4C46Again.starIndustry.materials.M01 === 10 && s4C46Again.starIndustry.materials.M07 === 5
    && s4C46Again.ships[0].gold === s4C46Cancelled.ships[0].gold
    && s4C46Again.ships[0].alloy === s4C46Cancelled.ships[0].alloy,
  '重复取消同一 uid：不再返还星工/金币/合金（只退一次）');

  // 拆除：在制批次守卫、等待/停机允许并清理产线条目、全额退星工、旧比例/人口释放不变
  const s4DUid = s4C47Uid;
  const s4DBuilt = withBuilding(s4C47Built, s4DUid, { active: true, assignedPop: 6, buildProgress: 7 });
  const s4DGuard = withLine(s4DBuilt, s4DUid, {
    recipeId: 'SP01', mode: 'single', batch: { recipeId: 'SP01', progress: 0, turns: 3 },
  });
  const s4DGuardBefore = J(s4DGuard);
  const s4DGuardApplied = ACTIONS.applyDemolishBuilding(s4DGuard, s4DUid);
  check(!s4DGuardApplied.result.success && s4DGuardApplied.state === s4DGuard
    && /在制批次/.test(s4DGuardApplied.result.message) && /停机/.test(s4DGuardApplied.result.message),
  '拆除守卫：uid 产线 batch 非 null → 拒绝并给中文原因（先停机等本批完成）', s4DGuardApplied.result.message);
  check(J(s4DGuard) === s4DGuardBefore && s4DGuard.ships[0].colony.buildings.some((b) => b.uid === s4DUid)
    && s4DGuard.starIndustry.materials.M08 === 6 && s4DGuard.starIndustry.materials.M07 === 3 && s4DGuard.starIndustry.materials.M13 === 3
    && s4DGuard.starIndustry.lines[s4DUid].batch !== null,
  '在制拆除被拒：建筑/星工库存 6/3/3/产线 batch 均不改状态');
  const s4DRefund = COSTS.getBuildingRefundProfile(s4B47Def, s4DBuilt.ships[0].colony);
  const s4DWaitLine = withLine(s4DBuilt, s4DUid, { recipeId: 'SP01', mode: 'continuous', batch: null });
  const s4DWait = ACTIONS.applyDemolishBuilding(s4DWaitLine, s4DUid);
  check(s4DWait.result.success
    && s4DWait.state.starIndustry.materials.M08 === 10 && s4DWait.state.starIndustry.materials.M07 === 5 && s4DWait.state.starIndustry.materials.M13 === 5
    && !s4DWait.state.ships[0].colony.buildings.some((b) => b.uid === s4DUid)
    && !hasOwn(s4DWait.state.starIndustry.lines, s4DUid),
  '等待（continuous, batch=null）可拆除：星工全额回 10/5，建筑与产线条目都清理');
  check(s4DWait.state.ships[0].gold === s4DBuilt.ships[0].gold + s4DRefund.gold
    && s4DWait.state.ships[0].alloy === s4DBuilt.ships[0].alloy + s4DRefund.alloy
    && s4DWait.state.ships[0].materials.quantum === s4DBuilt.ships[0].materials.quantum + (s4DRefund.materials.quantum ?? 0)
    && s4DWait.state.mining.goods.lumen_algae === s4DBuilt.mining.goods.lumen_algae
    && s4DWait.state.ships[0].colony.population.available === s4DBuilt.ships[0].colony.population.available + 6,
  '拆除返还：金币×0.4 / 合金与原料×0.7 照旧；星产不退；释放 6 入驻人口');
  const s4DStopLine = withLine(s4DBuilt, s4DUid, { recipeId: 'SP01', mode: 'stop', batch: null });
  const s4DStop = ACTIONS.applyDemolishBuilding(s4DStopLine, s4DUid);
  check(s4DStop.result.success && s4DStop.state.starIndustry.materials.M08 === 10
    && !hasOwn(s4DStop.state.starIndustry.lines, s4DUid),
  '停机（stop, batch=null）也可拆除：全额退星工、清理停机 line');
  const s4DAgain = ACTIONS.applyDemolishBuilding(s4DWait.state, s4DUid);
  check(!s4DAgain.result.success && s4DAgain.state === s4DWait.state
    && s4DWait.state.starIndustry.materials.M08 === 10,
  '重复拆除同一 uid：建筑不存在 → 拒绝，不再退料（只退一次）');
  check(/if \(prev\.starIndustry\.lines\[uid\]\?\.batch != null\)[\s\S]{0,260}?return \{ state: prev/.test(rActionsSrc)
    && rActionsSrc.indexOf('prev.starIndustry.lines[uid]?.batch != null') < rActionsSrc.lastIndexOf('const refund = getBuildingRefundProfile(def, s.colony);'),
  '拆除守卫在退料/改状态之前（源码顺序与行为均证明）');
  check(/const missingStar = firstMissingStarItems\(prev\.starIndustry, costProfile\.starItems\);/.test(rActionsSrc)
    && /const starIndustry = Object\.keys\(costProfile\.starItems\)\.length > 0[\s\S]{0,120}?deductStarItems\(prev\.starIndustry, costProfile\.starItems\)/.test(rActionsSrc)
    && rActionsSrc.indexOf('firstMissingStarItems(prev.starIndustry, costProfile.starItems)') < rActionsSrc.indexOf('s.gold -= actualGoldCost'),
  '建造：星工检查在扣金币之前；成功后 deductStarItems(prev.starIndustry, costProfile.starItems) 并写回');
  const bHookSrc = readSrc('src/hooks/colony/useColonyBuildings.ts');
  check(/applyBuildColonyBuilding\(prev, defId\)/.test(bHookSrc) && /applyCancelBuilding\(prev, uid\)\.state/.test(bHookSrc)
    && /applyDemolishBuilding\(prev, uid\)/.test(bHookSrc)
    && !/payGoods|pushGoldLog|getBuildingRefundProfile/.test(bHookSrc),
  'useColonyBuildings 三个动作只委托 lib/colony/colonyActions（hook 不另写扣费/退料）');

  // --------------------------------------------------------------------------
  console.log('\n[23] 阶段4A · 领袖升级（专属一阶/二阶制品，不再收金币/合金/星尘）');
  const s4LeaderState = (leaderId, level, products) => {
    const ld = LEADERS.getLeaderDef(leaderId);
    return s4CostGame({
      industry: s4Ind({ products }),
      colonyExtra: {
        leaders: [{
          id: ld.id, name: ld.name, rarity: ld.rarity, description: ld.description,
          abilityName: ld.abilityName, level,
        }],
      },
      gold: 123456, alloy: 4321, stardust: 777,
    });
  };
  let s4LeaderMapBad = [];
  for (const u of ST.STAR_LEADER_UPGRADES) {
    const c1 = LEADERS.getLeaderUpgradeCost(u.leaderId, 1);
    const c2 = LEADERS.getLeaderUpgradeCost(u.leaderId, 2);
    if (!(eq(c1, u.tier1) && eq(c2, u.tier2) && LEADERS.getLeaderUpgradeCost(u.leaderId, 3) === null)) {
      s4LeaderMapBad.push(u.leaderId);
    }
  }
  check(s4LeaderMapBad.length === 0, '22 位领袖：getLeaderUpgradeCost(id,1)===tier1、getLeaderUpgradeCost(id,2)===tier2、3 级 null（逐位对照数据）', s4LeaderMapBad.join(','));
  check(LEADERS.ALL_LEADERS.length === 22
    && LEADERS.ALL_LEADERS.every((ld) => LEADERS.getLeaderUpgradeCost(ld.id, 1) && LEADERS.getLeaderUpgradeCost(ld.id, 2)),
  'ALL_LEADERS 22 位每位都有 tier1 / tier2 配对（无空成本）');
  const s4L1Start = s4LeaderState('L1', 1, { SP03: 1 });
  const s4L1StartBefore = J(s4L1Start);
  const s4L1Up = ACTIONS.applyUpgradeLeader(s4L1Start, 0);
  check(s4L1Up.result.success && s4L1Up.state.ships[0].colony.leaders[0].level === 2
    && s4L1Up.state.starIndustry.products.SP03 === 0 && (s4L1Up.state.starIndustry.products.SP13 ?? 0) === 0
    && s4L1Up.state.ships[0].gold === 123456 && s4L1Up.state.ships[0].alloy === 4321
    && s4L1Up.state.ships[0].stardust === 777,
  'L1 Lv1→2：只扣专属一阶 SP03×1 并升到 Lv2；金币/合金/星尘原封不动');
  check(J(s4L1Start) === s4L1StartBefore, 'applyUpgradeLeader 成功不改入参');
  const s4L1T2 = s4LeaderState('L1', 2, { SP03: 5, SP13: 1 });
  const s4L1T2Up = ACTIONS.applyUpgradeLeader(s4L1T2, 0);
  check(s4L1T2Up.result.success && s4L1T2Up.state.ships[0].colony.leaders[0].level === 3
    && s4L1T2Up.state.starIndustry.products.SP13 === 0 && s4L1T2Up.state.starIndustry.products.SP03 === 5
    && s4L1T2Up.state.ships[0].gold === 123456 && s4L1T2Up.state.ships[0].alloy === 4321
    && s4L1T2Up.state.ships[0].stardust === 777,
  'L1 Lv2→3：只扣专属二阶 SP13×1；同领袖的一阶 SP03 不被误扣；金币/合金/星尘不动');
  const s4L1NoT1 = s4LeaderState('L1', 1, { SP13: 5 });
  const s4L1NoT1Up = ACTIONS.applyUpgradeLeader(s4L1NoT1, 0);
  check(!s4L1NoT1Up.result.success && s4L1NoT1Up.result.message.includes(INV.getStarRecipeName('SP03'))
    && s4L1NoT1Up.result.message.includes('一阶星工制品') && !s4L1NoT1Up.result.message.includes('SP03')
    && s4L1NoT1Up.state === s4L1NoT1 && s4L1NoT1.starIndustry.products.SP13 === 5
    && s4L1NoT1.ships[0].colony.leaders[0].level === 1,
  'L1 Lv1 只有二阶 SP13×5：缺一阶 SP03 → 拒绝；不升、不扣错档、SP13 原样');
  const s4L1NoT2 = s4LeaderState('L1', 2, { SP03: 5 });
  const s4L1NoT2Up = ACTIONS.applyUpgradeLeader(s4L1NoT2, 0);
  check(!s4L1NoT2Up.result.success && s4L1NoT2Up.result.message.includes(INV.getStarRecipeName('SP13'))
    && s4L1NoT2Up.result.message.includes('二阶星工制品') && !s4L1NoT2Up.result.message.includes('SP13')
    && s4L1NoT2Up.state === s4L1NoT2 && s4L1NoT2.starIndustry.products.SP03 === 5
    && s4L1NoT2.ships[0].colony.leaders[0].level === 2,
  'L1 Lv2 只有一阶 SP03×5：缺二阶 SP13 → 拒绝；不升、不扣一阶、SP03 原样');
  const s4L12Up = ACTIONS.applyUpgradeLeader(s4LeaderState('L12', 1, { SP01: 1 }), 0);
  check(s4L12Up.result.success && s4L12Up.state.ships[0].colony.leaders[0].level === 2
    && s4L12Up.state.starIndustry.products.SP01 === 0,
  'L12 Lv1→2 扣专属 SP01×1 并升级（不是 L1 的 SP03）');
  const s4L22Up = ACTIONS.applyUpgradeLeader(s4LeaderState('L22', 2, { SP13: 1 }), 0);
  check(s4L22Up.result.success && s4L22Up.state.ships[0].colony.leaders[0].level === 3
    && s4L22Up.state.starIndustry.products.SP13 === 0,
  'L22 Lv2→3 扣专属 SP13×1 并升级');
  const s4L3State = s4LeaderState('L3', 3, {});
  const s4L3Up = ACTIONS.applyUpgradeLeader(s4L3State, 0);
  check(!s4L3Up.result.success && /最高等级/.test(s4L3Up.result.message) && s4L3Up.state === s4L3State,
    'Lv3 满级：拒绝并提示已达最高等级，原状态不变');
  const s4LMissingIndex = s4LeaderState('L1', 1, { SP03: 1 });
  const s4LMissingIndexUp = ACTIONS.applyUpgradeLeader(s4LMissingIndex, 9);
  check(!s4LMissingIndexUp.result.success && /领袖不存在/.test(s4LMissingIndexUp.result.message)
    && s4LMissingIndexUp.state === s4LMissingIndex,
  'leaderIndex 越界：拒绝原样返回（不扣 SP03）');
  const s4LeaderHookSrc = readSrc('src/hooks/colony/useColonyLeaders.ts');
  check(/applyUpgradeLeader\(gameState, leaderIndex\)/.test(s4LeaderHookSrc)
    && /applyUpgradeLeader\(prev, leaderIndex\)/.test(s4LeaderHookSrc)
    && !/payCost|pushGoldLog|resourceCost/.test(s4LeaderHookSrc),
  'useColonyLeaders：外部用当前 gameState 预检 + updater 内对 prev 重验（同一 applyUpgradeLeader）；payCost/pushGoldLog/resourceCost 旧路径已移除');
  const s4LeaderPanelSrc = readSrc('src/components/colony/ColonyPanel.tsx');
  const s4LeaderCostIdx = s4LeaderPanelSrc.indexOf('const cost = getLeaderUpgradeCost(l.id, l.level);');
  check(s4LeaderCostIdx >= 0
    && s4LeaderPanelSrc.indexOf('canAffordStarItems(starIndustry, cost)', s4LeaderCostIdx) > s4LeaderCostIdx
    && s4LeaderPanelSrc.indexOf('firstMissingStarItems(starIndustry, cost)', s4LeaderCostIdx) > s4LeaderCostIdx
    && s4LeaderPanelSrc.indexOf('const rows = getStarItemNeeds(starIndustry, cost);', s4LeaderCostIdx) > s4LeaderCostIdx
    && s4LeaderPanelSrc.indexOf('<StarItemNeedChip key={row.id} line={row} />', s4LeaderCostIdx) > s4LeaderCostIdx
    && s4LeaderPanelSrc.slice(s4LeaderCostIdx, s4LeaderCostIdx + 2400).includes('升级')
    && !s4LeaderPanelSrc.slice(s4LeaderCostIdx, s4LeaderCostIdx + 2400).includes('formatStarItemCostWithTier(cost)')
    && !/formatCost\(cost\)/.test(s4LeaderPanelSrc)
    && !/from '@\/lib\/turn\/resourceCost'/.test(s4LeaderPanelSrc),
  'ColonyPanel 领袖升级费用：getLeaderUpgradeCost(l.id,l.level)、starIndustry 判足/缺料原因、getStarItemNeeds + StarItemNeedChip 逐项显示（可点开获取指引）；旧 formatCost(cost) 与 resourceCost import 已移除');

  // --------------------------------------------------------------------------
  console.log('\n[24] 阶段4A · 造舰扣减 / 取消 / 拆坞作废 / 旧队列兼容');
  const s4DockTechs = ['T28', 'T29', 'T30', 'T31', 'T32', 'T33', 'T34', 'T35', 'T36'];
  const s4Dock = (opts = {}) => s4CostGame({
    researched: s4DockTechs,
    buildings: [makeOldBuilding('B34', 's4-dock', { assignedPop: 4 })],
    industry: opts.industry || s4RichIndustry(),
    colonyExtra: { planetType: 'terran', energy: 100 },
    gold: opts.gold, alloy: opts.alloy,
    materials: { dark_matter: 9999, quantum: 9999, silicon: 9999 },
  });
  check(eq(SHIPYARD.buildCost('h5').starItems, { SP06: 1 })
    && eq(SHIPYARD.buildCost('h7').starItems, { SP16: 1 })
    && eq(SHIPYARD.buildCost('g4').starItems, { SP01: 1 })
    && eq(SHIPYARD.buildCost('i7').starItems, { SP09: 1 })
    && eq(SHIPYARD.buildCost('h1').starItems, {}) && eq(SHIPYARD.buildCost('r1').starItems, {}),
  'buildCost.starItems：h5→SP06×1 / h7→SP16×1 / g4→SP01×1 / i7→SP09×1；普通 h1 与敌舰 r1 为 {}');
  const s4ShipStarBad = shipIds.filter((id) => !eq(SHIPYARD.buildCost(id).starItems, ST.STAR_SHIP_COSTS[id]));
  const s4OtherStarBad = CARDS.BATTLE_CARD_IDS.filter((id) => !hasOwn(ST.STAR_SHIP_COSTS, id)
    && Object.keys(SHIPYARD.buildCost(id).starItems).length > 0);
  check(s4ShipStarBad.length === 0 && s4OtherStarBad.length === 0,
    '13 艘可建舰的 buildCost.starItems 逐艘等于 STAR_SHIP_COSTS；其余全部卡（含敌舰/衍生）均为 {}',
    s4ShipStarBad.concat(s4OtherStarBad).join(','));
  const s4H5Cost = SHIPYARD.buildCost('h5');
  check(s4H5Cost.gold === 16500 && s4H5Cost.alloy === 330 && eq(s4H5Cost.materials, { quantum: 6 })
    && eq(s4H5Cost.starItems, { SP06: 1 }),
  'h5 原造价数字不变（16500/330/quantum 6），额外固定 starItems SP06×1');
  const s4B39ShipColony = {
    phase: 'active', planetType: 'terran', leaders: [],
    buildings: [makeOldBuilding('B39', 's4-ship-b39', { assignedPop: 2 })],
  };
  const s4H5B39 = SHIPYARD.buildCost('h5', s4B39ShipColony);
  check(s4H5B39.gold < s4H5Cost.gold && s4H5B39.alloy < s4H5Cost.alloy
    && eq(s4H5B39.starItems, { SP06: 1 }) && eq(s4H5Cost.starItems, { SP06: 1 }),
  'B39 生效：h5 金币/合金按旧规则变少，但 starItems 仍固定 SP06×1（不吃折扣）');
  const s4DockEmpty = s4Dock({ industry: s4Ind() });
  const s4H7Check = SHIPYARD.canBuild(s4DockEmpty, 'h7');
  check(!s4H7Check.ok && /星工库存不足/.test(s4H7Check.reason || '')
    && (s4H7Check.reason || '').includes(INV.getStarRecipeName('SP16'))
    && /二阶星工制品/.test(s4H7Check.reason || '') && !(s4H7Check.reason || '').includes('SP16')
    && /现有 0，需要 1/.test(s4H7Check.reason || ''),
  'canBuild(h7) 缺 SP16：false，原因含星工库存不足/物品名/二阶星工制品/现有 0/需要 1（无内部编号）', s4H7Check.reason);
  const s4H5Check = SHIPYARD.canBuild(s4DockEmpty, 'h5');
  check(!s4H5Check.ok && (s4H5Check.reason || '').includes(INV.getStarRecipeName('SP06'))
    && /一阶星工制品/.test(s4H5Check.reason || '') && !(s4H5Check.reason || '').includes('SP06')
    && /星工库存不足/.test(s4H5Check.reason || ''),
  'canBuild(h5) 缺 SP06：false 并点名极低温相变冷却器（一阶星工制品，无编号）', s4H5Check.reason);
  const s4DockStarReady = s4Dock({ industry: s4Ind({ products: { SP16: 1, SP06: 1 } }) });
  check(SHIPYARD.canBuild(s4DockStarReady, 'h7').ok && SHIPYARD.canBuild(s4DockStarReady, 'h5').ok,
    '补上 SP16/SP06 后 canBuild(h7)/canBuild(h5) 均为 true');
  check(SHIPYARD.canBuild(s4DockEmpty, 'h1').ok === true,
    '普通 h1 不要求星工：空星工库存仍可 build（不误伤无星工件的船）');
  check(/星工库存不足/.test(SHIPYARD.canBuild(s4DockEmpty, 'h7').reason || '')
    && SHIPYARD.canBuild(s4DockEmpty, 'h7').ok === false,
  'canEnqueue 复用 canBuild：星工不足时同样 false（同一判据）');

  const s4EnqBase = s4Dock({ industry: s4Ind({ products: { SP06: 3 } }) });
  const s4Enq1 = REDUCER.gameReducer(s4EnqBase, { type: 'ENQUEUE_BUILD', cardId: 'h5' });
  check(s4EnqBase.starIndustry.products.SP06 === 3 && s4Enq1.starIndustry.products.SP06 === 2
    && eq(s4Enq1.buildQueue[0].cost.starItems, { SP06: 1 })
    && s4Enq1.buildQueue.length === 1 && s4Enq1.buildQueue[0].active === true,
  'ENQUEUE_BUILD h5：扣 SP06×1、队列项 cost.starItems={SP06:1}；入参 SP06 仍为 3');
  check(s4Enq1.ships[0].gold === s4EnqBase.ships[0].gold - s4H5Cost.gold
    && s4Enq1.ships[0].alloy === s4EnqBase.ships[0].alloy - s4H5Cost.alloy
    && s4Enq1.ships[0].materials.quantum === s4EnqBase.ships[0].materials.quantum - s4H5Cost.materials.quantum,
  'ENQUEUE_BUILD h5：金币/合金/原料仍按 buildCost 扣一次');
  const s4EnqNoStar = s4Dock({ industry: s4Ind() });
  const s4EnqNoStarAfter = REDUCER.gameReducer(s4EnqNoStar, { type: 'ENQUEUE_BUILD', cardId: 'h5' });
  check(s4EnqNoStarAfter === s4EnqNoStar && s4EnqNoStar.ships[0].gold === 10000000
    && s4EnqNoStar.buildQueue.length === 0,
  'ENQUEUE_BUILD h5 缺 SP06：canEnqueue 挡下原样返回（不扣金币、不入队）');
  const s4CancelBase = s4Dock({ industry: s4Ind({ products: { SP06: 5 } }) });
  let s4CancelState = s4CancelBase;
  for (let i = 0; i < 3; i++) s4CancelState = REDUCER.gameReducer(s4CancelState, { type: 'ENQUEUE_BUILD', cardId: 'h5' });
  check(s4CancelState.buildQueue.length === 3 && s4CancelState.buildQueue[2].active === false
    && s4CancelState.starIndustry.products.SP06 === 2,
  '夹具：3 次 ENQUEUE h5 → 2 在造 + 1 排队，SP06 5→2');
  const s4CancelGoldBefore = s4CancelState.ships[0].gold;
  const s4CancelAlloyBefore = s4CancelState.ships[0].alloy;
  const s4CancelQuantumBefore = s4CancelState.ships[0].materials.quantum;
  const s4CancelItem = s4CancelState.buildQueue[2];
  const s4CancelApplied = REDUCER.gameReducer(s4CancelState, { type: 'CANCEL_BUILD', index: 2 });
  check(s4CancelApplied.buildQueue.length === 2 && s4CancelApplied.buildQueue.every((it) => it.active)
    && s4CancelApplied.starIndustry.products.SP06 === 3,
  'CANCEL_BUILD 排队 h5：队列移除、SP06 2→3（全额退 1 件）');
  check(s4CancelApplied.ships[0].gold === s4CancelGoldBefore + Math.floor(s4CancelItem.cost.gold * 0.4)
    && s4CancelApplied.ships[0].alloy === s4CancelAlloyBefore + Math.floor(s4CancelItem.cost.alloy * 0.7)
    && s4CancelApplied.ships[0].materials.quantum === s4CancelQuantumBefore + Math.floor(s4CancelItem.cost.materials.quantum * 0.7),
  'CANCEL_BUILD：金币×0.4、合金/原料×0.7 的旧返还比例照旧');
  check(REDUCER.gameReducer(s4CancelState, { type: 'CANCEL_BUILD', index: 0 }) === s4CancelState,
    '已开工项 CANCEL_BUILD 仍被挡（原样返回、不退星工）');
  const s4LegacyItem = { cardId: 'h5', active: false, turnsLeft: 3, cost: { gold: 1000, alloy: 100, materials: { quantum: 1 } } };
  const s4LegacyRefund = SHIPYARD.buildRefund(s4LegacyItem);
  check(eq(s4LegacyRefund.starItems, {}) && s4LegacyRefund.gold === 400 && s4LegacyRefund.alloy === 70
    && s4LegacyRefund.materials.quantum === 0,
  '旧队列项 cost 无 starItems：buildRefund.starItems={}（0 退、不崩），旧比例数字不变');
  const s4LegacyBase = s4Dock({ industry: s4Ind({ products: { SP06: 2 } }) });
  const s4LegacyState = { ...s4LegacyBase, buildQueue: [s4LegacyItem] };
  const s4LegacyAfter = REDUCER.gameReducer(s4LegacyState, { type: 'CANCEL_BUILD', index: 0 });
  check(s4LegacyAfter.buildQueue.length === 0 && s4LegacyAfter.starIndustry.products.SP06 === 2
    && s4LegacyAfter.ships[0].gold === s4LegacyState.ships[0].gold + 400,
  '旧存档队列（cost 无 starItems）经 CANCEL_BUILD：仍可读/取消、金币照旧退 400，星工不退（仍为 2）');
  const s4LegacyRound = SV.stateFromSave(JSON.parse(JSON.stringify(SV.buildSaveData(s4LegacyState))));
  check(eq(s4LegacyRound.buildQueue, [s4LegacyItem]) && s4LegacyRound.buildQueue[0].cost.starItems === undefined,
    '旧队列存档往返：cost 无 starItems 时原样保留（不补字段、不丢队列，读取不崩）');
  const s4AutoCancelled = SHIPYARD.advanceQueue(s4CancelState.buildQueue, 0).cancelled;
  let s4AutoStar = s4CancelState.starIndustry;
  for (const item of s4AutoCancelled) s4AutoStar = INV.addStarItems(s4AutoStar, SHIPYARD.buildRefund(item).starItems);
  check(s4AutoCancelled.length === 3 && s4AutoStar.products.SP06 === 5
    && s4AutoCancelled.every((item) => eq(SHIPYARD.buildRefund(item).starItems, { SP06: 1 })),
  '拆坞（advanceQueue(dockLv=0)）：3 项全部作废；逐项 buildRefund.starItems={SP06:1} 全额回收入口 → SP06 2→5');
  const s4LegacyCancelled = SHIPYARD.advanceQueue([s4LegacyItem], 0).cancelled;
  check(s4LegacyCancelled.length === 1 && eq(SHIPYARD.buildRefund(s4LegacyCancelled[0]).starItems, {}),
    '拆坞作废旧队列（无 starItems）：buildRefund 仍返回 starItems={}，不会崩');
  check(SHIPYARD.formatBuildCost(s4H5Cost).includes(`${INV.getStarRecipeName('SP06')}×1`),
    'formatBuildCost 追加星工部分（名字×1，走 formatStarItemCost）', SHIPYARD.formatBuildCost(s4H5Cost));
  check(/const starIndustry = deductStarItems\(state\.starIndustry, price\.starItems\);/.test(readSrc('src/hooks/gameReducer.ts'))
    && /const starIndustry = addStarItems\(state\.starIndustry, refund\.starItems\);/.test(readSrc('src/hooks/gameReducer.ts')),
  'gameReducer：ENQUEUE_BUILD 扣 price.starItems；CANCEL_BUILD 用 addStarItems 退 refund.starItems（均不 mutate state.starIndustry）');

  // --------------------------------------------------------------------------
  console.log('\n[25] 阶段4A · 战损补充（quoteReplenish 星工预算投影 + REPLENISH_FLEET 实扣）');
  const s4FleetState = (lost, industry) => ({
    ...s4Dock({ industry: industry || s4Ind() }),
    fleets: [{ id: 'f-s4', name: '星工补充队', shipIds: [], lostShips: [...lost], defending: false }],
  });
  const s4PicksBoth = [{ fromLost: 'h5', cardId: 'h5' }, { fromLost: 'h7', cardId: 'h7' }];
  const s4PlanBoth = REPL.quoteReplenish(s4FleetState(['h5', 'h7'], s4Ind({ products: { SP06: 1, SP16: 1 } })), 'f-s4', s4PicksBoth);
  check(s4PlanBoth.ok && eq(s4PlanBoth.orders.map((o) => o.cardId), ['h5', 'h7'])
    && eq(s4PlanBoth.cost.starItems, { SP06: 1, SP16: 1 }) && s4PlanBoth.count === 2,
  'quoteReplenish（星工足量）：玩家给两个空位选 h5+h7 → 两张单；cost.starItems 聚合 = SP06×1 + SP16×1');
  check(s4PlanBoth.ok && s4PlanBoth.cost.gold === SHIPYARD.buildCost('h5').gold + SHIPYARD.buildCost('h7').gold
    && s4PlanBoth.cost.alloy === SHIPYARD.buildCost('h5').alloy + SHIPYARD.buildCost('h7').alloy,
  'quoteReplenish：旧资源 cost 仍为两张 buildCost 之和（原造价不变）');
  const s4CompBase = s4FleetState(['h5', 'h5'], s4Ind({ products: { SP06: 1 } }));
  const s4PlanCompOne = REPL.quoteReplenish(s4CompBase, 'f-s4', [{ fromLost: 'h5', cardId: 'h5' }]);
  const s4PlanComp = REPL.quoteReplenish(s4CompBase, 'f-s4', [
    { fromLost: 'h5', cardId: 'h5' }, { fromLost: 'h5', cardId: 'h5' },
  ]);
  check(s4PlanCompOne.ok && !s4PlanComp.ok
    && (s4PlanComp.reason || '').includes(INV.getStarRecipeName('SP06'))
    && /一阶星工制品/.test(s4PlanComp.reason || '') && !(s4PlanComp.reason || '').includes('SP06')
    && /现有 0，需要 1/.test(s4PlanComp.reason || ''),
  'quoteReplenish 星工预算投影：SP06=1 时单艘 h5 可下；同时挂两艘 → 第二艘缺料拒绝（不再“尽力自动跳”）');
  const s4PlanPartialOne = REPL.quoteReplenish(s4FleetState(['h5', 'h7'], s4Ind({ products: { SP06: 1, SP16: 0 } })), 'f-s4', [{ fromLost: 'h5', cardId: 'h5' }]);
  const s4PlanPartial = REPL.quoteReplenish(s4FleetState(['h5', 'h7'], s4Ind({ products: { SP06: 1, SP16: 0 } })), 'f-s4', s4PicksBoth);
  check(s4PlanPartialOne.ok && !s4PlanPartial.ok
    && (s4PlanPartial.reason || '').includes(INV.getStarRecipeName('SP16'))
    && /二阶星工制品/.test(s4PlanPartial.reason || '') && !(s4PlanPartial.reason || '').includes('SP16'),
  'quoteReplenish 多选预算：SP06 足、SP16 缺 → 同时选 h5+h7 整单拒绝；只选 h5 可下');
  const s4PicksAgg = [{ fromLost: 'h5', cardId: 'h5' }, { fromLost: 'g4', cardId: 'g4' }, { fromLost: 'h5', cardId: 'h5' }];
  const s4PlanAgg = REPL.quoteReplenish(s4FleetState(['h5', 'g4', 'h5'], s4Ind({ products: { SP06: 2, SP01: 1 } })), 'f-s4', s4PicksAgg);
  check(s4PlanAgg.ok && eq(s4PlanAgg.orders.map((o) => o.cardId), ['h5', 'g4', 'h5'])
    && eq(s4PlanAgg.cost.starItems, { SP06: 2, SP01: 1 }) && s4PlanAgg.count === 3,
  'quoteReplenish 多艘聚合：h5+g4+h5 → starItems SP06×2 + SP01×1（同型累计不串）');
  const s4PlanNone = REPL.quoteReplenish(s4FleetState(['h7'], s4Ind()), 'f-s4', [{ fromLost: 'h7', cardId: 'h7' }]);
  check(!s4PlanNone.ok && /星工库存不足/.test(s4PlanNone.reason || '')
    && (s4PlanNone.reason || '').includes(INV.getStarRecipeName('SP16'))
    && /二阶星工制品/.test(s4PlanNone.reason || '') && !(s4PlanNone.reason || '').includes('SP16'),
  'quoteReplenish 星工全缺：ok:false，reason 为星工缺料原因（含物品名与二阶星工制品，不含编号）', s4PlanNone.ok ? 'ok' : s4PlanNone.reason);
  const s4ReplBase = s4FleetState(['h5', 'h7'], s4Ind({ products: { SP06: 1, SP16: 1 } }));
  const s4ReplPlan = REPL.quoteReplenish(s4ReplBase, 'f-s4', s4PicksBoth);
  const s4ReplAfter = REDUCER.gameReducer(s4ReplBase, { type: 'REPLENISH_FLEET', fleetId: 'f-s4', picks: s4PicksBoth });
  check(s4ReplAfter.starIndustry.products.SP06 === 0 && s4ReplAfter.starIndustry.products.SP16 === 0
    && s4ReplBase.starIndustry.products.SP06 === 1 && s4ReplBase.starIndustry.products.SP16 === 1,
  'REPLENISH_FLEET 成功：按 quote.cost.starItems 聚合扣 SP06×1+SP16×1（入参不变）');
  check(s4ReplAfter.buildQueue.length === 2
    && eq(s4ReplAfter.buildQueue[0].cost.starItems, { SP06: 1 })
    && eq(s4ReplAfter.buildQueue[1].cost.starItems, { SP16: 1 })
    && s4ReplAfter.ships[0].gold === s4ReplBase.ships[0].gold - s4ReplPlan.cost.gold
    && s4ReplAfter.fleets[0].lostShips.length === 0,
  'REPLENISH_FLEET：两项队列分别记 cost.starItems（h5→SP06 / h7→SP16）；金币按 quote 汇总扣一次；lostShips 清空');
  const s4ReplPoor = s4FleetState(['h5', 'h7'], s4Ind());
  const s4ReplPoorAfter = REDUCER.gameReducer(s4ReplPoor, { type: 'REPLENISH_FLEET', fleetId: 'f-s4', picks: s4PicksBoth });
  check(s4ReplPoorAfter.buildQueue.length === 0
    && s4ReplPoorAfter.ships[0].gold === s4ReplPoor.ships[0].gold
    && s4ReplPoorAfter.ships[0].alloy === s4ReplPoor.ships[0].alloy
    && eq(s4ReplPoorAfter.starIndustry, s4ReplPoor.starIndustry)
    && eq(s4ReplPoorAfter.fleets[0].lostShips, ['h5', 'h7'])
    && s4ReplPoorAfter.eventLog[0].event === '舰队补充被拒',
  'REPLENISH_FLEET 星工不足：不扣金币/合金/星工、不入队、lostShips 不丢，只写拒绝事件');
  check(/const missingStar = firstMissingStarItems\(projectedStar, itemCost\.starItems\);/.test(readSrc('src/lib/battle/replenish.ts'))
    && /projectedStar = deductStarItems\(projectedStar, itemCost\.starItems\);/.test(readSrc('src/lib/battle/replenish.ts'))
    && /const starIndustry = deductStarItems\(state\.starIndustry, quote\.cost\.starItems\);/.test(readSrc('src/hooks/gameReducer.ts')),
  '补舰预算：quoteReplenish 用 projectedStar（纯函数投影，不 mutate state）；REPLENISH_FLEET 按 quote.cost.starItems 实扣一次');

  // ==========================================================================
  // 阶段 4B（M4B）：星工行情 / 星工出口 / 总资产计星工库存
  // ==========================================================================
  console.log('\n[26] 阶段4B · 星工行情（每回合独立 50/50、±25%、按 basePrice 重算）');

  /** 临时替换 Math.random：values 为数组时按调用序号循环取值，为函数时以调用序号求值；记录每次实际返回值。 */
  const withRandomSeq = (values, fn) => {
    const orig = Math.random;
    const draws = [];
    Math.random = () => {
      const value = typeof values === 'function' ? values(draws.length) : values[draws.length % values.length];
      draws.push(value);
      return value;
    };
    try {
      return { value: fn(), draws };
    } finally {
      Math.random = orig;
    }
  };

  const s4bInit = S.createInitialStarIndustryState();
  check(productIds.every((id) => s4bInit.productPrices[id] === ST.STAR_PRODUCT_BY_ID[id].basePrice)
    && Object.keys(s4bInit.productPrices).length === 24,
  '初始星工行情 = 24 个 SP 各自 basePrice J（productPrices 恰 24 键）');
  check(eq(SELL.STAR_PRICE_LIMITS, { maxUp: 0.25, maxDown: 0.25 }),
    'STAR_PRICE_LIMITS = { maxUp: 0.25, maxDown: 0.25 }（星工专属、唯一一份）');
  check(Object.keys(GD.PRODUCT_PRICE_LIMITS).length === 43 && !Object.keys(GD.PRODUCT_PRICE_LIMITS).some((id) => id.startsWith('SP'))
    && eq(GD.PRODUCT_PRICE_LIMITS.p07, { maxUp: 0.2, maxDown: 0.15 }),
  '普通 PRODUCT_PRICE_LIMITS 仍是旧 43 个产品（p07=.2/.15；不含任何 SP 键），未被星工常量覆盖');

  const s4bUp = withRandomSeq([0.5, 1], () => SELL.fluctuateStarProductPrices(s4bInit));
  check(s4bUp.draws.length === 48, '24 个 SP × 2 次 Math.random = 48 次抽取', String(s4bUp.draws.length));
  check(productIds.every((id) => s4bUp.value.productPrices[id] === Math.round(ST.STAR_PRODUCT_BY_ID[id].basePrice * 1.25)),
    '涨分支上界：方向 random=0.5（else 涨）+ 幅度 random=1 → 每件 = round(base×1.25)');
  const s4bDown = withRandomSeq([0, 1], () => SELL.fluctuateStarProductPrices(s4bInit));
  check(productIds.every((id) => s4bDown.value.productPrices[id] === Math.round(ST.STAR_PRODUCT_BY_ID[id].basePrice * 0.75)),
    '跌分支下界：方向 random=0（<0.5 跌）+ 幅度 random=1 → 每件 = round(base×0.75)');
  check(productIds.every((id) => {
    const base = ST.STAR_PRODUCT_BY_ID[id].basePrice;
    return s4bUp.value.productPrices[id] <= Math.round(base * 1.25)
      && s4bDown.value.productPrices[id] >= Math.round(base * 0.75);
  }), '24 个 SP 全部落在 [round(base×0.75), round(base×1.25)] 内');

  const s4bMixedDraws = [];
  for (let i = 0; i < productIds.length; i++) {
    if (i % 2 === 0) s4bMixedDraws.push(0, 0.4);   // 跌 0.4×25% → ×0.9
    else s4bMixedDraws.push(0.8, 0.6);             // 涨 0.6×25% → ×1.15
  }
  const s4bMixed = withRandomSeq(s4bMixedDraws, () => SELL.fluctuateStarProductPrices(s4bInit));
  check(productIds.every((id, i) => {
    const base = ST.STAR_PRODUCT_BY_ID[id].basePrice;
    return s4bMixed.value.productPrices[id] === Math.round(base * (i % 2 === 0 ? 0.9 : 1.15));
  }), '混合 50/50 分支：逐件按 base × (1 ± 随机×25%) 计算（跌 0.9 / 涨 1.15 精确命中）');
  check(productIds.some((id) => s4bMixed.value.productPrices[id] < ST.STAR_PRODUCT_BY_ID[id].basePrice)
    && productIds.some((id) => s4bMixed.value.productPrices[id] > ST.STAR_PRODUCT_BY_ID[id].basePrice),
  '同一回合 24 件可以有涨有跌（逐件独立掷方向）');

  const s4bClampUp = withRandomSeq([0.8, 5], () => SELL.fluctuateStarProductPrices(s4bInit));
  const s4bClampDown = withRandomSeq([0, 5], () => SELL.fluctuateStarProductPrices(s4bInit));
  check(productIds.every((id) => s4bClampUp.value.productPrices[id] === Math.round(ST.STAR_PRODUCT_BY_ID[id].basePrice * 1.25)
    && s4bClampDown.value.productPrices[id] === Math.round(ST.STAR_PRODUCT_BY_ID[id].basePrice * 0.75)),
  '幅度 random=5（超出 0~1）→ 仍钳制在 round(base×1.25) / round(base×0.75)（上下限保护）');

  const s4bSkewed = {
    ...s4bInit,
    productPrices: Object.fromEntries(productIds.map((id, i) => [id, i % 2 === 0 ? 1 : 999999999])),
  };
  const s4bSkewedOut = withRandomSeq([0.5, 1], () => SELL.fluctuateStarProductPrices(s4bSkewed)).value;
  check(eq(s4bSkewedOut.productPrices, s4bUp.value.productPrices),
    '行情直接基于 basePrice 重算：入参旧行情即使极端也不影响结果（不复利）');
  const s4bNextRound = withRandomSeq([0.5, 1], () => SELL.fluctuateStarProductPrices(s4bUp.value)).value;
  check(eq(s4bNextRound.productPrices, s4bUp.value.productPrices),
    '第二回合在相同随机序列下仍得到 round(base×1.25) 同一组价（不按上一回合复利；每回合独立）');

  const s4bInitBefore = J(s4bInit);
  const s4bPriceRun = withRandomSeq([0.75, 0.5], () => SELL.fluctuateStarProductPrices(s4bInit)).value;
  check(J(s4bInit) === s4bInitBefore && s4bPriceRun !== s4bInit
    && s4bPriceRun.productPrices !== s4bInit.productPrices,
  'fluctuateStarProductPrices 不 mutate 入参，返回新 starIndustry / 新 productPrices');
  check(s4bPriceRun.materials === s4bInit.materials && s4bPriceRun.products === s4bInit.products
    && s4bPriceRun.lines === s4bInit.lines && s4bPriceRun.codex === s4bInit.codex,
  '行情滚动只换 productPrices；materials/products/lines/codex 保留原引用');
  check(productIds.every((id) => s4bPriceRun.productPrices[id] === Math.round(ST.STAR_PRODUCT_BY_ID[id].basePrice * 1.125)),
    '涨方向 × 中间幅度（random=.75/.5）→ round(base×1.125) 精确命中');
  const s4bDirty = { ...s4bInit, productPrices: { ...s4bInit.productPrices, M01: 123, M24: 456, SP99: 777 } };
  const s4bClean = withRandomSeq([0.5, 0], () => SELL.fluctuateStarProductPrices(s4bDirty)).value;
  check(eq(Object.keys(s4bClean.productPrices), productIds)
    && !hasOwn(s4bClean.productPrices, 'M01') && !hasOwn(s4bClean.productPrices, 'M24') && !hasOwn(s4bClean.productPrices, 'SP99'),
  'productPrices 只写 24 个合法 SP（非 SP 键 M01/M24/SP99 不会被写入/保留）');

  check(SELL.getStarProductMarketPrice(s4bInit, 'SP01') === ST.STAR_PRODUCT_BY_ID.SP01.basePrice
    && SELL.getStarProductMarketPrice({ ...s4bInit, productPrices: { ...s4bInit.productPrices, SP01: 50001 } }, 'SP01') === 50001
    && SELL.getStarProductMarketPrice({ ...s4bInit, productPrices: {} }, 'SP01') === ST.STAR_PRODUCT_BY_ID.SP01.basePrice
    && SELL.getStarProductMarketPrice(undefined, 'SP01') === ST.STAR_PRODUCT_BY_ID.SP01.basePrice,
  'getStarProductMarketPrice：读当前行情 / 缺键与无行情时回落 basePrice（不崩）');
  check(SELL.getStarProductMarketPrice(s4bInit, 'M01') === 0 && SELL.getStarProductMarketPrice(s4bInit, 'SP99') === 0,
    'getStarProductMarketPrice：特材（M01）与未知 SP 返回 0（星工行情只认 24 SP）');

  // --------------------------------------------------------------------------
  console.log('\n[27] 阶段4B · computePriceFluctuation：开盘/休市都滚星工行情，旧随机顺序与旧结果不变');
  const s4bFluctBase = makeGame({});
  const s4bFluctFixture = {
    ...s4bFluctBase,
    materials: s4bFluctBase.materials.map((m, i) => ({ ...m, prices: [m.basePrice, m.basePrice + i], currentPrice: m.basePrice + i })),
    products: s4bFluctBase.products.map((p, i) => ({ ...p, sellPrices: [p.baseSellPrice], currentSellPrice: p.baseSellPrice + (i % 5) })),
    stocks: s4bFluctBase.stocks.map((s, i) => ({ ...s, basePrice: 100 + (i % 7) * 20, currentPrice: 90 + (i % 5) * 9, prices: [80 + (i % 3), 95 + (i % 4), 90 + (i % 5) * 9], volatility: 0.12 + (i % 5) * 0.03 })),
  };
  /** 4B 前冻结的同一随机序列基线所用的 PRNG（LCG）；更换算法会改变基线哈希，仅测试用。 */
  const s4bSeed = (seed) => {
    let a = seed >>> 0;
    return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  };
  const s4bSnap = (out) => ({
    m: out.materials.map((m) => m.currentPrice),
    p: out.products.map((p) => p.currentSellPrice),
    s: out.stocks.map((s) => [s.id, s.currentPrice, !!s.delisted, !!s.permanentlyClosed, s.restructures ?? 0, s.prices.length]),
    g: out.ships[0].gold,
    gl: out.ships[0].goldLog.length,
    el: out.eventLog.length,
    ids: out.eventLog.map((e) => e.id),
  });
  const s4bSnapHash = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
  const s4bRunFluct = (fromTurn, seed) => {
    const rnd = s4bSeed(seed);
    return withRandomSeq(() => rnd(), () => PFL.computePriceFluctuation(JSON.parse(JSON.stringify(s4bFluctFixture)), fromTurn));
  };
  const s4bExpectedStarFromDraws = (draws, offset) => {
    const out = {};
    let k = offset;
    for (const id of productIds) {
      const base = ST.STAR_PRODUCT_BY_ID[id].basePrice;
      let mult;
      if (draws[k++] < 0.5) mult = 1 - draws[k++] * SELL.STAR_PRICE_LIMITS.maxDown;
      else mult = 1 + draws[k++] * SELL.STAR_PRICE_LIMITS.maxUp;
      let price = Math.round(base * mult);
      price = Math.max(Math.round(base * (1 - SELL.STAR_PRICE_LIMITS.maxDown)), Math.min(Math.round(base * (1 + SELL.STAR_PRICE_LIMITS.maxUp)), price));
      out[id] = Math.max(10, price);
    }
    return out;
  };

  const s4bOpen = s4bRunFluct(1, 20261225);
  check(s4bOpen.draws.length === 208 + 48, '开盘路径：旧 208 次抽取 + 末尾星工 48 次 = 256', String(s4bOpen.draws.length));
  check(s4bSnapHash(s4bSnap(s4bOpen.value)) === 'c9e5cc457f948bc63b1078a263f3635946701cd0915aecaa3b36f58a8ba7177b',
    '开盘路径旧字段（原料/普通产品/股票/金币流水/事件）与 4B 前基线哈希逐值一致（旧随机顺序未被插入）',
    s4bSnapHash(s4bSnap(s4bOpen.value)));
  check(eq(s4bOpen.value.starIndustry.productPrices, s4bExpectedStarFromDraws(s4bOpen.draws, 208)),
    '开盘路径：星工行情用末尾 48 次随机（draws[208..255]）按公式计算，24 键齐全');
  check(!eq(s4bOpen.value.starIndustry.productPrices, s4bInit.productPrices)
    && productIds.every((id) => {
      const base = ST.STAR_PRODUCT_BY_ID[id].basePrice;
      return s4bOpen.value.starIndustry.productPrices[id] >= Math.round(base * 0.75)
        && s4bOpen.value.starIndustry.productPrices[id] <= Math.round(base * 1.25);
    }),
  '开盘路径星工行情确实滚动，24 件都在 ±25% 范围内');

  const s4bClosed = s4bRunFluct(3, 20261225);
  check(s4bClosed.draws.length === 98 + 48, '休市路径：旧 98 次抽取（原料 12 + 产品 86）+ 星工 48 = 146', String(s4bClosed.draws.length));
  check(s4bSnapHash(s4bSnap(s4bClosed.value)) === '3a2be509248cca4909f90085eb13e90476f62d6c8fd8691740dd79bb9411431e',
    '休市路径：旧字段（含冻结的股票）与 4B 前基线哈希一致；仅原料/产品仍按旧逻辑波动',
    s4bSnapHash(s4bSnap(s4bClosed.value)));
  check(eq(s4bClosed.value.starIndustry.productPrices, s4bExpectedStarFromDraws(s4bClosed.draws, 98)),
    '休市路径：星工行情照常滚动（不是股票），用末尾 48 次随机计算');
  check(!eq(s4bClosed.value.starIndustry.productPrices, s4bInit.productPrices)
    && productIds.every((id) => {
      const base = ST.STAR_PRODUCT_BY_ID[id].basePrice;
      return s4bClosed.value.starIndustry.productPrices[id] >= Math.round(base * 0.75)
        && s4bClosed.value.starIndustry.productPrices[id] <= Math.round(base * 1.25);
    }),
  '休市当回合星工行情确实变化，24 件都在 ±25% 范围内');

  const s4bOpen2 = s4bRunFluct(1, 987654321);
  check(s4bOpen2.draws.length === 256
    && s4bSnapHash(s4bSnap(s4bOpen2.value)) === 'b46fe1b39c660ae371038cbb932ec08324a9284135b5d72ce1407de433a3b584',
  '另取一组随机序列（seed 987654321）：旧字段仍与 4B 前同序列基线一致（再次证明只追加、不改旧顺序）');

  const s4bFixtureBefore = J(s4bFluctFixture);
  const s4bNoMut = withRandomSeq([0.37], () => PFL.computePriceFluctuation(s4bFluctFixture, 1));
  check(J(s4bFluctFixture) === s4bFixtureBefore && s4bNoMut.value !== s4bFluctFixture
    && s4bNoMut.value.starIndustry !== s4bFluctFixture.starIndustry
    && s4bNoMut.value.starIndustry.productPrices !== s4bFluctFixture.starIndustry.productPrices,
  'computePriceFluctuation 不 mutate 入参（含旧 productPrices 原样），返回新 state / 新 starIndustry / 新 productPrices');
  const s4bClosedRef = withRandomSeq([0.37], () => PFL.computePriceFluctuation(s4bFluctFixture, 3)).value;
  check(s4bClosedRef.stocks === s4bFluctFixture.stocks && s4bClosedRef.ships === s4bFluctFixture.ships
    && s4bClosedRef.eventLog === s4bFluctFixture.eventLog,
  '休市路径：股票/舰船/事件日志保留原引用，只更新原料、产品、星工行情');

  const pflSrc = readSrc('src/lib/turn/priceFluctuation.ts');
  const starCallIdx = pflSrc.lastIndexOf('const starIndustry = fluctuateStarProductPrices(prev.starIndustry);');
  const stocksMapIdx = pflSrc.indexOf('let stocks = prev.stocks.map');
  const restructureIdx = pflSrc.indexOf('const restructured:');
  check(starCallIdx > stocksMapIdx && starCallIdx > restructureIdx
    && pflSrc.indexOf('return { ...prev, stocks, materials, products, ships, eventLog, starIndustry }') > starCallIdx,
  '源码锁：正常路径的 fluctuateStarProductPrices 调用位于股票波动与重整/补位之后、return 之前');
  check(/if \(isStockMarketClosed\(fromTurn\)\) \{[\s\S]{0,300}?fluctuateStarProductPrices\(prev\.starIndustry\)[\s\S]{0,120}?\}/.test(pflSrc),
    '源码锁：休市早退分支也调用 fluctuateStarProductPrices 并随 return 带回');

  // --------------------------------------------------------------------------
  console.log('\n[28] 阶段4B · 星工出口：单价公式 / 门禁 / 纯函数结算');
  const s4bInd = (patch = {}) => ({ ...S.createInitialStarIndustryState(), ...patch });
  const s4bState = (opts = {}) => {
    const base = makeGame({ industry: opts.industry || s4bInit });
    const ship = { ...base.ships[0], ...(opts.ship || {}) };
    return { ...base, ...(opts.top || {}), ships: [ship, ...base.ships.slice(1)] };
  };

  const s4bPriced = s4bInd({
    products: { SP01: 10, SP24: 3 },
    materials: { M01: 4, M24: 2 },
    codex: ['SP01'],
    productPrices: { ...S.createInitialStarIndustryState().productPrices, SP01: 50001, SP24: 3100000 },
  });
  const s4bBuffedShip = { sellPriceBonus: 0.1, sellBonuses: [{ bonus: 20 }], allianceRounds: 2 };
  const s4bPriceState = s4bState({ industry: s4bPriced, ship: s4bBuffedShip });
  const s4bBd = MOD.getSellPriceBreakdown(s4bPriceState.ships[0]);
  check(eq(s4bBd, { multiplier: 1.45, eventPercent: 20, skillPercent: 10, alliancePercent: 15 }),
    '夹具：技能 +10% / 事件 +20 / 联盟 15% → getSellPriceBreakdown.multiplier = 1.45');
  check(SELL.getStarProductSellUnitPrice(s4bPriceState, 'SP01') === Math.round(50001 * 1.45)
    && SELL.getStarProductSellUnitPrice(s4bPriceState, 'SP01') === MOD.getProductSellUnitPrice(50001, s4bPriceState.ships[0]),
  '星工出口单价 = 当前行情 50001 × 加成 1.45（与 getProductSellUnitPrice(50001, ship) / getSellPriceBreakdown 同值）',
  String(SELL.getStarProductSellUnitPrice(s4bPriceState, 'SP01')));

  const s4bBonusParts = [
    ['母舰技能', { sellPriceBonus: 0.15 }, 1.15],
    ['事件套装', { sellBonuses: [{ bonus: 50 }] }, 1.5],
    ['联盟', { allianceRounds: 1 }, 1.15],
  ];
  for (const [label, shipPatch, mult] of s4bBonusParts) {
    const st = s4bState({ industry: s4bPriced, ship: shipPatch });
    check(SELL.getStarProductSellUnitPrice(st, 'SP01') === Math.round(50001 * mult),
      '星工出口单价自动计入 ' + label + '：round(50001×' + mult + ')');
  }

  const hereFid = ACCESS.getCurrentFactionId(s4bPriceState.ships[0]);
  check(!!hereFid && ACCESS.tradeHereBlock(s4bPriceState.ships[0]) === null,
    '夹具：母舰初始停靠势力星系 ' + hereFid + '（开局随机势力节点），tradeHereBlock = null');
  const s4bNoBuffState = s4bState({
    industry: s4bPriced,
    ship: s4bBuffedShip,
    top: {
      factionReputation: { [hereFid]: -100 },
      factionSellMultipliers: { [hereFid]: 99 },
      sellBuffs: { [hereFid]: [{ multiplier: 0.05, expiresTurn: 99999 }] },
      sellDemands: { [hereFid]: 0 },
      factionPrices: { [hereFid]: 1 },
    },
  });
  check(SELL.getStarProductSellUnitPrice(s4bNoBuffState, 'SP01') === SELL.getStarProductSellUnitPrice(s4bPriceState, 'SP01')
    && SELL.getStarProductSellGate(s4bNoBuffState, 'SP01', 10).ok === true,
  '星工出口不吃声望（-100 仍可卖）/ 距离 / factionSellMultipliers / 特产 sellBuffs；sellDemands=0 也不拦');

  check(SELL.getStarProductSellGate(s4bPriceState, 'SP01', 10).ok === true
    && SELL.getStarProductSellGate(s4bPriceState, 'SP01', 10).reason === undefined,
  '停靠势力星系 + 合法 SP + 正整数数量 + 库存足量 → gate.ok=true');

  const nonFactionNode = NODES.GALAXY_NODES.find((n) => !n.factionId);
  const s4bAtNonFaction = s4bState({
    industry: s4bPriced,
    ship: {
      ...s4bBuffedShip,
      galaxy: { ...s4bPriceState.ships[0].galaxy, currentNodeId: nonFactionNode.id, targetNodeId: null, travelTurnsRemaining: 0 },
    },
  });
  const s4bNonGate = SELL.getStarProductSellGate(s4bAtNonFaction, 'SP01', 1);
  check(s4bNonGate.ok === false && /没有可交易的势力/.test(s4bNonGate.reason || '')
    && s4bNonGate.reason === ACCESS.tradeHereBlock(s4bAtNonFaction.ships[0]),
  '停靠非势力节点（' + nonFactionNode.id + '）→ 拒绝，中文原因与 tradeHereBlock 同源');

  const s4bTravelState = s4bState({
    industry: s4bPriced,
    ship: { ...s4bPriceState.ships[0], galaxy: { ...s4bPriceState.ships[0].galaxy, travelTurnsRemaining: 1 } },
  });
  const s4bTravelGate = SELL.getStarProductSellGate(s4bTravelState, 'SP01', 1);
  check(s4bTravelGate.ok === false && /跃迁中/.test(s4bTravelGate.reason || '')
    && s4bTravelGate.reason === ACCESS.tradeHereBlock(s4bTravelState.ships[0]),
  '跃迁中（travelTurnsRemaining>0）→ 拒绝，中文原因与 tradeHereBlock 同源');

  const s4bBadCases = [
    ['未知产品 SP99', 'SP99', 1],
    ['特材 M01', 'M01', 1],
    ['基础原料 carbon', 'carbon', 1],
    ['星产 frost_crystal', 'frost_crystal', 1],
    ['数量 0', 'SP01', 0],
    ['数量负数', 'SP01', -1],
    ['数量小数', 'SP01', 1.5],
    ['数量 NaN', 'SP01', NaN],
    ['数量 Infinity', 'SP01', Infinity],
    ['超库存 11', 'SP01', 11],
  ];
  const s4bBeforeBad = J(s4bPriceState);
  let s4bBadGateOk = true;
  let s4bBadApplyOk = true;
  const s4bBadDetail = [];
  for (const [label, pid, qty] of s4bBadCases) {
    const gate = SELL.getStarProductSellGate(s4bPriceState, pid, qty);
    const applied = SELL.applySellStarProduct(s4bPriceState, pid, qty);
    if (!(gate.ok === false && typeof gate.reason === 'string' && /[\u4e00-\u9fff]/.test(gate.reason))) {
      s4bBadGateOk = false; s4bBadDetail.push('gate ' + label);
    }
    if (!(applied.result.success === false && typeof applied.result.message === 'string' && /[\u4e00-\u9fff]/.test(applied.result.message)
      && applied.state === s4bPriceState)) {
      s4bBadApplyOk = false; s4bBadDetail.push('apply ' + label);
    }
  }
  check(s4bBadGateOk, '非法出口（未知/特材/0/负/小数/NaN/Infinity/超库存）gate 全部拒绝并给中文原因', s4bBadDetail.join(','));
  check(s4bBadApplyOk && J(s4bPriceState) === s4bBeforeBad,
    '上述非法出口 applySellStarProduct 全部失败、原 state 同引用、库存/金币/流水一字节未改');
  check(/库存不足/.test(SELL.getStarProductSellGate(s4bPriceState, 'SP01', 11).reason || '')
    && /现有 10，需要 11/.test(SELL.getStarProductSellGate(s4bPriceState, 'SP01', 11).reason || ''),
  '超库存原因复用星工缺料口径（含现有 10 / 需要 11）');

  const s4bSellBase = s4bState({
    industry: s4bPriced,
    ship: s4bBuffedShip,
    top: { factionReputation: { [hereFid]: -100 }, sellDemands: { [hereFid]: 0 } },
  });
  const s4bSellUnit = SELL.getStarProductSellUnitPrice(s4bSellBase, 'SP01');
  const s4bSellRev = s4bSellUnit * 4;
  const s4bSellBefore = J(s4bSellBase);
  const s4bSold = SELL.applySellStarProduct(s4bSellBase, 'SP01', 4);
  check(s4bSold.result.success === true && /星工出口/.test(s4bSold.result.message) && s4bSold.result.message.includes(String(s4bSellRev)),
    '出售 4 件成功，返回中文成功文案且含到账金额', s4bSold.result.message);
  check(s4bSold.state !== s4bSellBase && s4bSold.state.ships !== s4bSellBase.ships
    && s4bSold.state.ships[0] !== s4bSellBase.ships[0]
    && s4bSold.state.starIndustry !== s4bSellBase.starIndustry
    && s4bSold.state.starIndustry.products !== s4bSellBase.starIndustry.products,
  '成功返回新 state / 新 ships / 新 ship / 新 starIndustry / 新 products（不 mutate）');
  check(J(s4bSellBase) === s4bSellBefore, '成功出售后入参 state 一字节未改');
  const s4bBankruptBase = {
    ...s4bSellBase,
    ships: s4bSellBase.ships.map((s, i) => (i === 0 ? { ...s, gold: -1, bankrupt: true } : s)),
  };
  const s4bBankruptSold = SELL.applySellStarProduct(s4bBankruptBase, 'SP01', 1);
  check(s4bBankruptSold.result.success === true
    && s4bBankruptSold.state.ships[0].gold > 0
    && s4bBankruptSold.state.ships[0].bankrupt === false,
  '星工出口使金币回正时与普通产品销售同口径：解除 bankrupt 标记');
  const s4bSoldShip = s4bSold.state.ships[0];
  check(s4bSoldShip.gold === s4bSellBase.ships[0].gold + s4bSellRev && Number.isInteger(s4bSellRev),
    '金币增加 = 单价 × 数量（当前行情 50001 × 1.45 × 4）');
  check(s4bSold.state.starIndustry.products.SP01 === 6 && s4bSold.state.starIndustry.products.SP24 === 3
    && s4bSold.state.starIndustry.materials === s4bSellBase.starIndustry.materials
    && eq(s4bSold.state.starIndustry.materials, s4bSellBase.starIndustry.materials),
  '只扣 SP01 4 件（10→6），其它 SP / 特材库存原样');
  check(s4bSold.state.starIndustry.productPrices === s4bSellBase.starIndustry.productPrices
    && s4bSold.state.starIndustry.codex === s4bSellBase.starIndustry.codex
    && eq(s4bSold.state.starIndustry.codex, s4bSellBase.starIndustry.codex)
    && s4bSold.state.starIndustry.lines === s4bSellBase.starIndustry.lines,
  '出售不改 productPrices / codex / lines（原引用与值均不变）');
  const s4bLog0 = s4bSoldShip.goldLog[0];
  check(s4bSoldShip.goldLog.length === s4bSellBase.ships[0].goldLog.length + 1
    && s4bLog0.amount === s4bSellRev && s4bLog0.balanceAfter === s4bSoldShip.gold
    && s4bLog0.turn === s4bSellBase.turn && /星工出口/.test(s4bLog0.reason)
    && s4bLog0.reason.includes(ST.STAR_PRODUCT_BY_ID.SP01.name) && /×4$/.test(s4bLog0.reason),
  'pushGoldLog：正数金额 = 到账、余额 balanceAfter = 改后金币、回合正确、原因含物品名与数量', J(s4bLog0));
  check(s4bSold.state.factionReputation === s4bSellBase.factionReputation
    && s4bSold.state.sellDemands === s4bSellBase.sellDemands
    && s4bSold.state.factionSellMultipliers === s4bSellBase.factionSellMultipliers
    && s4bSold.state.starIndustry.materials === s4bSellBase.starIndustry.materials
    && s4bSold.state.ships[0].tradeStatus === s4bSellBase.ships[0].tradeStatus,
  '出售不动声望 / sellDemands / 势力售价乘数 / 特产库存（tradeStatus）/ 特材库存（除 ships 与 starIndustry 外全部保留原引用）');

  const s4bSellAll = SELL.applySellStarProduct(s4bSold.state, 'SP01', 6);
  check(s4bSellAll.result.success === true && s4bSellAll.state.starIndustry.products.SP01 === 0
    && s4bSellAll.state.ships[0].gold === s4bSold.state.ships[0].gold + s4bSellUnit * 6,
  '可一直卖到库存 0（10 件分两次卖完），sellDemands=0 不设上限');
  const s4bSellZeroAgain = SELL.applySellStarProduct(s4bSellAll.state, 'SP01', 1);
  check(s4bSellZeroAgain.result.success === false && /库存不足/.test(s4bSellZeroAgain.result.message)
    && s4bSellZeroAgain.state === s4bSellAll.state && s4bSellAll.state.starIndustry.products.SP01 === 0,
  '库存为 0 后不能再卖（拒绝且不产生负数）');

  const s4bMassInd = s4bInd({
    products: { SP08: 1000 },
    productPrices: { ...S.createInitialStarIndustryState().productPrices, SP08: 160000 },
  });
  const s4bMassState = s4bState({ industry: s4bMassInd, top: { sellDemands: { [hereFid]: 5 } } });
  const s4bMassRev = SELL.getStarProductSellUnitPrice(s4bMassState, 'SP08') * 1000;
  const s4bMass = SELL.applySellStarProduct(s4bMassState, 'SP08', 1000);
  check(s4bMass.result.success === true && s4bMass.state.starIndustry.products.SP08 === 0
    && s4bMass.state.ships[0].gold === s4bMassState.ships[0].gold + s4bMassRev
    && s4bMass.state.sellDemands === s4bMassState.sellDemands,
  '无出售数量/需求上限：sellDemands=5 仍可一次卖 1000 件到库存 0，需求表原样不动');
  check(SELL.getStarProductSellRevenue(s4bMassState, 'SP08', 1000) === s4bMassRev
    && SELL.getStarProductSellRevenue(s4bMassState, 'SP08', 0) === 0
    && SELL.getStarProductSellRevenue(s4bMassState, 'SP08', -3) === 0
    && SELL.getStarProductSellRevenue(s4bMassState, 'SP08', 1.5) === 0
    && SELL.getStarProductSellRevenue(s4bMassState, 'SP99', 2) === 0,
  'getStarProductSellRevenue = 单价×数量；非法数量/未知 SP 返回 0');
  check(SELL.getStarProductSellGate(s4bPriceState, 'M01', 1).ok === false
    && s4bSold.state.starIndustry.materials.M01 === 4,
  '特材 M01 不归星工出口（即使 materials 有库存也拒绝），卖 SP 后特材仍为 4');

  // --------------------------------------------------------------------------
  console.log('\n[29] 阶段4B · 总资产计星工库存（基准价 J，不用行情价、不计卖价加成）');
  const s4bAssetBase = makeGame({});
  const s4bAssetShip = { ...s4bAssetBase.ships[0], sellPriceBonus: 0.5, sellBonuses: [{ bonus: 100 }], allianceRounds: 3 };
  const s4bAssetStocks = s4bAssetBase.stocks;
  const s4bAssetMats = s4bAssetBase.materials;
  const s4bAssetProds = s4bAssetBase.products;
  const s4bAssetsOld4 = ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds);
  const s4bAssetsOld5 = ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {});
  const s4bAssetsUndef6 = ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, undefined);
  const s4bAssetsEmpty = ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bInit);
  check(s4bAssetsOld4 === s4bAssetsOld5 && s4bAssetsOld5 === s4bAssetsUndef6 && s4bAssetsOld5 === s4bAssetsEmpty,
    '5 参旧调用 / 第 6 参 undefined / 空星工仓库 → 总资产与旧值完全相同');
  const s4bAssetInd = s4bInd({
    materials: { M01: 2, M16: 3 },
    products: { SP01: 4, SP24: 2 },
    productPrices: Object.fromEntries(productIds.map((id) => [id, 999999999])),
  });
  const s4bStarVal = ST.STAR_RECIPE_BY_ID.M01.basePrice * 2 + ST.STAR_RECIPE_BY_ID.M16.basePrice * 3
    + ST.STAR_RECIPE_BY_ID.SP01.basePrice * 4 + ST.STAR_RECIPE_BY_ID.SP24.basePrice * 2;
  const s4bAssetsWithStar = ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bAssetInd);
  check(s4bAssetsWithStar === s4bAssetsOld5 + s4bStarVal,
    '星工仓库计入 = 旧总资产 + ΣbasePrice×持有量（M01×2 + M16×3 + SP01×4 + SP24×2）',
    s4bAssetsWithStar + ' vs ' + s4bAssetsOld5 + '+' + s4bStarVal);
  check(Number.isInteger(s4bAssetsWithStar) && s4bAssetsWithStar === Math.round(s4bAssetsOld5 + s4bStarVal), '返回 Math.round 的整数');
  const s4bAssetIndLow = { ...s4bAssetInd, productPrices: Object.fromEntries(productIds.map((id) => [id, 10])) };
  check(ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bAssetIndLow) === s4bAssetsWithStar,
    '改 productPrices（全 10 / 全 999999999）→ 总资产完全不变（不计行情价，也不把 productPrices 当库存）');
  const s4bPricesOnly = s4bInd({ productPrices: Object.fromEntries(productIds.map((id) => [id, 999999999])) });
  check(ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bPricesOnly) === s4bAssetsOld5,
    '只有 productPrices、无库存 → 不额外计入任何资产');
  check(ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, {
    ...s4bInit,
    materials: { M01: NaN, M02: -5, M03: '9', M04: Infinity },
    products: { SP01: -2, SP02: null },
  }) === s4bAssetsOld5
    && ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, { productPrices: { SP01: 123 } }) === s4bAssetsOld5,
  '非法数量（NaN/负/字符串/Infinity/null）与缺 materials/products 账本按 0 计，不崩且等于旧资产');
  check(ASSETS.getShipTotalAssets(s4bAssetShip, s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bAssetInd)
    === ASSETS.getShipTotalAssets(s4bAssetBase.ships[0], s4bAssetStocks, s4bAssetMats, s4bAssetProds, {}, s4bAssetInd),
  '总资产口径不吃 ship 卖价加成（sellPriceBonus / sellBonuses / allianceRounds 不同，总资产一致）');

  // --------------------------------------------------------------------------
  console.log('\n[30] 阶段4B · processShipTurn 股息 / 誊录仪自动含星工库存（共享 getShipTotalAssets）');
  const s4bTurnState = makeGame({});
  const s4bTurnShip = s4bTurnState.ships[0];
  const s4bTurnInd = s4bInd({ materials: { M01: 2, M24: 1 }, products: { SP01: 10, SP24: 2 } });
  const s4bTurnOldAssets = ASSETS.getShipTotalAssets(s4bTurnShip, s4bTurnState.stocks, s4bTurnState.materials, s4bTurnState.products, {});
  const s4bTurnStarAssets = ASSETS.getShipTotalAssets(s4bTurnShip, s4bTurnState.stocks, s4bTurnState.materials, s4bTurnState.products, {}, s4bTurnInd) - s4bTurnOldAssets;
  const s4bTurnCall = (ship, industry) => withRandomSeq([0.5], () => SHIPTURN.processShipTurn(
    clone(ship), s4bTurnState.turn, s4bTurnState.stocks, s4bTurnState.materials, s4bTurnState.products, {}, industry
  )).value;
  const s4bTurnNoStar = s4bTurnCall(s4bTurnShip, undefined);
  const s4bTurnNo7 = s4bTurnCall(s4bTurnShip);
  const s4bTurnStar = s4bTurnCall(s4bTurnShip, s4bTurnInd);
  check(s4bTurnNoStar.gold === s4bTurnNo7.gold, 'processShipTurn 不传第 7 参 / 传 undefined → 金币与旧口径完全相同');
  const s4bDivNoStar = SHIP_INCOME.getAssetPercentIncome(s4bTurnOldAssets);
  const s4bDivStar = SHIP_INCOME.getAssetPercentIncome(s4bTurnOldAssets + s4bTurnStarAssets);
  check(s4bTurnStar.gold - s4bTurnNoStar.gold === s4bDivStar - s4bDivNoStar && s4bDivStar > s4bDivNoStar,
    '万众一心股息：传入星工仓库后总资产=旧总资产+ΣbasePrice×库存，股息增量=floor((旧+星工)×1%)−floor(旧×1%)',
    s4bTurnNoStar.gold + '→' + s4bTurnStar.gold);
  check(s4bTurnStar.goldLog[0].reason === '万众一心股息' && s4bTurnStar.goldLog[0].amount === s4bDivStar
    && s4bTurnStar.goldLog[0].balanceAfter === s4bTurnStar.gold,
  '股息流水：金额 = floor(含星工库存总资产×1%)、余额为改后金币（同一次 getShipTotalAssets）');

  const s4bRelicBaseShip = { ...s4bTurnShip, id: 99999, relics: [{ id: RELICS.RELIC_TRANSCRIBER }] };
  const s4bRelicNoStar = s4bTurnCall(s4bRelicBaseShip, undefined);
  const s4bRelicStar = s4bTurnCall(s4bRelicBaseShip, s4bTurnInd);
  check(s4bRelicNoStar.gold === s4bTurnNoStar.gold,
    '誊录仪夹具：去掉万众一心（id 非 UNITY）且无星工库存 → 与旧口径对比基准相同');
  check(s4bRelicStar.gold - s4bRelicNoStar.gold === s4bDivStar - s4bDivNoStar
    && s4bRelicStar.goldLog[0].reason === '遗物「誊录仪」收益' && s4bRelicStar.goldLog[0].amount === s4bDivStar
    && s4bRelicStar.goldLog[0].balanceAfter === s4bRelicStar.gold,
  '遗物「誊录仪」：同样经共享总资产含星工库存，到账 = floor((旧总资产+星工资产)×1%)');

  const shipTurnSrc = readSrc('src/lib/turn/shipTurn.ts');
  check(/import type \{ StarIndustryState \} from '@\/types\/starTech';/.test(shipTurnSrc)
    && /export function processShipTurn\([\s\S]*?starIndustry\?: StarIndustryState[\s\S]*?\): Mothership/.test(shipTurnSrc),
  'shipTurn：processShipTurn 第 7 参 starIndustry?: StarIndustryState；旧调用可不传');
  const s4bShipTurnCalls = shipTurnSrc.split('getShipTotalAssets(s, stocks, mats, prods, planetGoods, starIndustry)').length - 1;
  check(s4bShipTurnCalls === 2
    && /if \(s\.id === MOTHERSHIP_ID_UNITY\) \{[\s\S]{0,250}?getShipTotalAssets\(s, stocks, mats, prods, planetGoods, starIndustry\)/.test(shipTurnSrc)
    && /relics\.some\(\(r\) => r\.id === RELIC_TRANSCRIBER\)\) \{[\s\S]{0,300}?getShipTotalAssets\(s, stocks, mats, prods, planetGoods, starIndustry\)/.test(shipTurnSrc),
  'shipTurn 两处股息 / 誊录仪都调 getShipTotalAssets(..., planetGoods, starIndustry)（共享唯一总资产口径，无第二份算法）');
  check(/processShipTurn\(\s*ship, prev\.turn, stocks, mats, prods, prev\.mining\.goods, prev\.starIndustry,?\s*\)/.test(useTurnSrc),
    'useTurn 的 processShipTurn(...) 调用传 prev.starIndustry（第 7 参）');

  const gameStateSrc = readSrc('src/hooks/useGameState.ts');
  check(/getShipTotalAssets\(ship, gameState\.stocks, gameState\.materials, gameState\.products, gameState\.mining\.goods, gameState\.starIndustry\)/.test(gameStateSrc)
    && /\[gameState\.stocks, gameState\.materials, gameState\.products, gameState\.mining\.goods, gameState\.starIndustry\]/.test(gameStateSrc),
  'useGameState.computeShipAssets wrapper：第 6 参 gameState.starIndustry 且进 useCallback 依赖（总览即含星工库存）');

  // --------------------------------------------------------------------------
  console.log('\n[31] 阶段4B · hook 接线（useTrade.sellStarProduct + useStableActions；TradePanel 接线见 [36]）');
  const tradeSrc = readSrc('src/hooks/useTrade.ts');
  check(/import type \{ StarProductId \} from '@\/types\/starTech';/.test(tradeSrc)
    && /import \{ applySellStarProduct \} from '@\/lib\/starTech\/sell';/.test(tradeSrc),
  'useTrade 引入 StarProductId 与纯函数 applySellStarProduct（结算逻辑不在 hook 重抄）');
  check(/const sellStarProduct = useCallback\([\s\S]{0,1200}?applySellStarProduct\(prev, productId, quantity\)/.test(tradeSrc)
    && /return \{ travelToNode, buySpecialty, sellSpecialty, exploreFaction, investFaction, gatherIntel, acceptContract, completeContract, blackMarketBuy, sellStarProduct \};/.test(tradeSrc),
  'useTrade.sellStarProduct(productId, quantity)：FUNCTIONAL_UPDATE updater 调 applySellStarProduct 并随 hook 返回');
  check(/const \{ travelToNode, buySpecialty, sellSpecialty, exploreFaction, investFaction, gatherIntel, acceptContract, completeContract, blackMarketBuy, sellStarProduct \} = useTrade\(/.test(gameStateSrc),
    'useGameState 从 useTrade 解构 sellStarProduct');
  const s4bStableStart = gameStateSrc.indexOf('const actions = useStableActions({');
  const s4bStableEnd = gameStateSrc.indexOf('\n  });', s4bStableStart);
  const s4bStableSrc = s4bStableStart >= 0 ? gameStateSrc.slice(s4bStableStart, s4bStableEnd) : '';
  check(s4bStableSrc.length > 0 && /\bsellStarProduct,/.test(s4bStableSrc) && /\.\.\.actions/.test(gameStateSrc),
    'useGameState 的 useStableActions({...}) 含 sellStarProduct 并随 ...actions 暴露（阶段5 UI 用稳定引用）');
  const sellFnStart = tradeSrc.indexOf('const sellStarProduct = useCallback(');
  const sellFnEnd = tradeSrc.indexOf('return { travelToNode', sellFnStart);
  const sellFnSrc = tradeSrc.slice(sellFnStart, sellFnEnd);
  check(sellFnSrc.length > 0 && !/sellDemands|checkRepBlock|factionSellMultipliers|getSellPrice\(/.test(sellFnSrc),
    'useTrade.sellStarProduct 自身不读声望 / 需求 / 势力乘数（全部交给 sell.ts 的 tradeHereBlock + getProductSellUnitPrice 口径）');
  check(!/sellStarProduct\s*\(/.test(readSrc('src/components/TradePanel.tsx'))
    && readSrc('src/components/TradePanel.tsx').includes('onSellStarProduct'),
  '4B 时 TradePanel 未直接调用 sellStarProduct；阶段5B2 起只通过 onSellStarProduct 稳定回调接线（见 [36]）');

  // ==========================================================================
  console.log('\n[32] 阶段5A · useStarTech 四动作（供电门先判）/ useStableActions / 稳定 props');
  const s5aHookSrc = readSrc('src/hooks/useStarTech.ts');
  const s5aPanelSrc = readSrc('src/components/starTech/StarTechPanel.tsx');
  const s5aArtSrc = readSrc('src/components/starTech/StarArt.tsx');
  const s5aAppSrc = readSrc('src/App.tsx');
  const s5aScreenSrc = screenSrc;

  check(/export interface StarTechActionFeedback \{[\s\S]*?success: boolean;[\s\S]*?message: string;/.test(s5aHookSrc)
    && /export interface UseStarTechReturn \{[\s\S]*?starSetRecipe:[\s\S]*?starStartBatch:[\s\S]*?starStopLine:[\s\S]*?starStopAll:[\s\S]*?\}/.test(s5aHookSrc)
    && /export function useStarTech\([\s\S]*?\): UseStarTechReturn \{/.test(s5aHookSrc),
  'useStarTech.ts：导出 StarTechActionFeedback + UseStarTechReturn（四动作显式返回类型），hook 返回类型明确');
  check(
    /import \{ getStarStartGate \} from '@\/lib\/starTech\/powerGate';/.test(s5aHookSrc)
    && /starSetRecipe as applyStarSetRecipe/.test(s5aHookSrc)
    && /starStartBatch as applyStarStartBatch/.test(s5aHookSrc)
    && /starStopLine as applyStarStopLine/.test(s5aHookSrc)
    && /starStopAll as applyStarStopAll/.test(s5aHookSrc),
  'useStarTech：getStarStartGate + 四个纯函数别名导入（turn.ts 的 starSetRecipe/starStartBatch/starStopLine/starStopAll）');

  const s5aStartCallbackStart = s5aHookSrc.indexOf('const starStartBatch = useCallback(');
  const s5aStartCallbackEnd = s5aHookSrc.indexOf('const starSetLineMode = useCallback(', s5aStartCallbackStart);
  const s5aStartCallbackSrc = s5aStartCallbackStart >= 0
    ? s5aHookSrc.slice(s5aStartCallbackStart, s5aStartCallbackEnd)
    : '';
  const s5aGatePos = s5aStartCallbackSrc.indexOf('getStarStartGate(prev, uid, recipeId, mode)');
  const s5aStartApplyPos = s5aStartCallbackSrc.indexOf('applyStarStartBatch(prev, uid, recipeId, mode)');
  check(s5aGatePos >= 0 && s5aStartApplyPos > s5aGatePos
    && /if \(!gate\.ok\) return \{ success: false, message: gate\.reason \};/.test(s5aStartCallbackSrc)
    && /if \(!applied\.ok\) return \{ success: false, message: applied\.reason \};/.test(s5aStartCallbackSrc)
    && s5aStartCallbackSrc.includes('const latestGate = getStarStartGate(cur, uid, recipeId, mode);')
    && s5aStartCallbackSrc.includes('const latest = applyStarStartBatch(cur, uid, recipeId, mode);'),
  'hook.starStartBatch：dispatch 前用当前 state 同步预演 getStarStartGate(prev…)+applyStarStartBatch(prev…) 生成回执；updater 内对 cur 再过供电门/纯函数重验后落状态（避免异步 updater 造成误报失败或重复开工）');
  check(/success: true,[\s\S]{0,240}?已开始(?:连产|单批)/.test(s5aStartCallbackSrc),
  'hook.starStartBatch：成功 message 区分单批/连产；失败回执取 gate.reason / applied.reason（不再读 dispatch updater 里的事后变量）');
  check((s5aHookSrc.match(/useCallback\(/g) || []).length === 5
    && (s5aHookSrc.match(/\[dispatch\]/g) || []).length === 5,
  'useStarTech 五个 action（含 starSetLineMode）全部 useCallback([dispatch])（逐项计数 5/5）');
  check(/已全部停机（当前批完成后生效）/.test(s5aHookSrc)
    && /已选择配方「\$\{getStarRecipeName\(recipeId\)\}」/.test(s5aHookSrc)
    && /已开始单批：「\$\{getStarRecipeName\(recipeId\)\}」/.test(s5aHookSrc)
    && /已停机：当前批完成后生效/.test(s5aHookSrc)
    && /已改为单批：当前批完成后停机/.test(s5aHookSrc)
    && /已改为连产：当前批完成后继续/.test(s5aHookSrc),
  'useStarTech 成功回执：选择配方/单批/连产只给中文配方名；停机 / 全部停机 / 在制切换单批·连产都给明确中文反馈，失败回执取纯函数 reason');

  check(/import \{ useStarTech \} from '\.\/useStarTech';/.test(gameStateSrc)
    && /const \{ starSetRecipe, starStartBatch, starSetLineMode, starStopLine, starStopAll \} = useStarTech\(gameState, dispatch\);/.test(gameStateSrc),
  'useGameState：import useStarTech，并从 useStarTech(gameState, dispatch) 解构五个 action（useStarTech 用 stateRef 读最新 state 做同步回执）');
  const s5aActionsStart = gameStateSrc.indexOf('const actions = useStableActions({');
  const s5aActionsEnd = gameStateSrc.indexOf('\n  });', s5aActionsStart);
  const s5aActionsSrc = s5aActionsStart >= 0 ? gameStateSrc.slice(s5aActionsStart, s5aActionsEnd) : '';
  check(s5aActionsSrc.length > 0
    && ['starSetRecipe', 'starStartBatch', 'starSetLineMode', 'starStopLine', 'starStopAll'].every((name) => new RegExp('\\b' + name + ',').test(s5aActionsSrc))
    && /\.\.\.actions/.test(gameStateSrc),
  'useGameState 的 useStableActions({...}) 包含星工五动作（含 starSetLineMode），并随 ...actions 对外返回稳定引用');

  const s5aAppDestructure = s5aAppSrc.slice(s5aAppSrc.indexOf('function App()'), s5aAppSrc.indexOf('} = useGameState();'));
  check(['starSetRecipe', 'starStartBatch', 'starStopLine', 'starStopAll'].every((name) => new RegExp('\\b' + name + ',').test(s5aAppDestructure)),
    'App.tsx：从 useGameState() 解构 starSetRecipe / starStartBatch / starStopLine / starStopAll');
  check(s5aAppSrc.includes('onStarSetRecipe={starSetRecipe}')
    && s5aAppSrc.includes('onStarStartBatch={starStartBatch}')
    && s5aAppSrc.includes('onStarStopLine={starStopLine}')
    && s5aAppSrc.includes('onStarStopAll={starStopAll}'),
  'App.tsx：四个 action 原样作为 onStarSetRecipe / onStarStartBatch / onStarStopLine / onStarStopAll 传给 GameScreen');
  check(/interface GameScreenProps \{[\s\S]*?onStarSetRecipe:[\s\S]*?onStarStartBatch:[\s\S]*?onStarStopLine:[\s\S]*?onStarStopAll:/.test(s5aScreenSrc)
    && (() => {
      const paramsStart = s5aScreenSrc.indexOf('export default function GameScreen({');
      const params = s5aScreenSrc.slice(paramsStart, s5aScreenSrc.indexOf('}: GameScreenProps) {', paramsStart));
      return ['onStarSetRecipe', 'onStarStartBatch', 'onStarStopLine', 'onStarStopAll'].every((name) => params.includes(name + ','));
    })(),
  'GameScreenProps 补四个 onStar* 回调类型，GameScreen 形参逐个解构');
  const s5aPanelOpenTag = (s5aScreenSrc.match(/<StarTechPanel\b[\s\S]*?\/>/) || [''])[0];
  check(s5aPanelOpenTag.length > 0 && !s5aPanelOpenTag.includes('=>')
    && s5aPanelOpenTag.includes('gameState={gameState}')
    && s5aPanelOpenTag.includes('onSetRecipe={onStarSetRecipe}')
    && s5aPanelOpenTag.includes('onStartBatch={onStarStartBatch}')
    && s5aPanelOpenTag.includes('onStopLine={onStarStopLine}')
    && s5aPanelOpenTag.includes('onStopAll={onStarStopAll}'),
  'GameScreen → StarTechPanel：gameState 与四个回调均为直接引用（无 inline arrow，不击穿 memo）');
  check(s5aAppSrc.includes('sellStarProduct') && s5aScreenSrc.includes('sellStarProduct')
    && !s5aPanelSrc.includes('sellStarProduct'),
  '阶段5A 的 StarTechPanel 不卖货（仓库只读）；阶段5B2 已把 sellStarProduct 接到 App / GameScreen 的星工出口');

  // ==========================================================================
  console.log('\n[33] 阶段5A · 星工制造顶层页签（位置 / 数量 / 手机底栏全渲染）');
  check(/type TabId = [^;]*'starTech'[^;]*;/.test(s5aScreenSrc),
    'GameScreen TabId 联合类型包含 starTech');
  const s5aTabsStart = s5aScreenSrc.indexOf('const tabs:');
  const s5aTabsEnd = s5aScreenSrc.indexOf('\n];', s5aTabsStart);
  const s5aTabsSrc = s5aTabsStart >= 0 ? s5aScreenSrc.slice(s5aTabsStart, s5aTabsEnd) : '';
  const s5aProdPos = s5aTabsSrc.indexOf("{ id: 'production'");
  const s5aStarPos = s5aTabsSrc.indexOf("{ id: 'starTech'");
  const s5aProductsPos = s5aTabsSrc.indexOf("{ id: 'products'");
  check(s5aProdPos >= 0 && s5aStarPos > s5aProdPos && s5aProductsPos > s5aStarPos,
    'tabs 顺序：production → starTech → products（紧邻插入，未改其它页签顺序）');
  check(s5aTabsSrc.includes("{ id: 'starTech', label: '星工制造', shortLabel: '星工', icon: Atom }"),
    'tabs 新项：id starTech / label 星工制造 / shortLabel 星工 / 已安装 lucide Atom');
  check((s5aTabsSrc.match(/\{ id: '/g) || []).length === 18,
    'tabs 数组共 18 项（原 17 + 星工制造）', String((s5aTabsSrc.match(/\{ id: '/g) || []).length));
  check((s5aScreenSrc.match(/\{tabs\.map\(/g) || []).length === 2
    && !/\{tabs\.slice/.test(s5aScreenSrc)
    && !/\btabs\.length\b/.test(s5aScreenSrc),
  '桌面侧栏 + 手机底栏共用 tabs 全量 map（2 处），无 tabs.slice / tabs.length 截断');
  check(s5aScreenSrc.includes('w-14 shrink-0') && s5aScreenSrc.includes('overflow-x-auto'),
    '手机底栏仍为 w-14 shrink-0 + overflow-x-auto 单行横向滚动（全部渲染）');
  check(s5aScreenSrc.includes("useState<TabId>('overview')")
    && /<div className=\{activeTab === 'starTech' \? '' : 'hidden'\}>[\s\S]{0,500}?<StarTechPanel\b/.test(s5aScreenSrc),
  '默认 activeTab 仍为 overview；starTech 页用 hidden div 常驻挂载 StarTechPanel（不条件渲染）');
  check(!s5aScreenSrc.includes('17 个页签') && !s5aScreenSrc.includes('15 个页签')
    && s5aScreenSrc.includes('18 个页签') && s5aScreenSrc.includes('16 个页签'),
  '页签数量注释已同步：18 个页签常驻 / 手机底栏 16 个可滚动页签');
  check(!/<ErrorBoundary[^>]*key=\{activeTab\}/.test(s5aScreenSrc),
    'ErrorBoundary 未加 key={activeTab}（切页不卸载页签子树）');

  // ==========================================================================
  console.log('\n[34] 阶段5A · StarTechPanel 三视图（生产线 / 仓库 / 图谱）与美术占位尺寸');
  check(/export default memo\(StarTechPanel\);/.test(s5aPanelSrc),
    'StarTechPanel 默认 export default memo(StarTechPanel)');
  check((s5aPanelSrc.match(/useState[<(]/g) || []).length === 10
    && s5aPanelSrc.includes("useState<LineFilter>('all')")
    && s5aPanelSrc.includes('useState<string | null>(null)')
    && s5aPanelSrc.includes('useState(false)')
    && s5aPanelSrc.includes("useState<StarTechMainView>('lines')")
    && s5aPanelSrc.includes("useState<WarehouseCategoryId>('m1')")
    && s5aPanelSrc.includes("useState<StarProductId>('SP01')")
    && s5aPanelSrc.includes('useState<StarRecipeId | null>(null)')
    && s5aPanelSrc.includes("document.body.style.overflow = 'hidden'")
    && s5aPanelSrc.includes("window.addEventListener('keydown', onKeyDown)"),
  'StarTechPanel 的 10 个 state 全是 UI 态（原 8 个选择/提示/抽屉状态 + 图谱确认制造配方/错误提示）；滚动锁、焦点归还与 Esc 关闭仍走 effect');

  const s5aViewTabsBlock = s5aPanelSrc.slice(
    s5aPanelSrc.indexOf('const STAR_TECH_VIEW_TABS'),
    s5aPanelSrc.indexOf('const STAR_WAREHOUSE_CATEGORIES'),
  );
  check(['生产线', '仓库', '图谱'].every((label) => s5aViewTabsBlock.includes(`label: '${label}'`))
    && s5aViewTabsBlock.includes("id: 'lines'")
    && s5aViewTabsBlock.includes("id: 'warehouse'")
    && s5aViewTabsBlock.includes("id: 'codex'"),
  '三内标签文案与 id：生产线(lines) / 仓库(warehouse) / 图谱(codex)');
  check(s5aPanelSrc.includes("lines: activeEntries.length")
    && s5aPanelSrc.includes('warehouse: warehouseCount')
    && s5aPanelSrc.includes('codex: STAR_PRODUCTS.length')
    && s5aPanelSrc.includes('const warehouseCount = STAR_MATERIALS.length + STAR_PRODUCTS.length;'),
  '内标签数量：生产线=已建成产线数、仓库=48、图谱=24（由数据长度计算）');
  check(s5aPanelSrc.includes('星工库存') && s5aPanelSrc.includes('getStarInventoryTotal(gameState)')
    && s5aPanelSrc.includes('gameState.starIndustry.materials') && s5aPanelSrc.includes('gameState.starIndustry.products'),
  '顶部提示「星工库存 N 件」= materials + products 库存求和（只读）');
  check(s5aPanelSrc.includes('const LINE_FILTERS')
    && ['全部', '运行中', '等待', '异常', '停机'].every((label) => s5aPanelSrc.includes(`label: '${label}'`))
    && s5aPanelSrc.includes('lineGroupCounts[getLineFilterGroup(item)]++')
    && s5aPanelSrc.includes("if (view.paused) return 'paused'")
    && s5aPanelSrc.includes("if (view.status === 'continuous-waiting') return 'waiting'")
    && s5aPanelSrc.includes("if (view.inProduction) return 'running'")
    && s5aPanelSrc.includes("return 'stopped'")
    && s5aPanelSrc.includes('onClick={() => chooseLineFilter(filter.id)}'),
  '生产线顶部是可用于筛选的聚合计数：全部 / 运行中 / 等待 / 异常 / 停机；paused/waiting/inProduction/stopped 分组互斥覆盖全部活跃视图状态');
  check(s5aPanelSrc.includes('全部停机（完成当前批）')
    && s5aPanelSrc.includes('onClick={() => showFeedback(onStopAll())}')
    && s5aPanelSrc.includes('disabled={!hasRunningLine}')
    && s5aPanelSrc.includes("Object.values(gameState.starIndustry.lines).some((line) => line.mode !== 'stop')"),
  '全局「全部停机（完成当前批）」调 onStopAll；无任何 line.mode !== stop 时 disabled');
  check(s5aPanelSrc.includes('<StarTechGuide hasColony={hasColony} />')
    && s5aPanelSrc.includes('entries.length === 0 ?')
    && s5aPanelSrc.includes('T47') && s5aPanelSrc.includes('T48')
    && s5aPanelSrc.includes('B45') && s5aPanelSrc.includes('B46')
    && s5aPanelSrc.includes('殖民 → 科研') && s5aPanelSrc.includes('殖民 → 建筑'),
  '无殖民地 / 无星工建筑 → 向导弹（殖民→科研 T47/T48… → 殖民→建筑 B45/B46…）；无 entries 不崩');

  // 建造中卡片的目标工期：与 colonyTurn 完工判定同源（含星球修正 + 育幼温室 B40 的 −1 回合），
  // 曾直接显示 def.buildTurns 的基线 → 面板分母偏大、实际提前一回合完工。
  check(s5aPanelSrc.includes("import { getBuildingTurns } from '@/lib/colony/costs';")
    && s5aPanelSrc.includes('function getStarBuildingTargetTurns(gameState: GameState, def: BuildingDef): number')
    && s5aPanelSrc.includes('return colony ? getBuildingTurns(def, colony) : Math.max(1, def.buildTurns);')
    && (s5aPanelSrc.match(/getStarBuildingTargetTurns\(/g) || []).length === 3
    && !s5aPanelSrc.includes('Math.max(1, entry.def.buildTurns)')
    && s5aPanelSrc.includes('建造进度 {done}/{turns} 回合'),
  '建造中卡片（详细卡/紧凑行）的目标工期走 costs.getBuildingTurns（含育幼温室 B40 减免），不再直接显示 def.buildTurns');

  // 生产线卡片：顺序、编号、岗位、耗电、三门模式、配方、进度、投入、状态、产出
  check(s5aPanelSrc.includes('indexed.sort((a, b) => STAR_BUILDING_IDS.indexOf(a.defId) - STAR_BUILDING_IDS.indexOf(b.defId));')
    && s5aPanelSrc.includes('const ordinal = (seen[defId] ?? 0) + 1;')
    && s5aPanelSrc.includes("const isFurnace = defId === 'B45' || defId === 'B46';")
    && s5aPanelSrc.includes('号炉'),
  '生产线按 B45→B54 排序；同型多实例按 buildings 原顺序（稳定排序）编号 1号炉/2号炉，逐座卡');
  const s5aModesBlock = s5aPanelSrc.slice(
    s5aPanelSrc.indexOf('const MODE_BUTTONS'),
    s5aPanelSrc.indexOf('function getStarLineEntries'),
  );
  check(['停机', '单批', '连产'].every((label) => s5aModesBlock.includes(`label: '${label}'`))
    && s5aPanelSrc.includes('const selected = view.mode === button.id;')
    && s5aPanelSrc.includes("const blocked = button.id === 'stop'")
    && s5aPanelSrc.includes('const disabled = blocked !== null;'),
  '运行模式三段按钮 停机｜单批｜连产；当前高亮 = view.mode（无 line 时 view.mode 为 stop）；单批/连产按 blocked 禁用，停机恒可点');
  check(s5aPanelSrc.includes("const singleGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'single') : null;")
    && s5aPanelSrc.includes("const continuousGate = canTryStart && recipeId ? getStarStartGate(gameState, uid, recipeId, 'continuous') : null;")
    && s5aPanelSrc.includes('return gate && !gate.ok ? gate.reason : null;')
    && s5aPanelSrc.includes('if (view.inProduction) return null;')
    && s5aPanelSrc.includes('onFeedback(onSetLineMode(uid, nextMode));')
    && !s5aPanelSrc.includes('当前有批次在制，仅可停机')
    && s5aPanelSrc.includes('if (!recipeId) return \'请先选择配方\';'),
  '非在制时单批/连产仍先过完整 getStarStartGate(state, uid, recipeId, mode)（含供电）；在制期间单批/连产只调用 onSetLineMode 切换排程，不再被 old「仅可停机」挡掉也不重新扣料');
  check(s5aPanelSrc.includes('const recipePickable = view.mode === \'stop\' && !view.inProduction;')
    && s5aPanelSrc.includes('getStarRecipeLockReason(researched, option.id)')
    && s5aPanelSrc.includes('const researched = gameState.ships[0]?.colony?.techState?.researched ?? [];')
    && s5aPanelSrc.includes('disabled={!!lockReason}')
    && s5aPanelSrc.includes('onFeedback(onSetRecipe(uid, nextId))')
    && s5aPanelSrc.includes('onFeedback(onSetRecipe(uid, option.id))')
    && s5aPanelSrc.includes('getStarRecipesForBuilding(defId)'),
  '配方列表来自 getStarRecipesForBuilding（B45 15 / B46 9 / 八院 3）；未解锁用 getStarRecipeLockReason 中文原因并 disabled；仅停机且无批次可选');
  check(s5aPanelSrc.includes('<select')
    && s5aPanelSrc.includes('<option key={option.id} value={option.id} disabled={!!lockReason}>')
    && s5aPanelSrc.includes('disabled={!recipePickable}')
    && s5aPanelSrc.includes('recipeOptions.map((option) => {')
    && s5aPanelSrc.includes('{option.name} · {option.turns}回合') && !s5aPanelSrc.includes('{option.id} {option.name}'),
  'B45/B46 多配方用原生 select（全部 option + 名称/turns，不向玩家显示编号；锁定 option disabled；非停机或生效中整表 disabled）；八院 3 张可选配方小卡');
  check(s5aPanelSrc.includes('const batch = line?.batch ?? null;')
    && s5aPanelSrc.includes('const recipeId = batch?.recipeId ?? line?.recipeId ?? null;')
    && s5aPanelSrc.includes('在制中不可更换')
    && s5aPanelSrc.includes('切换为单批：当前批完成后停机')
    && s5aPanelSrc.includes('切换为连产：当前批完成后继续'),
  '在制时当前配方取 batch.recipeId，并标「在制中不可更换」；单批/连产可在制中随时切换为后续排程模式（当前批不动）');
  check(s5aPanelSrc.includes('style={{ width: `${progressPct}%` }}')
    && s5aPanelSrc.includes('Math.round((view.progress / view.turns) * 100)')
    && s5aPanelSrc.includes('view.remainingTurns')
    && s5aPanelSrc.includes('view.batchRecipeName'),
  '当前批次显示配方名（view.batchRecipeName）/ progress / turns / remainingTurns 与 width% 进度条');
  check(s5aPanelSrc.includes('single: {') && s5aPanelSrc.includes('text-blue-200')
    && s5aPanelSrc.includes('continuous: {') && s5aPanelSrc.includes('text-teal-200')
    && s5aPanelSrc.includes('waiting: {') && s5aPanelSrc.includes('text-amber-200')
    && s5aPanelSrc.includes('paused: {') && s5aPanelSrc.includes('text-red-200')
    && s5aPanelSrc.includes('if (view.paused) return \'paused\';'),
  '线路状态色：单批蓝 / 连产 teal / 连产等待 amber / paused 红（pauseFlags 优先）');
  check(s5aPanelSrc.includes('本批投入已锁定（开工已扣）')
    && s5aPanelSrc.includes('×${input.amount} 已扣')
    && s5aPanelSrc.includes('现有 ${have} / 需要 ${input.amount}')
    && s5aPanelSrc.includes('getStarItemCount(gameState.starIndustry, input.id)')
    && s5aPanelSrc.includes('gameState.mining.goods[input.id]')
    && s5aPanelSrc.includes('gameState.ships[0]?.materials?.[input.id]')
    && s5aPanelSrc.includes("getInputSourceLabel(input)")
    && s5aPanelSrc.includes("'母舰原料'") && s5aPanelSrc.includes("'星工特材'") && s5aPanelSrc.includes("'矿点星产'"),
  '投入核对只列当前/所选配方 inputs；按 raw/starIndustry/mining.goods 现算；在制显示「本批投入已锁定（开工已扣）」和 ×N 已扣，不用已扣后库存报缺料');
  check(s5aPanelSrc.includes('view.waitingReason')
    && s5aPanelSrc.includes('view.pauseFlags')
    && s5aPanelSrc.includes('view.label')
    && s5aPanelSrc.includes('view.progressText')
    && s5aPanelSrc.includes('PAUSE_LABELS[flag]')
    && s5aPanelSrc.includes('进度已冻结')
    && s5aPanelSrc.includes('等待原因：'),
  '状态/原因逐项渲染 getStarLineView 的 label / progressText / waitingReason / pauseFlags；暂停且有在制时显示「进度已冻结」');
  check(s5aPanelSrc.includes('本批完成 +1 ${recipe.name} 入星工仓库')
    && s5aPanelSrc.includes('单批完成后回到停机')
    && s5aPanelSrc.includes('连产完成后自动尝试下一批')
    && s5aPanelSrc.includes('当前批完成后停机，不再自动续产'),
  '卡底「本批完成 +1 X 入星工仓库」由配方动态生成；单批回停机 / 连产完成后自动尝试下一批 / stop-after-current 不续产');
  check(s5aPanelSrc.includes('instance.assignedPop') && s5aPanelSrc.includes('def.minPop')
    && s5aPanelSrc.includes('人员不足')
    && s5aPanelSrc.includes('def.powerConsumption ?? 0')
    && s5aPanelSrc.includes('view.powerUse')
    && s5aPanelSrc.includes('未完工前只读'),
  '岗位：instance.assignedPop / def.minPop（不足标「人员不足」）；运行耗电 def.powerConsumption，在制用 view.powerUse；未建成只读「建造中 / 未完工」');

  // 仓库
  const s5aWarehouseBlock = s5aPanelSrc.slice(
    s5aPanelSrc.indexOf('const STAR_WAREHOUSE_CATEGORIES'),
    s5aPanelSrc.indexOf('const CODEX_TIERS'),
  );
  check(['一阶特材', '二阶特材', '一阶制品', '二阶制品', '三阶制品'].every((label) => s5aWarehouseBlock.includes(`label: '${label}'`))
    && (s5aWarehouseBlock.match(/id: '(?:m1|m2|sp1|sp2|sp3)'/g) || []).length === 5
    && s5aPanelSrc.includes('STAR_WAREHOUSE_CATEGORIES.map((item) => {')
    && s5aPanelSrc.includes('onSelectCategory(item.id)'),
  '仓库 5 个固定分类全部渲染（按钮 tab）：一阶特材 / 二阶特材 / 一阶制品 / 二阶制品 / 三阶制品；不隐藏未解锁');
  const s5aCategoryCounts = [
    ['一阶特材', ST.STAR_MATERIALS.filter((def) => def.tier === 1).length, 15],
    ['二阶特材', ST.STAR_MATERIALS.filter((def) => def.tier === 2).length, 9],
    ['一阶制品', ST.STAR_PRODUCTS.filter((def) => def.tier === 1).length, 8],
    ['二阶制品', ST.STAR_PRODUCTS.filter((def) => def.tier === 2).length, 8],
    ['三阶制品', ST.STAR_PRODUCTS.filter((def) => def.tier === 3).length, 8],
  ];
  check(s5aCategoryCounts.every(([, actual, expected]) => actual === expected)
    && s5aCategoryCounts.reduce((sum, [, actual]) => sum + actual, 0) === 48
    && s5aPanelSrc.includes('{item.items.length}'),
  '仓库分类种类数 = 15｜9｜8｜8｜8，合计 48（数据模型 + 每个分类 tab 显示数量）');
  check(s5aPanelSrc.includes('grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-5')
    && s5aPanelSrc.includes('内部核算价') && s5aPanelSrc.includes('基准收购价')
    && s5aPanelSrc.includes('{def.turns} 回合/批 · 获取：{building.name}') && !s5aPanelSrc.includes('{building.id} {building.name}')
    && s5aPanelSrc.includes('库存0')
    && s5aPanelSrc.includes('×{qty}')
    && s5aPanelSrc.includes('const hasStock = qty > 0;'),
  '仓库卡：grid-cols-2 md:grid-cols-4 lg:grid-cols-5；特材「内部核算价」/制品「基准收购价」+ turns/获取建筑；×N 与 0 库存暗色「库存0」标记');
  check(!/sellStarProduct|onSellStar|>\s*出售\s*<|>\s*卖出\s*</.test(s5aPanelSrc),
  '仓库只读：物品卡无出售/卖出按钮（也不引用 sellStarProduct）');
  check(s5aPanelSrc.includes('category.items.map((def) => {')
    && !/category\.items\.filter/.test(s5aPanelSrc)
    && s5aPanelSrc.includes('muted={!hasStock}')
    && s5aPanelSrc.includes('!hasStock && ('),
  '仓库当前分类 items 全量 map（无按库存/解锁 filter 隐藏）；0 库存仍渲染，仅占位 muted 并显示「库存0」');

  // 美术占位
  const s5aArtSizes = [
    ['building', 'w-24 h-24 md:w-28 md:h-28'],
    ['product', 'w-20 h-20 md:w-[88px] md:h-[88px]'],
    ['input', 'w-8 h-8'],
    ['warehouse', 'w-14 h-14 md:w-16 md:h-16'],
    ['codex', 'w-12 h-12'],
    ['hero', 'aspect-video w-full'],
  ];
  check(s5aArtSizes.every(([, cls]) => s5aArtSrc.includes(cls)),
    'StarArt 尺寸类全部在位：建筑 96/112、产物 80/88、投入 chip 32、仓库 56/64、图谱小卡 48、主视觉 aspect-video w-full');
  check(['building', 'product', 'input', 'warehouse', 'codex', 'hero'].every((kind) => s5aPanelSrc.includes(`kind="${kind}"`))
    && s5aPanelSrc.includes('<StarArt kind="building"')
    && s5aPanelSrc.includes('<StarArt kind="product"')
    && s5aPanelSrc.includes('<StarArt kind="input"')
    && s5aPanelSrc.includes('<StarArt kind="warehouse"')
    && s5aPanelSrc.includes('<StarArt kind="codex"')
    && s5aPanelSrc.includes('<StarArt kind="hero"'),
  '六类美术位都由统一 StarArt 占位组件渲染（无 onError 隐藏卡；不使用 <img> 加载 48 格大图）');
  check(/<img\b/.test(s5aArtSrc) && /onError\s*=/.test(s5aArtSrc) && !/<img\b/.test(s5aPanelSrc)
    && !/https?:\/\//.test(s5aArtSrc + s5aPanelSrc)
    && s5aArtSrc.includes('failedSrc') && s5aArtSrc.includes('getStarArtSrc')
    && s5aArtSrc.includes('aria-hidden={imageSrc ? undefined : true}')
    && (s5aPanelSrc.match(/aria-hidden="true"/g) || []).length >= 10,
  '真实美术走统一 StarArt：仅 StarArt 渲染 <img> 且有 onError 回退占位；无外网资源，占位仍 aria-hidden，缺图不隐藏卡片');
  check(s5aArtSrc.includes("building: '立绘位'")
    && s5aArtSrc.includes("product: '产物位'")
    && s5aArtSrc.includes("hero: '主视觉位'")
    && s5aArtSrc.includes('repeating-linear-gradient')
    && s5aArtSrc.includes("border-dashed"),
  '占位块带编号 + 明确角色标签（立绘位 / 产物位 / 主视觉位）与斜纹/虚线蓝图边框');

  // 图谱
  check(s5aPanelSrc.includes('CODEX_TIERS: StarTier[] = [1, 2, 3]')
    && s5aPanelSrc.includes('const CODEX_TIERS: StarTier[] = [1, 2, 3];')
    && s5aPanelSrc.includes('STAR_PRODUCTS.filter((def) => def.tier === tier)')
    && s5aPanelSrc.includes('STAR_PRODUCTS.length')
    && ST.STAR_PRODUCTS.length === 24,
  '图谱 24 个 SP 全量按 1/2/3 阶分组渲染（不隐藏未收录/未解锁），计数用 STAR_PRODUCTS.length');
  check(s5aPanelSrc.includes('已收录 {collectedCount} / {STAR_PRODUCTS.length}')
    && s5aPanelSrc.includes('gameState.starIndustry.codex.includes(product.id)')
    && s5aPanelSrc.includes("collected ? '已收录' : '未收录'")
    && s5aPanelSrc.includes('border-amber-400/60 bg-amber-950/15')
    && s5aPanelSrc.includes('border-dashed border-slate-600/80 bg-slate-950/30'),
  '图谱已收录/未收录：读 starIndustry.codex.includes；已收录金边，未收录蓝图虚线 + 「未收录」；显示已收录 N/24');
  check(s5aPanelSrc.includes('const selected = STAR_PRODUCT_BY_ID[selectedId];')
    && s5aPanelSrc.includes('const requiredTechId = getStarRecipeRequiredTech(selected.id);')
    && s5aPanelSrc.includes('const requiredTech = STAR_TECH_BY_ID[requiredTechId as StarTechId];')
    && s5aPanelSrc.includes('const building = STAR_BUILDING_BY_ID[selected.buildingId];')
    && s5aPanelSrc.includes('selected.inputs.map((input) => {')
    && s5aPanelSrc.includes('{selected.name} ×1') && !s5aPanelSrc.includes('{selected.id} ×1')
    && s5aPanelSrc.includes('制造建筑') && s5aPanelSrc.includes('解锁科技') && s5aPanelSrc.includes('配方关系')
    && s5aPanelSrc.includes('同院造物 · {building.name}'),
  '选中详情：名称/描述、解锁科技（getStarRecipeRequiredTech → STAR_TECH_BY_ID 名称）、制造建筑、inputs 名称×数量→SP×1 配方关系、同院 tier 链');
  check(s5aPanelSrc.includes('<StarArt kind="hero" id={selected.id} tier={selected.tier} />')
    && s5aArtSrc.includes('aspect-video w-full')
    && s5aPanelSrc.includes('全收集无战力加成，仅纪念展示')
    && s5aPanelSrc.includes('onClick={() => onSelectProduct(product.id)}')
    && s5aPanelSrc.includes('onClick={() => onSelectProduct(item.id)}'),
  '图谱主视觉为 aspect-video w-full 占位（SP 编号/主视觉位）；24 项均可点击查看；标注「全收集无战力加成，仅纪念展示」');
  check(s5aPanelSrc.includes('selectedId,')
    && s5aPanelSrc.includes('selectedId: StarProductId')
    && s5aPanelSrc.includes('collectedInTier'),
  '图谱选择态提升到 StarTechPanel 的 SP01 state（子组件只接收 selectedId / onSelectProduct），不存 codex、不改 state');

  // --------------------------------------------------------------------------
  // 星工界面重排：手机紧凑列表＋底部抽屉，桌面左列表＋右固定详情，图谱同用抽屉组件。
  const s5aMobileSheetUses = (s5aPanelSrc.match(/<MobileDetailSheet\b/g) || []).length;
  check(s5aPanelSrc.includes('function MobileDetailSheet({')
    && s5aMobileSheetUses === 2
    && s5aPanelSrc.includes('fixed inset-0 z-50 flex items-end lg:hidden')
    && s5aPanelSrc.includes('max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl')
    && s5aPanelSrc.includes('role="dialog"')
    && s5aPanelSrc.includes('aria-modal="true"')
    && s5aPanelSrc.includes('bodyRef.current?.scrollTo({ top: 0 })')
    && s5aPanelSrc.includes("if (event.key === 'Escape')")
    && s5aPanelSrc.includes('previousFocus?.focus({ preventScroll: true })')
    && s5aPanelSrc.includes('overflow-y-auto overscroll-contain'),
  '手机详情统一为可复用底部抽屉：生产线/图谱各用一次；固定最大88dvh、独立滚动、Esc/遮罩关闭、锁定背景滚轮并归还焦点');
  check(s5aPanelSrc.includes('function StarLineCompactRow({')
    && s5aPanelSrc.includes('const badge = getCompactLineBadge(view);')
    && s5aPanelSrc.includes("const secondary = waiting ? (view.waitingReason ?? '等待开工') : (recipe?.name ?? '未选择配方');")
    && s5aPanelSrc.includes('aria-label={`查看${title}详情`}')
    && s5aPanelSrc.includes('aria-pressed={selected}')
    && s5aPanelSrc.includes('<StarArt kind="building" id={defId} compact thumb sizeClass="w-[60px] h-[60px] md:w-[54px] md:h-[54px]" />')
    && !s5aPanelSrc.includes('xl:grid-cols-2'),
  '生产线总览改为紧凑行：建筑头像60/54、配方或等待原因单行、短状态、在制进度；旧双列大卡布局已删除');
  check(s5aPanelSrc.includes("lg:grid-cols-[minmax(330px,380px)_minmax(0,1fr)] xl:grid-cols-[440px_minmax(0,1fr)]")
    && s5aPanelSrc.includes('<aside className="min-w-0 space-y-2.5" aria-label="星工产线列表">')
    && s5aPanelSrc.includes('<div className="hidden min-w-0 lg:sticky lg:top-2 lg:block">')
    && s5aPanelSrc.includes('{materialEntries.map((entry) => (')
    && s5aPanelSrc.includes('{researchEntries.map((entry) => (')
    && s5aPanelSrc.includes("if (window.matchMedia('(max-width: 1023px)').matches) setLineSheetOpen(true);")
    && s5aPanelSrc.includes('open={lineSheetOpen && !!selectedEntry}')
    && s5aPanelSrc.includes('resetKey={selectedEntry?.instance.uid}'),
  '生产线桌面端=左侧紧凑列表＋右侧sticky详情；窄屏点击仅打开选中产线的底部抽屉，不在页面下方展开全部卡片');
  check(s5aPanelSrc.includes('<StarArt kind="building" id={defId} sizeClass="w-28 h-28 md:w-36 md:h-36" />')
    && s5aPanelSrc.includes('sizeClass="w-28 h-28"')
    && s5aArtSrc.includes('compact?: boolean')
    && s5aArtSrc.includes('compact = false')
    && s5aArtSrc.includes('{!imageSrc && role && !compact && (')
    && s5aArtSrc.includes('shown.slice(0, 1)')
    && s5aPanelSrc.includes('min-h-[30px] rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors md:min-h-[32px] md:px-2.5 md:py-1'),
  '建筑/产物图放大：详情建筑112（手机）/144（桌面）、产物112；紧凑头像走StarArt compact单字占位；手机模式按钮30px、桌面恢复32px');
  check(s5aPanelSrc.includes('const [selectedLineUid, setSelectedLineUid]')
    && s5aPanelSrc.includes('const [lineSheetOpen, setLineSheetOpen]')
    && s5aPanelSrc.includes('const [codexDetailOpen, setCodexDetailOpen]')
    && s5aPanelSrc.includes('const selectCodexProduct = (id: StarProductId) => {')
    && s5aPanelSrc.includes("if (window.matchMedia('(max-width: 1023px)').matches) setCodexDetailOpen(true);")
    && s5aPanelSrc.includes('open={detailOpen} title="图谱详情" onClose={onCloseDetail} resetKey={selectedId}')
    && s5aPanelSrc.includes('<aside className="hidden w-full shrink-0 lg:sticky lg:top-2 lg:block lg:w-[380px] xl:w-[440px]">')
    && s5aPanelSrc.includes('<div className="grid grid-cols-2 gap-1.5 xl:grid-cols-3 2xl:grid-cols-4">')
    && s5aPanelSrc.includes("setFeedback(null);\n    setLineSheetOpen(false);\n    setCodexDetailOpen(false);"),
  '图谱手机端改为点选开同一底部抽屉（resetKey切项回顶）；桌面保留右侧sticky详情；宽屏网格2→3→4列；切主视图关闭抽屉');
  check(s5aPanelSrc.includes('function getLineFilterGroup(view: StarLineView): Exclude<LineFilter, \'all\'>')
    && s5aPanelSrc.includes('const filteredEntries = activeEntries.filter')
    && s5aPanelSrc.includes('const materialEntries = filteredEntries.filter')
    && s5aPanelSrc.includes('const researchEntries = filteredEntries.filter')
    && s5aPanelSrc.includes('onClick={() => chooseLineFilter(\'all\')}')
    && s5aPanelSrc.includes('当前分组没有已建成产线。')
    && s5aPanelSrc.includes('aria-label="在建星工建筑"'),
  '状态筛选是纯派生视图：六个状态映射 running/waiting/paused/stopped；固定材料基座→研究院分组；空筛选有回“查看全部”，在建单独折叠行');

  // --------------------------------------------------------------------------
  console.log('\n[35] 阶段5B1 · 殖民面板星工门槛 / 深空制造分类 / 新建筑与新科技美术占位（源码 + 数据断言）');
  const s5b1Panel = readSrc('src/components/colony/ColonyPanel.tsx');
  const s5b1Art = readSrc('src/components/starTech/StarArt.tsx');
  const s5b1BuildingsSrc = readSrc('src/data/colony/buildings.ts');

  check(s5b1Panel.includes("starTech: '深空制造'")
    && s5b1Panel.includes("starTech: 'bg-cyan-900/40 text-cyan-200'"),
  'CAT_LABELS 增加 starTech=「深空制造」，CAT_COLORS 给 cyan 系标签色（旧分类不变）');

  const s5b1BuildableCats = (s5b1Panel.match(/\{\[([^\]]+)\]\.map\(\(cat\) => \([\s\S]{0,160}?setBuildCatFilter\(cat\)/) || [])[1] || '';
  const s5b1LiveCats = (s5b1Panel.match(/\{\[([^\]]+)\]\.map\(\(cat\) => \([\s\S]{0,160}?setLiveBuildFilter\(cat\)/) || [])[1] || '';
  const s5b1PopCats = (s5b1Panel.match(/\{\[([^\]]+)\]\.map\(\(cat\) => \([\s\S]{0,160}?setPopCatFilter\(cat\)/) || [])[1] || '';
  check(s5b1BuildableCats.includes("'starTech'")
    && s5b1LiveCats.includes("'starTech'")
    && s5b1PopCats.includes("'starTech'"),
  '可建造分类 / 已建成筛选 / 人口分配分类三处数组都含 starTech（星工建筑不会被分类过滤藏掉，也不 slice）');

  check(s5b1Panel.includes('costStarItems: t.costStarItems')
    && s5b1Panel.includes('starPhase: t.starPhase')
    && /researchOptions = useMemo[\s\S]{0,1600}?costStarItems: t\.costStarItems[\s\S]{0,200}?starPhase: t\.starPhase/.test(s5b1Panel)
    && s5b1Panel.includes('.sort(() => Math.random() - 0.5).slice(0, 2).map((t) => ({ id: t.id,'),
  'researchOptions.useMemo 的 map 新增 costStarItems: t.costStarItems 与 starPhase: t.starPhase（既有随机选 2 机制不变）');

  check(['材料基座', '集成总则', '中心建设', '尖端攻关'].every((p) => s5b1Panel.includes(p + ': '))
    && (s5b1Panel.match(/<StarPhaseBadge phase=/g) || []).length >= 2,
  '科研四阶段徽章色表齐全（材料基座紫 / 集成总则青 / 中心建设金 / 尖端攻关玫红），当前研究卡与可选科技卡均渲染 StarPhaseBadge');

  check(s5b1Panel.includes('getStarItemNeeds(industry, cost ?? {})')
    && s5b1Panel.includes('<StarItemNeedChip key={row.id} line={row} />')
    && s5b1Panel.includes("import { StarItemNeedChip } from '../starTech/StarItemGuide';")
    && !s5b1Panel.includes('{row.id} {getStarRecipeName(row.id)}')
    && (s5b1Panel.match(/<StarItemNeedList /g) || []).length >= 2
    && readSrc('src/components/starTech/StarItemGuide.tsx').includes('aria-haspopup="dialog"')
    && readSrc('src/components/starTech/StarItemGuide.tsx').includes('获取指引'),
  '星工样件/实物统一用 StarItemNeedChip 显示「名称 现有/需要」并可点开获取指引；空成本 rows=[] 不渲染；科研、建筑、领袖升级、奇观阶段等复用同一组件');

  check(s5b1Panel.includes('<StarItemNeedList industry={starIndustry} cost={tech.costStarItems} label="星工样件" />')
    && s5b1Panel.includes('const missingStar = firstMissingStarItems(starIndustry, tech.costStarItems ?? {});')
    && s5b1Panel.includes('disabled={colony.techState!.researchPoints < tech.cost || !!missingStar}')
    && s5b1Panel.includes("title={missingStar ?? (colony.techState!.researchPoints < tech.cost ? '科研点数不足' : undefined)}"),
  '科研按钮：保留科研点不足条件并加 || !!missingStar；title=首个缺件原因；选项卡渲染星工样件清单');

  check(s5b1Panel.includes("import type { PlanetDef, ResearchTech } from '@/types/colony';")
    && s5b1Panel.includes('const starTech = isRp ? undefined : (ct as ResearchTech | undefined);')
    && s5b1Panel.includes('const starCostText = formatStarItemCost(starTech?.costStarItems);')
    && s5b1Panel.includes('星工样件（启动时已投入，不退还）：{starCostText}'),
  '当前研究卡：getTechById 的 starPhase 显示徽章，costStarItems 以「启动时已投入」静态展示（已扣样件不误报不足）');

  check(s5b1Panel.includes('{tech.starPhase ? (')
    && s5b1Panel.includes("<StarArt kind=\"tech\" id={tech.id} tier={tech.starPhase === '尖端攻关' ? 3 : tech.starPhase === '中心建设' ? 2 : 1} />")
    && s5b1Panel.includes('src={`/techs/${tech.id}.webp`}')
    && s5b1Panel.includes('className="w-[200px] h-[200px] rounded-lg object-cover border border-slate-700 flex-shrink-0"'),
  '新科技（有 starPhase）icon 用 StarArt kind=tech 占位；旧科技仍走原 /techs/<id>.webp 200×200 图（未改动）');

  check(s5b1Panel.includes('const missingStar = firstMissingStarItems(starIndustry, cost.starItems);')
    && s5b1Panel.includes('<StarItemNeedList industry={starIndustry} cost={cost.starItems} label="星工实物 · 固定整件，不参与折扣" />')
    && s5b1Panel.includes('disabled={limited || !!missingStar}')
    && s5b1Panel.includes("{limited ? '已达上限' : missingStar ? '星工实物不足' : '建造'}")
    && s5b1Panel.includes("title={limited ? '已达上限' : (missingStar ?? undefined)}"),
  '建筑卡：星产成本后显示 cost.starItems 的现有/需要（固定整件不折扣）；missingStar 时按钮禁用+「星工实物不足」+title 原因；limited 仍优先');

  const s5b1BuildingArtUses = (s5b1Panel.match(/<StarBuildingArt id=\{def\.id\} name=\{def\.name\} \/>/g) || []).length;
  check(s5b1BuildingArtUses === 2
    && s5b1Panel.includes('<StarBuildingArt id={def.id} name={def.name} large />')
    && s5b1Panel.includes('<StarArt kind="building" id={id} sizeClass={sizeClass} thumb={!large} />')
    && s5b1Panel.includes("'w-[80px] h-[80px] md:w-[250px] md:h-[250px]'")
    && s5b1Panel.includes("'w-[60px] h-[60px] md:w-[80px] md:h-[80px]'")
    && s5b1Panel.includes('role="img" aria-label={`${name}（星工建筑）`} className="flex-shrink-0"')
    && s5b1Panel.includes('<StarArt kind="building" id={id} sizeClass={sizeClass} thumb={!large} />')
    && s5b1Art.includes("tech: 'w-[200px] h-[200px]'")
    && s5b1Art.includes("tech: '科技图标位'")
    && s5b1Art.includes("tech: 'text-base md:text-lg'")
    && s5b1Art.includes('sizeClass?: string')
    && s5b1Art.includes('sizeClass ?? SIZE_CLASS[kind]')
    && s5b1Art.includes("kind === 'tech'"),
  '星工建筑在殖民页三处图位与旧建筑同槽位：可建造大卡 80/250（large）、已建成/分组小卡 60/80；角色占位保留 aria；新科技卡 200×200 与旧科技一致；星工页生产线 96/112 不变');

  const s5b1Eff = (id) => {
    const def = BD.getBuildingDef(id);
    return def ? BD.getBuildingEffect(def) : '';
  };
  const s5b1Eff45 = s5b1Eff('B45');
  const s5b1Eff46 = s5b1Eff('B46');
  const s5b1Eff47 = s5b1Eff('B47');
  const s5b1Eff54 = s5b1Eff('B54');
  check(s5b1Eff45.includes('星工') && s5b1Eff45.includes('15') && s5b1Eff45.includes('一阶')
    && s5b1Eff46.includes('星工') && s5b1Eff46.includes('9') && s5b1Eff46.includes('二阶')
    && s5b1Eff47.includes('星工研究院') && s5b1Eff47.includes('一阶/二阶/三阶') && s5b1Eff47.includes('3')
    && s5b1Eff54.includes('星工研究院') && s5b1Eff54.includes('3'),
  'getBuildingEffect 星工分支：B45「15 种一阶特材」/ B46「9 种二阶特材」/ 八院「一阶/二阶/三阶制品各 1 种，共 3 种配方」（数量由配方数据推导）');

  check(s5b1BuildingsSrc.includes("bd.category === 'starTech'")
    && s5b1BuildingsSrc.includes('STAR_RECIPES.filter((r) => r.buildingId === bd.id)')
    && ST.STAR_BUILDINGS.every((bd) => BD.getBuildingEffect(bd).includes('星工') && BD.getBuildingEffect(bd) !== '功能建筑'),
  'getBuildingEffect 的 starTech 分支从 STAR_RECIPES.buildingId 推导；10 座星工建筑全部不再是「功能建筑」');

  check(s5b1Eff('B1') === '提供5人口上限'
    && s5b1Eff('B26') === '使所有研究实验室产出 +50%（领袖的量子实验室加成可再提高）'
    && s5b1Eff('B35') === '所有跃迁 −1 回合（下限 1）',
  '旧建筑效果文案未被影响（B1 / B26 / B35 原样）');

  const s5b1Ind = { ...S.createInitialStarIndustryState(), materials: { M01: 2, M08: 1 } };
  const s5b1Rows = INV.getStarItemNeeds(s5b1Ind, { M08: 4, M01: 2 });
  const s5b1Reason = INV.firstMissingStarItems(s5b1Ind, { M08: 4 });
  check(s5b1Rows.length === 2
    && s5b1Rows[0].id === 'M01' && s5b1Rows[0].have === 2 && s5b1Rows[0].need === 2 && s5b1Rows[0].missing === 0
    && s5b1Rows[1].id === 'M08' && s5b1Rows[1].have === 1 && s5b1Rows[1].need === 4 && s5b1Rows[1].missing === 3
    && INV.getStarItemNeeds(s5b1Ind, {}).length === 0
    && INV.firstMissingStarItems(s5b1Ind, {}) === null
    && INV.firstMissingStarItems(s5b1Ind, { M01: 2 }) === null
    && typeof s5b1Reason === 'string' && s5b1Reason.includes('现有 1，需要 4')
    && s5b1Reason.includes(INV.getStarRecipeName('M08')) && s5b1Reason.includes('一阶星工特材')
    && !s5b1Reason.includes('M08'),
  'UI 依赖的库存口径：getStarItemNeeds 固定 M→SP 顺序给现有/需要/缺少；空成本与足量成本均无门槛（不禁用）；不足返回含物品名/阶位与「现有 1，需要 4」的原因（不含编号）');

  // ==========================================================================
  console.log('\n[36] 阶段5B2 · TradePanel「星工出口」接线 + 星产直销全链移除（源码 + 模型断言）');
  const s5b2TradeSrc = readSrc('src/components/TradePanel.tsx');
  const s5b2ExportSrc = readSrc('src/components/starTech/StarExportPanel.tsx');
  const s5b2AppSrc = readSrc('src/App.tsx');
  const s5b2ScreenSrc = readSrc('src/components/GameScreen.tsx');
  const s5b2GameStateSrc = readSrc('src/hooks/useGameState.ts');
  const s5b2ReducerSrc = readSrc('src/hooks/gameReducer.ts');
  const s5b2GameTypesSrc = readSrc('src/types/game.ts');
  const s5b2MiningViewSrc = readSrc('src/lib/mining/miningView.ts');
  const s5b2TradePriceSrc = readSrc('src/lib/turn/tradePrice.ts');

  // --- TradePanel：新子页 + 新 props；旧星产直销整段删除 ---
  check(/type TradeTab = [^;]*'star-export'[^;]*;/.test(s5b2TradeSrc),
    'TradePanel 的 TradeTab 联合新增 star-export（贸易内部子页，不是顶层新页签）');
  const s5b2TradeTabsStart = s5b2TradeSrc.indexOf('const tabs: { id: TradeTab');
  const s5b2TradeTabsEnd = s5b2TradeTabsStart >= 0 ? s5b2TradeSrc.indexOf('\n  ];', s5b2TradeTabsStart) : -1;
  const s5b2TradeTabs = s5b2TradeTabsStart >= 0 ? s5b2TradeSrc.slice(s5b2TradeTabsStart, s5b2TradeTabsEnd) : '';
  const s5b2SellPos = s5b2TradeTabs.indexOf("{ id: 'sell'");
  const s5b2StarPos = s5b2TradeTabs.indexOf("{ id: 'star-export'");
  const s5b2ExplorePos = s5b2TradeTabs.indexOf("{ id: 'explore'");
  check(s5b2StarPos > s5b2SellPos && s5b2ExplorePos > s5b2StarPos
    && s5b2TradeTabs.includes("{ id: 'star-export', label: '星工出口', icon: Package }")
    && s5b2TradeSrc.includes('{tabs.map((t) => ('),
  'TradePanel tabs 增加「星工出口」子页（贩卖特产 之后 / 探索 之前；沿用 tabs 全量 map，不 slice）');
  check(/<StarExportPanel state=\{starSellState\} onSell=\{onSellStarProduct\} \/>/.test(s5b2TradeSrc)
    && !/<StarExportPanel[^>]*=>/.test(s5b2TradeSrc),
  'TradePanel 渲染 <StarExportPanel state={starSellState} onSell={onSellStarProduct} />（直接引用，无 inline arrow）');
  check(s5b2TradeSrc.includes("import StarExportPanel from './starTech/StarExportPanel';")
    && s5b2TradeSrc.includes("import type { StarProductId } from '@/types/starTech';")
    && s5b2TradeSrc.includes('starSellState: GameState;')
    && s5b2TradeSrc.includes('onSellStarProduct: (productId: StarProductId, quantity: number) => { success: boolean; message: string };'),
  'TradePanelProps 新增 starSellState: GameState 与 onSellStarProduct: (StarProductId, number) => {success,message}');
  check(!/planetGoodRows|onSellPlanetGoods|planetGoodTradeRows|PlanetGoodTradeRow|PlanetGoodId|getPlanetGoodSellRevenue|StarGoodIcon|pgQty|setPgQty/.test(s5b2TradeSrc),
    'TradePanel 旧「星产」区块整段删除：无旧 props / 行模型 / 数量 state / 图标 / 卖价 import 残留');

  // --- StarExportPanel：只列在库 SP；同源价格 / 门禁；不读 sellDemands / 声望 ---
  check(/export default memo\(StarExportPanel\);/.test(s5b2ExportSrc),
    'StarExportPanel 默认 export default memo(StarExportPanel)（只接 state / onSell 两个 props）');
  check(/import \{ STAR_PRODUCT_BY_ID, STAR_PRODUCT_IDS \} from '@\/data\/starTech(?:\/index)?';/.test(s5b2ExportSrc)
    && /const owned = STAR_PRODUCT_IDS\s*\.map\(\(id\) => \(\{ id, def: STAR_PRODUCT_BY_ID\[id\], stock: getStarItemCount\(state\.starIndustry, id\) \}\)\)\s*\.filter\(\(row\) => row\.stock > 0\);/.test(s5b2ExportSrc),
  'StarExportPanel 只遍历 STAR_PRODUCT_IDS 固定顺序，并按库存 > 0 过滤渲染（不存副本，直接从 state.starIndustry 派生）');
  check(!/STAR_MATERIAL|PLANET_GOOD|planetGood|mining\.goods|starIndustry\.materials/.test(s5b2ExportSrc),
    'StarExportPanel 不列特材 / 原料 / 星产（无 STAR_MATERIAL / PLANET_GOOD / mining.goods 引用）');
  check(s5b2ExportSrc.includes('getStarProductMarketPrice(state.starIndustry, id)')
    && s5b2ExportSrc.includes('getStarProductSellUnitPrice(state, id)')
    && s5b2ExportSrc.includes('getStarProductSellRevenue(state, id, qty)')
    && s5b2ExportSrc.includes('getStarProductSellGate(state, productId, qty)')
    && s5b2ExportSrc.includes('getStarProductSellGate(state, id, qty)'),
  '行情价 / 预览单价 / 预计到账 / 可卖门禁全部调用 lib/starTech/sell.ts 的纯函数（与 useTrade 结算同源，UI 不另写价格公式）');
  check(s5b2ExportSrc.includes('getSellPriceBreakdown(ship)')
    && s5b2ExportSrc.includes('breakdown.multiplier.toFixed(2)')
    && s5b2ExportSrc.includes('母舰 +{breakdown.skillPercent}%')
    && s5b2ExportSrc.includes('事件 +{breakdown.eventPercent}%')
    && s5b2ExportSrc.includes('联盟 +{breakdown.alliancePercent}%')
    && s5b2ExportSrc.includes('<StarArt kind="warehouse" id={def.id} tier={def.tier} />')
    && !s5b2ExportSrc.includes('{def.id}</span>')
    && s5b2ExportSrc.includes('{def.name}</span>')
    && s5b2ExportSrc.includes('持有 {stock}')
    && s5b2ExportSrc.includes('基准收购价')
    && s5b2ExportSrc.includes('本回合行情价')
    && s5b2ExportSrc.includes('预览单价'),
  '每张在库制品卡：StarArt warehouse 56/64 占位 + 中文名（不显示内部编号）+ 持有 N + 基准收购价 / 本回合行情价 / 预览单价 + 卖价加成 multiplier 与三项明细');
  check(['一阶', '二阶', '三阶'].every((label) => s5b2ExportSrc.includes(`label: '${label}'`))
    && s5b2ExportSrc.includes('TIER_BADGE[def.tier]')
    && s5b2ExportSrc.includes('text-cyan-200')
    && s5b2ExportSrc.includes('text-violet-200')
    && s5b2ExportSrc.includes('text-amber-200')
    && s5b2ExportSrc.includes("diffPct >= 0 ? '+' : ''")
    && s5b2ExportSrc.includes("diffPct >= 0 ? 'text-green-400' : 'text-red-400'"),
  '阶位徽章：一阶青蓝 / 二阶紫 / 三阶金 + 行情与基准差的涨跌百分比（涨绿跌红）');
  check(s5b2ExportSrc.includes('仓库里还没有深空科技制品——先到「星工制造」生产')
    && s5b2ExportSrc.includes('星工出口'),
  '空库显示引导文案「仓库里还没有深空科技制品——先到「星工制造」生产」；标题「星工出口」');
  check(s5b2ExportSrc.includes('const hereBlock = tradeHereBlock(ship);')
    && s5b2ExportSrc.includes('{hereBlock && (')
    && s5b2ExportSrc.includes('border-red-700/50 bg-red-900/20')
    && s5b2ExportSrc.includes('disabled={!gate.ok}')
    && s5b2ExportSrc.includes('{gate.ok ? `可出售，最多 ${stock} 件` : gate.reason}')
    && s5b2ExportSrc.includes('getStarProductSellGate(state, id, qty)'),
  'tradeHereBlock 中文原因红色提示 + 确认出售按钮 disabled={!gate.ok}（不在势力 / 跃迁中 / 数量非法 / 超库存同一 gate 原因）');
  check(s5b2ExportSrc.includes('value={raw}')
    && s5b2ExportSrc.includes('aria-label={`${def.name} 出售数量`}')
    && s5b2ExportSrc.includes("const raw = qtyInput[id] ?? '1';")
    && s5b2ExportSrc.includes('String(stock)')
    && s5b2ExportSrc.includes('全部')
    && s5b2ExportSrc.includes('预计到账')
    && s5b2ExportSrc.includes('const revenue = getStarProductSellRevenue(state, id, qty);')
    && s5b2ExportSrc.includes('{revenue.toLocaleString()}'),
  '数量输入默认 1、仅数字、提供「全部」= 库存；预计到账显示 getStarProductSellRevenue(...)（无出售数量上限）');
  check(!/sellDemands|声望|reputation/i.test(s5b2ExportSrc),
    'StarExportPanel 不读 sellDemands / 声望（没有出售需求上限、没有声望门槛）');
  check(s5b2ExportSrc.includes('const res = onSell(productId, qty);')
    && s5b2ExportSrc.includes('setFeedback({ ok: res.success, text: res.message });')
    && s5b2ExportSrc.includes("if (res.success) setQtyInput((prev) => ({ ...prev, [productId]: '1' }));")
    && s5b2ExportSrc.includes('{feedback.text}')
    && (s5b2ExportSrc.match(/useState</g) || []).length === 2
    && !/useEffect\(/.test(s5b2ExportSrc),
  '确认出售调 onSell(productId, qty) 并原样回显 message（成功清回 1）；只存输入框文本 + 临时回执 2 个 useState，无库存副本 / 无 effect');

  // --- App → GameScreen → TradePanel：sellStarProduct + 行情 state 透传 ---
  check(s5b2ScreenSrc.includes("import type { StarProductId, StarRecipeId } from '@/types/starTech';")
    && s5b2ScreenSrc.includes('onSellStarProduct: (productId: StarProductId, quantity: number) => { success: boolean; message: string };'),
  'GameScreen 引 StarProductId；GameScreenProps 新增 onSellStarProduct 类型');
  const s5b2ScreenParams = s5b2ScreenSrc.slice(s5b2ScreenSrc.indexOf('export default function GameScreen({'), s5b2ScreenSrc.indexOf('}: GameScreenProps) {'));
  check(s5b2ScreenParams.includes('onSellStarProduct,') && !s5b2ScreenParams.includes('onSellPlanetGoods') && !s5b2ScreenParams.includes('PlanetGoodId'),
    'GameScreen 形参解构 onSellStarProduct（旧 onSellPlanetGoods 解构已删）');
  const s5b2TradePropsStart = s5b2ScreenSrc.indexOf('const tradePanelProps = useMemo(');
  const s5b2TradePropsEnd = s5b2ScreenSrc.indexOf('\n  }, [', s5b2TradePropsStart);
  const s5b2TradePropsSrc = s5b2TradePropsStart >= 0 && s5b2TradePropsEnd > s5b2TradePropsStart ? s5b2ScreenSrc.slice(s5b2TradePropsStart, s5b2TradePropsEnd) : '';
  const s5b2TradeDepsEnd = s5b2TradePropsEnd >= 0 ? s5b2ScreenSrc.indexOf(');', s5b2TradePropsEnd) : -1;
  const s5b2TradeDepsSrc = s5b2TradeDepsEnd >= 0 ? s5b2ScreenSrc.slice(s5b2TradePropsEnd, s5b2TradeDepsEnd) : '';
  check(s5b2TradePropsSrc.includes('starSellState: gameState,')
    && s5b2TradePropsSrc.includes('onSellStarProduct,')
    && s5b2TradeDepsSrc.includes('onSellStarProduct')
    && !s5b2TradeDepsSrc.includes('onSellPlanetGoods')
    && !/planetGoodRows|planetGoodTradeRows|onSellPlanetGoods/.test(s5b2TradePropsSrc),
  'tradePanelProps 传 starSellState: gameState（行情 / 门禁 / 预览价）与 onSellStarProduct 并加入 useMemo 依赖；旧星产字段全删');
  check(!/planetGoodTradeRows|onSellPlanetGoods|PlanetGoodTradeRow/.test(s5b2ScreenSrc)
    && !s5b2ScreenSrc.includes('import type { PlanetGoodId }')
    && s5b2ScreenSrc.includes("import { miningIncomeView } from '@/lib/mining/miningView';")
    && s5b2ScreenSrc.includes('<TradePanel {...tradePanelProps} hideTravelActions />'),
  'GameScreen 删除 planetGoodTradeRows / PlanetGoodId / onSellPlanetGoods；TradePanel 仍以 {...tradePanelProps} 全量透传');
  const s5b2AppDestructure = s5b2AppSrc.slice(s5b2AppSrc.indexOf('function App()'), s5b2AppSrc.indexOf('} = useGameState();'));
  check(/\bsellStarProduct,/.test(s5b2AppDestructure) && !s5b2AppDestructure.includes('sellPlanetGoods')
    && s5b2AppSrc.includes('onSellStarProduct={sellStarProduct}')
    && !/onSellPlanetGoods|sellPlanetGoods/.test(s5b2AppSrc),
  'App 解构 sellStarProduct 并原样传 onSellStarProduct={sellStarProduct}（旧 sellPlanetGoods 全删）');
  check(s5b2GameStateSrc.includes('sellStarProduct')
    && !/sellPlanetGoods|SELL_PLANET_GOODS|PlanetGoodId/.test(s5b2GameStateSrc),
  'useGameState 保留 useTrade 的 sellStarProduct 接线，无旧 sellPlanetGoods / PlanetGoodId / SELL_PLANET_GOODS');
  const s5b2ActionsStart = s5b2GameStateSrc.indexOf('const actions = useStableActions({');
  const s5b2ActionsEnd = s5b2ActionsStart >= 0 ? s5b2GameStateSrc.indexOf('\n  });', s5b2ActionsStart) : -1;
  const s5b2ActionsSrc = s5b2ActionsStart >= 0 ? s5b2GameStateSrc.slice(s5b2ActionsStart, s5b2ActionsEnd) : '';
  check(/\bsellStarProduct,/.test(s5b2ActionsSrc) && s5b2GameStateSrc.includes('...actions'),
    'useStableActions 登记 sellStarProduct 并随 ...actions 返回（App 解构到的就是稳定引用）');

  // --- 旧星产直销全链移除（类型 / reducer / 行模型 / 全 src 扫描） ---
  check(!s5b2GameTypesSrc.includes('SELL_PLANET_GOODS')
    && !s5b2ReducerSrc.includes('SELL_PLANET_GOODS')
    && !/getPlanetGoodSellUnitPrice|getPlanetGoodSellRevenue/.test(s5b2ReducerSrc)
    && !s5b2MiningViewSrc.includes('planetGoodTradeRows')
    && !s5b2MiningViewSrc.includes('PlanetGoodTradeRow')
    && !/getPlanetGoodSellUnitPrice|getPlanetGoodSellRevenue/.test(s5b2MiningViewSrc),
  'GameAction / gameReducer / miningView 全链删除：无 SELL_PLANET_GOODS、无旧卖价 helper / 行模型');
  check(!/getPlanetGoodSellUnitPrice|getPlanetGoodSellRevenue/.test(s5b2TradePriceSrc),
    'tradePrice 的星产直销专属 helper 已删除（保留的只有特产 / 黑市价格口径）');
  const s5b2Walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = pathMod.join(dir, entry.name);
    return entry.isDirectory() ? s5b2Walk(full) : [full];
  });
  const s5b2BannedTokens = ['SELL_PLANET_GOODS', 'sellPlanetGoods', 'planetGoodRows', 'planetGoodTradeRows', 'onSellPlanetGoods', 'PlanetGoodTradeRow', 'getPlanetGoodSellUnitPrice', 'getPlanetGoodSellRevenue'];
  const s5b2Hits = [];
  for (const file of s5b2Walk(pathMod.join(rootDir, 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const token of s5b2BannedTokens) if (text.includes(token)) s5b2Hits.push(pathMod.relative(rootDir, file) + ' → ' + token);
  }
  check(s5b2Hits.length === 0,
    '全 src 无 SELL_PLANET_GOODS / sellPlanetGoods / planetGoodRows / planetGoodTradeRows / onSellPlanetGoods / 旧行模型 / 旧卖价 helper 残留', s5b2Hits.join(' | '));

  // 出口行模型（排序 + 过滤）：与 StarExportPanel 的 owned 派生同口径
  const s5b2OrderInd = { ...S.createInitialStarIndustryState(), products: { SP24: 2, SP03: 1, SP09: 1 } };
  const s5b2VisibleIds = ST.STAR_PRODUCT_IDS.filter((id) => INV.getStarItemCount(s5b2OrderInd, id) > 0);
  check(eq(s5b2VisibleIds, ['SP03', 'SP09', 'SP24']),
    '出口行模型：只列库存 > 0 的 SP，按 STAR_PRODUCT_IDS 固定顺序（SP03 → SP09 → SP24，不按录入顺序）');
  check(ST.STAR_PRODUCT_IDS.filter((id) => INV.getStarItemCount(S.createInitialStarIndustryState(), id) > 0).length === 0,
    '空星工库存 → 出口无行（渲染空库引导分支）');

  // --------------------------------------------------------------------------
  console.log('\n[37] 文案可读性：T47 前置改为 T18 / 不向玩家显示内部编号 / 领袖与造舰阶位指引');

  check(eq(ST.STAR_TECH_BY_ID.T47.prerequisites, ['T18'])
    && eq(TECHS.getTechById('T47').prerequisites, ['T18']),
  'T47 双元材料合成学的前置 = T18（旧 T37/T40 已由用户 2026-12-25 改掉）');
  check(!TECHS.getAvailableTechs(['T37', 'T40']).map((t) => t.id).includes('T47')
    && TECHS.getAvailableTechs(['T18']).map((t) => t.id).includes('T47'),
  'getAvailableTechs：旧 T37+T40 不再解锁 T47；T18 单独满足后 T47 才出现');

  const s5cCopySources = [...ST.STAR_MATERIALS, ...ST.STAR_PRODUCTS, ...ST.STAR_TECHS, ...ST.STAR_BUILDINGS];
  const s5cCopyHits = [];
  for (const def of s5cCopySources) {
    for (const field of ['name', 'description']) {
      const text = def[field];
      if (typeof text === 'string' && /\b(?:T|B|M|SP)\d{2}\b/.test(text)) s5cCopyHits.push(`${def.id}.${field}`);
    }
  }
  check(s5cCopyHits.length === 0,
    '星工材料/制品/科技/建筑的全部名称与描述均不再出现 T47/B45/M01/SP07 这类内部编号', s5cCopyHits.join(', '));

  check(INV.getStarItemTierLabel('M01') === '一阶星工特材'
    && INV.getStarItemTierLabel('M16') === '二阶星工特材'
    && INV.getStarItemTierLabel('SP01') === '一阶星工制品'
    && INV.getStarItemTierLabel('SP09') === '二阶星工制品'
    && INV.getStarItemTierLabel('SP17') === '三阶星工制品',
  'getStarItemTierLabel：特材／制品按实际阶位给「一阶/二阶/三阶星工特材/制品」标签');
  check(INV.formatStarItemCostWithTier(LEADERS.getLeaderUpgradeCost('L1', 2))
      === `${INV.getStarRecipeName('SP13')}×1，二阶星工制品`
    && INV.formatStarItemCostWithTier(LEADERS.getLeaderUpgradeCost('L1', 1))
      === `${INV.getStarRecipeName('SP03')}×1，一阶星工制品`
    && !s5b1Panel.includes('升级（{formatStarItemCostWithTier(cost)}）')
    && s5b1Panel.includes('const rows = getStarItemNeeds(starIndustry, cost);')
    && s5b1Panel.includes('<StarItemNeedChip key={row.id} line={row} />'),
  '领袖升级费用由 getStarItemNeeds + StarItemNeedChip 展示（获取指引弹层含阶位标签）；formatStarItemCostWithTier 函数保留但不再塞在升级按钮文字里');
  check(INV.getStarItemShortfallReason('SP16', 1, 0) === '星工库存不足：自愈式巨构缆束（二阶星工制品）不足（现有 0，需要 1）'
    && !INV.getStarItemShortfallReason('SP16', 1, 0).includes('SP16')
    && INV.getStarItemShortfallReason('M01', 1, 0).includes('（一阶星工特材）'),
  '造舰等库存不足原因：物品名后括号写星工制品阶位，不暴露 SP/M 内部编号');

  const s5cCodeUISpots = [
    '{recipe.id}</span>', '{option.id} {option.name}', '{def.id}</span>',
    '{building.id} {building.name}', '{selected.id}</span>', '{selected.id} ×1',
    '{item.id}</span>', '{row.id} {getStarRecipeName(row.id)}',
  ];
  const s5cCodeUIHits = s5cCodeUISpots.filter((snippet) => (
    s5aPanelSrc.includes(snippet) || s5b1Panel.includes(snippet) || s5b2ExportSrc.includes(snippet)
  ));
  check(s5cCodeUIHits.length === 0 && !s5aArtSrc.includes('code ?? id')
    && s5aArtSrc.includes('STAR_RECIPE_BY_ID') && s5aArtSrc.includes('STAR_BUILDING_BY_ID'),
  '星工页面（生产线/仓库/图谱/出口）与殖民面板的星工卡片已删除编号展示；美术占位改显示中文名称而非 id',
  s5cCodeUIHits.join(', '));

  // --------------------------------------------------------------------------
  console.log('\n[38] 手机端反馈：顶部资源栏换行 / 领袖升级按钮下移 / 图片位与旧卡一致');

  check(s5aScreenSrc.includes('min-h-screen overflow-x-clip ')
    && s5aScreenSrc.includes('max-w-7xl mx-auto flex flex-col gap-1.5 md:flex-row md:items-center md:justify-between md:gap-x-4')
    && s5aScreenSrc.includes('flex w-full shrink-0 items-center justify-between gap-2 md:w-auto md:justify-start md:gap-6')
    && s5aScreenSrc.includes('shrink-0 whitespace-nowrap text-sm md:text-xl')
    && s5aScreenSrc.includes('flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:w-auto md:justify-end md:gap-x-6')
    && s5aScreenSrc.includes('flex shrink-0 items-center gap-1 whitespace-nowrap bg-slate-800/60')
    && s5aScreenSrc.includes('flex shrink-0 items-center gap-1 whitespace-nowrap')
    && s5aScreenSrc.includes('flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-0.5 hover:bg-cyan-900/30'),
  '手机端顶部资源栏：标题+回合独占一行（不竖排），资源整组换行且每个数字标签 shrink-0/whitespace-nowrap 不逐字折行；根容器 overflow-x-clip 防横向拖页');

  check(s5b1Panel.includes('mb-1 flex flex-col gap-2 md:flex-row md:items-start md:justify-between')
    && s5b1Panel.includes('flex w-full flex-col gap-1.5 md:ml-2 md:w-auto md:flex-shrink-0 md:items-end')
    && s5b1Panel.includes('w-full whitespace-normal rounded-lg border border-amber-400/30 bg-amber-600/85 px-3 py-1.5 text-center text-sm font-bold leading-snug text-white transition-colors hover:enabled:bg-amber-500 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-700 md:w-auto md:min-w-[96px]')
    && !s5b1Panel.includes('className="flex justify-between items-start mb-1"'),
  '手机端领袖升级：费用芯片与升级按钮在右列纵排，宽屏才并排；升级按钮不再塞长文案，不把领袖名字/技能挤成竖排');

  check(s5b1Panel.includes("? 'w-[80px] h-[80px] md:w-[250px] md:h-[250px]'")
    && s5b1Panel.includes("'w-[60px] h-[60px] md:w-[80px] md:h-[80px]'")
    && s5b1Panel.includes('name={def.name} large />')
    && s5b1Art.includes("tech: 'w-[200px] h-[200px]'"),
    '手机端图片位：殖民页星工可建造建筑占位 80（桌面 250）、小卡 60/80、科研卡 200×200，与同页旧建筑/旧科技槽位一致；星工页 96/112 不变');

  // --------------------------------------------------------------------------
  console.log('\n[39] 阶段6 · 真实美术资源接入（统一路径 helper / 缺图占位 / 111 个部署文件）');
  const ART = await import('@/lib/starTech/art');
  const artPathFailures = [];
  for (const b of ST.STAR_BUILDINGS) {
    if (ART.getStarArtSrc('building', b.id) !== `/buildings/${b.id}.webp`) artPathFailures.push(`B:${b.id}`);
    if (ART.getStarArtSrc('building', b.id, { thumb: true }) !== `/buildings/thumbs/${b.id}.webp`) artPathFailures.push(`T:${b.id}`);
  }
  for (const m of ST.STAR_MATERIALS) {
    if (ART.getStarArtSrc('product', m.id) !== `/star-tech/materials/${m.id}.webp`) artPathFailures.push(`M-product:${m.id}`);
    if (ART.getStarArtSrc('warehouse', m.id) !== `/star-tech/materials/${m.id}.webp`) artPathFailures.push(`M-warehouse:${m.id}`);
    if (ART.getStarArtSrc('input', m.id) !== `/star-tech/materials/${m.id}.webp`) artPathFailures.push(`M-input:${m.id}`);
  }
  for (const p of ST.STAR_PRODUCTS) {
    if (ART.getStarArtSrc('product', p.id) !== `/star-tech/products/${p.id}.webp`) artPathFailures.push(`SP-product:${p.id}`);
    if (ART.getStarArtSrc('warehouse', p.id) !== `/star-tech/products/${p.id}.webp`) artPathFailures.push(`SP-warehouse:${p.id}`);
    if (ART.getStarArtSrc('codex', p.id) !== `/star-tech/codex/${p.id}.webp`) artPathFailures.push(`SP-codex:${p.id}`);
    if (ART.getStarArtSrc('hero', p.id) !== `/star-tech/codex/${p.id}.webp`) artPathFailures.push(`SP-hero:${p.id}`);
  }
  for (const t of ST.STAR_TECHS) {
    if (ART.getStarArtSrc('tech', t.id) !== `/techs/${t.id}.webp`) artPathFailures.push(`T:${t.id}`);
  }
  check(artPathFailures.length === 0,
    'getStarArtSrc 覆盖 10 建筑 + 24 特材 + 24 制品 + 24 图谱大图 + 19 科技，kind/目录全部对应清单', artPathFailures.join(', '));
  check(ART.getStarArtSrc('input', 'carbon') === '/materials/carbon.png'
    && ART.getStarArtSrc('input', 'frost_crystal') === '/planet-goods/frost_crystal.webp'
    && ART.getStarArtSrc('building', 'B44') === null
    && ART.getStarArtSrc('tech', 'T46') === null
    && ART.getStarArtSrc('product', 'NOPE') === null
    && ART.getStarArtSrc('input', 'bogus') === null,
  '投入的旧原料/星产走既有图片路径；非星工 id / 未知 id 返回 null → StarArt 走占位（不拼必 404 路径）');
  const artExpectedFiles = [];
  for (const b of ST.STAR_BUILDINGS) {
    artExpectedFiles.push(`buildings/${b.id}.webp`, `buildings/thumbs/${b.id}.webp`);
  }
  for (const m of ST.STAR_MATERIALS) artExpectedFiles.push(`star-tech/materials/${m.id}.webp`);
  for (const p of ST.STAR_PRODUCTS) artExpectedFiles.push(`star-tech/products/${p.id}.webp`, `star-tech/codex/${p.id}.webp`);
  for (const t of ST.STAR_TECHS) artExpectedFiles.push(`techs/${t.id}.webp`);
  const artMissingFiles = artExpectedFiles.filter((rel) => {
    const file = pathMod.join(rootDir, 'public', rel);
    return !fs.existsSync(file) || fs.statSync(file).size <= 0;
  });
  check(artExpectedFiles.length === 111 && artMissingFiles.length === 0,
    '101 张绘制资源（10 建筑主图 + 24 特材 + 24 制品 + 24 大图 + 19 科技）+ 10 张自动缩略图全部在位且非空',
    artMissingFiles.slice(0, 8).join(', '));
  check(s5aArtSrc.includes('getStarArtSrc') && s5aPanelSrc.includes('compact thumb')
    && s5b1Panel.includes('thumb={!large}'),
  '图片读取走统一路径 helper（StarArt）；紧凑建筑行/殖民页小卡用 160 缩略图，主图/详情用原图');

  // ==========================================================================
  console.log('\n[40] 新交互 · 单批/连产在制切换 / 图谱材料直达 / 一键满员');
  const swBase = withLine(viewBase, vu, {
    recipeId: 'M15',
    mode: 'continuous',
    batch: { recipeId: 'M15', progress: 1, turns: 3 },
  });
  const swToSingle = TURN.starSetLineMode(swBase, vu, 'single');
  check(swToSingle.ok === true
    && swToSingle.state.starIndustry.lines[vu].mode === 'single'
    && eq(swToSingle.state.starIndustry.lines[vu].batch, swBase.starIndustry.lines[vu].batch)
    && swToSingle.state.starIndustry.lines[vu].batch.progress === 1
    && swToSingle.state.ships === swBase.ships && swToSingle.state.mining === swBase.mining,
  'starSetLineMode(连产→单批)：只改 mode，不改 batch/进度/库存，不重复开工');
  check(TURN.starSetLineMode(swBase, vu, 'single').state.starIndustry.lines[vu].mode === 'single'
    && swBase.starIndustry.lines[vu].mode === 'continuous',
  'starSetLineMode 不改入参');
  const swToContinuous = TURN.starSetLineMode(swToSingle.state, vu, 'continuous');
  check(swToContinuous.ok === true && swToContinuous.state.starIndustry.lines[vu].mode === 'continuous'
    && swToContinuous.state.starIndustry.lines[vu].batch.progress === 1,
  'starSetLineMode(单批→连产)：只改 mode，当前批原样继续');
  check(!TURN.starSetLineMode(viewBase, vu, 'single').ok,
    'starSetLineMode：无在制批次 → 拒绝（无 batch 仍走 starStartBatch 的正常开工门）');
  const swFinishSingle = TURN.processStarIndustryTurn(
    withLine(viewBase, vu, { recipeId: 'M15', mode: 'single', batch: { recipeId: 'M15', progress: 2, turns: 3 } }),
    { blackout: false },
  );
  check(swFinishSingle.starIndustry.lines[vu].batch === null
    && swFinishSingle.starIndustry.lines[vu].mode === 'stop',
  '连产改单批后：当前批完成 → batch 清空、mode 回 stop（不自动开下一批）');
  const swFinishContinuous = TURN.processStarIndustryTurn(
    withLine(viewBase, vu, { recipeId: 'M15', mode: 'continuous', batch: { recipeId: 'M15', progress: 2, turns: 3 } }),
    { blackout: false },
  );
  check(swFinishContinuous.starIndustry.lines[vu].batch !== null
    && swFinishContinuous.starIndustry.lines[vu].batch.progress === 0
    && swFinishContinuous.starIndustry.lines[vu].mode === 'continuous',
  '单批改连产后：当前批完成 → 条件满足即自动开下一批（progress=0）');

  const CODEX_BUILD = await import('@/lib/starTech/codexBuild');
  const cbFree = CODEX_BUILD.getStarCodexBuildPlan(viewBase, 'M01');
  check(cbFree.ok === true && cbFree.target.uid === vu && cbFree.target.recipeId === 'M01'
    && cbFree.target.lineLabel.includes('1号炉'),
  '图谱材料可制造：空闲 B45 + 科技/人员/原料/供电满足 → 给出具体产线与单批周期');
  const cbBusy = CODEX_BUILD.getStarCodexBuildPlan(
    withLine(viewBase, vu, { recipeId: 'M01', mode: 'continuous', batch: null }),
    'M01',
  );
  check(cbBusy.ok === false && /空闲产线/.test(cbBusy.reason),
    '图谱材料可制造：连产等待（mode continuous 无 batch）不算空闲产线，不覆盖已有排程');
  const cbBroken = CODEX_BUILD.getStarCodexBuildPlan(
    { ...viewBase, ships: [{ ...viewBase.ships[0], materials: {} }] },
    'M01',
  );
  check(cbBroken.ok === false && /原料不足/.test(cbBroken.reason),
    '图谱材料可制造：缺原料时不给确认入口并沿用唯一开工门的中文原因');

  const popColony = (available, buildings) => ({
    ...viewBase.ships[0].colony,
    leaders: [],
    buildings,
    population: { ...viewBase.ships[0].colony.population, available, total: 100, cap: 100 },
  });
  const popBuilding = (defId, uid, assignedPop = 0) => ({ defId, uid, assignedPop, buildProgress: 1, active: true });
  const popPartial = COSTS.getFullStaffingPlan(popColony(6, [
    popBuilding('B3', 'pop-b3'),
    popBuilding('B9', 'pop-b9'),
  ]));
  check(popPartial.ok === true
    && eq(popPartial.assignments, [{ uid: 'pop-b3', target: 5, added: 5 }])
    && popPartial.totalAdded === 5 && popPartial.remaining === 1,
  'getFullStaffingPlan：按 colony.buildings 顺序先补满 B3（0→5），剩 1 人但不足以让 B9 达到 minPop=5 → 跳过、保留剩余');
  const popAll = COSTS.getFullStaffingPlan(popColony(100, [
    popBuilding('B3', 'pop-b3'),
    popBuilding('B9', 'pop-b9'),
  ]));
  check(popAll.ok === true && popAll.assignments.length === 2
    && popAll.assignments[0].target === 5 && popAll.assignments[1].target === 5
    && popAll.totalAdded === 10 && popAll.remaining === 90,
  'getFullStaffingPlan：人口充足时一次给全部未满建筑补齐到实际上限（不会用掉多余的空闲人口）');
  const popKeep = COSTS.getFullStaffingPlan(popColony(2, [
    popBuilding('B3', 'pop-b3', 3),
  ]));
  check(popKeep.ok === true && eq(popKeep.assignments, [{ uid: 'pop-b3', target: 5, added: 2 }]),
  'getFullStaffingPlan：只增不减，已有入驻 3 人保留并补到上限 5');
  check(!COSTS.getFullStaffingPlan(popColony(10, [popBuilding('B3', 'pop-b3', 5)])).ok
    && /满员/.test(COSTS.getFullStaffingPlan(popColony(10, [popBuilding('B3', 'pop-b3', 5)])).reason)
    && !COSTS.getFullStaffingPlan(popColony(0, [popBuilding('B3', 'pop-b3')])).ok,
  'getFullStaffingPlan：全部已满员 / 没有空闲人口 → 拒绝并给中文原因');
  check(s5b1Panel.includes('getFullStaffingPlan(colony)')
    && (s5b1Panel.match(/一键满员/g) || []).length >= 2
    && !s5b1Panel.includes('getPopFillPlan('),
  'ColonyPanel：全殖民地只保留一个人口分配顶部「一键满员」按钮，逐建筑行内按钮已移除');

  // ==========================================================================
  console.log('\n=== 星工制造 · 阶段 1 + 阶段 2 + 阶段 3 + 阶段 4A + 阶段 4B + 阶段 5A + 阶段 5B1 + 阶段 5B2 验收结果 ===');
  if (fails.length === 0) {
    console.log(`  全部通过 ✅  共 ${passed} 项`);
  } else {
    console.log(`  通过 ${passed} 项，失败 ${fails.length} 项：`);
    fails.forEach((f) => console.log('   · ' + f));
    process.exitCode = 1;
  }
})().catch((e) => {
  console.error('验收脚本自身出错：', e && e.stack ? e.stack.split('\n').slice(0, 14).join('\n') : e);
  process.exitCode = 2;
});
