import { createAdminClient } from "@/lib/supabase";

export interface VerifiedOrderPayment {
  orderId: string;
  userId: string;
  grantedByUserId: string;
  productId: string;
  productType: string;
  originalAmountCents: number;
  originalCurrency: string;
  paymentId: string;
  paymentAmountMinor: number;
  paymentCurrency: string;
  provider: string;
}

export async function fulfillVerifiedOrder(payment: VerifiedOrderPayment) {
  const supabase = createAdminClient();
  const { data: order, error: orderLookupError } = await supabase
    .from("orders")
    .select("id, user_id, product_id, product_type, amount_cents, currency, status, metadata")
    .eq("id", payment.orderId)
    .maybeSingle();
  if (orderLookupError) throw orderLookupError;
  if (!order ||
      order.user_id !== payment.userId ||
      order.product_id !== payment.productId ||
      order.product_type !== payment.productType ||
      Number(order.amount_cents) !== payment.originalAmountCents ||
      String(order.currency).toUpperCase() !== payment.originalCurrency.toUpperCase()) {
    throw new Error("Verified payment does not match its stored order.");
  }

  const { data: priorTransaction, error: priorError } = await supabase
    .from("platform_payment_transactions")
    .select("id")
    .eq("provider", payment.provider)
    .eq("provider_payment_id", payment.paymentId)
    .maybeSingle();
  if (priorError) throw priorError;
  if (order.status === "completed" && priorTransaction) return;

  const { data: product, error: productError } = await supabase
    .from("products")
    .select("id, product_type, currency, is_active, metadata")
    .eq("id", payment.productId)
    .maybeSingle();
  if (productError) throw productError;
  if (!product || product.product_type !== payment.productType) {
    throw new Error("Product type does not match the stored order.");
  }

  const { error: transactionError } = await supabase
    .from("platform_payment_transactions")
    .upsert({
      provider: payment.provider,
      provider_payment_id: payment.paymentId,
      order_id: payment.orderId,
      user_id: payment.userId,
      amount_cents: payment.paymentAmountMinor,
      currency: payment.paymentCurrency.toUpperCase(),
      status: "paid",
      updated_at: new Date().toISOString(),
    }, { onConflict: "provider,provider_payment_id" });
  if (transactionError) throw transactionError;

  const now = new Date();
  let expiresAt: string | null = null;
  if (product.product_type === "signal") {
    const { data: plan, error: planError } = await supabase
      .from("signal_plans")
      .select("duration_days")
      .eq("product_id", payment.productId)
      .limit(1)
      .maybeSingle();
    if (planError) throw planError;
    if (!plan || ![30, 365].includes(plan.duration_days)) {
      throw new Error("VIP signal plan must have a 30-day or 365-day duration.");
    }
    expiresAt = new Date(now.getTime() + plan.duration_days * 24 * 60 * 60 * 1000).toISOString();

    const { error: subscriptionError } = await supabase
      .from("subscriptions")
      .upsert({
        order_id: payment.orderId,
        user_id: payment.userId,
        product_id: payment.productId,
        status: "active",
        starts_at: now.toISOString(),
        ends_at: expiresAt,
        updated_at: now.toISOString(),
      }, { onConflict: "order_id" });
    if (subscriptionError) throw subscriptionError;
  }

  const deliveryMethod = order.metadata?.delivery_method;
  const isLessonPurchase = order.metadata?.purchase_type === "lesson";
  if (isLessonPurchase) {
    const lessonId = typeof order.metadata?.lesson_id === "string" ? order.metadata.lesson_id : "";
    const level = String(product.metadata?.level || "").toLowerCase();
    if (!lessonId ||
        product.product_type !== "course" ||
        product.is_active !== true ||
        product.metadata?.is_free !== true ||
        String(product.currency || "USD").toUpperCase() !== "USD" ||
        level !== "beginner") {
      throw new Error("Lesson payment order is not for an eligible beginner free course.");
    }

    const { data: lesson, error: lessonError } = await supabase
      .from("course_videos")
      .select("id, product_id, is_paid")
      .eq("id", lessonId)
      .maybeSingle();
    if (lessonError) throw lessonError;
    if (!lesson ||
        lesson.product_id !== payment.productId ||
        lesson.is_paid !== true) {
      throw new Error("Verified payment does not match an active payable lesson.");
    }

    const { error: purchaseError } = await supabase
      .from("course_lesson_purchases")
      .upsert({
        user_id: payment.userId,
        lesson_id: lessonId,
        order_id: payment.orderId,
      }, { onConflict: "user_id,lesson_id" });
    if (purchaseError) throw purchaseError;
  }

  if (product.product_type === "bot" && deliveryMethod === "manual_email") {
    const { data: deliveryRequest, error: deliveryLookupError } = await supabase
      .from("bot_delivery_requests")
      .select("id")
      .eq("order_id", payment.orderId)
      .eq("user_id", payment.userId)
      .maybeSingle();
    if (deliveryLookupError) throw deliveryLookupError;
    if (!deliveryRequest) throw new Error("Verified manual-delivery bot payment has no delivery request.");

    const { error: deliveryUpdateError } = await supabase
      .from("bot_delivery_requests")
      .update({ status: "pending_delivery", updated_at: now.toISOString() })
      .eq("id", deliveryRequest.id);
    if (deliveryUpdateError) throw deliveryUpdateError;
  } else if (!isLessonPurchase) {
    const accessPayload: Record<string, unknown> = {
      user_id: payment.userId,
      product_id: payment.productId,
      product_type: payment.productType,
      order_id: payment.orderId,
      granted_by: payment.grantedByUserId,
      is_active: true,
      expires_at: expiresAt,
      access_expires_at: expiresAt,
    };
    const { error: accessError } = await supabase
      .from("user_access")
      .upsert(accessPayload, { onConflict: "user_id,product_id" });
    if (accessError) throw accessError;
  }

  const { error: orderUpdateError } = await supabase
    .from("orders")
    .update({ status: "completed", updated_at: now.toISOString() })
    .eq("id", payment.orderId)
    .eq("user_id", payment.userId);
  if (orderUpdateError) throw orderUpdateError;
}
