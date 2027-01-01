BEGIN;
-- Additive. Do not relax the pilot live-mode or synthetic phone constraints.
ALTER TABLE contacts
  ADD COLUMN identity_box jsonb,
  ADD COLUMN retire_at timestamptz(3),
  ADD CONSTRAINT sealed_contact CHECK (
    (identity_box IS NULL AND retire_at IS NULL) OR (
      identity_box IS NOT NULL AND retire_at IS NOT NULL
      AND deleted_at IS NULL AND phone_lookup IS NULL
      AND fixture_name ~ '^CRM-[0-9a-f]{8}$'
      AND jsonb_typeof(identity_box) = 'object'
      AND identity_box ?& ARRAY['version','keyId','lookup','wrapped','ciphertext']
      AND identity_box - ARRAY['version','keyId','lookup','wrapped','ciphertext'] = '{}'::jsonb
      AND (identity_box->'version' = '1'::jsonb
        AND identity_box->>'keyId' ~ '^[A-Za-z0-9_-]{1,32}$'
        AND identity_box->>'lookup' ~ '^[a-f0-9]{64}$'
        AND identity_box->>'wrapped' ~ '^[A-Za-z0-9_-]{80}$'
        AND identity_box->>'ciphertext' ~ '^[A-Za-z0-9_-]{40,2048}$') IS TRUE
    )
  );
CREATE UNIQUE INDEX contacts_identity_lookup ON contacts(owner_id, (identity_box->>'lookup'))
  WHERE identity_box IS NOT NULL;
CREATE INDEX contacts_expiration ON contacts(owner_id, retire_at) WHERE retire_at IS NOT NULL;
COMMIT;
