import { describe, expect, it, vi } from "vitest";

import { bancoFalso } from "./banco-falso.test-util";
import { executar, proximaOcorrencia, type PortasDoFluxo } from "./executor";
import { limparCampoDoContato } from "./portas-do-crm";
import { lerFluxo, type Fluxo } from "./schema";
import { dividirIgual } from "./ui/editar";
import { preencher, VARIAVEIS_DISPONIVEIS, type ContextoDoFluxo } from "./variaveis";

const ctx = (extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({ origem: "dm", palavra: "molde", primeiraVez: true, etiquetas: new Set(), nome: "Maria da Silva Souza", usuario: "maria", hora: 10, texto: "quero o molde", ...extra });
const AGORA = new Date("2026-12-01T15:00:00.000Z"); // 12:00 em Brasília

function fluxo(nos: unknown[], ligacoes: unknown[] = []): Fluxo {
  const r = lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }], nos, ligacoes: [{ de: "g1", porta: "saida", para: "n1" }, ...ligacoes] });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}
const portas = (extra: Partial<PortasDoFluxo> = {}): PortasDoFluxo => ({ responderComentario: async () => undefined, enviarMensagem: async () => ({ mensagemId: "m" }), etiquetar: async () => undefined, aleatorio: () => 0, agora: () => AGORA, ...extra });
const comeco = (c = ctx()) => ({ noAtual: "n1", contexto: c, historico: [], passos: 0 });

describe("passo de Ações: várias ações num node", () => {
  const f = fluxo(
    [
      { id: "n1", tipo: "acoes", lista: [{ tipo: "adicionar_etiqueta", etiqueta: "quer" }, { tipo: "remover_etiqueta", etiqueta: "frio" }, { tipo: "definir_campo", campo: "cidade", valor: "{{nome}}" }, { tipo: "limpar_campo", campo: "velho" }, { tipo: "definir_variavel", nome: "plano", valor: "gold" }] },
      { id: "n2", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Plano {{var.plano}} para {{nome}}", botoes: [] }] },
      { id: "n3", tipo: "etiquetar", etiqueta: "erro" },
    ],
    [{ de: "n1", porta: "saida", para: "n2" }, { de: "n1", porta: "erro", para: "n3" }],
  );

  it("roda todas, na ordem; a variável do fluxo vale nos passos seguintes", async () => {
    const chamadas: string[] = [];
    const r = await executar(f, comeco(), portas({
      etiquetar: async (e, a) => void chamadas.push(`${a}:${e}`),
      definirCampo: async (c, v) => void chamadas.push(`campo:${c}=${v}`),
      limparCampo: async (c) => void chamadas.push(`limpar:${c}`),
      enviarMensagem: async (m) => (chamadas.push(`dm:${m.conteudos[0]!.texto}`), { mensagemId: "m" }),
    }));
    expect(chamadas).toEqual(["adicionar:quer", "remover:frio", "campo:cidade=Maria", "limpar:velho", "dm:Plano gold para Maria"]);
    expect(r.fim).toBe("concluida");
    expect(r.estado.historico[0]).toMatchObject({ detalhe: "5 ações" });
  });

  it("falhou uma, as seguintes NÃO rodam e o passo sai por 'Se der erro'", async () => {
    const campo = vi.fn();
    const etiquetas: string[] = [];
    await executar(f, comeco(), portas({ etiquetar: async (e) => { if (e === "quer") throw new Error("boom"); etiquetas.push(e); }, definirCampo: campo }));
    expect(campo).not.toHaveBeenCalled();
    expect(etiquetas).toEqual(["erro"]); // só a etiqueta do caminho de erro
  });
});

describe("Esperar até uma data ou horário", () => {
  const espera = (e: unknown) => fluxo([{ id: "n1", tipo: "esperar", espera: e }]);
  it("até uma data e hora: acorda nela; se já passou, segue na hora", async () => {
    const futura = await executar(espera({ tipo: "ate_data", quando: "2026-12-24T09:30:00-03:00" }), comeco(), portas());
    expect(futura).toMatchObject({ fim: "parada", parada: { tipo: "esperar_tempo", acordarEm: new Date("2026-12-24T12:30:00.000Z") } });
    const passada = await executar(espera({ tipo: "ate_data", quando: "2020-01-01T00:00:00-03:00" }), comeco(), portas());
    expect(passada).toMatchObject({ parada: { acordarEm: AGORA } });
  });

  it("até um horário do dia: hoje se ainda não passou, senão amanhã (Brasília)", () => {
    expect(proximaOcorrencia("18:00", AGORA).toISOString()).toBe("2026-12-01T21:00:00.000Z");
    expect(proximaOcorrencia("09:00", AGORA).toISOString()).toBe("2026-12-02T12:00:00.000Z");
    expect(proximaOcorrencia("12:00", AGORA).toISOString()).toBe("2026-12-02T15:00:00.000Z");
  });

  it("horário inválido e data sem fuso são recusados pelo formato", () => {
    expect(lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }], nos: [{ id: "n1", tipo: "esperar", espera: { tipo: "ate_horario", hora: "25:99" } }], ligacoes: [] }).ok).toBe(false);
    expect(lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }], nos: [{ id: "n1", tipo: "esperar", espera: { tipo: "ate_data", quando: "amanhã" } }], ligacoes: [] }).ok).toBe(false);
  });
});

