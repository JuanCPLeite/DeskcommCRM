"use client";
/**
 * A FICHA de quem passou pelo fluxo: abre ao clicar numa pessoa do relatório e mostra TUDO — os campos do
 * contato (inclusive os personalizados e as etiquetas) e cada passagem dele por este fluxo, com o caminho,
 * o motivo da falha e as variáveis que o fluxo usou. Seções à esquerda, conteúdo à direita.
 */
import Link from "next/link";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useCancelarExecucao, useFichaDaPessoa, useReiniciarExecucao, type FichaDaPessoa as Ficha } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

type Secao = "contato" | "campos" | "execucoes";

const ROTULO_DO_ESTADO: Record<string, string> = {
  rodando: "Rodando",
  esperando: "Esperando",
  concluida: "Concluída",
  falhou: "Falhou",
  cancelada: "Cancelada",
};

/** Como cada campo do contato se chama para quem lê — nunca o nome da coluna. */
const NOME_DO_CAMPO: [string, string][] = [
  ["name", "Nome"],
  ["display_name", "Usuário"],
  ["address_book_name", "Nome na agenda"],
  ["email", "E-mail"],
  ["phone_number", "Telefone"],
  ["birthdate", "Nascimento"],
  ["contact_type", "Tipo"],
  ["source", "Origem"],
  ["is_blocked", "Bloqueado"],
  ["ai_opt_out", "Sem atendimento da IA"],
  ["zip_code", "CEP"],
  ["street", "Rua"],
  ["number", "Número"],
  ["complement", "Complemento"],
  ["district", "Bairro"],
  ["city", "Cidade"],
  ["state", "Estado"],
  ["created_at", "Criado em"],
  ["updated_at", "Atualizado em"],
  ["last_activity_at", "Última atividade"],
  ["first_service_at", "Primeiro atendimento"],
];

const CAMPOS_DE_DATA = new Set(["created_at", "updated_at", "last_activity_at", "first_service_at"]);

function texto(v: unknown, t: (s: string) => string): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? t("Sim") : t("Não");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-3 border-b border-border py-2 text-sm last:border-0">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 break-words">{valor}</dd>
    </div>
  );
}

/** O objeto como árvore simples, chave por chave: o que o fluxo guardou da pessoa, sem esconder nada. */
function Arvore({ dados }: { dados: Record<string, unknown> }) {
  const t = useT();
  const entradas = Object.entries(dados);
  if (entradas.length === 0) return <p className="text-sm text-muted-foreground">{t("Nada guardado.")}</p>;
  return (
    <dl>
      {entradas.map(([k, v]) => (
        <Linha key={k} rotulo={k} valor={texto(v, t)} />
      ))}
    </dl>
  );
}

