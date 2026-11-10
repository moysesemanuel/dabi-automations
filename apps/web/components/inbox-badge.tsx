"use client";
import { useEffect, useState } from "react";
import { getUnread } from "@/app/o/[orgId]/(shell)/caixa-de-entrada/actions";

export const INBOX_CHANGED = "dabi:inbox-changed";

/** Bolinha vermelha com o número de conversas não lidas. Consulta a cada 10 s (aba visível), ao voltar à aba e quando a caixa avisa que mudou. */
export function InboxBadge({ orgId }: { orgId: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => { if (document.visibilityState !== "visible") return; const v = await getUnread(orgId).catch(() => null); if (alive && v !== null) setN(v); };
    load();
    const id = window.setInterval(load, 10_000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(INBOX_CHANGED, load);
    return () => { alive = false; window.clearInterval(id); document.removeEventListener("visibilitychange", load); window.removeEventListener(INBOX_CHANGED, load); };
  }, [orgId]);
  if (n <= 0) return null;
  return <span className="nav-badge" role="status"><span aria-hidden="true">{n > 9 ? "9+" : n}</span><span className="sr-only">{n} conversa(s) não lida(s)</span></span>;
}
