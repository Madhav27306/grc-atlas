# Notes

Trade-offs in this repo, written against the code that is here.

## Local catalog

The runtime database is `data/grc-atlas.sqlite`, rebuilt by `npm run db:seed`. Framework text in `scripts/sources/` is summarized short titles from public NIST CSF 2.0 and CIS Controls v8 publications, not a wholesale copy of either standard. Control ownership, assessment history, vendors, remediations, and policy drafts all live in that one file so the demo stays offline after seed.

Vitest runs with `fileParallelism: false` because every suite shares that SQLite path. Parallel files contended on the same writer during Phase 3 and produced intermittent lock failures.

## Stack shape

The API is Vite middleware over `node:sqlite`, the same pattern as the small-business finance dashboard this project follows: typed models in `shared/models.ts`, REST handlers under `server/`, thin React clients under `src/api/`. There is no separate backend process in development. Node 22.13+ is required because `node:sqlite` is used directly instead of a native binding.

## Vendor scoring

Questionnaire answers are weighted, then mapped into low / medium / high tiers. Unreviewed vendors stay in their own bucket on the dashboard so a blank form does not look like a low-risk score. Diligence notes are append-only history on the vendor record.

## Remediations

Every status change appends a row to `remediation_status_history`. Overdue is computed at read time: due date before today and status still open, in progress, or blocked. Resolved and accepted items are never overdue, even if the due date is in the past. The dashboard counts those open and overdue totals next to control status and vendor tiers.

## Policy drafting

`POST /api/policies/draft` always inserts `status = 'draft'`. Passing any other status in the body returns 400. The review route is the only path that can set `approved` or `rejected`, and it requires a non-empty `reviewedBy`. That is the human-approval guardrail: model output cannot publish itself.

When `GEMINI_API_KEY` is empty, or `GRC_POLICY_PROVIDER=local`, or the Gemini call fails, `draftPolicyLocally` writes a deterministic Markdown template grounded in the linked control codes. Tests force the local provider so the suite does not depend on a network key. A Gemini draft still lands as a draft and still needs the same review endpoint.

## What this is not

This is a local portfolio workspace, not a production GRC platform. There is no multi-tenant auth, no hosted database, and no claim that the seeded mappings replace a formal control assessment. Phase 5 is the end of this pipeline.
