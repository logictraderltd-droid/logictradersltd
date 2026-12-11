import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { hasCourseScholarship, hasLessonScholarship } from "@/lib/course-lessons";

const COMMENT_MAX_LENGTH = 2000;
const PAGE_SIZE = 500;

type LessonCommentRow = {
  id: string;
  video_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

async function requireLessonViewer(videoId: string) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return { response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }

  const { data: video, error: videoError } = await supabase
    .from("course_videos")
    .select("id, product_id")
    .eq("id", videoId)
    .maybeSingle();
  if (videoError) throw videoError;
  if (!video) {
    return { response: NextResponse.json({ error: "Lesson not found." }, { status: 404 }) };
  }

  const { data: product, error: productError } = await supabase
    .from("products")
    .select("is_active, product_type, metadata")
    .eq("id", video.product_id)
    .maybeSingle();
  if (productError) throw productError;

  const { data: access, error: accessError } = await supabase
    .from("user_access")
    .select("expires_at")
    .eq("user_id", user.id)
    .eq("product_id", video.product_id)
    .eq("is_active", true)
    .maybeSingle();
  if (accessError) throw accessError;

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  const isFreeCourse =
    product?.is_active === true &&
    product.product_type === "course" &&
    product.metadata?.is_free === true;
  const isAdmin = profile?.role === "admin";
  const admin = createAdminClient();
  const hasScholarshipAccess =
    await hasCourseScholarship(admin, user.id, video.product_id) ||
    await hasLessonScholarship(admin, user.id, video.id);
  const hasActiveAccess =
    !!access &&
    (!access.expires_at || new Date(access.expires_at).getTime() > Date.now());

  if (!isFreeCourse && !hasActiveAccess && !hasScholarshipAccess && !isAdmin) {
    return { response: NextResponse.json({ error: "You do not have access to this lesson." }, { status: 403 }) };
  }

  return { supabase, user };
}

async function addAuthorNames(comments: LessonCommentRow[]) {
  if (comments.length === 0) return [];

  const admin = createAdminClient();
  const userIds = Array.from(new Set(comments.map((comment) => comment.user_id)));
  const names = new Map<string, string>();
  const resolveName = (metadata: Record<string, unknown> | undefined) => {
    const fullName = metadata?.full_name;
    if (typeof fullName === "string" && fullName.trim()) return fullName.trim();

    const name = metadata?.name;
    if (typeof name === "string" && name.trim()) return name.trim();

    const firstName = typeof metadata?.first_name === "string" ? metadata.first_name.trim() : "";
    const lastName = typeof metadata?.last_name === "string" ? metadata.last_name.trim() : "";
    return [firstName, lastName].filter(Boolean).join(" ");
  };

  for (let offset = 0; offset < userIds.length; offset += PAGE_SIZE) {
    const { data, error } = await admin
      .from("users")
      .select("id, full_name")
      .in("id", userIds.slice(offset, offset + PAGE_SIZE));
    if (error) throw error;
    for (const profile of data || []) {
      if (profile.full_name?.trim()) names.set(profile.id, profile.full_name.trim());
    }
  }

  const usersWithoutProfileNames = userIds.filter((userId) => !names.has(userId));
  const authUsers = await Promise.all(
    usersWithoutProfileNames.map(async (userId) => {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error) throw error;
      return { userId, name: resolveName(data.user?.user_metadata) };
    }),
  );
  for (const { userId, name } of authUsers) {
    if (name) names.set(userId, name);
  }

  return comments.map((comment) => ({
    ...comment,
    author_name: names.get(comment.user_id) || "Name unavailable",
  }));
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { videoId: string } },
) {
  try {
    const viewer = await requireLessonViewer(params.videoId);
    if ("response" in viewer) return viewer.response;

    const comments: LessonCommentRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await viewer.supabase
        .from("lesson_comments")
        .select("id, video_id, user_id, body, created_at")
        .eq("video_id", params.videoId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;
      if (!data) throw new Error("Supabase returned no lesson comment list.");

      comments.push(...data);
      if (data.length < PAGE_SIZE) break;
    }

    return NextResponse.json(
      { comments: await addAuthorNames(comments) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Unable to load lesson comments:", error);
    return NextResponse.json({ error: "Unable to load lesson comments." }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { videoId: string } },
) {
  try {
    const viewer = await requireLessonViewer(params.videoId);
    if ("response" in viewer) return viewer.response;

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter a valid comment." }, { status: 400 });
    }

    const commentBody =
      typeof payload === "object" && payload !== null && "body" in payload
        ? payload.body
        : undefined;
    const body = typeof commentBody === "string" ? commentBody.trim() : "";
    if (!body || body.length > COMMENT_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Comments must be between 1 and ${COMMENT_MAX_LENGTH} characters.` },
        { status: 400 },
      );
    }

    const { data: comment, error: insertError } = await viewer.supabase
      .from("lesson_comments")
      .insert({ video_id: params.videoId, user_id: viewer.user.id, body })
      .select("id, video_id, user_id, body, created_at")
      .single();
    if (insertError) throw insertError;

    const [savedComment] = await addAuthorNames([comment]);
    return NextResponse.json({ comment: savedComment }, { status: 201 });
  } catch (error) {
    console.error("Unable to add lesson comment:", error);
    return NextResponse.json({ error: "Unable to add lesson comment." }, { status: 500 });
  }
}
