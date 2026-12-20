CREATE TABLE IF NOT EXISTS public.host_verifications (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  host_name text NOT NULL,
  photo_path text NOT NULL,
  document_path text NOT NULL,
  consent_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

ALTER TABLE public.host_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.host_verifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.host_verifications TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'host-verifications',
  'host-verifications',
  false,
  8388608,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Hosts upload own verification files" ON storage.objects;
CREATE POLICY "Hosts upload own verification files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'host-verifications'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Verification files remain owner-private" ON storage.objects;
CREATE POLICY "Verification files remain owner-private"
ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
USING (
  bucket_id <> 'host-verifications'
  OR (
    auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
)
WITH CHECK (
  bucket_id <> 'host-verifications'
  OR (
    auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
);

CREATE OR REPLACE FUNCTION public.get_property_private_address(p_property_id text)
RETURNS TABLE (street text, street_number text, cep text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.street::text, p.street_number::text, p.cep::text
  FROM public.properties AS p
  WHERE p.id::text = p_property_id
    AND auth.uid() IS NOT NULL
    AND (
      p.owner_id::text = auth.uid()::text
      OR EXISTS (
        SELECT 1
        FROM public.bookings AS b
        WHERE b.property_id::text = p.id::text
          AND b.guest_id::text = auth.uid()::text
          AND lower(b.status::text) IN ('confirmed', 'paid')
      )
    );
$$;

REVOKE ALL ON FUNCTION public.get_property_private_address(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_property_private_address(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_property_owner_calendar(p_property_id text)
RETURNS TABLE (ical_url text, external_ical_url text, ical_last_synced_at text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.ical_url::text, p.external_ical_url::text, p.ical_last_synced_at::text
  FROM public.properties AS p
  WHERE p.id::text = p_property_id
    AND auth.uid() IS NOT NULL
    AND p.owner_id::text = auth.uid()::text;
$$;

REVOKE ALL ON FUNCTION public.get_property_owner_calendar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_property_owner_calendar(text) TO authenticated;

REVOKE SELECT ON TABLE public.properties FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  colunas_publicas text[];
  colunas_privadas text[];
BEGIN
  SELECT array_agg(quote_ident(attname) ORDER BY attname)
  INTO colunas_publicas
  FROM pg_attribute
  WHERE attrelid = 'public.properties'::regclass
    AND attnum > 0
    AND NOT attisdropped
    AND attname = ANY (ARRAY[
      'id', 'owner_id', 'title', 'description', 'neighborhood', 'city', 'state',
      'guests', 'bedrooms', 'beds', 'bathrooms', 'price_per_night', 'cleaning_fee',
      'images', 'image_url', 'instant_book', 'is_active', 'created_at',
      'is_paid_slot', 'plan_type'
    ]);

  IF colunas_publicas IS NOT NULL THEN
    EXECUTE format(
      'GRANT SELECT (%s) ON TABLE public.properties TO anon, authenticated',
      array_to_string(colunas_publicas, ', ')
    );
  END IF;

  SELECT array_agg(quote_ident(attname) ORDER BY attname)
  INTO colunas_privadas
  FROM pg_attribute
  WHERE attrelid = 'public.properties'::regclass
    AND attnum > 0
    AND NOT attisdropped
    AND attname = ANY (ARRAY[
      'street', 'street_number', 'cep', 'location', 'zip_code',
      'latitude', 'longitude', 'lat', 'lon',
      'ical_url', 'external_ical_url', 'ical_last_synced_at'
    ]);

  IF colunas_privadas IS NOT NULL THEN
    EXECUTE format(
      'REVOKE SELECT (%s) ON TABLE public.properties FROM PUBLIC, anon, authenticated',
      array_to_string(colunas_privadas, ', ')
    );
  END IF;
END;
$$;
