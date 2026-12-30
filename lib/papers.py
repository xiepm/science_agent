"""PaperPilot's local, single-request UTF-8 JSON document bridge."""

import csv
import io
import json
import math
import re
import statistics
import sys
from pathlib import Path

TEXT_LIMIT = 120_000
SHORTENED = "\n【摘录达到长度上限，后续内容未包含。】"


class InputError(Exception):
    pass


def clean(value):
    """Remove control characters that Word cannot store in XML."""
    return re.sub(r"[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]", "", str(value))


def clip(value, limit, suffix="…"):
    return value if len(value) <= limit else value[:limit - len(suffix)] + suffix


def excerpt(parts):
    result, length = [], 0
    for part in parts:
        length += len(part) + bool(result)
        result.append(part[:TEXT_LIMIT + 1])
        if length > TEXT_LIMIT:
            break
    return clip("\n".join(result), TEXT_LIMIT, SHORTENED)


def extracted(kind, text, summary, stats=""):
    return {"kind": kind, "text": text, "summary": clip(summary, 200), "stats": stats}


def pdf_content(path):
    from pypdf import PdfReader

    with path.open("rb") as handle:
        pdf = PdfReader(handle)
        if pdf.is_encrypted and not pdf.decrypt(""):
            raise InputError("PDF 已加密，请提供可直接打开的副本。")
        pages, count, empty, size, first = [], len(pdf.pages), 0, 0, ""
        for number, page in enumerate(pdf.pages, 1):
            try:
                body = clean(page.extract_text() or "").strip()
            except Exception:
                body = ""
            if not body:
                empty += 1
                body = "【此页未提取到文字，需核对原页或进行 OCR。】"
            elif not first:
                first = body[:240]
            pages.append(f"【第 {number} 页】\n{body[:TEXT_LIMIT+1]}")
            size += len(pages[-1]) + 2
            if size > TEXT_LIMIT:
                break
    if len(pages) == empty:
        raise InputError("PDF 未提取到可读文字。如为扫描件，请先进行 OCR。")
    text = clip("\n\n".join(pages), TEXT_LIMIT, SHORTENED)
    summary = f"PDF 共 {count} 页，已按文件页序提取至第 {len(pages)} 页。"
    if empty:
        summary += f"其中 {empty} 页未识别出文字。"
    if text.endswith(SHORTENED):
        summary += "内容已截断。"
    return extracted("pdf", text, summary + "图片、公式和多栏排版请核对原文。开头摘录：" + cell_text(first))


def docx_content(path):
    from docx import Document
    from docx.text.paragraph import Paragraph

    with path.open("rb") as handle:
        doc = Document(handle)
    paragraphs = tables = 0

    def blocks():
        nonlocal paragraphs, tables
        for block in doc.iter_inner_content():
            if isinstance(block, Paragraph):
                paragraphs += 1
                if block.text.strip():
                    yield f"【段 {paragraphs}】{block.text.strip()}"
            else:
                tables += 1
                for row_no, row in enumerate(block.rows, 1):
                    values = [c.text.strip().replace("\n", " / ") for c in row.cells]
                    if any(values):
                        yield f"【表 {tables} 行 {row_no}】" + " | ".join(values)

    text = excerpt(blocks())
    if not text.strip():
        raise InputError("Word 正文及表格中没有可提取的文字。请检查文档是否只包含图片。")
    summary = f"Word 正文读取至第 {paragraphs} 段，涉及 {tables} 张表。段号含空段，表格另编号。"
    if text.endswith(SHORTENED):
        summary += "内容已截断。"
    return extracted("docx", text, summary + "图片、批注、页眉页脚和脚注未纳入。开头摘录：" + cell_text(text[:240]))


def csv_rows(path):
    data = path.read_bytes()
    encodings = ("utf-16",) if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "gb18030")
    for encoding in encodings:
        try:
            source = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise InputError("CSV 编码无法识别，请另存为 UTF-8 CSV。")
    if "\0" in source:
        raise InputError("文件不像文本 CSV，请检查格式并另存为 UTF-8 CSV。")
    try:
        delim = csv.Sniffer().sniff(source[:8192], delimiters=",;\t").delimiter
    except csv.Error:
        header = next((s for s in source.splitlines() if s.strip()), "")
        delim = max(",;\t", key=header.count)
    csv.field_size_limit(8_000_000)
    try:
        yield from csv.reader(io.StringIO(source, newline=""), delimiter=delim, strict=True)
    except csv.Error:
        raise InputError("CSV 分隔符、引号或单元格长度异常，请检查后重新导入。")


