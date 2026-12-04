/**
 * O FORMATO do fluxo, em JSON (spec `docs/specs/fluxos.md` §3). É um GRAFO: gatilhos e nós, ligados por
 * portas. Fluxo é só dado: dá para importar, exportar, duplicar e versionar sem tocar em código.
 *
 * Este arquivo confere a FORMA (tipos, limites, campos desconhecidos). O que depende do grafo inteiro —
 * ligação para nó que não existe, porta que o nó não tem, nó que ninguém alcança — é do `validar.ts` e só
 * é cobrado na publicação: um rascunho pela metade precisa poder ser salvo.
 */
import { z } from "zod";

export const VERSAO_DO_FORMATO = 1;

/** O valor de `gatilho.midia` que quer dizer "a próxima publicação" (ainda sem id). */
export const MIDIA_PROXIMA = "proxima";

/** De onde veio o evento. É a variável `origem` que as condições e os textos enxergam. */
export const ORIGENS = [
  "comentario_publicacao",
  "comentario_post",
  "comentario_reel",
  "comentario_live",
  "comentario_anuncio",
  "resposta_story",
  "dm",
  "webhook",
  "manual",
  "etiqueta_adicionada",
  "contato_criado",
  "campo_alterado",
] as const;
export type Origem = (typeof ORIGENS)[number];

/**
 * Post e Reels viram UMA origem, `comentario_publicacao`: para o uso a diferença que o Instagram faz não muda nada.
 * Os dois valores antigos continuam válidos na LEITURA (fluxos salvos, condições, execuções em andamento) e se
 * normalizam para o novo; nada novo grava nem oferece os antigos.
 */
export const ORIGENS_LEGADAS: readonly Origem[] = ["comentario_post", "comentario_reel"];
export const ORIGENS_OFERECIDAS: readonly Origem[] = ORIGENS.filter((o) => !ORIGENS_LEGADAS.includes(o));
export function normalizarOrigem(valor: string): string {
  return valor === "comentario_post" || valor === "comentario_reel" ? "comentario_publicacao" : valor;
}

/** Os tipos de gatilho da fatia A (Instagram), cada um casando um grupo de origens. */
export const TIPOS_DE_GATILHO = ["comentario", "dm", "resposta_story", "live", "webhook", "manual", "etiqueta_adicionada", "contato_criado", "campo_alterado"] as const;

/** Os gatilhos que NÃO nascem de uma mensagem: não têm texto a casar, e valem para UM fluxo (a URL ou o botão é dele). */
export const GATILHOS_SEM_TEXTO: readonly TipoDeGatilho[] = ["webhook", "manual", "etiqueta_adicionada", "contato_criado", "campo_alterado"];
export type TipoDeGatilho = (typeof TIPOS_DE_GATILHO)[number];

/**
 * Id de nó, gatilho, botão e ramo. Entra no `payload` do botão da Meta ("fluxo:<execução>:<botão>"), então
 * não pode ter `:` nem espaço nem acento.
 */
const idCurto = z
  .string()
  .regex(/^[a-z0-9_-]{1,40}$/i, "use só letras, números, - e _ (até 40)");

const palavra = z.string().trim().min(1).max(60);

const regraDeMapeamentoSchema = z.strictObject({
  destino: z.string().trim().min(1).max(80),
  caminhos: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
  transformar: z.enum(["texto", "minusculas", "so_digitos", "lista"]).optional(),
  padrao: z.string().max(200).optional(),
});

