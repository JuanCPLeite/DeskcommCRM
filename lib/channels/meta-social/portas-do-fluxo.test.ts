import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { criarPortasMeta, type EntradaDasPortas } from "./portas-do-fluxo";

const AGORA = new Date("2026-11-28T15:00:00.000Z");
const horasAtras = (h: number) => new Date(AGORA.getTime() - h * 3600 * 1000);

interface Chamada {
  url: string;
  metodo: string;
  corpo: Record<string, unknown>;
  auth: string | null;
}
let chamadas: Chamada[];
let respostas: { ok: boolean; corpo: unknown }[];

beforeEach(() => {
  chamadas = [];
  respostas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      const corpoBruto = String(init.body ?? "");
      chamadas.push({
        url,
        metodo: init.method ?? "GET",
        corpo: corpoBruto.startsWith("{") ? (JSON.parse(corpoBruto) as Record<string, unknown>) : Object.fromEntries(new URLSearchParams(corpoBruto)),
        auth: h?.Authorization ?? null,
      });
      const r = respostas.shift() ?? { ok: true, corpo: { recipient_id: "pessoa-1", message_id: `mid-${chamadas.length}`, id: `rep-${chamadas.length}` } };
      return { ok: r.ok, status: r.ok ? 200 : 400, json: async () => r.corpo } as Response;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function entrada(extra: Partial<EntradaDasPortas> = {}): EntradaDasPortas {
  const etiquetas: string[] = [];
  return {
    conta: { token: "IGAA-SEGREDO", base: "https://graph.instagram.com/v25.0", igId: "ig-1" },
    participanteId: "pessoa-1",
    comentarioId: "com-1",
    ultimaMensagemEm: horasAtras(1),
    execucaoId: "ex-1",
    etiquetar: async (e, acao) => void etiquetas.push(`${acao}:${e}`),
    aleatorio: () => 0,
    agora: () => AGORA,
    ...extra,
  };
}

describe("responderComentario", () => {
  it("responde em público no comentário de origem, no host do modo da conta", async () => {
    await criarPortasMeta(entrada()).responderComentario("Te mandei no privado!");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe("https://graph.instagram.com/v25.0/com-1/replies");
    expect(chamadas[0]!.corpo).toEqual({ message: "Te mandei no privado!" });
    expect(chamadas[0]!.auth).toBe("Bearer IGAA-SEGREDO");
  });

  it("sem comentário de origem (o evento foi uma DM) não chama a Meta", async () => {
    await expect(criarPortasMeta(entrada({ comentarioId: null })).responderComentario("x")).rejects.toThrow(/sem_comentario/);
    expect(chamadas).toHaveLength(0);
  });
});

describe("enviarMensagem dentro da janela de 24 h", () => {
  it("texto simples vai como DM para a pessoa", async () => {
    const r = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi!", botoes: [] }] });
    expect(chamadas[0]!.url).toBe("https://graph.instagram.com/v25.0/ig-1/messages");
    expect(chamadas[0]!.corpo).toEqual({ recipient: { id: "pessoa-1" }, message: { text: "Oi!" } });
    expect(r.mensagemId).toBe("mid-1");
  });

  it("com respostas rápidas vai como `quick_replies` da Send API, cada chip com o payload da execução", async () => {
    await criarPortasMeta(entrada()).enviarMensagem({
      envio: "dentro_da_janela",
      conteudos: [{ texto: "Quer o molde?", botoes: [], respostasRapidas: [{ id: "r1", titulo: "Sim" }, { id: "r2", titulo: "Agora não" }] }],
    });
    expect(chamadas[0]!.corpo).toEqual({
      recipient: { id: "pessoa-1" },
      message: {
        text: "Quer o molde?",
        quick_replies: [
          { content_type: "text", title: "Sim", payload: "fluxo:ex-1:r1" },
          { content_type: "text", title: "Agora não", payload: "fluxo:ex-1:r2" },
        ],
      },
    });
  });

  it("com botões vira template de botões: o postback leva execução e botão; o de URL abre o endereço", async () => {
    await criarPortasMeta(entrada()).enviarMensagem({
      envio: "dentro_da_janela",
      conteudos: [
        {
          texto: "Qual você quer?",
          botoes: [
            { id: "b1", titulo: "Quero", acao: "postback" },
            { id: "b2", titulo: "Site", acao: "url", url: "https://exemplo.com" },
          ],
        },
      ],
    });
    expect(chamadas[0]!.corpo).toEqual({
      recipient: { id: "pessoa-1" },
      message: {
        attachment: {
          type: "template",
          payload: {
            template_type: "button",
            text: "Qual você quer?",
            buttons: [
              { type: "postback", title: "Quero", payload: "fluxo:ex-1:b1" },
              { type: "web_url", title: "Site", url: "https://exemplo.com" },
            ],
          },
        },
      },
    });
  });

  it("fora de 24 h NÃO chama a Meta e diz o motivo (o fluxo segue pela porta de erro)", async () => {
    await expect(
      criarPortasMeta(entrada({ ultimaMensagemEm: horasAtras(25) })).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi", botoes: [] }] }),
    ).rejects.toThrow(/fora_da_janela/);
    expect(chamadas).toHaveLength(0);
  });

  it("sem registro de mensagem da pessoa também é fora da janela (na dúvida, não manda)", async () => {
    await expect(
      criarPortasMeta(entrada({ ultimaMensagemEm: null })).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi", botoes: [] }] }),
    ).rejects.toThrow(/fora_da_janela/);
  });

  it("várias partes saem em ordem, e o id devolvido é o da última", async () => {
    const r = await criarPortasMeta(entrada()).enviarMensagem({
      envio: "dentro_da_janela",
      conteudos: [{ texto: "um", botoes: [] }, { texto: "dois", botoes: [] }],
    });
    expect(chamadas.map((c) => (c.corpo.message as { text: string }).text)).toEqual(["um", "dois"]);
    expect(r.mensagemId).toBe("mid-2");
  });
});

describe("enviarMensagem como resposta privada", () => {
  it("a primeira parte endereça o COMENTÁRIO; a seguinte já é DM comum para quem recebeu", async () => {
    respostas.push({ ok: true, corpo: { recipient_id: "pessoa-9", message_id: "mid-a" } });
    await criarPortasMeta(entrada()).enviarMensagem({
      envio: "resposta_privada",
      conteudos: [{ texto: "um", botoes: [] }, { texto: "dois", botoes: [] }],
    });
    expect(chamadas[0]!.corpo.recipient).toEqual({ comment_id: "com-1" });
    expect(chamadas[1]!.corpo.recipient).toEqual({ id: "pessoa-9" });
  });

  it("não vale janela de 24 h (o comentário é a permissão), e sem comentário falha sem chamar a Meta", async () => {
    await criarPortasMeta(entrada({ ultimaMensagemEm: null })).enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "oi", botoes: [] }] });
    expect(chamadas).toHaveLength(1);
    chamadas.length = 0;
    await expect(
      criarPortasMeta(entrada({ comentarioId: null })).enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "oi", botoes: [] }] }),
    ).rejects.toThrow(/sem_comentario/);
    expect(chamadas).toHaveLength(0);
  });

  it("só UMA resposta privada por comentário: a segunda tentativa na mesma execução é recusada antes da Meta", async () => {
    const portas = criarPortasMeta(entrada());
    await portas.enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "oi", botoes: [] }] });
    await expect(portas.enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "de novo", botoes: [] }] })).rejects.toThrow(/resposta_privada_ja_enviada/);
    expect(chamadas).toHaveLength(1);
  });
});

