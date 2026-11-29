/**
 * A varredura que ACORDA as esperas dos fluxos (o cron `fluxos-acordar`). Pega as execuções `esperando` cujo
 * prazo venceu e as retoma: espera por tempo sai pela `saida`; espera por resposta ou clique que estourou o
 * prazo sai por `tempo_esgotado`. Espera SEM prazo (`acordar_em` nulo) nunca entra: quem a acorda é a pessoa.
 *
 * Organização parada (suspensa, arquivada) fica de fora já NA consulta, e sua espera continua `esperando` até
 * ela voltar a operar. A varredura tem orçamento de tempo: o que não coube fica para a rodada seguinte.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { execucoesParaAcordar, type ExecucaoParada } from "./store";

export interface DepsDoAcordar {
  db: SupabaseClient;
  agora(): Date;
  limite: number;
  orcamentoMs: number;
  orgsParadas(): Promise<string[]>;
  /** Encerra as execuções que ficaram `rodando` além do limite; devolve quantas. */
  encerrarTravadas(agora: Date): Promise<number>;
  acordar(exec: ExecucaoParada, porta: "saida" | "tempo_esgotado"): Promise<unknown>;
}

export interface ResumoDoAcordar {
  vencidas: number;
  acordadas: number;
  puladas: number;
  falhas: number;
  interrompida: boolean;
  travadas: number;
}

export async function acordarEsperas(d: DepsDoAcordar): Promise<ResumoDoAcordar> {
  const inicio = Date.now();
  const paradas = await d.orgsParadas();
  const vencidas = await execucoesParaAcordar(d.db, d.agora(), d.limite, paradas);
  const resumo: ResumoDoAcordar = { vencidas: vencidas.length, acordadas: 0, puladas: 0, falhas: 0, interrompida: false, travadas: 0 };
  // Antes de acordar: a faxina não depende de haver espera vencida.
  resumo.travadas = await d.encerrarTravadas(d.agora());

  for (const exec of vencidas) {
    if (Date.now() - inicio >= d.orcamentoMs) {
      resumo.interrompida = true;
      break;
    }
    try {
      await d.acordar(exec, exec.esperaPor === "tempo" ? "saida" : "tempo_esgotado");
      resumo.acordadas += 1;
    } catch {
      // Uma execução que quebra não pode travar as outras; `acordarExecucao` já registra o motivo no log.
      resumo.falhas += 1;
    }
  }
  return resumo;
}
