import { ensureConversation, sessaoProntaParaEnvio } from "@/lib/automation/start-conversation";
import { depsDoDisparoWhatsapp } from "@/lib/channels/whatsapp-fluxos";
import type { EventHandler } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { dispararFluxos } from "./disparar";
import { algumFluxoEsperaEtiqueta, fluxosAtivosDaOrg } from "./etiqueta";

export const FLUXOS_ETIQUETA_HANDLER_KEY = "fluxos.etiqueta_adicionada";

/** Consome `contact.tag_added` e começa os fluxos que esperam a etiqueta, pelo WhatsApp pronto para envio. */
export const fluxoDaEtiquetaHandler: EventHandler = {
  key: FLUXOS_ETIQUETA_HANDLER_KEY,
  // Manda mensagem para fora: org parada não dispara.
  naOrgParada: "pula",
  events: ["contact.tag_added"],
  async handle(row) {
    const adicionadas = Array.isArray(row.payload?.added_tags) ? (row.payload.added_tags as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const contactId = row.entity_kind === "contact" ? row.entity_id : null;
    if (!contactId || adicionadas.length === 0) return { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "skipped", detail: "sem_contato_ou_etiqueta" };
    const db = createAdminClient();
    const org = row.organization_id;
    try {
      if (!algumFluxoEsperaEtiqueta(await fluxosAtivosDaOrg(db, org), adicionadas)) return { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "skipped", detail: "nenhum_fluxo" };
      // O gatilho é livre: o número que fala é o WhatsApp pronto para envio (a mesma escolha do resto das automações).
      const conta = await sessaoProntaParaEnvio(db, org, { preferirTelefone: true });
      if (!conta) return { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "skipped", detail: "sem_sessao_de_whatsapp" };
      let falhas = 0;
      try {
        const conversationId = await ensureConversation(db, org, contactId, conta);
        await dispararFluxos(depsDoDisparoWhatsapp(db, org, conversationId), {
          organizationId: org,
          contaId: conta,
          participanteId: contactId,
          tipo: "etiqueta_adicionada",
          etiquetas: adicionadas,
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
        falhas += 1;
        logger.warn("[fluxos.etiqueta] o fluxo falhou ao iniciar", { organization_id: org, erro: err instanceof Error ? err.message : String(err) });
      }
      // Reentrega repete com a mesma chave (`mid:<evento>`), e a execução já aberta vira "duplicado": é seguro tentar de novo.
      return falhas > 0 ? { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "error", detail: "falha_ao_iniciar" } : { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "ok" };
    } catch (err) {
      logger.error("[fluxos.etiqueta] erro", { organization_id: org, erro: err instanceof Error ? err.message : String(err) });
      return { consumer_key: FLUXOS_ETIQUETA_HANDLER_KEY, status: "error", detail: "erro_ao_ler_fluxos" };
    }
  },
};
