import { describe, expect, it } from "vitest";

import { lerFluxo, type Fluxo } from "../schema";
import { validarGrafo } from "../validar";
import {
  adicionarGatilho,
  adicionarPasso,
  atualizarNo,
  avisosDoFluxo,
  duplicarPasso,
  ligar,
  moverNo,
  organizar,
  alturaEstimada,
  posicoes,
  proximoId,
  removerNo,
  rotuloDaPorta,
} from "./editar";

function base(): Fluxo {
  const r = lerFluxo({
    nome: "T",
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem" }],
    nos: [],
    ligacoes: [],
  });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}

describe("adicionarPasso (a montagem progressiva)", () => {
  it("o passo novo nasce ligado à porta de onde saiu, à direita, e o fluxo continua válido para o schema", () => {
    const { fluxo, id } = adicionarPasso(base(), "g1", "saida", "responder_comentario");
    expect(fluxo.ligacoes).toEqual([{ de: "g1", porta: "saida", para: id }]);
    const pos = posicoes(fluxo);
    expect(pos[id]!.x).toBeGreaterThan(pos.g1!.x);
    expect(lerFluxo(fluxo).ok).toBe(true);
    expect(validarGrafo(fluxo)).toEqual([]);
  });

  it("os ids não se repetem entre gatilhos e nós", () => {
    let f = base();
    const ids = new Set<string>(["g1"]);
    for (let i = 0; i < 5; i++) {
      const r = adicionarPasso(f, i === 0 ? "g1" : [...ids].at(-1)!, "saida", "etiquetar");
      expect(ids.has(r.id)).toBe(false);
      ids.add(r.id);
      f = r.fluxo;
    }
    expect(proximoId(f, "n")).not.toBeNull();
  });

  it("porta que já leva a um passo: o novo é INSERIDO no meio, e o antigo segue depois dele", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const b = adicionarPasso(a.fluxo, "g1", "saida", "responder_comentario");
    expect(b.fluxo.ligacoes.find((l) => l.de === "g1")!.para).toBe(b.id);
    expect(b.fluxo.ligacoes).toContainEqual({ de: b.id, porta: "saida", para: a.id });
    expect(validarGrafo(b.fluxo)).toEqual([]);
  });

  it("condição nasce com as duas portas, e a mensagem com os padrões que a Meta aceita", () => {
    const c = adicionarPasso(base(), "g1", "saida", "condicao");
    expect(c.fluxo.nos[0]).toMatchObject({ tipo: "condicao", combinar: "e" });
    const m = adicionarPasso(base(), "g1", "saida", "mensagem");
    expect(m.fluxo.nos[0]).toMatchObject({ tipo: "mensagem", envio: "automatico" });
    expect(lerFluxo(m.fluxo).ok).toBe(true);
    const r = adicionarPasso(base(), "g1", "saida", "randomizador");
    expect(lerFluxo(r.fluxo).ok).toBe(true);
    const e = adicionarPasso(base(), "g1", "saida", "esperar");
    expect(lerFluxo(e.fluxo).ok).toBe(true);
  });
});

describe("ligar, remover e mover", () => {
  it("ligar substitui a ligação que já saía da mesma porta", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const b = adicionarPasso(a.fluxo, a.id, "saida", "etiquetar");
    const c = ligar(b.fluxo, "g1", "saida", b.id);
    expect(c.ligacoes.filter((l) => l.de === "g1")).toEqual([{ de: "g1", porta: "saida", para: b.id }]);
  });

  it("remover um nó leva as ligações que entravam e as que saíam", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const b = adicionarPasso(a.fluxo, a.id, "saida", "etiquetar");
    const sem = removerNo(b.fluxo, a.id);
    expect(sem.nos.map((n) => n.id)).toEqual([b.id]);
    expect(sem.ligacoes).toEqual([]);
  });

  it("o ÚLTIMO gatilho não se remove (um fluxo sem gatilho não dispara nada)", () => {
    const f = base();
    expect(removerNo(f, "g1")).toEqual(f);
    const dois = adicionarGatilho(f);
    expect(removerNo(dois, "g1").gatilhos).toHaveLength(1);
  });

  it("mover guarda a posição no layout", () => {
    expect(moverNo(base(), "g1", 40, 80).layout?.g1).toEqual({ x: 40, y: 80 });
  });
});

