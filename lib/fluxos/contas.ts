/**
 * As contas em que um fluxo pode valer: as do Instagram (`social_account_id`) e os números de WhatsApp (o id da conexão).
 * Fonte única da tela do gatilho e da publicação, que confere se os passos combinam com o canal do gatilho.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { PROVIDERS_DE_WHATSAPP } from "@/lib/channels/capabilities";

import type { ContaComCanal } from "./canais";

/** O nome da conta do Instagram sem o prefixo da rede ("Instagram · loja" -> "loja"). */
function semPrefixoDaRede(nome: string | null): string {
  return typeof nome === "string" ? nome.replace(/^instagram\s*·\s*/i, "") : "";
}

/** O nome que a pessoa deu à conexão de WhatsApp; sem nome, o próprio canal. */
function nomeDaConexaoOuPadrao(nome: string | null): string {
  const limpo = typeof nome === "string" ? nome.trim() : "";
  return limpo === "" ? "WhatsApp" : limpo;
}

export interface ContaDoFluxoDaOrg extends ContaComCanal {
  username: string;
}

export async function contasDoFluxoDaOrg(db: SupabaseClient, orgId: string): Promise<{ ok: true; contas: ContaDoFluxoDaOrg[] } | { ok: false; codigo: string | undefined }> {
  const [instagram, whatsapp] = await Promise.all([
    db
      .from("channel_sessions")
      .select("social_account_id, display_name")
      .eq("organization_id", orgId)
      .eq("provider", "meta_social")
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
    db
      .from("channel_sessions")
      .select("id, display_name")
      .eq("organization_id", orgId)
      .in("provider", [...PROVIDERS_DE_WHATSAPP])
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
  ]);
  const erro = instagram.error ?? whatsapp.error;
  if (erro) return { ok: false, codigo: erro.code };
  const doInstagram = ((instagram.data ?? []) as { social_account_id: string | null; display_name: string | null }[])
    .filter((c) => c.social_account_id)
    .map((c) => ({ ig_id: c.social_account_id as string, username: semPrefixoDaRede(c.display_name), canal: "instagram" as const }));
  // No WhatsApp a "conta" do gatilho é a própria conexão (o número); o nome é o que a pessoa deu a ela.
  const doWhatsapp = ((whatsapp.data ?? []) as { id: string; display_name: string | null }[]).map((c) => ({
    ig_id: c.id,
    username: nomeDaConexaoOuPadrao(c.display_name),
    canal: "whatsapp" as const,
  }));
  return { ok: true, contas: [...doInstagram, ...doWhatsapp] };
}
