CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  name          text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  password_hash text,
  active        boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- One-time links, used both to join and to reset a password.
CREATE TABLE invites (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE departments (
  id   integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL
);
CREATE UNIQUE INDEX departments_name ON departments (lower(name));

CREATE TABLE projects (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name               text NOT NULL,
  summary            text NOT NULL DEFAULT '',
  stage              text NOT NULL DEFAULT 'idea'
                     CHECK (stage IN ('idea', 'planned', 'current', 'live', 'on_hold', 'retired')),
  health             text NOT NULL DEFAULT 'on_track'
                     CHECK (health IN ('on_track', 'at_risk', 'off_track')),
  priority           text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  department_id      integer REFERENCES departments,
  owner              text NOT NULL DEFAULT '',
  start_date         date,
  target_date        date,
  -- NULL means "not estimated yet", which is different from 0.
  build_hours        numeric(9, 2) CHECK (build_hours >= 0),
  maintenance_hours  numeric(9, 2) CHECK (maintenance_hours >= 0),
  maintenance_period text NOT NULL DEFAULT 'year' CHECK (maintenance_period IN ('year', 'month')),
  hours_saved        numeric(9, 2) CHECK (hours_saved >= 0),
  link               text NOT NULL DEFAULT '',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX projects_name ON projects (lower(name));

CREATE TABLE milestones (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects ON DELETE CASCADE,
  title      text NOT NULL,
  due_date   date,
  done_at    timestamptz
);
CREATE INDEX milestones_project ON milestones (project_id);

-- health is set on status updates and NULL on comments.
CREATE TABLE updates (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users,
  body       text NOT NULL,
  health     text CHECK (health IN ('on_track', 'at_risk', 'off_track')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX updates_project ON updates (project_id, created_at DESC);

CREATE TABLE activity (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users,
  action     text NOT NULL,
  detail     jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_project ON activity (project_id, created_at DESC);

-- 38 hours x 52 weeks = 1,976 hours.
CREATE TABLE settings (
  id             boolean PRIMARY KEY DEFAULT true CHECK (id),
  capacity_hours numeric(9, 2) NOT NULL DEFAULT 1976 CHECK (capacity_hours > 0)
);
INSERT INTO settings DEFAULT VALUES;
