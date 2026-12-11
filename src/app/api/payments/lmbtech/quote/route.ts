import { createManualPaymentQuote, formatSettlementAmount } from "@/lib/manual-payments";
import { createAdminClient } from "@/lib/supabase";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  getPayableBeginnerLesson,
  hasActiveCourseAccess,
  hasCourseScholarship,
  hasLessonPurchase,
  hasLessonScholarship,
} from "@/lib/course-lessons";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const authClient = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Please sign in before checkout." }, { status: 401 });

    const body = await request.json();
    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    const lessonId = typeof body.lessonId === "string" ? body.lessonId.trim() : "";
    if (!productId) return NextResponse.json({ error: "Choose a product." }, { status: 400 });

    const admin = createAdminClient();
    const { data: product, error: productError } = await admin
      .from("products")
      .select("id, product_type, price_cents, currency, is_active, metadata")
      .eq("id", productId)
      .maybeSingle();
    if (productError) throw productError;
    if (!product || !product.is_active || (!lessonId && product.metadata?.is_free === true)) {
      return NextResponse.json({ error: "This product is not available for paid checkout." }, { status: 404 });
    }

    let originalAmountCents = Number(product.price_cents);
    if (lessonId) {
      const payable = await getPayableBeginnerLesson(admin, product.id, lessonId);
      if (!payable) {
        return NextResponse.json({ error: "This lesson is not available for paid checkout." }, { status: 404 });
      }
      if (await hasLessonPurchase(admin, user.id, lessonId) ||
          await hasLessonScholarship(admin, user.id, lessonId) ||
          await hasActiveCourseAccess(admin, user.id, product.id) ||
          await hasCourseScholarship(admin, user.id, product.id)) {
        return NextResponse.json({ error: "You already have access to this lesson.", alreadyHasAccess: true }, { status: 409 });
      }
      originalAmountCents = payable.lesson.price_cents;
    } else if (product.product_type === "course" &&
        (await hasActiveCourseAccess(admin, user.id, product.id) ||
         await hasCourseScholarship(admin, user.id, product.id))) {
      return NextResponse.json({ error: "You already have access to this course.", alreadyHasAccess: true }, { status: 409 });
    }

    const { quote, token } = await createManualPaymentQuote({
      userId: user.id,
      productId: product.id,
      ...(lessonId ? { lessonId } : {}),
      originalAmountCents,
      originalCurrency: String(product.currency || "USD"),
      method: "mobile_money",
      displayCurrency: "RWF",
    });
    return NextResponse.json({
      token,
      amountRwf: quote.amountMinor,
      amount: formatSettlementAmount(quote.amountMinor, "RWF"),
      exchangeRate: quote.exchangeRate,
      rateAsOf: quote.rateAsOf,
      expiresAt: quote.expiresAt,
    });
  } catch (error) {
    console.error("Unable to create LMBTech quote:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Unable to calculate a current LMBTech payment amount." }, { status: 503 });
  }
}
