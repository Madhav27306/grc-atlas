# GRC Atlas

GRC Atlas is a local workspace for cybersecurity governance, risk, and compliance. Phase 1 covers the scaffold, framework catalogs, and control library. Phase 2 adds assessments, evidence, stale-control flags, and an audit CSV export. Phase 3 adds vendor records, a weighted security questionnaire with risk tiers, due-diligence notes, and renewal tracking.

The catalog is a local SQLite file. Nothing in this app calls a network service at runtime.

## Setup

Requires Node.js 22.13 or newer (`node:sqlite` ships with that runtime) and Python 3.

```bash
npm install
npm run db:seed
npm run dev
```

`npm run dev` prints a local URL, usually http://localhost:5173/. The seed script deletes `data/grc-atlas.sqlite` and rebuilds it. That file stays on this machine and is not committed.

```bash
npm test
npm run build
```

## What you can do

| Page | What it does |
| --- | --- |
| Controls | Lists the library by NIST CSF 2.0 function or by CIS Controls v8 control. Each row shows the owner, status, review date, CSF-to-CIS mappings, assessment/evidence counts, and a stale flag when the review date has passed. |
| Control detail | Shows one library control, its mappings, assessment CRUD (result, assessor, date), and evidence CRUD (file/link reference, type, collection date). |
| Vendors | Lists third parties with renewal dates, overdue flags, latest weighted score, and low/medium/high risk tier. |
| Vendor detail | Runs the security questionnaire, stores due-diligence notes, and tracks renewal status for one vendor. |
| Catalog | Browses the loaded CSF 2.0 core and CIS Controls v8 short titles. |
| Audit CSV | Downloads control status plus an evidence index from `/api/export/audit.csv`. |

## Catalogs

Python seed scripts load structured short records, not the full publications.

| Script | What it loads |
| --- | --- |
| `scripts/load_nist_csf.py` | NIST CSF 2.0 functions, categories, and subcategory outcomes from `scripts/sources/nist_csf_2_0_core.txt`, taken from NIST CSWP 29 Appendix A. Category summaries are condensations. Implementation examples and informative references are omitted. |
| `scripts/load_cis_v8.py` | CIS Controls v8 control and safeguard short titles from `scripts/sources/cis_controls_v8_titles.txt`. Published description paragraphs are not stored. Each item gets an original one-line Atlas summary. |
| `scripts/seed_frameworks.py` | Writes SQLite from those catalogs, `scripts/sources/control_library.json`, `scripts/sources/phase2_records.json`, and `scripts/sources/vendors.json`. |

The library mappings are an Atlas crosswalk for the included controls. They are not a complete official CIS-to-CSF reference set.

## Architecture

The browser and the API share one process during development. Vite serves the React app and mounts the catalog API as Connect middleware.

```
React pages
  shared/models.ts     control, vendor, mapping, and catalog types
  src/api              typed fetch clients
        │
        ▼
server/grcApi.ts       HTTP routes under /api
server/api.ts          control library SQL and typed responses
server/vendors.ts      vendor risk SQL and scoring
        │
        ▼
data/grc-atlas.sqlite  CSF core, CIS titles, controls, vendors
```

| Route | Response |
| --- | --- |
| `GET /api/controls?framework=csf\|cis` | Library controls, owners, status, review dates, stale flags, mapping/assessment/evidence counts |
| `GET /api/controls/:code` | One library control with mappings, assessments, and evidence |
| `POST /api/controls/:code/assessments` | Create an assessment (`result`, `assessor`, `assessedOn`) |
| `PUT /api/assessments/:id` | Update an assessment |
| `DELETE /api/assessments/:id` | Delete an assessment |
| `POST /api/controls/:code/evidence` | Create evidence (`label`, `type`, `reference`, `collectedOn`) |
| `PUT /api/evidence/:id` | Update evidence |
| `DELETE /api/evidence/:id` | Delete evidence |
| `GET /api/export/audit.csv` | Audit CSV of control status and evidence index |
| `GET /api/vendors` | Vendor summaries with renewal and latest tier |
| `POST /api/vendors` | Create a vendor |
| `GET /api/vendors/:code` | Vendor detail with reviews, notes, and questionnaire |
| `PUT /api/vendors/:code` | Update a vendor |
| `GET /api/questionnaire` | Weighted security questionnaire questions |
| `POST /api/vendors/:code/reviews` | Create a scored questionnaire review |
| `PUT /api/reviews/:id` | Update a review and recompute score/tier |
| `DELETE /api/reviews/:id` | Delete a review |
| `POST /api/vendors/:code/notes` | Create a due-diligence note |
| `PUT /api/notes/:id` | Update a note |
| `DELETE /api/notes/:id` | Delete a note |
| `GET /api/catalog/csf` | CSF 2.0 functions, categories, and subcategories |
| `GET /api/catalog/cis` | CIS Controls v8 controls and safeguards |

Library status is `not_started`, `in_progress`, `implemented`, or `needs_review`. Assessment results are `pass`, `fail`, `partial`, or `not_tested`. Evidence types are `file` or `link`. A control is stale when `review_due` is before today.

Vendor questionnaire ratings are integers 0–5. The weighted score is `100 × Σ((rating/5) × weight) / Σ(weight)`. Risk tiers are `low` (≥80), `medium` (≥50), and `high` (below 50). A vendor renewal is overdue when `renewal_due` is before today.
