import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/api/v1/leads/_handler", () => ({ createLeadHandler: vi.fn(), moveLeadHandler: vi.fn() }));
vi.mock("@/lib/leads/negocio-aberto-do-contato", () => ({ negocioAbertoDoContato: vi.fn() }));
vi.mock("@/lib/leads/transfere-para-o-funil", () => ({ COLUNAS_DA_ORIGEM: "id", transfereParaOFunil: vi.fn() }));

import { ApiError } from "@/lib/api/types";
import { negocioAbertoDoContato } from "@/lib/leads/negocio-aberto-do-contato";
import { transfereParaOFunil } from "@/lib/leads/transfere-para-o-funil";

import { levarNegocioDoContato } from "./negocio";

const pedido = { pipelineId: "p1", stageId: "s1" };
let dados: { etapa: unknown; outro: unknown; contato: unknown };
const banco = {
  from: (t: string): unknown =>
    new Proxy({}, { get: (_x, p: string) => (p === "maybeSingle" ? async () => ({ data: t === "crm_stages" ? dados.etapa : t === "crm_leads" ? dados.outro : dados.contato }) : () => banco.from(t)) }),
};
const db = banco as never;
const deps = { mover: vi.fn(), criar: vi.fn() };

beforeEach(() => {
  dados = { etapa: { id: "s1" }, outro: null, contato: { id: "c1", name: "Ana", display_name: null, phone_number: "5565999990000" } };
  vi.mocked(negocioAbertoDoContato).mockReset().mockResolvedValue(null);
  vi.mocked(transfereParaOFunil).mockReset();
  deps.mover.mockReset().mockResolvedValue({});
  deps.criar.mockReset().mockResolvedValue({ id: "novo" });
});

describe("levarNegocioDoContato", () => {
  it("move o negócio aberto do contato no funil, assinando com a execução", async () => {
    vi.mocked(negocioAbertoDoContato).mockResolvedValue({ id: "l1" } as never);
    expect(await levarNegocioDoContato(db, "org", "c1", "ex1", pedido, deps as never)).toBe("movido:l1");
    expect(deps.mover.mock.calls[0]![1]).toMatchObject({ organization_id: "org", actor: { type: "webhook_source", id: "ex1" }, requestId: "fluxo:ex1" });
    expect(deps.mover.mock.calls[0]![2]).toBe("l1");
    expect(deps.mover.mock.calls[0]![3]).toEqual({ to_stage_id: "s1" });
  });
  it("leva o motivo da perda junto", async () => {
    vi.mocked(negocioAbertoDoContato).mockResolvedValue({ id: "l1" } as never);
    await levarNegocioDoContato(db, "org", "c1", "ex1", { ...pedido, motivoDaPerda: " sem orçamento " }, deps as never);
    expect(deps.mover.mock.calls[0]![3]).toEqual({ to_stage_id: "s1", lost_reason: "sem orçamento" });
  });
  it("transfere o negócio que está em outro funil, em vez de criar um segundo", async () => {
    dados.outro = { id: "x" };
    vi.mocked(transfereParaOFunil).mockResolvedValue({ ok: true, clone: { id: "clone" } } as never);
    expect(await levarNegocioDoContato(db, "org", "c1", "ex1", pedido, deps as never)).toBe("transferido:clone");
    expect(deps.criar).not.toHaveBeenCalled();
  });
  it("cria o negócio quando o contato não tem nenhum, com o nome do contato", async () => {
    expect(await levarNegocioDoContato(db, "org", "c1", "ex1", pedido, deps as never)).toBe("criado:novo");
    expect(deps.criar.mock.calls[0]![2]).toMatchObject({ pipeline_id: "p1", stage_id: "s1", contact_id: "c1", title: "Ana", source: "automation" });
  });
  it("recusa uma etapa que não é deste funil e organização, sem escrever nada", async () => {
    dados.etapa = null;
    await expect(levarNegocioDoContato(db, "org", "c1", "ex1", pedido, deps as never)).rejects.toThrow(/etapa_nao_encontrada/);
    expect(deps.mover).not.toHaveBeenCalled();
    expect(deps.criar).not.toHaveBeenCalled();
  });
  it("falha com o CÓDIGO da recusa de negócio (não com a frase)", async () => {
    vi.mocked(negocioAbertoDoContato).mockResolvedValue({ id: "l1" } as never);
    deps.mover.mockRejectedValue(new ApiError(422, "lost_reason_required", undefined, "req-teste"));
    await expect(levarNegocioDoContato(db, "org", "c1", "ex1", pedido, deps as never)).rejects.toThrow("lost_reason_required");
  });
});
