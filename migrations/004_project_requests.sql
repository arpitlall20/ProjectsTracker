-- Set only on projects sent in through the request form. reviewed_at is NULL until someone has looked at the request.
ALTER TABLE projects
  ADD COLUMN requested_by integer REFERENCES users,
  ADD COLUMN reviewed_at  timestamptz;
