# GRC Atlas

Local cybersecurity governance, risk, and compliance workspace. One SQLite catalog backs a typed Node API and a React UI for controls, assessments, vendors, remediations, and AI-assisted policy drafts that stay draft-only until a human approves them.

Design notes and trade-offs are in [NOTES.md](NOTES.md).

| Phase | What it adds |
| --- | --- |
| 1 | Scaffold, NIST CSF 2.0 / CIS Controls v8 catalogs, control library with cross-framework mappings |
| 2 | Assessments, evidence records, stale-control flags, audit CSV export |
| 3 | Vendor risk: questionnaire scoring, tiers, diligence notes, renewals |
| 4 | Remediation tracker with status history, overdue flags, overview dashboard |
| 5 | Gemini-backed policy drafting with local fallback and human-approval guardrail |

## Setup

Requires Node.js 22.13+ (`node:sqlite`) and Python 3.

```bash
npm install
cp .env.example .env   # optional; leave GEMINI_API_KEY empty for local drafts
npm run db:seed
npm run dev
```

`npm run dev` serves the UI (usually http://localhost:5173/). The seed script rebuilds `data/grc-atlas.sqlite` on this machine; that file is not committed.

```bash
npm test
npm run build
```

## What you can do

| Page | What it does |
| --- | --- |
| Dashboard | Counts controls by status, open/overdue remediations, vendors by tier, and stale controls. |
| Controls | Lists the library by NIST CSF 2.0 function or CIS Controls v8 control, with mappings and stale flags. |
| Control detail | Shows mappings plus assessment and evidence CRUD. |
| Remediations | Tracks findings with severity, owner, due date, overdue flags, and full status history. |
| Vendors | Lists third parties with renewal dates and low/medium/high risk tiers. |
| Vendor detail | Runs the security questionnaire and stores diligence notes. |
| Policies | Drafts a policy from a topic, audience, and linked controls; human review approves or rejects. |
| Catalog | Browses the loaded CSF 2.0 core and CIS Controls v8 short titles. |
| Audit CSV | Downloads control status plus an evidence index from `/api/export/audit.csv`. |

## Policy assistant

`POST /api/policies/draft` always inserts `status = draft`. Callers cannot pass an approved status through the AI path. Approval and rejection happen only through `POST /api/policies/:id/review` with a human `reviewedBy`.

Drafting uses Gemini when `GEMINI_API_KEY` is set and `GRC_POLICY_PROVIDER` is `auto`. Otherwise (or when Gemini fails) the deterministic local template in `server/policy.ts` writes the body. Tests force `GRC_POLICY_PROVIDER=local` so the suite stays offline.

| Route | Response |
| --- | --- |
| `GET /api/policies` | Policy list with draft/approved/rejected stats |
| `POST /api/policies/draft` | Create a draft (Gemini or local fallback) |
| `GET /api/policies/:id` | One policy with linked controls |
| `POST /api/policies/:id/review` | Human approve or reject |
| `DELETE /api/policies/:id` | Delete a policy |

## Catalogs

| Script | What it loads |
| --- | --- |
| `scripts/load_nist_csf.py` | NIST CSF 2.0 functions, categories, and subcategory outcomes from `scripts/sources/nist_csf_2_0_core.txt`. |
| `scripts/load_cis_v8.py` | CIS Controls v8 control and safeguard short titles from `scripts/sources/cis_controls_v8_titles.txt`. |
| `scripts/seed_frameworks.py` | Writes SQLite from those catalogs plus `control_library.json`, `phase2_records.json`, `vendors.json`, `remediations.json`, and `policies.json`. |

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
server/policy.ts         Gemini / local draft + human review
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
