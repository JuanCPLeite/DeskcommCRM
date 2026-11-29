/**
 * fluxos-acordar — acorda as esperas dos Fluxos (espera por tempo, e prazo de espera por resposta ou clique).
 *
 * Minuto a minuto: sem execução esperando responde em milissegundos (uma consulta indexada). Organização parada
 * (suspensa, arquivada) é excluída na consulta (`idsDeOrgsParadas`): ela não gasta nem fala.
 *
 * Auth: Bearer INTERNAL_CRON_SECRET|INTERNAL_SECRET (fail-closed), como os demais.
 * NOTA DE DEPLOY: o agendamento vive em `docker/scheduler/entrypoint.sh`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { acordarExecucao } from "@/lib/channels/meta-social/fluxos-ligacao";
import { acordarEsperas } from "@/lib/fluxos/acordar";
import { encerrarTravadas } from "@/lib/fluxos/store";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const db = createAdminClient();
    const resumo = await acordarEsperas({
      db,
      agora: () => new Date(),
      limite: 50,
      // Abaixo do `timeout` do scheduler (45 s) com folga para a última chamada à Meta.
      orcamentoMs: 30_000,
      orgsParadas: () => idsDeOrgsParadas(db),
      // Uma execução que passou de 10 minutos "rodando" caiu no meio: um fluxo termina em segundos.
      encerrarTravadas: (agora) => encerrarTravadas(db, agora, 10),
      acordar: (exec, porta) => acordarExecucao(db, exec, porta),
    });
    if (resumo.falhas > 0 || resumo.interrompida || resumo.travadas > 0) logger.warn("[fluxos.acordar] rodada com ressalva", { ...resumo });
    return ok(resumo, { requestId });
  } catch (err) {
    logger.error("[fluxos.acordar] rodada falhou", { erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", "A rodada de fluxos falhou.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
