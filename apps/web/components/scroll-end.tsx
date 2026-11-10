"use client";
import { useEffect, useRef } from "react";

/**
 * Contêiner rolável das mensagens. Ao abrir outra conversa, vai para o fim (mensagem mais recente). Quando chega mensagem nova na mesma
 * conversa, só acompanha o fim se a pessoa já estava perto dele (para não tirar quem está lendo o histórico do lugar).
 */
export function ScrollEnd({ children, className, conversation, count }: { children: React.ReactNode; className?: string; conversation: string; count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ c: string; n: number } | null>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const same = last.current?.c === conversation;
    if (!same || stick.current) el.scrollTop = el.scrollHeight;
    last.current = { c: conversation, n: count };
  }, [conversation, count]);
  return <div ref={ref} className={className} tabIndex={0} role="log" aria-label="Mensagens da conversa" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>{children}</div>;
}
