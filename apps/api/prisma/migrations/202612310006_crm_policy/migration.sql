BEGIN;
-- Private CRM requires a separate privileged activation after deployment.
ALTER TABLE owner_settings
  ADD COLUMN crm_approved_at timestamptz(3),
  ADD COLUMN crm_key_id text,
  DROP CONSTRAINT owner_settings_live_mode_check,
  ADD CONSTRAINT owner_crm_gate CHECK (
    NOT live_mode OR (
      crm_approved_at IS NOT NULL AND crm_key_id IS NOT NULL
      AND crm_key_id ~ '^[a-f0-9]{24}$' AND NOT publishing_enabled
    )
  );
-- A null retention period indicates review and deletion by the owner.
-- The encrypted envelope, not the deadline, identifies a private contact.
ALTER TABLE contacts DROP CONSTRAINT sealed_contact,
  ADD CONSTRAINT sealed_contact CHECK (
    (identity_box IS NULL AND retire_at IS NULL) OR (
      identity_box IS NOT NULL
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
