import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { AppSocialDaMetaEmVigor } from "./app";
import { desafioDosApps, vagaQueAssinou, type AppDoWebhook } from "./webhook-dos-apps";

const S1 = "segredo-do-app-1-0123456789abcdef";
const S2 = "segredo-do-app-2-0123456789abcdef";

function app(parcial: Partial<AppSocialDaMetaEmVigor>): AppSocialDaMetaEmVigor {
  return { appId: null, loginConfigId: null, appSecret: null, verifyToken: null, ...parcial };
}
const dois: AppDoWebhook[] = [
  { vaga: 1, app: app({ appSecret: S1, verifyToken: "t1" }) },
  { vaga: 2, app: app({ appSecret: S2, verifyToken: "t2" }) },
];
function assinatura(corpo: string, segredo: string): string {
  return `sha256=${createHmac("sha256", segredo).update(corpo).digest("hex")}`;
}

describe("vagaQueAssinou", () => {
  it("diz de qual app veio a entrega pela chave que assina", () => {
    expect(vagaQueAssinou(dois, "{}", assinatura("{}", S1))).toBe(1);
    expect(vagaQueAssinou(dois, "{}", assinatura("{}", S2))).toBe(2);
  });

  it("chave de fora, cabeçalho ausente e corpo adulterado não passam", () => {
    expect(vagaQueAssinou(dois, "{}", assinatura("{}", "outra-chave-com-mais-de-dezesseis"))).toBeNull();
    expect(vagaQueAssinou(dois, "{}", null)).toBeNull();
    expect(vagaQueAssinou(dois, '{"a":1}', assinatura("{}", S1))).toBeNull();
  });

  it("app sem chave não assina nada, nem uma assinatura feita com chave vazia", () => {
    const semChave: AppDoWebhook[] = [{ vaga: 1, app: app({}) }];
    expect(vagaQueAssinou(semChave, "{}", assinatura("{}", ""))).toBeNull();
  });
});

describe("desafioDosApps", () => {
  const q = (token: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "42" });

  it("aceita o token de qualquer app e devolve o desafio", () => {
    expect(desafioDosApps(dois, q("t1"))).toBe("42");
    expect(desafioDosApps(dois, q("t2"))).toBe("42");
  });

  it("recusa token desconhecido e app sem token", () => {
    expect(desafioDosApps(dois, q("zzz"))).toBeNull();
    expect(desafioDosApps([{ vaga: 1, app: app({}) }], q(""))).toBeNull();
  });
});
