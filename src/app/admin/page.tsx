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
            <h1 className="font-serif text-4xl text-ivory">Connect Your Database</h1>
            <p className="text-sm text-stone leading-relaxed">
              No Supabase credentials were detected in the environment. To launch the Ghori
              Fashion Designer voting platform in production:
            </p>
            <ol className="list-decimal list-inside space-y-2 text-xs text-ivory/85 leading-relaxed">
              <li>Create a Supabase project and run <code className="font-mono text-gold-light">supabase/migrations/0001_initial_schema.sql</code>.</li>
              <li>Create your admin user in Supabase Auth and insert their UUID/email into <code className="font-mono text-gold-light">admin_users</code>.</li>
              <li>Copy <code className="font-mono text-gold-light">.env.example</code> to <code className="font-mono text-gold-light">.env.local</code> and fill in the keys.</li>
              <li>Restart the server and sign in at <code className="font-mono text-gold-light">/admin/login</code>.</li>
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
