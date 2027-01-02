# -*- coding: utf-8 -*-
"""导出《航空生涯之旅》母舰所有改造装置的安装资源为 Excel。

数据直接解析 TS 源码（唯一真值，不手抄）：
  - src/data/modules.ts       → MODULE_DEFINITIONS（装置名称、类型、安装资源、效果）
  - src/data/materialNames.ts → MATERIAL_NAME_MAP（额外材料的中文名）

口径：只导出安装时的一次性消耗（costFood / costAlloy / costStardust /
costGold / costMaterials），不把安装后的手动使用消耗（manualCost / manualGain）
计入安装资源；「装置效果」列保留 effectDescription 原文供对照。

用法：python scripts/export-modules-xlsx.py [输出路径.xlsx]
默认输出：<项目上级>/docs/母舰装置安装资源-代码导出-YYYY-MM-DD.xlsx
"""
from __future__ import annotations

import datetime
import re
import sys
from collections import defaultdict
from math import ceil
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = ROOT.parent / "docs"
MODULES_TS = ROOT / "src" / "data" / "modules.ts"
MATERIALS_TS = ROOT / "src" / "data" / "materialNames.ts"

FONT = "微软雅黑"

# 安装资源列：与 ModuleDefinition 的安装费用字段一一对应
RESOURCES = [
    ("costFood", "食物"),
    ("costAlloy", "合金"),
    ("costStardust", "星尘"),
    ("costGold", "金币"),
]
RES_KEY_BY_LABEL = {label: key for key, label in RESOURCES}

TYPE_LABELS = {
    "per_turn": "每回合",
    "passive": "被动",
    "manual": "操作",
}
TYPE_ORDER = ["per_turn", "passive", "manual"]

NUM_FMT = '#,##0;-#,##0;"—"'

FILL_TITLE = PatternFill("solid", fgColor="1F3864")
FILL_NOTE = PatternFill("solid", fgColor="EAF1FB")
FILL_GROUP_DEVICE = PatternFill("solid", fgColor="595959")
FILL_GROUP_COST = PatternFill("solid", fgColor="375623")
FILL_GROUP_EFFECT = PatternFill("solid", fgColor="7F6000")
FILL_HEAD_DEVICE = PatternFill("solid", fgColor="D9E1F2")
FILL_HEAD_COST = PatternFill("solid", fgColor="C6E0B4")
FILL_HEAD_EFFECT = PatternFill("solid", fgColor="FFF2CC")
FILL_BAND = PatternFill("solid", fgColor="F3F7FC")
FILL_GRAND = PatternFill("solid", fgColor="FFF2CC")
FILL_SECTION = PatternFill("solid", fgColor="D9E2F3")
FILL_HEAD = PatternFill("solid", fgColor="2F5597")

_THIN = Side(style="thin", color="D6DCE5")
BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)


def style_cell(cell, *, bold=False, color="1F2937", size=11, fill=None,
               align="left", wrap=False, border=BORDER, num_format=None):
    cell.font = Font(name=FONT, size=size, bold=bold, color=color)
    cell.alignment = Alignment(horizontal=align, vertical="center", wrap_text=wrap)
    cell.border = border
    if fill is not None:
        cell.fill = fill
    if num_format is not None:
        cell.number_format = num_format


def setup_print(ws, title_rows):
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_title_rows = title_rows


def parse_material_names():
    src = MATERIALS_TS.read_text(encoding="utf-8")
    anchor = "export const MATERIAL_NAME_MAP: Record<string, string> = {"
    body = src.split(anchor, 1)[1].split("\n};", 1)[0]
    names = dict(re.findall(r"(\w+):\s*'([^']+)'", body))
    if not names:
        raise ValueError("未能从 materialNames.ts 解析出原料中文名")
    return names


