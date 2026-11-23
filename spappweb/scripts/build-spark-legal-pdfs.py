"""
Genera los PDFs legales/comerciales de SPARK (paquete para abogada).
Salida: docs/paquete-legal-spark/*.pdf
"""
from __future__ import annotations

import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    Image,
    KeepTogether,
    ListFlowable,
    ListItem,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from PIL import Image as PILImage

ROOT = Path(__file__).resolve().parents[1]
DOC_DIR = ROOT / "docs" / "paquete-legal-spark"

BRAND = colors.HexColor("#0F172A")
ACCENT = colors.HexColor("#0D9488")
MUTED = colors.HexColor("#64748B")
RULE = colors.HexColor("#E2E8F0")
SOFT = colors.HexColor("#F8FAFC")
SOFT_TEAL = colors.HexColor("#F0FDFA")
WARN_BG = colors.HexColor("#FFF7ED")
BADGE_IN = colors.HexColor("#0F766E")
BADGE_OUT = colors.HexColor("#B91C1C")
BADGE_THIRD = colors.HexColor("#C2410C")
BADGE_SENS = colors.HexColor("#7C3AED")

DOCS = [
    {
        "md": "01-terminos-y-condiciones-spark.md",
        "pdf": "01_Terminos_y_Condiciones_SPARK.pdf",
        "cover_title": "Términos y Condiciones<br/>de Uso del Software",
        "cover_badge": "RESTRICCIONES TÉCNICAS · LICENCIA · SLA",
        "subtitle": "Documento para revisión jurídica y anexo contractual",
    },
    {
        "md": "02-tratamiento-datos-definitivo-spark.md",
        "pdf": "02_Tratamiento_de_Datos_Definitivo_SPARK.pdf",
        "cover_title": "Tratamiento de Datos<br/>Personales Definitivo",
        "cover_badge": "LEY 1581 · INVENTARIO · FINALIDADES",
        "subtitle": "Inventario de datos, roles, operaciones y autorizaciones",
    },
    {
        "md": "03-alcance-oferta-servicios-spark.md",
        "pdf": "03_Alcance_Oferta_Servicios_SPARK.pdf",
        "cover_title": "Alcance de la Oferta<br/>de Servicios",
        "cover_badge": "INCLUIDO · TERCEROS · EXCLUIDO",
        "subtitle": "Qué se vende a concesionarios — y qué no se promete",
    },
    {
        "md": "04-manual-de-uso-spark.md",
        "pdf": "04_Manual_de_Uso_SPARK.pdf",
        "cover_title": "Manual de Uso",
        "cover_badge": "OPERACIÓN DIARIA · ROLES · CAPTURAS REALES",
        "subtitle": "Guía operativa ilustrada para el equipo del concesionario",
    },
]


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def md_inline(s: str) -> str:
    s = esc(s)
    # Protect inline code spans before bold/italic parsing (e.g. `venta.*`)
    code_tokens: list[str] = []

    def _stash_code(m: re.Match) -> str:
        code_tokens.append(f'<font face="Courier" size="8">{m.group(1)}</font>')
        return f"\x00CODE{len(code_tokens) - 1}\x00"

    s = re.sub(r"`([^`]+)`", _stash_code, s)
    s = s.replace("**INCLUIDO**", _badge("INCLUIDO", BADGE_IN))
    s = s.replace("**EXCLUIDO**", _badge("EXCLUIDO", BADGE_OUT))
    s = s.replace("**TERCEROS / APARTE**", _badge("TERCEROS / APARTE", BADGE_THIRD))
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", s)
    for idx, tok in enumerate(code_tokens):
        s = s.replace(f"\x00CODE{idx}\x00", tok)
    s = s.replace("—", "-").replace("–", "-")
    return s


def _badge(text: str, color: colors.Color) -> str:
    # ReportLab Paragraph doesn't support bg on span easily; use bold colored text
    hex_ = color.hexval() if hasattr(color, "hexval") else "#0D9488"
    # Color.hexval returns like 0xd9488 - use rgb
    r, g, b = int(color.red * 255), int(color.green * 255), int(color.blue * 255)
    return f'<font color="#{r:02x}{g:02x}{b:02x}"><b>[{text}]</b></font>'


