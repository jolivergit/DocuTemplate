-- Additive only: do not backfill guessed decisions or replace financial rows.
CREATE TABLE IF NOT EXISTS proposal_document_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id varchar NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  kind text NOT NULL,
  actor_name text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  from_status text,
  to_status text,
  document_id text,
  doc_url text,
  output_name text,
  template_name text,
  snapshot jsonb
);
CREATE INDEX IF NOT EXISTS proposal_document_events_proposal_idx ON proposal_document_events(proposal_id);
CREATE UNIQUE INDEX IF NOT EXISTS proposal_document_events_generated_unique ON proposal_document_events(proposal_id, document_id);
