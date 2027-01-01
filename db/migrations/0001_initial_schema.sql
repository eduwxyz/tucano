-- The first schema of an installation on PostgreSQL: who the installation is, its people and
-- their access keys, invites, preferences and activity log, conversations and who is in them,
-- messages, what each person has read, and routines. Ids are the same text ids as in the SQLite
-- store (src/core/db.ts), and times are milliseconds since the epoch, so both stores can be
-- compared row by row. The migration runner (src/core/postgres/migrations.ts) creates the meta
-- schema and runs each file once, in one transaction.

-- One row: the installation this database belongs to. The server checks it at startup against
-- its own identity and key, so one installation never opens another's data.
CREATE TABLE meta.installation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id text NOT NULL,
  name text NOT NULL,
  key_fingerprint text NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE people (
  id text PRIMARY KEY,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  about text NOT NULL DEFAULT '',
  prefs jsonb NOT NULL DEFAULT '{}',
  access jsonb,
  created_at bigint NOT NULL,
  removed_at bigint
);
CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner';

-- A person's access keys (sessions), by the hash of the key: the key itself is never stored.
CREATE TABLE person_keys (
  hash text PRIMARY KEY,
  person_id text NOT NULL REFERENCES people (id),
  label text,
  created_at bigint NOT NULL,
  last_seen bigint
);
CREATE INDEX person_keys_by_person ON person_keys (person_id);

-- Used once: accepting sets used_at and used_by together, in the same transaction that creates
-- the person and their key.
CREATE TABLE invites (
  hash text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('admin', 'member')),
  name text,
  about text NOT NULL DEFAULT '',
  access jsonb,
  created_by text NOT NULL REFERENCES people (id),
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  revoked_at bigint,
  used_at bigint,
  used_by text REFERENCES people (id),
  CHECK ((used_at IS NULL) = (used_by IS NULL))
);

CREATE TABLE activity (
  id text PRIMARY KEY,
  at bigint NOT NULL,
  person_id text,
  kind text NOT NULL,
  target text,
  detail text
);
CREATE INDEX activity_by_time ON activity (at);

-- closed: only its people read it. pair: a conversation between two people.
CREATE TABLE conversations (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('channel', 'dm')),
  name text NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  pair boolean NOT NULL DEFAULT false,
  owner text REFERENCES people (id),
  created_by text REFERENCES people (id),
  created_at bigint NOT NULL
);

CREATE TABLE conversation_people (
  conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  person_id text NOT NULL REFERENCES people (id),
  joined_at bigint NOT NULL,
  PRIMARY KEY (conversation_id, person_id)
);
CREATE INDEX conversation_people_by_person ON conversation_people (person_id);

CREATE TABLE messages (
  id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  author_kind text NOT NULL,
  author_id text,
  text text NOT NULL,
  at bigint NOT NULL,
  thread_id text
);
CREATE INDEX messages_by_conversation ON messages (conversation_id, at);

CREATE TABLE read_state (
  person_id text NOT NULL REFERENCES people (id),
  conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  read_at bigint NOT NULL,
  PRIMARY KEY (person_id, conversation_id)
);

CREATE TABLE routines (
  id text PRIMARY KEY,
  name text NOT NULL,
  agent_id text NOT NULL,
  conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  owner text REFERENCES people (id),
  scope text NOT NULL DEFAULT 'me' CHECK (scope IN ('me', 'channel')),
  prompt text NOT NULL,
  days text NOT NULL,
  time text NOT NULL,
  enabled boolean NOT NULL,
  next_at bigint,
  last_at bigint,
  created_at bigint NOT NULL
);
