# -*- coding: utf-8 -*-
"""导出《航空生涯之旅》所有奇观每个阶段的消耗为 Excel。

数据直接解析 TS 源码（唯一真值，不手抄）：
  - src/data/colony/wonders.ts   → ALL_WONDERS（阶段成本、推荐星球、totalLines）
  - src/data/starTech/products.ts → 星工制品 SPxx 的中文名

口径：阶段数据里的资源字段都是「每回合缴纳量」，玩家每回合提交一次、扣一份。
      阶段合计 = 每回合量 × 阶段 turns；星工制品（costStarItems）同理。

用法：python scripts/export-wonders-xlsx.py [输出路径.xlsx]
默认输出：<项目根>/奇观各阶段消耗-代码导出-YYYY-MM-DD.xlsx
"""
import datetime
import re
import sys
from math import ceil
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent
WONDERS_TS = ROOT / "src" / "data" / "colony" / "wonders.ts"
PRODUCTS_TS = ROOT / "src" / "data" / "starTech" / "products.ts"

# 资源字段顺序（与表格列顺序一致）
RESOURCES = [
    ("gold", "金币"),
    ("alloy", "合金"),
    ("silicon", "硅片"),
    ("quantum", "量子簇"),
    ("dark_matter", "暗物质"),
    ("stardust", "星尘"),
    ("food", "食物"),
    ("carbon", "碳块"),
    ("oil", "石油"),
    ("gold_ore", "黄金"),
    ("research", "科研点"),
]
RES_KEY_BY_LABEL = {label: key for key, label in RESOURCES}

FONT = "微软雅黑"
FILL_TITLE = PatternFill("solid", fgColor="1F3864")
FILL_NOTE = PatternFill("solid", fgColor="EAF1FB")
FILL_HEAD = PatternFill("solid", fgColor="2F5597")
FILL_HEAD_PER = PatternFill("solid", fgColor="2F5597")
FILL_HEAD_TOTAL = PatternFill("solid", fgColor="375623")
FILL_HEAD_BASE = PatternFill("solid", fgColor="595959")
FILL_SUB_BASE = PatternFill("solid", fgColor="D9E1F2")
FILL_SUB_PER = PatternFill("solid", fgColor="BDD7EE")
FILL_SUB_TOTAL = PatternFill("solid", fgColor="C6E0B4")
FILL_BAND = PatternFill("solid", fgColor="F3F7FC")
FILL_GRAND = PatternFill("solid", fgColor="FFF2CC")
FILL_SECTION = PatternFill("solid", fgColor="D9E2F3")
_THIN = Side(style="thin", color="D6DCE5")
BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
BORDER_TOP_GROUP = Border(
    left=_THIN,
    right=_THIN,
    top=Side(style="medium", color="8EA9DB"),
    bottom=_THIN,
)
NUM_FMT = '#,##0;-#,##0;"—"'


def parse_star_names():
    src = PRODUCTS_TS.read_text(encoding="utf-8")
    names = dict(re.findall(r"id: '(SP\d+)',\s+name: '([^']+)'", src))
    if not names:
        raise ValueError("未能从 products.ts 解析出星工制品名称")
    return names


