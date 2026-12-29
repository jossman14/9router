import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, STORE_COOKIE } from "@/lib/store/accounts";
import AuthForm from "../auth-form";

export const metadata = { title: "Masuk" };

export default async function Page({ searchParams }) {
  const { next, ref } = await searchParams;
  if (!next && await readSession((await cookies()).get(STORE_COOKIE)?.value)) redirect("/akun");
  return <AuthForm mode="masuk" next={String(next || "")} refCode={String(ref || "").slice(0, 20)} />;
}
