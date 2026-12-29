import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings } from "@/lib/localDb";
import { verifyDashboardAuthToken } from "@/lib/auth/dashboardSession";
import LoginForm from "./sso-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Masuk admin" };

/** Where the dashboard sends anyone without a session. */
export default async function Page() {
  const settings = await getSettings();
  if (settings.requireLogin === false || await verifyDashboardAuthToken((await cookies()).get("auth_token")?.value)) redirect("/dashboard");
  if (settings.adminEmail && !["sso", "oidc", "saml", "both"].includes(settings.authMode)) redirect("/masuk");
  return <LoginForm />;
}
