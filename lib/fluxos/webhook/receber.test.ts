import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock("@/lib/webhooks/secrets", () => ({ decryptWebhookSecret: vi.fn(async () => "whsec_teste") }));
vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: vi.fn(async () => "conv-1") }));
vi.mock("@/lib/channels/whatsapp-fluxos", () => ({ depsDoDisparoWhatsapp: vi.fn(() => ({})) }));
vi.mock("@/lib/channels/meta-social/fluxos-ligacao", () => ({ etiquetarContato: vi.fn(async () => undefined) }));
vi.mock("@/lib/fluxos/portas-do-crm", () => ({ portasDoCrm: vi.fn(() => ({ definirCampo: vi.fn(async () => undefined) })) }));
vi.mock("@/lib/fluxos/disparar", () => ({ dispararFluxos: vi.fn(async () => ({ acao: "iniciada", execucao: "exec-1" })) }));
vi.mock("./contato", () => ({ resolverContatoDoWebhook: vi.fn(async () => ({ ok: true, contactId: "c-1", criado: false })) }));

import { dispararFluxos } from "@/lib/fluxos/disparar";

import { receberWebhookDeFluxo, variaveisDoWebhook, type Chamada } from "./receber";

const gatilho = { id: "g1", tipo: "webhook", palavras: [], modo: "qualquer", conta: "sessao-1", resposta_publica: [], mapeamento: [] };
const fluxoValido = { nome: "F", gatilhos: [gatilho], nos: [{ id: "n1", tipo: "agente_ia" }], ligacoes: [{ de: "g1", porta: "saida", para: "n1" }] };

interface Cenario {
  fluxo: Record<string, unknown> | null;
  duplicatas: unknown[];
}
let cenario: Cenario;
let inseridas: Record<string, unknown>[];

function fakeDb() {
  const construtor = (tabela: string): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "maybeSingle") return async () => ({ data: tabela === "fluxos" ? cenario.fluxo : null });
          if (prop === "single") return async () => ({ data: { id: `entrega-${inseridas.length}` }, error: null });
          if (prop === "then") return (res: (v: unknown) => void) => res({ data: tabela === "fluxo_webhook_entregas" ? cenario.duplicatas : [], error: null });
          if (prop === "insert") return (linha: Record<string, unknown>) => (inseridas.push(linha), construtor(tabela));
          return () => construtor(tabela);
        },
      },
    );
  return { from: (t: string) => construtor(t) } as never;
}

const corpoJson = JSON.stringify({ nome: "Ana", telefone: "(65) 99241-0490", email: "ana@x.com", tags: ["vip"] });
const assinar = (c: string) => createHmac("sha256", "whsec_teste").update(c).digest("hex");
const chamada = (extra: Partial<Chamada> = {}): Chamada => ({ token: "tok", bruto: corpoJson, tipoDeConteudo: "application/json", assinatura: assinar(corpoJson), autorizacao: null, chave: null, ...extra });

beforeEach(() => {
  inseridas = [];
  cenario = { fluxo: { id: "f1", organization_id: "org-1", ativo: true, rascunho: fluxoValido, publicado: fluxoValido, webhook_segredo_cifrado: "\xabc", webhook_ouvindo_ate: null }, duplicatas: [] };
  vi.mocked(dispararFluxos).mockClear();
});

