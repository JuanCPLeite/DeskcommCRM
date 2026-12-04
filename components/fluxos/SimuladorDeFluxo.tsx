"use client";
/**
 * O TESTE do fluxo: o rascunho roda de verdade, mas nada é enviado, gravado nem chamado. A conversa aparece como a
 * pessoa a veria (DM com botões, resposta pública), e o que o fluxo faria por trás — etiqueta, campo, chamada de
 * URL, espera — aparece como nota. Quem testa faz o papel da pessoa: clica no botão, responde ou deixa passar o tempo.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { lerFluxo, type Fluxo } from "@/lib/fluxos/schema";
import { continuarSimulacao, iniciarSimulacao, type LinhaSimulada, type Simulacao } from "@/lib/fluxos/simular";
import { cn } from "@/lib/utils";

import { ROTULO_DO_GATILHO } from "./visual";

function Linha({ l }: { l: LinhaSimulada }) {
  const t = useT();
  switch (l.tipo) {
    case "resposta_publica":
      return (
        <div className="rounded-md border border-dashed border-info-fg/40 bg-info-bg px-3 py-2 text-xs text-info-fg">
          <span className="font-medium">{t("Resposta pública ao comentário")}:</span> {l.texto}
        </div>
      );
    case "mensagem":
      return (
        <div className="max-w-[85%] space-y-1 self-start">
          <div className="whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-surface-elevated px-3 py-2 text-sm">{l.texto}</div>
          {l.botoes.map((b) => (
            <div key={b.id} className="rounded-md border border-border px-2 py-1 text-center text-xs font-medium text-accent">
              {b.titulo}
              {b.url && <span className="block break-all text-[10px] font-normal text-muted-foreground">{b.url}</span>}
            </div>
          ))}
          {l.respostasRapidas.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {l.respostasRapidas.map((r) => (
                <span key={r.id} className="rounded-full border border-accent/50 px-2.5 py-0.5 text-xs font-medium text-accent">
                  {r.titulo}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    case "etiqueta":
      return <Nota>{l.acao === "remover" ? t("Tiraria a etiqueta") : t("Colocaria a etiqueta")}: <strong>{l.texto}</strong></Nota>;
    case "campo":
      return <Nota>{t("Gravaria no contato")}: <strong>{l.campo}</strong> = {l.valor || "—"}</Nota>;
    case "http":
      return <Nota>{t("Chamaria")} <strong>{l.metodo}</strong> <span className="break-all">{l.url}</span> ({t("no teste, não chama")})</Nota>;
    case "espera":
      return <Nota>{l.texto}</Nota>;
    case "agente":
      return <Nota>{t(l.texto)}</Nota>;
    case "fim":
      return <p className={cn("text-center text-xs font-medium", l.falhou ? "text-error-fg" : "text-success-fg")}>{l.texto}</p>;
  }
}

function Nota({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md bg-surface px-2 py-1 text-center text-[11px] text-muted-foreground">{children}</p>;
}

export function SimuladorDeFluxo({ fluxo, aberto, onFechar }: { fluxo: Fluxo; aberto: boolean; onFechar(): void }) {
  const t = useT();
  const [gatilhoId, setGatilhoId] = useState(fluxo.gatilhos[0]?.id ?? "");
  const [texto, setTexto] = useState(fluxo.gatilhos[0]?.palavras[0] ?? "oi");
  const [nome, setNome] = useState("Maria Silva");
  const [sim, setSim] = useState<Simulacao | null>(null);
  const [rodando, setRodando] = useState(false);
  const forma = lerFluxo(fluxo);

  async function rodar(fn: () => Promise<Simulacao>) {
    setRodando(true);
    try {
      setSim(await fn());
    } finally {
      setRodando(false);
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(a) => !a && onFechar()}>
      <DialogContent className="max-w-xl" data-testid="simulador-de-fluxo">
        <DialogHeader>
          <DialogTitle>{t("Testar o fluxo")}</DialogTitle>
          <DialogDescription>{t("Roda o rascunho como se alguém tivesse acionado o gatilho. Nada é enviado, gravado ou chamado de verdade.")}</DialogDescription>
        </DialogHeader>
        {!forma.ok ? (
          <p className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-fg">{t("O fluxo ainda tem problemas para testar:")} {forma.problemas[0]}</p>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {fluxo.gatilhos.length > 1 && (
                <label className="block space-y-1 text-xs font-medium text-muted-foreground sm:col-span-2">
                  <span>{t("Gatilho")}</span>
                  <select className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-foreground" value={gatilhoId} onChange={(e) => setGatilhoId(e.target.value)}>
                    {fluxo.gatilhos.map((g) => (
                      <option key={g.id} value={g.id}>
                        {t(ROTULO_DO_GATILHO[g.tipo] ?? g.tipo)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                <span>{t("O que a pessoa escreveu")}</span>
                <Input value={texto} maxLength={200} onChange={(e) => setTexto(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                <span>{t("Nome da pessoa")}</span>
                <Input value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} />
              </label>
            </div>
            <Button size="sm" disabled={rodando} onClick={() => void rodar(() => iniciarSimulacao(fluxo, { gatilhoId, texto, nome, etiquetas: [], primeiraVez: true }))}>
              {sim ? t("Recomeçar o teste") : t("Começar o teste")}
            </Button>
            {sim && (
              <div className="space-y-2" data-testid="conversa-simulada">
                <div className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto rounded-md border border-border bg-surface-elevated/40 p-3">
                  {sim.linhas.map((l, i) => (
                    <Linha key={i} l={l} />
                  ))}
                </div>
                {sim.fim === "parada" && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">{t("Agora é a vez da pessoa. O que ela faz?")}</p>
                    <div className="flex flex-wrap gap-2">
                      {sim.escolhas.map((e) => (
                        <Button key={e.porta} size="sm" variant="outline" disabled={rodando} onClick={() => void rodar(() => continuarSimulacao(fluxo, sim, e.porta))}>
                          {e.porta.startsWith("botao:") || e.porta.startsWith("rapida:") ? e.rotulo : t(e.rotulo)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
