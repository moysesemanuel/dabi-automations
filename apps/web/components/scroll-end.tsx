"use client";
import { useEffect, useRef } from "react";

/** Contêiner rolável que começa na mensagem mais recente (o fim) sempre que a conversa muda. */
export function ScrollEnd({ children, className, watch }: { children: React.ReactNode; className?: string; watch: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; }, [watch]);
  return <div ref={ref} className={className} tabIndex={0} role="log" aria-label="Mensagens da conversa">{children}</div>;
}
