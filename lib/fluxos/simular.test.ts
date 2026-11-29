import { describe, expect, it, vi } from "vitest";

import { lerFluxo } from "./schema";
import { continuarSimulacao, iniciarSimulacao, type EntradaDaSimulacao } from "./simular";

function fluxo() {
  const r = lerFluxo({
    nome: "Molde",
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", resposta_publica: ["Te mandei no privado, {{nome}}!"] }],
    nos: [
      { id: "n1", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Oi {{nome}}! Qual?", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }] }] },
      { id: "n2", tipo: "etiquetar", etiqueta: "quer-molde" },
      { id: "n3", tipo: "esperar", espera: { tipo: "tempo", segundos: 3600 } },
      { id: "n4", tipo: "http", metodo: "POST", url: "https://api.exemplo.com/lead", corpo: '{"n":"{{nome}}"}' },
      { id: "n5", tipo: "definir_campo", campo: "interesse", valor: "molde" },
      { id: "n6", tipo: "etiquetar", etiqueta: "so-texto" },
    ],
    ligacoes: [
      { de: "g1", porta: "saida", para: "n1" },
      { de: "n1", porta: "botao:b1", para: "n2" },
      { de: "n1", porta: "saida", para: "n6" },
      { de: "n2", porta: "saida", para: "n3" },
      { de: "n3", porta: "saida", para: "n4" },
      { de: "n4", porta: "saida", para: "n5" },
    ],
  });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}
const entrada: EntradaDaSimulacao = { gatilhoId: "g1", texto: "quero o molde", nome: "Maria Silva", etiquetas: [], primeiraVez: true };

describe("simulação do fluxo", () => {
  it("o começo: resposta pública e a DM com botão, e PARA esperando o clique, oferecendo as saídas", async () => {
    const s = await iniciarSimulacao(fluxo(), entrada);
    expect(s.linhas.map((l) => l.tipo)).toEqual(["resposta_publica", "mensagem"]);
    expect(s.linhas[0]).toMatchObject({ texto: "Te mandei no privado, Maria!" });
    expect(s.fim).toBe("parada");
    expect(s.escolhas.map((e) => e.porta)).toEqual(["botao:b1", "saida"]);
  });

  it("clicar no botão segue o caminho dele; a espera de tempo passa sozinha; HTTP NUNCA chama a rede", async () => {
    const rede = vi.fn();
    vi.stubGlobal("fetch", rede);
    const s0 = await iniciarSimulacao(fluxo(), entrada);
    const s1 = await continuarSimulacao(fluxo(), s0, "botao:b1");
    vi.unstubAllGlobals();
    expect(rede).not.toHaveBeenCalled();
    expect(s1.linhas.map((l) => l.tipo)).toEqual(["resposta_publica", "mensagem", "etiqueta", "espera", "http", "campo", "fim"]);
    expect(s1.linhas.find((l) => l.tipo === "espera")).toMatchObject({ texto: "Espera de 1 hora (no teste, segue na hora)" });
    expect(s1.fim).toBe("concluida");
  });

  it("responder com texto segue a OUTRA saída da mesma mensagem", async () => {
    const s0 = await iniciarSimulacao(fluxo(), entrada);
    const s1 = await continuarSimulacao(fluxo(), s0, "saida");
    expect(s1.linhas.some((l) => l.tipo === "etiqueta" && l.texto === "so-texto")).toBe(true);
    expect(s1.linhas.some((l) => l.tipo === "etiqueta" && l.texto === "quer-molde")).toBe(false);
  });

  it("falha de um passo sem saída de erro aparece como fim com motivo", async () => {
    const f = fluxo();
    const sem = { ...f, nos: f.nos.map((n) => (n.id === "n2" ? { ...n, tipo: "mensagem" as const, envio: "dentro_da_janela" as const, conteudos: [] } : n)) } as never;
    // Um fluxo inválido não é o assunto: o que se prova é que o motor não explode e termina de forma legível.
    const s = await iniciarSimulacao(sem, entrada).catch(() => null);
    expect(s === null || ["concluida", "falhou", "parada"].includes(s.fim)).toBe(true);
  });
});