def make_styles():
    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="CoverOrg",
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=14,
            alignment=TA_CENTER,
            textColor=ACCENT,
            spaceAfter=6,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CoverProduct",
            fontName="Helvetica-Bold",
            fontSize=22,
            leading=26,
            alignment=TA_CENTER,
            textColor=BRAND,
            spaceBefore=4,
            spaceAfter=8,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CoverTitle",
            fontName="Helvetica-Bold",
            fontSize=18,
            leading=22,
            alignment=TA_CENTER,
            textColor=BRAND,
            spaceBefore=10,
            spaceAfter=10,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CoverBadge",
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=11,
            alignment=TA_CENTER,
            textColor=ACCENT,
            spaceAfter=10,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CoverSub",
            fontName="Helvetica",
            fontSize=10,
            leading=13,
            alignment=TA_CENTER,
            textColor=MUTED,
            spaceAfter=4,
        )
    )
    styles.add(
        ParagraphStyle(
            name="H1Doc",
            fontName="Helvetica-Bold",
            fontSize=13,
            leading=16,
            spaceBefore=14,
            spaceAfter=8,
            textColor=BRAND,
            keepWithNext=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="H2Doc",
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=14,
            spaceBefore=10,
            spaceAfter=5,
            textColor=colors.HexColor("#1E293B"),
            keepWithNext=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="H3Doc",
            fontName="Helvetica-Bold",
            fontSize=10,
            leading=13,
            spaceBefore=8,
            spaceAfter=4,
            textColor=colors.HexColor("#334155"),
            keepWithNext=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="BodyDoc",
            fontName="Helvetica",
            fontSize=9,
            leading=12.2,
            spaceAfter=4,
            alignment=TA_JUSTIFY,
            textColor=colors.HexColor("#0F172A"),
        )
    )
    styles.add(
        ParagraphStyle(
            name="NoteDoc",
            fontName="Helvetica-Oblique",
            fontSize=8.5,
            leading=11.5,
            spaceAfter=8,
            textColor=MUTED,
            leftIndent=4,
            rightIndent=4,
            borderPadding=6,
            backColor=SOFT_TEAL,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CellDoc",
            fontName="Helvetica",
            fontSize=7.4,
            leading=9.8,
            textColor=colors.HexColor("#0F172A"),
        )
    )
    styles.add(
        ParagraphStyle(
            name="CellHead",
            fontName="Helvetica-Bold",
            fontSize=7.4,
            leading=9.8,
            textColor=BRAND,
        )
    )
    styles.add(
        ParagraphStyle(
            name="BulletDoc",
            fontName="Helvetica",
            fontSize=9,
            leading=12,
            leftIndent=12,
            spaceAfter=2,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MetaDoc",
            fontName="Helvetica",
            fontSize=9,
            leading=12,
            spaceAfter=2,
        )
    )
    styles.add(
        ParagraphStyle(
            name="IndexItem",
            fontName="Helvetica",
            fontSize=11,
            leading=16,
            spaceAfter=6,
            textColor=BRAND,
        )
    )
    styles.add(
        ParagraphStyle(
            name="CaptionDoc",
            fontName="Helvetica-Oblique",
            fontSize=8,
            leading=10.5,
            alignment=TA_CENTER,
            textColor=MUTED,
            spaceBefore=4,
            spaceAfter=2,
        )
    )
    return styles


def footer_factory(doc_label: str):
    def footer(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(RULE)
        canvas.setLineWidth(0.7)
        y = 0.55 * inch
        canvas.line(0.75 * inch, y, letter[0] - 0.75 * inch, y)
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(
            0.75 * inch,
            0.35 * inch,
            f"SPARK · SOLUCIONES GARRIDO S.A.S. · {doc_label}",
        )
        canvas.drawRightString(
            letter[0] - 0.75 * inch, 0.35 * inch, f"Pág. {doc.page}"
        )
        # accent bar top
        canvas.setFillColor(ACCENT)
        canvas.rect(0, letter[1] - 4, letter[0], 4, fill=1, stroke=0)
        canvas.restoreState()

    return footer


def flush_table(story, styles, table_buf: list[str]) -> None:
    if not table_buf:
        return
    rows = [[c.strip() for c in row.strip("|").split("|")] for row in table_buf]
    if len(rows) < 2:
        return
    data_rows = [rows[0]] + [
        r for r in rows[1:] if not all(set(c.strip()) <= set("-: ") for c in r)
    ]
    formatted = []
    for i, row in enumerate(data_rows):
        style = styles["CellHead"] if i == 0 else styles["CellDoc"]
        formatted.append([Paragraph(md_inline(c), style) for c in row])
    col_count = max(len(r) for r in formatted)
    for r in formatted:
        while len(r) < col_count:
            r.append(Paragraph("", styles["CellDoc"]))
    avail = letter[0] - 1.5 * inch
    col_w = avail / col_count
    t = Table(formatted, colWidths=[col_w] * col_count, repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SOFT_TEAL),
                ("GRID", (0, 0), (-1, -1), 0.4, RULE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                (
                    "ROWBACKGROUNDS",
                    (0, 1),
                    (-1, -1),
                    [colors.white, SOFT],
                ),
            ]
        )
    )
    story.append(Spacer(1, 4))
    story.append(t)
    story.append(Spacer(1, 8))


