import { describe, expect, it } from "vitest";

import { gatilhoQueCasa, normalizar, origemDoEvento, primeiroFluxoQueCasa, type EventoDoFluxo } from "./casar";
import { destinoDoGatilho, lerFluxo, portasDoNo, type Fluxo } from "./schema";
import { condicaoVale, preencher, type ContextoDoFluxo } from "./variaveis";
import { validarGrafo } from "./validar";

/** O exemplo do spec §3, que é também o formato de importar e exportar. */
const EXEMPLO = {
  versao: 1,
  nome: "Molde por comentário",
  gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", midia: null }],
  nos: [
    { id: "n1", tipo: "responder_comentario", textos: ["Te mandei no privado, {{nome}}!"] },
    {
      id: "n2",
      tipo: "mensagem",
      envio: "resposta_privada",
      conteudos: [
        {
          tipo: "texto",
          texto: "Oi {{nome}}! Qual você quer?",
          botoes: [
            { id: "b1", titulo: "Quero", acao: "postback" },
            { id: "b2", titulo: "Site", acao: "url", url: "https://exemplo.com" },
          ],
        },
      ],
    },
    { id: "n3", tipo: "etiquetar", etiqueta: "quer-molde" },
  ],
  ligacoes: [
    { de: "g1", porta: "saida", para: "n1" },
    { de: "n1", porta: "saida", para: "n2" },
    { de: "n2", porta: "botao:b1", para: "n3" },
    { de: "n2", porta: "erro", para: null },
  ],
  layout: { g1: { x: 0, y: 0 }, n1: { x: 320, y: 0 } },
};

function fluxoDoExemplo(): Fluxo {
  const r = lerFluxo(EXEMPLO);
  if (!r.ok) throw new Error(`exemplo inválido: ${r.problemas.join(" | ")}`);
  return r.fluxo;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe("lerFluxo (importar JSON)", () => {
  it("aceita o exemplo do spec e preenche os padrões", () => {
    const f = fluxoDoExemplo();
    expect(f.versao).toBe(1);
    expect(f.nos).toHaveLength(3);
    expect(f.layout?.n1).toEqual({ x: 320, y: 0 });
  });

  it("recusa campo desconhecido dizendo onde", () => {
    const r = lerFluxo({ ...clone(EXEMPLO), extra: 1 });
    expect(r.ok).toBe(false);
  });

  it("recusa botão de URL sem https e botão postback com id que não cabe no payload", () => {
    const a = clone(EXEMPLO);
    (a.nos[1] as { conteudos: { botoes: { url?: string }[] }[] }).conteudos[0]!.botoes[1]!.url = "http://inseguro.com";
    const ra = lerFluxo(a);
    expect(ra.ok).toBe(false);
    if (!ra.ok) expect(ra.problemas.join(" ")).toMatch(/nos\.1/);

    const b = clone(EXEMPLO);
    (b.nos[1] as { conteudos: { botoes: { id: string }[] }[] }).conteudos[0]!.botoes[0]!.id = "id com espaço e acento ç";
    expect(lerFluxo(b).ok).toBe(false);
  });

  it("recusa mais de 3 botões na mesma mensagem (o limite do template da Meta)", () => {
    const a = clone(EXEMPLO);
    const botoes = (a.nos[1] as { conteudos: { botoes: unknown[] }[] }).conteudos[0]!.botoes;
    botoes.push({ id: "b3", titulo: "C", acao: "postback" }, { id: "b4", titulo: "D", acao: "postback" });
    expect(lerFluxo(a).ok).toBe(false);
  });

  it("texto com botões acima de 640 caracteres é recusado; sem botões, até 1000 passa", () => {
    const a = clone(EXEMPLO);
    (a.nos[1] as { conteudos: { texto: string }[] }).conteudos[0]!.texto = "x".repeat(641);
    const r = lerFluxo(a);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problemas.join(" ")).toMatch(/640/);
    const b = clone(EXEMPLO);
    const c = (b.nos[1] as { conteudos: { texto: string; botoes: unknown[] }[] }).conteudos[0]!;
    c.texto = "x".repeat(900);
    c.botoes = [];
    expect(lerFluxo(b).ok).toBe(true);
  });

  it("randomizador com percentuais que não somam 100 é recusado", () => {
    const a = clone(EXEMPLO) as Record<string, unknown>;
    (a.nos as unknown[]).push({
      id: "n4",
      tipo: "randomizador",
      ramos: [
        { id: "a", nome: "A", percentual: 50 },
        { id: "b", nome: "B", percentual: 40 },
      ],
    });
    const r = lerFluxo(a);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problemas.join(" ")).toMatch(/100/);
  });
});

