# -*- coding: utf-8 -*-
"""Extract the supplied recipe workbooks into the app's seed data.

The source workbooks are treated as read-only.  Every amount keeps its
original value/unit and raw text; a second, normalised representation is
computed by the front-end so that the original workbook can always be
audited.
"""
from __future__ import annotations

import json
import re
import shutil
from datetime import datetime, timezone, timedelta
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = Path(r"C:\Users\HHW\Desktop\简历")
SOURCE_DIR = ROOT / "source-data"
SAUCE_XLSX = (SOURCE_DIR if (SOURCE_DIR / "菜品酱汁.xlsx").exists() else DESKTOP) / "菜品酱汁.xlsx"
MEAT_XLSX = (SOURCE_DIR if (SOURCE_DIR / "肉类腌制操作规范(3).xlsx").exists() else DESKTOP) / "肉类腌制操作规范(3).xlsx"
OUT_DATA = ROOT / "src" / "data" / "seed.json"
OUT_REVIEW_MD = ROOT / "配方核对清单.md"
OUT_REVIEW_XLSX = ROOT / "配方核对清单.xlsx"
PUBLIC_REVIEW_XLSX = ROOT / "public" / "recipe-review.xlsx"

TZ = timezone(timedelta(hours=8))
NOW = datetime(2026, 12, 1, 10, 40, tzinfo=TZ)

UNIT_ALIASES = {
    "克": "g", "g": "g", "G": "g",
    "千克": "kg", "公斤": "kg", "kg": "kg", "KG": "kg",
    "斤": "斤", "两": "两", "钱": "钱",
    "包": "包", "瓶": "瓶", "罐": "罐", "盒": "盒",
    "支": "支", "个": "个", "条": "条", "块": "块",
    "份": "份", "袋": "袋", "桶": "桶", "听": "听",
}
PACKAGE_UNITS = {"包", "瓶", "罐", "盒", "支", "个", "条", "块", "份", "袋", "桶", "听"}
WEIGHT_UNITS = {"g", "kg", "斤", "两", "钱"}


def norm_text(v) -> str:
    if v is None:
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def slug(*parts: str) -> str:
    raw = "-".join(parts)
    raw = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", raw.lower())
    return re.sub(r"-+", "-", raw).strip("-")[:80]


def parse_amount(raw, name_raw=None):
    """Return (amount, unit, original_text, issue).

    Units are preserved.  A missing/qualitative amount is represented as
    None + unit 适量, never as an invented numeric value.
    """
    text = norm_text(raw)
    original = text
    if not text:
        return None, "适量", original, "数量缺失"
    text = text.replace(" ", "")
    m = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)([A-Za-z\u4e00-\u9fff]+)?", text)
    if m:
        amount = float(m.group(1))
        unit_raw = m.group(2) or ""
        if not unit_raw:
            return amount, "个", original, "单位缺失，已暂记为「个」"
        unit = UNIT_ALIASES.get(unit_raw)
        if not unit:
            return amount, unit_raw, original, f"未知单位「{unit_raw}」"
        if unit in {"少许", "适量"}:
            return None, "适量", original, "数量为定性描述"
        return amount, unit, original, None
    # qualitative descriptions
    if any(x in text for x in ("少许", "适量", "少量")):
        return None, "适量", original, "数量为定性描述，待确认"
    # name contains its own amount, e.g. 陈醋4两
    if name_raw:
        m2 = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*(克|g|千克|公斤|kg|斤|两|钱|包|瓶|罐|盒|支)\s*$", norm_text(name_raw))
        if m2:
            unit = UNIT_ALIASES.get(m2.group(2), m2.group(2))
            return float(m2.group(1)), unit, original, "名称内含用量，与数量列不一致，待确认"
    return None, "适量", original, f"无法解析数量「{text}」，待确认"


def ingredient(name, raw_amount, *, original_name=None, note=None):
    amount, unit, original, issue = parse_amount(raw_amount, original_name or name)
    item = {
        "id": "",
        "name": norm_text(name),
        "amount": amount,
        "unit": unit,
        "originalText": original,
        "originalName": norm_text(original_name or name),
        "packageSizeGrams": None,
        "note": note or "",
    }
    return item, issue


def split_qualitative_name(name: str) -> tuple[str, str]:
    """Turn '姜蓉适量' into ('姜蓉', '适量') without inventing a number."""
    text = norm_text(name)
    for suffix in ("适量", "少许", "少量"):
        if text.endswith(suffix) and len(text) > len(suffix):
            return text[: -len(suffix)].strip(), suffix
    return text, ""


