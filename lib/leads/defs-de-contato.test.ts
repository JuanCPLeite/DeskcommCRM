import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { defsDeContatoDaOrg, defsDoPadraoDaOrg } from "./padrao-do-campo";

const campo = (key: string, label: string, escopo: "contato" | "negocio" = "contato", extra = {}) => ({
  key,
  label,
  type: "text",
  escopo,
  ...extra,
});

/**
 * `tabela` = linhas de contact_field_definitions ({ organization_id, definicao });
 * `funis` = settings dos funis da org-1; `erroTabela` simula falha. O fake HONRA `.eq`.
 */
function banco(opts: {
  tabela?: Array<{ organization_id?: string; definicao: unknown }>;
  funis?: unknown[];
  erroTabela?: boolean;
}): SupabaseClient {
  const from = (nome: string) => {
    const filtros: Array<[string, unknown]> = [];
    const resultado = () => {
      if (nome === "contact_field_definitions") {
        if (opts.erroTabela) return { data: null, error: { message: "boom" } };
        const linhas = (opts.tabela ?? [])
          .map((l, i) => ({ organization_id: "org-1", position: i, ...l }))
          .filter((l) => filtros.every(([c, v]) => (l as Record<string, unknown>)[c] === v));
        return { data: linhas, error: null };
      }
      if (nome === "crm_pipelines") {
        const doOrg1 = filtros.every(([c, v]) => c !== "organization_id" || v === "org-1");
        return { data: doOrg1 ? (opts.funis ?? []).map((settings) => ({ settings })) : [], error: null };
      }
      throw new Error(`tabela inesperada ${nome}`);
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      order: () => q,
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve().then(resultado).then(ok, ko),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const linhas = (...defs: unknown[]) => defs.map((definicao) => ({ definicao }));

describe("defsDeContatoDaOrg — tabela primeiro, legado só se a tabela não lê", () => {
  it("tabela lida vale SOZINHA: o legado do funil (copiado pela migration) não volta", async () => {
    const db = banco({
      tabela: linhas(campo("cpf", "CPF da tabela")),
      funis: [{ fields: [campo("cpf", "CPF legado"), campo("rg", "RG")] }],
    });
    const defs = await defsDeContatoDaOrg(db, "org-1");
    expect(defs.map((d) => [d.key, d.label])).toEqual([["cpf", "CPF da tabela"]]);
  });

  it("tabela VAZIA com legado presente devolve []: apagado em Campos fica apagado", async () => {
    const db = banco({ tabela: [], funis: [{ fields: [campo("rg", "RG", "contato", { padrao: "^9" })] }] });
    expect(await defsDeContatoDaOrg(db, "org-1")).toEqual([]);
    expect(await defsDoPadraoDaOrg(db, "org-1", "contato")).toEqual([]);
  });

  it("organização sem nada devolve []", async () => {
    expect(await defsDeContatoDaOrg(banco({}), "org-1")).toEqual([]);
  });

  it("pula linha malformada da tabela sem lançar", async () => {
    const db = banco({ tabela: linhas({ lixo: 1 }, campo("cpf", "CPF")) });
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.key)).toEqual(["cpf"]);
  });

  it("erro de leitura da tabela cai para o legado, nunca lança", async () => {
    const db = banco({ erroTabela: true, funis: [{ fields: [campo("rg", "RG")] }] });
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.key)).toEqual(["rg"]);
  });

  it("linha da tabela de OUTRA organização não aparece", async () => {
    const db = banco({
      tabela: [
        { organization_id: "org-2", definicao: campo("segredo", "De outra org") },
        { organization_id: "org-1", definicao: campo("cpf", "CPF") },
      ],
    });
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.key)).toEqual(["cpf"]);
    expect((await defsDoPadraoDaOrg(db, "org-1", "contato")).map((d) => d.key)).toEqual(["cpf"]);
  });
});

describe("defsDoPadraoDaOrg — o julgamento do PATCH", () => {
  it("contato: a tabela vale sozinha; negócio não olha a tabela", async () => {
    const db = banco({
      tabela: linhas(campo("cpf", "CPF da tabela")),
      funis: [{ fields: [campo("cpf", "CPF legado"), campo("rg", "RG"), campo("pedido", "Pedido", "negocio")] }],
    });
    expect((await defsDoPadraoDaOrg(db, "org-1", "contato")).map((d) => d.label)).toEqual(["CPF da tabela"]);
    expect((await defsDoPadraoDaOrg(db, "org-1", "negocio")).map((d) => d.key)).toEqual(["pedido"]);
  });

  it("erro de leitura da tabela: o legado (com chave repetida entre funis) segue julgado", async () => {
    const db = banco({
      erroTabela: true,
      funis: [
        { fields: [campo("cpf", "CPF A", "contato", { padrao: "^1" })] },
        { fields: [campo("cpf", "CPF B", "contato", { padrao: "^9" })] },
      ],
    });
    expect((await defsDoPadraoDaOrg(db, "org-1", "contato")).map((d) => d.padrao)).toEqual(["^1", "^9"]);
  });

  it("a mesma chave de contato em DOIS funis com padrões diferentes: os dois seguem julgados", async () => {
    const db = banco({
      erroTabela: true, // legado só vale quando a tabela não lê
      funis: [
        { fields: [campo("cpf", "CPF A", "contato", { padrao: "^\\d{11}$" })] },
        { fields: [campo("cpf", "CPF B", "contato", { padrao: "^9" })] },
      ],
    });
    const defs = await defsDoPadraoDaOrg(db, "org-1", "contato");
    expect(defs.map((d) => d.padrao)).toEqual(["^\\d{11}$", "^9"]);
    // e a leitura de formulário continua com uma só por chave
    expect((await defsDeContatoDaOrg(db, "org-1")).map((d) => d.label)).toEqual(["CPF A"]);
  });
});
