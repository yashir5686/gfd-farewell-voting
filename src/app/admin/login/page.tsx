"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { AlertCircle, ArrowLeft, Lock } from "lucide-react";
import { getFirebaseClientFromEnv } from "@/lib/firebase/client";
import { BrandLogo } from "@/components/BrandLogo";
import { BrandButton } from "@/components/BrandButton";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const firebase = getFirebaseClientFromEnv();
      if (!firebase) {
        setError(
          "Firebase client environment variables are not configured yet. See SETUP.md."
        );
        return;
      }

      const cred = await signInWithEmailAndPassword(firebase.auth, email.trim(), password);
      const idToken = await cred.user.getIdToken(true);

      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };

      // Clear client auth state immediately; server manages the HttpOnly session cookie
      await signOut(firebase.auth).catch(() => undefined);

      if (!res.ok || !data.ok) {
        setError(data.error || "Sign-in failed.");
        return;
      }

      router.push("/admin");
      router.refresh();
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found"
      ) {
        setError("Invalid email or password.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many failed attempts. Please wait a few minutes and try again.");
      } else {
        setError("Unable to sign in right now. Verify your Firebase credentials.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center flex flex-col items-center gap-4">
          <BrandLogo size="md" showWordmark />
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium">
              Restricted Access
            </p>
            <h1 className="font-serif text-4xl text-ivory mt-1">Event Control Room</h1>
          </div>
        </div>

        <div className="gfd-bezel-gold">
          <form onSubmit={handleSubmit} className="gfd-bezel-inner p-6 sm:p-8 space-y-5">
            {error && (
              <div className="rounded-2xl bg-rose-alert/10 ring-1 ring-rose-alert/35 px-4 py-3 text-xs text-rose-alert flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="admin-email"
                className="block text-[10px] uppercase tracking-[0.22em] text-stone"
              >
                Administrator Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@ghorifashion.com"
                className="w-full rounded-xl bg-velvet px-4 py-3 text-sm text-ivory placeholder:text-stone-dim ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block text-[10px] uppercase tracking-[0.22em] text-stone"
              >
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter administrator password"
                className="w-full rounded-xl bg-velvet px-4 py-3 text-sm text-ivory placeholder:text-stone-dim ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none transition-all"
              />
            </div>

            <BrandButton type="submit" disabled={loading} fullWidth>
              {loading ? "Authenticating..." : "Sign In"}
            </BrandButton>

            <div className="flex items-center justify-center gap-2 pt-2 text-[11px] text-stone-dim">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.4} />
              <span>Protected Firebase Auth + server session cookie</span>
            </div>
          </form>
        </div>

        <div className="text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.2em] text-stone hover:text-gold-light transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            Back to Public Site
          </Link>
        </div>
      </div>
    </div>
  );
}
