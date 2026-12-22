-- Requests from people without an account have a name and email in place of requested_by.
ALTER TABLE projects
  ADD COLUMN requester_name  text,
  ADD COLUMN requester_email text;

-- NULL when a request was sent by someone without an account.
ALTER TABLE activity ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE settings ADD COLUMN public_requests boolean NOT NULL DEFAULT true;
