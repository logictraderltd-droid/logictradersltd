"use client";

import { createContext, useContext, useEffect, useState, useRef, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase";
import { SupabaseClient } from '@supabase/supabase-js';
import { User, UserProfile } from "@/types";

// Singleton instance to prevent multiple GoTrueClient instances
let supabaseInstance: SupabaseClient | null = null;

const getSupabaseClient = () => {
  if (!supabaseInstance) {
    supabaseInstance = createBrowserClient();
  }
  return supabaseInstance;
};

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<{ error: string | null }>;
  socialLogin: (provider: 'google') => Promise<{ error: string | null }>;
  register: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const supabase = getSupabaseClient();

  // Track if we're currently initializing to prevent race conditions
  const isInitializing = useRef(false);
  const hasInitialized = useRef(false);

  const fetchUserData = async (userId: string, skipIfInitializing = false) => {
    // Prevent duplicate calls during initialization
    if (skipIfInitializing && isInitializing.current) {
      console.log('⏭️ Skipping duplicate fetchUserData call during initialization');
      return;
    }

    console.log('📊 Fetching user data for:', userId);

    try {
      // Fetch user data - Supabase has built-in timeout handling
      const { data: userData, error: userError } = await supabase
        .from("users")
        .select("*")
        .eq("id", userId)
        .maybeSingle();

      if (userError) {
        console.error("❌ Error fetching user:", userError);
        console.error("This is likely due to an RLS policy blocking access to the 'public.users' table.");
        setUser(null);
        setProfile(null);
      } else if (userData) {
        console.log('✅ User data found in public.users:', userData);
        setUser(userData);
        const nameParts = (userData.full_name || "").trim().split(/\s+/);
        setProfile({
          id: userData.id,
          user_id: userData.id,
          full_name: userData.full_name || "",
          first_name: nameParts[0] || "",
          last_name: nameParts.slice(1).join(" "),
          created_at: userData.created_at,
          updated_at: userData.updated_at,
        });
      } else {
        console.error("❌ Authenticated user has no record in public.users");
        setUser(null);
        setProfile(null);
      }

    } catch (error) {
      console.error("❌ Unexpected error fetching user data:", error);
      setUser(null);
    } finally {
      console.log('✅ Fetch user data complete - setting isLoading to false');
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      if (hasInitialized.current) {
        console.log('⏭️ Auth already initialized, skipping');
        return;
      }

      // Set this before awaiting Supabase so React Strict Mode cannot start
      // a second getSession call while the first one still owns the auth lock.
      hasInitialized.current = true;
      isInitializing.current = true;
      console.log('🔐 Initializing auth...');

      try {
        const { data: { session }, error } = await supabase.auth.getSession();

        if (error) {
          console.error('❌ Error getting session:', error);
          setIsLoading(false);
          return;
        }

        if (session?.user) {
          console.log('✅ Session found for user:', session.user.id);
          await fetchUserData(session.user.id);
        } else {
          console.log('ℹ️ No active session');
          setIsLoading(false);
        }
      } catch (error) {
        console.error("❌ Error initializing auth:", error);
        setIsLoading(false);
      } finally {
        isInitializing.current = false;
      }
    };

    initAuth();

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        console.log('🔄 Auth state changed:', event);

        // Skip INITIAL_SESSION and SIGNED_IN events during initialization to prevent duplicates
        if ((event === 'INITIAL_SESSION' || event === 'SIGNED_IN') && isInitializing.current) {
          console.log('⏭️ Skipping auth state change during initialization');
          return;
        }

        if (session?.user && event !== "TOKEN_REFRESHED") {
          console.log('✅ User authenticated:', session.user.id);
          await fetchUserData(session.user.id, true);
        } else if (!session?.user) {
          console.log('ℹ️ User signed out');
          setUser(null);
          setProfile(null);
          setIsLoading(false);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let checkingSession = false;

    const checkSession = async () => {
      if (checkingSession || document.visibilityState !== "visible") return;
      checkingSession = true;

      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) return;

        const { data, error } = await supabase.auth.refreshSession();
        if (error) {
          if (error.status !== 400 && error.status !== 401) {
            console.error("Unable to verify the current sign-in session:", error);
            return;
          }
        }

        if (error || !data.session) {
          await supabase.auth.signOut({ scope: "local" });
          setUser(null);
          setProfile(null);
          router.replace("/login?reason=session_replaced");
        }
      } catch (error) {
        console.error("Unable to verify the current sign-in session:", error);
      } finally {
        checkingSession = false;
      }
    };

    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void checkSession();
    };

    const intervalId = window.setInterval(() => void checkSession(), 30_000);
    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("focus", checkWhenVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", checkWhenVisible);
      window.removeEventListener("focus", checkWhenVisible);
    };
  }, [router, supabase]);

  const login = async (email: string, password: string): Promise<{ error: string | null }> => {
    try {
      console.log('🔐 Attempting login for:', email);
      setIsLoading(true);

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error('❌ Login error:', error.message);
        setIsLoading(false);
        return { error: error.message };
      }

      if (data.user) {
        const sessionResponse = await fetch("/api/auth/single-session", {
          method: "POST",
          credentials: "same-origin",
        });
        if (!sessionResponse.ok) {
          const result = await sessionResponse.json().catch(() => ({}));
          await supabase.auth.signOut({ scope: "local" });
          setUser(null);
          setProfile(null);
          setIsLoading(false);
          return { error: result.error || "Unable to end other sign-in sessions. Please try again." };
        }

        console.log('✅ Login successful');
        await fetchUserData(data.user.id);
      }

      return { error: null };
    } catch (error: any) {
      console.error('❌ Unexpected login error:', error);
      setIsLoading(false);
      return { error: error.message || "An error occurred during login" };
    }
  };

  const socialLogin = async (provider: 'google') : Promise<{ error: string | null }> => {
    try {
      console.log('🔐 Starting social login for:', provider);
      setIsLoading(true);
      // Supabase will redirect the browser to the provider
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/api/auth/callback?next=%2Fdashboard`,
        },
      });

      if (error) {
        console.error('❌ Social login error:', error.message || error);
        setIsLoading(false);
        return { error: error.message || 'Social login failed' };
      }

      // If redirecting, the session will be handled in the auth state change listener
      return { error: null };
    } catch (err: any) {
      console.error('❌ Unexpected social login error:', err);
      setIsLoading(false);
      return { error: err.message || 'Social login failed' };
    }
  };

  const register = async (
    email: string,
    password: string,
    fullName: string
  ): Promise<{ error: string | null }> => {
    try {
      console.log('📝 Attempting registration for:', email);
      setIsLoading(true);

      const settingsResponse = await fetch('/api/platform-settings', { cache: 'no-store' });
      const settingsResult = await settingsResponse.json();
      if (!settingsResponse.ok) {
        throw new Error(settingsResult.error || 'Unable to check registration availability.');
      }
      if (settingsResult.settings?.registrationsOpen === false) {
        setIsLoading(false);
        return { error: 'New account registration is currently closed.' };
      }

      // Sign up the user with Supabase Auth
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
          emailRedirectTo: `${window.location.origin}/api/auth/callback?next=%2Fdashboard&flow=email_signup`,
        }
      });

      if (error) {
        console.error('❌ Registration error:', error.message);
        setIsLoading(false);
        return { error: error.message };
      }

      if (data.user) {
        console.log('✅ Registration successful');
        // If session exists (immediate confirm), refresh data; otherwise
        // the user must confirm their email and the auth callback will handle creating users.
        if (data.session) {
          // session exists (email confirmed or provider sign-up)
          await new Promise(resolve => setTimeout(resolve, 800));
          await fetchUserData(data.user.id);
        }
        // If no session, user must confirm via email. UI will guide them.
      }

      return { error: null };
    } catch (error: any) {
      console.error('❌ Unexpected registration error:', error);
      setIsLoading(false);
      return { error: error.message || "An error occurred during registration" };
    }
  };

  const logout = async () => {
    try {
      console.log('👋 Logging out...');
      setIsLoading(true);
      await supabase.auth.signOut();
      setUser(null);
      setProfile(null);
      console.log('✅ Logout successful');
    } catch (error) {
      console.error("❌ Error during logout:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshUser = async () => {
    if (user?.id) {
      console.log('🔄 Refreshing user data...');
      await fetchUserData(user.id);
    }
  };

  const value: AuthContextType = {
    user,
    profile,
    isLoading,
    isAuthenticated: !!user,
    isAdmin: user?.role === "admin",
    login,
    socialLogin,
    register,
    logout,
    refreshUser,
  };

  // Log auth state changes only when relevant values change
  useEffect(() => {
    console.log('📊 Auth state:', {
      hasUser: !!user,
      hasProfile: !!profile,
      isLoading,
      isAuthenticated: !!user,
      userRole: user?.role
    });
  }, [user, profile, isLoading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}