"use client";

import { useEffect, useMemo, useState } from "react";
import { CldUploadWidget } from "next-cloudinary";
import {
  Check,
  Film,
  Globe,
  Loader2,
  Plus,
  Save,
  Trash2,
  Video,
  Instagram,
  Facebook,
  Youtube,
  Music2,
  Send,
  Mail,
  Eye,
  History,
} from "lucide-react";
import { createBrowserClient } from "@/lib/supabase";

interface ShortItem {
  id: string;
  title: string;
  description: string;
  type: "short";
  video_url: string;
  source: "youtube" | "video";
  thumbnail_url?: string;
}

interface SocialItem {
  id: string;
  label: string;
  href: string;
  platform: "youtube" | "instagram" | "facebook" | "tiktok" | "telegram" | "custom";
}

const SUPABASE_KEY = "marketing_content";

const defaultShorts: ShortItem[] = [];
const defaultSocialLinks: SocialItem[] = [];

const createId = () => Math.random().toString(36).slice(2, 10);

const getUploadUrlFromResult = (result: any): string | null => {
  if (!result) return null;
  const nestedInfo = result?.info ?? result;
  const secureUrl = nestedInfo?.secure_url || result?.secure_url || nestedInfo?.url || result?.url;
  return secureUrl || null;
};

