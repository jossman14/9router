import AuthForm from "../auth-form";

export const metadata = { title: "Buat akun" };

export default async function Page({ searchParams }) {
  const { next, ref } = await searchParams;
  return <AuthForm mode="daftar" next={String(next || "")} refCode={String(ref || "").slice(0, 20)} />;
}
