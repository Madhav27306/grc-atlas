# GRC Atlas

GRC Atlas is a local workspace for cybersecurity governance, risk, and compliance.

- Phase 1: scaffold, framework catalogs, and control library
- Phase 2: assessments, evidence, stale-control flags, and audit CSV export
- Phase 3: vendor records, weighted questionnaire scoring/tiering, diligence notes, renewals
- Phase 4: remediation tracker with status history, overdue highlighting, and an overview dashboard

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
| Dashboard | Counts controls by status, open/overdue remediations, vendors by tier, and stale controls. |
| Controls | Lists the library by NIST CSF 2.0 function or by CIS Controls v8 control, with mappings and stale flags. |
| Control detail | Shows mappings plus assessment and evidence CRUD. |
| Remediations | Tracks assessment findings as remediation items with severity, owner, due date, overdue flags, and full status history. |
| Vendors | Lists third parties with renewal dates and low/medium/high risk tiers. |
| Vendor detail | Runs the security questionnaire and stores diligence notes. |
| Catalog | Browses the loaded CSF 2.0 core and CIS Controls v8 short titles. |
| Audit CSV | Downloads control status plus an evidence index from `/api/export/audit.csv`. |

## Catalogs

| Script | What it loads |
| --- | --- |
| `scripts/load_nist_csf.py` | NIST CSF 2.0 functions, categories, and subcategory outcomes from `scripts/sources/nist_csf_2_0_core.txt`. |
| `scripts/load_cis_v8.py` | CIS Controls v8 control and safeguard short titles from `scripts/sources/cis_controls_v8_titles.txt`. |
| `scripts/seed_frameworks.py` | Writes SQLite from those catalogs plus `control_library.json`, `phase2_records.json`, `vendors.json`, and `remediations.json`. |

## Architecture

```
React pages
  shared/models.ts
  src/api
        │
        ▼
server/grcApi.ts
server/api.ts            controls, assessments, evidence
server/vendors.ts        vendor risk
server/remediations.ts   remediations + dashboard
        │
        ▼
data/grc-atlas.sqlite
```

### Remediation and dashboard routes

| Route | Response |
| --- | --- |
| `GET /api/dashboard` | Controls by status, stale controls, open/overdue remediations, vendors by tier |
| `GET /api/remediations` | Remediation list with overdue flags and stats |
| `GET /api/remediations/:code` | One remediation with full status history |
| `POST /api/remediations` | Create a remediation (writes the first history row) |
| `PUT /api/remediations/:code` | Update fields; appends history when status changes |
| `POST /api/remediations/:code/status` | Explicit status change with actor, date, and note |
| `DELETE /api/remediations/:code` | Delete a remediation and its history |

Remediation statuses are `open`, `in_progress`, `blocked`, `resolved`, and `accepted`. Severities are `critical`, `high`, `medium`, and `low`. An item is overdue when its due date is before today and its status is still open, in progress, or blocked. Every status change is stored in `remediation_status_history`.
