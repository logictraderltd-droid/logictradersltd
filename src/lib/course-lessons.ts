import { createAdminClient } from "@/lib/supabase";

type AdminClient = ReturnType<typeof createAdminClient>;

export async function getPayableBeginnerLesson(
  admin: AdminClient,
  productId: string,
  lessonId: string,
) {
  const { data: product, error: productError } = await admin
    .from("products")
    .select("id, product_type, price_cents, currency, is_active, metadata")
    .eq("id", productId)
    .maybeSingle();
  if (productError) throw productError;

  if (!product ||
      !product.is_active ||
      product.product_type !== "course" ||
      product.metadata?.is_free !== true ||
      String(product.metadata?.level || "").toLowerCase() !== "beginner") {
    return null;
  }

  const { data: lesson, error: lessonError } = await admin
    .from("course_videos")
    .select("id, product_id, title, is_paid, price_cents")
    .eq("id", lessonId)
    .eq("product_id", productId)
    .maybeSingle();
  if (lessonError) throw lessonError;

  if (!lesson ||
      lesson.is_paid !== true ||
      !Number.isSafeInteger(lesson.price_cents) ||
      lesson.price_cents <= 0 ||
      String(product.currency || "USD").toUpperCase() !== "USD") {
    return null;
  }

  return { product, lesson };
}

export async function hasActiveCourseAccess(
  admin: AdminClient,
  userId: string,
  productId: string,
) {
  const { data: access, error } = await admin
    .from("user_access")
    .select("expires_at")
    .eq("user_id", userId)
    .eq("product_id", productId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;

  return !!access && (!access.expires_at || new Date(access.expires_at).getTime() > Date.now());
}

export async function hasCourseScholarship(
  admin: AdminClient,
  userId: string,
  productId: string,
) {
  const { data, error } = await admin
    .from("course_access_scholarships")
    .select("id")
    .eq("user_id", userId)
    .eq("product_id", productId)
    .is("lesson_id", null)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function hasLessonScholarship(
  admin: AdminClient,
  userId: string,
  lessonId: string,
) {
  const { data, error } = await admin
    .from("course_access_scholarships")
    .select("id")
    .eq("user_id", userId)
    .eq("lesson_id", lessonId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function hasLessonPurchase(
  admin: AdminClient,
  userId: string,
  lessonId: string,
) {
  const { data, error } = await admin
    .from("course_lesson_purchases")
    .select("id")
    .eq("user_id", userId)
    .eq("lesson_id", lessonId)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}
