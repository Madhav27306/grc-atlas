"""Build the local GRC Atlas SQLite database from the framework catalogs and control library."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from load_cis_v8 import load_cis_v8
from load_nist_csf import load_nist_csf

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(__file__).resolve().parent / "sources"
DB_PATH = ROOT / "data" / "grc-atlas.sqlite"
STATUSES = {"not_started", "in_progress", "implemented", "needs_review"}
ASSESSMENT_RESULTS = {"pass", "fail", "partial", "not_tested"}
EVIDENCE_TYPES = {"file", "link"}
VENDOR_STATUSES = {"active", "under_review", "exiting", "inactive"}
REMEDIATION_SEVERITIES = {"critical", "high", "medium", "low"}
REMEDIATION_STATUSES = {"open", "in_progress", "blocked", "resolved", "accepted"}


def load_library(path: Path) -> list[dict[str, object]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    controls = payload.get("controls")
    if not isinstance(controls, list) or len(controls) == 0:
        raise ValueError("control library is empty")
    return controls


def load_phase2(path: Path) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    assessments = payload.get("assessments")
    evidence = payload.get("evidence")
    if not isinstance(assessments, list) or not isinstance(evidence, list):
        raise ValueError("phase 2 records need assessments and evidence lists")
    return assessments, evidence


def load_vendors(path: Path) -> dict[str, object]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    for key in ("questions", "vendors", "reviews", "notes"):
        if not isinstance(payload.get(key), list):
            raise ValueError(f"vendors seed missing {key} list")
    return payload


def load_remediations(path: Path) -> list[dict[str, object]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    remediations = payload.get("remediations")
    if not isinstance(remediations, list) or len(remediations) == 0:
        raise ValueError("remediations seed is empty")
    return remediations


def require_iso_date(value: str, label: str) -> str:
    if len(value) != 10 or value[4] != "-" or value[7] != "-":
        raise ValueError(f"{label} is not YYYY-MM-DD")
    return value


def tier_from_score(score: float) -> str:
    if score >= 80:
        return "low"
    if score >= 50:
        return "medium"
    return "high"


def score_answers(answers: dict[str, int], weights: dict[str, float]) -> tuple[float, str]:
    if set(answers) != set(weights):
        raise ValueError("review answers must cover every questionnaire question exactly once")
    weight_total = sum(weights.values())
    earned = sum((rating / 5.0) * weights[code] for code, rating in answers.items())
    score = round((1000.0 * earned) / weight_total) / 10.0
    return score, tier_from_score(score)


def seed() -> None:
    nist = load_nist_csf(SOURCE / "nist_csf_2_0_core.txt")
    cis = load_cis_v8(SOURCE / "cis_controls_v8_titles.txt")
    library = load_library(SOURCE / "control_library.json")
    assessments, evidence_rows = load_phase2(SOURCE / "phase2_records.json")
    vendors_payload = load_vendors(SOURCE / "vendors.json")
    questions = vendors_payload["questions"]
    vendors = vendors_payload["vendors"]
    reviews = vendors_payload["reviews"]
    notes = vendors_payload["notes"]
    remediations = load_remediations(SOURCE / "remediations.json")
    assert isinstance(questions, list) and isinstance(vendors, list)
    assert isinstance(reviews, list) and isinstance(notes, list)

    csf_codes = {row.code for row in nist.subcategories}
    cis_codes = {row.code for row in cis.safeguards}
    mapping_count = 0
    seen_controls: set[str] = set()

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        DB_PATH.unlink()

    connection = sqlite3.connect(DB_PATH)
    try:
        connection.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
        connection.executemany(
            "INSERT INTO csf_functions (code, name, summary, sort_order) VALUES (?, ?, ?, ?)",
            [(row.code, row.name, row.summary, row.sort_order) for row in nist.functions],
        )
        connection.executemany(
            "INSERT INTO csf_categories (code, function_code, name, summary, sort_order) VALUES (?, ?, ?, ?, ?)",
            [(row.code, row.function_code, row.name, row.summary, row.sort_order) for row in nist.categories],
        )
        connection.executemany(
            "INSERT INTO csf_subcategories (code, category_code, title, sort_order) VALUES (?, ?, ?, ?)",
            [(row.code, row.category_code, row.title, row.sort_order) for row in nist.subcategories],
        )
        connection.executemany(
            "INSERT INTO cis_controls (number, title, summary) VALUES (?, ?, ?)",
            [(row.number, row.title, row.summary) for row in cis.controls],
        )
        connection.executemany(
            "INSERT INTO cis_safeguards (code, control_number, title, summary, sort_order) VALUES (?, ?, ?, ?, ?)",
            [(row.code, row.control_number, row.title, row.summary, row.sort_order) for row in cis.safeguards],
        )

        for control in library:
            code = str(control["code"])
            status = str(control["status"])
            review_due = require_iso_date(str(control["reviewDue"]), f"{code} review date")
            mappings = control["mappings"]
            if code in seen_controls:
                raise ValueError(f"duplicate control {code}")
            if status not in STATUSES:
                raise ValueError(f"{code} has unknown status {status}")
            if not isinstance(mappings, list) or len(mappings) == 0:
                raise ValueError(f"{code} needs at least one CSF-to-CIS mapping")
            seen_controls.add(code)
            connection.execute(
                "INSERT INTO controls (code, title, summary, owner, status, review_due) VALUES (?, ?, ?, ?, ?, ?)",
                (code, control["title"], control["summary"], control["owner"], status, review_due),
            )
            for mapping in mappings:
                if not isinstance(mapping, dict):
                    raise ValueError(f"{code} has a mapping that is not an object")
                csf_code = str(mapping["csf"])
                cis_code = str(mapping["cis"])
                note = str(mapping["note"]).strip()
                if csf_code not in csf_codes:
                    raise ValueError(f"{code} maps unknown CSF subcategory {csf_code}")
                if cis_code not in cis_codes:
                    raise ValueError(f"{code} maps unknown CIS safeguard {cis_code}")
                if note == "":
                    raise ValueError(f"{code} mapping {csf_code} to {cis_code} needs a note")
                connection.execute(
                    """
                    INSERT INTO control_mappings (control_code, csf_subcategory_code, cis_safeguard_code, note)
                    VALUES (?, ?, ?, ?)
                    """,
                    (code, csf_code, cis_code, note),
                )
                mapping_count += 1

        for assessment in assessments:
            if not isinstance(assessment, dict):
                raise ValueError("assessment entry must be an object")
            control_code = str(assessment["controlCode"])
            result = str(assessment["result"])
            assessor = str(assessment["assessor"]).strip()
            assessed_on = require_iso_date(str(assessment["assessedOn"]), f"{control_code} assessment date")
            if control_code not in seen_controls:
                raise ValueError(f"assessment references unknown control {control_code}")
            if result not in ASSESSMENT_RESULTS:
                raise ValueError(f"{control_code} assessment has unknown result {result}")
            if assessor == "":
                raise ValueError(f"{control_code} assessment needs an assessor")
            connection.execute(
                "INSERT INTO assessments (control_code, result, assessor, assessed_on) VALUES (?, ?, ?, ?)",
                (control_code, result, assessor, assessed_on),
            )

        assessment_lookup: dict[tuple[str, str], int] = {}
        for row in connection.execute("SELECT id, control_code, assessed_on FROM assessments"):
            assessment_id, control_code, assessed_on = row
            assessment_lookup[(str(control_code), str(assessed_on))] = int(assessment_id)

        for evidence in evidence_rows:
            if not isinstance(evidence, dict):
                raise ValueError("evidence entry must be an object")
            control_code = str(evidence["controlCode"])
            label = str(evidence["label"]).strip()
            evidence_type = str(evidence["type"])
            reference = str(evidence["reference"]).strip()
            collected_on = require_iso_date(str(evidence["collectedOn"]), f"{control_code} evidence date")
            if control_code not in seen_controls:
                raise ValueError(f"evidence references unknown control {control_code}")
            if evidence_type not in EVIDENCE_TYPES:
                raise ValueError(f"{control_code} evidence has unknown type {evidence_type}")
            if label == "" or reference == "":
                raise ValueError(f"{control_code} evidence needs a label and reference")
            connection.execute(
                """
                INSERT INTO evidence (control_code, label, type, reference, collected_on)
                VALUES (?, ?, ?, ?, ?)
                """,
                (control_code, label, evidence_type, reference, collected_on),
            )

        question_weights: dict[str, float] = {}
        seen_vendors: set[str] = set()
        for question in questions:
            if not isinstance(question, dict):
                raise ValueError("questionnaire question must be an object")
            code = str(question["code"])
            prompt = str(question["prompt"]).strip()
            category = str(question["category"]).strip()
            weight = float(question["weight"])
            sort_order = int(question["sortOrder"])
            if code in question_weights:
                raise ValueError(f"duplicate question {code}")
            if prompt == "" or category == "" or weight <= 0:
                raise ValueError(f"question {code} is incomplete")
            question_weights[code] = weight
            connection.execute(
                """
                INSERT INTO questionnaire_questions (code, prompt, category, weight, sort_order)
                VALUES (?, ?, ?, ?, ?)
                """,
                (code, prompt, category, weight, sort_order),
            )

        for vendor in vendors:
            if not isinstance(vendor, dict):
                raise ValueError("vendor must be an object")
            code = str(vendor["code"])
            status = str(vendor["status"])
            renewal_due = require_iso_date(str(vendor["renewalDue"]), f"{code} renewal date")
            if code in seen_vendors:
                raise ValueError(f"duplicate vendor {code}")
            if status not in VENDOR_STATUSES:
                raise ValueError(f"{code} has unknown status {status}")
            seen_vendors.add(code)
            connection.execute(
                """
                INSERT INTO vendors (code, name, service, owner, status, renewal_due, website)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    str(vendor["name"]).strip(),
                    str(vendor["service"]).strip(),
                    str(vendor["owner"]).strip(),
                    status,
                    renewal_due,
                    str(vendor.get("website", "")).strip(),
                ),
            )

        answer_count = 0
        for review in reviews:
            if not isinstance(review, dict):
                raise ValueError("vendor review must be an object")
            vendor_code = str(review["vendorCode"])
            reviewer = str(review["reviewer"]).strip()
            reviewed_on = require_iso_date(str(review["reviewedOn"]), f"{vendor_code} review date")
            summary = str(review.get("summary", "")).strip()
            answers = review.get("answers")
            if vendor_code not in seen_vendors:
                raise ValueError(f"review references unknown vendor {vendor_code}")
            if reviewer == "":
                raise ValueError(f"{vendor_code} review needs a reviewer")
            if not isinstance(answers, dict):
                raise ValueError(f"{vendor_code} review answers must be an object")
            ratings = {str(code): int(rating) for code, rating in answers.items()}
            for rating in ratings.values():
                if rating < 0 or rating > 5:
                    raise ValueError(f"{vendor_code} review rating out of range")
            score, tier = score_answers(ratings, question_weights)
            cursor = connection.execute(
                """
                INSERT INTO vendor_reviews (vendor_code, reviewer, reviewed_on, score, tier, summary)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (vendor_code, reviewer, reviewed_on, score, tier, summary),
            )
            review_id = cursor.lastrowid
            for question_code, rating in ratings.items():
                connection.execute(
                    """
                    INSERT INTO vendor_review_answers (review_id, question_code, rating)
                    VALUES (?, ?, ?)
                    """,
                    (review_id, question_code, rating),
                )
                answer_count += 1

        for note in notes:
            if not isinstance(note, dict):
                raise ValueError("due diligence note must be an object")
            vendor_code = str(note["vendorCode"])
            author = str(note["author"]).strip()
            noted_on = require_iso_date(str(note["notedOn"]), f"{vendor_code} note date")
            body = str(note["body"]).strip()
            if vendor_code not in seen_vendors:
                raise ValueError(f"note references unknown vendor {vendor_code}")
            if author == "" or body == "":
                raise ValueError(f"{vendor_code} note needs an author and body")
            connection.execute(
                """
                INSERT INTO due_diligence_notes (vendor_code, author, noted_on, body)
                VALUES (?, ?, ?, ?)
                """,
                (vendor_code, author, noted_on, body),
            )

        history_count = 0
        seen_remediations: set[str] = set()
        for remediation in remediations:
            if not isinstance(remediation, dict):
                raise ValueError("remediation must be an object")
            code = str(remediation["code"])
            control_code = str(remediation["controlCode"])
            severity = str(remediation["severity"])
            status = str(remediation["status"])
            owner = str(remediation["owner"]).strip()
            title = str(remediation["title"]).strip()
            summary = str(remediation["summary"]).strip()
            due_date = require_iso_date(str(remediation["dueDate"]), f"{code} due date")
            created_on = require_iso_date(str(remediation["createdOn"]), f"{code} created date")
            history = remediation.get("history")
            if code in seen_remediations:
                raise ValueError(f"duplicate remediation {code}")
            if control_code not in seen_controls:
                raise ValueError(f"{code} references unknown control {control_code}")
            if severity not in REMEDIATION_SEVERITIES:
                raise ValueError(f"{code} has unknown severity {severity}")
            if status not in REMEDIATION_STATUSES:
                raise ValueError(f"{code} has unknown status {status}")
            if owner == "" or title == "" or summary == "":
                raise ValueError(f"{code} is incomplete")
            if not isinstance(history, list) or len(history) == 0:
                raise ValueError(f"{code} needs status history")

            assessment_id = None
            assessment_control = remediation.get("assessmentControlCode")
            assessment_date = remediation.get("assessmentDate")
            if assessment_control is not None or assessment_date is not None:
                if not isinstance(assessment_control, str) or not isinstance(assessment_date, str):
                    raise ValueError(f"{code} assessment reference is incomplete")
                key = (assessment_control, require_iso_date(assessment_date, f"{code} assessment date"))
                assessment_id = assessment_lookup.get(key)
                if assessment_id is None:
                    raise ValueError(f"{code} references unknown assessment {key}")

            seen_remediations.add(code)
            connection.execute(
                """
                INSERT INTO remediations
                  (code, title, summary, control_code, assessment_id, severity, owner, due_date, status, created_on)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    title,
                    summary,
                    control_code,
                    assessment_id,
                    severity,
                    owner,
                    due_date,
                    status,
                    created_on,
                ),
            )

            previous_status: str | None = None
            for entry in history:
                if not isinstance(entry, dict):
                    raise ValueError(f"{code} history entry must be an object")
                from_status = entry.get("fromStatus")
                to_status = str(entry["toStatus"])
                changed_by = str(entry["changedBy"]).strip()
                changed_on = require_iso_date(str(entry["changedOn"]), f"{code} history date")
                note = str(entry.get("note", "")).strip()
                if from_status is not None:
                    from_status = str(from_status)
                    if from_status not in REMEDIATION_STATUSES:
                        raise ValueError(f"{code} history has unknown fromStatus")
                if to_status not in REMEDIATION_STATUSES:
                    raise ValueError(f"{code} history has unknown toStatus")
                if changed_by == "":
                    raise ValueError(f"{code} history needs changedBy")
                if from_status != previous_status:
                    raise ValueError(f"{code} history fromStatus does not follow prior status")
                connection.execute(
                    """
                    INSERT INTO remediation_status_history
                      (remediation_code, from_status, to_status, changed_on, changed_by, note)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (code, from_status, to_status, changed_on, changed_by, note),
                )
                previous_status = to_status
                history_count += 1
            if previous_status != status:
                raise ValueError(f"{code} final history status does not match current status")

        connection.commit()
        counts = connection.execute(
            """
            SELECT
              (SELECT COUNT(*) FROM csf_functions),
              (SELECT COUNT(*) FROM csf_categories),
              (SELECT COUNT(*) FROM csf_subcategories),
              (SELECT COUNT(*) FROM cis_controls),
              (SELECT COUNT(*) FROM cis_safeguards),
              (SELECT COUNT(*) FROM controls),
              (SELECT COUNT(*) FROM control_mappings),
              (SELECT COUNT(*) FROM assessments),
              (SELECT COUNT(*) FROM evidence),
              (SELECT COUNT(*) FROM questionnaire_questions),
              (SELECT COUNT(*) FROM vendors),
              (SELECT COUNT(*) FROM vendor_reviews),
              (SELECT COUNT(*) FROM vendor_review_answers),
              (SELECT COUNT(*) FROM due_diligence_notes),
              (SELECT COUNT(*) FROM remediations),
              (SELECT COUNT(*) FROM remediation_status_history)
            """
        ).fetchone()
    finally:
        connection.close()

    expected = (
        6,
        22,
        106,
        18,
        153,
        len(library),
        mapping_count,
        len(assessments),
        len(evidence_rows),
        len(questions),
        len(vendors),
        len(reviews),
        answer_count,
        len(notes),
        len(remediations),
        history_count,
    )
    if counts != expected:
        raise SystemExit(f"unexpected row counts: {counts} expected {expected}")

    print(f"Seeded NIST CSF 2.0: {counts[0]} functions, {counts[1]} categories, {counts[2]} subcategories")
    print(f"Seeded CIS Controls v8: {counts[3]} controls, {counts[4]} safeguards")
    print(f"Seeded control library: {counts[5]} controls, {counts[6]} mappings")
    print(f"Seeded assessments: {counts[7]}")
    print(f"Seeded evidence: {counts[8]}")
    print(f"Seeded vendor questionnaire: {counts[9]} questions")
    print(f"Seeded vendors: {counts[10]} vendors, {counts[11]} reviews, {counts[13]} notes")
    print(f"Seeded remediations: {counts[14]} items, {counts[15]} status history rows")
    print(f"Database: {DB_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    seed()
