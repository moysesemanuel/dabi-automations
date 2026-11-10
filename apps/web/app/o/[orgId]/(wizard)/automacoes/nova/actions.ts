"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { api } from "@/lib/api";
export interface FormState { ok?: boolean; error?: string }

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const flag = (f: FormData, k: string) => f.get(k) === "on";

/**
 * Cria a automação pelo MESMO endpoint de sempre. "Salvar desativada" = cria e em seguida pausa pelo endpoint de estado existente
 * (o contrato de criação não aceita estado; não há estado novo no backend). Todas as regras são validadas pela API.
 */
export async function saveWizardAutomation(orgId: string, _prev: FormState | undefined, f: FormData): Promise<FormState> {
  const activate = f.get("activate") === "1"; // botão de envio escolhido: "Salvar e ativar" (1) ou "Salvar desativada" (0)
  const replyFormat = text(f, "replyFormat") === "BUTTON" ? "BUTTON" : "TEXT";
  const dmEnabled = flag(f, "dmEnabled");
  const publicReplyEnabled = flag(f, "publicReplyEnabled");
  const linkUrl = text(f, "linkUrl"); const buttonTitle = text(f, "buttonTitle"); const pubMsg = text(f, "publicReplyMessage");
  const o = encodeURIComponent(orgId);
  const created = await api<{ id: string }>(`/orgs/${o}/automations`, {
    method: "POST",
    body: {
      socialAccountId: text(f, "socialAccountId"), mediaId: text(f, "mediaId"), keyword: text(f, "keyword"),
      replyMessage: text(f, "replyMessage") || "-", replyFormat, dmEnabled, publicReplyEnabled,
      ...(linkUrl ? { linkUrl } : {}), ...(replyFormat === "BUTTON" && buttonTitle ? { buttonTitle } : {}), ...(publicReplyEnabled && pubMsg ? { publicReplyMessage: pubMsg } : {}),
    },
  });
  if (!created.ok) return { error: created.message };
  if (!activate) {
    const p = await api(`/orgs/${o}/automations/${encodeURIComponent(created.data.id)}/status`, { method: "PATCH", body: { status: "PAUSED" } });
    if (!p.ok) {
      revalidatePath(`/o/${orgId}/automacoes`);
      return { error: "A automação foi criada, mas não foi possível deixá-la desativada. Confira o estado dela na lista de automações antes de continuar." };
    }
  }
  revalidatePath(`/o/${orgId}/automacoes`);
  redirect(`/o/${orgId}/automacoes?salva=${activate ? "ativa" : "desativada"}`);
}