def parse_module_definitions():
    src = MODULES_TS.read_text(encoding="utf-8")
    consts = dict(
        re.findall(r"export const (MODULE_[A-Z0-9_]+)\s*=\s*'([^']+)';", src)
    )
    anchor = "export const MODULE_DEFINITIONS: ModuleDefinition[] = ["
    body = src.split(anchor, 1)[1].split("\n];", 1)[0]
    raw_parts = re.split(r"\n  \{\n", body)[1:]
    if body.count("    id: MODULE_") != len(raw_parts):
        raise ValueError("装置定义条数与解析到的对象块数不一致")

    modules = []
    for raw in raw_parts:
        part = raw.split("\n  },", 1)[0]

        def text_field(key):
            m = re.search(rf"^\s*{key}: '([^']*)',\s*$", part, re.M)
            if not m:
                raise ValueError(f"装置块缺少字符串字段 {key}：{part[:80]!r}")
            return m.group(1)

        def int_field(key):
            m = re.search(rf"^\s*{key}: (\d+),?\s*$", part, re.M)
            if not m:
                raise ValueError(f"装置块缺少数值字段 {key}：{part[:80]!r}")
            return int(m.group(1))

        const_name = re.search(r"^\s*id: (MODULE_[A-Z0-9_]+),", part, re.M)
        if not const_name or const_name.group(1) not in consts:
            raise ValueError(f"无法解析装置 ID 常量：{part[:80]!r}")
        module_id = consts[const_name.group(1)]

        effect_type = text_field("effectType")
        if effect_type not in TYPE_LABELS:
            raise ValueError(f"{module_id} 的 effectType 未知：{effect_type}")

        materials = {}
        materials_m = re.search(r"^\s*costMaterials:\s*\{([^}]*)\}", part, re.M)
        if materials_m:
            materials = {
                mid: int(qty)
                for mid, qty in re.findall(r"(\w+):\s*(\d+)", materials_m.group(1))
            }

        modules.append(
            {
                "id": module_id,
                "const": const_name.group(1),
                "name": text_field("name"),
                "effectType": effect_type,
                "costFood": int_field("costFood"),
                "costAlloy": int_field("costAlloy"),
                "costStardust": int_field("costStardust"),
                "costGold": int_field("costGold") if re.search(r"^\s*costGold:", part, re.M) else 0,
                "costMaterials": materials,
                "effectDescription": text_field("effectDescription"),
            }
        )
    return modules


def material_text(materials, material_names):
    if not materials:
        return "—"
    return "；".join(
        f"{material_names.get(mid, mid)} ×{qty}" for mid, qty in materials.items()
    )


def sum_by_key(modules, key):
    return sum(int(m[key]) for m in modules)


def sum_materials(modules):
    total = defaultdict(int)
    for m in modules:
        for mid, qty in m["costMaterials"].items():
            total[mid] += qty
    return dict(total)


def validate(modules, material_names):
    if not modules:
        raise ValueError("未解析到任何装置")
    ids = [m["id"] for m in modules]
    names = [m["name"] for m in modules]
    if len(ids) != len(set(ids)) or len(names) != len(set(names)):
        raise ValueError("装置 ID 或名称存在重复")
    for m in modules:
        for key, _ in RESOURCES:
            if not isinstance(m[key], int) or m[key] < 0:
                raise ValueError(f"{m['name']} 的 {key} 不是非负整数：{m[key]!r}")
        for mid, qty in m["costMaterials"].items():
            if mid not in material_names:
                raise ValueError(f"{m['name']} 引用了未知原料：{mid}")
            if qty <= 0:
                raise ValueError(f"{m['name']} 的额外材料数量异常：{mid}={qty}")


