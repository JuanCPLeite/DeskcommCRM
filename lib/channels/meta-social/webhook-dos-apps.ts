/**
 * O webhook da Meta chega por UMA URL e pode vir de qualquer um dos apps da instalação (vagas 1 e 2).
 * Só a chave diz de qual veio: a assinatura é conferida contra cada app, e o handshake contra o token de
 * cada um. Quem responde "veio do app X" é o app cuja chave assina — nada que o corpo diga entra na conta.
 *
 * Funções puras: a rota carrega os apps (`appsSociaisDaMeta`) e passa para cá, o que deixa a regra
 * testável sem banco nem rede.
 */
import { verificationChallenge, verifyMetaSignature } from "@/lib/channels/meta/webhook";

import type { AppSocialDaMetaEmVigor, VagaDoAppSocial } from "./app";

export interface AppDoWebhook {
  readonly vaga: VagaDoAppSocial;
  readonly app: AppSocialDaMetaEmVigor;
}

/** A vaga cuja chave assina o corpo, ou `null` (sem chave cadastrada, sem cabeçalho ou assinatura de outro app). */
export function vagaQueAssinou(apps: readonly AppDoWebhook[], corpo: string, cabecalho: string | null): VagaDoAppSocial | null {
  for (const { vaga, app } of apps) {
    // Fail-closed: app sem chave não assina nada.
    if (app.appSecret && verifyMetaSignature(corpo, cabecalho, app.appSecret)) return vaga;
  }
  return null;
}

/** O `hub.challenge` quando o token enviado é o de algum app; `null` quando nenhum o reconhece. */
export function desafioDosApps(apps: readonly AppDoWebhook[], params: URLSearchParams): string | null {
  for (const { app } of apps) {
    if (!app.verifyToken) continue;
    const desafio = verificationChallenge(params, app.verifyToken);
    if (desafio !== null) return desafio;
  }
  return null;
}