describe("receberWebhookDeFluxo", () => {
  it("token desconhecido: 404 e nada gravado", async () => {
    cenario.fluxo = null;
    const r = await receberWebhookDeFluxo(fakeDb(), chamada());
    expect(r.status).toBe(404);
    expect(inseridas).toHaveLength(0);
  });

  it("credencial errada: 401, registrada como recusada, e o fluxo não roda", async () => {
    const r = await receberWebhookDeFluxo(fakeDb(), chamada({ assinatura: "ff", autorizacao: null }));
    expect(r.status).toBe(401);
    expect(inseridas[0]).toMatchObject({ estado: "recusada", motivo: "credencial_invalida", organization_id: "org-1", fluxo_id: "f1" });
    expect(dispararFluxos).not.toHaveBeenCalled();
  });

  it("corpo grande demais: 413 sem ler", async () => {
    const r = await receberWebhookDeFluxo(fakeDb(), chamada({ bruto: "x".repeat(300_000) }));
    expect(r.status).toBe(413);
    expect(inseridas[0]).toMatchObject({ estado: "recusada", motivo: "corpo_grande" });
  });

  it("JSON quebrado: 400", async () => {
    const bruto = "{nao e json";
    const r = await receberWebhookDeFluxo(fakeDb(), chamada({ bruto, assinatura: assinar(bruto) }));
    expect(r.status).toBe(400);
    expect(inseridas[0]).toMatchObject({ motivo: "json_invalido" });
  });

  it("entrega válida: executa o fluxo para o contato, com o corpo mapeado nas variáveis", async () => {
    const r = await receberWebhookDeFluxo(fakeDb(), chamada());
    expect(r).toEqual({ status: 200, corpo: { ok: true, estado: "executada", execucao: "exec-1" } });
    const evento = vi.mocked(dispararFluxos).mock.calls[0]![1];
    expect(evento).toMatchObject({ tipo: "webhook", fluxoId: "f1", contaId: "sessao-1", participanteId: "c-1", organizationId: "org-1" });
    expect(evento.vars).toEqual({ webhook: { telefone: "65992410490", nome: "Ana", email: "ana@x.com", etiquetas: ["vip"], corpo: JSON.parse(corpoJson) } });
    expect(inseridas[0]).toMatchObject({ estado: "executada", contact_id: "c-1" });
  });

  it("corpo repetido há pouco: duplicada, sem segunda execução", async () => {
    cenario.duplicatas = [{ id: "antiga" }];
    const r = await receberWebhookDeFluxo(fakeDb(), chamada());
    expect(r.corpo).toMatchObject({ ok: true, estado: "duplicada" });
    expect(dispararFluxos).not.toHaveBeenCalled();
  });

  it("ouvindo: registra o corpo e o mapeamento e NÃO executa, mesmo com o fluxo desligado", async () => {
    cenario.fluxo = { ...cenario.fluxo!, ativo: false, publicado: null, webhook_ouvindo_ate: new Date(Date.now() + 60_000).toISOString() };
    const r = await receberWebhookDeFluxo(fakeDb(), chamada());
    expect(r.corpo).toMatchObject({ ok: true, estado: "ouvida" });
    expect(inseridas[0]).toMatchObject({ estado: "ouvida" });
    expect(dispararFluxos).not.toHaveBeenCalled();
  });

  it("fluxo desligado fora do modo ouvir: 409", async () => {
    cenario.fluxo = { ...cenario.fluxo!, ativo: false };
    expect((await receberWebhookDeFluxo(fakeDb(), chamada())).status).toBe(409);
  });

  it("gatilho sem número de WhatsApp: 422 dizendo o motivo", async () => {
    const semConta = { ...fluxoValido, gatilhos: [{ ...gatilho, conta: null }] };
    cenario.fluxo = { ...cenario.fluxo!, publicado: semConta };
    const r = await receberWebhookDeFluxo(fakeDb(), chamada());
    expect(r).toMatchObject({ status: 422, corpo: { motivo: "gatilho_sem_numero_de_whatsapp" } });
  });
});

describe("variaveisDoWebhook", () => {
  it("campo:cpf vira webhook.cpf", () => {
    const v = variaveisDoWebhook({ valores: { "campo:cpf": "123", nome: "Ana" }, resolvidos: [], recusados: [], faltando: [] }, { a: 1 });
    expect(v).toEqual({ webhook: { cpf: "123", nome: "Ana", corpo: { a: 1 } } });
  });
});
