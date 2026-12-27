CREATE TABLE IF NOT EXISTS societies (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, invite TEXT UNIQUE, demo INTEGER DEFAULT 0
);
ALTER TABLE societies ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE societies ADD COLUMN IF NOT EXISTS postal_code TEXT;
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, sid INTEGER REFERENCES societies, name TEXT, role TEXT, email TEXT UNIQUE,
  salt TEXT, hash BYTEA, demo INTEGER DEFAULT 0, face INTEGER DEFAULT 0, google_sub TEXT UNIQUE
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS resident_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS house_no TEXT;
ALTER TABLE societies ADD COLUMN IF NOT EXISTS disbanded_at TEXT;
ALTER TABLE societies ADD COLUMN IF NOT EXISTS disbanded_by INTEGER REFERENCES users(id);
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;
CREATE TABLE IF NOT EXISTS community_join_requests (
  id SERIAL PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users(id), sid INTEGER NOT NULL REFERENCES societies(id),
  resident_name TEXT NOT NULL, house_no TEXT NOT NULL, requested_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled')),
  reviewed_by INTEGER REFERENCES users(id), resolved_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_join ON community_join_requests(uid) WHERE status='pending';
CREATE INDEX IF NOT EXISTS colony_pending_joins ON community_join_requests(sid,id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS resident_join_history ON community_join_requests(uid,id);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires BIGINT
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, sid INTEGER REFERENCES societies, mime TEXT, content BYTEA
);
CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY, sid INTEGER REFERENCES societies, author INTEGER REFERENCES users,
  kind TEXT, topic TEXT, title TEXT, body TEXT, status TEXT, created TEXT, due TEXT, budget BIGINT,
  progress INTEGER DEFAULT 0, image TEXT, urgent INTEGER DEFAULT 0, requested INTEGER DEFAULT 0,
  publicId INTEGER UNIQUE REFERENCES posts, demo INTEGER DEFAULT 0, location TEXT DEFAULT '', updated TEXT,
  public_city TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS votes (
  pid INTEGER REFERENCES posts, uid INTEGER REFERENCES users, value INTEGER, PRIMARY KEY(pid,uid)
);
CREATE TABLE IF NOT EXISTS saved (
  pid INTEGER REFERENCES posts, uid INTEGER REFERENCES users, PRIMARY KEY(pid,uid)
);
CREATE TABLE IF NOT EXISTS saved_watch (
  pid INTEGER, uid INTEGER, history_after INTEGER NOT NULL, comment_after INTEGER NOT NULL,
  PRIMARY KEY(pid,uid), FOREIGN KEY(pid,uid) REFERENCES saved(pid,uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS notification_reads (
  uid INTEGER REFERENCES users, event TEXT NOT NULL, PRIMARY KEY(uid,event)
);
CREATE TABLE IF NOT EXISTS area_preferences (
  uid INTEGER PRIMARY KEY REFERENCES users, city TEXT NOT NULL, locality TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY, pid INTEGER REFERENCES posts, author INTEGER REFERENCES users, body TEXT, created TEXT
);
CREATE TABLE IF NOT EXISTS history (
  id SERIAL PRIMARY KEY, pid INTEGER REFERENCES posts, actor TEXT, action TEXT, note TEXT, stamp TEXT, image TEXT
);
CREATE TABLE IF NOT EXISTS work_records (
  event INTEGER PRIMARY KEY REFERENCES history(id), pid INTEGER NOT NULL REFERENCES posts(id),
  title TEXT NOT NULL, budget BIGINT, cost BIGINT, due TEXT
);
CREATE TABLE IF NOT EXISTS fundraisers (
  id SERIAL PRIMARY KEY, sid INTEGER NOT NULL REFERENCES societies(id),
  created_by INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL,
  purpose TEXT NOT NULL, target BIGINT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fund_contributions (
  fund_id INTEGER NOT NULL REFERENCES fundraisers(id), uid INTEGER NOT NULL REFERENCES users(id),
  amount BIGINT NOT NULL, recorded TEXT NOT NULL, PRIMARY KEY(fund_id,uid)
);
CREATE INDEX IF NOT EXISTS fundraisers_society ON fundraisers(sid);
CREATE INDEX IF NOT EXISTS record_post ON work_records(pid);
CREATE INDEX IF NOT EXISTS society_posts ON posts(sid);
CREATE INDEX IF NOT EXISTS activity ON history(pid);
CREATE INDEX IF NOT EXISTS discussion ON comments(pid);

CREATE OR REPLACE FUNCTION lokavaaz_watch_saved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO saved_watch VALUES (NEW.pid,NEW.uid,
    (SELECT coalesce(max(id),0) FROM history),(SELECT coalesce(max(id),0) FROM comments));
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER watch_saved AFTER INSERT ON saved
  FOR EACH ROW EXECUTE FUNCTION lokavaaz_watch_saved();

CREATE OR REPLACE FUNCTION lokavaaz_preserve_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Records are append only';
END;
$$;
CREATE OR REPLACE TRIGGER preserve_work BEFORE UPDATE OR DELETE ON work_records
  FOR EACH ROW EXECUTE FUNCTION lokavaaz_preserve_record();
CREATE OR REPLACE TRIGGER preserve_log BEFORE UPDATE OR DELETE ON history
  FOR EACH ROW EXECUTE FUNCTION lokavaaz_preserve_record();

CREATE TABLE IF NOT EXISTS community_activity (
  id BIGSERIAL PRIMARY KEY, sid INTEGER NOT NULL REFERENCES societies(id),
  actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, stamp TEXT NOT NULL,
  target_id INTEGER, details TEXT, member_name TEXT, member_role TEXT, house_no TEXT
);
CREATE INDEX IF NOT EXISTS activity_by_community ON community_activity(sid,id);
CREATE OR REPLACE TRIGGER preserve_community_activity BEFORE UPDATE OR DELETE ON community_activity
  FOR EACH ROW EXECUTE FUNCTION lokavaaz_preserve_record();

CREATE TABLE IF NOT EXISTS city_profiles (
  id SERIAL PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
  city TEXT NOT NULL, region TEXT NOT NULL, organization TEXT NOT NULL, description TEXT NOT NULL,
  search_text TEXT NOT NULL, created_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'listed' CHECK (status IN ('listed','verified','hidden'))
);
CREATE INDEX IF NOT EXISTS city_status ON city_profiles(status,id);
CREATE INDEX IF NOT EXISTS city_creator ON city_profiles(owner_id);
CREATE TABLE IF NOT EXISTS city_decisions (
  id SERIAL PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES city_profiles(id),
  actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, reason TEXT NOT NULL,
  before_status TEXT NOT NULL, after_status TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS city_history ON city_decisions(profile_id,id);
CREATE OR REPLACE TRIGGER protect_city_decisions BEFORE UPDATE OR DELETE ON city_decisions
  FOR EACH ROW EXECUTE FUNCTION lokavaaz_preserve_record();
