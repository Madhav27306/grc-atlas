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


def load_library(path: Path) -> list[dict[str, object]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    controls = payload.get("controls")
    if not isinstance(controls, list) or len(controls) == 0:
        raise ValueError("control library is empty")
    return controls


def seed() -> None:
    nist = load_nist_csf(SOURCE / "nist_csf_2_0_core.txt")
    cis = load_cis_v8(SOURCE / "cis_controls_v8_titles.txt")
    library = load_library(SOURCE / "control_library.json")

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
            review_due = str(control["reviewDue"])
            mappings = control["mappings"]
            if code in seen_controls:
                raise ValueError(f"duplicate control {code}")
            if status not in STATUSES:
                raise ValueError(f"{code} has unknown status {status}")
            if len(review_due) != 10 or review_due[4] != "-" or review_due[7] != "-":
                raise ValueError(f"{code} has a review date that is not YYYY-MM-DD")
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
              (SELECT COUNT(*) FROM control_mappings)
            """
        ).fetchone()
    finally:
        connection.close()

    if counts != (6, 22, 106, 18, 153, len(library), mapping_count):
        raise SystemExit(f"unexpected row counts: {counts}")

    print(f"Seeded NIST CSF 2.0: {counts[0]} functions, {counts[1]} categories, {counts[2]} subcategories")
    print(f"Seeded CIS Controls v8: {counts[3]} controls, {counts[4]} safeguards")
    print(f"Seeded control library: {counts[5]} controls, {counts[6]} mappings")
    print(f"Database: {DB_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    seed()
