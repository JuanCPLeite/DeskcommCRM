import { describe, expect, it } from "vitest";

import { eventoDeEntradaDoWebhook } from "./fluxos-ligacao";
import type { MetaSocialEvento } from "./webhook";

const base: MetaSocialEvento = {
  tipo: "mensagem",
  contaId: "ig-1",
  participanteId: "pessoa-1",
  mid: "mid-1",
  texto: "oi",
  anexos: [],
  enviadoEm: new Date("2026-11-28T15:00:00.000Z"),
};
const ORG = "org-A";

describe("eventoDeEntradaDoWebhook: o que vira entrada de fluxo", () => {
  it("DM comum vira `dm`", () => {
    expect(eventoDeEntradaDoWebhook(ORG, base)).toMatchObject({ tipo: "dm", texto: "oi", organizationId: ORG, comentarioId: null });
  });

  it("DM que responde a um Story vira `resposta_story`, com o id do Story como mídia", () => {
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, replyToStory: "story-9" })).toMatchObject({ tipo: "resposta_story", midiaId: "story-9" });
  });

  it("comentário vira `comentario`, com o id do comentário, o produto e a Live", () => {
    const r = eventoDeEntradaDoWebhook(ORG, { ...base, tipo: "comentario", mid: "com-7", midiaId: "m-1", produto: "REELS", aoVivo: true });
    expect(r).toMatchObject({ tipo: "comentario", comentarioId: "com-7", mid: "com-7", midiaId: "m-1", produto: "REELS", aoVivo: true });
  });

  it("clique em botão vira `postback`, levando o payload", () => {
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, tipo: "postback", payload: "fluxo:e1:b1" })).toMatchObject({ tipo: "postback", payload: "fluxo:e1:b1" });
  });

  it("o eco (a DM que o próprio CRM mandou) e os campos sem tratamento NÃO entram: o fluxo não responde a si mesmo", () => {
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, tipo: "eco" })).toBeNull();
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, tipo: "outro" })).toBeNull();
  });

  it("evento sem participante ou sem id não entra", () => {
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, participanteId: "" })).toBeNull();
    expect(eventoDeEntradaDoWebhook(ORG, { ...base, mid: "" })).toBeNull();
  });
});
