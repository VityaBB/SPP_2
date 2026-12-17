# -*- coding: utf-8 -*-
"""Build the simplified .pptx deck and the matching .docx text."""

import os
import re

from pptx import Presentation
from pptx.util import Inches

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from content import SLIDES
from slides import add_slides
from theme import TOTAL, notes

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
PPTX_PATH = os.path.join(OUT, "Структура_проекта_и_переиспользование.pptx")
DOCX_PATH = os.path.join(OUT, "Текст_презентации.docx")

INK = RGBColor(0x11, 0x18, 0x27)
MUTED = RGBColor(0x4B, 0x55, 0x63)
LIGHT = RGBColor(0x9C, 0xA3, 0xAF)
ACCENT = RGBColor(0x1D, 0x4E, 0xD8)
BORDER = "D1D5DB"
SOFT = "F5F6F8"


def build_pptx():
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    add_slides(prs)
    assert len(prs.slides) == TOTAL

    for slide, data in zip(prs.slides, SLIDES):
        text = "Слайд %d. %s\n\n%s" % (
            data["num"],
            data["title"].replace("\n", " "),
            "\n\n".join(data["explanation"]),
        )
        notes(slide, text)

    prs.core_properties.title = "Структура проекта и переиспользование"
    prs.core_properties.subject = ("Организация файлов и папок, компоненты, "
                                   "кастомные хуки, UI-компоненты")
    prs.core_properties.author = "СПП"
    prs.save(PPTX_PATH)
    return PPTX_PATH


# ------------------------------------------------------------------ docx
def set_cell_shading(cell, hex_color):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    tc_pr.append(shd)


def set_cell_margins(cell, top=80, bottom=80, left=120, right=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for tag, value in (("top", top), ("bottom", bottom),
                       ("left", left), ("right", right)):
        node = OxmlElement("w:" + tag)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")
        mar.append(node)
    tc_pr.append(mar)


def set_cell_borders(cell, color=BORDER, size=4):
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = OxmlElement("w:tcBorders")
    for edge in ("top", "left", "bottom", "right"):
        el = OxmlElement("w:" + edge)
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), str(size))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tc_pr.append(borders)


def set_table_width(table_obj, width_cm):
    tbl_pr = table_obj._tbl.tblPr
    tbl_w = OxmlElement("w:tblW")
    tbl_w.set(qn("w:w"), str(int(width_cm / 2.54 * 1440)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_pr.append(tbl_w)


def keep_row_together(row):
    tr_pr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement("w:cantSplit")
    tr_pr.append(cant_split)


def add_page_field(paragraph):
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), "PAGE")
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = "1"
    run.append(text)
    fld.append(run)
    paragraph._p.append(fld)


def add_bottom_border(paragraph, color="1D4ED8", size=10):
    p_pr = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "8")
    bottom.set(qn("w:color"), color)
    borders.append(bottom)
    p_pr.append(borders)


def add_run(p, text, size=10.5, color=INK, bold=False, italic=False,
            font="Segoe UI"):
    run = p.add_run(text)
    run.font.name = font
    run.font.size = Pt(size)
    run.font.color.rgb = color
    run.bold = bold
    run.italic = italic
    return run


BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def add_rich(p, text, size=10.5, color=INK):
    pos = 0
    for m in BOLD_RE.finditer(text):
        if m.start() > pos:
            add_run(p, text[pos:m.start()], size, color)
        add_run(p, m.group(1), size, color, bold=True)
        pos = m.end()
    if pos < len(text):
        add_run(p, text[pos:], size, color)


def paragraph(doc, text="", size=10.5, color=INK, bold=False,
              italic=False, space_before=0, space_after=4,
              line_spacing=1.15, align=None):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = line_spacing
    if align is not None:
        p.alignment = align
    if text:
        add_run(p, text, size=size, color=color, bold=bold, italic=italic)
    return p


def bullet(doc, text, size=10.5, color=INK):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.left_indent = Cm(0.65)
    pf.first_line_indent = Cm(-0.45)
    pf.space_after = Pt(3)
    pf.line_spacing = 1.15
    add_run(p, "—  ", size=size, color=ACCENT, bold=True)
    add_rich(p, text, size=size, color=color)
    return p


def code_block(doc, lines, size=9.2):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    set_table_width(t, 16.2)
    cell = t.rows[0].cells[0]
    cell.text = ""
    keep_row_together(t.rows[0])
    set_cell_shading(cell, "F7F8FA")
    set_cell_borders(cell, "E5E7EB")
    set_cell_margins(cell, 110, 110, 150, 150)
    first = True
    for line in lines:
        if first:
            p = cell.paragraphs[0]
            first = False
        else:
            p = cell.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.0
        add_run(p, line if line else " ", size=size, color=INK, font="Consolas")