def cell_text(value):
    return "" if value is None else " ".join(str(value).split())


def fmt(value):
    return format(value, ".10g") if math.isfinite(value) else "不可计算"


def table_sheet(rows, name):
    """Keep only finite numbers for calculations. Preview rows never bound our sample."""
    header, shown, columns, filled = [], [], [], []
    n = 0
    for i, row in enumerate(rows, 1):
        cells = [cell_text(value) for value in row]
        if not any(cells):
            continue
        if not header:
            header = cells
            header_row = i
            columns = [[] for _ in header]
            filled = [0] * len(header)
            continue
        if len(cells) > len(header) and any(cells[len(header):]):
            raise InputError(f"{name} 第 {i} 条记录超出表头范围，请核对列数和分隔符。")
        n += 1
        if len(shown) < 8:
            preview = (cells + [""] * max(0, min(24, len(header))-len(cells)))[:24]
            shown.append(f"【行 {i}】" + " | ".join(clip(s, 120) for s in preview))
        for j, value in enumerate(cells[:len(header)]):
            if not value:
                continue
            filled[j] += 1
            try:
                x = float(value)
            except ValueError:
                continue
            if math.isfinite(x):
                columns[j].append(x)
    if not header:
        return None
    header = [clip(h, 100) or f"未命名列{j}" for j, h in enumerate(header, 1)]
    title = f"【{name}】{n} 条数据，{len(header)} 列，表头在第 {header_row} 行"
    lines = [title]
    for j, (label, filled_n, values) in enumerate(zip(header, filled, columns), 1):
        k = len(values)
        line = f"第{j}列 {label}｜缺失 {n-filled_n}｜非空 {filled_n}｜数值 {k}"
        if k:
            sd = fmt(statistics.stdev(values)) if k > 1 else "未定义（仅1个数值）"
            line += (f"｜均值 {fmt(statistics.mean(values))}｜中位数 {fmt(statistics.median(values))}"
                     f"｜样本标准差 {sd}｜最小值 {fmt(min(values))}｜最大值 {fmt(max(values))}")
            if filled_n != k:
                line += f"｜另有 {filled_n-k} 个非数值或非有限值未计入计算"
        lines.append(line)
    preview = [title, f"预览前 {len(shown)} 条、前 {min(24, len(header))} 列。", " | ".join(header[:24]), *shown]
    return n, len(header), "\n".join(preview), "\n".join(lines)


def table_content(path, ext):
    note = "首个非空行为表头，跳过整行空白，缺失仅指空白单元格。"
    if ext == ".csv":
        sheets = [table_sheet(csv_rows(path), "CSV")]
    else:
        from openpyxl import load_workbook
        note += "仅纳入可见工作表，公式仅读取已保存的计算结果，无缓存可能为空。"
        sheets = []
        with path.open("rb") as handle:
            wb = load_workbook(handle, read_only=True, data_only=True, keep_links=False)
            try:
                for sheet in wb.worksheets:
                    if sheet.sheet_state == "visible":
                        sheet.reset_dimensions()
                        sheets.append(table_sheet(sheet.values, f"工作表 {sheet.title}"))
            finally:
                wb.close()
    sheets = [s for s in sheets if s]
    if not sheets:
        raise InputError("未找到包含表头的可见数据表。请检查空表、隐藏表或公式缓存。")
    summary = "；".join(f"表{i} {s[0]} 行 × {s[1]} 列" for i, s in enumerate(sheets, 1))
    description = ("统计覆盖各表全部非空数据行，仅对有限数值计算，样本标准差分母为 n−1。"
                   "数字编码和编号也可能被识别为数值，解释前请核对变量含义。")
    preview = excerpt([note, *(s[2] for s in sheets)])
    stats = excerpt([note, description, *(s[3] for s in sheets)])
    if stats.endswith(SHORTENED):
        summary = "统计明细已截断。" + summary
    return extracted("table", preview, summary + "。" + note, stats)


