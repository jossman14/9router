import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { readSession, STORE_COOKIE } from "@/lib/store/accounts";
import Account from "./account";
import { TABS } from "./tabs";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { tab } = await params;
  return { title: TABS.find((t) => t.id === (tab?.[0] || ""))?.label };
}

export default async function Page({ params }) {
  const { tab } = await params;
  const id = tab?.[0] || "";
  if ((tab?.length || 0) > 1 || !TABS.some((t) => t.id === id)) notFound();
  if (!(await readSession((await cookies()).get(STORE_COOKIE)?.value))) redirect(`/masuk?next=/akun/${id}`);
  return <Account tab={id} />;
}
