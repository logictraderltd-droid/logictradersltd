"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  TrendingUp,
  BookOpen,
  Bell,
  Bot,
  CreditCard,
  User,
  LogOut,
  ChevronRight,
  ExternalLink,
  Clock,
  ArrowRight,
  Menu,
  Plus,
  Download,
  FileText,
  Target,
  AlertTriangle,
  Check,
  XCircle,
  Save,
  KeyRound,
} from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { createBrowserClient } from "@/lib/supabase"; // Updated import
import { InlineVideo } from "@/components/InlineVideo";
import { Sidebar } from "@/components/dashboard/Sidebar";
import {
  User as SupabaseUser,
  Course,
  Subscription,
  TradingBot,
  TradingSignal,
  Order,
} from "@/types";

interface DashboardData {
  courses: Course[];
  subscriptions: Subscription[];
  bots: (TradingBot & {
    manual_delivery_status?: string | null;
    private_delivery_url?: string | null;
  })[];
  recentSignals: TradingSignal[];
  paymentHistory: Order[];
}

interface ManualPaymentRequestSummary {
  id: string;
  method: "mobile_money" | "binance";
  amount_minor: number;
  currency: "RWF" | "USDT";
  display_amount_minor: number;
  display_currency: "USD" | "RWF" | "USDT";
  transaction_reference: string | null;
  status: "pending" | "verifying" | "paid" | "rejected";
  rejection_reason: string | null;
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`dark-card p-6 border border-gold-500/10 backdrop-blur-sm ${className}`}>{children}</div>;
}