describe("variáveis", () => {
  it("as novas resolvem, e toda variável da lista da tela é uma que o motor entende", () => {
    const c = ctx({ vars: { var: { plano: "gold" }, n3: { cliente: { id: 7 } } } });
    expect(preencher("{{nome}}|{{nome_completo}}|{{sobrenome}}|{{texto}}|{{palavra}}|{{var.plano}}|{{n3.cliente.id}}", c)).toBe("Maria|Maria da Silva Souza|da Silva Souza|quero o molde|molde|gold|7");
    expect(preencher("{{data}}", c)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(preencher("{{hora_atual}}", c)).toMatch(/^\d{2}:\d{2}$/);
    expect(preencher("{{dia_da_semana}}", c)).toMatch(/feira|domingo|sábado/);
    for (const v of VARIAVEIS_DISPONIVEIS.filter((x) => !x.chave.includes("."))) expect(preencher(`{{${v.chave}}}`, c), v.chave).not.toBe("");
  });
});

describe("randomizar: dividir os 100% ao adicionar caminhos", () => {
  it("sempre soma 100, com inteiros, o mais igual possível, até 30 caminhos", () => {
    for (let n = 2; n <= 30; n++) {
      const p = dividirIgual(n);
      expect(p).toHaveLength(n);
      expect(p.reduce((a, b) => a + b, 0)).toBe(100);
      expect(Math.max(...p) - Math.min(...p)).toBeLessThanOrEqual(1);
    }
    expect(dividirIgual(7)).toEqual([15, 15, 14, 14, 14, 14, 14]);
    const ramos = dividirIgual(30).map((percentual, i) => ({ id: `r${i}`, nome: `C${i}`, percentual }));
    expect(lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }], nos: [{ id: "n1", tipo: "randomizador", ramos }], ligacoes: [] }).ok).toBe(true);
  });
});

describe("limpar campo", () => {
  it("tira só a chave pedida, só na organização do fluxo", async () => {
    const b = bancoFalso({ contacts: [{ id: "c1", organization_id: "org-A", custom_fields: { a: "1", b: "2" } }, { id: "c1", organization_id: "org-B", custom_fields: { a: "x" } }] });
    await limparCampoDoContato(b.db, "org-A", "c1")("a");
    expect(b.tabelas.contacts![0]!.custom_fields).toEqual({ b: "2" });
    expect(b.tabelas.contacts![1]!.custom_fields).toEqual({ a: "x" });
  });
});

describe("ação Iniciar outro fluxo", () => {
  const OUTRO = "11111111-1111-4111-8111-111111111111";
  const f = fluxo(
    [
      { id: "n1", tipo: "acoes", lista: [{ tipo: "iniciar_fluxo", fluxo_id: OUTRO }] },
      { id: "n2", tipo: "etiquetar", etiqueta: "seguiu" },
      { id: "n3", tipo: "etiquetar", etiqueta: "erro" },
    ],
    [{ de: "n1", porta: "saida", para: "n2" }, { de: "n1", porta: "erro", para: "n3" }],
  );

  it("chama a porta com o fluxo escolhido e a profundidade atual, e o fluxo segue", async () => {
    const chamadas: [string, number][] = [];
    const etiquetas: string[] = [];
    const r = await executar(f, comeco(ctx({ vars: { _profundidade: 2 } })), portas({ iniciarFluxo: async (id, p) => void chamadas.push([id, p]), etiquetar: async (e) => void etiquetas.push(e) }));
    expect(chamadas).toEqual([[OUTRO, 2]]);
    expect(etiquetas).toEqual(["seguiu"]);
    expect(r.fim).toBe("concluida");
  });

  it("sem a porta do canal, falha com motivo e segue por 'Se der erro'", async () => {
    const etiquetas: string[] = [];
    await executar(f, comeco(), portas({ etiquetar: async (e) => void etiquetas.push(e) }));
    expect(etiquetas).toEqual(["erro"]);
  });
});

describe("portasDoCrm.iniciarFluxo", () => {
  it("recusa o encadeamento acima do limite (laço entre fluxos) antes de iniciar qualquer coisa", async () => {
    const { portasDoCrm, LIMITE_DE_FLUXOS_ENCADEADOS } = await import("./portas-do-crm");
    const p = portasDoCrm({} as never, "org", "c1");
    await expect(p.iniciarFluxo!("11111111-1111-4111-8111-111111111111", LIMITE_DE_FLUXOS_ENCADEADOS)).rejects.toThrow(/encadeados demais/);
  });
});