def add_ingredients(ws, start_row, end_row, name_col, amount_col, *, skip_names=(), issues=None):
    out = []
    for r in range(start_row, end_row + 1):
        n = norm_text(ws.cell(r, name_col).value)
        a = ws.cell(r, amount_col).value
        if not n:
            continue
        if any(k == n or (k and k in n) for k in skip_names):
            continue
        stripped, qual = split_qualitative_name(n)
        if qual and not norm_text(a):
            n = stripped
            a = qual
        item, issue = ingredient(n, a, original_name=n)
        if issue:
            issues.append(f"第{r}行「{n}」：{issue}")
        out.append(item)
    return out


# ---------------------------------------------------------------------------
# Sauce workbook, Sheet2 blocks
# ---------------------------------------------------------------------------
SAUCE_BLOCKS = [
    # key, raw title, name, code, dish, name col, amount col, start, end
    ("A2", "A 料（节瓜）", "A料（节瓜）", "A", "节瓜", 1, 2, 3, 11),
    ("B2", "B 料（西兰花）", "B料（西兰花）", "B", "西兰花", 3, 4, 3, 13),
    ("D15", "D料（白菜花）", "D料（白菜花）", "D", "白菜花", 1, 2, 16, 26),
    ("E15", "E 料（豆腐）", "E料（豆腐）", "E", "豆腐", 3, 4, 16, 26),
    ("G28", "G  料（豆角、小炒肉）", "G料（豆角、小炒肉）", "G", "豆角、小炒肉", 1, 2, 29, 38),
    ("H28", "H 料（水蛋）", "H料（水蛋）", "H", "水蛋", 3, 4, 29, 34),
    ("K40", "K  料（茄子）", "K料（茄子）", "K", "茄子", 1, 2, 41, 52),
    ("C40", "C 料  (莲藕)", "C料（莲藕）", "C", "莲藕", 3, 4, 41, 51),
    ("F55", "F 料（香干）", "F料（香干）", "F", "香干", 1, 2, 56, 66),
    ("J55", "J 卤水", "J卤水", "J", "卤水", 3, 4, 56, 62),
    ("M68", "M 料（糖醋）", "M料（糖醋）", "M", "糖醋", 1, 2, 69, 74),
    ("N68", "N 料  （咖喱）", "N料（咖喱）", "N", "咖喱", 3, 4, 69, 76),
    ("P79", "P料 （沙茶味）", "P料（沙茶味）", "P", "沙茶味", 1, 2, 80, 87),
    ("Q79", "Q料（红烧肉）", "Q料（红烧肉）", "Q", "红烧肉", 3, 4, 80, 89),
    ("R92", "R料（烧汁）", "R料（烧汁）", "R", "烧汁", 1, 2, 93, 99),
    ("S92", "S料（黑椒汁）", "S料（黑椒汁）", "S", "黑椒汁", 3, 4, 93, 102),
    ("Y107", "Y料（罗宋味）", "Y料（罗宋味）", "Y", "罗宋味", 1, 2, 108, 114),
    ("X107", "X料（豉汁味）", "X料（豉汁味）", "X", "豉汁味", 3, 4, 108, 118),
    ("Z122", "Z料（鱼香）", "Z料（鱼香）", "Z", "鱼香", 1, 2, 123, 130),
    ("L122", "L料（蚝油）", "L料（蚝油）", "L", "蚝油", 3, 4, 123, 128),
    ("S133", "S料（金汤）", "S料（金汤）", "S", "金汤", 1, 2, 134, 140),
    ("T133", "T料（", "T料（未命名）", "T", "未命名", 3, 4, 134, 140),
]


def extract_sauces():
    wb = openpyxl.load_workbook(SAUCE_XLSX, data_only=True)
    ws = wb["Sheet2"]
    recipes, review = [], []
    for key, title, name, code, dish, nc, ac, start, end in SAUCE_BLOCKS:
        issues, notes = [], []
        ingredients = add_ingredients(ws, start, end, nc, ac, issues=issues)
        if key == "Z122":
            issues.append("原料名称本身含有「4两/8两/1斤」等用量，数量列却是 5000克/110000克 等大数值；无法判断哪一列是真实用量，已锁定待核对。")
        if key in {"S133", "T133"}:
            issues.append("源表该配方为空或标题不完整，未提取到任何原料；已保留占位记录，待人工补充。")
        if key == "S92" and name == "S料（黑椒汁）":
            notes.append("源表另有一个同名编号 S 的「金汤」配方，系统按名称分开保存，未合并。")
        if key == "G28":
            notes.append("源表标题同时写了豆角、小炒肉，未擅自拆成两个配方。")
        status = "blocked" if key in {"Z122", "S133", "T133"} else ("needs-review" if issues else "ready")
        recipe = {
            "id": "sauce-" + slug(code, dish, key),
            "kind": "sauce",
            "name": name,
            "code": code,
            "dish": dish,
            "sourceLabel": title,
            "sourceFile": SAUCE_XLSX.name,
            "sourceSheet": "Sheet2",
            "sourceRange": f"A{start}:D{end}",
            "standardBatchWeight": None,
            "batchWeightUnit": "kg",
            "batchWeightSource": "unset",
            "ingredients": ingredients,
            "status": status,
            "issues": issues,
            "notes": notes,
            "legacy": False,
            "version": 1,
            "updatedAt": NOW.isoformat(),
        }
        for i, ing in enumerate(recipe["ingredients"], 1):
            ing["id"] = f"{recipe['id']}-i{i}"
        recipes.append(recipe)
        review.append(recipe)
    return recipes, review, wb


