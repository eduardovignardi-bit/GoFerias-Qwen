ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS plan_type text;

UPDATE public.properties
SET plan_type = CASE
  WHEN COALESCE(is_paid_slot, false) THEN 'monthly_fixed'
  ELSE 'free'
END
WHERE plan_type IS NULL;

ALTER TABLE public.properties
ALTER COLUMN plan_type SET DEFAULT 'free';

ALTER TABLE public.properties
ALTER COLUMN plan_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'properties_plan_type_check'
      AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
    ADD CONSTRAINT properties_plan_type_check
    CHECK (plan_type IN ('free', 'monthly_fixed', 'commission_5', 'admin_override'));
  END IF;
END;
$$;
