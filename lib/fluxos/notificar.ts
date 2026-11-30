/**
 * O passo "Notificar" dos Fluxos: um aviso na Central de avisos da equipe, apontando para o contato. Nenhuma mensagem
 * sai para fora (nem para o contato, nem para o WhatsApp da empresa): quem monta o fluxo escolhe só o TEXTO, nunca um
 * destinatário, que é a porta de spam que a ação de aviso do produto fechou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function avisarAEquipe(db: SupabaseClient, org: string, contactId: string, titulo: string, mensagem: string): Promise<string> {
  const t = titulo.trim().slice(0, 120);
  if (t === "") throw new Error("o aviso ficou sem título: escreva o título no passo");
  // O contato precisa ser da organização: o aviso aponta para ele.
  const { data: contato, error: erroDoContato } = await db.from("contacts").select("id").eq("organization_id", org).eq("id", contactId).maybeSingle();
  if (erroDoContato) throw new Error(`não deu para conferir o contato: ${erroDoContato.code ?? erroDoContato.message}`);
  if (!contato) throw new Error("o contato não existe mais");
  const { error } = await db.from("agent_inbox_items").insert({
    organization_id: org,
    kind: "other",
    severity: "info",
    title: t,
    body: mensagem.trim() === "" ? null : mensagem.trim().slice(0, 600),
    ref_kind: "contact",
    ref_id: contactId,
  });
  if (error) throw new Error(`não deu para gravar o aviso: ${error.code ?? error.message}`);
  return "aviso na Central";
}
