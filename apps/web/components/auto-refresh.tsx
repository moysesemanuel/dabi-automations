"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Recarrega os dados da tela (sem perder o que está digitado) a cada `seconds`, só com a aba visível, e ao voltar para ela. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") router.refresh(); };
    const id = window.setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [router, seconds]);
  return null;
}
