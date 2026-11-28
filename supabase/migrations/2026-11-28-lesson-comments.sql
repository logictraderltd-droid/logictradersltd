BEGIN;

CREATE TABLE public.lesson_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id UUID NOT NULL REFERENCES public.course_videos(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_lesson_comments_video_created
  ON public.lesson_comments (video_id, created_at DESC, id DESC);

ALTER TABLE public.lesson_comments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lesson_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.lesson_comments TO authenticated;

CREATE POLICY "Course viewers can read lesson comments"
  ON public.lesson_comments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.course_videos AS videos
      WHERE videos.id = lesson_comments.video_id
        AND (
          public.is_admin()
          OR
          EXISTS (
            SELECT 1
            FROM public.products
            WHERE products.id = videos.product_id
              AND products.is_active = TRUE
              AND products.product_type = 'course'
              AND products.metadata->>'is_free' = 'true'
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_access
            WHERE user_access.user_id = auth.uid()
              AND user_access.product_id = videos.product_id
              AND user_access.is_active = TRUE
              AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
          )
        )
    )
  );

CREATE POLICY "Course viewers can add lesson comments"
  ON public.lesson_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.course_videos AS videos
      WHERE videos.id = lesson_comments.video_id
        AND (
          public.is_admin()
          OR
          EXISTS (
            SELECT 1
            FROM public.products
            WHERE products.id = videos.product_id
              AND products.is_active = TRUE
              AND products.product_type = 'course'
              AND products.metadata->>'is_free' = 'true'
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_access
            WHERE user_access.user_id = auth.uid()
              AND user_access.product_id = videos.product_id
              AND user_access.is_active = TRUE
              AND (user_access.expires_at IS NULL OR user_access.expires_at > NOW())
          )
        )
    )
  );

COMMIT;
