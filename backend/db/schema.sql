-- FieldLens schema with PostgreSQL Row-Level Security.
-- Reference data (legislators, districts, bills, votes, policy updates) is shared and read-only
-- for the API. Personal data is private to each user; analytics are readable only by admins.

CREATE OR REPLACE FUNCTION app_user_id() RETURNS int LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::int $$;
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT COALESCE(NULLIF(current_setting('app.role', true), ''), 'public') $$;

CREATE TABLE IF NOT EXISTS users (
    id             serial PRIMARY KEY,
    email          text NOT NULL UNIQUE,
    password_hash  text NOT NULL,
    full_name      text NOT NULL,
    role           text NOT NULL DEFAULT 'staff' CHECK (role IN ('staff', 'admin')),
    active         boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- reference data
CREATE TABLE IF NOT EXISTS districts (
    id        serial PRIMARY KEY,
    state     char(2) NOT NULL,
    code      text NOT NULL UNIQUE,
    name      text NOT NULL,
    geometry  jsonb NOT NULL,
    center_lat double precision NOT NULL,
    center_lng double precision NOT NULL
);
CREATE TABLE IF NOT EXISTS district_stats (
    district_id  int NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
    metric       text NOT NULL,
    category     text NOT NULL CHECK (category IN ('demographic', 'environmental')),
    value        double precision NOT NULL,
    unit         text NOT NULL,
    year         int NOT NULL,
    PRIMARY KEY (district_id, metric)
);
CREATE TABLE IF NOT EXISTS legislators (
    id           serial PRIMARY KEY,
    name         text NOT NULL,
    party        text NOT NULL,
    chamber      text NOT NULL,
    district_id  int NOT NULL REFERENCES districts(id),
    first_elected int NOT NULL,
    committees   text[] NOT NULL DEFAULT '{}',
    email        text,
    phone        text
);
CREATE INDEX IF NOT EXISTS ix_legislators_name ON legislators (lower(name));
CREATE TABLE IF NOT EXISTS terms (
    legislator_id int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    start_year    int NOT NULL,
    end_year      int,
    chamber       text NOT NULL,
    note          text
);
CREATE TABLE IF NOT EXISTS elections (
    district_id  int NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
    year         int NOT NULL,
    winner_id    int REFERENCES legislators(id),
    winner_party text NOT NULL,
    margin_pct   double precision NOT NULL,
    turnout_pct  double precision NOT NULL,
    PRIMARY KEY (district_id, year)
);
CREATE TABLE IF NOT EXISTS bills (
    id          serial PRIMARY KEY,
    state       char(2) NOT NULL,
    number      text NOT NULL,
    title       text NOT NULL,
    climate_stance text NOT NULL CHECK (climate_stance IN ('pro_climate', 'anti_climate', 'neutral')),
    topic       text NOT NULL,
    status      text NOT NULL,
    introduced_on date NOT NULL,
    source_url  text NOT NULL
);
CREATE TABLE IF NOT EXISTS sponsorships (
    bill_id        int NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
    legislator_id  int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    PRIMARY KEY (bill_id, legislator_id)
);
CREATE TABLE IF NOT EXISTS votes (
    id             serial PRIMARY KEY,
    bill_id        int NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
    legislator_id  int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    vote_date      date NOT NULL,
    position       text NOT NULL CHECK (position IN ('yes', 'no', 'absent')),
    source_url     text NOT NULL
);
CREATE TABLE IF NOT EXISTS policy_updates (
    id          serial PRIMARY KEY,
    state       char(2) NOT NULL,
    bill_id     int REFERENCES bills(id) ON DELETE SET NULL,
    headline    text NOT NULL,
    body        text NOT NULL,
    importance  text NOT NULL CHECK (importance IN ('high', 'normal')),
    published_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- personal data
CREATE TABLE IF NOT EXISTS favorites (
    user_id        int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    legislator_id  int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, legislator_id)
);
CREATE TABLE IF NOT EXISTS collections (
    id          serial PRIMARY KEY,
    user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    client_id   text,                                   -- id assigned offline by the app
    UNIQUE (user_id, client_id)
);
CREATE TABLE IF NOT EXISTS collection_items (
    collection_id  int NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    user_id        int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    legislator_id  int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    added_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (collection_id, legislator_id)
);
CREATE TABLE IF NOT EXISTS recently_viewed (
    user_id        int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    legislator_id  int NOT NULL REFERENCES legislators(id) ON DELETE CASCADE,
    viewed_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, legislator_id)
);
CREATE TABLE IF NOT EXISTS preferences (
    user_id                 int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    notify_policy_updates   boolean NOT NULL DEFAULT true,
    notify_favorite_votes   boolean NOT NULL DEFAULT true,
    high_importance_only    boolean NOT NULL DEFAULT false,
    states                  text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS sync_log (
    user_id      int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    op_id        text NOT NULL,                         -- client-generated, makes replays idempotent
    applied_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, op_id)
);
CREATE TABLE IF NOT EXISTS analytics_events (
    id          bigserial PRIMARY KEY,
    user_id     int REFERENCES users(id) ON DELETE SET NULL,
    event       text NOT NULL,
    properties  jsonb NOT NULL DEFAULT '{}',
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_events_time ON analytics_events (created_at);

-- ---------------------------------------------------------------- Row-Level Security
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['favorites', 'collections', 'collection_items', 'recently_viewed', 'preferences', 'sync_log']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS owner_only ON %I', t);
        EXECUTE format('CREATE POLICY owner_only ON %I USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id())', t);
    END LOOP;
END $$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_self ON users;
CREATE POLICY users_self ON users USING (id = app_user_id() OR app_role() = 'admin') WITH CHECK (app_role() = 'admin');

-- Users record their own events; only admins can read analytics.
ALTER TABLE analytics_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS events_insert ON analytics_events;
CREATE POLICY events_insert ON analytics_events FOR INSERT WITH CHECK (user_id = app_user_id());
DROP POLICY IF EXISTS events_read ON analytics_events;
CREATE POLICY events_read ON analytics_events FOR SELECT USING (app_role() = 'admin');

CREATE OR REPLACE FUNCTION register_user(p_email text, p_hash text, p_name text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id int;
BEGIN
    INSERT INTO users (email, password_hash, full_name, role) VALUES (lower(p_email), p_hash, p_name, 'staff')
    RETURNING id INTO new_id;
    RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION login_lookup(p_email text)
RETURNS TABLE (id int, password_hash text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT u.id, u.password_hash, u.active FROM users u WHERE u.email = lower(p_email)
$$;
