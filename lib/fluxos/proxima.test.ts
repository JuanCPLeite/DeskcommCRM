import { describe, expect, it } from "vitest";

import { bancoFalso } from "./banco-falso.test-util";
import { gatilhoQueCasa, type EventoDoFluxo } from "./casar";
import { dispararFluxos, type DepsDoDisparo, type EventoDeEntrada } from "./disparar";
import { lerFluxo } from "./schema";
import { criarFluxo, definirAtivo, lerFluxoDaOrg, publicar } from "./store";
import { validarGrafo } from "./validar";

const ORG = "org-A";
const ARMADO = "2026-11-29T12:00:00.000Z";
const ANTES = new Date("2026-11-29T10:00:00.000Z");
const DEPOIS = new Date("2026-11-29T13:00:00.000Z");

const gatilho = (extra: Record<string, unknown> = {}) => ({ id: "g1", tipo: "comentario" as const, palavras: ["molde"], modo: "contem" as const, ...extra });
const evento = (e: Partial<EventoDoFluxo> = {}): EventoDoFluxo => ({ tipo: "comentario", texto: "quero o molde", midiaId: "m1", produto: "FEED", aoVivo: false, ...e });

describe("gatilhoQueCasa: em qual publicação vale", () => {
  it("sem mídia no gatilho vale em todas; com uma mídia, só nela", () => {
    expect(gatilhoQueCasa({ gatilhos: [gatilho()] }, evento({ midiaId: "qualquer" }))).not.toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [gatilho({ midia: "m1" })] }, evento())).not.toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [gatilho({ midia: "m1" })] }, evento({ midiaId: "m2" }))).toBeNull();
  });

  it("'a próxima' só casa publicação que foi ao ar DEPOIS de o gatilho ser armado", () => {
    const g = gatilho({ midia: "proxima", proxima_a_partir_de: ARMADO });
    expect(gatilhoQueCasa({ gatilhos: [g] }, evento({ midiaEm: DEPOIS }))).not.toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [g] }, evento({ midiaEm: ANTES }))).toBeNull();
  });

  it("sem a data da publicação, ou sem a data de armar, 'a próxima' não casa (nunca por chute)", () => {
    expect(gatilhoQueCasa({ gatilhos: [gatilho({ midia: "proxima", proxima_a_partir_de: ARMADO })] }, evento({ midiaEm: null }))).toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [gatilho({ midia: "proxima" })] }, evento({ midiaEm: DEPOIS }))).toBeNull();
  });
});

describe("publicar: 'a próxima' sem data é problema dito na hora, não um gatilho mudo", () => {
  it("o grafo com a próxima publicação sem a data é recusado", () => {
    const base = { versao: 1, nome: "X", gatilhos: [gatilho({ midia: "proxima" })], nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "a" }], ligacoes: [{ de: "g1", porta: "saida", para: "n1" }] };
    const lido = lerFluxo(base);
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(validarGrafo(lido.fluxo).join(" ")).toContain("próxima publicação");
    const ok = lerFluxo({ ...base, gatilhos: [gatilho({ midia: "proxima", proxima_a_partir_de: ARMADO })] });
    if (ok.ok) expect(validarGrafo(ok.fluxo)).toEqual([]);
  });
});