# ---------------------------------------------------------------------------
# Meat workbook: standard A4 recipe sheets
# ---------------------------------------------------------------------------
STANDARD_MEAT = {
    "鲜猪肉片": dict(name="鲜猪肉片", meat="猪肉片", weight=75, rows=4, cols="B:I", sheet="鲜猪肉片"),
    "鲜肉丝": dict(name="新鲜猪肉丝", meat="猪肉丝", weight=75, rows=4, cols="B:I", sheet="鲜肉丝"),
    "毛毛肉丝": dict(name="毛毛肉丝", meat="毛毛肉", weight=75, rows=4, cols="B:I", sheet="毛毛肉丝"),
    "黑椒鸡扒": dict(name="黑椒鸡扒", meat="鸡扒", weight=100, rows=4, cols="C:H", sheet="黑椒鸡扒"),
    "奥尔良鸡扒": dict(name="奥尔良鸡扒", meat="鸡扒", weight=100, rows=4, cols="C:G", sheet="奥尔良鸡扒"),
    "鸡腿、鸡翅": dict(name="鸡腿、鸡翅", meat="鸡腿、鸡翅", weight=100, rows=4, cols="B:I", sheet="鸡腿、鸡翅"),
    "鸡肉、鸭肉": dict(name="鸡肉、鸭肉", meat="鸡肉、鸭肉", weight=75, rows=4, cols="B:I", sheet="鸡肉、鸭肉"),
    "排骨": dict(name="排骨", meat="排骨", weight=75, rows=4, cols="B:H", sheet="排骨"),
    "蒜香排骨": dict(name="蒜香排骨", meat="排骨", weight=75, rows=4, cols="B:I", sheet="蒜香排骨"),
    "孜然鸡翅根": dict(name="孜然鸡翅根", meat="鸡翅根", weight=80, rows=4, cols="C:H", sheet="孜然鸡翅根"),
    "豉汁蒸排骨": dict(name="豉汁蒸排骨", meat="排骨", weight=75, rows=4, cols="B:I", sheet="豉汁蒸排骨"),
    "冬菇蒸鸡": dict(name="冬菇蒸鸡", meat="鸡肉", weight=75, rows=4, cols="B:K", sheet="冬菇蒸鸡"),
    "炒鸡": dict(name="炒鸡", meat="鸡肉", weight=100, rows=4, cols="B:I", sheet="炒鸡"),
    "孜然排骨": dict(name="孜然排骨", meat="排骨", weight=80, rows=4, cols="C:E", sheet="孜然排骨"),
    "豆豉排骨": dict(name="豆豉排骨", meat="排骨", weight=70, rows=4, cols="B:I", sheet="豆豉排骨"),
    "奥尔良鸡翅根": dict(name="奥尔良鸡翅根", meat="鸡翅根", weight=80, rows=4, cols="C:G", sheet="奥尔良鸡翅根"),
    "腌鱼片": dict(name="腌鱼片", meat="鱼片", weight=75, rows=4, cols="C:I", sheet="腌鱼片"),
    "蒜香炸鸡中翅": dict(name="蒜香炸鸡中翅", meat="鸡中翅", weight=75, rows=4, cols="C:I", sheet="蒜香炸鸡中翅"),
    "蒜香鸡翅根": dict(name="蒜香鸡翅根", meat="鸡翅根", weight=100, rows=4, cols="C:G", sheet="蒜香鸡翅根"),
    "京都骨": dict(name="京都骨", meat="排骨", weight=75, rows=4, cols="C:I", sheet="京都骨"),
    "排骨腊味饭": dict(name="排骨腊味饭", meat="排骨", weight=60, rows=4, cols="C:I", sheet="排骨腊味饭"),
    "蜜汁排骨": dict(name="蜜汁排骨", meat="排骨", weight=100, rows=4, cols="C:G", sheet="蜜汁排骨"),
    "冬菇滑鸡饭": dict(name="冬菇滑鸡饭", meat="鸡肉、腊肠", weight=75, rows=4, cols="B:K", sheet="冬菇滑鸡饭"),
    "泰式蒸排骨": dict(name="泰式蒸排骨", meat="排骨", weight=70, rows=4, cols="B:I", sheet="泰式蒸排骨"),
    "肉饼": dict(name="蒸肉饼", meat="猪肉", weight=100, rows=4, cols="C:I", sheet="肉饼", review="源表没有明确的基准肉量，配方内「肉胶100斤+肉碎100斤」推算为100kg；已标记待确认。"),
}


