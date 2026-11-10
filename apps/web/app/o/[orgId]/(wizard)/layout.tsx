import Link from "next/link";
import { Logo } from "@/components/logo";

/** Tela cheia e focada (sem menu lateral): só a marca e a saída do assistente. */
export default async function WizardLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return (
    <div className="wz-shell">
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <header className="wz-top">
        <Link href={`/o/${orgId}`} aria-label="DaBiChat — voltar ao início"><Logo height={30} /></Link>
        <Link className="btn ghost" href={`/o/${orgId}/automacoes`}>Cancelar</Link>
      </header>
      <main id="conteudo" tabIndex={-1} className="wz-main">{children}</main>
    </div>
  );
}
