BEGIN;
-- PostgreSQL bounds regex repetition counts at 255. Check length separately.
ALTER TABLE contacts DROP CONSTRAINT sealed_contact,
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
        AND length(identity_box->>'ciphertext') BETWEEN 40 AND 2048
        AND identity_box->>'ciphertext' ~ '^[A-Za-z0-9_-]+$') IS TRUE
    )
  );
COMMIT;
