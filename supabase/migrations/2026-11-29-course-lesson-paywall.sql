BEGIN;

ALTER TABLE public.course_videos
  ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS price_cents INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'course_videos_paid_price_check'
      AND conrelid = 'public.course_videos'::regclass
  ) THEN
    ALTER TABLE public.course_videos
      ADD CONSTRAINT course_videos_paid_price_check
      CHECK (
        (is_paid = FALSE AND price_cents IS NULL)
        OR (is_paid = TRUE AND price_cents > 0)
      );
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.course_lesson_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES public.course_videos(id) ON DELETE CASCADE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT course_lesson_purchases_user_lesson_key UNIQUE (user_id, lesson_id)
);

ALTER TABLE public.course_lesson_purchases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own course lesson purchases" ON public.course_lesson_purchases;
CREATE POLICY "Users can view own course lesson purchases"
  ON public.course_lesson_purchases
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());
GRANT SELECT ON public.course_lesson_purchases TO authenticated;

DROP POLICY IF EXISTS "Enrolled users can view course videos" ON public.course_videos;
CREATE POLICY "Enrolled users can view course videos" ON public.course_videos
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_access
      WHERE user_access.user_id = auth.uid()
        AND user_access.product_id = course_videos.product_id
        AND user_access.is_active = TRUE
        AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
    )
    OR (
      COALESCE(course_videos.is_paid, FALSE) = FALSE
      AND EXISTS (
        SELECT 1
        FROM public.products
        WHERE products.id = course_videos.product_id
          AND products.is_active = TRUE
          AND products.product_type = 'course'
          AND products.metadata->>'is_free' = 'true'
          AND (
            lower(COALESCE(products.metadata->>'level', '')) <> 'beginner'
            OR COALESCE(course_videos.is_paid, FALSE) = FALSE
          )
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.course_lesson_purchases
      WHERE course_lesson_purchases.lesson_id = course_videos.id
        AND course_lesson_purchases.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Course viewers can read lesson comments" ON public.lesson_comments;
CREATE POLICY "Course viewers can read lesson comments"
  ON public.lesson_comments
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.course_videos AS videos
      WHERE videos.id = lesson_comments.video_id
        AND (
          EXISTS (
            SELECT 1
            FROM public.products
            WHERE products.id = videos.product_id
              AND products.is_active = TRUE
              AND products.product_type = 'course'
              AND products.metadata->>'is_free' = 'true'
              AND (
                lower(COALESCE(products.metadata->>'level', '')) <> 'beginner'
                OR COALESCE(videos.is_paid, FALSE) = FALSE
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_access
            WHERE user_access.user_id = auth.uid()
              AND user_access.product_id = videos.product_id
              AND user_access.is_active = TRUE
              AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
          )
          OR EXISTS (
            SELECT 1
            FROM public.course_lesson_purchases
            WHERE course_lesson_purchases.lesson_id = videos.id
              AND course_lesson_purchases.user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "Course viewers can add lesson comments" ON public.lesson_comments;
CREATE POLICY "Course viewers can add lesson comments"
  ON public.lesson_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.course_videos AS videos
        WHERE videos.id = lesson_comments.video_id
          AND (
            EXISTS (
              SELECT 1
              FROM public.products
              WHERE products.id = videos.product_id
                AND products.is_active = TRUE
                AND products.product_type = 'course'
                AND products.metadata->>'is_free' = 'true'
                AND (
                  lower(COALESCE(products.metadata->>'level', '')) <> 'beginner'
                  OR COALESCE(videos.is_paid, FALSE) = FALSE
                )
            )
            OR EXISTS (
              SELECT 1
              FROM public.user_access
              WHERE user_access.user_id = auth.uid()
                AND user_access.product_id = videos.product_id
                AND user_access.is_active = TRUE
                AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
            )
            OR EXISTS (
              SELECT 1
              FROM public.course_lesson_purchases
              WHERE course_lesson_purchases.lesson_id = videos.id
                AND course_lesson_purchases.user_id = auth.uid()
            )
          )
      )
    )
  );

ALTER TABLE public.lmbtech_payment_requests
  ADD COLUMN IF NOT EXISTS lesson_id UUID REFERENCES public.course_videos(id) ON DELETE CASCADE;
DROP INDEX IF EXISTS public.idx_lmbtech_payment_requests_active_product;
CREATE UNIQUE INDEX idx_lmbtech_payment_requests_active_product
  ON public.lmbtech_payment_requests (user_id, product_id)
  WHERE status = 'pending' AND lesson_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_lmbtech_payment_requests_active_lesson
  ON public.lmbtech_payment_requests (user_id, product_id, lesson_id)
  WHERE status = 'pending' AND lesson_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;
