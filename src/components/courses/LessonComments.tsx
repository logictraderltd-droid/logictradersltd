"use client";

import { FormEvent, useEffect, useState } from "react";
import { Loader2, MessageSquare, Send } from "lucide-react";

interface LessonComment {
  id: string;
  body: string;
  author_name: string;
  created_at: string;
}

const COMMENT_MAX_LENGTH = 2000;

export function LessonComments({ videoId }: { videoId: string }) {
  const [comments, setComments] = useState<LessonComment[]>([]);
  const [body, setBody] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;

    const loadComments = async () => {
      setIsLoading(true);
      setError(null);
      setLoadFailed(false);
      setComments([]);
      try {
        const response = await fetch(`/api/videos/${videoId}/comments`, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load lesson comments.");
        if (isCurrent) setComments(result.comments);
      } catch (loadError) {
        if (isCurrent) {
          setLoadFailed(true);
          setError(loadError instanceof Error ? loadError.message : "Unable to load lesson comments.");
        }
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    };

    void loadComments();
    return () => {
      isCurrent = false;
    };
  }, [videoId]);

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedBody = body.trim();
    if (!trimmedBody || isSending) return;

    setIsSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/videos/${videoId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: trimmedBody }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to add lesson comment.");
      setComments((current) => [result.comment, ...current]);
      setLoadFailed(false);
      setBody("");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to add lesson comment.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="dark-card relative isolate mt-6 p-6" aria-labelledby="lesson-comments-title">
      <div className="mb-5 flex items-center gap-3">
        <MessageSquare className="h-5 w-5 text-gold-400" />
        <h3 id="lesson-comments-title" className="text-xl font-bold text-white">Lesson comments</h3>
        <span className="text-sm text-gray-500">{comments.length}</span>
      </div>

      <form onSubmit={submitComment} className="space-y-3">
        <label htmlFor="lesson-comment" className="sr-only">Write a comment</label>
        <textarea
          id="lesson-comment"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={COMMENT_MAX_LENGTH}
          rows={4}
          placeholder="Share your thoughts about this lesson..."
          className="dark-input w-full resize-y"
          required
        />
        <div className="flex items-center justify-between gap-4">
          <span className="text-xs text-gray-500">{body.length}/{COMMENT_MAX_LENGTH}</span>
          <button type="submit" disabled={isSending || !body.trim()} className="gold-button flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50">
            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {isSending ? "Posting..." : "Post comment"}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}

      {isLoading ? (
        <div className="mt-6 flex items-center gap-2 text-sm text-gray-400" role="status">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading comments...
        </div>
      ) : loadFailed ? null : comments.length === 0 ? (
        <p className="mt-6 text-sm text-gray-400">No comments yet. Be the first to comment.</p>
      ) : (
        <ul className="mt-6 divide-y divide-dark-700 overflow-hidden rounded-lg">
          {comments.map((comment) => (
            <li key={comment.id} className="bg-dark-900 px-3 py-4">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-white">{comment.author_name}</span>
                <time dateTime={comment.created_at} className="text-xs text-gray-300">
                  {new Date(comment.created_at).toLocaleString()}
                </time>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-white/90">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
