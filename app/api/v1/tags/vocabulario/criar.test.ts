/**
 * `POST /api/v1/tags/vocabulario { acao: "criar", tag }` — cria a etiqueta no
 * vocabulário curado SEM usá-la em nenhum contato. Reusa a escrita que já existe
 * (`fn_vocabulario_de_tags_operar`, ação `definir_cor`, que é quem põe uma
 * etiqueta no vocabulário curado): não há caminho de escrita novo.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/v1/tags/vocabulario/route";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn().mockResolvedValue(null) }));

type Entrada = { tag: string; cor: string | null };
let vocabulario: Entrada[] = [];
/** Etiquetas que só existem em uso (contatos/regras), fora do vocabulário curado. */
let soEmUso: string[] = [];
const rpc = vi.fn();

/**
 * Um banco de brinquedo, fiel no que importa: a busca do banco dobra SÓ a caixa
 * (`lower`), nunca o acento; e a página respeita offset e limite.
 */
function fazerRpc(nome: string, args: Record<string, unknown>) {
  if (nome === "fn_vocabulario_de_tags_pagina") {
    const busca = String(args.p_busca ?? "").toLowerCase();
    const linhas = [
      ...vocabulario.map((e) => ({ tag: e.tag, cor: e.cor, no_vocabulario: true })),
      ...soEmUso
        .filter((t) => !vocabulario.some((e) => e.tag.toLowerCase() === t.toLowerCase()))
        .map((t) => ({ tag: t, cor: null, no_vocabulario: false })),
    ]
      .filter((e) => e.tag.toLowerCase().includes(busca))
      .sort((x, y) => x.tag.toLowerCase().localeCompare(y.tag.toLowerCase()));
    const offset = Number(args.p_offset ?? 0);
    const limite = Math.min(Number(args.p_limit ?? 100), 200);
    const items = linhas.slice(offset, offset + limite).map((e) => ({
      ...e, uso_em_contatos: 0, uso_em_leads: 0, uso_em_conversas: 0, em_regras: 0, descricao: null,
    }));
    return { data: { items, total: linhas.length }, error: null };
  }
  if (nome === "fn_vocabulario_de_tags_operar") {
    const tag = String(args.p_tag);
    const cor = (args.p_cor as string | null) ?? null;
    const achada = vocabulario.find((e) => e.tag.toLowerCase() === tag.toLowerCase());
    if (achada) achada.cor = cor;
    else if (cor) vocabulario.push({ tag, cor });
    return { data: { acao: args.p_acao, tag, alterou: true }, error: null };
  }
  return { data: null, error: { message: "rpc_inesperada" } };
}

const post = (corpo: unknown) =>
  POST(new NextRequest("http://x", {
    method: "POST", body: JSON.stringify(corpo), headers: { "Content-Type": "application/json" },
  }));
const operacoes = () => rpc.mock.calls.filter((c) => c[0] === "fn_vocabulario_de_tags_operar");

beforeEach(() => {
  vocabulario = [];
  soEmUso = [];
  rpc.mockReset().mockImplementation(async (nome: string, args: Record<string, unknown>) => fazerRpc(nome, args));
  vi.mocked(audit).mockReset();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true, user: { id: "u1" }, org: { orgId: "org1", role: "manager" },
  } as never);
  vi.mocked(createClient).mockResolvedValue({ rpc } as never);
});