export const gatilhoSchema = z
  .strictObject({
    id: idCurto,
    tipo: z.enum(TIPOS_DE_GATILHO),
    palavras: z.array(palavra).max(30).default([]),
    /** `contem`: a palavra aparece INTEIRA no texto. `exata`: o texto todo é a palavra. `qualquer`: toda mensagem. */
    modo: z.enum(["contem", "exata", "qualquer"]).default("contem"),
    /**
     * Só neste post, Reel, Story ou Live (o id da mídia). Vazio = em todos. `proxima` = SÓ a próxima publicação
     * (a primeira publicada depois de `proxima_a_partir_de`): no primeiro comentário nela, o gatilho se fixa
     * no id dela e deixa de ser "próxima".
     */
    midia: z.string().trim().max(60).nullish(),
    /** Quando "a próxima publicação" foi escolhida: só vale mídia publicada a partir deste instante. */
    proxima_a_partir_de: z.string().datetime().nullish(),
    /** Só nesta conta conectada (`social_account_id`). Vazio = em todas as contas da organização. */
    conta: z.string().trim().max(60).nullish(),
    /**
     * Só nos gatilhos de comentário e de Live: as variações da resposta PÚBLICA ao comentário. Vazio = não responde.
     * É opção do gatilho, não um passo: acontece uma vez, na hora em que o comentário casa, antes do primeiro passo.
     */
    resposta_publica: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
    /** Só no gatilho Webhook: como o corpo da chamada vira telefone, nome, e-mail, campos e etiquetas. Vazio = o padrão. */
    mapeamento: z.array(regraDeMapeamentoSchema).max(30).default([]),
    /** Só no gatilho "Etiqueta adicionada": qual etiqueta (sem acento e sem diferença de maiúscula). Vazio = qualquer etiqueta. */
    etiqueta: z.string().trim().max(40).nullish(),
    /** Só no gatilho "Campo alterado": qual campo do contato (a chave do campo personalizado ou o nome da coluna). Vazio = qualquer campo. */
    campo: z.string().trim().max(60).nullish(),
  });

export const condicaoSchema = z.strictObject({
  campo: z.enum(["origem", "palavra", "primeira_vez", "tem_etiqueta", "hora"]),
  op: z.enum(["igual", "diferente", "contem", "entre"]),
  valor: z.union([z.string().max(80), z.boolean(), z.array(z.string().max(40)).max(2)]),
});
export type Condicao = z.infer<typeof condicaoSchema>;

const textoLongo = z.string().trim().min(1).max(1000);

/** A Meta limita o template com botões a 3, e o título do botão a 20 caracteres. */
const botaoSchema = z.discriminatedUnion("acao", [
  z.strictObject({ id: idCurto, titulo: z.string().trim().min(1).max(20), acao: z.literal("postback") }),
  z.strictObject({
    id: idCurto,
    titulo: z.string().trim().min(1).max(20),
    acao: z.literal("url"),
    // O botão abre fora do CRM: só endereço https. Também vale um modelo que COMEÇA em variável ({{campo.link}}): o
    // salvamento não tenta resolvê-la; quem garante o https é o envio (`urlDoBotao`), que omite o botão se não for.
    url: z.union([z.string().url().startsWith("https://").max(500), z.string().startsWith("{{").max(500)]),
  }),
]);
export type Botao = z.infer<typeof botaoSchema>;

/** Resposta rápida (`quick_replies` da Send API): chips soltos depois do texto; somem quando a pessoa clica ou escreve. Título até 20 caracteres. */
const respostaRapidaSchema = z.strictObject({ id: idCurto, titulo: z.string().trim().min(1).max(20) });
export type RespostaRapida = z.infer<typeof respostaRapidaSchema>;

const conteudoSchema = z
  .strictObject({
    tipo: z.literal("texto"),
    texto: textoLongo,
    botoes: z.array(botaoSchema).max(3).default([]),
    /** Até 13 (limite da Meta). Não se mistura com `botoes` no mesmo texto: a Meta não aceita o template de botões junto de `quick_replies`. */
    respostas_rapidas: z.array(respostaRapidaSchema).max(13).default([]),
  })
  // O template de botões da Meta aceita 640 caracteres de texto; sem botão o limite é o da própria DM.
  .refine((c) => c.botoes.length === 0 || c.texto.length <= 640, {
    message: "com botões o texto cabe em até 640 caracteres (limite da Meta)",
    path: ["texto"],
  })
  .refine((c) => c.botoes.length === 0 || c.respostas_rapidas.length === 0, {
    message: "botões e respostas rápidas não se misturam no mesmo texto (limite da Meta)",
    path: ["respostas_rapidas"],
  });
export type ConteudoDeMensagem = z.infer<typeof conteudoSchema>;

