-- GRC Atlas phase 1–5. Local SQLite catalog, control library, assessments, evidence, vendor risk,
-- remediations, and AI policy drafts (draft-only until a human approves).
-- NIST rows hold public-domain CSF 2.0 identifiers and short outcomes.
-- CIS rows hold short titles plus original Atlas summaries, not the publication's descriptions.

PRAGMA foreign_keys = ON;

CREATE TABLE csf_functions (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE csf_categories (
  code TEXT PRIMARY KEY,
  function_code TEXT NOT NULL REFERENCES csf_functions (code),
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE csf_subcategories (
  code TEXT PRIMARY KEY,
  category_code TEXT NOT NULL REFERENCES csf_categories (code),
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE cis_controls (
  number INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL
);

CREATE TABLE cis_safeguards (
  code TEXT PRIMARY KEY,
  control_number INTEGER NOT NULL REFERENCES cis_controls (number),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE controls (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  owner TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('not_started', 'in_progress', 'implemented', 'needs_review')),
  review_due TEXT NOT NULL CHECK (review_due GLOB '????-??-??')
);

CREATE TABLE control_mappings (
  id INTEGER PRIMARY KEY,
  control_code TEXT NOT NULL REFERENCES controls (code),
  csf_subcategory_code TEXT NOT NULL REFERENCES csf_subcategories (code),
  cis_safeguard_code TEXT NOT NULL REFERENCES cis_safeguards (code),
  note TEXT NOT NULL,
  UNIQUE (control_code, csf_subcategory_code, cis_safeguard_code)
);

CREATE TABLE assessments (
  id INTEGER PRIMARY KEY,
  control_code TEXT NOT NULL REFERENCES controls (code) ON DELETE CASCADE,
  result TEXT NOT NULL CHECK (result IN ('pass', 'fail', 'partial', 'not_tested')),
  assessor TEXT NOT NULL,
  assessed_on TEXT NOT NULL CHECK (assessed_on GLOB '????-??-??')
);

CREATE INDEX assessments_control_code_idx ON assessments (control_code);

CREATE TABLE evidence (
  id INTEGER PRIMARY KEY,
  control_code TEXT NOT NULL REFERENCES controls (code) ON DELETE CASCADE,
  label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('file', 'link')),
  reference TEXT NOT NULL,
  collected_on TEXT NOT NULL CHECK (collected_on GLOB '????-??-??')
);

CREATE INDEX evidence_control_code_idx ON evidence (control_code);

CREATE TABLE vendors (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  service TEXT NOT NULL,
  owner TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'under_review', 'exiting', 'inactive')),
  renewal_due TEXT NOT NULL CHECK (renewal_due GLOB '????-??-??'),
  website TEXT NOT NULL DEFAULT ''
);

CREATE TABLE questionnaire_questions (
  code TEXT PRIMARY KEY,
  prompt TEXT NOT NULL,
  category TEXT NOT NULL,
  weight REAL NOT NULL CHECK (weight > 0),
  sort_order INTEGER NOT NULL
);

CREATE TABLE vendor_reviews (
  id INTEGER PRIMARY KEY,
  vendor_code TEXT NOT NULL REFERENCES vendors (code) ON DELETE CASCADE,
  reviewer TEXT NOT NULL,
  reviewed_on TEXT NOT NULL CHECK (reviewed_on GLOB '????-??-??'),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 100),
  tier TEXT NOT NULL CHECK (tier IN ('low', 'medium', 'high')),
  summary TEXT NOT NULL DEFAULT ''
);

CREATE INDEX vendor_reviews_vendor_code_idx ON vendor_reviews (vendor_code);

CREATE TABLE vendor_review_answers (
  id INTEGER PRIMARY KEY,
  review_id INTEGER NOT NULL REFERENCES vendor_reviews (id) ON DELETE CASCADE,
  question_code TEXT NOT NULL REFERENCES questionnaire_questions (code),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 0 AND 5),
  UNIQUE (review_id, question_code)
);

CREATE TABLE due_diligence_notes (
  id INTEGER PRIMARY KEY,
  vendor_code TEXT NOT NULL REFERENCES vendors (code) ON DELETE CASCADE,
  author TEXT NOT NULL,
  noted_on TEXT NOT NULL CHECK (noted_on GLOB '????-??-??'),
  body TEXT NOT NULL
);

CREATE INDEX due_diligence_notes_vendor_code_idx ON due_diligence_notes (vendor_code);

CREATE TABLE remediations (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  control_code TEXT NOT NULL REFERENCES controls (code),
  assessment_id INTEGER REFERENCES assessments (id) ON DELETE SET NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  owner TEXT NOT NULL,
  due_date TEXT NOT NULL CHECK (due_date GLOB '????-??-??'),
  status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'blocked', 'resolved', 'accepted')),
  created_on TEXT NOT NULL CHECK (created_on GLOB '????-??-??')
);

CREATE INDEX remediations_control_code_idx ON remediations (control_code);
CREATE INDEX remediations_status_idx ON remediations (status);
CREATE INDEX remediations_due_date_idx ON remediations (due_date);

CREATE TABLE remediation_status_history (
  id INTEGER PRIMARY KEY,
  remediation_code TEXT NOT NULL REFERENCES remediations (code) ON DELETE CASCADE,
  from_status TEXT CHECK (from_status IS NULL OR from_status IN ('open', 'in_progress', 'blocked', 'resolved', 'accepted')),
  to_status TEXT NOT NULL CHECK (to_status IN ('open', 'in_progress', 'blocked', 'resolved', 'accepted')),
  changed_on TEXT NOT NULL CHECK (changed_on GLOB '????-??-??'),
  changed_by TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX remediation_status_history_code_idx ON remediation_status_history (remediation_code);

CREATE TABLE policies (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  topic TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'rejected')),
  source TEXT NOT NULL CHECK (source IN ('gemini', 'local_fallback')),
  model TEXT NOT NULL DEFAULT '',
  created_on TEXT NOT NULL CHECK (created_on GLOB '????-??-??'),
  created_by TEXT NOT NULL,
  reviewed_on TEXT CHECK (reviewed_on IS NULL OR reviewed_on GLOB '????-??-??'),
  reviewed_by TEXT,
  review_note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE policy_controls (
  policy_id INTEGER NOT NULL REFERENCES policies (id) ON DELETE CASCADE,
  control_code TEXT NOT NULL REFERENCES controls (code),
  PRIMARY KEY (policy_id, control_code)
);
