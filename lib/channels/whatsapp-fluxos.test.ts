import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: vi.fn(async () => ({ id: "m1" })) }));
vi.mock("@/lib/fluxos/store", () => ({ listarAtivosDaConta: vi.fn() }));
vi.mock("@/lib/fluxos/disparar", async (orig) => ({ ...(await orig<typeof import("@/lib/fluxos/disparar")>()), dispararFluxos: vi.fn() }));

import { dispararFluxos } from "@/lib/fluxos/disparar";
import { listarAtivosDaConta } from "@/lib/fluxos/store";

import { dispararDoWhatsapp, fluxoTomaAMensagemDoWhatsapp, fluxosAtivosDoNumero, textoComBotoes } from "./whatsapp-fluxos";

const db = {} as never;
const gat = (id: string, conta: string | null) => ({ id, tipo: "dm", palavras: [], modo: "qualquer", conta, resposta_publica: [] });
const ativo = (id: string, gatilhos: unknown[]) => ({ id, versao: 1, fluxo: { gatilhos, nos: [] } });
const msg = { organizationId: "o", contactId: "c", conversationId: "v", channelSessionId: "sessao-1", messageId: "mid-1", texto: "oi" };

describe("textoComBotoes", () => {
  it("vira linhas de texto: botão de resposta pelo título, link com a URL", () => {
    expect(textoComBotoes("Escolha", [{ id: "a", titulo: "Sim", acao: "postback" }, { id: "b", titulo: "Site", acao: "url", url: "https://x.com" }])).toBe("Escolha\n\n• Sim\n• Site: https://x.com");
    expect(textoComBotoes("Oi", [])).toBe("Oi");
  });
});

describe("fluxosAtivosDoNumero", () => {
  it("só vale o gatilho que escolheu ESTE número; 'todas as contas' é do Instagram", async () => {
    vi.mocked(listarAtivosDaConta).mockResolvedValue([ativo("f1", [gat("g1", null)]), ativo("f2", [gat("g2", "sessao-1")]), ativo("f3", [gat("g3", "sessao-1"), gat("g4", null)])] as never);
    const r = await fluxosAtivosDoNumero(db, "o", "sessao-1");
    expect(r.map((x) => x.id)).toEqual(["f2", "f3"]);
    expect(r[1]!.fluxo.gatilhos.map((g) => g.id)).toEqual(["g3"]);
  });
});

describe("fluxoTomaAMensagemDoWhatsapp", () => {
  it("é verdade quando um gatilho deste número casa, e falso sem id de mensagem", async () => {
    vi.mocked(listarAtivosDaConta).mockResolvedValue([ativo("f2", [gat("g2", "sessao-1")])] as never);
    expect(await fluxoTomaAMensagemDoWhatsapp(db, msg)).toBe(true);
    expect(await fluxoTomaAMensagemDoWhatsapp(db, { ...msg, messageId: null })).toBe(false);
  });
  it("nunca lança: erro de leitura vira falso (o agente atende)", async () => {
    vi.mocked(listarAtivosDaConta).mockRejectedValue(new Error("x"));
    expect(await fluxoTomaAMensagemDoWhatsapp(db, msg)).toBe(false);
  });
});

describe("dispararDoWhatsapp", () => {
  it("devolve verdadeiro só quando o fluxo iniciou ou retomou", async () => {
    vi.mocked(dispararFluxos).mockResolvedValueOnce({ acao: "iniciada" });
    expect(await dispararDoWhatsapp(db, msg)).toBe(true);
    vi.mocked(dispararFluxos).mockResolvedValueOnce({ acao: "retomada" });
    expect(await dispararDoWhatsapp(db, msg)).toBe(true);
    vi.mocked(dispararFluxos).mockResolvedValueOnce({ acao: "nenhum_fluxo" });
    expect(await dispararDoWhatsapp(db, msg)).toBe(false);
    vi.mocked(dispararFluxos).mockResolvedValueOnce({ acao: "duplicado" });
    expect(await dispararDoWhatsapp(db, msg)).toBe(false);
  });
  it("não lança quando o disparo falha", async () => {
    vi.mocked(dispararFluxos).mockRejectedValueOnce(new Error("boom"));
    expect(await dispararDoWhatsapp(db, msg)).toBe(false);
  });
});