def build_main_sheet(wb, modules, material_names):
    ws = wb.active
    ws.title = "安装资源一览"
    ws.sheet_view.showGridLines = False
    ncols = 10
    first_data_row = 5
    total_row = first_data_row + len(modules)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    style_cell(
        ws.cell(1, 1, f"母舰改造装置安装资源表（共 {len(modules)} 种）"),
        bold=True, color="FFFFFF", size=16, fill=FILL_TITLE, align="center", border=Border(),
    )
    ws.row_dimensions[1].height = 32

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncols)
    style_cell(
        ws.cell(
            2, 1,
            "口径：仅统计安装时的一次性消耗，不含安装后的手动使用消耗；「—」表示 0 或不消耗。"
            "数据源：src/data/modules.ts · MODULE_DEFINITIONS",
        ),
        size=10, color="404040", fill=FILL_NOTE, align="left", border=Border(),
    )
    ws.row_dimensions[2].height = 22

    # 分组表头：装置信息 / 安装消耗 / 装置效果
    groups = [
        (1, 4, "装置信息", FILL_GROUP_DEVICE),
        (5, 9, "安装消耗（一次性）", FILL_GROUP_COST),
        (10, 10, "装置效果", FILL_GROUP_EFFECT),
    ]
    for c1, c2, text, fill in groups:
        ws.merge_cells(start_row=3, start_column=c1, end_row=3, end_column=c2)
        style_cell(ws.cell(3, c1, text), bold=True, color="FFFFFF",
                   fill=fill, align="center", border=BORDER)
        for col in range(c1 + 1, c2 + 1):
            ws.cell(3, col).border = BORDER
            ws.cell(3, col).fill = fill
    ws.row_dimensions[3].height = 24

    headers = [
        "序号", "装置名称", "装置 ID", "类型",
        "食物", "合金", "星尘", "金币", "额外材料", "装置效果 / 使用说明",
    ]
    for col, text in enumerate(headers, 1):
        if col <= 4:
            fill = FILL_HEAD_DEVICE
        elif col <= 9:
            fill = FILL_HEAD_COST
        else:
            fill = FILL_HEAD_EFFECT
        style_cell(ws.cell(4, col, text), bold=True, color="1F2937", fill=fill,
                   align="center", wrap=True)
    ws.row_dimensions[4].height = 30

    for i, m in enumerate(modules):
        row = first_data_row + i
        band = FILL_BAND if i % 2 == 0 else None
        style_cell(ws.cell(row, 1, i + 1), align="center", fill=band)
        style_cell(ws.cell(row, 2, m["name"]), bold=True, align="left", fill=band)
        style_cell(ws.cell(row, 3, m["id"]), color="595959", size=10, align="left", fill=band)
        style_cell(ws.cell(row, 4, TYPE_LABELS[m["effectType"]]), align="center", fill=band)
        for j, (key, _) in enumerate(RESOURCES):
            style_cell(ws.cell(row, 5 + j, m[key]), align="right", fill=band, num_format=NUM_FMT)
        style_cell(
            ws.cell(row, 9, material_text(m["costMaterials"], material_names)),
            align="center", wrap=True, fill=band,
        )
        style_cell(ws.cell(row, 10, m["effectDescription"]), align="left", wrap=True, fill=band)
        ws.row_dimensions[row].height = 30

    # 全部装置各安装 1 次的合计
    style_cell(ws.cell(total_row, 1, "合计"), bold=True, align="center", fill=FILL_GRAND)
    style_cell(ws.cell(total_row, 2, "全部装置合计"), bold=True, align="center", fill=FILL_GRAND)
    style_cell(ws.cell(total_row, 3, "—"), align="center", fill=FILL_GRAND)
    style_cell(ws.cell(total_row, 4, "—"), align="center", fill=FILL_GRAND)
    for j, (key, _) in enumerate(RESOURCES):
        style_cell(ws.cell(total_row, 5 + j, sum_by_key(modules, key)), bold=True,
                   align="right", fill=FILL_GRAND, num_format=NUM_FMT)
    style_cell(ws.cell(total_row, 9, material_text(sum_materials(modules), material_names)),
               bold=True, align="center", wrap=True, fill=FILL_GRAND)
    style_cell(ws.cell(total_row, 10, f"全部 {len(modules)} 种装置各安装 1 次；手动使用消耗不计入。"),
               bold=True, align="left", fill=FILL_GRAND)
    ws.row_dimensions[total_row].height = 26

    widths = [6, 18, 26, 9, 10, 10, 10, 12, 30, 60]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = f"E{first_data_row}"
    ws.auto_filter.ref = f"A4:J{total_row - 1}"
    ws.print_area = f"A1:J{total_row}"
    setup_print(ws, "1:4")
    return ws


