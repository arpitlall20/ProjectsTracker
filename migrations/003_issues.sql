-- project_id is NULL for issues that are not about one project.
CREATE TABLE issues (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id  integer REFERENCES projects ON DELETE CASCADE,
  user_id     integer NOT NULL REFERENCES users,
  type        text NOT NULL CHECK (type IN ('access', 'communication', 'technical', 'data', 'other')),
  title       text NOT NULL,
  details     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- Both are NULL while the issue is open.
  resolved_at timestamptz,
  resolved_by integer REFERENCES users,
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL))
);
CREATE INDEX issues_project ON issues (project_id);
