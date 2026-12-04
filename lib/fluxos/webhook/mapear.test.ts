import { describe, expect, it } from "vitest";

import { lerCaminho, mapearCorpo, type RegraDeMapeamento } from "./mapear";

describe("lerCaminho", () => {
  const corpo = { cliente: { nome: "Ana", fones: [{ numero: "(11) 91234-5678" }] }, "chave solta": 1, lista: ["a", "b"] };

  it("lê pontos, índices e o prefixo $.", () => {
    expect(lerCaminho(corpo, "cliente.nome")).toBe("Ana");
    expect(lerCaminho(corpo, "$.cliente.nome")).toBe("Ana");
    expect(lerCaminho(corpo, "cliente.fones[0].numero")).toBe("(11) 91234-5678");
    expect(lerCaminho(corpo, "lista[1]")).toBe("b");
  });

  it("não acha o que não existe, sem lançar", () => {
    expect(lerCaminho(corpo, "cliente.email")).toBeUndefined();
    expect(lerCaminho(corpo, "lista[9]")).toBeUndefined();
    expect(lerCaminho(null, "a.b")).toBeUndefined();
    expect(lerCaminho(corpo, "cliente.nome.x.y")).toBeUndefined();
  });

  it("tolera maiúsculas nas chaves", () => {
    expect(lerCaminho({ Cliente: { NOME: "Ana" } }, "cliente.nome")).toBe("Ana");
  });

  it("não atravessa o protótipo", () => {
    expect(lerCaminho({}, "__proto__.x")).toBeUndefined();
    expect(lerCaminho({}, "constructor.name")).toBeUndefined();
  });
});

describe("mapearCorpo", () => {
  const regras: RegraDeMapeamento[] = [
    { destino: "telefone", caminhos: ["telefone", "cliente.fones[0].numero", "phone"], transformar: "so_digitos" },
    { destino: "nome", caminhos: ["nome", "cliente.nome"], transformar: "texto" },
    { destino: "email", caminhos: ["email", "cliente.email"], transformar: "minusculas" },
  ];

  it("usa o primeiro caminho que existe e guarda qual foi", () => {
    const r = mapearCorpo({ cliente: { nome: " Ana ", fones: [{ numero: "(11) 91234-5678" }] } }, regras);
    expect(r.valores).toEqual({ telefone: "11912345678", nome: "Ana" });
    expect(r.resolvidos.find((x) => x.destino === "telefone")?.caminho).toBe("cliente.fones[0].numero");
    expect(r.faltando).toEqual(["email"]);
  });

  it("funciona com outro formato do mesmo conteúdo", () => {
    const r = mapearCorpo({ phone: "+55 11 91234-5678", nome: "Bia", email: "BIA@X.COM" }, regras);
    expect(r.valores).toEqual({ telefone: "5511912345678", nome: "Bia", email: "bia@x.com" });
    expect(r.faltando).toEqual([]);
  });

  it("valor vazio conta como faltando e cai para o próximo caminho", () => {
    const r = mapearCorpo({ telefone: "  ", phone: "11999990000" }, regras);
    expect(r.valores.telefone).toBe("11999990000");
  });

  it("número e booleano viram texto; objeto vira faltando", () => {
    const r = mapearCorpo({ a: 10, b: true, c: { x: 1 } }, [
      { destino: "campo:a", caminhos: ["a"] },
      { destino: "campo:b", caminhos: ["b"] },
      { destino: "campo:c", caminhos: ["c"] },
    ]);
    expect(r.valores).toEqual({ "campo:a": "10", "campo:b": "true" });
    expect(r.faltando).toEqual(["campo:c"]);
  });

  it("o padrão (regex) recusa valor fora do formato", () => {
    const r = mapearCorpo({ cpf: "abc" }, [{ destino: "campo:cpf", caminhos: ["cpf"], padrao: "^\\d{11}$" }]);
    expect(r.valores).toEqual({});
    expect(r.recusados).toEqual([{ destino: "campo:cpf", caminho: "cpf", bruto: "abc", motivo: "fora_do_padrao" }]);
  });

  it("padrão inválido não derruba o mapeamento", () => {
    const r = mapearCorpo({ cpf: "123" }, [{ destino: "campo:cpf", caminhos: ["cpf"], padrao: "(" }]);
    expect(r.recusados[0]?.motivo).toBe("padrao_invalido");
  });

  it("lista de etiquetas aceita array e texto separado por vírgula", () => {
    const regra: RegraDeMapeamento[] = [{ destino: "etiquetas", caminhos: ["tags"], transformar: "lista" }];
    expect(mapearCorpo({ tags: ["vip", " novo "] }, regra).valores.etiquetas).toEqual(["vip", "novo"]);
    expect(mapearCorpo({ tags: "vip, novo" }, regra).valores.etiquetas).toEqual(["vip", "novo"]);
  });
});
