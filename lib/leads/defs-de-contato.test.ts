import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { defsDeContatoDaOrg, defsDoPadraoDaOrg } from "./padrao-do-campo";

const campo = (key: string, label: string, escopo: "contato" | "negocio" = "contato") => ({
  key,
  label,
  type: "text",
  escopo,
});

/** `tabela` = linhas de contact_field_definitions; `funis` = settings dos funis; `erroTabela` simula falha. */
function banco(opts: { tabela?: unknown[]; funis?: unknown[]; erroTabela?: boolean }): SupabaseClient {
  const from = (nome: string) => {
    const resultado = () => {
      if (nome === "contact_field_definitions") {
        if (opts.erroTabela) return { data: null, error: { message: "boom" } };
        return { data: (opts.tabela ?? []).map((definicao, i) => ({ definicao, position: i })), error: null };
      }
      if (nome === "crm_pipelines") {
        return { data: (opts.funis ?? []).map((settings) => ({ settings })), error: null };
      }
      throw new Error(`tabela inesperada ${nome}`);
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      order: () => q,
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve().then(resultado).then(ok, ko),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

describe("defsDeContatoDaOrg — tabela vence o funil legado", () => {
  it("une por chave: a da tabela aparece uma vez, o legado só entra no que falta", async () => {
    const db = banco({
      tabela: [campo("cpf", "CPF da tabela")],
      funis: [{ fields: [campo("cpf", "CPF legado"), campo("rg", "RG")] }],
    });
    const defs = await defsDeContatoDaOrg(db, "org-1");
    expect(defs.map((d) => [d.key, d.label])).toEqual([
      ["cpf", "CPF da tabela"],
      ["rg", "RG"],
    ]);
  });

  it("organização sem nada devolve []", async () => {
    expect(await defsDeContatoDaOrg(banco({}), "org-1")).toEqual([]);
  });

  it("pula linha malformada da tabela sem lançar", async () => {
    const db = banco({ tabela: [{ lixo: 1 }, campo("cpf", "CPF")] });
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.key)).toEqual(["cpf"]);
  });

  it("erro de leitura da tabela cai para o legado, nunca lança", async () => {
    const db = banco({ erroTabela: true, funis: [{ fields: [campo("rg", "RG")] }] });
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.key)).toEqual(["rg"]);
  });

  it("defsDoPadraoDaOrg(contato) lê a mesma união; negócio não olha a tabela", async () => {
    const db = banco({
      tabela: [campo("cpf", "CPF da tabela")],
      funis: [{ fields: [campo("cpf", "CPF legado"), campo("rg", "RG"), campo("pedido", "Pedido", "negocio")] }],
    });
    expect((await defsDoPadraoDaOrg(db, "org-1", "contato")).map((d) => d.label)).toEqual(["CPF da tabela", "RG"]);
    expect((await defsDoPadraoDaOrg(db, "org-1", "negocio")).map((d) => d.key)).toEqual(["pedido"]);
  });
});