function DashboardContent() {
  const router = useRouter();
  const { user, profile, isAuthenticated, isLoading: authLoading, logout, refreshUser } = useAuth();
  const searchParams = useSearchParams();
  const [data, setData] = useState<DashboardData>({
    courses: [],
    subscriptions: [],
    bots: [],
    recentSignals: [],
    paymentHistory: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: "" });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [passwordForm, setPasswordForm] = useState({ password: "", confirmPassword: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});
  const [referenceSaving, setReferenceSaving] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState("");
  const [deliveryConfirmationSaving, setDeliveryConfirmationSaving] = useState<string | null>(null);
  const [deliveryConfirmationError, setDeliveryConfirmationError] = useState<{ orderId: string; message: string } | null>(null);
  const [botDownloadSaving, setBotDownloadSaving] = useState<string | null>(null);
  const [botDownloadError, setBotDownloadError] = useState<{ productId: string; message: string } | null>(null);

  useEffect(() => {
    setProfileForm({
      fullName: user?.full_name ?? profile?.full_name ?? [profile?.first_name, profile?.last_name].filter(Boolean).join(" "),
    });
  }, [profile, user?.full_name]);

  // Redirect if not authenticated
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push("/login?redirect=/dashboard");
    }
  }, [authLoading, isAuthenticated, router]);

  // Handle Payment Success Verification
  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    const sessionId = searchParams.get("session_id");

    if (paymentStatus === "success" && sessionId) {
      console.log("🔄 Verifying payment...", sessionId);
      fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      })
        .then(async (res) => {
          if (res.ok) {
            console.log("✅ Payment verified!");
            // Hard navigate to clean URL to stop loop and refresh data
            window.location.href = "/dashboard";
          } else {
            console.error("Payment verification failed");
          }
        });
    }
  }, [searchParams, router]);

  // Fetch dashboard data
  useEffect(() => {
    if (!user?.id) return;

    const fetchData = async () => {
      const supabase = createBrowserClient();

      try {
        // Fetch user's purchased courses
        const { data: accessRows, error: accessError } = await supabase
          .from("user_access")
          .select("product_id, expires_at, products!inner(product_type)")
          .eq("user_id", user.id)
          .eq("is_active", true);
        if (accessError) throw accessError;

        const activeAccess = (accessRows || []).filter((access: any) =>
          !access.expires_at || new Date(access.expires_at) > new Date()
        );
        const { data: scholarshipRows, error: scholarshipError } = await supabase
          .from("course_access_scholarships")
          .select("product_id, lesson_id")
          .eq("user_id", user.id)
          .is("revoked_at", null);
        if (scholarshipError) throw scholarshipError;
        const { data: deliveryRows, error: deliveryError } = await supabase
          .from("bot_delivery_requests")
          .select("order_id, product_id, status")
          .eq("user_id", user.id);
        if (deliveryError) throw deliveryError;

        const purchasedCourseIds = activeAccess.filter((access: any) => {
          const product = Array.isArray(access.products) ? access.products[0] : access.products;
          return product?.product_type === "course";
        }).map((access) => access.product_id);
        const scholarshipCourseIds = (scholarshipRows || [])
          .filter((scholarship) => scholarship.lesson_id === null)
          .map((scholarship) => scholarship.product_id);
        const courseIds = Array.from(new Set([...purchasedCourseIds, ...scholarshipCourseIds]));

        let courses: Course[] = [];
        if (courseIds.length > 0) {
          const { data: courseData } = await supabase
            .from("products")
            .select("*")
            .in("id", courseIds);
          courses = courseData || [];
        }
        const { data: freeCourseRows } = await supabase
          .from("products")
          .select("*")
          .eq("product_type", "course")
          .eq("is_active", true);
        for (const freeCourse of (freeCourseRows || []).filter((course: any) => course.metadata?.is_free === true)) {
          if (!courses.some((course) => course.id === freeCourse.id)) courses.push(freeCourse as Course);
        }

        // Fetch active subscriptions
        const { data: subscriptionsData } = await supabase
          .from("subscriptions")
          .select(`*, plan:products(*)`)
          .eq("user_id", user.id)
          .eq("status", "active")
          .gte("ends_at", new Date().toISOString());

        // Fetch purchased bots
        const botIds = activeAccess.filter((access: any) => {
          const product = Array.isArray(access.products) ? access.products[0] : access.products;
          return product?.product_type === "bot";
        }).map((access) => access.product_id);
        const manualDeliveryStatuses = ["pending_delivery", "delivered", "received"];
        const manualDeliveryRows = (deliveryRows || [])
          .filter((delivery: any) => manualDeliveryStatuses.includes(delivery.status));
        const manualBotIds = manualDeliveryRows
          .map((delivery: any) => delivery.product_id);
        const allBotIds = Array.from(new Set([...botIds, ...manualBotIds]));

        const manualDeliveryMaterialsByProduct = new Map<string, { status: string; link_url: string | null }>();
        if (manualDeliveryRows.length > 0) {
          try {
            const materialsResponse = await fetch("/api/dashboard/manual-bot-materials", { cache: "no-store" });
            const materialsResult = await materialsResponse.json();
            if (!materialsResponse.ok) throw new Error(materialsResult.error || "Unable to load private bot materials.");
            for (const material of materialsResult.materials || []) {
              manualDeliveryMaterialsByProduct.set(material.product_id, {
                status: material.status,
                link_url: material.link_url,
              });
            }
          } catch (materialsError) {
            console.error("Unable to load private manual bot materials:", materialsError);
          }
        }

        let bots: TradingBot[] = [];
        if (allBotIds.length > 0) {
          const { data: botData, error: botDataError } = await supabase
            .from("products")
            .select("*")
            .in("id", allBotIds);
          if (botDataError) throw botDataError;
          const { data: botLinks, error: botLinksError } = botIds.length
            ? await supabase
              .from("bot_links")
              .select("product_id, download_url, instructions")
              .in("product_id", botIds)
            : { data: [], error: null };
          if (botLinksError) throw botLinksError;
          const botLinksByProduct = new Map((botLinks || []).map((link: any) => [link.product_id, link]));
          bots = (botData || []).map((bot: any) => {
            const botLink = botLinksByProduct.get(bot.id);
            const manualDelivery = manualDeliveryMaterialsByProduct.get(bot.id);
            const deliveryStatus = manualDelivery?.status || manualDeliveryRows.find((row: any) => row.product_id === bot.id)?.status || null;
            return {
              ...bot,
              type: "bot",
              download_url: botLink?.download_url || undefined,
              setup_instructions: botLink?.instructions || undefined,
              manual_delivery_status: deliveryStatus,
              private_delivery_url: manualDelivery?.link_url || null,
            };
          });
        }

        // Fetch signals
        let signals: TradingSignal[] = [];
        const signalIds = activeAccess.filter((access: any) => {
          const product = Array.isArray(access.products) ? access.products[0] : access.products;
          return product?.product_type === "signal";
        }).map((access) => access.product_id);
        if (signalIds.length > 0) {
          const { data: signalsData } = await supabase
            .from("signals")
            .select("*")
            .eq("status", "active")
            .in("plan_id", signalIds)
            .order("created_at", { ascending: false })
            .limit(5);
          signals = (signalsData || []).map((signal: any) => ({ ...signal, symbol: signal.pair, result: null }));
        }

        // Fetch history
        const { data: ordersData } = await supabase
          .from("orders")
          .select(`*, product:products(*)`)
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(5);
        const deliveryStatusByOrder = new Map((deliveryRows || []).map((row: any) => [row.order_id, row.status]));
        const orderIds = (ordersData || []).map((order: any) => order.id);
        const { data: paymentRequestRows, error: paymentRequestError } = orderIds.length
          ? await supabase
            .from("manual_payment_requests")
            .select("id, order_id, method, amount_minor, currency, display_amount_minor, display_currency, transaction_reference, status, rejection_reason")
            .in("order_id", orderIds)
          : { data: [], error: null };
        if (paymentRequestError) throw paymentRequestError;
        const paymentRequestByOrder = new Map((paymentRequestRows || []).map((row: any) => [row.order_id, row]));
        const { data: lmbtechPaymentRows, error: lmbtechPaymentError } = orderIds.length
          ? await supabase
            .from("lmbtech_payment_requests")
            .select("order_id, reference_id, payment_method, amount_rwf, status")
            .in("order_id", orderIds)
          : { data: [], error: null };
        if (lmbtechPaymentError) throw lmbtechPaymentError;
        const lmbtechPaymentByOrder = new Map((lmbtechPaymentRows || []).map((row: any) => [row.order_id, row]));

        setData({
          courses,
          subscriptions: subscriptionsData || [],
          bots,
          recentSignals: signals,
          paymentHistory: (ordersData || []).map((order: any) => ({
            ...order,
            amount: Number(order.amount ?? (Number(order.amount_cents ?? 0) / 100)),
            currency: order.currency || order.product?.currency || "USD",
            product_type: order.product_type ?? order.product?.product_type ?? "course",
            delivery_status: deliveryStatusByOrder.get(order.id) ?? null,
            manual_payment_request: paymentRequestByOrder.get(order.id) ?? null,
            lmbtech_payment_request: lmbtechPaymentByOrder.get(order.id) ?? null,
          })),
        });
      } catch (error) {
        console.error("Error fetching dashboard data:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [user?.id]);

  const submitPaymentReference = async (requestId: string, orderId: string) => {
    const transactionReference = paymentReferences[requestId]?.trim() || "";
    if (transactionReference.length < 3 || transactionReference.length > 120) {
      setReferenceError("Enter a transaction reference between 3 and 120 characters.");
      return;
    }
    setReferenceSaving(requestId);
    setReferenceError("");
    try {
      const response = await fetch("/api/payments/manual/reference", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, transactionReference }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to submit reference.");
      setData((current) => ({
        ...current,
        paymentHistory: current.paymentHistory.map((order) =>
          order.id === orderId && order.manual_payment_request
            ? {
              ...order,
              manual_payment_request: {
                ...order.manual_payment_request,
                transaction_reference: transactionReference,
              },
            }
            : order,
        ),
      }));
    } catch (error) {
      console.error("Unable to submit payment reference:", error);
      setReferenceError(error instanceof Error ? error.message : "Unable to submit reference.");
    } finally {
      setReferenceSaving(null);
    }
  };

  const confirmBotDeliveryReceived = async (orderId: string) => {
    setDeliveryConfirmationSaving(orderId);
    setDeliveryConfirmationError(null);
    try {
      const response = await fetch("/api/bot-deliveries/confirm-received", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to confirm bot delivery.");
      setData((current) => ({
        ...current,
        bots: (() => {
          const order = current.paymentHistory.find((item) => item.id === orderId);
          if (!order?.product || current.bots.some((bot) => bot.id === order.product_id)) return current.bots;
          return [...current.bots, { ...order.product, type: "bot" as const }];
        })(),
        paymentHistory: current.paymentHistory.map((order) =>
          order.id === orderId ? { ...order, delivery_status: "received" } : order
        ),
      }));
    } catch (error) {
      console.error("Unable to confirm bot delivery:", error);
      setDeliveryConfirmationError({
        orderId,
        message: error instanceof Error ? error.message : "Unable to confirm bot delivery.",
      });
    } finally {
      setDeliveryConfirmationSaving(null);
    }
  };

  const downloadBot = async (productId: string) => {
    setBotDownloadSaving(productId);
    setBotDownloadError(null);
    const downloadWindow = window.open("about:blank", "_blank");

    try {
      const tokenResponse = await fetch(`/api/downloads/${productId}`);
      const tokenResult = await tokenResponse.json();
      if (!tokenResponse.ok) throw new Error(tokenResult.error || "Unable to prepare the bot download.");

      const downloadResponse = await fetch(`/api/downloads/${productId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenResult.token }),
      });
      const downloadResult = await downloadResponse.json();
      if (!downloadResponse.ok) throw new Error(downloadResult.error || "Unable to start the bot download.");
      if (!downloadResult.downloadUrl) throw new Error("This bot does not have a download link configured.");

      if (downloadWindow) {
        downloadWindow.opener = null;
        downloadWindow.location.href = downloadResult.downloadUrl;
      } else {
        window.location.assign(downloadResult.downloadUrl);
      }
    } catch (error) {
      downloadWindow?.close();
      console.error("Unable to download bot:", error);
      setBotDownloadError({
        productId,
        message: error instanceof Error ? error.message : "Unable to download bot.",
      });
    } finally {
      setBotDownloadSaving(null);
    }
  };

  const handleProfileSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    if (!profileForm.fullName.trim()) {
      setProfileMessage({ type: "error", text: "Full name is required." });
      return;
    }

    setProfileSaving(true);
    setProfileMessage(null);

    try {
      const response = await fetch("/api/auth/complete-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: profileForm.fullName.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save profile.");
      await refreshUser();
      setProfileMessage({ type: "success", text: "Profile saved." });
    } catch (error: any) {
      setProfileMessage({ type: "error", text: error.message || "Unable to save profile." });
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordMessage(null);

    if (passwordForm.password.length < 8) {
      setPasswordMessage({ type: "error", text: "Password must be at least 8 characters." });
      return;
    }
    if (passwordForm.password !== passwordForm.confirmPassword) {
      setPasswordMessage({ type: "error", text: "Passwords do not match." });
      return;
    }

    setPasswordSaving(true);
    try {
      const supabase = createBrowserClient();
      const { error } = await supabase.auth.updateUser({ password: passwordForm.password });
      if (error) throw error;
      setPasswordForm({ password: "", confirmPassword: "" });
      setPasswordMessage({ type: "success", text: "Password updated." });
    } catch (error: any) {
      setPasswordMessage({ type: "error", text: error.message || "Unable to update password." });
    } finally {
      setPasswordSaving(false);
    }
  };

  // Loading spinner for initial auth check only
  if (authLoading) {
    return (
      <div className="min-h-screen bg-dark-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="spinner" />
          <p className="text-gray-500 animate-pulse font-medium">Securing connection...</p>
        </div>
      </div>
    );
  }

  // Not authenticated
  if (!isAuthenticated || !user) {
    return null;
  }

  const hasActiveSubscription = data.subscriptions.length > 0;

  return (
    <div className="flex min-h-screen bg-dark-950 text-gray-100 font-sans selection:bg-gold-500/30">
      {/* Sidebar - Always visible once authenticated */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        counts={{
          courses: data.courses.length,
          bots: data.bots.length,
        }}
        hasActiveSubscription={hasActiveSubscription}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={logout}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden lg:ml-72 transition-all duration-300">

        {/* Mobile Header */}
        <header className="lg:hidden flex items-center justify-between p-4 bg-dark-950/80 backdrop-blur-md sticky top-0 z-30 border-b border-dark-800">
          <Link href="/" className="flex items-center space-x-2">
            <TrendingUp className="w-6 h-6 text-gold-500" />
            <span className="text-lg font-bold">LOGIC</span>
          </Link>
          <button onClick={() => setSidebarOpen(true)} className="p-2 text-gray-400">
            <Menu className="w-6 h-6" />
          </button>
        </header>

        {/* Dashboard Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8 scroll-smooth">
          <div className="max-w-7xl mx-auto space-y-8">
            {isLoading ? (
              <div className="flex-1 flex flex-col items-center justify-center py-20 gap-4">
                <div className="spinner" />
                <p className="text-gray-500 text-sm font-medium">Analyzing markets...</p>
              </div>
            ) : (
              <>
                {/* Page Header */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
                      <span className="text-gray-400 font-normal">Welcome back,</span>{" "}
                      <span className="gold-gradient-text">{profile?.first_name || "Trader"}</span>
                    </h1>
                    <p className="text-gray-400 mt-1">Here is what's happening with your portfolio today.</p>
                  </div>
                  <div className="flex items-center space-x-3 text-sm text-gray-500 bg-dark-900/50 px-4 py-2 rounded-full border border-dark-800">
                    <Clock className="w-4 h-4" />
                    <span>{new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                  </div>
                </motion.div>

                {/* Content Tabs */}
                <AnimatePresence mode="wait">
                  {activeTab === "overview" && (
                    <motion.div
                      key="overview"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="space-y-8"
                    >
                      {/* Stats Grid */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                        {[
                          { label: "Active Subs", value: data.subscriptions.length, icon: CreditCard, color: "text-blue-400", bg: "bg-blue-500/10" },
                          { label: "My Courses", value: data.courses.length, icon: BookOpen, color: "text-purple-400", bg: "bg-purple-500/10" },
                          { label: "Active Bots", value: data.bots.length, icon: Bot, color: "text-amber-400", bg: "bg-amber-500/10" },
                          { label: "Recent Signals", value: data.recentSignals.length, icon: Bell, color: "text-green-400", bg: "bg-green-500/10" },
                        ].map((stat, i) => (
                          <Card key={i} className="flex items-center space-x-4 hover:border-gold-500/30 transition-colors">
                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${stat.bg} ${stat.color}`}>
                              <stat.icon className="w-6 h-6" />
                            </div>
                            <div>
                              <p className="text-sm text-gray-400">{stat.label}</p>
                              <p className="text-2xl font-bold text-white">{stat.value}</p>
                            </div>
                          </Card>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                        {/* Recent Signals Section */}
                        <Card className="h-full">
                          <div className="flex items-center justify-between mb-6">
                            <h2 className="text-xl font-bold flex items-center gap-2">
                              <Bell className="w-5 h-5 text-gold-500" />
                              Latest Signals
                            </h2>
                            <button onClick={() => setActiveTab('signals')} className="text-sm text-gold-400 hover:text-gold-300 flex items-center">
                              View All <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="space-y-4">
                            {data.recentSignals.length > 0 ? (
                              data.recentSignals.map(signal => (
                                <div key={signal.id} className="p-4 rounded-xl bg-dark-900/50 border border-dark-800 flex justify-between items-center group hover:border-gold-500/20 transition-all">
                                  <div>
                                    <div className="flex items-center gap-2 mb-1">
                                      <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${signal.direction === 'buy' ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
                                        }`}>
                                        {signal.direction}
                                      </span>
                                      <span className="font-bold text-white">{signal.pair}</span>
                                    </div>
                                    <p className="text-sm text-gray-400">{signal.title}{signal.entry_price != null ? ` · Entry: ${signal.entry_price}` : ""}</p>
                                  </div>
                                  <div className="text-right">
                                    <span className={`text-sm font-medium ${signal.status === 'active' ? 'text-green-400' : 'text-gray-500'
                                      }`}>
                                      {(signal.status || "active").toUpperCase()}
                                    </span>
                                    <p className="text-xs text-gray-500 mt-1">
                                      {new Date(signal.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </p>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <div className="text-center py-8 text-gray-500">
                                No recent signals found.
                              </div>
                            )}
                          </div>
                        </Card>

                        {/* Quick Access / Courses */}
                        <Card className="h-full">
                          <div className="flex items-center justify-between mb-6">
                            <h2 className="text-xl font-bold flex items-center gap-2">
                              <BookOpen className="w-5 h-5 text-gold-500" />
                              My Learning
                            </h2>
                            <button onClick={() => setActiveTab('courses')} className="text-sm text-gold-400 hover:text-gold-300 flex items-center">
                              All Courses <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="space-y-4">
                            {data.courses.length > 0 ? (
                              data.courses.slice(0, 3).map(course => (
                                <Link key={course.id} href={`/dashboard/courses/${course.id}`} className="block">
                                  <div className="p-3 rounded-xl bg-dark-900/50 border border-dark-800 hover:border-gold-500/30 transition-all flex gap-4 items-center">
                                    <div className="w-16 h-16 rounded-lg bg-dark-800 overflow-hidden relative flex-shrink-0">
                                      {course.thumbnail_url ? (
                                        <img src={course.thumbnail_url} alt={course.name} className="w-full h-full object-cover" />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center bg-dark-800">
                                          <BookOpen className="w-6 h-6 text-gray-600" />
                                        </div>
                                      )}
                                    </div>
                                    <div>
                                      <h3 className="font-bold text-gray-200 line-clamp-1 group-hover:text-gold-400">{course.name}</h3>
                                      <p className="text-sm text-gray-500 line-clamp-1">{course.description}</p>
                                    </div>
                                  </div>
                                </Link>
                              ))
                            ) : (
                              <div className="text-center py-12 bg-dark-900/30 rounded-xl border border-dashed border-dark-700">
                                <BookOpen className="w-12 h-12 text-dark-700 mx-auto mb-3" />
                                <p className="text-gray-400">You haven't purchased any courses yet.</p>
                                <Link href="/courses" className="mt-4 inline-block text-gold-400 hover:text-gold-300 font-medium">
                                  Browse Courses
                                </Link>
                              </div>
                            )}
                          </div>
                        </Card>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Other Tabs Placeholders - You can extract these to components too */}
                {activeTab === "courses" && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <BookOpen className="w-6 h-6 text-gold-500" />
                        My Library
                      </h2>
                      <Link href="/courses" className="px-4 py-2 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-lg transition-colors flex items-center gap-2">
                        <Plus className="w-4 h-4" />
                        Browse Catalogue
                      </Link>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {data.courses.map(course => (
                        <Card key={course.id} className="group hover:-translate-y-1 transition-transform duration-300">
                          <div className="aspect-video rounded-lg bg-dark-800 mb-4 overflow-hidden relative">
                            {course.thumbnail_url && <img src={course.thumbnail_url} alt={course.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />}
                          </div>
                          <h3 className="text-xl font-bold mb-2 text-white group-hover:text-gold-400 transition-colors">{course.name}</h3>
                          <p className="text-gray-400 mb-4 line-clamp-2">{course.description}</p>
                          <Link href={`/dashboard/courses/${course.id}`} className="w-full py-2 bg-dark-800 hover:bg-gold-600 hover:text-dark-950 text-gray-300 rounded-lg flex items-center justify-center transition-colors font-medium">
                            Continue Learning
                          </Link>
                        </Card>
                      ))}
                      {data.courses.length === 0 && (
                        <div className="col-span-full py-12 text-center bg-dark-900/50 rounded-xl border border-dashed border-dark-800">
                          <BookOpen className="w-16 h-16 text-gray-700 mx-auto mb-4" />
                          <h3 className="text-xl font-bold text-gray-300 mb-2">No Courses Found</h3>
                          <p className="text-gray-500 mb-6">Start your learning journey today.</p>
                          <Link href="/courses" className="px-6 py-3 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-lg inline-flex items-center gap-2 transition-colors">
                            Browse Catalogue
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Signals Tab */}
                {activeTab === "signals" && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Bell className="w-6 h-6 text-gold-500" />
                        Trading Signals
                      </h2>
                      <Link href="/signals" className="px-4 py-2 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-lg transition-colors flex items-center gap-2">
                        <Plus className="w-4 h-4" />
                        Browse Signal Plans
                      </Link>
                    </div>

                    <div className="space-y-4">
                      {data.recentSignals.map((signal) => (
                        <Card key={signal.id} className="relative overflow-hidden group hover:border-gold-500/30 transition-all">
                          <div className="absolute top-0 right-0 p-4">
                            <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase border ${(signal.status || 'active') === 'active' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                              (signal.status || 'active') === 'closed' ? 'bg-gray-500/10 text-gray-400 border-gray-500/20' :
                                'bg-red-500/10 text-red-400 border-red-500/20'
                              }`}>
                              {signal.status || 'active'}
                            </span>
                          </div>

                          <div className="flex flex-col md:flex-row gap-6">
                            <div className="min-w-[150px]">
                              <div className="flex items-center gap-3 mb-2">
                                <div className={`w-1.5 h-12 rounded-full ${signal.direction === 'buy' ? 'bg-green-500' : 'bg-red-500'}`} />
                                <div>
                                  <h3 className="text-3xl font-bold text-white">{signal.pair}</h3>
                                  <p className="text-sm text-gray-400">{signal.title}</p>
                                  <span className={`text-sm font-bold uppercase tracking-wider ${signal.direction === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                                    {signal.direction}
                                  </span>
                                </div>
                              </div>
                              <p className="text-xs text-gray-500 flex items-center gap-1.5 mt-2">
                                <Clock className="w-3.5 h-3.5" />
                                {new Date(signal.created_at).toLocaleDateString()}
                              </p>
                            </div>

                            <div className="flex-1 grid grid-cols-2 lg:grid-cols-3 gap-4">
                              <div className="bg-dark-900/50 p-4 rounded-xl border border-dark-800">
                                <span className="text-gray-500 text-xs uppercase font-semibold tracking-wider block mb-1">Entry Price</span>
                                <span className="text-white font-mono font-bold text-lg">{signal.entry_price ?? '-'}</span>
                              </div>
                              <div className="bg-dark-900/50 p-4 rounded-xl border border-dark-800">
                                <span className="text-gray-500 text-xs uppercase font-semibold tracking-wider block mb-1 flex items-center gap-1">
                                  <Target className="w-3 h-3 text-green-500" /> Take Profit
                                </span>
                                <span className="text-green-400 font-mono font-bold text-lg">{signal.take_profit_1 || '-'}</span>
                              </div>
                              <div className="bg-dark-900/50 p-4 rounded-xl border border-dark-800">
                                <span className="text-gray-500 text-xs uppercase font-semibold tracking-wider block mb-1 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 text-red-500" /> Stop Loss
                                </span>
                                <span className="text-red-400 font-mono font-bold text-lg">{signal.stop_loss || '-'}</span>
                              </div>
                            </div>
                          </div>

                          {signal.notes && (
                            <div className="mt-4 pt-4 border-t border-dark-800/50">
                              <p className="text-sm text-gray-400">{signal.notes}</p>
                            </div>
                          )}
                        </Card>
                      ))}
                      {data.recentSignals.length === 0 && (
                        <div className="text-center py-16 bg-dark-900/30 rounded-xl border border-dashed border-dark-700">
                          <Bell className="w-16 h-16 text-dark-700 mx-auto mb-4" />
                          <h3 className="text-xl font-bold text-gray-300 mb-2">No Active Signals</h3>
                          <p className="text-gray-500">Wait for the next trading opportunity.</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Bots Tab */}
                {activeTab === "bots" && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Bot className="w-6 h-6 text-gold-500" />
                        My Trading Bots
                      </h2>
                      <Link href="/bots" className="px-4 py-2 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-lg transition-colors flex items-center gap-2">
                        <Plus className="w-4 h-4" />
                        Browse Bots
                      </Link>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {data.bots.map(bot => (
                        <Card key={bot.id} className="flex flex-col h-full group hover:border-gold-500/30 transition-all">
                          <div className="flex items-start justify-between mb-6">
                            <div className="flex items-center gap-4">
                              <div className="w-20 h-20 rounded-xl bg-gradient-to-br from-dark-800 to-dark-900 border border-dark-700 overflow-hidden shadow-lg">
                                {bot.thumbnail_url ?
                                  <img src={bot.thumbnail_url} alt={bot.name} className="w-full h-full object-cover" /> :
                                  <div className="flex items-center justify-center w-full h-full text-gold-500/50"><Bot className="w-8 h-8" /></div>
                                }
                              </div>
                              <div>
                                <h3 className="text-xl font-bold text-white group-hover:text-gold-400 transition-colors">{bot.name}</h3>
                                <div className="flex items-center gap-2 mt-2">
                                  <span className="text-xs bg-gold-500/10 text-gold-400 px-2.5 py-1 rounded-lg border border-gold-500/20 font-medium">
                                    {bot.version || 'v1.0.0'}
                                  </span>
                                  <span className="text-xs bg-green-500/10 text-green-400 px-2.5 py-1 rounded-lg border border-green-500/20 font-medium flex items-center gap-1">
                                    <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Active
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <p className="text-gray-400 text-sm mb-8 flex-1 leading-relaxed">{bot.description}</p>

                          {typeof bot.metadata?.demo_video_url === "string" && bot.metadata.demo_video_url && (
                            <div className="mb-5 space-y-2">
                              <h4 className="text-sm font-semibold text-white">Bot demonstration</h4>
                              <InlineVideo url={bot.metadata.demo_video_url} title={`${bot.name} demonstration`} />
                            </div>
                          )}

                          {bot.metadata?.delivery_method === "manual_email" && bot.manual_delivery_status && (
                            <div className="mb-5 space-y-3 rounded-xl border border-gold-500/20 bg-gold-500/5 p-4">
                              <p className="text-sm font-semibold text-gold-300">
                                Manual delivery · {bot.manual_delivery_status.replaceAll("_", " ")}
                              </p>
                              {bot.private_delivery_url && (
                                <div className="space-y-2">
                                  <h4 className="text-sm font-medium text-white">Your private delivery video</h4>
                                  <InlineVideo url={bot.private_delivery_url} title={`${bot.name} private delivery video`} />
                                </div>
                              )}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-4 mt-auto">
                            {bot.metadata?.delivery_method === "manual_email" ? (
                              <div className="col-span-2 rounded-xl border border-gold-500/20 bg-gold-500/5 px-4 py-3 text-center text-sm text-gold-300">
                                Delivered manually by email
                              </div>
                            ) : bot.download_url ? (
                              <button
                                type="button"
                                onClick={() => void downloadBot(bot.id)}
                                disabled={botDownloadSaving === bot.id}
                                className="flex items-center justify-center gap-2 px-4 py-3 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-xl transition-all hover:scale-[1.02] text-sm shadow-lg shadow-gold-500/20 disabled:cursor-wait disabled:opacity-60"
                              >
                                <Download className="w-4 h-4" />
                                {botDownloadSaving === bot.id ? "Preparing..." : "Download"}
                              </button>
                            ) : (
                              <div className="col-span-2 rounded-xl border border-dark-700 px-4 py-3 text-center text-sm text-gray-400">
                                No download file is configured for this bot.
                              </div>
                            )}
                            <Link href={`/bots/${bot.id}`} className="flex items-center justify-center gap-2 px-4 py-3 bg-dark-800 hover:bg-dark-700 text-gray-200 font-medium rounded-xl transition-all hover:text-white text-sm border border-dark-700 hover:border-dark-600">
                              <FileText className="w-4 h-4" /> Setup Guide
                            </Link>
                            {botDownloadError?.productId === bot.id && (
                              <p role="alert" className="col-span-2 text-xs text-red-300">{botDownloadError.message}</p>
                            )}
                          </div>
                        </Card>
                      ))}
                      {data.bots.length === 0 && (
                        <div className="col-span-full text-center py-16 bg-dark-900/30 rounded-xl border border-dashed border-dark-700">
                          <Bot className="w-16 h-16 text-dark-700 mx-auto mb-4" />
                          <h3 className="text-xl font-bold text-gray-300 mb-2">No Bots Found</h3>
                          <p className="text-gray-500 mb-6">Automate your trading with our premium bots.</p>
                          <Link href="/bots" className="px-6 py-3 bg-gold-500 hover:bg-gold-600 text-dark-950 font-bold rounded-lg inline-flex items-center gap-2 transition-colors">
                            Browse Store
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Payments Tab */}
                {activeTab === "payments" && (
                  <div className="space-y-6">
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                      <CreditCard className="w-6 h-6 text-gold-500" />
                      Payment History
                    </h2>

                    <div className="rounded-xl border border-dark-800 bg-dark-900/30 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                          <thead className="text-xs text-gray-400 uppercase bg-dark-900/80 border-b border-dark-800 font-semibold tracking-wider">
                            <tr>
                              <th className="px-6 py-5">Date</th>
                              <th className="px-6 py-5">Item</th>
                              <th className="px-6 py-5">Amount</th>
                              <th className="px-6 py-5">Status</th>
                              <th className="px-6 py-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-dark-800/50">
                            {data.paymentHistory.map(order => (
                              <tr key={order.id} className="hover:bg-dark-800/30 transition-colors group">
                                <td className="px-6 py-4 text-gray-400 font-medium">
                                  {new Date(order.created_at).toLocaleDateString(undefined, {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric'
                                  })}
                                </td>
                                <td className="px-6 py-4">
                                  <div className="flex flex-col">
                                    <span className="font-bold text-white group-hover:text-gold-400 transition-colors">{order.product?.name || 'Product'}</span>
                                    <span className="text-xs text-gray-500 capitalize">{order.product_type}</span>
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-white font-mono font-medium">
                                  {new Intl.NumberFormat('en-US', { style: 'currency', currency: order.currency }).format(order.amount)}
                                  {order.manual_payment_request && (
                                    <span className="block pt-1 text-xs font-normal text-gray-400">
                                      Requested: {new Intl.NumberFormat('en-US', {
                                        minimumFractionDigits: order.manual_payment_request.currency === 'RWF' ? 0 : 2,
                                        maximumFractionDigits: order.manual_payment_request.currency === 'RWF' ? 0 : 2,
                                      }).format(order.manual_payment_request.amount_minor / (order.manual_payment_request.currency === 'RWF' ? 1 : 100))} {order.manual_payment_request.currency}
                                    </span>
                                  )}
                                  {order.lmbtech_payment_request && (
                                    <span className="block pt-1 text-xs font-normal text-gray-400">
                                      LMBTech: {new Intl.NumberFormat("en-US").format(order.lmbtech_payment_request.amount_rwf)} RWF
                                    </span>
                                  )}
                                  {order.manual_payment_request && (
                                    <span className="block pt-1 text-xs font-normal text-gray-500">
                                      Display quote: {new Intl.NumberFormat('en-US', {
                                        minimumFractionDigits: order.manual_payment_request.display_currency === 'RWF' ? 0 : 2,
                                        maximumFractionDigits: order.manual_payment_request.display_currency === 'RWF' ? 0 : 2,
                                      }).format(order.manual_payment_request.display_amount_minor / (order.manual_payment_request.display_currency === 'RWF' ? 1 : 100))} {order.manual_payment_request.display_currency}
                                    </span>
                                  )}
                                </td>
                                <td className="px-6 py-4">
                                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${order.status === 'completed' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                                    order.status === 'pending' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                                      'bg-red-500/10 text-red-400 border-red-500/20'
                                    }`}>
                                    {order.status === 'completed' && <Check className="w-3.5 h-3.5" />}
                                    {order.status === 'pending' && <Clock className="w-3.5 h-3.5" />}
                                    {order.status === 'failed' && <XCircle className="w-3.5 h-3.5" />}
                                    <span className="capitalize">{order.status}</span>
                                  </span>
                                  {order.delivery_status && (
                                    <span className="mt-1 block text-xs capitalize text-gold-300">
                                      Bot delivery: {order.delivery_status === "received" ? "received and confirmed" : order.delivery_status.replace('_', ' ')}
                                    </span>
                                  )}
                                  {order.product_type === "bot" &&
                                    order.metadata?.delivery_method === "manual_email" &&
                                    ["pending_delivery", "delivered"].includes(order.delivery_status || "") && (
                                      <button
                                        type="button"
                                        onClick={() => void confirmBotDeliveryReceived(order.id)}
                                        disabled={deliveryConfirmationSaving === order.id}
                                        className="mt-2 rounded-lg border border-green-500/40 bg-green-500/10 px-3 py-1.5 text-xs font-semibold text-green-300 hover:bg-green-500/20 disabled:cursor-wait disabled:opacity-50"
                                      >
                                        {deliveryConfirmationSaving === order.id ? "Confirming..." : "Confirm delivery received"}
                                      </button>
                                    )}
                                  {deliveryConfirmationError?.orderId === order.id && (
                                    <p role="alert" className="mt-2 text-xs text-red-300">{deliveryConfirmationError.message}</p>
                                  )}
                                  {order.manual_payment_request && (
                                    <div className="mt-1 text-xs">
                                      <span className="capitalize text-gray-300">
                                        Payment: {order.manual_payment_request.status === 'paid' ? 'verified' : order.manual_payment_request.status}
                                      </span>
                                      {order.manual_payment_request.rejection_reason && (
                                        <p className="mt-1 max-w-xs text-red-300">{order.manual_payment_request.rejection_reason}</p>
                                      )}
                                      {order.manual_payment_request.transaction_reference && (
                                        <p className="mt-1 text-gray-500">Reference: {order.manual_payment_request.transaction_reference}</p>
                                      )}
                                      {order.manual_payment_request.status === 'pending' && (
                                        <div className="mt-2 space-y-1">
                                          <input
                                            value={paymentReferences[order.manual_payment_request.id] ?? order.manual_payment_request.transaction_reference ?? ""}
                                            onChange={(event) => setPaymentReferences({
                                              ...paymentReferences,
                                              [order.manual_payment_request!.id]: event.target.value,
                                            })}
                                            placeholder="Transaction/reference ID"
                                            className="dark-input w-48 text-xs"
                                            aria-label="Transaction/reference ID"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => void submitPaymentReference(order.manual_payment_request!.id, order.id)}
                                            disabled={referenceSaving === order.manual_payment_request.id}
                                            className="block rounded border border-gold-500/50 px-2 py-1 text-xs text-gold-300 disabled:opacity-50"
                                          >
                                            {referenceSaving === order.manual_payment_request.id ? "Submitting..." : order.manual_payment_request.transaction_reference ? "Update reference" : "Submit reference"}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  {order.lmbtech_payment_request && (
                                    <div className="mt-1 text-xs text-gray-300">
                                      <span className="capitalize">LMBTech Mobile Money: {order.lmbtech_payment_request.status}</span>
                                      <p className="mt-1 text-gray-500">Reference: {order.lmbtech_payment_request.reference_id}</p>
                                    </div>
                                  )}
                                </td>
                                <td className="px-6 py-4 text-right">
                                  <button className="text-gray-500 hover:text-white transition-colors p-2 hover:bg-dark-800 rounded-lg">
                                    <Download className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                            {referenceError && (
                              <tr><td colSpan={5} className="px-6 py-2 text-sm text-red-300">{referenceError}</td></tr>
                            )}
                            {data.paymentHistory.length === 0 && (
                              <tr>
                                <td colSpan={5} className="px-6 py-16 text-center">
                                  <div className="flex flex-col items-center justify-center text-gray-500">
                                    <CreditCard className="w-12 h-12 mb-3 text-dark-700" />
                                    <p>No transaction history found.</p>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* Profile Tab */}
                {activeTab === "profile" && (
                  <div className="max-w-2xl mx-auto space-y-6">
                    <Card>
                      <div className="flex items-center gap-4 mb-8">
                        <div className="w-16 h-16 rounded-full bg-gold-500 flex items-center justify-center text-dark-950 font-bold text-xl">
                          {profileForm.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("") || "T"}
                        </div>
                        <div>
                          <h2 className="text-2xl font-bold text-white">Profile</h2>
                          <p className="text-gray-400">Update your personal information</p>
                        </div>
                      </div>

                      <form onSubmit={handleProfileSave} className="space-y-5">
                        <div>
                          <label className="block space-y-2 text-sm font-medium text-gray-400">
                            Full name
                            <input required value={profileForm.fullName} onChange={(event) => setProfileForm({ ...profileForm, fullName: event.target.value })} className="dark-input w-full" autoComplete="name" />
                          </label>
                        </div>
                        <div className="space-y-2 text-sm font-medium text-gray-400">
                          <label htmlFor="profile-email">Email address</label>
                          <input id="profile-email" value={user.email} readOnly className="dark-input w-full opacity-70" />
                          <p className="text-xs text-gray-500">Email changes require a separate verification step.</p>
                        </div>
                        {profileMessage && (
                          <p role="status" className={profileMessage.type === "success" ? "text-sm text-green-400" : "text-sm text-red-400"}>
                            {profileMessage.text}
                          </p>
                        )}
                        <button type="submit" disabled={profileSaving} className="gold-button flex items-center justify-center gap-2 disabled:opacity-50">
                          <Save className="w-4 h-4" />
                          {profileSaving ? "Saving..." : "Save profile"}
                        </button>
                      </form>
                    </Card>

                    <Card>
                      <div className="flex items-center gap-3 mb-6">
                        <KeyRound className="w-5 h-5 text-gold-400" />
                        <div>
                          <h2 className="text-xl font-bold text-white">Change password</h2>
                          <p className="text-sm text-gray-400">Use at least 8 characters.</p>
                        </div>
                      </div>
                      <form onSubmit={handlePasswordSave} className="space-y-5">
                        <label className="block space-y-2 text-sm font-medium text-gray-400">
                          New password
                          <input type="password" required minLength={8} autoComplete="new-password" value={passwordForm.password} onChange={(event) => setPasswordForm((form) => ({ ...form, password: event.target.value }))} className="dark-input w-full" />
                        </label>
                        <label className="block space-y-2 text-sm font-medium text-gray-400">
                          Confirm new password
                          <input type="password" required minLength={8} autoComplete="new-password" value={passwordForm.confirmPassword} onChange={(event) => setPasswordForm((form) => ({ ...form, confirmPassword: event.target.value }))} className="dark-input w-full" />
                        </label>
                        {passwordMessage && (
                          <p role="status" className={passwordMessage.type === "success" ? "text-sm text-green-400" : "text-sm text-red-400"}>
                            {passwordMessage.text}
                          </p>
                        )}
                        <button type="submit" disabled={passwordSaving} className="gold-button flex items-center justify-center gap-2 disabled:opacity-50">
                          <KeyRound className="w-4 h-4" />
                          {passwordSaving ? "Updating..." : "Update password"}
                        </button>
                      </form>
                    </Card>

                    <button onClick={logout} className="w-full py-3 bg-red-500/10 hover:bg-red-500/20 text-red-500 hover:text-red-400 font-bold rounded-xl transition-colors flex items-center justify-center gap-2">
                      <LogOut className="w-5 h-5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-dark-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="spinner" />
          <p className="text-gray-500 animate-pulse font-medium">Securing connection...</p>
        </div>
      </div>
    }>
      <DashboardContent />
    </Suspense>
  );
}
