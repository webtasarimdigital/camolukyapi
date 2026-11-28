import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTasks, getAssignableUsers } from "@/lib/tasks/actions";
import { GorevlerClient } from "./GorevlerClient";

export const dynamic = "force-dynamic";

const ALLOWED = ["admin", "muhasebe1", "satis", "depo", "sofor"];

export default async function GorevlerPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profileData } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  const profile = profileData as { role?: string; full_name?: string } | null;
  const cookieStore = await cookies();
  const isActualAdmin = profile?.role === "admin";
  const role = isActualAdmin ? cookieStore.get("app_active_role")?.value || "admin" : profile?.role || "depo";
  if (!ALLOWED.includes(role)) redirect("/dashboard");

  const canManage = role === "admin" || role === "muhasebe1";
  const [tasks, users] = await Promise.all([getTasks(), canManage ? getAssignableUsers() : Promise.resolve([])]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });

  return (
    <GorevlerClient
      initialTasks={tasks}
      users={users}
      canManage={canManage}
      currentUserId={user.id}
      today={today}
    />
  );
}