def parse_unit_amount_text(v):
    text = norm_text(v)
    if not text:
        return None, "适量", "", "数量缺失"
    # Do not split "1.6罐" incorrectly; parse prefix number + unit
    m = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)\s*([A-Za-z\u4e00-\u9fff]+)", text)
    if m:
        amount = float(m.group(1))
        unit_raw = m.group(2)
        unit = UNIT_ALIASES.get(unit_raw, unit_raw)
        if unit in WEIGHT_UNITS or unit in PACKAGE_UNITS:
            return amount, unit, text, None
    for q in ("少许", "适量", "少量"):
        if q in text:
            return None, "适量", text, "数量为定性描述，待确认"
    return None, "适量", text, f"无法解析数量「{text}」"


def extract_standard_meat_sheet(wb, key, cfg):
    ws = wb[cfg["sheet"]]
    issues, notes = [], []
    ingredients = []
    # rows 4-5, only the configured columns
    col_start, col_end = cfg["cols"].split(":")
    c1 = openpyxl.utils.column_index_from_string(col_start)
    c2 = openpyxl.utils.column_index_from_string(col_end)
    for r in (4, 5):
        # Many sheets merge A5:A9 as the "步骤" block.  Row 5 then contains
        # prose, not an ingredient, so do not scan it in that case.
        if r == 5 and norm_text(ws.cell(5, 1).value).startswith("步骤"):
            continue
        for c in range(c1, c2 + 1):
            raw = norm_text(ws.cell(r, c).value)
            if not raw:
                continue
            # Extract name + amount from one cell.
            m = re.match(r"^(.+?)\s*([0-9]+(?:\.[0-9]+)?\s*(?:克|g|千克|公斤|kg|斤|两|钱|包|瓶|罐|盒|支))$", raw)
            if m:
                name = m.group(1).strip()
                amount_raw = m.group(2).strip()
            else:
                # name and amount separated by whitespace, last token numeric
                m2 = re.match(r"^(.+?)\s+([0-9].*)$", raw)
                if m2:
                    name, amount_raw = m2.group(1).strip(), m2.group(2).strip()
                else:
                    name, amount_raw = raw, ""
            amount, unit, original, issue = parse_unit_amount_text(amount_raw)
            if issue:
                issues.append(f"「{raw}」：{issue}")
            if name in {"肉胶", "肉碎", "毛毛肉", "腊肠", "腊肠片", "排骨"}:
                notes.append(f"主料「{name} {original or raw}」不计入腌制料统计。")
                continue
            ingredients.append({
                "id": "",
                "name": name,
                "amount": amount,
                "unit": unit,
                "originalText": original or raw,
                "originalName": name,
                "packageSizeGrams": None,
                "note": "",
            })
    if cfg.get("review"):
        issues.append(cfg["review"])
    if not ingredients:
        issues.append("未提取到腌制料。")
    status = "needs-review" if issues else "ready"
    recipe = {
        "id": "marinade-" + slug(cfg["name"], cfg["sheet"]),
        "kind": "marinade",
        "name": cfg["name"],
        "meatName": cfg["meat"],
        "sourceLabel": norm_text(ws["A4"].value),
        "sourceFile": MEAT_XLSX.name,
        "sourceSheet": cfg["sheet"],
        "sourceRange": f"{cfg['cols'].split(':')[0]}4:{cfg['cols'].split(':')[1]}5",
        "standardMeatWeight": cfg["weight"],
        "meatWeightUnit": "kg",
        "ingredients": ingredients,
        "status": status,
        "issues": issues,
        "notes": notes,
        "legacy": False,
        "version": 1,
        "updatedAt": NOW.isoformat(),
    }
    for i, ing in enumerate(recipe["ingredients"], 1):
        ing["id"] = f"{recipe['id']}-i{i}"
    return recipe


