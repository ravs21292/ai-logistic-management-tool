from pathlib import Path

from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


def build_pdf(path: Path, title: str, sections: list[tuple[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(str(path), pagesize=LETTER, title=title)
    styles = getSampleStyleSheet()
    story = [Paragraph(title, styles["Title"]), Spacer(1, 12)]

    for heading, body in sections:
        story.append(Paragraph(heading, styles["Heading2"]))
        story.append(Paragraph(body, styles["BodyText"]))
        story.append(Spacer(1, 10))

    doc.build(story)


def main() -> None:
    out_dir = Path(__file__).resolve().parents[1] / "test_docs"

    customer_sections_v1 = [
        (
            "1. Scope",
            "This test privacy policy applies to shippers (customers) using the freight quote portal for posting loads, reviewing offers, and approving carrier deals.",
        ),
        (
            "2. Data We Collect",
            "We collect account identifiers, company profile details, quote route information, cargo details, and quote communication messages needed to operate the service.",
        ),
        (
            "3. How We Use Data",
            "Customer data is used to create quotes, match carriers, provide shipment lifecycle updates, fraud monitoring, and customer support.",
        ),
        (
            "4. Data Sharing",
            "We share limited customer shipment details with participating carriers and internal administrators for operational processing and dispute resolution.",
        ),
        (
            "5. Retention",
            "Operational quote and shipment records are retained for compliance, analytics, and audit purposes according to business and legal requirements.",
        ),
        (
            "6. Security",
            "We apply authentication controls, role-based access, transport security, and monitored infrastructure to reduce unauthorized access risk.",
        ),
        (
            "7. Contact",
            "For test inquiries, contact privacy@example.test. This document is generated only for RAG and embedding pipeline testing.",
        ),
    ]

    customer_sections_v2 = customer_sections_v1 + [
        (
            "8. Claims and Incident Handling",
            "Customer incident records include claim category, affected lane, supporting evidence, and resolution milestones used for workflow and audit tracing.",
        ),
        (
            "9. Payment and Settlement Metadata",
            "For approved shipments, we process invoice reference, settlement status, and payout timestamps for reconciliation support and finance operations.",
        ),
    ]

    carrier_sections_v1 = [
        (
            "1. Scope",
            "This test privacy policy applies to carriers using the portal for quote review, bid submission, shipment tracking, and delivery confirmation.",
        ),
        (
            "2. Data We Collect",
            "We collect carrier profile fields, regulatory identifiers, truck and driver details, bid values, shipment updates, and communication metadata.",
        ),
        (
            "3. How We Use Data",
            "Carrier data supports quote matching, deal negotiations, shipment orchestration, status notifications, and service quality analysis.",
        ),
        (
            "4. Data Sharing",
            "Selected carrier data is shown to shippers during the bidding and accepted-shipment phases, and to admins for operations and compliance checks.",
        ),
        (
            "5. Tracking Information",
            "Location pings and delivery timestamps may be processed for shipment visibility, incident investigations, and performance reporting.",
        ),
        (
            "6. Retention and Deletion",
            "Carrier records are retained as needed for legal and operational obligations. Deletion requests are handled according to platform policy.",
        ),
        (
            "7. Contact",
            "For test inquiries, contact privacy@example.test. This file is generated for assistant retrieval and embedding validation only.",
        ),
    ]

    carrier_sections_v2 = carrier_sections_v1 + [
        (
            "8. Equipment Classification",
            "Equipment classes include dry van, reefer, flatbed, step deck, and tanker. Reefer is a refrigerated trailer used for temperature-sensitive cargo.",
        ),
        (
            "9. Compliance and Safety Events",
            "Safety metadata may include inspection status, incident references, and corrective-action notes to support operational governance.",
        ),
    ]

    glossary_v1 = [
        ("1. FTL", "FTL stands for Full Truckload and is used when one shipment occupies the full trailer capacity."),
        ("2. LTL", "LTL stands for Less Than Truckload and combines multiple shipments from different customers in one vehicle."),
        ("3. Reefer", "Reefer means refrigerated transport equipment designed for controlled temperature movement."),
        ("4. Flatbed", "Flatbed is an open-deck trailer used for oversized cargo that cannot fit enclosed trailers."),
    ]

    glossary_v2 = glossary_v1 + [
        (
            "5. Accessorial Charges",
            "Accessorial charges are additional fees for services such as detention, layover, lumper, and special handling.",
        ),
        (
            "6. Proof of Delivery",
            "Proof of Delivery (POD) is confirmation evidence that shipment was delivered at destination by authorized receiver.",
        ),
    ]

    build_pdf(out_dir / "customer_privacy_policy_v1_test.pdf", "Customer Privacy Policy v1 (Test)", customer_sections_v1)
    build_pdf(out_dir / "customer_privacy_policy_v2_test.pdf", "Customer Privacy Policy v2 (Test)", customer_sections_v2)
    build_pdf(out_dir / "carrier_privacy_policy_v1_test.pdf", "Carrier Privacy Policy v1 (Test)", carrier_sections_v1)
    build_pdf(out_dir / "carrier_privacy_policy_v2_test.pdf", "Carrier Privacy Policy v2 (Test)", carrier_sections_v2)
    build_pdf(out_dir / "logistics_glossary_v1_test.pdf", "Logistics Glossary v1 (Test)", glossary_v1)
    build_pdf(out_dir / "logistics_glossary_v2_test.pdf", "Logistics Glossary v2 (Test)", glossary_v2)

    print(f"Generated PDFs in: {out_dir}")


if __name__ == "__main__":
    main()
