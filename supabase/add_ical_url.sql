ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS ical_url text;
