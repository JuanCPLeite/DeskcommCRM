/**
 * O passo "Atendente" dos Fluxos: passa o contato para uma pessoa da equipe. A carteira do contato vai para ela e as
 * conversas abertas dele que estão com OUTRA pessoa também (conversa sem dono fica onde está: é fila ou a IA atendendo).
 *
 * Usa as MESMAS duas portas da ação de automação "Atribuir responsável" (`fn_definir_carteira_do_cliente` e
 * `fn_passar_conversas_do_contato`), com a origem `automacao`: a função aceita ator nulo só com ela. Inventar uma terceira
 * régua de dono é o defeito que a #3479 mediu.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function passarAoAtendente(db: SupabaseClient, org: string, contactId: string, userId: string): Promise<string> {
  // Quem recebe tem de ser membro ATIVO da organização e atender (visualizador não atende).
  const { data: membro, error: erroDoMembro } = await db
    .from("user_organizations")
    .select("user_id, role")
    .eq("organization_id", org)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .maybeSingle();
  if (erroDoMembro) throw new Error(`não deu para conferir o atendente: ${erroDoMembro.code ?? erroDoMembro.message}`);
  if (!membro) throw new Error("atendente_fora_da_organizacao: escolha de novo a pessoa neste passo");
  if ((membro as { role: string }).role === "viewer") throw new Error("atendente_sem_permissao_de_atender: visualizador não atende");

  const { error: erroDaCarteira } = await db.rpc("fn_definir_carteira_do_cliente", { p_org: org, p_actor: null, p_contact: contactId, p_dono: userId, p_origem: "automacao" });
  if (erroDaCarteira) throw new Error(`não deu para passar a carteira: ${erroDaCarteira.code ?? erroDaCarteira.message}`);

  const { data, error } = await db.rpc("fn_passar_conversas_do_contato", { p_org: org, p_contact: contactId, p_dono: userId });
  if (error) throw new Error(`não deu para passar as conversas: ${error.code ?? error.message}`);
  return `carteira e ${typeof data === "number" ? data : 0} conversa(s)`;
}
