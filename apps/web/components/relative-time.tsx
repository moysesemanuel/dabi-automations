import { formatDateTime, timeAgo } from "@/lib/format";

/** Data relativa na tela e data completa acessível (title e <time>). */
export function RelativeTime({ iso }: { iso: string }) {
  const full = formatDateTime(iso);
  return <time dateTime={iso} title={full} aria-label={`${timeAgo(iso)}, em ${full}`}>{timeAgo(iso)}</time>;
}
