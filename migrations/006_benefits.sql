-- What a project is worth. NULL means "not estimated yet", which is different from 0.
ALTER TABLE projects
  ADD COLUMN benefits   text NOT NULL DEFAULT '',
  ADD COLUMN revenue    numeric(12, 2) CHECK (revenue >= 0),
  ADD COLUMN savings    numeric(12, 2) CHECK (savings >= 0),
  ADD COLUMN complexity text NOT NULL DEFAULT 'medium' CHECK (complexity IN ('low', 'medium', 'high')),
  -- 'auto' goes by the build hours.
  ADD COLUMN quick_win  text NOT NULL DEFAULT 'auto' CHECK (quick_win IN ('auto', 'yes', 'no'));
