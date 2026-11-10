import type { ContactSubscription } from "@/lib/types";

export const contactLabel = (username: string | null) => (username ? `@${username}` : "Usuário sem @");
export const initials = (username: string | null) => (username?.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?");

/** Estado da INSCRIÇÃO (não confundir com envio da automação nem com a janela de conversa). */
export function SubscriptionBadge({ s }: { s: ContactSubscription }) {
  return s === "SUBSCRIBED"
    ? <span className="badge ok">Inscrito</span>
    : <span className="badge" title="Sem interação elegível registrada">Não inscrito</span>;
}