def extract(path, name):
    ext = Path(name).suffix.lower() or path.suffix.lower()
    if ext == ".pdf":
        return pdf_content(path)
    if ext == ".docx":
        return docx_content(path)
    if ext in (".csv", ".xlsx"):
        return table_content(path, ext)
    raise InputError("支持 PDF、DOCX、CSV 和 XLSX，请检查文件格式。")


METRIC_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
METRIC_MAX_ROWS = 50_000
METRIC_MAX_CELLS = 500_000
METRIC_MAX_LEVELS = 20
INVALID_EXCEL = object()


def valid_metric(value):
    if len(value) > 80 or not METRIC_NUMBER.fullmatch(value):
        return False
    number = float(value)
    if not math.isfinite(number):
        return False
    return number != 0 or not re.search(r"[1-9]", re.split("[eE]", value)[0])


def metric_sheet(rows, name, remaining):
    """Keep aligned, complete columns only. Raw columns must remain on this machine."""
    header, columns, blocked = [], [], set()
    n = 0
    for row_no, row in enumerate(rows, 1):
        cells = [v if v is INVALID_EXCEL else (str(v).strip() or None) if v is not None else None for v in row]
        if not any(cells):
            continue
        if not header:
            if INVALID_EXCEL in cells:
                raise InputError("表头存在 Excel 错误或无缓存公式，请先另存为值。")
            header = cells
            if len(header) > 1024:
                raise InputError("本机核验每表最多保留 1024 列。请先选择需要核验的列。")
            columns = [[] for _ in header]
            continue
        if any(cells[len(header):]):
            raise InputError(f"第 {row_no} 条记录超出表头范围，请核对列数和分隔符。")
        n += 1
        if n > METRIC_MAX_ROWS or n * len(header) > remaining:
            raise InputError("本机核验每表最多 5 万行，每份文件合计最多 50 万个数据单元格。未截取部分样本。")
        for j, col in enumerate(columns):
            v = cells[j] if j < len(cells) else None
            if v is INVALID_EXCEL:
                blocked.add(j)
            col.append(v)
    if not n:
        return None

    result = []
    for j, values in enumerate(columns):
        numeric, missing = 0, 0
        levels, long_text = {}, False
        for v in values:
            if v is None:
                missing += 1
            elif v is not INVALID_EXCEL:
                numeric += int(valid_metric(v))
                if len(v) > 80:
                    long_text = True
                if len(levels) <= METRIC_MAX_LEVELS:
                    levels[v] = True
        invalid = n - missing - numeric
        groupable = not long_text and 2 <= len(levels) <= METRIC_MAX_LEVELS
        reason = ""
        if j in blocked:
            reason = "该列存在 Excel 错误值或没有保存计算结果的公式，请复核后另存为值。"
        elif missing == n:
            reason = "整列为空，没有可用数据。"
        elif invalid and not groupable:
            reason = "该列含非数值，且没有 2 至 20 个长度不超过 80 字的不同组别。"
        result.append({
            "id": f"c{j+1}", "label": clip(header[j] or f"未命名列{j+1}", 100),
            "numeric": numeric, "missing": missing, "invalid": invalid, "reason": reason,
            "levels": list(levels) if groupable and not reason else [],
            "values": values if not reason else []
        })
    return {"name": name, "n": n, "columns": result}


def metric_excel_rows(source, cache):
    # A missing formula cache must never silently remove a record. Do not run
    # formulas or follow external links. Use the saved values when available.
    from itertools import zip_longest
    for raw_row, cached_row in zip_longest(source.rows, cache.rows, fillvalue=()):
        values = []
        for raw, cached in zip_longest(raw_row, cached_row):
            is_formula = getattr(raw, "data_type", "") == "f"
            cell = cached if is_formula else raw
            value = getattr(cell, "value", None)
            if getattr(cell, "data_type", "") == "e" or (is_formula and value is None):
                value = INVALID_EXCEL
            values.append(value)
        yield values


