import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getProjects, getQuotesLive } from "./actions";
import { ProjeTakipClient } from "./ProjeTakipClient";

export const dynamic = "force-dynamic";

export default async function ProjeTakipPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profileData } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const profile = profileData as { role?: string } | null;
  const cookieStore = await cookies();
  const isActualAdmin = profile?.role === "admin";
  const role = isActualAdmin ? cookieStore.get("app_active_role")?.value || "admin" : profile?.role || "depo";
  if (!["admin", "muhasebe1", "satis"].includes(role)) redirect("/dashboard");

  const projects = await getProjects();
  const quoteIds = [...new Set(projects.flatMap((p) => p.quotes.map((q) => q.quote_id)))];
  const quotes = await getQuotesLive(quoteIds);

  return <ProjeTakipClient initialProjects={projects} quotesLive={quotes} canDelete={role === "admin" || role === "muhasebe1"} />;
}