describe("atualizarNo poda o que deixou de existir", () => {
  it("tirar um botão postback leva embora a ligação da porta dele", () => {
    const a = adicionarPasso(base(), "g1", "saida", "mensagem");
    const msg = a.fluxo.nos[0]!;
    if (msg.tipo !== "mensagem") throw new Error("esperava mensagem");
    const comBotao = atualizarNo(a.fluxo, a.id, (n) =>
      n.tipo === "mensagem" ? { ...n, conteudos: [{ ...n.conteudos[0]!, botoes: [{ id: "b1", titulo: "Quero", acao: "postback" as const }] }] } : n,
    );
    const etiq = adicionarPasso(comBotao, a.id, "botao:b1", "etiquetar");
    expect(etiq.fluxo.ligacoes).toContainEqual({ de: a.id, porta: "botao:b1", para: etiq.id });
    const sem = atualizarNo(etiq.fluxo, a.id, (n) => (n.tipo === "mensagem" ? { ...n, conteudos: [{ ...n.conteudos[0]!, botoes: [] }] } : n));
    expect(sem.ligacoes.some((l) => l.porta === "botao:b1")).toBe(false);
    expect(validarGrafo(sem).join(" ")).toMatch(/não é alcançado/);
  });
});

describe("avisos no próprio nó (antes de publicar)", () => {
  it("botão sem destino avisa; a saída de um nó sem ligação NÃO avisa (terminar ali é legítimo)", () => {
    const a = adicionarPasso(base(), "g1", "saida", "mensagem");
    const comBotao = atualizarNo(a.fluxo, a.id, (n) =>
      n.tipo === "mensagem" ? { ...n, conteudos: [{ ...n.conteudos[0]!, botoes: [{ id: "b1", titulo: "Quero", acao: "postback" as const }] }] } : n,
    );
    const av = avisosDoFluxo(comBotao);
    expect(av[a.id]!.join(" ")).toMatch(/Quero/);
    expect(av.g1).toBeUndefined();
  });

  it("gatilho por palavra sem nenhuma palavra avisa; condição sem condição válida não existe (o schema exige uma)", () => {
    const f = base();
    const semPalavra = { ...f, gatilhos: [{ ...f.gatilhos[0]!, palavras: [], modo: "contem" as const }] };
    expect(avisosDoFluxo(semPalavra).g1!.join(" ")).toMatch(/palavra/);
  });
});

describe("rótulos das portas", () => {
  it("dizem o que a pessoa lê, não o nome interno", () => {
    const a = adicionarPasso(base(), "g1", "saida", "mensagem");
    const msg = atualizarNo(a.fluxo, a.id, (n) =>
      n.tipo === "mensagem" ? { ...n, conteudos: [{ ...n.conteudos[0]!, botoes: [{ id: "b1", titulo: "Quero", acao: "postback" as const }] }] } : n,
    ).nos[0]!;
    expect(rotuloDaPorta(msg, "saida")).toBe("Se responder com texto");
    expect(rotuloDaPorta(msg, "erro")).toBe("Se der erro");
    expect(rotuloDaPorta(msg, "botao:b1")).toBe("Quero");
    const c = adicionarPasso(base(), "g1", "saida", "condicao").fluxo.nos[0]!;
    expect(rotuloDaPorta(c, "sim")).toBe("Sim");
    expect(rotuloDaPorta(c, "nao")).toBe("Não");
    const e = adicionarPasso(base(), "g1", "saida", "etiquetar").fluxo.nos[0]!;
    expect(rotuloDaPorta(e, "saida")).toBe("Próximo passo");
  });
});

