import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { hasActiveCourseAccess, hasCourseScholarship } from "@/lib/course-lessons";

export async function GET(
  _request: Request,
  { params }: { params: { courseId: string } },
) {
  try {
    const authClient = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in to view course lessons." }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data: product, error: productError } = await admin
      .from("products")
      .select("id, product_type, is_active, metadata")
      .eq("id", params.courseId)
      .maybeSingle();
    if (productError) throw productError;
    if (!product || !product.is_active || product.product_type !== "course") {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    const { data: profile, error: profileError } = await admin
      .from("users")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    const isAdmin = profile?.role === "admin";
    const isFreeCourse = product.metadata?.is_free === true;
    const isBeginnerFreeCourse =
      isFreeCourse && String(product.metadata?.level || "").toLowerCase() === "beginner";
    const hasCourseAccess = isAdmin ||
      await hasActiveCourseAccess(admin, user.id, product.id) ||
      await hasCourseScholarship(admin, user.id, product.id);

    if (!isFreeCourse && !hasCourseAccess) {
      return NextResponse.json({ error: "You do not have access to this course." }, { status: 403 });
    }

    const { data: lessons, error: lessonsError } = await admin
      .from("course_videos")
      .select("id, product_id, title, description, video_url, thumbnail_url, duration_seconds, sort_order, is_paid, price_cents")
      .eq("product_id", product.id)
      .order("sort_order", { ascending: true });
    if (lessonsError) throw lessonsError;
    if (!lessons) throw new Error("Supabase returned no course lesson list.");

    const paywalledLessons = isBeginnerFreeCourse
      ? lessons.filter((lesson) => lesson.is_paid === true)
      : [];
    const paywalledLessonIds = new Set(paywalledLessons.map((lesson) => lesson.id));
    let entitledLessonIds = new Set<string>();
    if (!hasCourseAccess && paywalledLessons.length > 0) {
      const lessonIds = paywalledLessons.map((lesson) => lesson.id);
      const [purchasesResult, scholarshipsResult] = await Promise.all([
        admin
          .from("course_lesson_purchases")
          .select("lesson_id")
          .eq("user_id", user.id)
          .in("lesson_id", lessonIds),
        admin
          .from("course_access_scholarships")
          .select("lesson_id")
          .eq("user_id", user.id)
          .in("lesson_id", lessonIds)
          .is("revoked_at", null),
      ]);
      if (purchasesResult.error) throw purchasesResult.error;
      if (scholarshipsResult.error) throw scholarshipsResult.error;
      if (!purchasesResult.data || !scholarshipsResult.data) {
        throw new Error("Supabase returned no lesson entitlement list.");
      }
      entitledLessonIds = new Set([
        ...purchasesResult.data.map((purchase) => purchase.lesson_id),
        ...scholarshipsResult.data.map((grant) => grant.lesson_id),
      ]);
    }

    const result = lessons.map((lesson) => {
      const isPaywalledLesson = paywalledLessonIds.has(lesson.id);
      const hasAccess = !isPaywalledLesson || hasCourseAccess || entitledLessonIds.has(lesson.id);
      return { ...lesson, video_url: hasAccess ? lesson.video_url : "", has_access: hasAccess };
    });

    return NextResponse.json(
      { lessons: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Unable to load course lessons:", error);
    return NextResponse.json({ error: "Unable to load course lessons." }, { status: 500 });
  }
}
