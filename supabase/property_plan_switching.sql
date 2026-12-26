ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS pending_plan_token text;

ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS pending_subscription_id text;

CREATE UNIQUE INDEX IF NOT EXISTS properties_pending_plan_token_key
ON public.properties (pending_plan_token)
WHERE pending_plan_token IS NOT NULL;

ALTER TABLE public.bookings
ADD COLUMN IF NOT EXISTS commission_rate numeric;