describe("portasDoNo", () => {
  it("mensagem: saída, erro e uma porta por botão postback (o de URL não tem)", () => {
    const f = fluxoDoExemplo();
    const msg = f.nos.find((n) => n.id === "n2")!;
    expect(portasDoNo(msg)).toEqual(["saida", "erro", "botao:b1"]);
  });

  it("mensagem com acompanhamento ganha sem_engajamento; o prazo tem de ser de 1 minuto a 30 dias", () => {
    const comAcomp = (aguardar_segundos: number) =>
      lerFluxo({ ...clone(EXEMPLO), nos: [{ id: "n2", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Oi", botoes: [] }], acompanhamento: { aguardar_segundos } }], ligacoes: [] });
    const ok = comAcomp(3600);
    expect(ok.ok && portasDoNo(ok.fluxo.nos[0]!)).toEqual(["saida", "erro", "sem_engajamento"]);
    expect(comAcomp(59).ok).toBe(false);
    expect(comAcomp(30 * 86400 + 1).ok).toBe(false);
  });

  it("condição tem sim e não; esperar por resposta tem tempo_esgotado; randomizador tem uma por ramo", () => {
    const base = fluxoDoExemplo();
    const cond = lerFluxo({
      ...clone(EXEMPLO),
      nos: [{ id: "c", tipo: "condicao", condicoes: [{ campo: "origem", op: "igual", valor: "dm" }], combinar: "e" }],
      ligacoes: [],
    });
    expect(cond.ok && portasDoNo(cond.fluxo.nos[0]!)).toEqual(["sim", "nao"]);
    expect(base.nos).toBeDefined();

    const esp = lerFluxo({
      ...clone(EXEMPLO),
      nos: [{ id: "e", tipo: "esperar", espera: { tipo: "resposta", limite_segundos: 3600 } }],
      ligacoes: [],
    });
    expect(esp.ok && portasDoNo(esp.fluxo.nos[0]!)).toEqual(["saida", "tempo_esgotado"]);

    const rnd = lerFluxo({
      ...clone(EXEMPLO),
      nos: [
        {
          id: "r",
          tipo: "randomizador",
          ramos: [
            { id: "a", nome: "A", percentual: 50 },
            { id: "b", nome: "B", percentual: 50 },
          ],
        },
      ],
      ligacoes: [],
    });
    expect(rnd.ok && portasDoNo(rnd.fluxo.nos[0]!)).toEqual(["ramo:a", "ramo:b"]);
  });
});

describe("validarGrafo (o que a publicação confere)", () => {
  it("o exemplo do spec é válido", () => {
    expect(validarGrafo(fluxoDoExemplo())).toEqual([]);
  });

  it("id repetido entre gatilho e nó", () => {
    const a = clone(EXEMPLO);
    a.nos[0]!.id = "g1";
    const r = lerFluxo(a);
    expect(r.ok && validarGrafo(r.fluxo).join(" ")).toMatch(/repetido/);
  });

  it("ligação para nó inexistente e porta inexistente", () => {
    const a = clone(EXEMPLO);
    a.ligacoes.push({ de: "n1", porta: "botao:zzz", para: "n3" });
    a.ligacoes.push({ de: "n3", porta: "saida", para: "fantasma" });
    const r = lerFluxo(a);
    const problemas = r.ok ? validarGrafo(r.fluxo).join(" | ") : "";
    expect(problemas).toMatch(/porta.*botao:zzz/);
    expect(problemas).toMatch(/fantasma/);
  });

  it("duas ligações saindo da mesma porta", () => {
    const a = clone(EXEMPLO);
    a.ligacoes.push({ de: "n1", porta: "saida", para: "n3" });
    const r = lerFluxo(a);
    expect(r.ok && validarGrafo(r.fluxo).join(" ")).toMatch(/mais de uma ligação/);
  });

  it("nó que nenhum gatilho alcança e gatilho sem passo", () => {
    const a = clone(EXEMPLO);
    a.ligacoes = a.ligacoes.filter((l) => l.de !== "g1");
    const r = lerFluxo(a);
    const problemas = r.ok ? validarGrafo(r.fluxo).join(" | ") : "";
    expect(problemas).toMatch(/gatilho.*sem passo/);
    expect(problemas).toMatch(/não é alcançado/);
  });
});

const evento = (extra: Partial<EventoDoFluxo> = {}): EventoDoFluxo => ({
  tipo: "comentario",
  texto: "quero o molde!",
  midiaId: "m1",
  produto: "REELS",
  aoVivo: false,
  ...extra,
});

describe("casamento dos gatilhos", () => {
  const FLUXO = {
    gatilhos: [
      { id: "g1", tipo: "comentario" as const, palavras: ["molde", "moldes"], modo: "contem" as const },
      { id: "g2", tipo: "dm" as const, palavras: ["molde"], modo: "exata" as const },
    ],
  };

  it("normaliza acento e caixa", () => {
    expect(normalizar("  MOLDÉ  Lindo ")).toBe("molde lindo");
  });

  it("palavra INTEIRA: casa 'molde' em 'quero o molde!' e não em 'moldeira'", () => {
    expect(gatilhoQueCasa(FLUXO, evento())).toMatchObject({ palavra: "molde" });
    expect(gatilhoQueCasa(FLUXO, evento({ texto: "moldeira" }))).toBeNull();
    expect(gatilhoQueCasa(FLUXO, evento({ texto: "MOLDES!!" }))).toMatchObject({ palavra: "moldes" });
  });

  it("comentário não dispara o gatilho de DM e vice-versa; modo exata exige o texto inteiro", () => {
    const soDm = { gatilhos: [FLUXO.gatilhos[1]!] };
    expect(gatilhoQueCasa(soDm, evento())).toBeNull();
    expect(gatilhoQueCasa(soDm, evento({ tipo: "dm", texto: "molde" }))).toMatchObject({ palavra: "molde" });
    expect(gatilhoQueCasa(soDm, evento({ tipo: "dm", texto: "quero molde" }))).toBeNull();
  });

  it("modo qualquer dispara em toda mensagem; filtra por mídia; Live casa comentário e live", () => {
    const todos = { gatilhos: [{ id: "g", tipo: "resposta_story" as const, palavras: [], modo: "qualquer" as const }] };
    expect(gatilhoQueCasa(todos, evento({ tipo: "resposta_story", texto: "kkk" }))).toMatchObject({ palavra: null });
    const f = { gatilhos: [{ id: "g", tipo: "comentario" as const, palavras: ["molde"], modo: "contem" as const, midia: "m9" }] };
    expect(gatilhoQueCasa(f, evento({ midiaId: "m1" }))).toBeNull();
    expect(gatilhoQueCasa(f, evento({ midiaId: "m9" }))).toMatchObject({ palavra: "molde" });
    expect(gatilhoQueCasa(FLUXO, evento({ aoVivo: true }))).toMatchObject({ palavra: "molde" });
    const live = { gatilhos: [{ id: "g", tipo: "live" as const, palavras: ["molde"], modo: "contem" as const }] };
    expect(gatilhoQueCasa(live, evento({ aoVivo: true }))).toMatchObject({ palavra: "molde" });
    expect(gatilhoQueCasa(live, evento({ aoVivo: false }))).toBeNull();
  });

  it("um evento dispara UM fluxo: o primeiro da lista que casa", () => {
    const r = primeiroFluxoQueCasa([{ fluxo: FLUXO, id: "a" }, { fluxo: FLUXO, id: "b" }], evento());
    expect(r!.item.id).toBe("a");
    expect(r!.gatilhoId).toBe("g1");
  });

  it("o gatilho de DM ignora a mídia (valor que sobrou de outro tipo não o torna um gatilho que nunca casa)", () => {
    const dm = { gatilhos: [{ id: "g1", tipo: "dm" as const, palavras: ["TesteEagleFlow123"], modo: "exata" as const, midia: "TesteEagleFlow123" }] };
    expect(gatilhoQueCasa(dm, evento({ tipo: "dm", texto: "testeeagleflow123", midiaId: null }))).toMatchObject({ palavra: "testeeagleflow123" });
    const comentario = { gatilhos: [{ id: "g1", tipo: "comentario" as const, palavras: ["x"], modo: "contem" as const, midia: "m9" }] };
    expect(gatilhoQueCasa(comentario, evento({ texto: "x", midiaId: "m1" }))).toBeNull();
  });

  it("origem do evento: Reel, post, anúncio, Live, Story e DM", () => {
    // Post e Reels são uma origem só.
    expect(origemDoEvento(evento({ produto: "REELS" }))).toBe("comentario_publicacao");
    expect(origemDoEvento(evento({ produto: "FEED" }))).toBe("comentario_publicacao");
    expect(origemDoEvento(evento({ produto: "AD" }))).toBe("comentario_anuncio");
    expect(origemDoEvento(evento({ aoVivo: true }))).toBe("comentario_live");
    expect(origemDoEvento(evento({ tipo: "resposta_story" }))).toBe("resposta_story");
    expect(origemDoEvento(evento({ tipo: "dm" }))).toBe("dm");
  });
});

const ctx = (extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({
  origem: "comentario_reel",
  palavra: "molde",
  primeiraVez: true,
  etiquetas: new Set(),
  nome: "Maria Silva",
  usuario: "maria.silva",
  hora: 14,
  ...extra,
});

describe("preencher e condicaoVale", () => {
  it("troca as variáveis; o que não existe some, sem 'undefined'", () => {
    expect(preencher("Oi {{nome}} ({{usuario}}) — {{palavra}} / {{origem}} {{naoexiste}}!", ctx())).toBe(
      "Oi Maria (@maria.silva) — molde / comentario_reel !",
    );
    expect(preencher("Oi {{nome}}, tudo bem?", ctx({ nome: null }))).toBe("Oi , tudo bem?");
  });

  it("origem, palavra e primeira vez", () => {
    expect(condicaoVale({ campo: "origem", op: "igual", valor: "comentario_reel" }, ctx())).toBe(true);
    expect(condicaoVale({ campo: "origem", op: "diferente", valor: "dm" }, ctx())).toBe(true);
    expect(condicaoVale({ campo: "palavra", op: "contem", valor: "mol" }, ctx())).toBe(true);
    expect(condicaoVale({ campo: "primeira_vez", op: "igual", valor: true }, ctx({ primeiraVez: false }))).toBe(false);
  });

  it("etiqueta e janela de horas (inclusive a que vira a noite)", () => {
    expect(condicaoVale({ campo: "tem_etiqueta", op: "igual", valor: "vip" }, ctx({ etiquetas: new Set(["vip"]) }))).toBe(true);
    expect(condicaoVale({ campo: "tem_etiqueta", op: "diferente", valor: "vip" }, ctx())).toBe(true);
    expect(condicaoVale({ campo: "hora", op: "entre", valor: ["9", "18"] }, ctx({ hora: 14 }))).toBe(true);
    expect(condicaoVale({ campo: "hora", op: "entre", valor: ["22", "6"] }, ctx({ hora: 23 }))).toBe(true);
    expect(condicaoVale({ campo: "hora", op: "entre", valor: ["22", "6"] }, ctx({ hora: 14 }))).toBe(false);
  });
});

describe("resposta pública como opção do gatilho de comentário", () => {
  it("o gatilho aceita `resposta_publica` (variações) e, sem ela, é uma lista vazia", () => {
    const sem = lerFluxo(EXEMPLO);
    expect(sem.ok && sem.fluxo.gatilhos[0]!.resposta_publica).toEqual([]);
    const com = lerFluxo({ ...clone(EXEMPLO), gatilhos: [{ ...EXEMPLO.gatilhos[0]!, resposta_publica: ["Te mandei no privado!", "Olha seu direct 💌"] }] });
    expect(com.ok && com.fluxo.gatilhos[0]!.resposta_publica).toHaveLength(2);
  });

  it("recusa variação vazia, grande demais e mais de 10", () => {
    const g = (resposta_publica: unknown) => lerFluxo({ ...clone(EXEMPLO), gatilhos: [{ ...EXEMPLO.gatilhos[0]!, resposta_publica }] });
    expect(g([""]).ok).toBe(false);
    expect(g(["x".repeat(301)]).ok).toBe(false);
    expect(g(Array.from({ length: 11 }, (_, i) => `v${i}`)).ok).toBe(false);
  });
});

describe("vários gatilhos no mesmo node: todos seguem o mesmo caminho", () => {
  const doisGatilhos = () => ({
    ...clone(EXEMPLO),
    gatilhos: [
      { id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem" },
      { id: "g2", tipo: "dm", palavras: ["molde"], modo: "exata" },
    ],
  });

  it("o segundo gatilho SEM ligação própria herda o destino do primeiro, e o fluxo publica", () => {
    const r = lerFluxo(doisGatilhos());
    expect(r.ok && destinoDoGatilho(r.fluxo, "g1")).toBe("n1");
    expect(r.ok && destinoDoGatilho(r.fluxo, "g2")).toBe("n1");
    expect(r.ok && validarGrafo(r.fluxo)).toEqual([]);
  });

  it("a ligação própria de um gatilho vale sobre a herdada (fluxos antigos, com um caminho por gatilho)", () => {
    const f = doisGatilhos();
    f.ligacoes.push({ de: "g2", porta: "saida", para: "n3" });
    const r = lerFluxo(f);
    expect(r.ok && destinoDoGatilho(r.fluxo, "g2")).toBe("n3");
    expect(r.ok && validarGrafo(r.fluxo)).toEqual([]);
  });

  it("só reprova 'sem passo' quando NENHUM gatilho leva a lugar nenhum", () => {
    const f = doisGatilhos();
    f.ligacoes = f.ligacoes.filter((l) => l.de !== "g1");
    const r = lerFluxo(f);
    expect(r.ok && validarGrafo(r.fluxo).join(" ")).toMatch(/gatilho.*sem passo/);
  });
});

describe("respostas rápidas no schema", () => {
  const msg = (conteudo: Record<string, unknown>) =>
    lerFluxo({ ...clone(EXEMPLO), nos: [{ id: "n2", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Oi", ...conteudo }] }], ligacoes: [] });
  const chips = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, titulo: `Opção ${i + 1}` }));

  it("cada chip vira a porta rapida:<id>", () => {
    const r = msg({ respostas_rapidas: chips(2) });
    expect(r.ok && portasDoNo(r.fluxo.nos[0]!)).toEqual(["saida", "erro", "rapida:r1", "rapida:r2"]);
  });

  it("aceita até 13, com título de até 20 caracteres", () => {
    expect(msg({ respostas_rapidas: chips(13) }).ok).toBe(true);
    expect(msg({ respostas_rapidas: chips(14) }).ok).toBe(false);
    expect(msg({ respostas_rapidas: [{ id: "r1", titulo: "x".repeat(21) }] }).ok).toBe(false);
    expect(msg({ respostas_rapidas: [{ id: "r1", titulo: "x".repeat(20) }] }).ok).toBe(true);
  });

  it("não se mistura com botões no mesmo texto", () => {
    const r = msg({ botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }], respostas_rapidas: chips(1) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problemas.join(" ")).toMatch(/não se misturam/);
  });

  it("fluxo salvo antes (sem o campo) segue válido, sem chips", () => {
    const r = msg({});
    expect(r.ok && r.fluxo.nos[0]!.tipo === "mensagem" && r.fluxo.nos[0]!.conteudos[0]!.respostas_rapidas).toEqual([]);
  });
});

describe("repetição no schema e na validação", () => {
  const base = (extra: Record<string, unknown>, botoes: unknown[] = [{ id: "b1", titulo: "Quero", acao: "postback" }]) =>
    lerFluxo({ ...clone(EXEMPLO), nos: [{ id: "n2", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Oi", botoes }], ...extra }], ligacoes: [] });

  it("com repetição não existe 'saida' (o texto livre repete ou desiste) e aparece sem_engajamento", () => {
    const r = base({ repetir: { vezes: 2, mensagens: ["Toque em Quero."] } });
    expect(r.ok && portasDoNo(r.fluxo.nos[0]!)).toEqual(["erro", "sem_engajamento", "botao:b1"]);
  });

  it("vezes de 1 a 3 e de 1 a 5 mensagens de até 640 caracteres", () => {
    const rep = (vezes: number, mensagens: string[]) => base({ repetir: { vezes, mensagens } }).ok;
    expect(rep(1, ["x"])).toBe(true);
    expect(rep(3, ["x"])).toBe(true);
    expect(rep(0, ["x"])).toBe(false);
    expect(rep(4, ["x"])).toBe(false);
    expect(rep(2, [])).toBe(false);
    expect(rep(2, ["a", "b", "c", "d", "e", "f"])).toBe(false);
    expect(rep(2, ["x".repeat(641)])).toBe(false);
  });

  it("repetir sem botão nem resposta rápida é recusado ao publicar", () => {
    const r = base({ repetir: { vezes: 2, mensagens: ["Toque."] } }, []);
    expect(r.ok).toBe(true);
    if (r.ok) expect(validarGrafo(r.fluxo).join(" ")).toMatch(/repete, mas não tem botão/);
  });
});

describe("Post e Reels viram uma origem", () => {
  it("os valores antigos continuam valendo: uma condição salva com o antigo casa com a origem nova e vice-versa", () => {
    const novo = { origem: "comentario_publicacao" as const, palavra: null, primeiraVez: true, etiquetas: new Set<string>(), nome: null, usuario: null, hora: 10 };
    const antigo = { ...novo, origem: "comentario_reel" as const };
    for (const ctx of [novo, antigo]) {
      for (const valor of ["comentario_publicacao", "comentario_reel", "comentario_post"]) {
        expect(condicaoVale({ campo: "origem", op: "igual", valor }, ctx), `${ctx.origem} = ${valor}`).toBe(true);
        expect(condicaoVale({ campo: "origem", op: "diferente", valor }, ctx), `${ctx.origem} ≠ ${valor}`).toBe(false);
      }
      expect(condicaoVale({ campo: "origem", op: "igual", valor: "dm" }, ctx)).toBe(false);
    }
  });

  it("Live e anúncio continuam à parte; normalizarOrigem só mexe nos dois antigos", async () => {
    const { normalizarOrigem, ORIGENS_OFERECIDAS } = await import("./schema");
    expect(normalizarOrigem("comentario_reel")).toBe("comentario_publicacao");
    expect(normalizarOrigem("comentario_post")).toBe("comentario_publicacao");
    expect(normalizarOrigem("comentario_live")).toBe("comentario_live");
    expect(ORIGENS_OFERECIDAS).toContain("comentario_publicacao");
    expect(ORIGENS_OFERECIDAS).not.toContain("comentario_reel");
    expect(ORIGENS_OFERECIDAS).not.toContain("comentario_post");
  });

  it("um fluxo salvo com envio antigo e origem antiga continua lendo", () => {
    const r = lerFluxo({
      ...clone(EXEMPLO),
      nos: [
        { id: "c1", tipo: "condicao", condicoes: [{ campo: "origem", op: "igual", valor: "comentario_reel" }], combinar: "e" },
        { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Oi" }] },
      ],
      ligacoes: [],
    });
    expect(r.ok).toBe(true);
  });
});
