const TZ = "America/Sao_Paulo";
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: TZ }).format(new Date(iso));
export const formatDate = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: TZ }).format(new Date(iso));

/** "há 10 horas", "há 3 dias"… (pt-BR). Para datas futuras/ruins devolve a data curta. */
export function timeAgo(iso: string, now = Date.now()): string {
  const diff = now - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return ""; // data inválida
  if (diff < 0) return formatDate(iso);
  const rtf = new Intl.RelativeTimeFormat("pt-BR", { numeric: "always" });
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "agora há pouco";
  if (m < 60) return rtf.format(-m, "minute");
  const h = Math.floor(m / 60); if (h < 24) return rtf.format(-h, "hour");
  const d = Math.floor(h / 24); if (d < 30) return rtf.format(-d, "day");
  return formatDate(iso);
}