def build_summary_sheet(wb, modules, material_names):
    ws = wb.create_sheet("分类汇总")
    ws.sheet_view.showGridLines = False
    ncols = 8
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    style_cell(ws.cell(1, 1, "按装置类型汇总（安装消耗）"), bold=True, color="FFFFFF",
               size=14, fill=FILL_TITLE, align="center", border=Border())
    ws.row_dimensions[1].height = 30

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncols)
    style_cell(ws.cell(2, 1, "按 effectType 分类；仅汇总一次性安装消耗，手动使用消耗不计入。"),
               size=10, color="404040", fill=FILL_NOTE, border=Border())
    ws.row_dimensions[2].height = 22

    headers = ["类型（effectType）", "装置数", "食物", "合金", "星尘", "金币", "额外材料", "包含装置"]
    for col, text in enumerate(headers, 1):
        style_cell(ws.cell(3, col, text), bold=True, color="FFFFFF", fill=FILL_HEAD,
                   align="center", wrap=True)
    ws.row_dimensions[3].height = 28

    type_ids = list(TYPE_ORDER)
    type_ids += sorted({m["effectType"] for m in modules} - set(type_ids))
    row = 4
    for type_id in type_ids:
        group = [m for m in modules if m["effectType"] == type_id]
        band = FILL_BAND if (row % 2 == 0) else None
        style_cell(ws.cell(row, 1, f"{TYPE_LABELS.get(type_id, type_id)}（{type_id}）"),
                   bold=True, align="left", fill=band)
        style_cell(ws.cell(row, 2, len(group)), align="center", fill=band)
        for j, (key, _) in enumerate(RESOURCES):
            style_cell(ws.cell(row, 3 + j, sum_by_key(group, key)), align="right",
                       fill=band, num_format=NUM_FMT)
        style_cell(ws.cell(row, 7, material_text(sum_materials(group), material_names)),
                   align="center", wrap=True, fill=band)
        style_cell(ws.cell(row, 8, "、".join(m["name"] for m in group)), align="left", wrap=True, fill=band)
        ws.row_dimensions[row].height = 34
        row += 1

    style_cell(ws.cell(row, 1, "合计"), bold=True, align="center", fill=FILL_GRAND)
    style_cell(ws.cell(row, 2, len(modules)), bold=True, align="center", fill=FILL_GRAND)
    for j, (key, _) in enumerate(RESOURCES):
        style_cell(ws.cell(row, 3 + j, sum_by_key(modules, key)), bold=True,
                   align="right", fill=FILL_GRAND, num_format=NUM_FMT)
    style_cell(ws.cell(row, 7, material_text(sum_materials(modules), material_names)),
               bold=True, align="center", wrap=True, fill=FILL_GRAND)
    style_cell(ws.cell(row, 8, "全部装置"), bold=True, align="left", fill=FILL_GRAND)
    ws.row_dimensions[row].height = 24

    widths = [22, 9, 10, 10, 10, 12, 30, 64]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "A4"
    ws.print_area = f"A1:H{row}"
    setup_print(ws, "1:3")
    return ws