const getSafePreviewHtml = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(iframe|object|embed|form|input|button|textarea|select)\b[^>]*>/gi, "")
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(["']).*?\1/gi, "")
    .replace(/(?:href|src)\s*=\s*(["'])\s*javascript:[\s\S]*?\1/gi, "")
    .slice(0, 250000);

function getPlatformIcon(platform: SocialItem["platform"]) {
  switch (platform) {
    case "youtube": return Youtube;
    case "instagram": return Instagram;
    case "facebook": return Facebook;
    case "tiktok": return Music2;
    case "telegram": return Send;
    default: return Globe;
  }
}

export function MarketingTab() {
  const [shorts, setShorts] = useState<ShortItem[]>([]);
  const [socialLinks, setSocialLinks] = useState<SocialItem[]>([]);
  const [shortDraft, setShortDraft] = useState({
    title: "",
    description: "",
    video_url: "",
    source: "youtube" as "youtube" | "video",
    thumbnail_url: "",
  });
  const [socialDraft, setSocialDraft] = useState({
    label: "",
    href: "",
    platform: "custom" as SocialItem["platform"],
  });
  const [isLoading, setIsLoading] = useState(false);
  const [notification, setNotification] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [campaignView, setCampaignView] = useState<"compose" | "history">("compose");
  const [campaignType, setCampaignType] = useState<"announcement" | "marketing">("announcement");
  const [subject, setSubject] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [htmlBody, setHtmlBody] = useState("");
  const [textBody, setTextBody] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [excludedCount, setExcludedCount] = useState<number | null>(null);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [isCampaignBusy, setIsCampaignBusy] = useState(false);
  const [showSendConfirmation, setShowSendConfirmation] = useState(false);

  useEffect(() => {
    const loadContent = async () => {
      try {
        const supabase = createBrowserClient();
        const { data, error } = await supabase
          .from("site_content")
          .select("value")
          .eq("key", SUPABASE_KEY)
          .maybeSingle();

        if (error && error.code !== "PGRST116") throw error;

        const content = data?.value ?? { shorts: defaultShorts, socialLinks: defaultSocialLinks };
        if (Array.isArray(content.shorts) && content.shorts.length) setShorts(content.shorts);
        if (Array.isArray(content.socialLinks) && content.socialLinks.length) setSocialLinks(content.socialLinks);
      } catch (error) {
        console.error("Failed to load marketing content:", error);
      }
    };

    loadContent();
  }, []);

  const loadCampaigns = async () => {
    const response = await fetch("/api/admin/email-campaigns", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to load campaigns.");
    setCampaigns(result.campaigns || []);
  };

  useEffect(() => {
    void loadCampaigns().catch((error) => {
      setNotification({ type: "error", message: error instanceof Error ? error.message : "Unable to load campaigns." });
    });
  }, []);

  useEffect(() => {
    if (campaignView !== "history") return;
    const timer = window.setInterval(() => {
      void loadCampaigns().catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [campaignView]);

  const previewRecipients = async () => {
    setIsCampaignBusy(true);
    try {
      const response = await fetch("/api/admin/email-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", campaignType }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to preview recipients.");
      setRecipientCount(result.recipientCount);
      setExcludedCount(result.excludedCount);
      setNotification({ type: "success", message: `${result.recipientCount} recipients are eligible.` });
    } catch (error) {
      setNotification({ type: "error", message: error instanceof Error ? error.message : "Unable to preview recipients." });
    } finally {
      setIsCampaignBusy(false);
    }
  };

  const sendTestEmail = async () => {
    setIsCampaignBusy(true);
    try {
      const response = await fetch("/api/admin/email-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", campaignType, subject, previewText, htmlBody, textBody, testEmail }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to send test email.");
      setNotification({ type: "success", message: "Test email accepted by Resend." });
    } catch (error) {
      setNotification({ type: "error", message: error instanceof Error ? error.message : "Unable to send test email." });
    } finally {
      setIsCampaignBusy(false);
    }
  };

  const launchCampaign = async () => {
    setIsCampaignBusy(true);
    setShowSendConfirmation(false);
    try {
      const response = await fetch("/api/admin/email-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", confirm: true, campaignType, subject, previewText, htmlBody, textBody }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to launch campaign.");
      setNotification({ type: "success", message: `Campaign queued for ${result.recipientCount} recipients.` });
      await loadCampaigns();
      setRecipientCount(result.recipientCount);
      setCampaignView("history");
    } catch (error) {
      setNotification({ type: "error", message: error instanceof Error ? error.message : "Unable to launch campaign." });
    } finally {
      setIsCampaignBusy(false);
    }
  };

  const persistContent = async (nextShorts: ShortItem[], nextLinks: SocialItem[]) => {
    const supabase = createBrowserClient();
    const payload = {
      key: SUPABASE_KEY,
      value: { shorts: nextShorts, socialLinks: nextLinks },
      updated_at: new Date().toISOString(),
    };

    try {
      const { data: existingRow, error: selectError } = await supabase
        .from("site_content")
        .select("id")
        .eq("key", SUPABASE_KEY)
        .maybeSingle();

      if (selectError && selectError.code !== "PGRST116") {
        throw selectError;
      }

      const upsertResult = existingRow
        ? await supabase
            .from("site_content")
            .update(payload)
            .eq("id", existingRow.id)
            .select()
        : await supabase
            .from("site_content")
            .insert(payload)
            .select();

      if (upsertResult.error) throw upsertResult.error;
      return upsertResult.data;
    } catch (error) {
      console.error("Marketing save failed:", error);
      throw error;
    }
  };

  const saveShorts = (nextShorts: ShortItem[]) => {
    setShorts(nextShorts);
  };

  const saveSocialLinks = (nextLinks: SocialItem[]) => {
    setSocialLinks(nextLinks);
  };

  const addShort = async () => {
    const finalUrl = shortDraft.video_url.trim();
    if (!shortDraft.title.trim() || !finalUrl) {
      setNotification({ type: "error", message: "Please add a title and video URL." });
      return;
    }

    const nextShort: ShortItem = {
      id: createId(),
      title: shortDraft.title.trim(),
      description: shortDraft.description.trim(),
      type: "short",
      video_url: finalUrl,
      source: shortDraft.source,
      thumbnail_url: shortDraft.thumbnail_url.trim(),
    };

    const nextShorts = [nextShort, ...shorts];
    const nextLinks = socialLinks;
    saveShorts(nextShorts);
    setShortDraft({ title: "", description: "", video_url: "", source: "youtube", thumbnail_url: "" });

    try {
      await persistContent(nextShorts, nextLinks);
      setNotification({ type: "success", message: "Market short added and saved." });
    } catch {
      setNotification({ type: "error", message: "Short was not saved. Please retry." });
    }
  };

  const addSocialLink = async () => {
    const finalHref = socialDraft.href.trim();
    const finalLabel = socialDraft.label.trim();

    if (!finalHref || !finalLabel) {
      setNotification({ type: "error", message: "Please add both a label and a URL." });
      return;
    }

    const nextLink: SocialItem = {
      id: createId(),
      label: finalLabel,
      href: finalHref,
      platform: socialDraft.platform,
    };

    const nextLinks = [nextLink, ...socialLinks];
    const nextShorts = shorts;
    saveSocialLinks(nextLinks);
    setSocialDraft({ label: "", href: "", platform: "custom" });

    try {
      await persistContent(nextShorts, nextLinks);
      setNotification({ type: "success", message: "Social link added and saved." });
    } catch {
      setNotification({ type: "error", message: "Social link was not saved. Please retry." });
    }
  };

  const removeShort = async (id: string) => {
    const nextShorts = shorts.filter((item) => item.id !== id);
    saveShorts(nextShorts);

    try {
      await persistContent(nextShorts, socialLinks);
      setNotification({ type: "success", message: "Market short removed and saved." });
    } catch {
      setNotification({ type: "error", message: "Removal update failed. Please retry." });
    }
  };

  const removeSocialLink = async (id: string) => {
    const nextLinks = socialLinks.filter((item) => item.id !== id);
    saveSocialLinks(nextLinks);

    try {
      await persistContent(shorts, nextLinks);
      setNotification({ type: "success", message: "Social link removed and saved." });
    } catch {
      setNotification({ type: "error", message: "Removal update failed. Please retry." });
    }
  };

  const handleUploadSuccess = (result: any) => {
    const uploadedUrl = getUploadUrlFromResult(result);
    if (!uploadedUrl) {
      setNotification({ type: "error", message: "Upload completed but the video URL could not be read." });
      return;
    }

    setShortDraft((prev) => ({
      ...prev,
      video_url: uploadedUrl,
      source: uploadedUrl.includes("youtube.com") || uploadedUrl.includes("youtu.be") ? "youtube" : "video",
    }));
    setNotification({ type: "success", message: "Upload ready. Add the short to save it." });
  };

  const handleSave = async () => {
    setIsLoading(true);
    try {
      const cleanShorts = Array.isArray(shorts) ? shorts : [];
      const cleanLinks = Array.isArray(socialLinks) ? socialLinks : [];
      await persistContent(cleanShorts, cleanLinks);
      setNotification({ type: "success", message: "Marketing content saved successfully." });
    } catch (error) {
      console.error("Marketing save error:", error);
      setNotification({ type: "error", message: "Something went wrong while saving. Check Supabase table permissions or row values." });
    } finally {
      setTimeout(() => setIsLoading(false), 500);
    }
  };

  const socialPreview = useMemo(() => socialLinks.slice(0, 6), [socialLinks]);

  return (
    <div className="space-y-6">
      <div className="dark-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-bold text-white"><Mail className="h-6 w-6 text-gold-400" /> Email Campaigns</h2>
            <p className="mt-1 text-gray-400">Compose, test, and send bulk email to registered users.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setCampaignView("compose")} className={`rounded-xl px-4 py-2 text-sm font-bold ${campaignView === "compose" ? "bg-gold-500 text-dark-950" : "bg-dark-800 text-gray-300"}`}>Compose</button>
            <button type="button" onClick={() => setCampaignView("history")} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${campaignView === "history" ? "bg-gold-500 text-dark-950" : "bg-dark-800 text-gray-300"}`}><History className="h-4 w-4" /> History</button>
          </div>
        </div>

        {campaignView === "compose" ? (
          <div className="grid gap-6 xl:grid-cols-2">
            <div className="space-y-4">
              <label className="block space-y-2 text-sm text-gray-400">
                Message type
                <select value={campaignType} onChange={(event) => setCampaignType(event.target.value as "announcement" | "marketing")} className="dark-input w-full">
                  <option value="announcement">Service announcement</option>
                  <option value="marketing">Marketing campaign</option>
                </select>
              </label>
              {campaignType === "marketing" && (
                <p className="rounded-xl border border-gold-500/20 bg-gold-500/10 p-3 text-xs text-gold-300">
                  Marketing email is limited to users with recorded consent and will include an unsubscribe link.
                </p>
              )}
              <label className="block space-y-2 text-sm text-gray-400">
                Subject
                <input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} className="dark-input w-full" placeholder="Platform update" />
              </label>
              <label className="block space-y-2 text-sm text-gray-400">
                Preview text
                <input value={previewText} maxLength={250} onChange={(event) => setPreviewText(event.target.value)} className="dark-input w-full" placeholder="Short summary shown in inbox previews" />
              </label>
              <label className="block space-y-2 text-sm text-gray-400">
                HTML email message
                <textarea value={htmlBody} maxLength={250000} onChange={(event) => setHtmlBody(event.target.value)} className="dark-input min-h-52 w-full" placeholder="<h1>Hello traders</h1><p>Write your message...</p>" />
              </label>
              <label className="block space-y-2 text-sm text-gray-400">
                Plain-text fallback
                <textarea value={textBody} maxLength={50000} onChange={(event) => setTextBody(event.target.value)} className="dark-input min-h-32 w-full" placeholder="Plain-text version" />
              </label>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <input value={testEmail} maxLength={254} onChange={(event) => setTestEmail(event.target.value)} className="dark-input w-full" type="email" placeholder="Test recipient email" />
                <button type="button" onClick={() => void sendTestEmail()} disabled={isCampaignBusy || !subject.trim() || !htmlBody.trim()} className="flex items-center justify-center gap-2 rounded-xl border border-gold-500/30 px-4 py-3 font-bold text-gold-300 disabled:opacity-50"><Send className="h-4 w-4" /> Test Email</button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-gray-300"><Eye className="h-4 w-4 text-gold-400" /> HTML preview</div>
              <div className="min-h-[420px] overflow-auto rounded-xl border border-dark-700 bg-white p-5 text-dark-950">
                {htmlBody ? <div dangerouslySetInnerHTML={{ __html: getSafePreviewHtml(htmlBody) }} /> : <p className="text-gray-400">Your email preview will appear here.</p>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dark-800 bg-dark-950/60 p-4">
                <div>
                  <p className="text-sm font-bold text-white">{recipientCount === null ? "Recipient count not checked" : `${recipientCount} eligible recipients`}</p>
                  {excludedCount !== null && <p className="text-xs text-gray-500">{excludedCount} excluded by consent or suppression</p>}
                </div>
                <button type="button" onClick={() => void previewRecipients()} disabled={isCampaignBusy} className="rounded-xl border border-dark-700 px-4 py-2 text-sm font-bold text-gray-300 hover:border-gold-500/40">Check recipients</button>
              </div>
              <button type="button" onClick={() => setShowSendConfirmation(true)} disabled={isCampaignBusy || recipientCount === null || recipientCount < 1 || !subject.trim() || !htmlBody.trim()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 px-5 py-3 font-bold text-dark-950 disabled:opacity-50"><Send className="h-4 w-4" /> Review and Send</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {campaigns.map((campaign) => (
              <div key={campaign.id} className="grid gap-3 rounded-xl border border-dark-800 bg-dark-950/60 p-4 md:grid-cols-[1fr_auto]">
                <div>
                  <p className="font-bold text-white">{campaign.subject}</p>
                  <p className="mt-1 text-xs text-gray-500">{campaign.campaign_type} · {new Date(campaign.created_at).toLocaleString()}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                  <span className="text-gray-400">Queued <b className="ml-1 text-white">{campaign.queued_count || 0}</b></span>
                  <span className="text-gray-400">Accepted <b className="ml-1 text-white">{campaign.accepted_count || 0}</b></span>
                  <span className="text-gray-400">Delivered <b className="ml-1 text-white">{campaign.delivered_count || 0}</b></span>
                  <span className="text-gray-400">Bounced <b className="ml-1 text-white">{campaign.bounced_count || 0}</b></span>
                  <span className="text-gray-400">Failed <b className="ml-1 text-white">{campaign.failed_count || 0}</b></span>
                </div>
              </div>
            ))}
            {campaigns.length === 0 && <p className="py-10 text-center text-gray-500">No campaigns sent yet.</p>}
          </div>
        )}

        {showSendConfirmation && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
            <div className="w-full max-w-md space-y-5 rounded-2xl border border-dark-700 bg-dark-900 p-6">
              <h3 className="text-xl font-bold text-white">Confirm email campaign</h3>
              <p className="text-sm text-gray-400">Send <b className="text-white">{subject}</b> to <b className="text-white">{recipientCount}</b> eligible registered users?</p>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowSendConfirmation(false)} className="rounded-xl border border-dark-700 px-4 py-2 text-gray-300">Cancel</button>
                <button type="button" onClick={() => void launchCampaign()} disabled={isCampaignBusy} className="rounded-xl bg-gold-500 px-4 py-2 font-bold text-dark-950">Confirm and Send</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Marketing Content</h2>
          <p className="text-gray-400 mt-1">Manage homepage market shorts and the social media marquee.</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold px-5 py-3 rounded-xl flex items-center gap-2 transition-all"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save changes
        </button>
      </div>

      {notification && (
        <div className={`p-4 rounded-xl flex items-center gap-3 ${notification.type === "success" ? "bg-green-500/10 text-green-400 border border-green-500/20" : "bg-red-500/10 text-red-400 border border-red-500/20"}`}>
          {notification.type === "success" ? <Check className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
          {notification.message}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="dark-card p-6 space-y-5">
          <div className="flex items-center gap-3 text-gold-400">
            <Video className="w-5 h-5" />
            <h3 className="text-lg font-bold text-white">Market Shorts</h3>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Title</label>
              <input
                type="text"
                value={shortDraft.title}
                onChange={(e) => setShortDraft({ ...shortDraft, title: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="Trading insight"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Description</label>
              <input
                type="text"
                value={shortDraft.description}
                onChange={(e) => setShortDraft({ ...shortDraft, description: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="Short summary"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Video URL</label>
              <input
                type="url"
                value={shortDraft.video_url}
                onChange={(e) => setShortDraft({ ...shortDraft, video_url: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="https://youtube.com/embed/... or direct video URL"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-gray-400">or upload a short video</span>
              <CldUploadWidget
                uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "logic_traders_unsigned"}
                onSuccess={handleUploadSuccess}
                options={{ sources: ["local", "url", "camera"], multiple: false, resourceType: "video" }}
              >
                {({ open }) => (
                  <button
                    type="button"
                    onClick={() => open()}
                    className="bg-dark-900 border border-dark-700 hover:border-gold-500/50 text-white px-4 py-2 rounded-xl text-sm font-medium transition-all"
                  >
                    Upload video
                  </button>
                )}
              </CldUploadWidget>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Thumbnail URL (optional)</label>
              <input
                type="url"
                value={shortDraft.thumbnail_url}
                onChange={(e) => setShortDraft({ ...shortDraft, thumbnail_url: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="https://example.com/thumb.jpg"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Source</label>
              <select
                value={shortDraft.source}
                onChange={(e) => setShortDraft({ ...shortDraft, source: e.target.value as "youtube" | "video" })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
              >
                <option value="youtube">YouTube embed</option>
                <option value="video">Direct video</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void addShort()}
              className="bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold px-5 py-3 rounded-xl flex items-center gap-2 transition-all"
            >
              <Plus className="w-4 h-4" />
              Add short
            </button>
          </div>

          <div className="space-y-3 pt-4 border-t border-dark-800">
            {shorts.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-dark-800 bg-dark-950/60 p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-white font-medium">
                    <Film className="w-4 h-4 text-gold-400" />
                    <span>{item.title}</span>
                  </div>
                  <p className="text-sm text-gray-400 mt-1 break-all">{item.video_url}</p>
                </div>
                <button type="button" onClick={() => removeShort(item.id)} className="text-red-400 hover:text-red-300 transition-colors">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="dark-card p-6 space-y-5">
          <div className="flex items-center gap-3 text-gold-400">
            <Globe className="w-5 h-5" />
            <h3 className="text-lg font-bold text-white">Social Media Marquee</h3>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Label</label>
              <input
                type="text"
                value={socialDraft.label}
                onChange={(e) => setSocialDraft({ ...socialDraft, label: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="YouTube"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Link</label>
              <input
                type="url"
                value={socialDraft.href}
                onChange={(e) => setSocialDraft({ ...socialDraft, href: e.target.value })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
                placeholder="https://..."
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-400">Platform</label>
              <select
                value={socialDraft.platform}
                onChange={(e) => setSocialDraft({ ...socialDraft, platform: e.target.value as SocialItem["platform"] })}
                className="w-full bg-dark-900 border border-dark-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-gold-500/50"
              >
                <option value="youtube">YouTube</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
                <option value="tiktok">TikTok</option>
                <option value="telegram">Telegram</option>
                <option value="custom">Custom</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void addSocialLink()}
              className="bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold px-5 py-3 rounded-xl flex items-center gap-2 transition-all"
            >
              <Plus className="w-4 h-4" />
              Add social link
            </button>
          </div>

          <div className="space-y-3 pt-4 border-t border-dark-800">
            {socialPreview.map((item) => {
              const Icon = getPlatformIcon(item.platform);
              return (
                <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-dark-800 bg-dark-950/60 p-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-full border border-gold-500/20 bg-gold-500/10 p-2">
                      <Icon className="w-4 h-4 text-gold-400" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">{item.label}</p>
                      <p className="text-xs text-gray-400 truncate">{item.href}</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => removeSocialLink(item.id)} className="text-red-400 hover:text-red-300 transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