def build_figure(img_path: Path, caption: str, styles, fig_num: int):
    avail_w = letter[0] - 1.5 * inch  # 7.0 in
    inner_w = avail_w - 0.16 * inch   # padding inside frame
    with PILImage.open(img_path) as im:
        w_px, h_px = im.size
    ratio = h_px / float(w_px)
    draw_w = inner_w
    draw_h = draw_w * ratio
    max_h = 4.65 * inch
    if draw_h > max_h:
        draw_h = max_h
        draw_w = draw_h / ratio
    img_flow = Image(str(img_path), width=draw_w, height=draw_h)
    cap_p = Paragraph(
        f"<b>Figura {fig_num}.</b> {md_inline(caption)}",
        styles["CaptionDoc"],
    )
    frame = Table(
        [[img_flow], [cap_p]],
        colWidths=[avail_w],
    )
    frame.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SOFT),
                ("BOX", (0, 0), (-1, -1), 0.75, RULE),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (0, 0), 6),
                ("BOTTOMPADDING", (0, 0), (0, 0), 2),
                ("TOPPADDING", (0, 1), (0, 1), 2),
                ("BOTTOMPADDING", (0, 1), (0, 1), 6),
            ]
        )
    )
    return KeepTogether([Spacer(1, 5), frame, Spacer(1, 8)])


def parse_md_to_story(path: Path, styles, *, skip_first_h1: bool = True) -> list:
    story: list = []
    lines = path.read_text(encoding="utf-8").splitlines()
    i = 0
    table_buf: list[str] = []
    saw_h1 = False
    fig_num = 0

    while i < len(lines):
        line = lines[i]
        if line.strip().startswith("|"):
            table_buf.append(line)
            i += 1
            continue
        if table_buf:
            flush_table(story, styles, table_buf)
            table_buf = []

        img_match = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)\s*$", line.strip())
        if img_match:
            caption, rel = img_match.group(1), img_match.group(2)
            img_path = (path.parent / rel).resolve()
            if img_path.exists():
                fig_num += 1
                story.append(build_figure(img_path, caption, styles, fig_num))
            i += 1
            continue

        if line.startswith("# "):
            if skip_first_h1 and not saw_h1:
                saw_h1 = True
                i += 1
                continue
            saw_h1 = True
            story.append(Paragraph(md_inline(line[2:]), styles["H1Doc"]))
        elif line.startswith("## "):
            story.append(Paragraph(md_inline(line[3:]), styles["H1Doc"]))
        elif line.startswith("### "):
            story.append(Paragraph(md_inline(line[4:]), styles["H2Doc"]))
        elif line.startswith("#### "):
            story.append(Paragraph(md_inline(line[5:]), styles["H3Doc"]))
        elif line.startswith("> "):
            story.append(Paragraph(md_inline(line[2:]), styles["NoteDoc"]))
        elif line.startswith("- ") or line.startswith("* "):
            story.append(Paragraph("• " + md_inline(line[2:]), styles["BulletDoc"]))
        elif re.match(r"^\d+\.\s", line):
            story.append(Paragraph(md_inline(line), styles["BulletDoc"]))
        elif line.strip() == "---":
            story.append(Spacer(1, 4))
            story.append(
                HRFlowable(
                    width="100%", thickness=0.6, color=RULE, spaceBefore=2, spaceAfter=6
                )
            )
        elif line.strip() == "":
            story.append(Spacer(1, 3))
        else:
            story.append(Paragraph(md_inline(line), styles["BodyDoc"]))
        i += 1

    if table_buf:
        flush_table(story, styles, table_buf)
    return story


def cover_pages(meta: dict, styles) -> list:
    story = []
    story.append(Spacer(1, 1.15 * inch))
    story.append(Paragraph("SOLUCIONES GARRIDO S.A.S.", styles["CoverOrg"]))
    story.append(Paragraph("SPARK", styles["CoverProduct"]))
    story.append(
        HRFlowable(
            width="36%",
            thickness=2,
            color=ACCENT,
            spaceBefore=2,
            spaceAfter=14,
            hAlign="CENTER",
        )
    )
    story.append(Paragraph(meta["cover_title"], styles["CoverTitle"]))
    story.append(Paragraph(meta["cover_badge"], styles["CoverBadge"]))
    story.append(Paragraph(meta["subtitle"], styles["CoverSub"]))
    story.append(Spacer(1, 18))
    story.append(Paragraph("Versión 1.0 · 20 de noviembre de 2026", styles["CoverSub"]))
    story.append(
        Paragraph(
            "Licencia de uso · Instancia dedicada · Comercialización a concesionarios",
            styles["CoverSub"],
        )
    )
    story.append(Spacer(1, 28))
    story.append(
        Paragraph(
            md_inline(
                "Documento confidencial destinado a revisión jurídica y anexos "
                "contractuales. No incluye código fuente, contraseñas ni datos "
                "personales reales."
            ),
            styles["NoteDoc"],
        )
    )
    story.append(PageBreak())
    return story