def extract_meat_workbook():
    wb = openpyxl.load_workbook(MEAT_XLSX, data_only=True)
    recipes = []
    # Standard sheets
    for key, cfg in STANDARD_MEAT.items():
        recipes.append(extract_standard_meat_sheet(wb, key, cfg))

    # 鲜肉丝 sheet contains a second block K:S; keep it separate and flag it.
    ws = wb["鲜肉丝"]
    issues, notes = [], ["该配方位于「鲜肉丝」工作表右侧，源表标题仍为肉片，疑似历史版本，未与左侧配方合并。"]
    ingredients = []
    for c in range(12, 20):  # L:S
        raw = norm_text(ws.cell(4, c).value)
        if not raw:
            continue
        m = re.match(r"^(.+?)\s*([0-9]+(?:\.[0-9]+)?\s*(?:克|g|千克|公斤|kg|斤|两|钱|包|瓶|罐|盒|支))$", raw)
        if m:
            name, amount_raw = m.group(1).strip(), m.group(2).strip()
        else:
            name, amount_raw = raw, ""
        amount, unit, original, issue = parse_unit_amount_text(amount_raw)
        if issue:
            issues.append(f"「{raw}」：{issue}")
        if name in {"肉片", "猪肉", "排骨"}:
            notes.append(f"主料「{name}」不计入腌制料统计。")
            continue
        ingredients.append({
            "id": "", "name": name, "amount": amount, "unit": unit,
            "originalText": original or raw, "originalName": name,
            "packageSizeGrams": None, "note": "",
        })
    rec = {
        "id": "marinade-" + slug("鲜肉片", "鲜肉丝右侧"),
        "kind": "marinade",
        "name": "鲜肉片（鲜肉丝页右侧）",
        "meatName": "猪肉片",
        "sourceLabel": "肉片（75公斤）",
        "sourceFile": MEAT_XLSX.name,
        "sourceSheet": "鲜肉丝",
        "sourceRange": "L4:S5",
        "standardMeatWeight": 75,
        "meatWeightUnit": "kg",
        "ingredients": ingredients,
        "status": "needs-review",
        "issues": issues,
        "notes": notes,
        "legacy": False,
        "version": 1,
        "updatedAt": NOW.isoformat(),
    }
    for i, ing in enumerate(rec["ingredients"], 1):
        ing["id"] = f"{rec['id']}-i{i}"
    recipes.append(rec)

    # 蜜汁排骨2 is a vertical table, and is actually named 蜜汁炸排骨.
    ws = wb["蜜汁排骨2"]
    issues, notes = [], ["源表为纵向小表，标题「蜜汁炸排骨」，标准肉量来自第7行排骨 75000克。"]
    ingredients = []
    for r in range(2, 7):
        name = norm_text(ws.cell(r, 2).value)
        raw = ws.cell(r, 3).value
        if not name or name == "排骨":
            continue
        # C column is grams; D column is jin, use grams as the precise value
        amount, unit, original, issue = parse_unit_amount_text(raw)
        if issue:
            issues.append(f"「{name}」：{issue}")
        ingredients.append({
            "id": "", "name": name, "amount": amount, "unit": unit,
            "originalText": original, "originalName": name,
            "packageSizeGrams": None, "note": "",
        })
    rec = {
        "id": "marinade-" + slug("蜜汁炸排骨", "蜜汁排骨2"),
        "kind": "marinade",
        "name": "蜜汁炸排骨",
        "meatName": "排骨",
        "sourceLabel": "蜜汁炸排骨",
        "sourceFile": MEAT_XLSX.name,
        "sourceSheet": "蜜汁排骨2",
        "sourceRange": "A2:D8",
        "standardMeatWeight": 75,
        "meatWeightUnit": "kg",
        "ingredients": ingredients,
        "status": "needs-review",
        "issues": issues,
        "notes": notes,
        "legacy": False,
        "version": 1,
        "updatedAt": NOW.isoformat(),
    }
    for i, ing in enumerate(rec["ingredients"], 1):
        ing["id"] = f"{rec['id']}-i{i}"
    recipes.append(rec)

    # Excluded/non-recipe sheets are retained in the review sheet, not as recipes.
    excluded = [
        {"sheet": "蜜汁炸排骨", "reason": "工作表只有一张图片，没有可读取的配方文本；同名有效配方在「蜜汁排骨2」中，未重复创建。"},
        {"sheet": "黑椒汁", "reason": "内容为黑椒意粉汁（酱汁）而非肉类腌制，未混入腌制配方。"},
        {"sheet": "Sheet2", "reason": "空白工作表。"},
    ]
    return recipes, excluded