def metrics(path, name):
    """Explicit opt-in only. No raw values are added to ordinary extracts."""
    ext = Path(name).suffix.lower() or path.suffix.lower()
    sheets = []
    note = ("首个非空行为表头，整行空白跳过，首尾空白移除，空单元格记为缺失。"
            "仅保存可核验的十进制数值列及低基数组别列。组别按文本精确匹配，区分大小写。")
    if ext == ".csv":
        tab = metric_sheet(csv_rows(path), "CSV", METRIC_MAX_CELLS)
        if tab:
            sheets.append(tab)
    elif ext == ".xlsx":
        from contextlib import ExitStack
        from openpyxl import load_workbook
        note += ("仅读取可见工作表，含表内隐藏行。公式只使用已保存的计算值，请确认缓存有效。"
                 "百分比使用底层数值，如 50% 对应 0.5。")
        remaining = METRIC_MAX_CELLS
        with ExitStack() as stack:
            books = []
            for data_only in (False, True):
                handle = stack.enter_context(path.open("rb"))
                wb = load_workbook(handle, read_only=True, data_only=data_only, keep_links=False)
                stack.callback(wb.close)
                books.append(wb)
            for raw, cached in zip(books[0].worksheets, books[1].worksheets):
                if raw.sheet_state != "visible":
                    continue
                raw.reset_dimensions()
                cached.reset_dimensions()
                tab = metric_sheet(metric_excel_rows(raw, cached), raw.title, remaining)
                if tab:
                    remaining -= tab["n"] * len(tab["columns"])
                    sheets.append(tab)
    else:
        raise InputError("本地数值核验仅支持 CSV 或 XLSX。")
    if not sheets:
        raise InputError("没有包含表头和数据行的可见工作表，无法进行均值核验。")
    if not any(c["numeric"] >= 2 and not c["invalid"] and not c["reason"]
               for s in sheets for c in s["columns"]):
        raise InputError("未找到至少有 2 个有效值的纯数值列。请检查缺失编码、数字单位、公式缓存和 Excel 错误值。")
    return {"ok": True, "sheets": sheets, "note": note}


HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
LIST = re.compile(r"^(\s*)(?:([-+*])|(\d{1,6})[.)、])\s+(.+)$")
INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|(?<!\*)\*[^*\s][^*]*\*(?!\*))")
REF_HEADINGS = {"参考文献", "主要参考文献", "references", "bibliography"}


def inline(paragraph, text):
    for token in INLINE.split(text):
        if not token:
            continue
        if token.startswith("**") and token.endswith("**") and len(token) > 4:
            paragraph.add_run(token[2:-2]).bold = True
        elif token.startswith("*") and token.endswith("*") and len(token) > 2:
            paragraph.add_run(token[1:-1]).italic = True
        elif token.startswith("`") and token.endswith("`") and len(token) > 2:
            paragraph.add_run(token[1:-1]).font.name = "Consolas"
        else:
            paragraph.add_run(token)


def split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|") and not line.endswith("\\|"):
        line = line[:-1]
    return [s.strip().replace("\\|", "|") for s in re.split(r"(?<!\\)\|", line)]