def build_one(meta: dict, styles) -> Path:
    md_path = DOC_DIR / meta["md"]
    out = DOC_DIR / meta["pdf"]
    story = cover_pages(meta, styles)
    story.extend(parse_md_to_story(md_path, styles, skip_first_h1=True))

    label = meta["pdf"].replace(".pdf", "").replace("_", " ")
    doc = SimpleDocTemplate(
        str(out),
        pagesize=letter,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.7 * inch,
        bottomMargin=0.75 * inch,
        title=f"SPARK — {meta['pdf']}",
        author="SOLUCIONES GARRIDO S.A.S.",
    )
    doc.build(story, onFirstPage=footer_factory(label), onLaterPages=footer_factory(label))
    return out


def build_dossier(styles, individual_pdfs: list[Path]) -> Path:
    """Dossier maestro: portada + índice + contenido de los 4 MD concatenados."""
    out = DOC_DIR / "00_Dossier_Completo_Legal_y_Tecnico_SPARK.pdf"
    story: list = []

    # Portada dossier
    story.append(Spacer(1, 1.0 * inch))
    story.append(Paragraph("SOLUCIONES GARRIDO S.A.S.", styles["CoverOrg"]))
    story.append(Paragraph("SPARK", styles["CoverProduct"]))
    story.append(
        HRFlowable(
            width="40%",
            thickness=2.5,
            color=ACCENT,
            spaceBefore=4,
            spaceAfter=14,
            hAlign="CENTER",
        )
    )
    story.append(
        Paragraph(
            "Dossier Completo<br/>Legal, Técnico y Comercial",
            styles["CoverTitle"],
        )
    )
    story.append(
        Paragraph(
            "PAQUETE PARA ABOGADA · COMERCIALIZACIÓN A CONCESIONARIOS",
            styles["CoverBadge"],
        )
    )
    story.append(Paragraph("Versión 1.0 · 20 de noviembre de 2026", styles["CoverSub"]))
    story.append(Spacer(1, 20))

    index_rows = [
        ["#", "Documento", "Contenido clave"],
        [
            "01",
            "Términos y Condiciones",
            "Licencia, PI a perpetuidad, restricciones técnicas, SLA, suspensión",
        ],
        [
            "02",
            "Tratamiento de Datos",
            "Inventario definitivo, roles Ley 1581, finalidades, sensibles",
        ],
        [
            "03",
            "Alcance de la Oferta",
            "Módulos INCLUIDO / TERCEROS / EXCLUIDO, planes, blindaje",
        ],
        [
            "04",
            "Manual de Uso",
            "Roles, Hoy, Clientes, Motos, Tienda, Taller, Visitador, Permisos",
        ],
    ]
    formatted = []
    for i, row in enumerate(index_rows):
        st = styles["CellHead"] if i == 0 else styles["CellDoc"]
        formatted.append([Paragraph(md_inline(c), st) for c in row])
    t = Table(formatted, colWidths=[0.5 * inch, 2.0 * inch, 4.2 * inch])
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SOFT_TEAL),
                ("GRID", (0, 0), (-1, -1), 0.4, RULE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(t)
    story.append(Spacer(1, 18))
    story.append(
        Paragraph(
            md_inline(
                "Titular: **SOLUCIONES GARRIDO S.A.S.** · Modelo: **Instancia dedicada** "
                "por concesionario · WhatsApp y GPS: **servicios de terceros / aparte**."
            ),
            styles["NoteDoc"],
        )
    )

    for meta in DOCS:
        story.append(PageBreak())
        story.extend(cover_pages(meta, styles))
        story.extend(
            parse_md_to_story(DOC_DIR / meta["md"], styles, skip_first_h1=True)
        )

    doc = SimpleDocTemplate(
        str(out),
        pagesize=letter,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.7 * inch,
        bottomMargin=0.75 * inch,
        title="SPARK — Dossier Legal y Técnico Completo",
        author="SOLUCIONES GARRIDO S.A.S.",
    )
    doc.build(
        story,
        onFirstPage=footer_factory("Dossier completo"),
        onLaterPages=footer_factory("Dossier completo"),
    )
    return out


def main() -> None:
    styles = make_styles()
    DOC_DIR.mkdir(parents=True, exist_ok=True)
    pdfs: list[Path] = []
    for meta in DOCS:
        p = build_one(meta, styles)
        pdfs.append(p)
        print(f"OK {p.name} ({p.stat().st_size} bytes)")
    dossier = build_dossier(styles, pdfs)
    print(f"OK {dossier.name} ({dossier.stat().st_size} bytes)")
    print("DONE")


if __name__ == "__main__":
    main()
