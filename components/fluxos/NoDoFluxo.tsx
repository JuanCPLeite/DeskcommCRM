"use client";
/**
 * O cartão de um gatilho ou passo no canvas: cabeçalho colorido, o que ele faz em uma ou duas linhas (a
 * mensagem aparece como aparece no celular, não como um ícone com nome) e, embaixo, uma linha por SAÍDA. Saída
 * sem ligação mostra o + que abre a escolha do próximo passo; a saída de erro vem em vermelho, discreta.
 */
import { Handle, NodeToolbar, Position, type NodeProps } from "@xyflow/react";
import { useContext } from "react";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { GATILHOS_SEM_TEXTO, portasDoNo, TIPOS_DE_GATILHO, type Gatilho, type NoDoFluxo } from "@/lib/fluxos/schema";
import { rotuloDaPorta } from "@/lib/fluxos/ui/editar";
import type { NoDoCanvas } from "@/lib/fluxos/ui/grafo-para-canvas";
import { Plus, Trash, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { TODOS_OS_GATILHOS } from "@/lib/fluxos/relatorio";

import { canaisDoPassoNoFluxo, gatilhoELivre } from "@/lib/fluxos/canais";

import { ContextoDoCanvasCtx, type AbaDoLog } from "./contexto";
import { IconeDoCanal, IconesDosCanais } from "./IconeDoCanal";
import { EscolhaDoPasso } from "./EscolhaDoPasso";
import { GATILHO_VISUAL, ROTULO_DA_ORIGEM, ROTULO_DO_GATILHO, VISUAL } from "./visual";

function unidadeDeTempo(segundos: number): string {
  for (const [s, singular, plural] of [[86400, "dia", "dias"], [3600, "hora", "horas"], [60, "minuto", "minutos"]] as const) {
    if (segundos % s === 0) return `${segundos / s} ${segundos / s === 1 ? singular : plural}`;
  }
  return `${segundos} s`;
}

function IconeDoGatilho({ tipo }: { tipo: Gatilho["tipo"] }) {
  const I = GATILHO_VISUAL[tipo].Icone;
  return <I size={14} aria-hidden />;
}

/**
 * Uma linha do cartão com a SAÍDA própria: o + (quando ainda não leva a nada) e a bolinha ficam na borda do cartão,
 * na altura da linha. É o botão de resposta (`botao:<id>`) ou a resposta rápida (`rapida:<id>`).
 *
 * ⚠️ Mexeu aqui? Confira em ABA NOVA do Chrome (aba congelada continua congelada): em 29/11 um `Handle` dentro do
 * conteúdo do cartão foi apontado como causa de congelamento. O Handle fica direto na linha, nunca dentro de popover.
 */
function LinhaComSaida({ id, porta, titulo, chip, testid }: { id: string; porta: string; titulo: string; chip?: boolean; testid: string }) {
  const t = useT();
  const ctx = useContext(ContextoDoCanvasCtx);
  const ligada = !!ctx?.ligacoes.some((l) => l.de === id && l.porta === porta && l.para !== null);
  return (
    <div className="relative -mx-3 px-3" data-testid={testid}>
      <div
        className={cn(
          "border px-2 py-1 text-center text-xs font-medium text-accent",
          chip ? "rounded-full" : "rounded-md",
          !ligada ? "border-dashed border-warning-fg/60" : "border-border",
        )}
      >
        {titulo}
      </div>
      {ctx && (
        <>
          {!ligada && (
            <span className="absolute right-4 top-1/2 -translate-y-1/2">
              <EscolhaDoPasso canais={ctx.canaisDoFluxo} onEscolher={(tipo) => ctx.adicionar(id, porta, tipo)}>
                <button
                  type="button"
                  aria-label={`${t("Adicionar passo depois de")} ${titulo}`}
                  className="nodrag flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-current bg-surface text-accent hover:bg-surface-elevated"
                >
                  <Plus size={11} weight="bold" aria-hidden />
                </button>
              </EscolhaDoPasso>
            </span>
          )}
          <Handle type="source" position={Position.Right} id={porta} className="!h-3 !w-3 !border-2 !border-surface !bg-accent" />
        </>
      )}
    </div>
  );
}

/**
 * Os botões e as respostas rápidas da mensagem. O botão de resposta (`postback`) e cada resposta rápida levam a
 * PRÓPRIA saída; o botão de link (`url`) não tem: a pessoa sai do chat.
 */
function BotoesDaMensagem({ id, n }: { id: string; n: Extract<NoDoFluxo, { tipo: "mensagem" }> }) {
  return (
    <>
      {n.conteudos.flatMap((c) => c.botoes).map((b) =>
        b.acao === "postback" ? (
          <LinhaComSaida key={b.id} id={id} porta={`botao:${b.id}`} titulo={b.titulo} testid={`botao-${b.id}`} />
        ) : (
          <div key={b.id} className="rounded-md border border-border px-2 py-1 text-center text-xs font-medium text-accent" data-testid={`botao-${b.id}`}>
            ↗ {b.titulo}
          </div>
        ),
      )}
      {n.conteudos.flatMap((c) => c.respostas_rapidas).map((r) => (
        <LinhaComSaida key={r.id} id={id} porta={`rapida:${r.id}`} titulo={r.titulo} chip testid={`rapida-${r.id}`} />
      ))}
    </>
  );
}

function Resumo({ id, no, contas, gatilhos }: { id: string; no: Gatilho | NoDoFluxo; contas: Record<string, string>; gatilhos: Gatilho[] }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const ctxDoCanvas = useContext(ContextoDoCanvasCtx);
  if ((TIPOS_DE_GATILHO as readonly string[]).includes(no.tipo)) {
    return (
      <div className="space-y-2">
        {gatilhos.map((g, i) => (
          <div key={g.id} className={cn("space-y-1", i > 0 && "border-t border-border pt-2")}>
            <div className="flex items-center gap-2" title={t(ROTULO_DO_GATILHO[g.tipo] ?? g.tipo)}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                <IconeDoGatilho tipo={g.tipo} />
              </span>
              <p className="font-medium">{t(GATILHO_VISUAL[g.tipo].titulo)}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              {GATILHOS_SEM_TEXTO.includes(g.tipo) ? g.tipo === "etiqueta_adicionada" ? `${t("quando ganha a etiqueta")}: ${g.etiqueta || t("qualquer")}` : g.tipo === "contato_criado" ? t("quando o contato é criado") : g.tipo === "campo_alterado" ? `${t("quando muda o campo")}: ${g.campo || t("qualquer")}` : t(g.tipo === "webhook" ? "quando a URL é chamada" : "quando você executa") : g.modo === "qualquer" ? t("com qualquer texto") : `${g.modo === "exata" ? t("exatamente") : t("com a palavra")}: ${g.palavras.join(", ") || "—"}`}
            </p>
            {(g.tipo === "comentario" || g.tipo === "live") && g.resposta_publica.length > 0 && (
              <p className="rounded-md bg-info-bg px-2 py-1 text-xs text-info-fg">{t("Responde o comentário em público")}</p>
            )}
            {!gatilhoELivre(g) && (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {g.conta && ctxDoCanvas?.canalDaConta[g.conta] ? <IconeDoCanal canal={ctxDoCanvas.canalDaConta[g.conta]!} size={13} /> : !g.conta ? <IconesDosCanais canais={ctxDoCanvas?.canaisDoFluxo ?? []} size={13} /> : null}
              <span>{g.conta ? `@${contas[g.conta] ?? g.conta}` : t("Todas as contas")}</span>
            </p>
            )}
            {gatilhos.length > 1 && (
              <div className="-mx-3 pt-1">
                <FaixaDeNumeros no={g.id} />
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }
  const n = no as NoDoFluxo;
  switch (n.tipo) {
    case "mensagem":
      return (
        <div className="space-y-1">
          {n.conteudos.slice(0, 2).map((c, i) => (
            <div key={i} className="line-clamp-3 whitespace-pre-wrap break-words rounded-lg bg-surface-elevated px-2 py-1.5 text-[13px]">
              {c.texto}
            </div>
          ))}
          <BotoesDaMensagem id={id} n={n} />
          <p className="text-[11px] text-muted-foreground">{n.envio === "automatico" ? t("Automático: resposta privada ou DM") : n.envio === "resposta_privada" ? t("Resposta privada ao comentário") : t("Dentro da janela de 24 horas")}</p>
          {n.acompanhamento && <p className="text-[11px] text-info-fg">{`${t("Acompanha em")} ${unidadeDeTempo(n.acompanhamento.aguardar_segundos)}`}</p>}
          {n.repetir && <p className="text-[11px] text-info-fg">{`${t("Repete até")} ${n.repetir.vezes}×`}</p>}
        </div>
      );
    case "responder_comentario":
      return <p className="line-clamp-3 whitespace-pre-wrap break-words">{n.textos[0]}</p>;
    case "condicao": {
      const c = n.condicoes[0]!;
      const valor = Array.isArray(c.valor) ? c.valor.join(" a ") : c.campo === "origem" ? (ROTULO_DA_ORIGEM[String(c.valor)] ?? String(c.valor)) : String(c.valor);
      return (
        <p>
          {c.campo.replace("_", " ")} {c.op === "igual" ? "=" : c.op === "diferente" ? "≠" : c.op} {valor}
          {n.condicoes.length > 1 ? ` ${t("e mais")} ${n.condicoes.length - 1}` : ""}
        </p>
      );
    }
    case "esperar": {
      const e = n.espera;
      const texto =
        e.tipo === "tempo"
          ? `${t("Esperar")} ${unidadeDeTempo(e.segundos)}`
          : e.tipo === "ate_data"
            ? `${t("Esperar até")} ${new Date(e.quando).toLocaleString(tag, { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}`
            : e.tipo === "ate_horario"
              ? `${t("Esperar até as")} ${e.hora}`
              : e.limite_segundos === null
                ? t("Esperar a resposta, sem prazo")
                : `${t("Esperar a resposta por até")} ${unidadeDeTempo(e.limite_segundos)}`;
      return <p>{texto}</p>;
    }
    case "acoes":
      return (
        <ul className="space-y-0.5 text-xs">
          {n.lista.slice(0, 6).map((a, i) => (
            <li key={i} className="truncate">
              {a.tipo === "adicionar_etiqueta" ? `+ ${t("etiqueta")} ${a.etiqueta}` : a.tipo === "remover_etiqueta" ? `− ${t("etiqueta")} ${a.etiqueta}` : a.tipo === "definir_campo" ? `${a.campo} = ${a.valor || "—"}` : a.tipo === "limpar_campo" ? `${t("limpar")} ${a.campo}` : a.tipo === "iniciar_fluxo" ? t("iniciar outro fluxo") : a.tipo === "negocio" ? t("mexer no negócio") : a.tipo === "atendente" ? t("passar a um atendente") : a.tipo === "notificar" ? t("avisar a equipe") : a.tipo === "comentario_negocio" ? t("comentar no negócio") : `var.${a.nome} = ${a.valor || "—"}`}
            </li>
          ))}
          {n.lista.length > 6 && <li className="text-muted-foreground">+{n.lista.length - 6}</li>}
        </ul>
      );
    case "etiquetar":
      return <p>{n.acao === "remover" ? t("Tirar a etiqueta") : t("Colocar a etiqueta")}: <strong>{n.etiqueta}</strong></p>;
    case "agente_ia":
      return <p>{t("O fluxo termina aqui e o agente de IA atende a conversa.")}</p>;
    case "definir_campo":
      return (
        <p className="break-words">
          <strong>{n.campo}</strong> = {n.valor || "—"}
        </p>
      );
    case "http":
      return (
        <p className="break-all">
          <strong>{n.metodo}</strong> {n.url}
        </p>
      );
    case "randomizador":
      return <p>{n.ramos.map((r) => `${r.nome} ${r.percentual}%`).join(" · ")}</p>;
  }
}

/**
 * Os quatro números de um gatilho ou node — quem entrou, quem passou (com a eficácia), quem está parado ali e quem
 * falhou —, cada um clicável: abre o relatório de pessoas por trás dele. Aparece mesmo com zeros: zero é um dado.
 * `*` é o total de todos os gatilhos juntos.
 */
function FaixaDeNumeros({ no }: { no: string }) {
  const t = useT();
  const ctx = useContext(ContextoDoCanvasCtx);
  if (!ctx) return null;
  const c = ctx.contadores[no];
  const entraram = c?.entraram ?? 0;
  const passaram = c?.passaram ?? 0;
  const esperando = c?.esperando ?? 0;
  const falhas = c?.falhas ?? 0;
  const celulas: { aba: AbaDoLog; rotulo: string; n: number; extra?: string; classe?: string }[] = [
    { aba: "entraram", rotulo: t("Entraram"), n: entraram },
    { aba: "sucessos", rotulo: t("Sucessos"), n: passaram, extra: entraram > 0 ? `${Math.round((passaram / entraram) * 100)}%` : undefined },
    { aba: "esperando", rotulo: t("Esperando"), n: esperando, classe: esperando > 0 ? "text-info-fg" : "" },
    { aba: "erros", rotulo: t("Erros"), n: falhas, classe: falhas > 0 ? "text-error-fg" : "" },
  ];
  return (
    <div className="grid grid-cols-4 divide-x divide-border border-y border-border text-center" data-testid={`contador-${no}`}>
      {celulas.map((x) => (
        <button
          key={x.aba}
          type="button"
          onClick={(e) => {
            // Sem isto o clique sobe ao node, que abriria o painel de edição por cima do relatório.
            e.stopPropagation();
            ctx.verLog(no, x.aba);
          }}
          className={cn("nodrag px-1 py-1 hover:bg-surface-elevated", x.classe)}
          aria-label={`${x.rotulo}: ${x.n}`}
        >
          <span className="block text-sm font-semibold leading-tight">{x.n}</span>
          <span className="block text-[10px] leading-tight text-muted-foreground">{x.extra ? `${x.rotulo} · ${x.extra}` : x.rotulo}</span>
        </button>
      ))}
    </div>
  );
}

export function NoDoFluxo({ id, data, selected }: NodeProps<NoDoCanvas>) {
  const t = useT();
  const ctx = useContext(ContextoDoCanvasCtx);
  if (!ctx) return null;
  const v = VISUAL[data.tipoDoNo];
  const ehGatilho = data.tipoDoNo === "gatilho";
  // Os botões de resposta têm a própria saída NA LINHA do botão (BotoesDaMensagem); o rodapé lista só as saídas do passo.
  const portas = portasDoNo(data.ref).filter((p) => !p.startsWith("botao:") && !p.startsWith("rapida:"));
  const avisos = ctx.avisos[id] ?? [];
  // O canal aparece no gatilho e nos passos que dependem da rede (mensagem, resposta pública): só quando se sabe qual é.
  const ehPassoDeCanal = !ehGatilho && ((data.ref as NoDoFluxo).tipo === "mensagem" || (data.ref as NoDoFluxo).tipo === "responder_comentario");
  const canaisDoNo = ctx.canaisDoFluxo.length === 0 ? [] : ehGatilho ? ctx.canaisDoFluxo : ehPassoDeCanal ? canaisDoPassoNoFluxo(data.ref as NoDoFluxo, ctx.canaisDoFluxo) : [];

  return (
    <div
      className={cn("w-[300px] rounded-xl border bg-surface shadow-sm", selected ? "border-accent ring-2 ring-accent/30" : "border-border")}
      data-testid={`no-${id}`}
      data-tipo={data.tipoDoNo}
    >
      {!ehGatilho && (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={8} className="nodrag nopan">
          <button
            type="button"
            title={t("Excluir passo")}
            aria-label={t("Excluir passo")}
            data-testid={`excluir-no-${id}`}
            onClick={() => ctx.remover(id)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-popover text-error-fg shadow-md hover:bg-error-bg"
          >
            <Trash size={16} aria-hidden />
          </button>
          <button
            type="button"
            title={t("Duplicar passo")}
            aria-label={t("Duplicar passo")}
            data-testid={`duplicar-no-${id}`}
            onClick={() => ctx.duplicar(id)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-popover text-base shadow-md hover:bg-surface-hover"
          >
            <span aria-hidden>📑</span>
          </button>
        </NodeToolbar>
      )}
      {!ehGatilho && <Handle type="target" position={Position.Left} id="entrada" className="!h-3 !w-3 !border-2 !border-surface !bg-text-muted" />}
      <header className={cn("flex items-center gap-2 rounded-t-xl px-3 py-2 text-sm font-medium", v.chip)}>
        <v.Icone size={16} aria-hidden />
        <span className="truncate">{t(v.rotulo)}</span>
        <span className="ml-auto">
          <IconesDosCanais canais={canaisDoNo} size={15} />
        </span>
      </header>
      <FaixaDeNumeros no={ehGatilho ? TODOS_OS_GATILHOS : id} />
      <div className="px-3 py-2 text-sm">
        <Resumo id={id} no={data.ref} contas={ctx.contas} gatilhos={ctx.gatilhos} />
      </div>
      {avisos.length > 0 && (
        <div className="mx-3 mb-2 flex gap-1.5 rounded-md bg-warning-bg px-2 py-1.5 text-xs text-warning-fg" role="status">
          <Warning size={14} className="mt-0.5 shrink-0" aria-hidden />
          <span>{avisos.map((a) => t(a)).join(" ")}</span>
        </div>
      )}
      <ul className={cn("border-border", portas.length > 0 && "border-t")}>
        {portas.map((porta) => {
          const ligada = ctx.ligacoes.some((l) => l.de === id && l.porta === porta && l.para !== null);
          const rotulo = t(rotuloDaPorta(data.ref, porta));
          const ehErro = porta === "erro";
          return (
            <li key={porta} className={cn("relative flex items-center justify-end gap-2 px-3 py-1.5 text-xs", ehErro ? "text-error-fg" : "text-muted-foreground")}>
              <span className="truncate">{rotulo}</span>
              {!ligada && (
                <EscolhaDoPasso canais={ctx.canaisDoFluxo} onEscolher={(tipo) => ctx.adicionar(id, porta, tipo)}>
                  <button
                    type="button"
                    aria-label={`${t("Adicionar passo depois de")} ${rotulo}`}
                    className="nodrag flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-current hover:bg-surface-elevated"
                  >
                    <Plus size={11} weight="bold" aria-hidden />
                  </button>
                </EscolhaDoPasso>
              )}
              <Handle type="source" position={Position.Right} id={porta} className={cn("!h-3 !w-3 !border-2 !border-surface", ehErro ? "!bg-error-fg" : "!bg-accent")} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
