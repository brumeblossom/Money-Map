"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut, Globe, Trash2, Mail, Pencil, Shield, KeyRound, Eye, EyeOff } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { toast } from "sonner";
import type { User } from "@supabase/supabase-js";
import { db } from "@/lib/db/dexie";
import { signOut, signOutAllDevices, stopSync, clearLocalSession } from "@/lib/sync";
import { useProfile } from "@/lib/repo/hooks";
import { updateProfile, createProfile } from "@/lib/repo";
import { getCurrentUserId } from "@/lib/repo/user";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { CurrencyPickerSettings } from "@/components/currency-picker-settings";
import { CategoriesSettings } from "@/components/categories-settings";
import { RecurringRulesList } from "@/components/recurring-rules-list";
import { InstallPwaCard } from "@/components/install-pwa-card";
import { PasswordRulesChecklist } from "@/components/password-rules-checklist";
import { isPasswordValid } from "@/lib/validation/password";
import { displayNameSchema } from "@/lib/schemas";

export default function SettingsPage() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  // Dialog & modal states
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [showSignOutAllConfirm, setShowSignOutAllConfirm] = React.useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = React.useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");
  const [isSigningOut, setIsSigningOut] = React.useState(false);
  const [isSigningOutAll, setIsSigningOutAll] = React.useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = React.useState(false);

  // User state
  const profile = useProfile();
  const [userEmail, setUserEmail] = React.useState<string | null>(null);
  const [isGuest, setIsGuest] = React.useState<boolean>(true);
  const [isAdmin, setIsAdmin] = React.useState<boolean>(false);
  const [currentUser, setCurrentUser] = React.useState<User | null>(null);
  const [hasPassword, setHasPassword] = React.useState<boolean>(true);

  // Change password modal state
  const [showPasswordModal, setShowPasswordModal] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showCurrentPassword, setShowCurrentPassword] = React.useState(false);
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [isSavingPassword, setIsSavingPassword] = React.useState(false);

  const passwordRulesMet = isPasswordValid(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const currentPasswordFilled = hasPassword ? currentPassword.length > 0 : true;
  const canSavePassword = passwordRulesMet && passwordsMatch && currentPasswordFilled;

  // Check auth session for email & guest status
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handleScroll = () => {
      sessionStorage.setItem("moneymap_settings_scroll", String(window.scrollY));
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = sessionStorage.getItem("moneymap_settings_scroll");
    if (!saved) return;
    const y = parseInt(saved, 10);
    if (!isNaN(y)) {
      const timer = setTimeout(() => {
        window.scrollTo(0, y);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, []);

  // Check auth session for email & guest status
  React.useEffect(() => {
    async function checkAuth() {
      try {
        if (typeof document !== "undefined") {
          const hasAdminCookie =
            document.cookie.includes("moneymap_is_admin=1") ||
            document.cookie.includes("moneymap_mock_admin=1");
          if (hasAdminCookie) {
            setIsAdmin(true);
          }

          if (document.cookie.match(/moneymap_mock_user=([^;]+)/)) {
            setUserEmail("user@example.com");
            setIsGuest(false);
            setHasPassword(true);
            return;
          }
        }

        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          setCurrentUser(user);
          setUserEmail(user.email ?? "user@example.com");
          setIsGuest(false);

          const providers: string[] = (user.app_metadata?.providers as string[]) ?? [];
          const identities = user.identities ?? [];
          const isEmailUser =
            providers.includes("email") ||
            user.app_metadata?.provider === "email" ||
            identities.some((i) => i.provider === "email");

          const isGoogleOnly =
            (providers.includes("google") || identities.some((i) => i.provider === "google")) &&
            !isEmailUser;

          setHasPassword(!isGoogleOnly);

          fetch("/api/admin/check")
            .then((res) => setIsAdmin(res.status === 200))
            .catch(() => setIsAdmin(false));
        } else {
          setIsGuest(true);
          setIsAdmin(false);
        }
      } catch (e) {
        console.error("Auth check error in settings", e);
        setIsGuest(true);
        setIsAdmin(false);
      }
    }
    checkAuth();
  }, []);

  const handleOpenPasswordModal = () => {
    if (!hasPassword) {
      const lastSignIn = currentUser?.last_sign_in_at
        ? new Date(currentUser.last_sign_in_at).getTime()
        : 0;
      const isRecent = Date.now() - lastSignIn < 10 * 60 * 1000;
      if (!isRecent) {
        toast.error("Please sign in again before setting a password.");
        return;
      }
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setShowPasswordModal(true);
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSavePassword || isSavingPassword) return;

    setIsSavingPassword(true);
    const supabase = createClient();

    try {
      if (hasPassword) {
        if (!userEmail) {
          toast.error("User email not found");
          setIsSavingPassword(false);
          return;
        }

        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: userEmail,
          password: currentPassword,
        });

        if (signInError) {
          toast.error("Current password is incorrect.");
          setIsSavingPassword(false);
          return;
        }

        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });

        if (updateError) {
          toast.error(updateError.message || "Failed to update password");
          setIsSavingPassword(false);
          return;
        }

        toast.success("Password changed");
        setShowPasswordModal(false);
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        const lastSignIn = currentUser?.last_sign_in_at
          ? new Date(currentUser.last_sign_in_at).getTime()
          : 0;
        const isRecent = Date.now() - lastSignIn < 10 * 60 * 1000;
        if (!isRecent) {
          toast.error("Please sign in again before setting a password.");
          setIsSavingPassword(false);
          return;
        }

        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });

        if (updateError) {
          toast.error(updateError.message || "Failed to set password");
          setIsSavingPassword(false);
          return;
        }

        toast.success("Password changed");
        setHasPassword(true);
        setShowPasswordModal(false);
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch (err) {
      console.error("Change password error:", err);
      toast.error("An error occurred while updating your password");
    } finally {
      setIsSavingPassword(false);
    }
  };

  // Edit name modal state
  const [showEditNameModal, setShowEditNameModal] = React.useState(false);
  const [editNameInput, setEditNameInput] = React.useState("");
  const [isSavingName, setIsSavingName] = React.useState(false);

  const handleOpenEditName = () => {
    setEditNameInput(profile?.display_name?.trim() || "");
    setShowEditNameModal(true);
  };

  const handleSaveNameModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editNameInput.trim();
    const parsed = displayNameSchema.safeParse(trimmed);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || "Name must be between 1 and 30 characters");
      return;
    }
    const userId = getCurrentUserId() || profile?.user_id;
    if (!userId || isGuest) return;

    try {
      setIsSavingName(true);
      if (profile) {
        await updateProfile(userId, { display_name: parsed.data });
      } else {
        await createProfile({ user_id: userId, display_name: parsed.data, currency: "NGN" });
      }
      setShowEditNameModal(false);
      toast.success("Name updated");
    } catch (err) {
      console.error("Failed to save name", err);
      toast.error("Failed to update name");
    } finally {
      setIsSavingName(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut(db, router);
    } catch (e) {
      console.error("Sign out error:", e);
      setIsSigningOut(false);
      setShowConfirm(false);
    }
  };

  const handleSignOutAll = async () => {
    setIsSigningOutAll(true);
    try {
      await signOutAllDevices(db, router);
    } catch (e) {
      console.error("Global sign out error:", e);
      setIsSigningOutAll(false);
      setShowSignOutAllConfirm(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== "DELETE") {
      toast.error('Type "DELETE" exactly to confirm');
      return;
    }

    setIsDeletingAccount(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20_000);

    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE" }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error("Failed to delete account");
      }

      // 1. Stop the sync engine / timers so nothing writes to Dexie or calls the server.
      stopSync();

      // 2. Run the SAME local clean-up that sign-out uses (clears cookies, caches, Dexie tables, moneymap_* storage, and user id).
      // 3. Do NOT call supabase.auth.signOut after deletion; auth keys are removed from localStorage by clearLocalSession.
      await clearLocalSession(db);

      // 4. Full page navigation: window.location.replace("/?deleted=1")
      if (typeof window !== "undefined") {
        window.location.replace("/?deleted=1");
      }
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      setIsDeletingAccount(false);
      if (err instanceof DOMException && err.name === "AbortError") {
        toast.error("This is taking too long. Check your connection and try again.");
      } else {
        toast.error("Couldn't delete your account. Please try again.");
      }
    }
  };

  return (
    <div className="space-y-8 pb-16">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Profile, currency, categories, repeating entries, appearance, and account settings.
        </p>
      </div>

      {/* 1. PROFILE Section */}
      <div className="space-y-2.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 block">
          Profile
        </span>
        <div id="profile" className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-4">
          {/* Display Name (text with edit icon button) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              Display name
            </label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-input bg-background px-4 py-2.5">
              <span
                data-testid="settings-name-display"
                className="text-sm font-medium text-foreground truncate"
              >
                {isGuest
                  ? "Guest"
                  : profile?.display_name?.trim() || "No name set"}
              </span>
              {!isGuest && (
                <button
                  type="button"
                  onClick={handleOpenEditName}
                  data-testid="settings-edit-name-btn"
                  aria-label="Edit name"
                  className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="size-4" />
                </button>
              )}
            </div>
            {isGuest && (
              <p className="text-[11px] text-muted-foreground">
                Sign in to add your name and back up your data.
              </p>
            )}
          </div>

          {/* Email (read only) */}
          <div className="space-y-1.5 pt-4 border-t border-border">
            <label
              htmlFor="settings-email-input"
              className="text-xs font-semibold text-foreground"
            >
              Email
            </label>
            <input
              id="settings-email-input"
              type="email"
              data-testid="settings-email-input"
              value={isGuest ? "Not signed in" : (userEmail ?? "")}
              readOnly
              disabled
              className="w-full rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-sm text-muted-foreground cursor-not-allowed select-none"
            />
          </div>

          {/* Currency */}
          <CurrencyPickerSettings embedded />
        </div>
      </div>

      {/* 2. YOUR DATA Section */}
      <div className="space-y-2.5 pt-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 block">
          Your Data
        </span>
        <div className="space-y-4">
          {/* Categories Card (max 5 with See all link) */}
          <CategoriesSettings limit={5} />

          {/* Savings platforms Card (max 5 with See all link) */}
          <CategoriesSettings
            scope="savings_platform"
            itemTypeLabel="platform"
            limit={5}
            seeAllTestId="settings-savings-platforms-link"
          />

          {/* Repeating entries Card (max 5 with See all link) */}
          <div id="repeating-entries" className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-foreground">Repeating entries</h3>
                <Link
                  href="/settings/repeating?from=%2Fsettings"
                  data-testid="settings-repeating-entries-link"
                  className="text-xs font-semibold text-primary hover:underline shrink-0"
                >
                  See all
                </Link>
              </div>
              <p className="text-xs text-muted-foreground">
                Manage reminders for weekly and monthly recurring entries.
              </p>
            </div>

            <RecurringRulesList limit={5} />
          </div>
        </div>
      </div>

      {/* 3. APPEARANCE Section */}
      <div className="space-y-2.5 pt-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 block">
          Appearance
        </span>
        <div id="appearance" className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-5">
          <div>
            <h3 className="text-base font-semibold text-foreground">Theme</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Choose how Moneyrails looks to you.
            </p>

            <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-muted p-1 sm:w-80">
              <button
                type="button"
                data-testid="theme-light-btn"
                onClick={() => setTheme("light")}
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all cursor-pointer",
                  theme === "light"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Light
              </button>
              <button
                type="button"
                data-testid="theme-dark-btn"
                onClick={() => setTheme("dark")}
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all cursor-pointer",
                  theme === "dark"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Dark
              </button>
              <button
                type="button"
                data-testid="theme-system-btn"
                onClick={() => setTheme("system")}
                className={cn(
                  "flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all cursor-pointer",
                  theme === "system"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                System
              </button>
            </div>
          </div>

          {/* Add to Home Screen help */}
          <InstallPwaCard embedded />
        </div>
      </div>

      {/* 4. ACCOUNT Section */}
      <div className="space-y-2.5 pt-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 block">
          Account
        </span>
        <div id="account" className="rounded-xl border border-border bg-card p-5 shadow-xs">
          {isGuest ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-foreground">Guest</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Guest · Sign in to back up
                </p>
              </div>
              <Link
                href="/welcome?intent=signin"
                data-testid="settings-guest-signin-link"
                className="inline-flex w-full sm:w-auto h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-xs hover:opacity-90 transition cursor-pointer whitespace-nowrap"
              >
                Sign in to back up your data
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">Account</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Manage your signed-in account and device sessions.
                </p>
              </div>

              <div className="space-y-2.5 pt-2">
                {/* Change password / Set password */}
                <button
                  type="button"
                  onClick={handleOpenPasswordModal}
                  data-testid="settings-change-password-btn"
                  className="flex w-full sm:w-[240px] h-11 items-center justify-start gap-2.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/50 transition-colors cursor-pointer text-left"
                >
                  <KeyRound className="size-4 shrink-0" />
                  <span>{hasPassword ? "Change password" : "Set password"}</span>
                </button>

                {/* Sign out */}
                <button
                  type="button"
                  onClick={() => setShowConfirm(true)}
                  data-testid="settings-signout-btn"
                  className="flex w-full sm:w-[240px] h-11 items-center justify-start gap-2.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/50 transition-colors cursor-pointer text-left"
                >
                  <LogOut className="size-4 shrink-0" />
                  <span>Sign out</span>
                </button>

                {/* Sign out of all devices */}
                <button
                  type="button"
                  onClick={() => setShowSignOutAllConfirm(true)}
                  data-testid="settings-signout-all-btn"
                  className="flex w-full sm:w-[240px] h-11 items-center justify-start gap-2.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-left"
                >
                  <Globe className="size-4 shrink-0" />
                  <span>Sign out of all devices</span>
                </button>

                {/* Divider with about 32px of space above it */}
                <div className="mt-8 pt-4 border-t border-border">
                  {/* Delete account */}
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmText("");
                      setShowDeleteAccountModal(true);
                    }}
                    data-testid="settings-delete-account-btn"
                    className="flex w-full sm:w-[240px] h-11 items-center justify-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 text-sm font-medium text-destructive transition-colors hover:bg-destructive/20 cursor-pointer text-left"
                  >
                    <Trash2 className="size-4 shrink-0" />
                    <span>Delete account</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Phone Admin Link */}
      {isAdmin && (
        <div className="lg:hidden px-1 pt-2">
          <Link
            href="/admin"
            data-testid="settings-admin-link"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-muted"
          >
            <Shield className="size-3.5 text-primary" />
            <span>Admin Dashboard</span>
          </Link>
        </div>
      )}

      {/* Footer row: Moneyrails v1 & legal links on left, Send feedback on right */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 text-xs text-muted-foreground pt-4 border-t border-border">
        <div className="flex items-center gap-4 flex-wrap">
          <span data-testid="app-version">Moneyrails v1</span>
          <Link
            href="/privacy"
            prefetch={false}
            className="hover:text-foreground transition-colors underline-offset-4 hover:underline"
          >
            Privacy policy
          </Link>
          <Link
            href="/terms"
            prefetch={false}
            className="hover:text-foreground transition-colors underline-offset-4 hover:underline"
          >
            Terms of use
          </Link>
        </div>
        <a
          href="mailto:workwithbrume@gmail.com?subject=Moneyrails%20feedback"
          data-testid="send-feedback-link"
          className="inline-flex items-center gap-1.5 text-primary hover:underline font-medium cursor-pointer"
        >
          <Mail className="size-3.5" />
          <span>Send feedback</span>
        </a>
      </div>

      {/* Confirmation Dialog: Sign out of this device */}
      {showConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-foreground">
              Sign out of this device?
            </h3>
            <p className="text-sm text-muted-foreground">
              Your data is safely synced to your account. This will push any pending changes, clear local storage on this device, and return you to the welcome screen.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSigningOut}
                onClick={() => setShowConfirm(false)}
                className="rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSigningOut}
                onClick={handleSignOut}
                data-testid="confirm-signout-btn"
                className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 transition-colors cursor-pointer"
              >
                {isSigningOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog: Sign out of all devices */}
      {showSignOutAllConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-foreground">
              Sign out of all devices?
            </h3>
            <p className="text-sm text-muted-foreground">
              This will sign you out of Moneyrails on every phone, tablet, and computer you&apos;ve signed in on.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSigningOutAll}
                onClick={() => setShowSignOutAllConfirm(false)}
                className="rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSigningOutAll}
                onClick={handleSignOutAll}
                data-testid="confirm-signout-all-btn"
                className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 transition-colors cursor-pointer"
              >
                {isSigningOutAll ? "Signing out..." : "Sign out of all devices"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog: Delete Account */}
      {showDeleteAccountModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-destructive/40 bg-card p-6 shadow-2xl space-y-4">
            <div>
              <h3 className="text-lg font-bold text-destructive">
                Delete account?
              </h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                This action is irreversible. All your transactions, loans, categories, recurring entries, and settings will be permanently deleted from Moneyrails servers and this device.
              </p>
            </div>

            <div className="space-y-1.5 pt-2">
              <label
                htmlFor="delete-confirm-input"
                className="text-xs font-semibold text-foreground"
              >
                Type <span className="font-mono font-bold text-destructive">DELETE</span> to confirm
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                data-testid="delete-confirm-input"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm font-mono text-foreground focus:border-destructive focus:outline-none focus:ring-1 focus:ring-destructive"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setShowDeleteAccountModal(false)}
                className="rounded-lg border border-input bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-accent transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText !== "DELETE" || isDeletingAccount}
                onClick={handleDeleteAccount}
                data-testid="confirm-delete-account-btn"
                className="rounded-lg bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90 transition disabled:opacity-50 cursor-pointer"
              >
                {isDeletingAccount ? "Deleting account..." : "Delete my account"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Name Modal */}
      {showEditNameModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-foreground">
              Edit name
            </h3>
            <form onSubmit={handleSaveNameModal} className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="modal-name-input"
                    className="text-xs font-semibold text-foreground"
                  >
                    Name
                  </label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {editNameInput.length}/30
                  </span>
                </div>
                <input
                  id="modal-name-input"
                  type="text"
                  data-testid="modal-name-input"
                  value={editNameInput}
                  onChange={(e) => setEditNameInput(e.target.value)}
                  placeholder="Your name"
                  maxLength={30}
                  autoFocus
                  className="w-full rounded-xl border border-input bg-background px-4 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSavingName}
                  onClick={() => setShowEditNameModal(false)}
                  className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingName || !editNameInput.trim()}
                  data-testid="modal-save-name-btn"
                  className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSavingName ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change / Set Password Modal */}
      {showPasswordModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-foreground">
              {hasPassword ? "Change password" : "Set password"}
            </h3>

            <form onSubmit={handleSavePassword} className="space-y-4">
              {/* Current Password (only for accounts with password) */}
              {hasPassword && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="current-password-input"
                    className="text-xs font-semibold text-foreground"
                  >
                    Current password
                  </label>
                  <div className="relative">
                    <input
                      id="current-password-input"
                      type={showCurrentPassword ? "text" : "password"}
                      data-testid="current-password-input"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="••••••••"
                      autoFocus
                      className="w-full rounded-xl border border-input bg-background px-4 py-2.5 pr-10 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      tabIndex={-1}
                      data-testid="toggle-current-password-btn"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer"
                      aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* New Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="new-password-input"
                  className="text-xs font-semibold text-foreground"
                >
                  New password
                </label>
                <div className="relative">
                  <input
                    id="new-password-input"
                    type={showNewPassword ? "text" : "password"}
                    data-testid="new-password-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••••"
                    autoFocus={!hasPassword}
                    className="w-full rounded-xl border border-input bg-background px-4 py-2.5 pr-10 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    tabIndex={-1}
                    data-testid="toggle-new-password-btn"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer"
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                  >
                    {showNewPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>

                {/* Password Rules Live Checklist */}
                <PasswordRulesChecklist password={newPassword} />
              </div>

              {/* Confirm New Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-password-input"
                  className="text-xs font-semibold text-foreground"
                >
                  Confirm new password
                </label>
                <div className="relative">
                  <input
                    id="confirm-password-input"
                    type={showConfirmPassword ? "text" : "password"}
                    data-testid="confirm-password-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-input bg-background px-4 py-2.5 pr-10 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    tabIndex={-1}
                    data-testid="toggle-confirm-password-btn"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer"
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {confirmPassword && newPassword !== confirmPassword && (
                  <p className="text-xs text-destructive">Passwords do not match.</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSavingPassword}
                  onClick={() => setShowPasswordModal(false)}
                  className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canSavePassword || isSavingPassword}
                  data-testid="save-password-btn"
                  className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSavingPassword
                    ? "Saving..."
                    : hasPassword
                    ? "Change password"
                    : "Set password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
