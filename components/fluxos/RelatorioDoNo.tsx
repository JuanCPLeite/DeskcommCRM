"use client";
/**
 * O RELATÓRIO de um gatilho ou node: abre ao clicar num dos números do canvas. Mostra QUEM são as pessoas por trás
 * do número (a mesma conta, feita no servidor), com busca por nome ou @; clicar numa pessoa abre a ficha completa.
 */
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePessoasDoNo, type ContadorDoNo } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import type { AbaDoLog } from "./contexto";
import { FichaDaPessoa } from "./FichaDaPessoa";

const ROTULO_DO_ESTADO: Record<string, string> = {
  rodando: "Rodando",
  esperando: "Esperando",
  concluida: "Concluída",
  falhou: "Falhou",
  cancelada: "Cancelada",
};

export function numeroDaAba(c: ContadorDoNo | undefined, aba: AbaDoLog): number {
  if (!c) return 0;
  return aba === "entraram" ? c.entraram : aba === "sucessos" ? c.passaram : aba === "esperando" ? c.esperando : c.falhas;
}

export function RelatorioDoNo({
  fluxoId,
  no,
  titulo,
  aba,
  onAba,
  contador,
  nomesDosNos,
  truncado,
  onVerTodas,
}: {
  fluxoId: string;
  no: string;
  titulo: string;
  aba: AbaDoLog;
  onAba(a: AbaDoLog): void;
  contador: ContadorDoNo | undefined;
  nomesDosNos: Record<string, string>;
  truncado: boolean;
  onVerTodas(): void;
}) {
  const t = useT();
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [aberta, setAberta] = useState<{ id: string; nome: string } | null>(null);
  useEffect(() => {
    const h = setTimeout(() => setTermo(busca), 300);
    return () => clearTimeout(h);
  }, [busca]);
  const q = usePessoasDoNo(fluxoId, no, aba, termo);
  const ABAS: { id: AbaDoLog; rotulo: string }[] = [
    { id: "entraram", rotulo: t("Entraram") },
    { id: "sucessos", rotulo: t("Sucessos") },
    { id: "esperando", rotulo: t("Esperando") },
    { id: "erros", rotulo: t("Erros") },
  ];
  const pessoas = q.data?.pessoas ?? [];

  return (
    <div className="flex h-full flex-col border-l border-border bg-surface" data-testid="relatorio-do-no">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="min-w-0 truncate text-sm font-semibold">
          {t("Quem passou por")}: {titulo}
        </p>
        <Button size="sm" variant="ghost" onClick={onVerTodas}>
          {t("Ver execuções")}
        </Button>
      </div>
      <div className="flex border-b border-border text-sm" role="tablist">
        {ABAS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => onAba(a.id)}
            className={cn("flex-1 px-1 py-2", aba === a.id ? "border-b-2 border-accent font-medium text-accent" : "text-muted-foreground hover:text-foreground")}
          >
            {a.rotulo}
            <span className="ml-1 text-xs">{numeroDaAba(contador, a.id)}</span>
          </button>
        ))}
      </div>
      <div className="border-b border-border p-3">
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("Buscar por nome ou @")} aria-label={t("Buscar por nome ou @")} />
      </div>
      {truncado && <p className="border-b border-border bg-warning-bg px-4 py-2 text-xs text-warning-fg">{t("Há mais execuções do que o relatório lê: os números são o mínimo.")}</p>}
      <ul className="flex-1 space-y-1 overflow-y-auto p-2" data-testid="pessoas-do-relatorio">
        {q.isLoading && <Skeleton className="h-16 w-full" />}
        {!q.isLoading && pessoas.length === 0 && <li className="p-2 text-sm text-muted-foreground">{t("Ninguém aqui ainda.")}</li>}
        {pessoas.map((p) => {
          const nome = p.nome || (p.usuario ? `@${p.usuario}` : t("Contato"));
          return (
            <li key={p.contact_id}>
              <button
                type="button"
                onClick={() => setAberta({ id: p.contact_id, nome })}
                className="flex w-full items-center justify-between gap-2 rounded-md p-2 text-left text-sm hover:bg-surface-elevated"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{nome}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.usuario && p.nome ? `@${p.usuario} · ` : ""}
                    {p.ultima_em ? new Date(p.ultima_em).toLocaleString() : ""}
                    {p.vezes > 1 ? ` · ${p.vezes}×` : ""}
                  </span>
                </span>
                <Badge variant={p.estado === "falhou" ? "error" : p.estado === "concluida" ? "success" : p.estado === "esperando" ? "info" : "neutral"}>{t(ROTULO_DO_ESTADO[p.estado] ?? p.estado)}</Badge>
              </button>
            </li>
          );
        })}
      </ul>
      {q.data && q.data.total > pessoas.length && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {t("Mostrando")} {pessoas.length} {t("de")} {q.data.total}. {t("Use a busca para achar alguém.")}
        </p>
      )}
      <FichaDaPessoa fluxoId={fluxoId} contactId={aberta?.id ?? null} nome={aberta?.nome ?? ""} nomesDosNos={nomesDosNos} onFechar={() => setAberta(null)} />
    </div>
  );
}
