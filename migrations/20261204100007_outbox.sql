-- Transactional outbox (Q8): Success audit records are written here in the same transaction as the
-- change, then relayed to the MongoDB audit store. Denied/Failure records go straight to MongoDB.

-- Up Migration
CREATE TABLE outbox_events (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aggregate_type     text NOT NULL,                 -- e.g. 'facility', 'user'
  aggregate_id       uuid,
  event_type         text NOT NULL,                 -- the audit action
  actor_user_id      uuid REFERENCES users (id),    -- null for service or System actors
  payload            jsonb NOT NULL,                -- the complete audit record
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  published_at       timestamptz,                   -- null until relayed to MongoDB
  publish_attempts   integer NOT NULL DEFAULT 0,
  last_publish_error text
);
CREATE INDEX ix_outbox_unpublished ON outbox_events (occurred_at) WHERE published_at IS NULL;

-- Down Migration
DROP TABLE outbox_events;
