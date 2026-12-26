-- One row per browser that receives reminders
CREATE TABLE IF NOT EXISTS devices (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  zone TEXT NOT NULL,
  sent_day INTEGER NOT NULL DEFAULT 0 -- last local day already dealt with, in days since 1970
);
CREATE INDEX IF NOT EXISTS devices_user ON devices (user_id);

CREATE TABLE IF NOT EXISTS settings (
  user_id TEXT PRIMARY KEY,
  days TEXT NOT NULL, -- JSON list: how many days before each task
  hour INTEGER NOT NULL
);

-- Open tasks with a date, copied from the notes by the page
CREATE TABLE IF NOT EXISTS tasks (
  user_id TEXT NOT NULL,
  note_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_user_day ON tasks (user_id, day);