describe("erros da Meta", () => {
  it("viram mensagem legível, sem o token", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "(#10) fora da janela permitida" } } });
    const erro = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] }).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toMatch(/A Meta recusou/);
    expect((erro as Error).message).toMatch(/fora da janela permitida/);
    expect((erro as Error).message).not.toContain("IGAA-SEGREDO");
  });

  it("o código e o subcódigo da Meta chegam ao motivo (o texto vem no idioma de quem autorizou o app)", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "ação inválida", code: 100, error_subcode: 2534066 } } });
    const erro = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] }).catch((e: Error) => e);
    expect((erro as Error).message).toContain("(código 100/2534066)");
  });

  it("100/2534037 (outro app é dono da conversa) vem com a explicação em português", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "texto em outro idioma", code: 100, error_subcode: 2534037 } } });
    const erro = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] }).catch((e: Error) => e);
    expect((erro as Error).message).toContain("(código 100/2534037)");
    expect((erro as Error).message).toContain("Assumir o controle das conversas");
  });

  it("sem subcódigo, só o código; sem nenhum dos dois, o motivo segue como era", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "x", code: 551 } } });
    const a = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] }).catch((e: Error) => e);
    expect((a as Error).message).toContain("(código 551)");
    respostas.push({ ok: false, corpo: { error: { message: "y" } } });
    const b = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] }).catch((e: Error) => e);
    expect((b as Error).message).not.toContain("código");
  });

  it("código 1 ('erro desconhecido') é envio incerto: não falha, não repete e o fluxo segue", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "An unknown error has occurred.", code: 1 } } });
    const r = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi", botoes: [] }] });
    expect(r.mensagemId).toBe("incerta");
    expect(chamadas).toHaveLength(1);
  });

  it("código 1 com subcódigo, ou outro código, continua sendo recusa", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "x", code: 1, error_subcode: 2018001 } } });
    await expect(criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi", botoes: [] }] })).rejects.toThrow(/A Meta recusou/);
    respostas.push({ ok: false, corpo: { error: { message: "x", code: 100, error_subcode: 2534037 } } });
    await expect(criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "Oi", botoes: [] }] })).rejects.toThrow(/2534037/);
  });

  it("código 1 numa parte da DM: as outras partes seguem, cada uma enviada uma vez só", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "x", code: 1 } } });
    const r = await criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "um", botoes: [] }, { texto: "dois", botoes: [] }] });
    expect(chamadas.map((c) => (c.corpo.message as { text: string }).text)).toEqual(["um", "dois"]);
    expect(r.mensagemId).toBe("mid-2");
  });

  it("código 1 na resposta privada: não repete nem tenta as partes seguintes, e a segunda resposta continua barrada", async () => {
    respostas.push({ ok: false, corpo: { error: { message: "x", code: 1 } } });
    const portas = criarPortasMeta(entrada());
    const r = await portas.enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "um", botoes: [] }, { texto: "dois", botoes: [] }] });
    expect(r.mensagemId).toBe("incerta");
    expect(chamadas).toHaveLength(1);
    await expect(portas.enviarMensagem({ envio: "resposta_privada", conteudos: [{ texto: "de novo", botoes: [] }] })).rejects.toThrow(/resposta_privada_ja_enviada/);
  });

  it("resposta sem id de mensagem não é tratada como sucesso (a DM pode ter saído)", async () => {
    respostas.push({ ok: true, corpo: {} });
    await expect(criarPortasMeta(entrada()).enviarMensagem({ envio: "dentro_da_janela", conteudos: [{ texto: "oi", botoes: [] }] })).rejects.toThrow(/sem confirmação/i);
  });
});

describe("etiquetar e sorteio", () => {
  it("etiquetar delega ao CRM; aleatorio e agora vêm da entrada", async () => {
    const vistos: string[] = [];
    const portas = criarPortasMeta(entrada({ etiquetar: async (e, a) => void vistos.push(`${a}:${e}`) }));
    await portas.etiquetar("vip", "adicionar");
    expect(vistos).toEqual(["adicionar:vip"]);
    expect(portas.aleatorio()).toBe(0);
    expect(portas.agora()).toEqual(AGORA);
  });
});
