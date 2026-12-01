-- TJ Universal Video Intelligence AI — video intelligence + content packages
-- Apply with: wrangler d1 migrations apply tj_universal_video --remote

CREATE TABLE IF NOT EXISTS video_jobs (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  title TEXT NOT NULL,
  platform TEXT,
  duration REAL,
  analysed_seconds REAL NOT NULL DEFAULT 0,
  coverage_percent INTEGER NOT NULL DEFAULT 0,
  coverage_method TEXT,
  transcript_id TEXT,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('queued', 'processing', 'complete', 'failed')),
  error TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_video_jobs_created ON video_jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_jobs_status ON video_jobs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS content_packages (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  provider TEXT,
  original_score INTEGER,
  improved_score INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_content_packages_created ON content_packages (created_at DESC);
