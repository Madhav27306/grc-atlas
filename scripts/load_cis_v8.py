"""Load CIS Controls v8 as short titles plus original summaries.

The source file keeps the public short titles that identify each control and
safeguard. Description paragraphs from the CIS publication are not stored.
Summaries below are written for this catalog.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


CONTROL_SUMMARIES: dict[int, str] = {
    1: "Know which devices the organization uses, and deal with the ones that were never approved.",
    2: "Know which software is present, and keep unsupported or unapproved software from running.",
    3: "Know what data matters, and protect it in line with that sensitivity.",
    4: "Apply a known-good configuration to devices and software, and keep it maintained.",
    5: "Track accounts and close the ones that should no longer be active.",
    6: "Grant and remove access on purpose, and demand stronger proof for sensitive entry.",
    7: "Find vulnerabilities on a schedule and fix them on a set timeline.",
    8: "Collect logs that can explain what happened, and keep them long enough to be useful.",
    9: "Reduce the ways email and the browser can be used to get in.",
    10: "Stop malicious software from running and from spreading on removable media.",
    11: "Keep backups that can actually be restored, and prove that with a test.",
    12: "Design and manage the network so access and administration are deliberate.",
    13: "Watch network activity and be able to alert on or block what does not belong.",
    14: "Teach people the risks that show up in the work they actually do.",
    15: "Know which suppliers matter, and hold them to security expectations.",
    16: "Build software with security checks inside the development process.",
    17: "Have a named, practiced way to handle a security incident.",
    18: "Test defenses with planned exercises, and fix what those exercises find.",
}


@dataclass(frozen=True)
class CisControl:
    number: int
    title: str
    summary: str


@dataclass(frozen=True)
class CisSafeguard:
    code: str
    control_number: int
    title: str
    summary: str
    sort_order: int


@dataclass(frozen=True)
class CisCatalog:
    controls: tuple[CisControl, ...]
    safeguards: tuple[CisSafeguard, ...]


def summarize_safeguard(title: str) -> str:
    """One original line. This is not the safeguard's published description."""
    return f"Atlas summary: keep “{title}” as a named practice with an owner and evidence."


def load_cis_v8(path: Path) -> CisCatalog:
    controls: list[CisControl] = []
    safeguards: list[CisSafeguard] = []
    control_numbers: set[int] = set()

    for line_number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if line == "" or line.startswith("#"):
            continue
        parts = line.split("\t")
        kind = parts[0]
        if kind == "CONTROL" and len(parts) == 3:
            number = int(parts[1])
            title = parts[2]
            if number not in CONTROL_SUMMARIES:
                raise ValueError(f"{path}:{line_number}: no original summary for control {number}")
            if number in control_numbers:
                raise ValueError(f"{path}:{line_number}: duplicate control {number}")
            control_numbers.add(number)
            controls.append(CisControl(number, title, CONTROL_SUMMARIES[number]))
        elif kind == "SAFEGUARD" and len(parts) == 4:
            code, control_number_text, title = parts[1], parts[2], parts[3]
            control_number = int(control_number_text)
            if control_number not in control_numbers:
                raise ValueError(f"{path}:{line_number}: unknown control {control_number}")
            if not code.startswith(f"{control_number}."):
                raise ValueError(f"{path}:{line_number}: {code} is not under control {control_number}")
            if len(title) > 130 or ". " in title:
                raise ValueError(f"{path}:{line_number}: safeguard title looks like a description paragraph")
            safeguards.append(
                CisSafeguard(code, control_number, title, summarize_safeguard(title), len(safeguards) + 1)
            )
        else:
            raise ValueError(f"{path}:{line_number}: unrecognized catalog row")

    if len(controls) != 18 or len(safeguards) != 153:
        raise ValueError(
            "CIS Controls v8 should load 18 controls and 153 safeguards; "
            f"got {len(controls)}, {len(safeguards)}"
        )
    return CisCatalog(tuple(controls), tuple(safeguards))
