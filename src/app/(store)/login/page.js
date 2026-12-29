import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings } from "@/lib/localDb";
import { verifyDashboardAuthToken } from "@/lib/auth/dashboardSession";
import LoginForm from "./sso-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Masuk admin" };

/** Where the dashboard sends anyone without a session. */
export default async function Page() {
  const settings = await getSettings();
  // The dashboard turns these hosts away while access through a tunnel is off; sending them back would loop.
  const host = ((await headers()).get("host") || "").split(":")[0].toLowerCase();
  const tunnel = settings.tunnelDashboardAccess !== true && [settings.tunnelUrl, settings.tailscaleUrl].some((u) => u && URL.canParse(u) && new URL(u).hostname === host);
  if (!tunnel && (settings.requireLogin === false || await verifyDashboardAuthToken((await cookies()).get("auth_token")?.value))) redirect("/dashboard");
  if (settings.adminEmail && !["sso", "oidc", "saml", "both"].includes(settings.authMode)) redirect("/masuk?next=/dashboard");
  return <LoginForm />;
}
