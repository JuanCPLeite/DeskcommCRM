"use client";
/**
 * O painel do gatilho Webhook: a URL do fluxo (e o segredo, mostrado uma vez), o "Ouvir agora" que captura chamadas
 * reais, a árvore do que chegou (um clique aponta "este campo é o telefone") e o registro das entregas, com as
 * recusadas em destaque. A mesma lógica de mapeamento roda no servidor; aqui só se configura e se inspeciona.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAcaoDoWebhook, useWebhookDoFluxo, type EntregaDoWebhook } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import type { Gatilho } from "@/lib/fluxos/schema";
import { folhasDoCorpo } from "@/lib/fluxos/webhook/arvore";
import { REGRAS_PADRAO } from "@/lib/fluxos/webhook/regras-padrao";
import { cn } from "@/lib/utils";

const DESTINOS = [
  { valor: "telefone", rotulo: "Telefone", transformar: "so_digitos" },
  { valor: "nome", rotulo: "Nome", transformar: "texto" },
  { valor: "email", rotulo: "E-mail", transformar: "minusculas" },
  { valor: "etiquetas", rotulo: "Etiquetas", transformar: "lista" },
] as const;

const ESTADO: Record<EntregaDoWebhook["estado"], { rotulo: string; classe: string }> = {
  executada: { rotulo: "Executou o fluxo", classe: "bg-success/15 text-success" },
  ouvida: { rotulo: "Ouvida", classe: "bg-accent-soft text-accent" },
  duplicada: { rotulo: "Repetida", classe: "bg-surface-elevated text-muted-foreground" },
  recusada: { rotulo: "Recusada", classe: "bg-danger/15 text-danger" },
};

const MOTIVO: Record<string, string> = {
  credencial_invalida: "O segredo ou a assinatura não conferem.",
  corpo_grande: "O corpo passou do tamanho máximo (256 KB).",
  corpo_vazio: "A chamada veio sem corpo.",
  json_invalido: "O corpo não é um JSON válido.",
  fluxo_desligado: "O fluxo está desligado.",
  fluxo_sem_versao_valida: "O fluxo não tem uma versão válida para rodar.",
  fluxo_sem_gatilho_webhook: "O fluxo não tem gatilho Webhook.",
  gatilho_sem_numero_de_whatsapp: "Escolha o número de WhatsApp do gatilho em “Em qual conta”.",
  sem_identificador: "A chamada não trouxe telefone nem e-mail para achar o contato.",
  telefone_invalido: "O telefone não é válido.",
  nao_foi_possivel_criar: "Não foi possível criar o contato.",
};

function Copiavel({ texto, rotulo }: { texto: string; rotulo: string }) {
  const t = useT();
  const [copiou, setCopiou] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface-elevated px-2 py-1.5 text-xs" aria-label={rotulo}>
        {texto}
      </code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void navigator.clipboard?.writeText(texto);
          setCopiou(true);
          setTimeout(() => setCopiou(false), 1500);
        }}
      >
        {copiou ? t("Copiado") : t("Copiar")}
      </Button>
    </div>
  );
}

function Entrega({ e, g, onChange }: { e: EntregaDoWebhook; g: Gatilho; onChange(fn: (x: Gatilho) => Gatilho): void }) {
  const t = useT();
  const [aberta, setAberta] = useState(e.estado === "recusada");
  const folhas = folhasDoCorpo(e.corpo);
  const regras = g.mapeamento.length > 0 ? g.mapeamento : [...REGRAS_PADRAO];
  const apontar = (caminho: string, destino: string) => {
    const base = DESTINOS.find((d) => d.valor === destino);
    const destinoFinal = base ? base.valor : destino;
    onChange((x) => {
      const atuais = x.mapeamento.length > 0 ? x.mapeamento : regras.map((r) => ({ ...r, caminhos: [...r.caminhos] }));
      const existe = atuais.find((r) => r.destino === destinoFinal);
      const proxima = existe
        ? atuais.map((r) => (r.destino === destinoFinal ? { ...r, caminhos: [caminho, ...r.caminhos.filter((c) => c !== caminho)].slice(0, 10) } : r))
        : [...atuais, { destino: destinoFinal, caminhos: [caminho], ...(base ? { transformar: base.transformar } : {}) }];
      return { ...x, mapeamento: proxima.slice(0, 30) };
    });
  };
  return (
    <li className="rounded-md border border-border">
      <button type="button" className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left" onClick={() => setAberta((a) => !a)} aria-expanded={aberta}>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", ESTADO[e.estado].classe)}>{t(ESTADO[e.estado].rotulo)}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{e.motivo ? t(MOTIVO[e.motivo] ?? e.motivo) : ""}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground">{new Date(e.created_at).toLocaleString()}</span>
      </button>
      {aberta && (
        <div className="space-y-2 border-t border-border p-2">
          {e.mapeamento && (
            <div className="space-y-1 text-xs">
              {e.mapeamento.resolvidos.map((r) => (
                <p key={r.destino}>
                  <span className="font-medium">{r.destino}</span> ← <code>{r.caminho}</code>: {r.bruto}
                </p>
              ))}
              {e.mapeamento.recusados.map((r) => (
                <p key={r.destino} className="text-danger">
                  {r.destino}: {r.motivo === "fora_do_padrao" ? t("fora do padrão") : t("padrão inválido")}
                </p>
              ))}
              {e.mapeamento.faltando.length > 0 && <p className="text-muted-foreground">{t("Não achei")}: {e.mapeamento.faltando.join(", ")}</p>}
            </div>
          )}
          {folhas.length > 0 ? (
            <ul className="max-h-56 space-y-1 overflow-y-auto" aria-label={t("O que chegou")}>
              {folhas.map((f) => (
                <li key={f.caminho} className="flex items-center gap-2 text-xs">
                  <code className="shrink-0 text-muted-foreground">{f.caminho}</code>
                  <span className="min-w-0 flex-1 truncate">{f.valor}</span>
                  <select
                    className="h-7 rounded-md border border-border bg-surface px-1 text-[11px]"
                    aria-label={`${t("Usar")} ${f.caminho}`}
                    value=""
                    onChange={(ev) => ev.target.value && apontar(f.caminho, ev.target.value)}
                  >
                    <option value="">{t("Usar como…")}</option>
                    {DESTINOS.map((d) => (
                      <option key={d.valor} value={d.valor}>
                        {t(d.rotulo)}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">{t("Sem corpo guardado.")}</p>
          )}
        </div>
      )}
    </li>
  );
}

export function PainelDoWebhook({ fluxoId, g, onChange }: { fluxoId: string; g: Gatilho; onChange(fn: (x: Gatilho) => Gatilho): void }) {
  const t = useT();
  const { data, isLoading } = useWebhookDoFluxo(fluxoId);
  const acao = useAcaoDoWebhook(fluxoId);
  const [segredo, setSegredo] = useState<string | null>(null);
  const gerar = async () => {
    const r = await acao.mutateAsync("gerar");
    setSegredo(r.segredo ?? null);
  };
  return (
    <section className="space-y-3 rounded-lg border border-border p-3" data-testid="painel-do-webhook">
      <h3 className="text-sm font-semibold">{t("URL do webhook")}</h3>
      {isLoading && <p className="text-xs text-muted-foreground">{t("Carregando…")}</p>}
      {data && !data.url && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("Gere a URL e o segredo deste fluxo para um sistema de fora poder chamá-lo.")}</p>
          <Button type="button" onClick={() => void gerar()} disabled={acao.isPending}>
            {t("Gerar URL e segredo")}
          </Button>
        </div>
      )}
      {data?.url && (
        <div className="space-y-2">
          <Copiavel texto={data.url} rotulo={t("URL do webhook")} />
          {segredo ? (
            <div className="space-y-1">
              <p className="text-xs font-medium">{t("Segredo (aparece só agora — guarde):")}</p>
              <Copiavel texto={segredo} rotulo={t("Segredo")} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t("O segredo foi mostrado quando a URL foi gerada. Para ver outro, gere de novo (o antigo deixa de valer).")}</p>
          )}
          <p className="text-xs text-muted-foreground">{t("Envie um POST com o JSON. Prove o segredo no cabeçalho Authorization: Bearer … ou assinando o corpo (HMAC SHA-256 em X-Deskcomm-Signature).")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={data.ouvindo ? "default" : "outline"} onClick={() => void acao.mutateAsync(data.ouvindo ? "parar" : "ouvir")} disabled={acao.isPending}>
              {data.ouvindo ? t("Parar de ouvir") : t("Ouvir agora")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => void gerar()} disabled={acao.isPending}>
              {t("Gerar novo segredo")}
            </Button>
          </div>
          {data.ouvindo && <p className="text-xs text-accent">{t("Ouvindo: mande uma chamada de teste. Ela aparece abaixo e não executa o fluxo.")}</p>}
        </div>
      )}
      {data && data.entregas.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("Entregas recentes")}</p>
          <ul className="space-y-1.5">
            {data.entregas.map((e) => (
              <Entrega key={e.id} e={e} g={g} onChange={onChange} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