const ramoSchema = z.strictObject({
  id: idCurto,
  nome: z.string().trim().min(1).max(40),
  percentual: z.number().int().min(0).max(100),
});

const esperaSchema = z.discriminatedUnion("tipo", [
  /** Até 365 dias: o cron acorda a execução na hora. */
  z.strictObject({ tipo: z.literal("tempo"), segundos: z.number().int().min(1).max(365 * 24 * 3600) }),
  /** Até a pessoa responder ou clicar; vencido o prazo, sai por `tempo_esgotado`. `null` = sem prazo (não recomendado). */
  z.strictObject({ tipo: z.literal("resposta"), limite_segundos: z.number().int().min(1).max(365 * 24 * 3600).nullable() }),
  /** Até uma data e hora exatas (com fuso, ex.: 2026-12-24T09:30:00-03:00). Já passou = segue na hora. */
  z.strictObject({ tipo: z.literal("ate_data"), quando: z.string().datetime({ offset: true }) }),
  /** Até a próxima vez em que for esse horário (HH:MM, fuso de Brasília): hoje se ainda não passou, senão amanhã. */
  z.strictObject({ tipo: z.literal("ate_horario"), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use o formato HH:MM") }),
]);

const chaveDeCampo = z.string().trim().regex(/^[a-z0-9_]{1,60}$/i, "use só letras, números e _ (até 60)");
const etiquetaDaAcao = z.string().trim().min(1).max(40);
/** As ações de um passo de Ações: cada uma é uma coisa que se faz com o contato ou com o próprio fluxo. */
export const acaoSchema = z.discriminatedUnion("tipo", [
  z.strictObject({ tipo: z.literal("adicionar_etiqueta"), etiqueta: etiquetaDaAcao }),
  z.strictObject({ tipo: z.literal("remover_etiqueta"), etiqueta: etiquetaDaAcao }),
  z.strictObject({ tipo: z.literal("definir_campo"), campo: chaveDeCampo, valor: z.string().max(300) }),
  z.strictObject({ tipo: z.literal("limpar_campo"), campo: chaveDeCampo }),
  /** Uma variável DO FLUXO: vale até o fim da execução e se usa como {{var.nome}}. */
  z.strictObject({ tipo: z.literal("definir_variavel"), nome: chaveDeCampo, valor: z.string().max(300) }),
  /** Começa OUTRO fluxo para o mesmo contato (pelo gatilho "Execução manual" dele). Ao terminar aqui, este segue. */
  z.strictObject({ tipo: z.literal("iniciar_fluxo"), fluxo_id: z.string().uuid() }),
  /** Leva o negócio do contato para uma etapa do funil (criando-o se não há). Etapa de ganho ou perda fecha o negócio; a de perda pede o motivo. */
  /** Deixa uma nota na linha do tempo do negócio aberto do contato. */
  z.strictObject({ tipo: z.literal("comentario_negocio"), texto: z.string().trim().min(1).max(500) }),
  /** Avisa a equipe na Central de avisos (só o texto; quem recebe é a equipe da organização). */
  z.strictObject({ tipo: z.literal("notificar"), titulo: z.string().trim().min(1).max(80), mensagem: z.string().trim().max(400).default("") }),
  /** Passa o contato (carteira e conversas abertas com outra pessoa) para um atendente da equipe. */
  z.strictObject({ tipo: z.literal("atendente"), user_id: z.string().uuid() }),
  z.strictObject({ tipo: z.literal("negocio"), pipeline_id: z.string().uuid(), stage_id: z.string().uuid(), motivo_perda: z.string().trim().max(120).optional() }),
]);
export type Acao = z.infer<typeof acaoSchema>;

export const noSchema = z.discriminatedUnion("tipo", [
  z.strictObject({
    id: idCurto,
    tipo: z.literal("mensagem"),
    /**
     * `automatico` (o padrão de passo novo): se o fluxo nasceu de um comentário e a resposta privada dele ainda não foi
     * usada, sai como resposta privada; em qualquer outro caso, como DM na janela. `dentro_da_janela`: DM comum (até
     * 24 h da última mensagem da pessoa). `resposta_privada`: a única resposta por comentário. Os dois últimos são "forçado".
     */
    envio: z.enum(["automatico", "dentro_da_janela", "resposta_privada"]).default("dentro_da_janela"),
    conteudos: z.array(conteudoSchema).min(1).max(5),
    /**
     * Acompanhamento: a mensagem espera a pessoa clicar ou responder por `aguardar_segundos`. Vencido o prazo sem
     * nada, o fluxo sai pela porta `sem_engajamento`, que se liga a qualquer passo. Sem isto, uma mensagem sem
     * botão segue na hora e uma com botão fica esperando sem prazo.
     */
    acompanhamento: z.strictObject({ aguardar_segundos: z.number().int().min(60).max(30 * 24 * 3600) }).optional(),
    /**
     * Repetição: a pessoa ESCREVEU em vez de clicar (só vale com botão de resposta ou resposta rápida). Reenvia uma
     * das `mensagens` (sorteada) com as mesmas opções, até `vezes`; passado o limite, sai por `sem_engajamento`.
     * Com repetição, o texto livre nunca sai por `saida`: ou repete, ou desiste.
     */
    repetir: z
      .strictObject({ vezes: z.number().int().min(1).max(3), mensagens: z.array(z.string().trim().min(1).max(640)).min(1).max(5) })
      .optional(),
  }),
  z.strictObject({ id: idCurto, tipo: z.literal("responder_comentario"), textos: z.array(textoLongo.max(300)).min(1).max(10) }),
  z.strictObject({
    id: idCurto,
    tipo: z.literal("condicao"),
    condicoes: z.array(condicaoSchema).min(1).max(10),
    combinar: z.enum(["e", "ou"]).default("e"),
  }),
  z.strictObject({ id: idCurto, tipo: z.literal("esperar"), espera: esperaSchema }),
  z.strictObject({
    id: idCurto,
    tipo: z.literal("etiquetar"),
    etiqueta: z.string().trim().min(1).max(40),
    acao: z.enum(["adicionar", "remover"]).default("adicionar"),
  }),
  /**
   * A PASSAGEM ao agente de IA: o fluxo termina aqui e, dali em diante, quem responde é o agente já publicado para
   * o canal. É um fim (sem saída). NÃO religa a IA numa conversa que uma pessoa assumiu: o silêncio da conversa
   * continua valendo, porque é decisão de quem atende.
   */
  z.strictObject({ id: idCurto, tipo: z.literal("agente_ia") }),
  /** VÁRIAS ações num passo só (etiquetas, campos, variáveis), na ordem; falhou uma, sai por "Se der erro". */
  z.strictObject({ id: idCurto, tipo: z.literal("acoes"), lista: z.array(acaoSchema).min(1).max(20) }),
  z.strictObject({
    id: idCurto,
    tipo: z.literal("definir_campo"),
    /** A chave do campo personalizado do contato. */
    campo: z.string().trim().regex(/^[a-z0-9_]{1,60}$/i, "use só letras, números e _ (até 60)"),
    /** O valor, com variáveis ({{nome}}, {{n3.campo}}). */
    valor: z.string().max(300),
  }),
  z.strictObject({
    id: idCurto,
    tipo: z.literal("http"),
    metodo: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("POST"),
    url: z
      .string()
      .trim()
      .max(500)
      .regex(/^https?:\/\/\S+$/i, "a URL precisa começar com http:// ou https://"),
    /** O corpo (JSON), com variáveis. Vazio = sem corpo. */
    corpo: z.string().max(4000).default(""),
    cabecalhos: z
      .array(z.strictObject({ nome: z.string().trim().regex(/^[A-Za-z0-9-]{1,40}$/, "nome de cabeçalho inválido"), valor: z.string().max(500) }))
      .max(5)
      .default([]),
  }),
  z.strictObject({
    id: idCurto,
    tipo: z.literal("randomizador"),
    ramos: z
      .array(ramoSchema)
      .min(2)
      .max(30)
      .refine((r) => r.reduce((s, x) => s + x.percentual, 0) === 100, "os percentuais dos ramos precisam somar 100"),
  }),
]);
export type NoDoFluxo = z.infer<typeof noSchema>;
export type TipoDeNo = NoDoFluxo["tipo"];
export type Gatilho = z.infer<typeof gatilhoSchema>;

/** `para: null` = o fluxo termina por aqui. */
export const ligacaoSchema = z.strictObject({
  de: idCurto,
  porta: z.string().min(1).max(60),
  para: idCurto.nullable(),
});
export type Ligacao = z.infer<typeof ligacaoSchema>;

export const fluxoSchema = z.strictObject({
  versao: z.literal(VERSAO_DO_FORMATO).default(VERSAO_DO_FORMATO),
  nome: z.string().trim().min(1).max(80),
  gatilhos: z.array(gatilhoSchema).min(1).max(10),
  nos: z.array(noSchema).max(200).default([]),
  ligacoes: z.array(ligacaoSchema).max(600).default([]),
  /** Onde cada nó e gatilho aparece no canvas. Só apresentação: o motor ignora. */
  layout: z.record(z.string(), z.strictObject({ x: z.number(), y: z.number() })).optional(),
});
export type Fluxo = z.infer<typeof fluxoSchema>;

/**
 * Para onde um gatilho leva. Vários gatilhos vivem no MESMO node do canvas e seguem o mesmo caminho: o gatilho
 * sem ligação própria herda o destino do primeiro que tem. A ligação própria vale sobre a herdada, e é o que
 * mantém funcionando os fluxos antigos, que tinham um caminho por gatilho.
 */
export function destinoDoGatilho(f: Pick<Fluxo, "gatilhos" | "ligacoes">, id: string): string | null {
  const proprio = f.ligacoes.find((l) => l.de === id && l.porta === "saida")?.para;
  if (proprio) return proprio;
  for (const g of f.gatilhos) {
    const d = f.ligacoes.find((l) => l.de === g.id && l.porta === "saida")?.para;
    if (d) return d;
  }
  return null;
}

/** A mensagem oferece escolhas (botão de resposta ou resposta rápida): é o que torna a repetição possível. */
export function mensagemTemEscolhas(n: Extract<NoDoFluxo, { tipo: "mensagem" }>): boolean {
  return n.conteudos.some((c) => c.respostas_rapidas.length > 0 || c.botoes.some((b) => b.acao === "postback"));
}

/** As portas de saída que o nó tem (o gatilho só tem `saida`). Fonte única: o canvas, a validação e o executor leem daqui. */
export function portasDoNo(no: NoDoFluxo | Gatilho): string[] {
  if (!("tipo" in no) || (TIPOS_DE_GATILHO as readonly string[]).includes(no.tipo)) return ["saida"];
  const n = no as NoDoFluxo;
  switch (n.tipo) {
    case "mensagem":
      return [
        // Com repetição o texto livre repete ou desiste: não há "Se responder com texto".
        ...(n.repetir && mensagemTemEscolhas(n) ? [] : ["saida"]),
        "erro",
        ...(n.acompanhamento || n.repetir ? ["sem_engajamento"] : []),
        ...n.conteudos.flatMap((c) => c.botoes.filter((b) => b.acao === "postback").map((b) => `botao:${b.id}`)),
        ...n.conteudos.flatMap((c) => c.respostas_rapidas.map((r) => `rapida:${r.id}`)),
      ];
    case "responder_comentario":
    case "etiquetar":
    case "definir_campo":
    case "acoes":
    case "http":
      return ["saida", "erro"];
    case "agente_ia":
      return [];
    case "condicao":
      return ["sim", "nao"];
    case "esperar":
      return n.espera.tipo === "resposta" ? ["saida", "tempo_esgotado"] : ["saida"];
    case "randomizador":
      return n.ramos.map((r) => `ramo:${r.id}`);
  }
}

/** Valida um JSON importado. Devolve o fluxo, ou os problemas em frases para a tela mostrar. */
export function lerFluxo(bruto: unknown): { ok: true; fluxo: Fluxo } | { ok: false; problemas: string[] } {
  const r = fluxoSchema.safeParse(bruto);
  if (r.success) return { ok: true, fluxo: r.data };
  return { ok: false, problemas: r.error.issues.map((i) => `${i.path.join(".") || "fluxo"}: ${i.message}`).slice(0, 10) };
}
