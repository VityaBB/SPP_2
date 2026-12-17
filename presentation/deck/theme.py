# -*- coding: utf-8 -*-
"""Minimal academic visual language for the deck."""

import re

from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.oxml.ns import qn

# ------------------------------------------------------------------ palette
INK = "111827"
MUTED = "4B5563"
LIGHT = "9CA3AF"
RULE = "D1D5DB"
SOFT = "F5F6F8"
ACCENT = "1D4ED8"
WHITE = "FFFFFF"

CODE_BG = "F7F8FA"
CODE_BORDER = "E5E7EB"
CODE_MUTED = "6B7280"
CODE_STRING = "1D4ED8"
CODE_KEYWORD = "111827"

FONT = "Segoe UI"
MONO = "Consolas"

TOTAL = 13


def rgb(hexstr):
    return RGBColor.from_string(hexstr)


def set_bg(slide, color=WHITE):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb(color)


def textbox(slide, x, y, w, h, wrap=True, anchor=MSO_ANCHOR.TOP):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = wrap
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    return box


def para(tf, runs, size=16, color=INK, bold=False, font=FONT,
         align=PP_ALIGN.LEFT, space_before=0, space_after=0,
         line_spacing=1.2, first=False):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment = align
    if space_before:
        p.space_before = Pt(space_before)
    if space_after:
        p.space_after = Pt(space_after)
    p.line_spacing = line_spacing
    if isinstance(runs, str):
        runs = [(runs, {})]
    for txt, opts in runs:
        r = p.add_run()
        r.text = txt
        r.font.size = Pt(opts.get("size", size))
        r.font.bold = opts.get("bold", bold)
        r.font.italic = opts.get("italic", False)
        r.font.name = opts.get("font", font)
        r.font.color.rgb = rgb(opts.get("color", color))
        if opts.get("spc"):
            r.font._rPr.set("spc", str(opts["spc"]))
    return p


def simple_text(slide, x, y, w, h, text, size=16, color=INK, bold=False,
                font=FONT, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP,
                line_spacing=1.2, wrap=True):
    box = textbox(slide, x, y, w, h, wrap=wrap, anchor=anchor)
    para(box.text_frame, text, size=size, color=color, bold=bold,
         font=font, align=align, line_spacing=line_spacing, first=True)
    return box


BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def rich_runs(p, text, size=16, color=INK):
    pos = 0
    for m in BOLD_RE.finditer(text):
        if m.start() > pos:
            r = p.add_run()
            r.text = text[pos:m.start()]
            r.font.size = Pt(size)
            r.font.name = FONT
            r.font.color.rgb = rgb(color)
        r = p.add_run()
        r.text = m.group(1)
        r.font.size = Pt(size)
        r.font.name = FONT
        r.font.bold = True
        r.font.color.rgb = rgb(color)
        pos = m.end()
    if pos < len(text):
        r = p.add_run()
        r.text = text[pos:]
        r.font.size = Pt(size)
        r.font.name = FONT
        r.font.color.rgb = rgb(color)


def bullets(slide, x, y, w, h, items, size=17, gap=9, color=INK,
            marker="—", line_spacing=1.28):
    box = textbox(slide, x, y, w, h)
    tf = box.text_frame
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.line_spacing = line_spacing
        p.space_after = Pt(gap)
        pPr = p._p.get_or_add_pPr()
        pPr.set("marL", str(int(Inches(0.34))))
        pPr.set("indent", str(-int(Inches(0.34))))
        r = p.add_run()
        r.text = marker + "  "
        r.font.size = Pt(size)
        r.font.name = FONT
        r.font.bold = True
        r.font.color.rgb = rgb(ACCENT)
        rich_runs(p, item, size=size, color=color)
    return box


def rect(slide, x, y, w, h, fill=None, border=None, radius=None,
         border_width=1.0):
    shape_type = MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
    sh = slide.shapes.add_shape(shape_type, Inches(x), Inches(y),
                                Inches(w), Inches(h))
    if radius:
        sh.adjustments[0] = radius
    if fill:
        sh.fill.solid()
        sh.fill.fore_color.rgb = rgb(fill)
    else:
        sh.fill.background()
    if border:
        sh.line.color.rgb = rgb(border)
        sh.line.width = Pt(border_width)
    else:
        sh.line.fill.background()
    sh.shadow.inherit = False
    return sh


def hline(slide, x, y, w, color=RULE, width=1.0):
    conn = slide.shapes.add_connector(
        MSO_CONNECTOR.STRAIGHT, Inches(x), Inches(y),
        Inches(x + w), Inches(y)
    )
    conn.line.color.rgb = rgb(color)
    conn.line.width = Pt(width)
    return conn


def arrow(slide, x1, y1, x2, y2, color=RULE, width=1.25):
    conn = slide.shapes.add_connector(
        MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1),
        Inches(x2), Inches(y2)
    )
    conn.line.color.rgb = rgb(color)
    conn.line.width = Pt(width)
    ln = conn.line._get_or_add_ln()
    tail = ln.makeelement(qn("a:tailEnd"),
                          {"type": "triangle", "w": "med", "len": "med"})
    ln.append(tail)
    return conn


