# -*- coding: utf-8 -*-
"""Slide renderers for the academic version of the deck."""

from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from theme import *
from content import SLIDES


def slide_title(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    simple_text(s, 0.9, 0.78, 8.0, 0.24, d["section"].upper(), size=9,
                color=MUTED, bold=True)
    box = textbox(s, 0.9, 1.5, 10.7, 2.0)
    for i, line in enumerate(d["title"].split("\n")):
        para(box.text_frame, line, size=42, color=INK, bold=True,
             line_spacing=1.02, first=(i == 0))
    rect(s, 0.9, 3.78, 0.9, 0.04, ACCENT)
    simple_text(s, 0.9, 4.0, 8.9, 0.9, d["subtitle"], size=18,
                color=MUTED, line_spacing=1.28)
    hline(s, 0.9, 5.38, 11.53, RULE, 0.75)

    x = 0.9
    for num, text in d["contents"]:
        simple_text(s, x, 5.62, 0.45, 0.24, num, size=9.5, color=ACCENT,
                    bold=True)
        simple_text(s, x, 5.88, 2.78, 0.55, text, size=13.2, color=INK,
                    line_spacing=1.15)
        x += 2.88
    footer(s, 1)


def slide_text(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])
    bullets(s, 0.9, 1.95, 11.45, 4.85, d["bullets"],
            size=d.get("font_size", 16.5), gap=10)
    footer(s, d["num"])


def tree_panel(s, d, x, y, w, size=13.5):
    lines = d["tree"]
    height = 0.62 + len(lines) * 0.225 + 0.15
    code_panel(s, x, y, w, height, d.get("tree_name", "структура"),
               lines, size=size, header=True, anchor=MSO_ANCHOR.MIDDLE)


def slide_split(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])
    bullets(s, 0.9, 1.95, 6.05, 4.75, d["bullets"],
            size=d.get("font_size", 15.5), gap=10)
    tree_panel(s, d, 7.2, 1.95, 5.23)
    footer(s, d["num"])


def slide_layers(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])

    y = 1.95
    for name, desc in d["layers"]:
        rect(s, 0.9, y, 5.25, 0.56, fill=WHITE, border=RULE, radius=0.02)
        simple_text(s, 1.08, y + 0.11, 1.35, 0.3, name, size=14.5,
                    color=INK, bold=True)
        simple_text(s, 2.3, y + 0.16, 3.68, 0.3, desc, size=9.5,
                    color=MUTED)
        y += 0.76
    for ay in (2.51, 3.27, 4.03, 4.79):
        arrow(s, 3.55, ay, 3.55, ay + 0.17, color="6B7280", width=1.5)

    bullets(s, 6.65, 1.95, 5.75, 4.4, d["bullets"],
            size=d.get("font_size", 15.5), gap=10)

    simple_text(s, 0.9, 6.25, 11.5, 0.28,
                "app  →  pages  →  features  →  entities  →  shared",
                size=13, color=ACCENT, font=MONO)
    footer(s, d["num"])


def slide_table(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])
    table(s, 0.9, 1.95, 11.5, d["table"],
          col_widths=[2.2, 4.55, 4.75],
          row_heights=[0.5, 0.8, 0.8, 0.8], font_size=13.5)
    bullets(s, 0.9, 5.2, 11.45, 1.55, d["bullets"],
            size=d.get("font_size", 15.5), gap=7)
    footer(s, d["num"])


def slide_code(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])
    code_panel(s, 0.9, 1.95, 7.3, 4.88, d.get("code_name", "code.ts"),
               d["code"], size=10.8)
    bullets(s, 8.5, 1.95, 3.92, 4.4, d["bullets"],
            size=d.get("font_size", 14.5), gap=8)
    footer(s, d["num"])


def slide_code_split(prs, d):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s)
    header(s, d["num"], d["section"], d["title"])
    bullets(s, 0.9, 1.95, 6.75, 4.6, d["bullets"],
            size=d.get("font_size", 15.5), gap=9)
    height = 0.55 + len(d["code"]) * 0.22 + 0.12
    code_panel(s, 7.95, 1.95, 4.48, height, d.get("code_name", "code.tsx"),
               d["code"], size=11.5)
    footer(s, d["num"])


RENDERERS = {
    "title": slide_title,
    "text": slide_text,
    "split": slide_split,
    "layers": slide_layers,
    "table": slide_table,
    "code": slide_code,
    "code_split": slide_code_split,
}


def add_slides(prs):
    for d in SLIDES:
        RENDERERS[d["layout"]](prs, d)