describe("criar etiqueta pela tela de Tags", () => {
  it("manager cria 'vip' e a leitura a lista no vocabulário, sem cor e sem uso", async () => {
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect(resposta.status).toBe(200);
    expect((await resposta.json()).data.criada).toBe(true);

    const lista = await (await GET(new NextRequest("http://x?page=1&busca="))).json();
    expect(lista.data).toEqual([
      expect.objectContaining({
        tag: "vip", no_vocabulario: true, cor: null,
        uso_em_contatos: 0, uso_em_leads: 0, uso_em_conversas: 0, em_regras: 0,
      }),
    ]);
  });

  it("'VIP', 'víp' e ' vip ' depois não duplicam, respondem 200 e não auditam", async () => {
    await post({ acao: "criar", tag: "vip" });
    vi.mocked(audit).mockClear();
    const antes = operacoes().length;
    for (const nome of ["VIP", "víp", "  vip  "]) {
      const resposta = await post({ acao: "criar", tag: nome });
      expect(resposta.status).toBe(200);
      expect((await resposta.json()).data.criada).toBe(false);
    }
    expect(vocabulario).toHaveLength(1);
    expect(operacoes().length).toBe(antes);
    expect(audit).not.toHaveBeenCalled();
  });

  it("uma auditoria por criação real", async () => {
    await post({ acao: "criar", tag: "vip" });
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "tag_vocabulary.changed",
        organizationId: "org1",
        metadata: expect.objectContaining({ acao: "criar", tag: "vip" }),
      }),
    );
  });

  it("agent recebe 403, sem escrita e sem auditoria", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false, response: new Response("", { status: 403 }),
    } as never);
    expect((await post({ acao: "criar", tag: "vip" })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("nome vazio ou longo demais: 422 validation_failed, sem escrita", async () => {
    for (const tag of ["   ", "x".repeat(61)]) {
      const resposta = await post({ acao: "criar", tag });
      expect(resposta.status).toBe(422);
      expect((await resposta.json()).error.code).toBe("validation_failed");
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("criar não aceita destino nem cor", async () => {
    expect((await post({ acao: "criar", tag: "vip", cor: "#ffffff" })).status).toBe(422);
    expect((await post({ acao: "criar", tag: "vip", destino: "outra" })).status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("espaços internos colapsam: 'cliente   novo' vira 'cliente novo'", async () => {
    await post({ acao: "criar", tag: "cliente   novo" });
    expect(vocabulario.map((e) => e.tag)).toEqual(["cliente novo"]);
  });

  it("falha na conferência não vira criação às cegas", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "queda" } });
    expect((await post({ acao: "criar", tag: "vip" })).status).toBe(500);
    expect(operacoes()).toHaveLength(0);
  });

  it("a que só está em USO entra no vocabulário curado e responde criada:true", async () => {
    soEmUso = ["vip"];
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect((await resposta.json()).data.criada).toBe(true);
    expect(vocabulario).toEqual([{ tag: "vip", cor: null }]);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("acento nos dois sentidos: 'víp' guardada e 'vip' digitada não duplica", async () => {
    vocabulario = [{ tag: "víp", cor: null }];
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect((await resposta.json()).data.criada).toBe(false);
    expect(vocabulario).toHaveLength(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it("acento no outro sentido: 'vip' guardada e 'VÍP' digitada não duplica", async () => {
    vocabulario = [{ tag: "vip", cor: null }];
    expect((await (await post({ acao: "criar", tag: "VÍP" })).json()).data.criada).toBe(false);
    expect(vocabulario).toHaveLength(1);
  });

  it("acha a variante também na segunda página da lista", async () => {
    vocabulario = Array.from({ length: 250 }, (_, i) => ({ tag: `a${String(i).padStart(3, "0")}`, cor: null }));
    vocabulario.push({ tag: "víp", cor: null });
    expect((await (await post({ acao: "criar", tag: "vip" })).json()).data.criada).toBe(false);
  });

  it("segundo passo falha uma vez: tenta de novo, 200, uma auditoria", async () => {
    let falhou = false;
    rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
      if (nome === "fn_vocabulario_de_tags_operar" && args.p_cor === null && !falhou) {
        falhou = true;
        return { data: null, error: { message: "queda" } };
      }
      return fazerRpc(nome, args);
    });
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect(resposta.status).toBe(200);
    expect((await resposta.json()).data.criada).toBe(true);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(vocabulario).toEqual([{ tag: "vip", cor: null }]);
  });

  it("segundo passo falha duas vezes: 500 com código próprio, uma auditoria, e repetir não audita de novo", async () => {
    rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
      nome === "fn_vocabulario_de_tags_operar" && args.p_cor === null
        ? { data: null, error: { message: "queda" } }
        : fazerRpc(nome, args),
    );
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect(resposta.status).toBe(500);
    expect((await resposta.json()).error.code).toBe("tag_created_color_pending");
    expect(audit).toHaveBeenCalledTimes(1);

    const repetida = await post({ acao: "criar", tag: "vip" });
    expect(repetida.status).toBe(200);
    expect((await repetida.json()).data.criada).toBe(false);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("ordem dos portões: suporte negado e MFA em dívida param antes de qualquer rpc", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValueOnce(new Response("", { status: 403 }) as never);
    expect((await post({ acao: "criar", tag: "vip" })).status).toBe(403);
    vi.mocked(mfaEmDivida).mockResolvedValueOnce(true);
    const resposta = await post({ acao: "criar", tag: "vip" });
    expect(resposta.status).toBe(403);
    expect((await resposta.json()).error.code).toBe("mfa_required");
    expect(rpc).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
