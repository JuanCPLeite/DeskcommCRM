import { ensureConversation, sessaoProntaParaEnvio } from "@/lib/automation/start-conversation";
import { depsDoDisparoWhatsapp } from "@/lib/channels/whatsapp-fluxos";
import type { EventHandler } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { dispararFluxos } from "./disparar";
import { algumFluxoEspera, fluxosAtivosDaOrg } from "./etiqueta";
import type { EventoDoFluxo } from "./casar";

export const FLUXOS_CONTATO_HANDLER_KEY = "fluxos.contato";

/** Quem cria contato em LOTE: importar uma planilha ou sincronizar a agenda do celular não dispara mensagem em massa. */
export const ORIGENS_EM_LOTE: readonly string[] = ["import_csv", "whatsapp_agenda"];

/** Os campos que a edição mudou: as colunas (`fields`) e as chaves dos campos personalizados (`custom_field_keys`). Só nomes. */
export function camposDoEvento(payload: Record<string, unknown> | null | undefined): string[] {
  const doisNomes = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return [...new Set([...doisNomes(payload?.fields), ...doisNomes(payload?.custom_field_keys)])];
}

/** Consome `contact.created` e `contact.updated` e começa os fluxos "Contato criado" e "Campo alterado", pelo WhatsApp pronto para envio. */
export const fluxoDoContatoHandler: EventHandler = {
  key: FLUXOS_CONTATO_HANDLER_KEY,
  // Manda mensagem para fora: org parada não dispara.
  naOrgParada: "pula",
  events: ["contact.created", "contact.updated"],
  async handle(row) {
    const contactId = row.entity_kind === "contact" ? row.entity_id : null;
    if (!contactId) return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "skipped", detail: "sem_contato" };
    const criado = row.event_type === "contact.created";
    if (criado && ORIGENS_EM_LOTE.includes(String(row.payload?.source ?? ""))) return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "skipped", detail: "origem_em_lote" };
    const campos = criado ? [] : camposDoEvento(row.payload);
    if (!criado && campos.length === 0) return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "skipped", detail: "sem_campo" };
    const tipo: EventoDoFluxo["tipo"] = criado ? "contato_criado" : "campo_alterado";
    const db = createAdminClient();
    const org = row.organization_id;
    try {
      const evento: EventoDoFluxo = { tipo, texto: "", midiaId: null, produto: null, aoVivo: false, campos };
      if (!algumFluxoEspera(await fluxosAtivosDaOrg(db, org), evento)) return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "skipped", detail: "nenhum_fluxo" };
      const conta = await sessaoProntaParaEnvio(db, org, { preferirTelefone: true });
      if (!conta) return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "skipped", detail: "sem_sessao_de_whatsapp" };
      try {
        const conversationId = await ensureConversation(db, org, contactId, conta);
        await dispararFluxos(depsDoDisparoWhatsapp(db, org, conversationId), {
          organizationId: org,
          contaId: conta,
          participanteId: contactId,
          tipo,
          campos,
          texto: null,
          midiaId: null,
          produto: null,
          aoVivo: false,
          comentarioId: null,
          mid: row.id,
          payload: null,
          enviadoEm: new Date(),
        });
      } catch (err) {
        logger.warn("[fluxos.contato] o fluxo falhou ao iniciar", { organization_id: org, erro: err instanceof Error ? err.message : String(err) });
        // Reentrega repete com a mesma chave (`mid:<evento>`), e a execução já aberta vira "duplicado": é seguro tentar de novo.
        return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "error", detail: "falha_ao_iniciar" };
      }
      return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "ok" };
    } catch (err) {
      logger.error("[fluxos.contato] erro", { organization_id: org, erro: err instanceof Error ? err.message : String(err) });
      return { consumer_key: FLUXOS_CONTATO_HANDLER_KEY, status: "error", detail: "erro_ao_ler_fluxos" };
    }
  },
};
