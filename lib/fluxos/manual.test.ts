import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: vi.fn(async () => "conv-1") }));
vi.mock("@/lib/channels/whatsapp-fluxos", () => ({ depsDoDisparoWhatsapp: vi.fn(() => ({})) }));
vi.mock("./disparar", () => ({ dispararFluxos: vi.fn(async () => ({ acao: "iniciada", execucao: "e1", fim: "concluida" })) }));

import { dispararFluxos } from "./disparar";
import { executarManual } from "./manual";

const gat = (tipo: string, conta: string | null) => ({ id: "g", tipo, palavras: [], modo: "qualquer", conta, resposta_publica: [], mapeamento: [] });
const fluxo = (g: unknown) => ({ nome: "F", gatilhos: [g], nos: [{ id: "n", tipo: "agente_ia" }], ligacoes: [{ de: "g", porta: "saida", para: "n" }] });

let dados: { fluxo: unknown; contato: unknown };
const banco = {
  from: (t: string): unknown =>
    new Proxy({}, { get: (_x, p: string) => (p === "maybeSingle" ? async () => ({ data: t === "fluxos" ? dados.fluxo : dados.contato }) : () => banco.from(t)) }),
};
const db = banco as never;

beforeEach(() => {
  dados = { fluxo: { id: "f1", ativo: true, publicado: fluxo(gat("manual", "wa-1")) }, contato: { id: "c1", is_blocked: false } };
  vi.mocked(dispararFluxos).mockClear();
});

describe("executarManual", () => {
  it("roda o fluxo para o contato como evento 'manual', do fluxo certo e pelo número do gatilho", async () => {
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: true, execucao: "e1", fim: "concluida" });
    expect(vi.mocked(dispararFluxos).mock.calls[0]![1]).toMatchObject({ tipo: "manual", fluxoId: "f1", contaId: "wa-1", participanteId: "c1", organizationId: "org" });
  });
  it("recusa com o motivo certo, sem disparar", async () => {
    dados.fluxo = null;
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "fluxo_nao_encontrado" });
    dados.fluxo = { id: "f1", ativo: false, publicado: fluxo(gat("manual", "wa-1")) };
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "fluxo_desligado" });
    dados.fluxo = { id: "f1", ativo: true, publicado: fluxo(gat("webhook", "wa-1")) };
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "sem_gatilho_manual" });
    dados.fluxo = { id: "f1", ativo: true, publicado: fluxo(gat("manual", null)) };
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "gatilho_sem_numero_de_whatsapp" });
    dados.fluxo = { id: "f1", ativo: true, publicado: fluxo(gat("manual", "wa-1")) };
    dados.contato = null;
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "contato_nao_encontrado" });
    dados.contato = { id: "c1", is_blocked: true };
    expect(await executarManual(db, "org", "f1", "c1")).toEqual({ ok: false, motivo: "contato_bloqueado" });
    expect(dispararFluxos).not.toHaveBeenCalled();
  });
});