# ---------------------------------------------------------------------------
# Legacy meat/seasoning tables in 菜品酱汁.xlsx / Sheet4
# ---------------------------------------------------------------------------
def extract_legacy_sheet4():
    wb = openpyxl.load_workbook(SAUCE_XLSX, data_only=True)
    ws = wb["Sheet4"]
    rows = [
        dict(r=1, name="牛肉", meat="牛肉", weight=100, cols="C1:H2", same_as=None),
        dict(r=3, name="肉片", meat="猪肉片", weight=100, cols="C3:H4", same_as=None),
        dict(r=5, name="鸡腿", meat="鸡腿", weight=100, cols="C5:G5", same_as=None),
        dict(r=6, name="鸭肉、鸭翅根", meat="鸭肉、鸭翅根", weight=100, cols="C6:G6", same_as="鸡腿", blocked=True),
        dict(r=7, name="鸡肉、鸡翅、中翅", meat="鸡肉、鸡翅、中翅", weight=100, cols="C7:G7", same_as="鸡腿", blocked=True),
        dict(r=8, name="盐焗鸭翅根", meat="鸭翅根", weight=100, cols="C8:H9", same_as=None),
        dict(r=10, name="盐焗鸡翅根", meat="鸡翅根", weight=100, cols="C10:G10", same_as="盐焗鸭翅根", blocked=True),
        dict(r=11, name="黑椒鸡扒（400斤版）", meat="鸡扒", weight=200, cols="C11:H12", same_as=None),
        dict(r=13, name="奥尔良鸡扒（400斤版）", meat="鸡扒", weight=200, cols="C13:G14", same_as=None),
    ]
    recipes = []
    for row in rows:
        r = row["r"]
        # Parse individual cells in the given rectangular area.
        c1, r1 = re.match(r"([A-Z]+)(\d+)", row["cols"].split(":")[0]).groups()
        c2, r2 = re.match(r"([A-Z]+)(\d+)", row["cols"].split(":")[1]).groups()
        c1i = openpyxl.utils.column_index_from_string(c1)
        c2i = openpyxl.utils.column_index_from_string(c2)
        r1i, r2i = int(r1), int(r2)
        issues, notes = [], ["该配方来自《菜品酱汁.xlsx》Sheet4 的旧版肉料表，与《肉类腌制操作规范(3).xlsx》可能存在同名不同配方，系统未合并。"]
        ingredients = []
        for rr in range(r1i, r2i + 1):
            for cc in range(c1i, c2i + 1):
                raw = norm_text(ws.cell(rr, cc).value)
                if not raw or raw == "同上":
                    continue
                m = re.match(r"^(.+?)\s*([0-9]+(?:\.[0-9]+)?\s*(?:克|g|千克|公斤|kg|斤|两|钱|包|瓶|罐|盒|支))$", raw)
                if m:
                    nm, ar = m.group(1).strip(), m.group(2).strip()
                else:
                    m2 = re.match(r"^(.+?)\s+([0-9].*)$", raw)
                    if m2:
                        nm, ar = m2.group(1).strip(), m2.group(2).strip()
                    else:
                        nm, ar = raw, ""
                if not ar:
                    stripped, qual = split_qualitative_name(nm)
                    if qual:
                        nm, ar = stripped, qual
                amount, unit, original, issue = parse_unit_amount_text(ar)
                if issue:
                    issues.append(f"「{raw}」：{issue}")
                if nm == "姜蓉":
                    issues.append("「姜蓉适量」为定性描述，已保留为待确认，不编造克数。")
                ingredients.append({
                    "id": "", "name": nm, "amount": amount, "unit": unit,
                    "originalText": raw if ar in {"适量", "少许", "少量"} else (original or raw),
                    "originalName": nm,
                    "packageSizeGrams": None, "note": "",
                })
        if row.get("same_as"):
            issues.append(f"源表写「同上」，本配方未复制上一行用量，已锁定待人工确认（参考：{row['same_as']}）。")
        status = "blocked" if row.get("blocked") else ("needs-review" if issues else "ready")
        rec = {
            "id": "marinade-legacy-" + slug(row["name"]),
            "kind": "marinade",
            "name": row["name"],
            "meatName": row["meat"],
            "sourceLabel": f"Sheet4 第{r}行",
            "sourceFile": SAUCE_XLSX.name,
            "sourceSheet": "Sheet4",
            "sourceRange": row["cols"],
            "standardMeatWeight": row["weight"],
            "meatWeightUnit": "kg",
            "ingredients": ingredients,
            "status": status,
            "issues": issues,
            "notes": notes,
            "legacy": True,
            "version": 1,
            "updatedAt": NOW.isoformat(),
        }
        for i, ing in enumerate(rec["ingredients"], 1):
            ing["id"] = f"{rec['id']}-i{i}"
        recipes.append(rec)
    return recipes