def build_info_sheet(wb, modules, material_names, now_text):
    ws = wb.create_sheet("说明")
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 130

    type_counts = {tid: sum(1 for m in modules if m["effectType"] == tid) for tid in TYPE_ORDER}
    totals = {key: sum_by_key(modules, key) for key, _ in RESOURCES}
    mats = material_text(sum_materials(modules), material_names)

    items = [
        ("title", "《航空生涯之旅》母舰改造装置安装资源表 · 说明"),
        ("blank", ""),
        ("meta", "数据来源：src/data/modules.ts → MODULE_DEFINITIONS；额外材料名称：src/data/materialNames.ts → MATERIAL_NAME_MAP"),
        ("meta", f"生成时间：{now_text}　·　由 scripts/export-modules-xlsx.py 自动生成（直接解析 TS 源码，请勿手改数据）"),
        ("blank", ""),
        ("section", "一、口径说明"),
        ("bullet", "1. 安装资源只统计装置安装时的一次性支出：costFood（食物）、costAlloy（合金）、costStardust（星尘）、costGold（金币）、costMaterials（额外材料）。"),
        ("bullet", "2. 每种装置只能安装一次。主表「合计」行表示全部装置各安装 1 次的理论总消耗，不代表游戏中必须一次全部安装。"),
        ("bullet", "3. 本表不把 manualCost / manualGain 计入安装资源；它们是装置安装后的手动使用消耗与产出。「装置效果 / 使用说明」列保留 effectDescription 原文，便于核对装置用途。"),
        ("bullet", "4. 数值 0 显示为「—」，便于阅读；这不代表没有该资源字段。额外材料按「原料中文名 ×数量」展示。"),
        ("bullet", "5. 类型沿用源码 effectType：per_turn = 每回合，passive = 被动，manual = 操作（需要手动使用）。"),
        ("blank", ""),
        ("section", "二、数据校验"),
        ("bullet", f"解析结果：共 {len(modules)} 种装置；每回合 {type_counts.get('per_turn', 0)} 种，被动 {type_counts.get('passive', 0)} 种，操作 {type_counts.get('manual', 0)} 种。"),
        ("bullet", f"全部装置各安装 1 次的安装资源合计：食物 {totals['costFood']:,}、合金 {totals['costAlloy']:,}、星尘 {totals['costStardust']:,}、金币 {totals['costGold']:,}；额外材料：{mats}。"),
        ("bullet", "主表逐行数据直接来自对应装置对象；分类汇总由同一批数据按 effectType 再聚合。"),
        ("blank", ""),
        ("section", "三、工作表"),
        ("bullet", "「安装资源一览」：15 种装置逐行展示装置信息、一次性安装消耗与装置效果；已冻结表头并设置筛选。"),
        ("bullet", "「分类汇总」：按每回合 / 被动 / 操作三类汇总装置数与各项安装资源，并列出包含的装置。"),
        ("bullet", "「说明」：本页，记录口径、数据校验与复现方式。"),
        ("blank", ""),
        ("section", "四、复现"),
        ("bullet", "在仓库根目录运行：python scripts/export-modules-xlsx.py [输出路径.xlsx]"),
        ("bullet", "默认输出到项目上级的 docs 目录。修改 src/data/modules.ts 的装置定义或 src/data/materialNames.ts 的原料名称后，重跑脚本即可得到最新表格；表格本身不手改。"),
        ("blank", ""),
        ("meta", "颜色约定：深灰 = 装置信息，深绿 = 安装消耗，深金 = 装置效果；明细中相邻装置交替底色区分。"),
    ]

    for idx, (kind, text) in enumerate(items, start=1):
        cell = ws.cell(idx, 1, text)
        if kind == "title":
            style_cell(cell, bold=True, color="FFFFFF", size=16, fill=FILL_TITLE, border=Border())
            ws.row_dimensions[idx].height = 36
        elif kind == "section":
            style_cell(cell, bold=True, color="1F3864", size=12, fill=FILL_SECTION, border=Border())
            ws.row_dimensions[idx].height = 26
        elif kind == "bullet":
            style_cell(cell, size=11, wrap=True, border=Border())
            ws.row_dimensions[idx].height = max(20, ceil(len(text) / 64) * 20 + 4)
        elif kind == "meta":
            style_cell(cell, color="595959", size=10, wrap=True, border=Border())
            ws.row_dimensions[idx].height = max(18, ceil(len(text) / 70) * 18 + 4)
        else:
            ws.row_dimensions[idx].height = 8

    ws.page_setup.orientation = "portrait"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    return ws


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    material_names = parse_material_names()
    modules = parse_module_definitions()
    validate(modules, material_names)

    now = datetime.datetime.now()
    date_tag = now.strftime("%Y-%m-%d")
    out_path = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else DOCS_DIR / f"母舰装置安装资源-代码导出-{date_tag}.xlsx"
    )

    wb = Workbook()
    main_ws = build_main_sheet(wb, modules, material_names)
    summary_ws = build_summary_sheet(wb, modules, material_names)
    info_ws = build_info_sheet(wb, modules, material_names, now.strftime("%Y-%m-%d %H:%M"))
    main_ws.sheet_properties.tabColor = "2F5597"
    summary_ws.sheet_properties.tabColor = "375623"
    info_ws.sheet_properties.tabColor = "7F7F7F"
    wb.active = wb.sheetnames.index("安装资源一览")
    wb.properties.title = "母舰改造装置安装资源"
    wb.properties.subject = "航空生涯之旅 · 母舰所有装置的安装消耗"
    wb.properties.creator = "航空生涯之旅 · 代码导出"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)

    print(f"已导出：{out_path}")
    print(f"装置 {len(modules)} 种；安装资源合计："
          f"食物 {sum_by_key(modules, 'costFood'):,} / "
          f"合金 {sum_by_key(modules, 'costAlloy'):,} / "
          f"星尘 {sum_by_key(modules, 'costStardust'):,} / "
          f"金币 {sum_by_key(modules, 'costGold'):,} / "
          f"额外材料 {material_text(sum_materials(modules), material_names)}")


if __name__ == "__main__":
    main()
