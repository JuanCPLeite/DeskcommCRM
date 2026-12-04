/**
 * A cara de cada tipo de passo: nome, o que faz, ícone e cor. Cada tipo tem UMA cor, a mesma no cartão do canvas,
 * no cabeçalho do painel e na escolha do próximo passo — quem aprende a cor da mensagem reconhece a mensagem em
 * qualquer lugar (a lição do ManyChat). As cores vêm dos tokens do produto, nunca de hex solto.
 */
import type { ComponentType } from "react";

import type { TipoDeNo } from "@/lib/fluxos/schema";
import type { TipoDeGatilho } from "@/lib/fluxos/schema";
import { ArrowBendUpLeft, ChatsCircle, Clock, ChatCircle, EnvelopeSimple, Funnel, GitBranch, InstagramLogo, Lightning, PencilSimple, Robot, Tag, UserPlus, Play, VideoCamera, WebhooksLogo } from "@/lib/ui/icons";

export type TipoVisual = "gatilho" | TipoDeNo;

export interface Visual {
  rotulo: string;
  descricao: string;
  Icone: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
  /** Fundo e texto do cabeçalho do cartão e do ícone. */
  chip: string;
}

export const VISUAL: Record<TipoVisual, Visual> = {
  gatilho: { rotulo: "Quando…", descricao: "O que faz o fluxo começar.", Icone: Lightning, chip: "bg-accent-soft text-accent" },
  mensagem: { rotulo: "Enviar mensagem", descricao: "Uma DM, com botões se quiser.", Icone: ChatCircle, chip: "bg-success-bg text-success-fg" },
  responder_comentario: { rotulo: "Responder o comentário", descricao: "Uma resposta pública, embaixo do comentário.", Icone: InstagramLogo, chip: "bg-info-bg text-info-fg" },
  condicao: { rotulo: "Condição", descricao: "Segue por um caminho ou por outro.", Icone: Funnel, chip: "bg-warning-bg text-warning-fg" },
  esperar: { rotulo: "Esperar", descricao: "Um tempo, ou até a pessoa responder.", Icone: Clock, chip: "bg-surface-elevated text-text-muted" },
  etiquetar: { rotulo: "Etiqueta", descricao: "Marca (ou desmarca) o contato.", Icone: Tag, chip: "bg-accent-soft text-accent" },
  agente_ia: { rotulo: "Passar ao agente de IA", descricao: "O fluxo termina e o agente atende dali em diante.", Icone: Robot, chip: "bg-success-bg text-success-fg" },
  definir_campo: { rotulo: "Definir campo", descricao: "Grava um dado no cadastro do contato.", Icone: PencilSimple, chip: "bg-accent-soft text-accent" },
  http: { rotulo: "Chamar uma URL", descricao: "Envia dados a outro sistema e usa a resposta.", Icone: WebhooksLogo, chip: "bg-surface-elevated text-text-muted" },
  acoes: { rotulo: "Ações", descricao: "Várias ações de uma vez: etiquetas, campos e variáveis.", Icone: Tag, chip: "bg-accent-soft text-accent" },
  randomizador: { rotulo: "Randomizar", descricao: "Divide as pessoas entre os caminhos.", Icone: GitBranch, chip: "bg-info-bg text-info-fg" },
};

/** Os grupos da escolha do próximo passo, na ordem em que aparecem. */
export const GRUPOS_DE_PASSOS: { titulo: string; tipos: TipoDeNo[] }[] = [
  { titulo: "Conteúdo", tipos: ["mensagem"] },
  { titulo: "IA", tipos: ["agente_ia"] },
  { titulo: "Lógica", tipos: ["condicao", "esperar", "randomizador"] },
  { titulo: "Ações", tipos: ["acoes", "http"] },
];

/** A cara de cada tipo de gatilho: o que é, em palavras de quem usa, e o ícone dele. */
export const GATILHO_VISUAL: Record<TipoDeGatilho, { titulo: string; descricao: string; Icone: Visual["Icone"] }> = {
  comentario: { titulo: "Comentário", descricao: "Alguém comenta num post, Reel ou anúncio.", Icone: ChatsCircle },
  live: { titulo: "Comentário na Live", descricao: "Alguém comenta durante a sua transmissão ao vivo.", Icone: VideoCamera },
  resposta_story: { titulo: "Resposta a Story", descricao: "Alguém responde ao seu Story.", Icone: ArrowBendUpLeft },
  dm: { titulo: "Mensagem direta", descricao: "Alguém manda uma DM para a conta.", Icone: EnvelopeSimple },
  webhook: { titulo: "Webhook", descricao: "Um sistema de fora (checkout, formulário, n8n) chama a URL do fluxo.", Icone: WebhooksLogo },
  manual: { titulo: "Execução manual", descricao: "Você escolhe um contato e executa o fluxo na hora.", Icone: Play },
  etiqueta_adicionada: { titulo: "Etiqueta adicionada", descricao: "Um contato ganha uma etiqueta (pela equipe, por uma regra ou por importação).", Icone: Tag },
  contato_criado: { titulo: "Contato criado", descricao: "Um contato novo entra no CRM (pela ficha, pelo negócio, por webhook ou pela API; importação em lote não conta).", Icone: UserPlus },
  campo_alterado: { titulo: "Campo alterado", descricao: "Um campo do contato muda (na ficha, por regra ou pela API).", Icone: PencilSimple },
};

export const ROTULO_DA_ORIGEM: Record<string, string> = {
  comentario_publicacao: "comentário em post ou Reel",
  comentario_post: "comentário em post",
  comentario_reel: "comentário em Reel",
  comentario_live: "comentário em Live",
  comentario_anuncio: "comentário em anúncio",
  resposta_story: "resposta a Story",
  dm: "mensagem direta",
  webhook: "webhook",
  manual: "execução manual",
  etiqueta_adicionada: "etiqueta adicionada",
  contato_criado: "contato criado",
  campo_alterado: "campo alterado",
};

export const ROTULO_DO_GATILHO: Record<string, string> = {
  comentario: "alguém comenta num post, Reel ou anúncio",
  live: "alguém comenta na sua Live",
  resposta_story: "alguém responde ao seu Story",
  dm: "alguém manda uma DM",
  webhook: "um sistema de fora chama a URL do fluxo",
  manual: "você executa o fluxo para um contato",
  etiqueta_adicionada: "um contato ganha a etiqueta",
  contato_criado: "um contato novo é criado",
  campo_alterado: "um campo do contato muda",
};
