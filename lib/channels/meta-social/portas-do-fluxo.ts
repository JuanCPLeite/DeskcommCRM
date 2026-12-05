/**
 * As PORTAS do executor de fluxos ligadas à Meta: responder o comentário em público, mandar a mensagem (DM
 * comum ou resposta privada, com botões) e etiquetar. O executor (`lib/fluxos/executor.ts`) não sabe o que é a
 * Meta; é aqui que as regras da plataforma viram proteção automática, e não um bloco que a pessoa lembra de pôr:
 *
 *  - DM comum só dentro de 24 h da última mensagem DA PESSOA. Fora disso (ou sem registro de mensagem dela), o
 *    passo falha com `fora_da_janela` ANTES de chamar a Meta, e o fluxo segue pela porta de erro;
 *  - a resposta privada é UMA por comentário: a segunda tentativa na mesma execução é recusada sem chamar a Meta;
 *  - a primeira parte da resposta privada endereça o COMENTÁRIO; ela abre a janela, e as partes seguintes já são
 *    DM comum para quem recebeu;
 *  - o botão `postback` leva `fluxo:<execução>:<botão>`: é por esse `payload` que o clique acorda a execução.
 */
import {
  ErroDeComentario,
  enviarMensagem,
  responderEmPublico,
  type BotaoDaMeta,
  type ContaDaMeta,
} from "./comentarios";

import type { MensagemParaEnviar, PortasDoFluxo } from "@/lib/fluxos/executor";

const JANELA_DE_DM_MS = 24 * 60 * 60 * 1000;

export interface EntradaDasPortas {
  conta: ContaDaMeta;
  /** A pessoa que interagiu (o id que a Meta endereça). */
  participanteId: string;
  /** O comentário que disparou o fluxo; `null` quando o evento foi uma DM ou um Story. */
  comentarioId: string | null;
  /** Quando a pessoa mandou a ÚLTIMA mensagem (abre a janela de 24 h). `null` = sem registro. */
  ultimaMensagemEm: Date | null;
  execucaoId: string;
  etiquetar(etiqueta: string, acao: "adicionar" | "remover"): Promise<void>;
  aleatorio?: () => number;
  agora?: () => Date;
}

function legivel(err: unknown): Error {
  if (err instanceof ErroDeComentario) {
    const n = err.numerosDaMeta;
    const numeros = n?.codigo !== undefined ? ` (código ${n.codigo}${n.subcodigo !== undefined ? `/${n.subcodigo}` : ""})` : "";
    // O texto da Meta vem no idioma de quem autorizou o app; para este erro o motivo é sempre o mesmo, então explicamos em português.
    const donoDaConversa = n?.codigo === 100 && n.subcodigo === 2534037 ? " Outro aplicativo é o dono desta conversa: na Página, em Mensagens avançadas, ligue «Assumir o controle das conversas» para o aplicativo do CRM." : "";
    return new Error((err.detalheDaMeta ? `${err.message} ${err.detalheDaMeta}${numeros}` : `${err.message}${numeros}`) + donoDaConversa);
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** Valor devolvido quando a Meta respondeu "erro desconhecido" (código 1): a DM provavelmente saiu, mas sem id para provar. */
export const MENSAGEM_INCERTA = "incerta";

function ehEnvioIncerto(err: unknown): boolean {
  return err instanceof ErroDeComentario && err.codigo === "meta_recusou" && err.numerosDaMeta?.codigo === 1 && err.numerosDaMeta.subcodigo === undefined;
}

function botoesDaMeta(execucaoId: string, botoes: MensagemParaEnviar["conteudos"][number]["botoes"]): BotaoDaMeta[] {
  return botoes.map((b) =>
    b.acao === "url"
      ? { tipo: "url", titulo: b.titulo, url: b.url ?? "" }
      : { tipo: "postback", titulo: b.titulo, payload: `fluxo:${execucaoId}:${b.id}` },
  );
}

export function criarPortasMeta(e: EntradaDasPortas): PortasDoFluxo {
  const agora = e.agora ?? (() => new Date());
  let respostaPrivadaEnviada = false;

  return {
    aleatorio: e.aleatorio ?? Math.random,
    agora,
    etiquetar: e.etiquetar,

    async responderComentario(texto) {
      if (!e.comentarioId) throw new Error("sem_comentario: este evento não veio de um comentário");
      try {
        await responderEmPublico(e.conta, e.comentarioId, texto);
      } catch (err) {
        throw legivel(err);
      }
    },

    async enviarMensagem(mensagem) {
      const privada = mensagem.envio === "resposta_privada";
      if (privada) {
        if (!e.comentarioId) throw new Error("sem_comentario: a resposta privada precisa de um comentário de origem");
        if (respostaPrivadaEnviada) {
          throw new Error("resposta_privada_ja_enviada: a Meta aceita uma resposta privada por comentário");
        }
      } else if (!e.ultimaMensagemEm || agora().getTime() - e.ultimaMensagemEm.getTime() >= JANELA_DE_DM_MS) {
        throw new Error("fora_da_janela: a pessoa não escreveu nas últimas 24 horas, então a DM não pode ser enviada");
      }

      let destinatario: { id: string } | { comment_id: string } = privada ? { comment_id: e.comentarioId! } : { id: e.participanteId };
      let mensagemId = "";
      try {
        for (const parte of mensagem.conteudos) {
          let r: { destinatarioId: string; mensagemId: string };
          try {
            r = await enviarMensagem(e.conta, destinatario, {
              texto: parte.texto,
              botoes: botoesDaMeta(e.execucaoId, parte.botoes),
              respostasRapidas: (parte.respostasRapidas ?? []).map((q) => ({ titulo: q.titulo, payload: `fluxo:${e.execucaoId}:${q.id}` })),
            });
          } catch (err) {
            // Código 1 sem subcódigo é o "erro desconhecido" da Meta: a DM costuma ter saído (medido em 04/12/2026, o eco
            // chega em seguida). Envio em dobro é pior que não-envio: não repete, e o fluxo segue como enviado.
            if (!ehEnvioIncerto(err)) throw err;
            mensagemId = MENSAGEM_INCERTA;
            // Sem o id da pessoa (resposta privada) não há como endereçar a próxima parte: para aqui, sem repetir.
            if (privada) respostaPrivadaEnviada = true;
            if (privada && "comment_id" in destinatario) break;
            continue;
          }
          mensagemId = r.mensagemId;
          // Depois da primeira parte da resposta privada a conversa existe: as seguintes vão para a PESSOA.
          if (privada) respostaPrivadaEnviada = true;
          destinatario = { id: r.destinatarioId };
        }
      } catch (err) {
        throw legivel(err);
      }
      return { mensagemId };
    },
  };
}
