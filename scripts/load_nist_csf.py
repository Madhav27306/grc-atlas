"""Load the NIST CSF 2.0 core as structured short records.

The source file is a tab-separated extract of NIST CSWP 29 Appendix A: function
names, category names, and each subcategory's one-sentence outcome. Category
summaries in that file are original condensations. Implementation examples and
informative references are not loaded.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CsfFunction:
    code: str
    name: str
    summary: str
    sort_order: int


@dataclass(frozen=True)
class CsfCategory:
    code: str
    function_code: str
    name: str
    summary: str
    sort_order: int


@dataclass(frozen=True)
class CsfSubcategory:
    code: str
    category_code: str
    title: str
    sort_order: int


@dataclass(frozen=True)
class NistCatalog:
    functions: tuple[CsfFunction, ...]
    categories: tuple[CsfCategory, ...]
    subcategories: tuple[CsfSubcategory, ...]


def load_nist_csf(path: Path) -> NistCatalog:
    functions: list[CsfFunction] = []
    categories: list[CsfCategory] = []
    subcategories: list[CsfSubcategory] = []
    function_codes: set[str] = set()
    category_codes: set[str] = set()

    for line_number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if line == "" or line.startswith("#"):
            continue
        parts = line.split("\t")
        kind = parts[0]
        if kind == "FUNCTION" and len(parts) == 4:
            code, name, summary = parts[1], parts[2], parts[3]
            if code in function_codes:
                raise ValueError(f"{path}:{line_number}: duplicate function {code}")
            function_codes.add(code)
            functions.append(CsfFunction(code, name, summary, len(functions) + 1))
        elif kind == "CATEGORY" and len(parts) == 5:
            code, function_code, name, summary = parts[1], parts[2], parts[3], parts[4]
            if function_code not in function_codes:
                raise ValueError(f"{path}:{line_number}: unknown function {function_code}")
            if code in category_codes:
                raise ValueError(f"{path}:{line_number}: duplicate category {code}")
            category_codes.add(code)
            categories.append(CsfCategory(code, function_code, name, summary, len(categories) + 1))
        elif kind == "SUBCATEGORY" and len(parts) == 4:
            code, category_code, title = parts[1], parts[2], parts[3]
            if category_code not in category_codes:
                raise ValueError(f"{path}:{line_number}: unknown category {category_code}")
            if not code.startswith(category_code + "-"):
                raise ValueError(f"{path}:{line_number}: {code} is not in {category_code}")
            subcategories.append(CsfSubcategory(code, category_code, title, len(subcategories) + 1))
        else:
            raise ValueError(f"{path}:{line_number}: unrecognized catalog row")

    if len(functions) != 6 or len(categories) != 22 or len(subcategories) != 106:
        raise ValueError(
            "NIST CSF 2.0 core should load 6 functions, 22 categories, and 106 subcategories; "
            f"got {len(functions)}, {len(categories)}, {len(subcategories)}"
        )
    return NistCatalog(tuple(functions), tuple(categories), tuple(subcategories))
