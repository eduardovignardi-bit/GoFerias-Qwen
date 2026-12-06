CREATE UNIQUE INDEX IF NOT EXISTS reviews_booking_id_unique
ON public.reviews (booking_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'reviews'
      AND policyname = 'reviews_insert_own_completed_stay'
  ) THEN
    CREATE POLICY reviews_insert_own_completed_stay
    ON public.reviews
    FOR INSERT
    TO authenticated
    WITH CHECK (
      guest_id = (SELECT auth.uid())
      AND rating BETWEEN 1 AND 5
      AND EXISTS (
        SELECT 1
        FROM public.bookings AS booking
        WHERE booking.id = reviews.booking_id
          AND booking.property_id = reviews.property_id
          AND booking.guest_id = (SELECT auth.uid())
          AND booking.status IN ('confirmed', 'paid')
          AND booking.check_out < (now() AT TIME ZONE 'America/Sao_Paulo')::date
      )
    );
  END IF;
END;
$$;
