# GRC Atlas

GRC Atlas is a local workspace for cybersecurity governance, risk, and compliance. Phase 1 covers the scaffold, framework catalogs, and control library. Phase 2 adds assessments, evidence, stale-control flags, and an audit CSV export.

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
| Catalog | Browses the loaded CSF 2.0 core and CIS Controls v8 short titles. |
| Audit CSV | Downloads control status plus an evidence index from `/api/export/audit.csv`. |

## Catalogs

Python seed scripts load structured short records, not the full publications.

| Script | What it loads |
| --- | --- |
| `scripts/load_nist_csf.py` | NIST CSF 2.0 functions, categories, and subcategory outcomes from `scripts/sources/nist_csf_2_0_core.txt`, taken from NIST CSWP 29 Appendix A. Category summaries are condensations. Implementation examples and informative references are omitted. |
| `scripts/load_cis_v8.py` | CIS Controls v8 control and safeguard short titles from `scripts/sources/cis_controls_v8_titles.txt`. Published description paragraphs are not stored. Each item gets an original one-line Atlas summary. |
| `scripts/seed_frameworks.py` | Writes SQLite from those catalogs, `scripts/sources/control_library.json`, and `scripts/sources/phase2_records.json`. |

The library mappings are an Atlas crosswalk for the included controls. They are not a complete official CIS-to-CSF reference set.

## Architecture

The browser and the API share one process during development. Vite serves the React app and mounts the catalog API as Connect middleware.

```
React pages
  shared/models.ts     control, mapping, and catalog types
  src/api              typed fetch clients
        │
        ▼
server/grcApi.ts       HTTP routes under /api
server/api.ts          SQL and typed responses
        │
        ▼
data/grc-atlas.sqlite  CSF core, CIS titles, controls, mappings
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
| `GET /api/catalog/csf` | CSF 2.0 functions, categories, and subcategories |
| `GET /api/catalog/cis` | CIS Controls v8 controls and safeguards |

Library status is `not_started`, `in_progress`, `implemented`, or `needs_review`. Assessment results are `pass`, `fail`, `partial`, or `not_tested`. Evidence types are `file` or `link`. A control is stale when `review_due` is before today.
