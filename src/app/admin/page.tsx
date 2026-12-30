import { redirect } from "next/navigation";
import Link from "next/link";
import { getAuthenticatedAdmin } from "@/lib/auth";
import { getBackendMode } from "@/lib/env";
import { AdminDashboardClient } from "@/components/admin/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const mode = getBackendMode();

  if (mode === "unconfigured") {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center px-4 py-12">
        <div className="gfd-bezel-gold max-w-xl w-full">
          <div className="gfd-bezel-inner p-8 space-y-5">
            <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
              Setup Required
            </p>
            <h1 className="font-serif text-4xl text-ivory">Connect Firebase</h1>
            <p className="text-sm text-stone leading-relaxed">
              No Firebase credentials were detected in the environment. To launch the Ghori
              Fashion Designer voting platform:
            </p>
            <ol className="list-decimal list-inside space-y-2 text-xs text-ivory/85 leading-relaxed">
              <li>
                Create a free Firebase project (Spark plan works!) and enable{" "}
                <strong>Cloud Firestore</strong> and{" "}
                <strong>Authentication (Email/Password)</strong>. No Firebase Storage or Blaze
                upgrade is needed — contestant &amp; logo images use direct web URLs stored in
                Firestore.
              </li>
              <li>
                Deploy <code className="font-mono text-gold-light">firestore.rules</code> and{" "}
                <code className="font-mono text-gold-light">firestore.indexes.json</code>.
              </li>
              <li>
                Copy <code className="font-mono text-gold-light">.env.example</code> to{" "}
                <code className="font-mono text-gold-light">.env.local</code> and fill in your
                Firebase Web SDK + Service Account keys.
              </li>
              <li>
                Run <code className="font-mono text-gold-light">scripts/bootstrap-admin.ts</code>{" "}
                to create your admin account, then sign in at{" "}
                <code className="font-mono text-gold-light">/admin/login</code>.
              </li>
            </ol>
            <div className="pt-2 flex gap-4">
              <Link
                href="/"
                className="rounded-full bg-gold/15 ring-1 ring-gold/40 px-5 py-2.5 text-xs uppercase tracking-[0.18em] text-gold-light"
              >
                Back Home
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    redirect("/admin/login");
  }

  return <AdminDashboardClient initialAdmin={admin} />;
}
