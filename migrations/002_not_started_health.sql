-- "Not started" is the health of projects with no work to judge yet, which is where ideas begin.
ALTER TABLE projects DROP CONSTRAINT projects_health_check;
ALTER TABLE projects ADD CONSTRAINT projects_health_check
  CHECK (health IN ('not_started', 'on_track', 'at_risk', 'off_track'));
ALTER TABLE projects ALTER COLUMN health SET DEFAULT 'not_started';

ALTER TABLE updates DROP CONSTRAINT updates_health_check;
ALTER TABLE updates ADD CONSTRAINT updates_health_check
  CHECK (health IN ('not_started', 'on_track', 'at_risk', 'off_track'));

-- Ideas were "On track" only because that was the default. Reported risks are kept.
UPDATE projects SET health = 'not_started' WHERE stage = 'idea' AND health = 'on_track';