def parse_wonders():
    src = WONDERS_TS.read_text(encoding="utf-8")
    chunks = src.split("  // ===== ")[1:]
    if len(chunks) != 5:
        raise ValueError(f"奇观数量异常：解析到 {len(chunks)} 个（应为 5 个）")
    wonders = []
    for chunk in chunks:
        m = re.search(
            r"id: '([^']+)',\s*name: '([^']+)',\s*subtitle: '([^']+)',", chunk
        )
        if not m:
            raise ValueError("无法解析奇观头部：" + chunk[:80])
        wid, name, subtitle = m.groups()
        pref = re.search(r"preferredPlanets: '([^']+)'", chunk)
        total_m = re.search(r"totalLines: \[(.*?)\]", chunk, re.S)
        if not pref or not total_m:
            raise ValueError(f"奇观 {name} 缺少 preferredPlanets / totalLines")
        total_lines = re.findall(r"'([^']*)'", total_m.group(1))
        stages_m = re.search(r"stages: \[(.*?)\n    \],", chunk, re.S)
        if not stages_m:
            raise ValueError(f"奇观 {name} 未解析到 stages")
        stages = []
        for line in stages_m.group(1).splitlines():
            if "{" not in line:
                continue
            sm = re.search(
                r"\{\s*name:'([^']+)',\s*turns:(\d+),\s*(.*?)\s*\},?\s*$", line
            )
            if not sm:
                raise ValueError(f"无法解析阶段行：{line}")
            sname, turns, body = sm.group(1), int(sm.group(2)), sm.group(3)
            star = {}
            star_m = re.search(r"costStarItems:\s*\{([^}]*)\}", body)
            if star_m:
                for k, v in re.findall(r"(\w+):\s*(\d+)", star_m.group(1)):
                    star[k] = int(v)
                body = body[: star_m.start()] + body[star_m.end():]
            fields = {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", body)}
            missing = [k for k, _ in RESOURCES if k not in fields]
            if missing:
                raise ValueError(f"奇观 {name} 阶段「{sname}」缺少字段：{missing}")
            stage = {"name": sname, "turns": turns, "star": star}
            for key, _ in RESOURCES:
                stage[key] = fields[key]
            stages.append(stage)
        wonders.append(
            {
                "id": wid,
                "name": name,
                "subtitle": subtitle,
                "preferredPlanets": pref.group(1),
                "stages": stages,
                "totalLines": total_lines,
            }
        )
    return wonders


def calc_wonder_totals(w):
    """整座奇观合计：每回合量 × 阶段回合数，再对各阶段求和。"""
    res = {k: 0 for k, _ in RESOURCES}
    star = {}
    for st in w["stages"]:
        for key, _ in RESOURCES:
            res[key] += st[key] * st["turns"]
        for sid, qty in st["star"].items():
            star[sid] = star.get(sid, 0) + qty * st["turns"]
    return res, star


def parse_total_lines(lines, star_names, wname):
    """解析 totalLines 文案，用于与计算值逐项比对。"""
    res, star = {}, {}
    for line in lines:
        m = re.match(r"^(.*?)([\d,]+(?:\.\d+)?)\s*(万)?\s*(\S*)$", line.strip())
        if not m:
            raise ValueError(f"{wname} totalLines 无法解析：{line!r}")
        prefix, num, wan, tail = m.groups()
        value = float(num.replace(",", "")) * (10000 if wan else 1)
        value = int(round(value))
        if tail == "件":
            item_name = prefix.strip()
            sid = next((k for k, v in star_names.items() if v == item_name), None)
            if sid is None:
                raise ValueError(f"{wname} totalLines 中有未知星工制品：{item_name!r}")
            star[sid] = star.get(sid, 0) + value
        else:
            label = tail if tail in RES_KEY_BY_LABEL else prefix.strip()
            key = RES_KEY_BY_LABEL.get(label)
            if key is None:
                raise ValueError(f"{wname} totalLines 中有未知资源：{line!r}")
            res[key] = res.get(key, 0) + value
    return res, star


def verify_totals(wonders, star_names):
    """校验：每回合 × 回合数 的整座奇观合计必须与源码 totalLines 完全一致。"""
    check_count = 0
    for w in wonders:
        res, star = calc_wonder_totals(w)
        exp_res, exp_star = parse_total_lines(w["totalLines"], star_names, w["name"])
        for key, _ in RESOURCES:
            got, want = res[key], exp_res.get(key, 0)
            if got != want:
                raise AssertionError(
                    f"{w['name']} 资源 {key} 计算值 {got} 与 totalLines {want} 不一致"
                )
            check_count += 1
        for sid in sorted(set(star) | set(exp_star)):
            got, want = star.get(sid, 0), exp_star.get(sid, 0)
            if got != want:
                raise AssertionError(
                    f"{w['name']} 星工制品 {sid} 计算值 {got} 与 totalLines {want} 不一致"
                )
            check_count += 1
    return check_count


def star_text(star_map, star_names):
    if not star_map:
        return "—"
    return "；".join(
        f"{star_names.get(sid, sid)}（{sid}）×{qty}" for sid, qty in star_map.items()
    )


def style_cell(cell, *, bold=False, color="1F2937", size=11, fill=None,
               align="left", wrap=False, border=BORDER, num_format=None):
    cell.font = Font(name=FONT, size=size, bold=bold, color=color)
    cell.alignment = Alignment(
        horizontal=align, vertical="center", wrap_text=wrap
    )
    cell.border = border
    if fill is not None:
        cell.fill = fill
    if num_format is not None:
        cell.number_format = num_format


def setup_print(ws, title_rows=None):
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    if title_rows:
        ws.print_title_rows = title_rows


def build_info_sheet(wb, wonders, checks, now_text):
    ws = wb.active
    ws.title = "说明"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 140

    total_stages = sum(len(w["stages"]) for w in wonders)
    total_turns = sum(st["turns"] for w in wonders for st in w["stages"])

    items = [
        ("title", "《航空生涯之旅》奇观各阶段消耗表"),
        ("blank", ""),
        ("meta", "数据来源：src/data/colony/wonders.ts（ALL_WONDERS）；星工制品名称：src/data/starTech/products.ts"),
        ("meta", f"生成时间：{now_text}　·　由 scripts/export-wonders-xlsx.py 自动生成（直接解析 TS 源码，请勿手改数据）"),
        ("blank", ""),
        ("section", "一、口径说明"),
        ("bullet", "1. 原数据中每个阶段的资源字段都是「每回合缴纳量」：玩家每回合提交一次、扣一份（见 hooks/useWonder.ts → submitWonderResources：普通资源走 toStageCost，星工制品走 stage.costStarItems）。"),
        ("bullet", "2. 因此本表同时给出两层数据：每回合消耗（直接对应源码字段）与阶段合计消耗（每回合量 × 阶段回合数）。整座奇观合计 = 各阶段合计之和。"),
        ("bullet", "3. 星工制品同样按回合扣：例如戴森球「恒星触燃」stage 数据写 SP23: 1、持续 3 回合 → 每回合 1 件，阶段合计 3 件。"),
        ("bullet", "4. 普通资源共 11 项：金币、合金、硅片、量子簇、暗物质、星尘、食物、碳块、石油、黄金、科研点。游戏中科研点扣殖民地、其余扣母舰，本表只记录数量，不涉及支付来源。"),
        ("bullet", "5. 「开始回合 / 结束回合」是奇观内从第 1 回合起的序号，每座奇观各自从 1 开始。"),
        ("blank", ""),
        ("section", "二、数据校验"),
        ("bullet", f"解析结果：{len(wonders)} 座奇观、{total_stages} 个阶段、共计 {total_turns} 回合。"),
        ("bullet", f"已按「每回合量 × 持续回合」计算整座奇观合计，并与源码 totalLines 逐项比对：{len(wonders)} 座 × 11 项普通资源 + 星工制品，共 {checks} 项全部一致。"),
    ]
    for w in wonders:
        turns = sum(st["turns"] for st in w["stages"])
        items.append(
            ("bullet", f"· {w['name']}：{len(w['stages'])} 阶段 / {turns} 回合，合计与 totalLines 一致（{w['preferredPlanets']}）。")
        )
    items += [
        ("blank", ""),
        ("section", "三、工作表"),
        ("bullet", "「奇观总览」：每座奇观整座合计（含副标题、推荐星球、阶段数、总回合数、各项资源合计、星工制品合计）。"),
        ("bullet", "「阶段消耗明细」：每个阶段一行。A–G 列为阶段信息；H–S 列为每回合消耗（11 项资源 + 星工制品）；T–AE 列为阶段合计消耗。已冻结表头（可在任意位置横向滚动），并可按奇观、阶段筛选。"),
        ("blank", ""),
        ("section", "四、复现"),
        ("bullet", "改动 src/data/colony/wonders.ts 或星工制品名称后，重新运行 python scripts/export-wonders-xlsx.py 即可生成最新表格；表格本身不手改。"),
        ("blank", ""),
        ("meta", "颜色约定：蓝色系列 = 每回合消耗，绿色系列 = 阶段合计消耗；明细中相邻奇观交替底色区分。"),
    ]

    for idx, (kind, text) in enumerate(items, start=1):
        cell = ws.cell(row=idx, column=1, value=text)
        if kind == "title":
            style_cell(cell, bold=True, color="FFFFFF", size=16, fill=FILL_TITLE, border=Border())
            ws.row_dimensions[idx].height = 36
        elif kind == "section":
            style_cell(cell, bold=True, color="1F3864", size=12, fill=FILL_SECTION, border=Border())
            ws.row_dimensions[idx].height = 26
        elif kind == "bullet":
            style_cell(cell, size=11, wrap=True, border=Border())
            # 列宽 140 约可容纳 70 个中文字符/行
            ws.row_dimensions[idx].height = max(20, ceil(len(text) / 70) * 20 + 4)
        elif kind == "meta":
            style_cell(cell, color="595959", size=10, wrap=True, border=Border())
            ws.row_dimensions[idx].height = max(18, ceil(len(text) / 75) * 18 + 4)
        else:
            ws.row_dimensions[idx].height = 8
    ws.page_setup.orientation = "portrait"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def build_overview_sheet(wb, wonders, star_names):
    ws = wb.create_sheet("奇观总览")
    ws.sheet_view.showGridLines = False
    ncols = 5 + len(RESOURCES) + 1
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    style_cell(ws.cell(1, 1, "奇观总览（整座奇观合计消耗）"), bold=True,
               color="FFFFFF", size=14, fill=FILL_TITLE, align="center", border=Border())
    ws.row_dimensions[1].height = 30
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncols)
    style_cell(
        ws.cell(2, 1, "口径：阶段合计 = 每回合缴纳量 × 阶段回合数；整座奇观合计 = 各阶段合计之和。零值显示为「—」。"),
        size=10, color="404040", fill=FILL_NOTE, align="left", border=Border(),
    )
    ws.row_dimensions[2].height = 20

    headers = ["奇观", "副标题", "推荐星球", "阶段数", "总回合数"] + [
        label for _, label in RESOURCES
    ] + ["星工制品（整座奇观）"]
    for col, h in enumerate(headers, 1):
        style_cell(ws.cell(3, col, h), bold=True, color="FFFFFF", fill=FILL_HEAD,
                   align="center", wrap=True)
    ws.row_dimensions[3].height = 32

    grand_res = {k: 0 for k, _ in RESOURCES}
    grand_star = {}
    total_stages = 0
    total_turns = 0
    for i, w in enumerate(wonders):
        row = 4 + i
        res, star = calc_wonder_totals(w)
        band = FILL_BAND if i % 2 == 0 else None
        stages_n = len(w["stages"])
        turns = sum(st["turns"] for st in w["stages"])
        total_stages += stages_n
        total_turns += turns
        for key, _ in RESOURCES:
            grand_res[key] += res[key]
        for sid, qty in star.items():
            grand_star[sid] = grand_star.get(sid, 0) + qty

        style_cell(ws.cell(row, 1, w["name"]), bold=True, align="center", fill=band)
        style_cell(ws.cell(row, 2, w["subtitle"]), align="left", fill=band)
        style_cell(ws.cell(row, 3, w["preferredPlanets"]), align="center", fill=band)
        style_cell(ws.cell(row, 4, stages_n), align="center", fill=band)
        style_cell(ws.cell(row, 5, turns), align="center", fill=band)
        for j, (key, _) in enumerate(RESOURCES):
            style_cell(ws.cell(row, 6 + j, res[key]), align="right",
                       fill=band, num_format=NUM_FMT)
        style_cell(ws.cell(row, 6 + len(RESOURCES), star_text(star, star_names)),
                   align="left", wrap=True, fill=band)
        ws.row_dimensions[row].height = 22

    grow = 4 + len(wonders)
    style_cell(ws.cell(grow, 1, f"合计（{len(wonders)} 座奇观）"), bold=True,
               align="center", fill=FILL_GRAND)
    style_cell(ws.cell(grow, 2, "—"), align="center", fill=FILL_GRAND)
    style_cell(ws.cell(grow, 3, "—"), align="center", fill=FILL_GRAND)
    style_cell(ws.cell(grow, 4, total_stages), bold=True, align="center", fill=FILL_GRAND)
    style_cell(ws.cell(grow, 5, total_turns), bold=True, align="center", fill=FILL_GRAND)
    for j, (key, _) in enumerate(RESOURCES):
        style_cell(ws.cell(grow, 6 + j, grand_res[key]), bold=True, align="right",
                   fill=FILL_GRAND, num_format=NUM_FMT)
    # 合计行：星工制品各不相同，不逐项罗列（长文本会把行高撑破），改为汇总说明
    qtys = set(grand_star.values())
    if not grand_star:
        grand_star_label = "—"
    elif len(qtys) == 1:
        grand_star_label = f"{len(grand_star)} 种星工制品，各 {next(iter(qtys))} 件"
    else:
        grand_star_label = f"{len(grand_star)} 种星工制品（详见「阶段消耗明细」）"
    style_cell(ws.cell(grow, 6 + len(RESOURCES), grand_star_label),
               bold=True, align="left", wrap=True, fill=FILL_GRAND)
    ws.row_dimensions[grow].height = 26

    widths = [18, 14, 14, 8, 9] + [13] * len(RESOURCES) + [48]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "F4"
    setup_print(ws, "1:3")
    return ws


