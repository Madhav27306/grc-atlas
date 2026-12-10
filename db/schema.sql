-- GRC Atlas phase 1. Local SQLite catalog and control library.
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