def word(path, data):
    from docx import Document
    from docx.enum.style import WD_STYLE_TYPE
    from docx.enum.text import WD_ALIGN_PARAGRAPH as Align
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    body = clean(data.get("body") or "").strip()
    title = clean(data.get("title") or "").strip()
    refs = data.get("refs") or []
    if not isinstance(refs, list) or not all(isinstance(s, str) for s in refs):
        raise InputError("参考文献请传入字符串数组。")
    if not body:
        raise InputError("请先填写文稿正文。")
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Cm(2.54)

    def tag(name, **props):
        el = OxmlElement("w:" + name)
        for key, val in props.items():
            el.set(qn("w:" + key), str(val))
        return el

    def style(name, size, bold=False, chinese="宋体"):
        styles = doc.styles
        if name not in styles:
            styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH).base_style = styles["Normal"]
        st = styles[name]
        st.font.name, st.font.size = "Times New Roman", Pt(size)
        st.font.bold = bold
        st.font.color.rgb = RGBColor.from_string("000000")
        rpr = st.element.get_or_add_rPr()
        fonts = rpr.rFonts
        for a in list(fonts.attrib):
            if "theme" in a.lower():
                del fonts.attrib[a]
        fonts.set(qn("w:eastAsia"), chinese)
        for spacing in rpr.xpath("./w:spacing"):
            rpr.remove(spacing)
        fmt = st.paragraph_format
        fmt.line_spacing = 1.25
        fmt.space_before, fmt.space_after = Pt(0), Pt(6)
        fmt.widow_control = True
        return fmt

    style("Normal", 12)
    title_fmt = style("Title", 18, True, "黑体")
    title_fmt.alignment, title_fmt.space_after = Align.CENTER, Pt(12)
    title_fmt.keep_with_next = True
    for bottom in doc.styles["Title"].element.xpath("./w:pPr/w:pBdr/w:bottom"):
        bottom.set(qn("w:val"), "nil")
    for depth, size in enumerate((15, 14, 12, 12, 12, 12), 1):
        fmt = style(f"Heading {depth}", size, True, "黑体")
        fmt.keep_with_next, fmt.space_before = True, Pt(12)
    fmt = style("Manuscript", 12)
    fmt.first_line_indent, fmt.alignment = Pt(24), Align.JUSTIFY
    fmt = style("Source Entry", 10.5)
    fmt.left_indent, fmt.first_line_indent = Cm(0.88), Cm(-0.88)
    fmt = style("Cell Text", 10.5)
    fmt.space_before, fmt.space_after, fmt.line_spacing = Pt(3), Pt(3), 1.1
    style("Footer", 10).alignment = Align.CENTER
    sec.footer.paragraphs[0]._p.append(tag("fldSimple", instr="PAGE"))
    style("List Paragraph", 12)

    def add_table(rows, alignment):
        cols = max(map(len, rows))
        tab = doc.add_table(rows=len(rows), cols=cols)
        tab.autofit = False
        borders = tag("tblBorders")
        for edge in ("top", "bottom", "insideH", "insideV", "left", "right"):
            borders.append(tag(edge, color="D2D7DC", sz="5", val="single"))
        tab._tbl.tblPr.append(borders)
        weights = [max(4, min(26, max(len(r[i]) for r in rows if i < len(r)))) ** .6 for i in range(cols)]
        widths = [Cm(15.9 * w / sum(weights)) for w in weights]
        for i, col in enumerate(tab.columns):
            col.width = widths[i]
        for r, row in enumerate(tab.rows):
            if not r:
                row._tr.get_or_add_trPr().append(tag("tblHeader"))
            for c, cell in enumerate(row.cells):
                cell.width = widths[c]
                p = cell.paragraphs[0]
                p.style = "Cell Text"
                if c < len(alignment):
                    pattern = alignment[c]
                    if pattern.endswith(":"):
                        p.alignment = Align.CENTER if pattern.startswith(":") else Align.RIGHT
                if c < len(rows[r]):
                    inline(p, re.sub(r"<br\s*/?>", "\n", rows[r][c], flags=re.I))
                if not r:
                    cell._tc.get_or_add_tcPr().append(tag("shd", fill="E9EDF1"))
                    p.paragraph_format.keep_with_next = True
                    for run in p.runs:
                        run.bold = True

    # Use real Word list numbering. A fresh list or a custom starting index
    # creates a new instance so numbered methods can restart in each section.
    numbering = doc.part.numbering_part.element
    list_styles = {}
    for style_name, bullet in (("List Bullet", True), ("List Number", False)):
        num_id = doc.styles[style_name].element.xpath("./w:pPr/w:numPr/w:numId")[0].get(qn("w:val"))
        abstract = numbering.xpath(f'./w:num[@w:numId="{num_id}"]/w:abstractNumId')[0]
        list_styles[bullet] = int(abstract.get(qn("w:val")))

    def new_list(bullet, start):
        num = numbering.add_num(list_styles[bullet])
        num.add_lvlOverride(ilvl=0).add_startOverride(start)
        return num.numId

    def put_ref(value):
        value = clean(value).strip()
        if value:
            doc.add_paragraph(value, style="Source Entry")

    lines = body.splitlines()
    first = HEADING.match(lines[0].strip())
    if first and first[1] == "#" and (not title or title.strip("*") == first[2].strip("*")):
        title = title or first[2]
        lines.pop(0)
    # A manuscript with a separate title often starts its sections at "##".
    offset = 0 if any(re.match(r"^#\s", s.strip()) for s in lines) else 1
    if title:
        inline(doc.add_paragraph(style="Title"), title)
        doc.core_properties.title = title.strip("*")[:255]
    doc.core_properties.author = ""
    i = 0
    seen_refs = set()
    in_refs = code = False
    active = {}
    while i < len(lines):
        raw = lines[i]
        line = raw.strip()
        i += 1
        if line.startswith("```"):
            code = not code
            active.clear()
            continue
        if code:
            doc.add_paragraph().add_run(raw).font.name = "Consolas"
            continue
        if not line or line in ("---", "***", "___"):
            continue
        item = LIST.match(raw)
        if not item:
            active.clear()
        heading = HEADING.match(line)
        label = (heading[2] if heading else line).strip("* ：:")
        ref_label = re.sub(r"^[0-9一二三四五六七八九十.、\s]+", "", label).lower()
        if heading or ref_label in REF_HEADINGS:
            depth = max(1, len(heading[1]) - offset) if heading else 1
            in_refs = ref_label in REF_HEADINGS
            inline(doc.add_heading("", level=depth), heading[2] if heading else line)
            continue
        if in_refs:
            put_ref(line)
            seen_refs.add(line)
            continue
        if "|" in line and i < len(lines) and "|" in lines[i]:
            align = split_row(lines[i])
            if align and all(re.fullmatch(r":?-+:?", cell) for cell in align):
                rows = [split_row(line)]
                i += 1
                while i < len(lines) and "|" in lines[i] and not HEADING.match(lines[i].strip()):
                    rows.append(split_row(lines[i]))
                    i += 1
                add_table(rows, align)
                continue
        if item:
            bullet = bool(item[2])
            depth = min(5, len(item[1].expandtabs(4)) // 2)
            start = int(item[3] or 1)
            active = {k: v for k, v in active.items() if k <= depth}
            if depth not in active or active[depth][0] != bullet:
                active[depth] = (bullet, new_list(bullet, start))
            p = doc.add_paragraph(style="List Paragraph")
            p.paragraph_format.left_indent = Cm(0.86 + depth * 0.58)
            p.paragraph_format.first_line_indent = Cm(-0.7)
            num = p._p.get_or_add_pPr().get_or_add_numPr()
            num.get_or_add_ilvl().val = 0
            num.get_or_add_numId().val = active[depth][1]
            inline(p, item[4])
            continue
        flush = line.lstrip("*").startswith(("摘要", "关键词", "Abstract", "Keywords", "注：", "图注", "表注"))
        p = doc.add_paragraph(style="Normal" if flush else "Manuscript")
        inline(p, line)

    extra = [r for r in dict.fromkeys(clean(x).strip() for x in refs) if r and r not in seen_refs]
    if extra:
        if not in_refs:
            doc.add_heading("参考文献", level=1)
        for ref in extra:
            put_ref(ref)
    # Build in memory first to avoid leaving partial archives on conversion errors.
    stream = io.BytesIO()
    doc.save(stream)
    path.write_bytes(stream.getvalue())
    return {"ok": True}


def main():
    try:
        data = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        if not isinstance(data, dict) or not isinstance(data.get("path"), str):
            raise InputError("请提供操作类型和本地文件路径。")
        path = Path(data["path"])
        if not path.is_absolute() or str(path).startswith(("\\\\", "//")):
            raise InputError("请提供本机文件的绝对路径。")
        if data.get("op") in ("extract", "metrics"):
            if not path.is_file():
                raise InputError("未找到待提取的文件，请重新上传。")
            if data["op"] == "metrics":
                return metrics(path, str(data.get("name") or path.name))
            return extract(path, str(data.get("name") or path.name))
        if data.get("op") == "word":
            if path.suffix.lower() != ".docx":
                raise InputError("Word 文稿的保存路径必须以 .docx 结尾。")
            return word(path, data)
        raise InputError("未知操作。请选择提取或导出 Word。")
    except InputError as exc:
        return {"error": str(exc)}
    except PermissionError:
        return {"error": "文件被占用或无法访问，请关闭文档并检查读写权限。"}
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {"error": "输入须为 UTF-8 编码的 JSON。"}
    except ImportError as exc:
        return {"error": f"本地文档组件 {exc.name or ''} 不可用，请检查 Python 环境。"}
    except Exception as exc:
        return {"error": f"处理失败（{type(exc).__name__}），请检查文档格式、加密状态及保存路径。"}


if __name__ == "__main__":
    sys.stdout.buffer.write(json.dumps(main(), ensure_ascii=False).encode("utf-8"))
