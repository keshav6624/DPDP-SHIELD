from io import BytesIO
from pathlib import Path
import reportlab
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def render_report(period, generated, activity, outstanding, evidence):
    """Only controlled labels, aggregate counts and opaque evidence references enter this renderer."""
    pdfmetrics.registerFont(TTFont("ShieldSans", str(Path(reportlab.__file__).parent / "fonts" / "Vera.ttf")))
    stream = BytesIO()
    doc = SimpleDocTemplate(stream, title="DPDP Shield activity report")
    styles = getSampleStyleSheet()
    for style in styles.byName.values():
        style.fontName = "ShieldSans"
    story = [
        Paragraph("Privacy operations report", styles["Title"]),
        Paragraph(period, styles["Normal"]),
        Paragraph("Generated " + generated, styles["Normal"]),
    ]
    for title, rows in (
        ("Activity during the selected dates", activity),
        ("Outstanding at generation", outstanding),
        ("Evidence at generation", evidence),
    ):
        story.extend([Spacer(1, 16), Paragraph(title, styles["Heading2"])])
        table = Table(rows or [["No records", "—"]], colWidths=[205, 245], hAlign="LEFT")
        table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), "ShieldSans"),
                    ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ("ROWBACKGROUNDS", (0, 0), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(table)
    doc.build(story)
    return stream.getvalue()