def header(slide, num, section, title, title_size=30):
    simple_text(slide, 0.9, 0.55, 11.2, 0.24, section.upper(), size=9,
                color=MUTED, bold=True)
    simple_text(slide, 0.9, 0.82, 11.4, 0.66, title, size=title_size,
                color=INK, bold=True, line_spacing=1.0)
    rect(slide, 0.9, 1.6, 0.55, 0.035, ACCENT)


def footer(slide, num):
    hline(slide, 0.9, 6.98, 11.53, RULE, 0.75)
    simple_text(slide, 0.9, 7.08, 8.0, 0.2,
                "Структура проекта и переиспользование", size=8.5,
                color=LIGHT)
    simple_text(slide, 10.6, 7.08, 1.83, 0.2, "%02d / %02d" % (num, TOTAL),
                size=8.5, color=LIGHT, align=PP_ALIGN.RIGHT)


# ------------------------------------------------------------------- code
TOKEN_RE = re.compile(
    r"(?P<comment>//.*$)"
    r"|(?P<string>'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")"
    r"|(?P<keyword>\b(?:export|function|const|let|return|if|else|import|"
    r"from|async|await|new|type|interface|true|false|null|undefined|"
    r"default|void)\b)"
    r"|(?P<call>\b[A-Za-z_$][\w$]*(?=\())"
)


def code_line(tf, line, size, first=False):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.line_spacing = 1.0
    p.space_after = Pt(0)
    p.space_before = Pt(0)
    pos = 0
    for m in TOKEN_RE.finditer(line):
        if m.start() > pos:
            r = p.add_run()
            r.text = line[pos:m.start()]
            r.font.name = MONO
            r.font.size = Pt(size)
            r.font.color.rgb = rgb(INK)
        r = p.add_run()
        r.text = m.group(0)
        r.font.name = MONO
        r.font.size = Pt(size)
        if m.lastgroup == "comment":
            r.font.color.rgb = rgb(CODE_MUTED)
        elif m.lastgroup == "string":
            r.font.color.rgb = rgb(CODE_STRING)
        else:
            r.font.color.rgb = rgb(INK)
        pos = m.end()
    if pos < len(line):
        r = p.add_run()
        r.text = line[pos:]
        r.font.name = MONO
        r.font.size = Pt(size)
        r.font.color.rgb = rgb(INK)
    if not line:
        p.add_run().text = " "


def code_panel(slide, x, y, w, h, filename, lines, size=10.5,
               header=True, anchor=MSO_ANCHOR.TOP):
    rect(slide, x, y, w, h, fill=CODE_BG, border=CODE_BORDER, radius=0.02)
    top = y + 0.18
    if header:
        simple_text(slide, x + 0.2, y + 0.12, w - 0.35, 0.2, filename,
                    size=8.5, color=CODE_MUTED, font=MONO)
        rect(slide, x + 0.16, y + 0.38, w - 0.32, 0.009, fill="E9EBEF")
        top = y + 0.48
    box = textbox(slide, x + 0.22, top, w - 0.4, h - (top - y) - 0.1,
                  wrap=False, anchor=anchor)
    for i, line in enumerate(lines):
        code_line(box.text_frame, line, size, first=(i == 0))


# ------------------------------------------------------------------ table
def _set_cell_border(cell, color=RULE, width=0.75):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    if tcPr.find(qn("a:lnL")) is not None:
        return
    for edge in ("lnB", "lnT", "lnR", "lnL"):
        ln = tcPr.makeelement(qn("a:" + edge), {"w": str(int(width * 12700)),
                                                "cap": "flat",
                                                "cmpd": "sng",
                                                "algn": "ctr"})
        fill = ln.makeelement(qn("a:solidFill"), {})
        clr = fill.makeelement(qn("a:srgbClr"), {"val": color})
        fill.append(clr)
        ln.append(fill)
        tcPr.insert(0, ln)


def table(slide, x, y, w, rows, col_widths, row_heights,
          header=True, font_size=13.5):
    shape = slide.shapes.add_table(len(rows), len(rows[0]),
                                   Inches(x), Inches(y), Inches(w),
                                   Inches(sum(row_heights)))
    tbl = shape.table
    tbl.first_row = False
    tbl.horz_banding = False
    for i, height in enumerate(row_heights):
        tbl.rows[i].height = Inches(height)
    for j, cw in enumerate(col_widths):
        tbl.columns[j].width = Inches(cw)
    for i, row in enumerate(rows):
        for j, value in enumerate(row):
            cell = tbl.cell(i, j)
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(SOFT if header and i == 0 else WHITE)
            cell.margin_left = Inches(0.14)
            cell.margin_right = Inches(0.14)
            cell.margin_top = Inches(0.08)
            cell.margin_bottom = Inches(0.08)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            _set_cell_border(cell)
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            p.line_spacing = 1.1
            r = p.add_run()
            r.text = value
            r.font.name = FONT
            r.font.size = Pt(font_size)
            r.font.bold = (header and i == 0)
            r.font.color.rgb = rgb(INK if not (header and i == 0)
                                   else MUTED)
    return shape


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text