describe("organizar (o ícone que alinha o fluxo)", () => {
  function comRamo(): Fluxo {
    const a = adicionarPasso(base(), "g1", "saida", "condicao");
    const sim = adicionarPasso(a.fluxo, a.id, "sim", "etiquetar");
    const nao = adicionarPasso(sim.fluxo, a.id, "nao", "mensagem");
    return nao.fluxo;
  }

  it("uma corrente fica numa linha só, uma coluna por passo", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const b = adicionarPasso(a.fluxo, a.id, "saida", "etiquetar");
    const bagunca = moverNo(moverNo(b.fluxo, a.id, 13, 400), b.id, 700, -90);
    const pos = posicoes(organizar(bagunca));
    expect(pos[a.id]!.y).toBe(pos.g1!.y);
    expect(pos[b.id]!.y).toBe(pos.g1!.y);
    expect(pos[a.id]!.x).toBeGreaterThan(pos.g1!.x);
    expect(pos[b.id]!.x).toBeGreaterThan(pos[a.id]!.x);
  });

  it("os dois caminhos de uma condição ficam em linhas diferentes e nenhum cartão cobre o outro", () => {
    const f = organizar(comRamo());
    const pos = posicoes(f);
    const filhos = f.ligacoes.filter((l) => l.de === "n1" && l.para).map((l) => l.para!);
    expect(filhos).toHaveLength(2);
    const [x, y] = filhos.map((id) => ({ id, ...pos[id]! }));
    expect(x!.x).toBe(y!.x);
    const [cima, baixo] = x!.y < y!.y ? [x!, y!] : [y!, x!];
    const noCima = f.nos.find((n) => n.id === cima.id)!;
    expect(baixo.y - cima.y).toBeGreaterThanOrEqual(alturaEstimada(noCima));
  });

  it("é idempotente e dá posição a todo gatilho e nó, inclusive o que ninguém alcança", () => {
    const f = comRamo();
    const solto = adicionarPasso(f, "g1", "saida", "etiquetar");
    const semLigar = { ...solto.fluxo, ligacoes: solto.fluxo.ligacoes.filter((l) => l.para !== solto.id) };
    const uma = organizar(semLigar);
    const duas = organizar(uma);
    expect(duas.layout).toEqual(uma.layout);
    for (const x of [...uma.gatilhos, ...uma.nos]) expect(uma.layout?.[x.id]).toBeDefined();
  });

  it("não mexe no que o fluxo faz: mesmas ligações e mesmos nós", () => {
    const f = comRamo();
    const o = organizar(f);
    expect(o.ligacoes).toEqual(f.ligacoes);
    expect(o.nos).toEqual(f.nos);
    expect(validarGrafo(o)).toEqual(validarGrafo(f));
  });

  it("os gatilhos vivem num node só: o segundo não ocupa lugar próprio no layout", () => {
    const f = organizar(adicionarGatilho(base()));
    expect(f.layout?.g1).toBeDefined();
    expect(f.layout?.g2).toBeUndefined();
  });
});

describe("gatilhos num node só", () => {
  it("remover o PRIMEIRO gatilho passa a ligação para o novo primeiro (o caminho não some)", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const dois = adicionarGatilho(a.fluxo);
    const sem = removerNo(dois, "g1");
    expect(sem.gatilhos.map((g) => g.id)).toEqual(["g2"]);
    expect(sem.ligacoes).toContainEqual({ de: "g2", porta: "saida", para: a.id });
    expect(validarGrafo(sem)).toEqual([]);
  });

  it("o aviso de um gatilho secundário aparece no node do gatilho (o único que existe na tela)", () => {
    const dois = adicionarGatilho(base());
    const f = { ...dois, gatilhos: [dois.gatilhos[0]!, { ...dois.gatilhos[1]!, modo: "contem" as const, palavras: [] }] };
    expect(avisosDoFluxo(f).g1!.join(" ")).toMatch(/Gatilho 2.*palavra/);
  });
});

describe("avisos de comentário e resposta privada", () => {
  const fluxoCom = (envio: string, tipoDoGatilho = "comentario") => {
    const r = lerFluxo({
      nome: "T",
      gatilhos: [{ id: "g1", tipo: tipoDoGatilho, palavras: ["molde"], modo: "contem" }],
      nos: [{ id: "n1", tipo: "mensagem", envio, conteudos: [{ tipo: "texto", texto: "Oi" }] }],
      ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
    });
    if (!r.ok) throw new Error(r.problemas.join("|"));
    return r.fluxo;
  };

  it("avisa na primeira mensagem de um fluxo de comentário que só vale uma resposta privada", () => {
    for (const envio of ["automatico", "resposta_privada"]) {
      expect(avisosDoFluxo(fluxoCom(envio)).n1!.join(" ")).toMatch(/Em comentário, esta mensagem sai como resposta privada/);
    }
  });

  it("não avisa quando a mensagem é DM na janela ou o gatilho não é comentário", () => {
    expect(avisosDoFluxo(fluxoCom("dentro_da_janela")).n1).toBeUndefined();
    expect(avisosDoFluxo(fluxoCom("automatico", "dm")).n1).toBeUndefined();
  });
});

describe("duplicarPasso", () => {
  it("copia o passo com outro id, sem ligações, e o fluxo continua válido", () => {
    const { fluxo, id } = adicionarPasso(base(), base().gatilhos[0]!.id, "saida", "esperar");
    const d = duplicarPasso(fluxo, id)!;
    expect(d.id).not.toBe(id);
    expect(d.fluxo.nos).toHaveLength(fluxo.nos.length + 1);
    expect(d.fluxo.nos.find((n) => n.id === d.id)?.tipo).toBe("esperar");
    expect(d.fluxo.ligacoes.filter((l) => l.de === d.id || l.para === d.id)).toHaveLength(0);
    expect(lerFluxo(d.fluxo).ok).toBe(true);
  });
  it("devolve null para id que não existe", () => {
    expect(duplicarPasso(base(), "nao-existe")).toBeNull();
  });
});