describe("dispararFluxos: a próxima publicação se fixa no primeiro comentário", () => {
  const FLUXO = {
    versao: 1,
    nome: "Próxima",
    gatilhos: [gatilho({ midia: "proxima", proxima_a_partir_de: ARMADO })],
    nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "quer" }],
    ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
  };

  async function montar(datas: Record<string, Date | null>) {
    const b = bancoFalso();
    const consultadas: string[] = [];
    const deps: DepsDoDisparo = {
      db: b.db,
      organizationId: ORG,
      agora: () => DEPOIS,
      hora: () => 14,
      contato: async (e) => ({ contactId: `c-${e.participanteId}`, nome: "Maria", usuario: "maria", etiquetas: [], campos: {} }),
      contatoPorId: async () => ({ nome: "Maria", usuario: "maria", etiquetas: [], campos: {} }),
      portas: () => ({
        responderComentario: async () => undefined,
        enviarMensagem: async () => ({ mensagemId: "m" }),
        etiquetar: async () => undefined,
        aleatorio: () => 0,
        agora: () => DEPOIS,
      }),
      midiaPublicadaEm: async (id) => {
        consultadas.push(id);
        return datas[id] ?? null;
      },
    };
    const { id } = await criarFluxo(b.db, ORG, "u1", "Próxima", FLUXO);
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    return { b, deps, id, consultadas };
  }

  const comentario = (midiaId: string, mid: string): EventoDeEntrada => ({
    organizationId: ORG, contaId: "ig-1", participanteId: "p1", tipo: "comentario", texto: "molde", midiaId, produto: "FEED", aoVivo: false, comentarioId: mid, mid, payload: null, enviadoEm: DEPOIS,
  });

  it("a publicação nova abre o fluxo e o gatilho passa a valer SÓ para ela, no rascunho e no publicado", async () => {
    const { b, deps, id } = await montar({ m9: DEPOIS, m10: DEPOIS });
    expect((await dispararFluxos(deps, comentario("m9", "c1"))).acao).toBe("iniciada");
    const linha = await lerFluxoDaOrg(b.db, ORG, id);
    for (const fonte of [linha!.rascunho, linha!.publicado]) {
      expect((fonte as { gatilhos: { midia: string; proxima_a_partir_de: unknown }[] }).gatilhos[0]).toMatchObject({ midia: "m9", proxima_a_partir_de: null });
    }
    // Outra publicação, também nova, já não casa: "a próxima" era uma só.
    expect((await dispararFluxos(deps, comentario("m10", "c2"))).acao).toBe("nenhum_fluxo");
    // E um comentário a mais na mesma publicação continua casando.
    expect((await dispararFluxos(deps, { ...comentario("m9", "c3"), participanteId: "p2" })).acao).toBe("iniciada");
  });

  it("publicação ANTIGA não abre nada e o gatilho continua esperando a próxima", async () => {
    const { b, deps, id } = await montar({ velha: ANTES });
    expect((await dispararFluxos(deps, comentario("velha", "c1"))).acao).toBe("nenhum_fluxo");
    const linha = await lerFluxoDaOrg(b.db, ORG, id);
    expect((linha!.publicado as { gatilhos: { midia: string }[] }).gatilhos[0]!.midia).toBe("proxima");
  });

  it("a Meta não dizer a data não derruba o webhook: não casa e segue", async () => {
    const { deps } = await montar({});
    deps.midiaPublicadaEm = async () => {
      throw new Error("meta fora");
    };
    expect((await dispararFluxos(deps, comentario("m9", "c1"))).acao).toBe("nenhum_fluxo");
  });

  it("só pergunta a data à Meta quando um gatilho espera a próxima", async () => {
    const b = bancoFalso();
    const { id } = await criarFluxo(b.db, ORG, "u1", "Todas", { ...FLUXO, gatilhos: [gatilho()] });
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    const consultas: string[] = [];
    const deps = {
      db: b.db, organizationId: ORG, agora: () => DEPOIS, hora: () => 14,
      contato: async () => ({ contactId: "c1", nome: null, usuario: null, etiquetas: [], campos: {} }),
      contatoPorId: async () => ({ nome: null, usuario: null, etiquetas: [], campos: {} }),
      portas: () => ({ responderComentario: async () => undefined, enviarMensagem: async () => ({ mensagemId: "m" }), etiquetar: async () => undefined, aleatorio: () => 0, agora: () => DEPOIS }),
      midiaPublicadaEm: async (m: string) => (consultas.push(m), DEPOIS),
    } as DepsDoDisparo;
    await dispararFluxos(deps, comentario("m1", "c1"));
    expect(consultas).toEqual([]);
  });
});