def build_detail_sheet(wb, wonders, star_names):
    ws = wb.create_sheet("阶段消耗明细")
    ws.sheet_view.showGridLines = False
    n_res = len(RESOURCES)
    base_headers = ["奇观", "副标题", "阶段序号", "阶段名称", "持续回合", "开始回合", "结束回合"]
    per_headers = [label for _, label in RESOURCES] + ["星工制品（每回合）"]
    total_headers = [label for _, label in RESOURCES] + ["星工制品（阶段合计）"]
    ncols = len(base_headers) + len(per_headers) + len(total_headers)  # 7 + 12 + 12 = 31

    # 第 1 行：标题
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    style_cell(
        ws.cell(1, 1, "各阶段消耗明细（阶段数据为每回合缴纳量；阶段合计 = 每回合量 × 阶段回合数）"),
        bold=True, color="FFFFFF", size=14, fill=FILL_TITLE, align="center", border=Border(),
    )
    ws.row_dimensions[1].height = 30

    # 第 2 行：分组表头
    per_start = len(base_headers) + 1                 # H
    total_start = len(base_headers) + len(per_headers) + 1   # T
    groups = [
        (1, len(base_headers), "阶段信息", FILL_HEAD_BASE),
        (per_start, per_start + len(per_headers) - 1, "每回合消耗（提交一次扣一份）", FILL_HEAD_PER),
        (total_start, ncols, "阶段合计消耗（每回合量 × 持续回合）", FILL_HEAD_TOTAL),
    ]
    for c1, c2, text, fill in groups:
        if c2 > c1:
            ws.merge_cells(start_row=2, start_column=c1, end_row=2, end_column=c2)
        style_cell(ws.cell(2, c1, text), bold=True, color="FFFFFF", fill=fill,
                   align="center", border=BORDER)
        for col in range(c1 + 1, c2 + 1):
            ws.cell(2, col).border = BORDER
            ws.cell(2, col).fill = fill
    ws.row_dimensions[2].height = 24

    # 第 3 行：列名
    for col, h in enumerate(base_headers, 1):
        style_cell(ws.cell(3, col, h), bold=True, color="1F2937", fill=FILL_SUB_BASE,
                   align="center", wrap=True)
    for j, h in enumerate(per_headers):
        style_cell(ws.cell(3, per_start + j, h), bold=True, color="1F2937",
                   fill=FILL_SUB_PER, align="center", wrap=True)
    for j, h in enumerate(total_headers):
        style_cell(ws.cell(3, total_start + j, h), bold=True, color="1F2937",
                   fill=FILL_SUB_TOTAL, align="center", wrap=True)
    ws.row_dimensions[3].height = 34

    row = 4
    for wi, w in enumerate(wonders):
        band = FILL_BAND if wi % 2 == 0 else None
        turn_cursor = 0
        for si, st in enumerate(w["stages"], start=1):
            turns = st["turns"]
            start_turn = turn_cursor + 1
            end_turn = turn_cursor + turns
            turn_cursor = end_turn
            border = BORDER_TOP_GROUP if si == 1 else BORDER

            style_cell(ws.cell(row, 1, w["name"]), bold=(si == 1), align="center",
                       fill=band, border=border)
            style_cell(ws.cell(row, 2, w["subtitle"]), align="center", fill=band, border=border)
            style_cell(ws.cell(row, 3, si), align="center", fill=band, border=border)
            style_cell(ws.cell(row, 4, st["name"]), align="left", fill=band, border=border)
            style_cell(ws.cell(row, 5, turns), align="center", fill=band, border=border)
            style_cell(ws.cell(row, 6, start_turn), align="center", fill=band, border=border)
            style_cell(ws.cell(row, 7, end_turn), align="center", fill=band, border=border)
            for j, (key, _) in enumerate(RESOURCES):
                style_cell(ws.cell(row, per_start + j, st[key]), align="right",
                           fill=band, border=border, num_format=NUM_FMT)
            style_cell(ws.cell(row, per_start + n_res, star_text(st["star"], star_names)),
                       align="left", wrap=True, fill=band, border=border)
            for j, (key, _) in enumerate(RESOURCES):
                style_cell(ws.cell(row, total_start + j, st[key] * turns), align="right",
                           fill=band, border=border, num_format=NUM_FMT)
            stage_star = {sid: qty * turns for sid, qty in st["star"].items()}
            style_cell(ws.cell(row, total_start + n_res, star_text(stage_star, star_names)),
                       align="left", wrap=True, fill=band, border=border)
            ws.row_dimensions[row].height = 22
            row += 1

    last_row = row - 1
    widths = [11, 13, 8, 12, 8, 8, 8] + [10] * n_res + [26] + [10] * n_res + [26]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "H4"
    ws.auto_filter.ref = f"A3:{get_column_letter(ncols)}{last_row}"
    setup_print(ws, "1:3")
    return ws, last_row


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    star_names = parse_star_names()
    wonders = parse_wonders()
    checks = verify_totals(wonders, star_names)

    now = datetime.datetime.now()
    date_tag = now.strftime("%Y-%m-%d")
    out_path = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else ROOT / f"奇观各阶段消耗-代码导出-{date_tag}.xlsx"
    )

    wb = Workbook()
    build_info_sheet(wb, wonders, checks, now.strftime("%Y-%m-%d %H:%M"))
    overview = build_overview_sheet(wb, wonders, star_names)
    detail, last_row = build_detail_sheet(wb, wonders, star_names)
    overview.sheet_properties.tabColor = "2F5597"
    detail.sheet_properties.tabColor = "375623"
    wb["说明"].sheet_properties.tabColor = "7F7F7F"
    wb.active = wb.sheetnames.index("奇观总览")
    wb.properties.title = "奇观各阶段消耗"
    wb.properties.subject = "航空生涯之旅 · 所有奇观每阶段消耗"
    wb.properties.creator = "航空生涯之旅 · 代码导出"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)

    total_stages = sum(len(w["stages"]) for w in wonders)
    total_turns = sum(st["turns"] for w in wonders for st in w["stages"])
    print(f"已导出：{out_path}")
    print(f"奇观 {len(wonders)} 座 / 阶段 {total_stages} 个 / 总回合 {total_turns}；明细数据行 4..{last_row}")
    print(f"totalLines 校验通过：{checks} 项")
    for w in wonders:
        turns = sum(st["turns"] for st in w["stages"])
        res, star = calc_wonder_totals(w)
        star_s = star_text(star, star_names)
        print(
            f"  - {w['name']}：{len(w['stages'])} 阶段 {turns} 回合；金币 {res['gold']:,}；"
            f"星工制品 {star_s}"
        )


if __name__ == "__main__":
    main()