def mark_duplicates(recipes):
    seen = {}
    for rec in recipes:
        key = rec["name"]
        seen.setdefault(key, []).append(rec)
    for name, group in seen.items():
        if len(group) > 1:
            for rec in group:
                rec["duplicateGroup"] = name
                rec["notes"].append(
                    f"发现 {len(group)} 个同名配方（{rec['sourceFile']} / {rec['sourceSheet']}），系统按来源分开保存，未合并。"
                )
                if rec["status"] == "ready":
                    rec["status"] = "needs-review"
                if "存在同名但不同来源/用量的配方，未合并" not in rec["issues"]:
                    rec["issues"].append("存在同名但不同来源/用量的配方，未合并，请核对使用哪一个版本。")


def build_review_rows(sauces, marinades, excluded):
    rows = []
    idx = 0
    for rec in sauces + marinades:
        idx += 1
        std = rec.get("standardBatchWeight")
        std_text = f"{std} kg" if std is not None else "未设置"
        if rec["kind"] == "marinade":
            std_text = f"{rec['standardMeatWeight']} kg 肉"
        rows.append([
            idx, "复合酱料" if rec["kind"] == "sauce" else "肉类腌制",
            rec["name"], rec["sourceFile"], rec["sourceSheet"], rec["sourceRange"],
            std_text, len(rec["ingredients"]),
            {"ready": "可用", "needs-review": "待核对", "blocked": "已锁定"}[rec["status"]],
            "；".join(rec["issues"]) or "—",
            "；".join(rec["notes"]) or "—",
        ])
    for ex in excluded:
        idx += 1
        rows.append([idx, "未纳入", "—", MEAT_XLSX.name, ex["sheet"], "—", "—", 0, "未纳入", ex["reason"], ""])
    return rows


def write_review_xlsx(rows, sauces, marinades):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "配方核对清单"
    headers = ["序号", "类型", "配方名称", "来源文件", "来源工作表", "原始区域", "标准量", "原料/腌制料数", "状态", "问题", "备注"]
    ws.append(headers)
    for row in rows:
        ws.append(row)
    header_fill = PatternFill("solid", fgColor="1F4E78")
    for c in ws[1]:
        c.fill = header_fill
        c.font = Font(bold=True, color="FFFFFF")
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    widths = [6, 12, 28, 26, 16, 14, 16, 14, 10, 60, 60]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(vertical="top", wrap_text=True)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    # Second sheet: every ingredient, preserving raw values
    ws2 = wb.create_sheet("原料明细")
    ws2.append(["配方类型", "配方名称", "来源", "腌制肉类", "标准肉量(kg)", "原料名称", "原始数量文本", "数值", "单位", "状态"])
    status_map = {"ready": "可用", "needs-review": "待核对", "blocked": "已锁定"}
    for rec in sauces + marinades:
        for ing in rec["ingredients"]:
            ws2.append([
                "酱料" if rec["kind"] == "sauce" else "腌制",
                rec["name"], f"{rec['sourceFile']} / {rec['sourceSheet']}",
                rec.get("meatName", ""), rec.get("standardMeatWeight", ""),
                ing["name"], ing["originalText"], ing["amount"], ing["unit"],
                status_map.get(rec["status"], rec["status"]),
            ])
    for c in ws2[1]:
        c.fill = header_fill
        c.font = Font(bold=True, color="FFFFFF")
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for i, w in enumerate([10, 28, 34, 20, 14, 20, 18, 10, 8, 10], 1):
        ws2.column_dimensions[get_column_letter(i)].width = w
    ws2.freeze_panes = "A2"
    ws2.auto_filter.ref = ws2.dimensions
    wb.save(OUT_REVIEW_XLSX)
    PUBLIC_REVIEW_XLSX.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUT_REVIEW_XLSX, PUBLIC_REVIEW_XLSX)


