import { describe, expect, it } from "vitest";

import { chaveDeCampoDoFunilSchema } from "@/lib/schemas/settings";

import { sugerirChaveDeCampo } from "./sugerir-chave";

describe("sugerirChaveDeCampo", () => {
  it.each([
    ["CPF", "cpf"],
    ["Código do cliente", "codigo_do_cliente"],
    ["  Data de   nascimento  ", "data_de_nascimento"],
    ["Convênio (plano)", "convenio_plano"],
    ["Nº do pedido", "n_do_pedido"],
    ["Ação & Reação!", "acao_reacao"],
  ])("%s vira %s", (rotulo, chave) => {
    expect(sugerirChaveDeCampo(rotulo)).toBe(chave);
  });

  it("começa por letra: número na frente ganha prefixo", () => {
    expect(sugerirChaveDeCampo("2ª via")).toBe("campo_2_via");
    expect(sugerirChaveDeCampo("___x")).toBe("x");
  });

  it("limita a 40 caracteres sem terminar em sublinhado", () => {
    const chave = sugerirChaveDeCampo("palavra ".repeat(20));
    expect(chave.length).toBeLessThanOrEqual(40);
    expect(chave.endsWith("_")).toBe(false);
  });

  it("sem letra nem número devolve vazio", () => {
    expect(sugerirChaveDeCampo("   ")).toBe("");
    expect(sugerirChaveDeCampo("!!!")).toBe("");
  });

  it("toda sugestão não vazia passa na régua da chave", () => {
    for (const r of ["CPF", "Código do cliente", "2ª via", "palavra ".repeat(20), "Ação & Reação!"]) {
      expect(chaveDeCampoDoFunilSchema.safeParse(sugerirChaveDeCampo(r)).success).toBe(true);
    }
  });
});