function Execucoes({ id, ficha, nomesDosNos, onFechar }: { id: string; ficha: Ficha; nomesDosNos: Record<string, string>; onFechar(): void }) {
  const t = useT();
  const reiniciar = useReiniciarExecucao(id);
  const cancelar = useCancelarExecucao(id);
  if (ficha.execucoes.length === 0) return <p className="text-sm text-muted-foreground">{t("Esta pessoa ainda não passou por este fluxo.")}</p>;
  return (
    <ul className="space-y-3">
      {ficha.execucoes.map((e) => (
        <li key={e.id} className="rounded-md border border-border p-3 text-sm" data-testid="passagem-da-pessoa">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{e.iniciada_em ? new Date(e.iniciada_em).toLocaleString() : ""}</span>
            <Badge variant={e.estado === "falhou" ? "error" : e.estado === "concluida" ? "success" : e.estado === "esperando" ? "info" : "neutral"}>
              {t(ROTULO_DO_ESTADO[e.estado] ?? e.estado)}
            </Badge>
          </div>
          {e.motivo && <p className="mt-1 break-words text-xs text-error-fg">{e.motivo}</p>}
          <p className="mt-3 text-xs font-medium text-muted-foreground">{t("Por onde foi")}</p>
          <ol className="mt-1 space-y-1">
            {e.historico.length === 0 && <li className="text-xs text-muted-foreground">{t("Ainda sem passos.")}</li>}
            {e.historico.map((p, i) => (
              <li key={i} className="flex items-start gap-2 text-xs">
                <span className={p.estado === "falhou" ? "text-error-fg" : p.estado === "esperando" ? "text-info-fg" : "text-success-fg"}>{p.estado === "falhou" ? "✕" : p.estado === "esperando" ? "…" : "✓"}</span>
                <span className="min-w-0">
                  <span className="font-medium">{nomesDosNos[p.no] ?? p.no}</span>
                  {p.detalhe && <span className="block break-words text-muted-foreground">{p.detalhe}</span>}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs font-medium text-muted-foreground">{t("Variáveis do fluxo")}</p>
          <div className="mt-1">
            <Arvore dados={e.variaveis} />
          </div>
          <p className="mt-3 break-all text-[11px] text-muted-foreground">{t("Execução")}: {e.id}</p>
          {(e.estado === "esperando" || e.estado === "rodando") && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => {
                cancelar.mutate(e.id);
                onFechar();
              }}
              disabled={cancelar.isPending}
            >
              {t("Cancelar esta execução")}
            </Button>
          )}
          {e.estado === "falhou" && (
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={() => {
                reiniciar.mutate(e.id);
                onFechar();
              }}
              disabled={reiniciar.isPending}
            >
              {t("Tentar de novo")}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function FichaDaPessoa({ fluxoId, contactId, nome, nomesDosNos, onFechar }: { fluxoId: string; contactId: string | null; nome: string; nomesDosNos: Record<string, string>; onFechar(): void }) {
  const t = useT();
  const q = useFichaDaPessoa(fluxoId, contactId);
  const [secao, setSecao] = useState<Secao>("contato");
  const contato = q.data?.contato;

  const campos = useMemo(
    () =>
      contato
        ? NOME_DO_CAMPO.map(([k, rotulo]) => ({ k, rotulo, valor: CAMPOS_DE_DATA.has(k) && contato[k] ? new Date(String(contato[k])).toLocaleString() : texto(contato[k], t) }))
        : [],
    [contato, t],
  );
  const etiquetas = Array.isArray(contato?.tags) ? (contato.tags as string[]) : [];
  const personalizados = (contato?.custom_fields as Record<string, unknown> | null | undefined) ?? {};
  const secoes: { id: Secao; rotulo: string; n?: number }[] = [
    { id: "contato", rotulo: t("Contato") },
    { id: "campos", rotulo: t("Campos personalizados"), n: Object.keys(personalizados).length },
    { id: "execucoes", rotulo: t("Neste fluxo"), n: q.data?.execucoes.length },
  ];

  return (
    <Dialog open={contactId !== null} onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="max-w-3xl" data-testid="ficha-da-pessoa">
        <DialogHeader>
          <DialogTitle>{nome}</DialogTitle>
          <DialogDescription>{t("Tudo o que o CRM sabe desta pessoa e o que o fluxo fez com ela.")}</DialogDescription>
        </DialogHeader>
        {q.isLoading || !q.data ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="grid min-h-[24rem] grid-cols-[11rem_1fr] gap-4">
            <nav className="space-y-1" aria-label={t("Seções")}>
              {secoes.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSecao(s.id)}
                  aria-current={secao === s.id}
                  className={cn("flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm", secao === s.id ? "bg-surface-elevated font-medium" : "text-muted-foreground hover:bg-surface-elevated")}
                >
                  <span>{s.rotulo}</span>
                  {s.n !== undefined && <span className="text-xs">{s.n}</span>}
                </button>
              ))}
              {contactId && (
                <Button variant="outline" size="sm" className="mt-3 w-full" asChild>
                  <Link href={`/app/contacts/${contactId}`}>{t("Abrir o contato")}</Link>
                </Button>
              )}
            </nav>
            <div className="max-h-[60vh] overflow-y-auto pr-1">
              {secao === "contato" && (
                <>
                  <dl>
                    {campos.map((c) => (
                      <Linha key={c.k} rotulo={t(c.rotulo)} valor={c.valor} />
                    ))}
                  </dl>
                  <p className="mt-4 text-xs font-medium text-muted-foreground">{t("Etiquetas")}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {etiquetas.length === 0 ? <span className="text-sm text-muted-foreground">—</span> : etiquetas.map((e) => <Badge key={e} variant="neutral">{e}</Badge>)}
                  </div>
                </>
              )}
              {secao === "campos" && <Arvore dados={personalizados} />}
              {secao === "execucoes" && <Execucoes id={fluxoId} ficha={q.data} nomesDosNos={nomesDosNos} onFechar={onFechar} />}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