def write_review_md(rows, sauces, marinades):
    lines = []
    lines.append("# 配方核对清单")
    lines.append("")
    lines.append(f"生成时间：2026-12-01 10:40（Asia/Shanghai）")
    lines.append("")
    lines.append("> 说明：本清单由两份源 Excel 自动提取，所有原始用量与单位均保留。标记为「待核对」或「已锁定」的配方，请在系统「配方管理」中人工确认后再用于生产统计。系统没有编造缺失数量，也没有把包装单位换算成克。")
    lines.append("")
    lines.append("## 汇总")
    lines.append("")
    lines.append(f"- 复合酱料：{len(sauces)} 个（可用 {sum(1 for x in sauces if x['status']=='ready')}，待核对 {sum(1 for x in sauces if x['status']=='needs-review')}，锁定 {sum(1 for x in sauces if x['status']=='blocked')}）")
    lines.append(f"- 肉类腌制：{len(marinades)} 个（可用 {sum(1 for x in marinades if x['status']=='ready')}，待核对 {sum(1 for x in marinades if x['status']=='needs-review')}，锁定 {sum(1 for x in marinades if x['status']=='blocked')}）")
    lines.append("")
    lines.append("## 重点核对项")
    lines.append("")
    lines.append("1. **酱料标准批次产量源表未提供**：所有酱料的标准批次产量均为「未设置」。系统不允许把 BOM 原料总重直接当成成品产量；请管理员在配方管理中逐项录入，或使用录入端提供的“标准配方倍率”临时方式。")
    lines.append("2. **Z料（鱼香）**：原料名称含 4两/8两/1斤，数量列却是 5000克/110000克/120000克 等，明显不一致，已锁定。")
    lines.append("3. **S料（金汤）/ T料（未命名）**：源表为空或标题不完整，已保留占位并锁定。")
    lines.append("4. **盐焗鸡翅根、鸭肉/鸡肉等**：旧版 Sheet4 使用「同上」，系统没有复制上一行用量，已锁定待确认。")
    lines.append("5. **黑椒鸡扒、奥尔良鸡扒**：旧版 Sheet4 与新版操作规范的肉量与用量不同，同名配方分别保留，未合并。")
    lines.append("6. **姜蓉适量、芝麻油少许**：保留定性描述，未编造克数。")
    lines.append("7. **包/瓶/罐/盒**：保留独立包装单位，默认不换算成克；管理员可为单个原料设置每包装克数，但统计仍按包装单位分列。")
    lines.append("")
    lines.append("## 配方明细")
    lines.append("")
    lines.append("| 序号 | 类型 | 配方名称 | 来源 | 标准量 | 原料数 | 状态 | 问题 |")
    lines.append("|---:|---|---|---|---:|---:|---|---|")
    for row in rows:
        issues = row[9].replace("|", "\\|")
        lines.append(f"| {row[0]} | {row[1]} | {row[2]} | {row[3]} / {row[4]} | {row[6]} | {row[7]} | {row[8]} | {issues} |")
    lines.append("")
    lines.append("## 可下载文件")
    lines.append("")
    lines.append("- `配方核对清单.xlsx`：含「配方核对清单」「原料明细」两个工作表。")
    lines.append("- 系统内「配方管理」页可直接编辑并确认。")
    OUT_REVIEW_MD.write_text("\n".join(lines), encoding="utf-8")


def main():
    sauces, review_sauces, _ = extract_sauces()
    marinades, excluded = extract_meat_workbook()
    marinades += extract_legacy_sheet4()
    # sort by source and original order
    mark_duplicates(sauces)
    mark_duplicates(marinades)
    rows = build_review_rows(sauces, marinades, excluded)
    payload = {
        "schemaVersion": 1,
        "generatedAt": NOW.isoformat(),
        "sources": [
            {"file": SAUCE_XLSX.name, "sheets": ["Sheet2", "Sheet4"], "purpose": "复合酱料 + 旧版肉料表"},
            {"file": MEAT_XLSX.name, "sheets": "24 个有效配方表", "purpose": "肉类腌制"},
        ],
        "sauces": sauces,
        "marinades": marinades,
        "excluded": excluded,
        "review": {
            "sauceCount": len(sauces),
            "marinadeCount": len(marinades),
            "ready": sum(1 for x in sauces + marinades if x["status"] == "ready"),
            "needsReview": sum(1 for x in sauces + marinades if x["status"] == "needs-review"),
            "blocked": sum(1 for x in sauces + marinades if x["status"] == "blocked"),
        },
    }
    OUT_DATA.parent.mkdir(parents=True, exist_ok=True)
    OUT_DATA.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    write_review_xlsx(rows, sauces, marinades)
    write_review_md(rows, sauces, marinades)
    print("sauces", len(sauces), "marinades", len(marinades))
    print("status", payload["review"])
    print("wrote", OUT_DATA)
    print("wrote", OUT_REVIEW_XLSX)
    print("wrote", OUT_REVIEW_MD)


if __name__ == "__main__":
    main()
