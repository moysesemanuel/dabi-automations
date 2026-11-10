import type { Metadata } from "next";
import Link from "next/link";
import { registrationOpen } from "@/lib/api";
import { safeNext } from "@/lib/safe-next";
import { Logo } from "@/components/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string; next?: string }> }) {
  const { expired, next } = await searchParams;
  const open = await registrationOpen();
  return (
    <main className="split">
      <section className="split-hero" aria-labelledby="hero-title">
        <div className="brand"><Logo height={44} /></div>
        <div className="hero-body">
          <img className="hero-mark" src="/brand/favicon-color.svg" alt="" width={96} height={96} />
          <h1 id="hero-title">Bem-vindo(a) novamente</h1>
          <p className="muted">Vamos te ajudar a se conectar.</p>
        </div>
      </section>
      <section className="split-form" aria-label="Entrar">
        <div className="split-form-inner">
          {expired && <p className="alert warn" role="status">Sua sessão expirou. Entre novamente.</p>}
          <LoginForm next={safeNext(next) ?? undefined} />
          {open && <p className="muted center">Novo no DaBiChat? <Link href="/cadastro">Criar conta</Link></p>}
        </div>
      </section>
    </main>
  );
}
