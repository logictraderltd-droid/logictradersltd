BEGIN;

CREATE TABLE IF NOT EXISTS public.course_access_scholarships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  lesson_id UUID REFERENCES public.course_videos(id) ON DELETE CASCADE,
  granted_by UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_course_scholarships_user_course
  ON public.course_access_scholarships (user_id, product_id)
  WHERE lesson_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_course_scholarships_user_lesson
  ON public.course_access_scholarships (user_id, lesson_id)
  WHERE lesson_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_course_scholarships_active_user
  ON public.course_access_scholarships (user_id, product_id)
  WHERE revoked_at IS NULL;

ALTER TABLE public.course_access_scholarships ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own course scholarships" ON public.course_access_scholarships;
CREATE POLICY "Users can view own course scholarships"
  ON public.course_access_scholarships
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());
GRANT SELECT ON public.course_access_scholarships TO authenticated;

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
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.course_lesson_purchases
      WHERE course_lesson_purchases.lesson_id = course_videos.id
        AND course_lesson_purchases.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.course_access_scholarships AS scholarships
      WHERE scholarships.user_id = auth.uid()
        AND scholarships.product_id = course_videos.product_id
        AND scholarships.revoked_at IS NULL
        AND scholarships.lesson_id IS NULL
        AND EXISTS (
          SELECT 1
          FROM public.products
          WHERE products.id = scholarships.product_id
            AND products.is_active = TRUE
            AND products.product_type = 'course'
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.course_access_scholarships AS scholarships
      WHERE scholarships.user_id = auth.uid()
        AND scholarships.lesson_id = course_videos.id
        AND scholarships.product_id = course_videos.product_id
        AND scholarships.revoked_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM public.products
          WHERE products.id = scholarships.product_id
            AND products.is_active = TRUE
            AND products.product_type = 'course'
        )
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
            SELECT 1 FROM public.user_access
            WHERE user_access.user_id = auth.uid()
              AND user_access.product_id = videos.product_id
              AND user_access.is_active = TRUE
              AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
          )
          OR EXISTS (
            SELECT 1 FROM public.course_lesson_purchases
            WHERE course_lesson_purchases.lesson_id = videos.id
              AND course_lesson_purchases.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.course_access_scholarships AS scholarships
            WHERE scholarships.user_id = auth.uid()
              AND scholarships.product_id = videos.product_id
              AND scholarships.lesson_id IS NULL
              AND scholarships.revoked_at IS NULL
              AND EXISTS (
                SELECT 1 FROM public.products
                WHERE products.id = scholarships.product_id
                  AND products.is_active = TRUE
                  AND products.product_type = 'course'
              )
          )
          OR EXISTS (
            SELECT 1 FROM public.course_access_scholarships AS scholarships
            WHERE scholarships.user_id = auth.uid()
              AND scholarships.lesson_id = videos.id
              AND scholarships.product_id = videos.product_id
              AND scholarships.revoked_at IS NULL
              AND EXISTS (
                SELECT 1 FROM public.products
                WHERE products.id = scholarships.product_id
                  AND products.is_active = TRUE
                  AND products.product_type = 'course'
              )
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
              SELECT 1 FROM public.user_access
              WHERE user_access.user_id = auth.uid()
                AND user_access.product_id = videos.product_id
                AND user_access.is_active = TRUE
                AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
            )
            OR EXISTS (
              SELECT 1 FROM public.course_lesson_purchases
              WHERE course_lesson_purchases.lesson_id = videos.id
                AND course_lesson_purchases.user_id = auth.uid()
            )
            OR EXISTS (
              SELECT 1 FROM public.course_access_scholarships AS scholarships
              WHERE scholarships.user_id = auth.uid()
                AND scholarships.product_id = videos.product_id
                AND scholarships.lesson_id IS NULL
                AND scholarships.revoked_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM public.products
                  WHERE products.id = scholarships.product_id
                    AND products.is_active = TRUE
                    AND products.product_type = 'course'
                )
            )
            OR EXISTS (
              SELECT 1 FROM public.course_access_scholarships AS scholarships
              WHERE scholarships.user_id = auth.uid()
                AND scholarships.lesson_id = videos.id
                AND scholarships.product_id = videos.product_id
                AND scholarships.revoked_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM public.products
                  WHERE products.id = scholarships.product_id
                    AND products.is_active = TRUE
                    AND products.product_type = 'course'
                )
            )
          )
      )
    )
  );

NOTIFY pgrst, 'reload schema';
COMMIT;
