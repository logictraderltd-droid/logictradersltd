import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase";
import { getPayableBeginnerLesson } from "@/lib/course-lessons";
import { createServerSupabaseClient } from "@/lib/supabase-server";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function requireAdmin() {
  const authClient = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await authClient.auth.getUser();
  if (authError || !user) {
    return { response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }

  const { data: profile, error } = await authClient
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (profile?.role !== "admin") {
    return { response: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { user };
}

async function getTargetUser(admin: ReturnType<typeof createAdminClient>, userId: string) {
  if (!UUID_PATTERN.test(userId)) return null;
  const { data, error } = await admin
    .from("users")
    .select("id, role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.role === "customer" ? data : null;
}

export async function GET(_request: Request, { params }: { params: { userId: string } }) {
  try {
    const auth = await requireAdmin();
    if ("response" in auth) return auth.response;

    const admin = createAdminClient();
    const targetUser = await getTargetUser(admin, params.userId);
    if (!targetUser) return NextResponse.json({ error: "Customer not found." }, { status: 404 });

    const { data: products, error: productsError } = await admin
      .from("products")
      .select("id, name, product_type, price_cents, currency, is_active, metadata")
      .eq("product_type", "course")
      .eq("is_active", true);
    if (productsError) throw productsError;
    if (!products) throw new Error("Supabase returned no course list.");

    const courseProducts = products.filter((product) =>
      product.metadata?.is_free !== true &&
      Number.isSafeInteger(product.price_cents) &&
      product.price_cents > 0,
    );
    const freeBeginnerProducts = products.filter((product) =>
      product.metadata?.is_free === true &&
      String(product.metadata?.level || "").toLowerCase() === "beginner" &&
      String(product.currency || "USD").toUpperCase() === "USD",
    );
    const freeBeginnerProductIds = freeBeginnerProducts.map((product) => product.id);

    let lessons: Array<{ id: string; product_id: string; title: string; is_paid: boolean; price_cents: number | null }> = [];
    if (freeBeginnerProductIds.length > 0) {
      const { data, error } = await admin
        .from("course_videos")
        .select("id, product_id, title, is_paid, price_cents")
        .in("product_id", freeBeginnerProductIds)
        .eq("is_paid", true)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      if (!data) throw new Error("Supabase returned no payable lessons.");
      lessons = data;
    }

    const productNames = new Map(products.map((product) => [product.id, product.name]));
    const lessonNames = new Map(lessons.map((lesson) => [lesson.id, lesson.title]));
    const { data: grants, error: grantsError } = await admin
      .from("course_access_scholarships")
      .select("id, product_id, lesson_id, created_at")
      .eq("user_id", targetUser.id)
      .is("revoked_at", null)
      .order("created_at", { ascending: false });
    if (grantsError) throw grantsError;
    if (!grants) throw new Error("Supabase returned no scholarship records.");

    return NextResponse.json({
      targets: [
        ...courseProducts.map((product) => ({
          id: `course:${product.id}`,
          productId: product.id,
          lessonId: null,
          kind: "course" as const,
          label: `${product.name} · Full course`,
        })),
        ...lessons.map((lesson) => ({
          id: `lesson:${lesson.id}`,
          productId: lesson.product_id,
          lessonId: lesson.id,
          kind: "lesson" as const,
          label: `${productNames.get(lesson.product_id) || "Course"} · ${lesson.title} · Lesson`,
        })),
      ],
      grants: grants.map((grant) => ({
        id: grant.id,
        productId: grant.product_id,
        lessonId: grant.lesson_id,
        label: grant.lesson_id
          ? `${productNames.get(grant.product_id) || "Course"} · ${lessonNames.get(grant.lesson_id) || "Lesson"}`
          : `${productNames.get(grant.product_id) || "Course"} · Full course`,
        createdAt: grant.created_at,
      })),
    });
  } catch (error) {
    console.error("Unable to load customer scholarships:", error);
    return NextResponse.json({ error: "Unable to load scholarships." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: { userId: string } }) {
  try {
    const auth = await requireAdmin();
    if ("response" in auth) return auth.response;
    const admin = createAdminClient();
    const targetUser = await getTargetUser(admin, params.userId);
    if (!targetUser) return NextResponse.json({ error: "Customer not found." }, { status: 404 });

    const body = await request.json() as { productId?: unknown; lessonId?: unknown };
    const productId = typeof body.productId === "string" ? body.productId : "";
    const lessonId = typeof body.lessonId === "string" ? body.lessonId : "";
    if (!UUID_PATTERN.test(productId) || (lessonId && !UUID_PATTERN.test(lessonId))) {
      return NextResponse.json({ error: "Choose a valid course or lesson." }, { status: 400 });
    }

    if (lessonId) {
      const lesson = await getPayableBeginnerLesson(admin, productId, lessonId);
      if (!lesson) {
        return NextResponse.json({ error: "Only paid lessons in active beginner free courses can be awarded." }, { status: 400 });
      }
    } else {
      const { data: product, error } = await admin
        .from("products")
        .select("id, product_type, price_cents, is_active, metadata")
        .eq("id", productId)
        .maybeSingle();
      if (error) throw error;
      if (!product ||
          product.product_type !== "course" ||
          !product.is_active ||
          product.metadata?.is_free === true ||
          !Number.isSafeInteger(product.price_cents) ||
          product.price_cents <= 0) {
        return NextResponse.json({ error: "Only active paid courses can be awarded." }, { status: 400 });
      }
    }

    let existingQuery = admin
      .from("course_access_scholarships")
      .select("id, revoked_at")
      .eq("user_id", targetUser.id);
    existingQuery = lessonId
      ? existingQuery.eq("lesson_id", lessonId)
      : existingQuery.eq("product_id", productId).is("lesson_id", null);
    const { data: existing, error: existingError } = await existingQuery.maybeSingle();
    if (existingError) throw existingError;

    if (existing) {
      if (existing.revoked_at) {
        const { error } = await admin
          .from("course_access_scholarships")
          .update({ revoked_at: null, granted_by: auth.user.id })
          .eq("id", existing.id);
        if (error) throw error;
      }
    } else {
      const { error } = await admin.from("course_access_scholarships").insert({
        user_id: targetUser.id,
        product_id: productId,
        lesson_id: lessonId || null,
        granted_by: auth.user.id,
      });
      if (error) throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unable to grant customer scholarship:", error);
    return NextResponse.json({ error: "Unable to grant scholarship." }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { userId: string } }) {
  try {
    const auth = await requireAdmin();
    if ("response" in auth) return auth.response;
    const admin = createAdminClient();
    const targetUser = await getTargetUser(admin, params.userId);
    if (!targetUser) return NextResponse.json({ error: "Customer not found." }, { status: 404 });

    const body = await request.json() as { grantId?: unknown };
    const grantId = typeof body.grantId === "string" ? body.grantId : "";
    if (!UUID_PATTERN.test(grantId)) {
      return NextResponse.json({ error: "Choose a valid scholarship." }, { status: 400 });
    }

    const { data, error } = await admin
      .from("course_access_scholarships")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", grantId)
      .eq("user_id", targetUser.id)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "Scholarship was not found or is already revoked." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unable to revoke customer scholarship:", error);
    return NextResponse.json({ error: "Unable to revoke scholarship." }, { status: 500 });
  }
}