def make_table(doc, rows):
    t = doc.add_table(rows=len(rows), cols=3)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    set_table_width(t, 16.2)
    widths = [3.2, 6.8, 6.2]
    for j, width in enumerate(widths):
        for row in t.rows:
            row.cells[j].width = Cm(width)
    for i, row in enumerate(rows):
        keep_row_together(t.rows[i])
        for j, value in enumerate(row):
            cell = t.rows[i].cells[j]
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(2)
            add_run(p, value, 9.3, MUTED if i == 0 else INK,
                    bold=(i == 0))
            set_cell_shading(cell, SOFT if i == 0 else "FFFFFF")
            set_cell_borders(cell)
            set_cell_margins(cell)
    return t


def source_label(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    add_run(p, text, 8, MUTED, font="Consolas")
    return p


def spacer(doc, points=4):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(points)
    return p


def layer_row(doc, name, desc):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(0.4)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.line_spacing = 1.15
    add_run(p, name, 10.5, INK, bold=True)
    add_run(p, " — " + desc, 10.5, INK)
    return p


def build_docx():
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.0)
    sec.bottom_margin = Cm(1.8)
    sec.left_margin = Cm(2.3)
    sec.right_margin = Cm(2.3)

    normal = doc.styles["Normal"]
    normal.font.name = "Segoe UI"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = INK
    normal.paragraph_format.line_spacing = 1.15
    normal.paragraph_format.space_after = Pt(4)

    footer_p = sec.footer.paragraphs[0]
    footer_p.paragraph_format.tab_stops.add_tab_stop(Cm(16.4),
                                                     WD_TAB_ALIGNMENT.RIGHT)
    add_run(footer_p, "Структура проекта и переиспользование", 8.5, LIGHT)
    add_run(footer_p, "\t", 8.5, LIGHT)
    add_page_field(footer_p)

    p = paragraph(doc, "СПП  ·  2026", size=9, color=ACCENT, bold=True,
                  space_before=28, space_after=10)
    p = paragraph(doc, "Структура проекта и переиспользование", size=25,
                  color=INK, bold=True, space_after=6, line_spacing=1.0)
    p = paragraph(doc, "Текст презентации · 13 слайдов", size=11.5,
                  color=MUTED, space_after=8)
    add_bottom_border(p, "1D4ED8", 10)
    paragraph(doc, "Организация файлов и папок, разделение на компоненты, "
                   "кастомные хуки, переиспользуемые UI-компоненты",
              size=11, color=MUTED, space_before=8, space_after=14,
              line_spacing=1.25)
    paragraph(doc, "Документ соответствует структуре презентации. Для каждого "
                   "слайда приведён текст, размещённый на слайде, и пояснение, "
                   "раскрывающее его содержание.",
              size=10.5, color=INK, space_after=10, line_spacing=1.25)

    doc.add_page_break()

    for d in SLIDES:
        h = doc.add_heading(level=1)
        h.paragraph_format.space_before = Pt(18)
        h.paragraph_format.space_after = Pt(3)
        h.paragraph_format.keep_with_next = True
        add_run(h, "Слайд %d. %s" % (d["num"],
                                     d["title"].replace("\n", " ")),
                size=14, color=ACCENT, bold=True)

        label = paragraph(doc, "ТЕКСТ НА СЛАЙДЕ", size=8, color=MUTED,
                          bold=True, space_before=2, space_after=4)
        label.paragraph_format.keep_with_next = True

        if d.get("subtitle"):
            paragraph(doc, d["subtitle"], size=10.5, color=MUTED,
                      space_after=8, line_spacing=1.25)
        if d.get("contents"):
            for num, text in d["contents"]:
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Cm(0.75)
                p.paragraph_format.first_line_indent = Cm(-0.75)
                p.paragraph_format.space_after = Pt(4)
                add_run(p, num + "   ", 10.5, ACCENT, bold=True)
                add_run(p, text, 10.5, INK)
        if d.get("layers"):
            for name, desc in d["layers"]:
                layer_row(doc, name, desc)
            spacer(doc, 4)
        if d.get("table"):
            make_table(doc, d["table"])
            spacer(doc, 6)

        code_after_bullets = d.get("layout") != "code"
        if d.get("code") and not code_after_bullets:
            source_label(doc, d.get("code_name", "код"))
            code_block(doc, d["code"])
            spacer(doc, 6)

        if d.get("bullets"):
            for item in d["bullets"]:
                bullet(doc, item, size=10.5)
            if d.get("tree") or (d.get("code") and code_after_bullets):
                spacer(doc, 4)

        if d.get("tree"):
            source_label(doc, d.get("tree_name", "структура"))
            code_block(doc, d["tree"])

        if d.get("code") and code_after_bullets:
            source_label(doc, d.get("code_name", "код"))
            code_block(doc, d["code"])

        label = paragraph(doc, "ПОЯСНЕНИЕ", size=8, color=MUTED, bold=True,
                          space_before=10, space_after=4)
        label.paragraph_format.keep_with_next = True
        for text in d["explanation"]:
            paragraph(doc, text, size=10.5, color=INK, space_after=5,
                      line_spacing=1.25)

    doc.core_properties.title = "Структура проекта и переиспользование — текст"
    doc.core_properties.author = "СПП"
    doc.save(DOCX_PATH)
    return DOCX_PATH


if __name__ == "__main__":
    print(build_pptx())
    print(build_docx())
