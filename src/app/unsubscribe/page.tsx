"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

export default function UnsubscribePage() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");

  const unsubscribe = async () => {
    setStatus("loading");
    const response = await fetch("/api/email-campaigns/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    setStatus(response.ok ? "done" : "error");
  };

  return (
    <main className="min-h-screen bg-dark-950 flex items-center justify-center p-6">
      <div className="dark-card max-w-md w-full p-8 text-center space-y-5">
        <h1 className="text-2xl font-bold text-white">Email preferences</h1>
        {status === "done" ? (
          <p className="text-green-400">You have been unsubscribed from marketing emails.</p>
        ) : (
          <>
            <p className="text-gray-400">Confirm that you no longer want to receive LOGICTRADERSLTD marketing campaigns.</p>
            <button type="button" onClick={() => void unsubscribe()} disabled={!token || status === "loading"} className="bg-gold-500 text-dark-950 font-bold px-5 py-3 rounded-xl disabled:opacity-50">
              {status === "loading" ? "Updating..." : "Unsubscribe"}
            </button>
            {status === "error" && <p className="text-red-400 text-sm">This unsubscribe link is invalid or expired.</p>}
          </>
        )}
      </div>
    </main>
  );
}
