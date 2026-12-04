"use client";
/**
 * O painel lateral do passo selecionado. A configuração é lida como FRASE, com os menus no meio dela
 * ("Enviar [dentro da janela de 24 horas ▾]"), em vez de uma coluna de campos soltos. O cabeçalho tem a cor do
 * tipo; cada alteração volta ao `Fluxo` pelas funções de `editar.ts`.
 */
import { useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { VARIAVEIS_DISPONIVEIS } from "@/lib/fluxos/variaveis";
import { dividirIgual } from "@/lib/fluxos/ui/editar";
import { GATILHOS_SEM_TEXTO, mensagemTemEscolhas, normalizarOrigem, ORIGENS_OFERECIDAS, TIPOS_DE_GATILHO, type Acao, type Botao, type Condicao, type ConteudoDeMensagem, type Gatilho, type NoDoFluxo } from "@/lib/fluxos/schema";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useFluxos, useFunisDoFluxo, type ContaDoFluxo } from "@/hooks/fluxos/useFluxos";
import { Plus, Trash, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { variaveisDoFluxo } from "@/lib/fluxos/ui/variaveis-do-fluxo";

import { CampoDeTextoComVariaveis, ContextoDeVariaveis } from "./CampoDeTextoComVariaveis";
import { PreviewDeCelular } from "./PreviewDeCelular";
import { SeletorDeCampo, SeletorDeEtiqueta } from "./SeletorDeExistentes";
import { SeletorDeMidia } from "./SeletorDeMidia";
import { gatilhoELivre } from "@/lib/fluxos/canais";
import { SeletorDeConta, SeletorDeTipoDeGatilho } from "./SeletorDeGatilho";
import { PainelDaExecucaoManual } from "./PainelDaExecucaoManual";
import { PainelDoWebhook } from "./PainelDoWebhook";
import { ROTULO_DA_ORIGEM, ROTULO_DO_GATILHO, VISUAL } from "./visual";

const selectClasse = "h-9 rounded-md border border-border bg-surface px-2 text-sm font-medium text-accent";

function Frase({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">{children}</div>;
}

function Rotulo({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{texto}</span>
      {children}
    </label>
  );
}

const UNIDADES = [
  { id: "segundos", s: 1 },
  { id: "minutos", s: 60 },
  { id: "horas", s: 3600 },
  { id: "dias", s: 86400 },
] as const;

/** O maior múltiplo que divide certo: 7200 s vira "2 horas", 90 s vira "90 segundos". */
function emUnidade(segundos: number): { n: number; un: (typeof UNIDADES)[number]["id"] } {
  for (const u of [...UNIDADES].reverse()) if (segundos % u.s === 0) return { n: segundos / u.s, un: u.id };
  return { n: segundos, un: "segundos" };
}

function Duracao({ segundos, onChange, rotulo }: { segundos: number; onChange(s: number): void; rotulo: string }) {
  const t = useT();
  const { n, un } = emUnidade(segundos);
  const fator = UNIDADES.find((u) => u.id === un)!.s;
  return (
    <div className="flex items-center gap-2">
      <Input type="number" min={1} className="w-20" value={n} aria-label={rotulo} onChange={(e) => onChange(Math.max(1, Number(e.target.value) || 1) * fator)} />
      <select
        className={selectClasse}
        value={un}
        aria-label={`${rotulo} (${t("unidade")})`}
        onChange={(e) => onChange(n * UNIDADES.find((u) => u.id === e.target.value)!.s)}
      >
        {UNIDADES.map((u) => (
          <option key={u.id} value={u.id}>
            {t(u.id)}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ─────────────────────────────  gatilho  ───────────────────────────── */

/**
 * A resposta pública ao comentário é OPÇÃO do gatilho, não um passo: acontece uma vez, na hora em que o
 * comentário casa, antes do primeiro passo. Se falhar, o fluxo segue (a DM é o que importa).
 */
function RespostaPublica({ g, onChange }: { g: Gatilho; onChange(m: (g: Gatilho) => Gatilho): void }) {
  const t = useT();
  const ligada = g.resposta_publica.length > 0;
  const mudar = (i: number, v: string) => onChange((x) => ({ ...x, resposta_publica: x.resposta_publica.map((o, k) => (k === i ? v : o)) }));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3" data-testid="resposta-publica">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={ligada} onChange={(e) => onChange((x) => ({ ...x, resposta_publica: e.target.checked ? ["Te mandei no privado! 💌"] : [] }))} />
        <span>{t("Responder o comentário em público")}</span>
      </label>
      {ligada && (
        <>
          <p className="text-xs text-muted-foreground">
            {t("Responde embaixo do comentário, uma vez, antes do primeiro passo. Com mais de uma variação, uma é sorteada a cada vez — o Instagram não gosta de respostas todas iguais.")}
          </p>
          {g.resposta_publica.map((tx, i) => (
            <div key={i} className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{`${t("Variação")} ${i + 1}`}</span>
                {g.resposta_publica.length > 1 && (
                  <Button type="button" variant="ghost" size="icon" aria-label={t("Remover variação")} onClick={() => onChange((x) => ({ ...x, resposta_publica: x.resposta_publica.filter((_, k) => k !== i) }))}>
                    <Trash size={14} aria-hidden />
                  </Button>
                )}
              </div>
              <CampoDeTextoComVariaveis multilinha rows={2} maxLength={300} valor={tx} aria-label={`${t("Variação")} ${i + 1}`} onChange={(v) => mudar(i, v)} />
            </div>
          ))}
          {g.resposta_publica.length < 10 && (
            <Button type="button" variant="outline" size="sm" onClick={() => onChange((x) => ({ ...x, resposta_publica: [...x.resposta_publica, ""] }))}>
              <Plus size={14} aria-hidden />
              <span>{t("Adicionar variação")}</span>
            </Button>
          )}
          <p className="text-[11px] text-muted-foreground">{t("Use {{nome}}, {{usuario}}, {{palavra}} para personalizar.")}</p>
        </>
      )}
    </div>
  );
}

function PainelDoGatilho({ g, contas, fluxoId, onChange }: { g: Gatilho; contas: ContaDoFluxo[]; fluxoId: string; onChange(m: (g: Gatilho) => Gatilho): void }) {
  const t = useT();
  const [novaPalavra, setNovaPalavra] = useState("");
  const comTexto = !GATILHOS_SEM_TEXTO.includes(g.tipo);
  const adicionar = () => {
    const p = novaPalavra.trim();
    if (!p || g.palavras.includes(p) || g.palavras.length >= 30) return;
    onChange((x) => ({ ...x, palavras: [...x.palavras, p] }));
    setNovaPalavra("");
  };
  return (
    <div className="space-y-4">
      <SeletorDeTipoDeGatilho g={g} canalDaConta={contas.find((c) => c.ig_id === g.conta)?.canal ?? null} onChange={onChange} />
      {comTexto && (
      <Frase>
        <span>{t("com")}</span>
        <select className={selectClasse} value={g.modo} aria-label={t("Como casar o texto")} onChange={(e) => onChange((x) => ({ ...x, modo: e.target.value as Gatilho["modo"] }))}>
          <option value="contem">{t("a palavra")}</option>
          <option value="exata">{t("exatamente")}</option>
          <option value="qualquer">{t("qualquer texto")}</option>
        </select>
      </Frase>
      )}
      {comTexto && g.modo !== "qualquer" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {g.palavras.map((p) => (
              <span key={p} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                {p}
                <button type="button" aria-label={`${t("Tirar")} ${p}`} onClick={() => onChange((x) => ({ ...x, palavras: x.palavras.filter((q) => q !== p) }))}>
                  <X size={10} aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={novaPalavra}
              maxLength={60}
              placeholder={t("Digite uma palavra e tecle Enter")}
              autoComplete="off"
              aria-label={t("Nova palavra")}
              onChange={(e) => setNovaPalavra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  adicionar();
                }
              }}
            />
            <Button type="button" variant="outline" onClick={adicionar} disabled={!novaPalavra.trim()}>
              {t("Adicionar")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("A palavra precisa aparecer inteira: \"molde\" pega \"quero o molde!\" e não pega \"moldeira\". Acento e maiúscula não importam.")}</p>
        </div>
      )}
      {!gatilhoELivre(g) && <SeletorDeConta g={g} contas={contas} onChange={onChange} />}
      {g.tipo === "webhook" && <PainelDoWebhook fluxoId={fluxoId} g={g} onChange={onChange} />}
      {g.tipo === "manual" && <PainelDaExecucaoManual fluxoId={fluxoId} />}
      {g.tipo === "contato_criado" && <p className="text-xs text-muted-foreground">{t("Começa quando um contato novo entra no CRM (pela ficha, pelo negócio, por webhook ou pela API). Contatos de importação em lote e da agenda do celular não disparam. Vale para qualquer contato: não há conta para escolher.")}</p>}
      {g.tipo === "campo_alterado" && (
        <div className="space-y-1">
          <SeletorDeCampo valor={g.campo ?? ""} onChange={(v) => onChange((x) => ({ ...x, campo: v }))} rotulo={t("Qual campo")} />
          <p className="text-xs text-muted-foreground">{t("Vazio = qualquer campo. Começa quando alguém muda o campo na ficha ou pela API; o que o próprio fluxo grava não dispara outro fluxo.")}</p>
        </div>
      )}
      {g.tipo === "etiqueta_adicionada" && (
        <div className="space-y-1">
          <SeletorDeEtiqueta valor={g.etiqueta ?? ""} onChange={(v) => onChange((x) => ({ ...x, etiqueta: v }))} rotulo={t("Qual etiqueta")} />
          <p className="text-xs text-muted-foreground">{t("Vazio = qualquer etiqueta. Etiquetas que o próprio fluxo coloca não disparam outro fluxo.")}</p>
        </div>
      )}
      {(g.tipo === "comentario" || g.tipo === "live") && <RespostaPublica g={g} onChange={onChange} />}
      {(g.tipo === "comentario" || g.tipo === "live") && <SeletorDeMidia g={g} contas={contas} onChange={onChange} />}
      {g.tipo === "resposta_story" && (
        <Rotulo texto={t("Só neste Story (opcional — deixe vazio para valer em todos)")}>
          <Input
            value={g.midia ?? ""}
            maxLength={60}
            placeholder={t("ID da mídia; vazio = em todos")}
            autoComplete="off"
            onChange={(e) => onChange((x) => ({ ...x, midia: e.target.value.trim() === "" ? null : e.target.value.trim() }))}
          />
        </Rotulo>
      )}
    </div>
  );
}

/* ─────────────────────────────  mensagem  ───────────────────────────── */

function BotaoEditor({ b, onChange, onRemover }: { b: Botao; onChange(b: Botao): void; onRemover(): void }) {
  const t = useT();
  return (
    <div className="space-y-1.5 rounded-md border border-border p-2">
      <div className="flex items-center gap-2">
        <Input value={b.titulo} maxLength={20} aria-label={t("Texto do botão")} placeholder={t("Texto do botão")} onChange={(e) => onChange({ ...b, titulo: e.target.value })} />
        <select
          className={selectClasse}
          value={b.acao}
          aria-label={t("O que o botão faz")}
          onChange={(e) =>
            onChange(e.target.value === "url" ? { id: b.id, titulo: b.titulo, acao: "url", url: "https://" } : { id: b.id, titulo: b.titulo, acao: "postback" })
          }
        >
          <option value="postback">{t("Continua o fluxo")}</option>
          <option value="url">{t("Abre um link")}</option>
        </select>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Remover botão")} onClick={onRemover}>
          <Trash size={14} aria-hidden />
        </Button>
      </div>
      {b.acao === "url" && (
        <>
          <CampoDeTextoComVariaveis valor={b.url} maxLength={500} aria-label={t("Endereço do link")} placeholder="https://" onChange={(v) => onChange({ ...b, url: v })} />
          <p className="text-[11px] text-muted-foreground">{t("Pode ser uma variável, como {{campo.link}}. Se na hora de enviar o resultado não for um endereço https válido, o botão não vai na mensagem.")}</p>
        </>
      )}
    </div>
  );
}

function PainelDaMensagem({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "mensagem" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const mudarConteudo = (i: number, c: ConteudoDeMensagem) =>
    onChange((x) => (x.tipo === "mensagem" ? { ...x, conteudos: x.conteudos.map((o, k) => (k === i ? c : o)) } : x));
  return (
    <div className="space-y-4">
      <Frase>
        <span>{t("Enviar")}</span>
        <select
          className={selectClasse}
          value={n.envio}
          aria-label={t("Como enviar")}
          onChange={(e) => onChange((x) => (x.tipo === "mensagem" ? { ...x, envio: e.target.value as "automatico" | "dentro_da_janela" | "resposta_privada" } : x))}
        >
          <option value="automatico">{t("automático (resposta privada ao comentário ou DM)")}</option>
          <option value="dentro_da_janela">{t("dentro da janela de 24 horas")}</option>
          <option value="resposta_privada">{t("como resposta privada ao comentário")}</option>
        </select>
      </Frase>
      <p className="text-xs text-muted-foreground">
        {n.envio === "automatico"
          ? t("Se o fluxo começou por um comentário e a resposta privada dele ainda não foi usada, sai como resposta privada (uma por comentário, em até 7 dias). Nos demais casos sai como DM, só se a pessoa escreveu nas últimas 24 horas.")
          : n.envio === "resposta_privada"
            ? t("Vale uma única vez por comentário, em até 7 dias. Serve para quem comentou e ainda não escreveu para você.")
            : t("Só sai se a pessoa escreveu para você nas últimas 24 horas. Fora disso o passo falha e o fluxo segue pela saída de erro.")}
      </p>
      {n.conteudos.map((c, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">{`${t("Texto")} ${i + 1}`}</span>
            {n.conteudos.length > 1 && (
              <Button type="button" variant="ghost" size="icon" aria-label={t("Remover texto")} onClick={() => onChange((x) => (x.tipo === "mensagem" ? { ...x, conteudos: x.conteudos.filter((_, k) => k !== i) } : x))}>
                <Trash size={14} aria-hidden />
              </Button>
            )}
          </div>
          <CampoDeTextoComVariaveis
            multilinha
            rows={4}
            valor={c.texto}
            maxLength={c.botoes.length > 0 ? 640 : 1000}
            aria-label={`${t("Texto")} ${i + 1}`}
            onChange={(v) => mudarConteudo(i, { ...c, texto: v })}
          />
          <p className="text-[11px] text-muted-foreground">
            {t("Use {{nome}}, {{usuario}}, {{palavra}} para personalizar.")} {c.botoes.length > 0 && t("Com botões, até 640 caracteres.")}
          </p>
          {c.botoes.map((b) => (
            <BotaoEditor
              key={b.id}
              b={b}
              onChange={(nb) => mudarConteudo(i, { ...c, botoes: c.botoes.map((o) => (o.id === b.id ? nb : o)) })}
              onRemover={() => mudarConteudo(i, { ...c, botoes: c.botoes.filter((o) => o.id !== b.id) })}
            />
          ))}
          {c.respostas_rapidas.map((r) => (
            <div key={r.id} className="flex items-center gap-2">
              <Input
                value={r.titulo}
                maxLength={20}
                aria-label={t("Título da resposta rápida")}
                onChange={(e) => mudarConteudo(i, { ...c, respostas_rapidas: c.respostas_rapidas.map((o) => (o.id === r.id ? { ...o, titulo: e.target.value } : o)) })}
              />
              <Button type="button" variant="ghost" size="icon" aria-label={t("Remover resposta rápida")} onClick={() => mudarConteudo(i, { ...c, respostas_rapidas: c.respostas_rapidas.filter((o) => o.id !== r.id) })}>
                <Trash size={14} aria-hidden />
              </Button>
            </div>
          ))}
          {c.botoes.length === 0 && c.respostas_rapidas.length < 13 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const usados = new Set(n.conteudos.flatMap((x) => x.respostas_rapidas.map((o) => o.id)));
                let k = 1;
                while (usados.has(`r${k}`)) k++;
                mudarConteudo(i, { ...c, respostas_rapidas: [...c.respostas_rapidas, { id: `r${k}`, titulo: "Sim" }] });
              }}
            >
              <Plus size={14} aria-hidden />
              <span>{t("Adicionar resposta rápida")}</span>
            </Button>
          )}
          {c.respostas_rapidas.length > 0 && (
            <p className="text-[11px] text-muted-foreground">{t("Respostas rápidas aparecem soltas depois do texto e somem quando a pessoa clica ou escreve. Não se misturam com botões no mesmo texto. No WhatsApp viram linhas de texto.")}</p>
          )}
          {c.botoes.length < 3 && c.respostas_rapidas.length === 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const usados = new Set(n.conteudos.flatMap((x) => x.botoes.map((o) => o.id)));
                let k = 1;
                while (usados.has(`b${k}`)) k++;
                mudarConteudo(i, { ...c, botoes: [...c.botoes, { id: `b${k}`, titulo: "Quero", acao: "postback" }], texto: c.texto.slice(0, 640) });
              }}
            >
              <Plus size={14} aria-hidden />
              <span>{t("Adicionar botão")}</span>
            </Button>
          )}
        </div>
      ))}
      {n.conteudos.length < 5 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange((x) => (x.tipo === "mensagem" ? { ...x, conteudos: [...x.conteudos, { tipo: "texto", texto: "", botoes: [], respostas_rapidas: [] }] } : x))}
        >
          <Plus size={14} aria-hidden />
          <span>{t("Adicionar outro texto")}</span>
        </Button>
      )}
      <div className="space-y-2 rounded-lg border border-border p-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!n.acompanhamento}
            aria-label={t("Acompanhar quem não clicar nem responder")}
            onChange={(e) =>
              onChange((x) => {
                if (x.tipo !== "mensagem") return x;
                if (e.target.checked) return { ...x, acompanhamento: { aguardar_segundos: 3600 } };
                const { acompanhamento: _fora, ...resto } = x;
                return resto;
              })
            }
          />
          <span>{t("Acompanhar quem não clicar nem responder")}</span>
        </label>
        {n.acompanhamento && (
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">{t("Se a pessoa não clicar nem responder em até")}</span>
            <Duracao
              rotulo={t("Prazo do acompanhamento")}
              segundos={n.acompanhamento.aguardar_segundos}
              onChange={(s) => onChange((x) => (x.tipo === "mensagem" ? { ...x, acompanhamento: { aguardar_segundos: Math.min(30 * 86400, Math.max(60, s)) } } : x))}
            />
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {t("O passo espera a pessoa por esse prazo. Vencido sem clique nem resposta, o fluxo segue pela saída “Se não clicar nem responder a tempo”, que você liga a qualquer passo. Lembre: uma DM só sai dentro de 24 horas da última mensagem da pessoa.")}
        </p>
      </div>
      {mensagemTemEscolhas(n) && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!n.repetir}
              aria-label={t("Repetir se a pessoa escrever em vez de clicar")}
              onChange={(e) =>
                onChange((x) => {
                  if (x.tipo !== "mensagem") return x;
                  if (e.target.checked) return { ...x, repetir: { vezes: 1, mensagens: [t("Não entendi. Toque em uma das opções acima.")] } };
                  const { repetir: _fora, ...resto } = x;
                  return resto;
                })
              }
            />
            <span>{t("Repetir se a pessoa escrever em vez de clicar")}</span>
          </label>
          {n.repetir && (
            <div className="space-y-2">
              <Frase>
                <span>{t("Repetir até")}</span>
                <select
                  className={selectClasse}
                  value={n.repetir.vezes}
                  aria-label={t("Quantas vezes repetir")}
                  onChange={(e) => onChange((x) => (x.tipo === "mensagem" && x.repetir ? { ...x, repetir: { ...x.repetir, vezes: Number(e.target.value) } } : x))}
                >
                  {[1, 2, 3].map((v) => (
                    <option key={v} value={v}>
                      {v === 1 ? t("1 vez") : `${v} ${t("vezes")}`}
                    </option>
                  ))}
                </select>
              </Frase>
              {n.repetir.mensagens.map((m, k) => (
                <div key={k} className="flex items-start gap-2">
                  <div className="flex-1">
                    <CampoDeTextoComVariaveis
                      multilinha
                      rows={2}
                      valor={m}
                      maxLength={640}
                      aria-label={`${t("Mensagem de repetição")} ${k + 1}`}
                      onChange={(v) => onChange((x) => (x.tipo === "mensagem" && x.repetir ? { ...x, repetir: { ...x.repetir, mensagens: x.repetir.mensagens.map((o, j) => (j === k ? v : o)) } } : x))}
                    />
                  </div>
                  {n.repetir!.mensagens.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("Remover mensagem de repetição")}
                      onClick={() => onChange((x) => (x.tipo === "mensagem" && x.repetir ? { ...x, repetir: { ...x.repetir, mensagens: x.repetir.mensagens.filter((_, j) => j !== k) } } : x))}
                    >
                      <Trash size={14} aria-hidden />
                    </Button>
                  )}
                </div>
              ))}
              {n.repetir.mensagens.length < 5 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onChange((x) => (x.tipo === "mensagem" && x.repetir ? { ...x, repetir: { ...x.repetir, mensagens: [...x.repetir.mensagens, ""] } } : x))}
                >
                  <Plus size={14} aria-hidden />
                  <span>{t("Adicionar outra variação")}</span>
                </Button>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t("Se a pessoa escrever um texto em vez de tocar numa opção, o passo reenvia uma destas mensagens (sorteada) com as mesmas opções. Passado o limite, o fluxo segue pela saída “Se não clicar nem responder a tempo”. Com a repetição ligada, o texto livre não segue mais por “Se responder com texto”.")}
          </p>
        </div>
      )}
      <PreviewDeCelular conteudos={n.conteudos} envio={n.envio} />
    </div>
  );
}

/* ───────────────────────  responder comentário  ─────────────────────── */

function PainelDaResposta({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "responder_comentario" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const mudar = (i: number, v: string) => onChange((x) => (x.tipo === "responder_comentario" ? { ...x, textos: x.textos.map((o, k) => (k === i ? v : o)) } : x));
  return (
    <div className="space-y-3">
      <p className="text-sm">{t("Responde em público, embaixo do comentário. Com mais de uma variação, uma delas é sorteada a cada vez — o Instagram não gosta de respostas todas iguais.")}</p>
      {n.textos.map((tx, i) => (
        <div key={i} className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">{`${t("Variação")} ${i + 1}`}</span>
            {n.textos.length > 1 && (
              <Button type="button" variant="ghost" size="icon" aria-label={t("Remover variação")} onClick={() => onChange((x) => (x.tipo === "responder_comentario" ? { ...x, textos: x.textos.filter((_, k) => k !== i) } : x))}>
                <Trash size={14} aria-hidden />
              </Button>
            )}
          </div>
          <CampoDeTextoComVariaveis multilinha rows={2} maxLength={300} valor={tx} aria-label={`${t("Variação")} ${i + 1}`} onChange={(v) => mudar(i, v)} />
        </div>
      ))}
      {n.textos.length < 10 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange((x) => (x.tipo === "responder_comentario" ? { ...x, textos: [...x.textos, ""] } : x))}>
          <Plus size={14} aria-hidden />
          <span>{t("Adicionar variação")}</span>
        </Button>
      )}
    </div>
  );
}

/* ─────────────────────────────  condição  ───────────────────────────── */

type Campo = Condicao["campo"];
const CAMPOS: { id: Campo; rotulo: string }[] = [
  { id: "origem", rotulo: "De onde veio" },
  { id: "palavra", rotulo: "A palavra que disparou" },
  { id: "primeira_vez", rotulo: "Primeira vez" },
  { id: "tem_etiqueta", rotulo: "Etiqueta" },
  { id: "hora", rotulo: "Hora do dia" },
];

function condicaoPadrao(campo: Campo): Condicao {
  switch (campo) {
    case "origem":
      return { campo, op: "igual", valor: "comentario_publicacao" };
    case "palavra":
      return { campo, op: "contem", valor: "" };
    case "primeira_vez":
      return { campo, op: "igual", valor: true };
    case "tem_etiqueta":
      return { campo, op: "igual", valor: "" };
    case "hora":
      return { campo, op: "entre", valor: ["9", "18"] };
  }
}

function CondicaoEditor({ c, onChange, onRemover, podeRemover }: { c: Condicao; onChange(c: Condicao): void; onRemover(): void; podeRemover: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
      <select className={selectClasse} value={c.campo} aria-label={t("Campo")} onChange={(e) => onChange(condicaoPadrao(e.target.value as Campo))}>
        {CAMPOS.map((k) => (
          <option key={k.id} value={k.id}>
            {t(k.rotulo)}
          </option>
        ))}
      </select>
      {c.campo === "origem" && (
        <>
          <select className={selectClasse} value={c.op} aria-label={t("Operador")} onChange={(e) => onChange({ ...c, op: e.target.value as Condicao["op"] })}>
            <option value="igual">{t("é")}</option>
            <option value="diferente">{t("não é")}</option>
          </select>
          <select className={selectClasse} value={normalizarOrigem(String(c.valor))} aria-label={t("Valor")} onChange={(e) => onChange({ ...c, valor: e.target.value })}>
            {ORIGENS_OFERECIDAS.map((o) => (
              <option key={o} value={o}>
                {t(ROTULO_DA_ORIGEM[o] ?? o)}
              </option>
            ))}
          </select>
        </>
      )}
      {c.campo === "palavra" && (
        <>
          <select className={selectClasse} value={c.op} aria-label={t("Operador")} onChange={(e) => onChange({ ...c, op: e.target.value as Condicao["op"] })}>
            <option value="contem">{t("contém")}</option>
            <option value="igual">{t("é")}</option>
            <option value="diferente">{t("não é")}</option>
          </select>
          <Input className="w-40" value={String(c.valor)} maxLength={80} aria-label={t("Valor")} onChange={(e) => onChange({ ...c, valor: e.target.value })} />
        </>
      )}
      {c.campo === "primeira_vez" && (
        <select className={selectClasse} value={String(c.valor)} aria-label={t("Valor")} onChange={(e) => onChange({ ...c, op: "igual", valor: e.target.value === "true" })}>
          <option value="true">{t("é a primeira vez")}</option>
          <option value="false">{t("já passou por aqui")}</option>
        </select>
      )}
      {c.campo === "tem_etiqueta" && (
        <>
          <select className={selectClasse} value={c.op} aria-label={t("Operador")} onChange={(e) => onChange({ ...c, op: e.target.value as Condicao["op"] })}>
            <option value="igual">{t("tem")}</option>
            <option value="diferente">{t("não tem")}</option>
          </select>
          <div className="w-48"><SeletorDeEtiqueta valor={String(c.valor)} remover onChange={(v) => onChange({ ...c, valor: v })} /></div>
        </>
      )}
      {c.campo === "hora" && Array.isArray(c.valor) && (
        <>
          <span className="text-sm">{t("entre")}</span>
          <Input type="number" min={0} max={23} className="w-16" value={c.valor[0] ?? ""} aria-label={t("Das")} onChange={(e) => onChange({ ...c, valor: [e.target.value, (c.valor as string[])[1] ?? "18"] })} />
          <span className="text-sm">{t("e")}</span>
          <Input type="number" min={0} max={23} className="w-16" value={c.valor[1] ?? ""} aria-label={t("Até")} onChange={(e) => onChange({ ...c, valor: [(c.valor as string[])[0] ?? "9", e.target.value] })} />
          <span className="text-sm">{t("horas")}</span>
        </>
      )}
      {podeRemover && (
        <Button type="button" variant="ghost" size="icon" aria-label={t("Remover condição")} onClick={onRemover}>
          <Trash size={14} aria-hidden />
        </Button>
      )}
    </div>
  );
}

function PainelDaCondicao({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "condicao" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const mudar = (i: number, c: Condicao) => onChange((x) => (x.tipo === "condicao" ? { ...x, condicoes: x.condicoes.map((o, k) => (k === i ? c : o)) } : x));
  return (
    <div className="space-y-3">
      <Frase>
        <span>{t("A pessoa corresponde a")}</span>
        <select className={selectClasse} value={n.combinar} aria-label={t("Combinar")} onChange={(e) => onChange((x) => (x.tipo === "condicao" ? { ...x, combinar: e.target.value as "e" | "ou" } : x))}>
          <option value="e">{t("todas as condições")}</option>
          <option value="ou">{t("qualquer uma das condições")}</option>
        </select>
      </Frase>
      {n.condicoes.map((c, i) => (
        <CondicaoEditor
          key={i}
          c={c}
          onChange={(nc) => mudar(i, nc)}
          podeRemover={n.condicoes.length > 1}
          onRemover={() => onChange((x) => (x.tipo === "condicao" ? { ...x, condicoes: x.condicoes.filter((_, k) => k !== i) } : x))}
        />
      ))}
      {n.condicoes.length < 10 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange((x) => (x.tipo === "condicao" ? { ...x, condicoes: [...x.condicoes, condicaoPadrao("origem")] } : x))}>
          <Plus size={14} aria-hidden />
          <span>{t("Adicionar condição")}</span>
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{t("Se vale, segue por “Sim”; se não, por “Não”.")}</p>
    </div>
  );
}

/* ──────────────────────  esperar, etiquetar, sorteio  ────────────────────── */

function PainelDaEspera({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "esperar" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const set = (espera: Extract<NoDoFluxo, { tipo: "esperar" }>["espera"]) => onChange((x) => (x.tipo === "esperar" ? { ...x, espera } : x));
  return (
    <div className="space-y-3">
      <Frase>
        <span>{t("Esperar")}</span>
        <select
          className={selectClasse}
          value={n.espera.tipo}
          aria-label={t("Tipo de espera")}
          onChange={(e) =>
            set(
              e.target.value === "tempo"
                ? { tipo: "tempo", segundos: 3600 }
                : e.target.value === "ate_data"
                  ? { tipo: "ate_data", quando: new Date(Date.now() + 24 * 3600_000).toISOString() }
                  : e.target.value === "ate_horario"
                    ? { tipo: "ate_horario", hora: "09:00" }
                    : { tipo: "resposta", limite_segundos: 3600 },
            )
          }
        >
          <option value="tempo">{t("um tempo")}</option>
          <option value="ate_data">{t("uma data e hora")}</option>
          <option value="ate_horario">{t("um horário do dia")}</option>
          <option value="resposta">{t("a pessoa responder")}</option>
        </select>
      </Frase>
      {n.espera.tipo === "ate_data" ? (
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">{t("Dia, hora e minuto (horário de Brasília)")}</span>
          <Input
            type="datetime-local"
            value={new Date(new Date(n.espera.quando).getTime() - 3 * 3600_000).toISOString().slice(0, 16)}
            aria-label={t("Data e hora")}
            onChange={(e) => e.target.value && set({ tipo: "ate_data", quando: `${e.target.value}:00-03:00` })}
          />
          <p className="text-[11px] text-muted-foreground">{t("Se a data já tiver passado quando o fluxo chegar aqui, ele segue na hora.")}</p>
        </div>
      ) : n.espera.tipo === "ate_horario" ? (
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">{t("Hora e minuto (horário de Brasília)")}</span>
          <Input type="time" value={n.espera.hora} aria-label={t("Horário")} onChange={(e) => e.target.value && set({ tipo: "ate_horario", hora: e.target.value })} />
          <p className="text-[11px] text-muted-foreground">{t("Espera até a próxima vez que for esse horário: hoje, se ainda não passou; senão, amanhã.")}</p>
        </div>
      ) : n.espera.tipo === "tempo" ? (
        <Duracao rotulo={t("Tempo de espera")} segundos={n.espera.segundos} onChange={(s) => set({ tipo: "tempo", segundos: s })} />
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={n.espera.limite_segundos === null}
              onChange={(e) => set({ tipo: "resposta", limite_segundos: e.target.checked ? null : 3600 })}
            />
            <span>{t("Sem prazo (não recomendado)")}</span>
          </label>
          {n.espera.limite_segundos !== null && (
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">{t("Se a pessoa não responder em até")}</span>
              <Duracao rotulo={t("Prazo")} segundos={n.espera.limite_segundos} onChange={(s) => set({ tipo: "resposta", limite_segundos: s })} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t("Quem responder segue por “Próximo passo”; vencido o prazo, por “Se não responder a tempo”.")}</p>
        </div>
      )}
    </div>
  );
}

function PainelDaEtiqueta({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "etiquetar" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <Frase>
        <select className={selectClasse} value={n.acao} aria-label={t("O que fazer")} onChange={(e) => onChange((x) => (x.tipo === "etiquetar" ? { ...x, acao: e.target.value as "adicionar" | "remover" } : x))}>
          <option value="adicionar">{t("Colocar")}</option>
          <option value="remover">{t("Tirar")}</option>
        </select>
        <span>{t("a etiqueta")}</span>
      </Frase>
      <SeletorDeEtiqueta valor={n.etiqueta} remover={n.acao === "remover"} onChange={(v) => onChange((x) => (x.tipo === "etiquetar" ? { ...x, etiqueta: v } : x))} />
    </div>
  );
}

function PainelDoCampo({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "definir_campo" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <Rotulo texto={t("Campo do contato")}>
        <SeletorDeCampo valor={n.campo} onChange={(v) => onChange((x) => (x.tipo === "definir_campo" ? { ...x, campo: v } : x))} />
      </Rotulo>
      <Rotulo texto={t("Valor")}>
        <CampoDeTextoComVariaveis valor={n.valor} maxLength={300} aria-label={t("Valor")} onChange={(v) => onChange((x) => (x.tipo === "definir_campo" ? { ...x, valor: v } : x))} />
      </Rotulo>
      <p className="text-xs text-muted-foreground">{t("Use {{nome}}, {{usuario}} ou o dado de uma chamada anterior, como {{n3.campo}}.")}</p>
    </div>
  );
}

function PainelDoHttp({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "http" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const mudar = (fn: (x: Extract<NoDoFluxo, { tipo: "http" }>) => Extract<NoDoFluxo, { tipo: "http" }>) => onChange((x) => (x.tipo === "http" ? fn(x) : x));
  return (
    <div className="space-y-3">
      <Frase>
        <select className={selectClasse} value={n.metodo} aria-label={t("Método")} onChange={(e) => mudar((x) => ({ ...x, metodo: e.target.value as typeof n.metodo }))}>
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span>{t("para a URL")}</span>
      </Frase>
      <Input value={n.url} maxLength={500} placeholder="https://" aria-label="URL" autoComplete="off" onChange={(e) => mudar((x) => ({ ...x, url: e.target.value }))} />
      <Rotulo texto={t("Corpo (JSON)")}>
        <CampoDeTextoComVariaveis multilinha rows={5} maxLength={4000} valor={n.corpo} className="font-mono text-xs" onChange={(v) => mudar((x) => ({ ...x, corpo: v }))} />
      </Rotulo>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{t("Cabeçalhos")}</p>
        {n.cabecalhos.map((c, i) => (
          <div key={i} className="flex gap-2">
            <Input value={c.nome} maxLength={40} placeholder="Authorization" aria-label={t("Nome do cabeçalho")} onChange={(e) => mudar((x) => ({ ...x, cabecalhos: x.cabecalhos.map((h, j) => (j === i ? { ...h, nome: e.target.value } : h)) }))} />
            <CampoDeTextoComVariaveis valor={c.valor} maxLength={500} aria-label={t("Valor do cabeçalho")} onChange={(v) => mudar((x) => ({ ...x, cabecalhos: x.cabecalhos.map((h, j) => (j === i ? { ...h, valor: v } : h)) }))} />
            <Button type="button" variant="ghost" size="sm" aria-label={t("Tirar o cabeçalho")} onClick={() => mudar((x) => ({ ...x, cabecalhos: x.cabecalhos.filter((_, j) => j !== i) }))}>
              <X size={14} aria-hidden />
            </Button>
          </div>
        ))}
        {n.cabecalhos.length < 5 && (
          <Button type="button" variant="outline" size="sm" onClick={() => mudar((x) => ({ ...x, cabecalhos: [...x.cabecalhos, { nome: "", valor: "" }] }))}>
            <Plus size={14} aria-hidden />
            <span>{t("Adicionar cabeçalho")}</span>
          </Button>
        )}
      </div>
      <p className="rounded-md bg-info-bg px-2 py-1 text-xs text-info-fg">
        {t("A resposta fica disponível nos passos seguintes como")} <code>{`{{${n.id}.campo}}`}</code>. {t("Se a URL responder com erro, o fluxo segue por \"Se der erro\".")}
      </p>
    </div>
  );
}

function AjudaDeVariaveis() {
  const t = useT();
  return (
    <details className="rounded-md border border-border px-3 py-2 text-xs" data-testid="ajuda-de-variaveis">
      <summary className="cursor-pointer font-medium text-muted-foreground">{t("Variáveis que você pode usar")}</summary>
      <ul className="mt-2 space-y-1">
        {VARIAVEIS_DISPONIVEIS.map((v) => (
          <li key={v.chave}>
            <code className="rounded-md bg-surface-elevated px-1">{`{{${v.chave}}}`}</code> <span className="text-muted-foreground">{t(v.descricao)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

const TIPOS_DE_ACAO: { id: Acao["tipo"]; rotulo: string }[] = [
  { id: "adicionar_etiqueta", rotulo: "Adicionar etiqueta" },
  { id: "remover_etiqueta", rotulo: "Remover etiqueta" },
  { id: "definir_campo", rotulo: "Definir campo personalizado" },
  { id: "limpar_campo", rotulo: "Limpar campo personalizado" },
  { id: "definir_variavel", rotulo: "Definir variável do fluxo" },
  { id: "iniciar_fluxo", rotulo: "Iniciar outro fluxo" },
  { id: "negocio", rotulo: "Negócio: mover, ganhar ou perder" },
  { id: "atendente", rotulo: "Passar para um atendente" },
  { id: "notificar", rotulo: "Avisar a equipe (Central de avisos)" },
  { id: "comentario_negocio", rotulo: "Comentar no negócio" },
];

const SEM_ESCOLHA = "00000000-0000-4000-8000-000000000000";

function acaoNova(tipo: Acao["tipo"]): Acao {
  switch (tipo) {
    case "adicionar_etiqueta":
    case "remover_etiqueta":
      return { tipo, etiqueta: "nova-etiqueta" };
    case "definir_campo":
      return { tipo, campo: "meu_campo", valor: "" };
    case "limpar_campo":
      return { tipo, campo: "meu_campo" };
    case "definir_variavel":
      return { tipo, nome: "minha_variavel", valor: "" };
    case "iniciar_fluxo":
      return { tipo, fluxo_id: "00000000-0000-4000-8000-000000000000" };
    case "comentario_negocio":
      return { tipo, texto: "Comentário do fluxo" };
    case "notificar":
      return { tipo, titulo: "Aviso do fluxo", mensagem: "" };
    case "atendente":
      return { tipo, user_id: SEM_ESCOLHA };
    case "negocio":
      return { tipo, pipeline_id: SEM_ESCOLHA, stage_id: SEM_ESCOLHA };
  }
}

/** A pessoa da equipe que recebe o contato (só quem atende: o visualizador não aparece). */
function SeletorDeAtendente({ valor, onChange }: { valor: string; onChange(v: string): void }) {
  const t = useT();
  const { data, isLoading } = useAssignableMembers(true);
  return (
    <div className="space-y-1">
      <select className={cn(selectClasse, "w-full")} value={(data ?? []).some((m) => m.user_id === valor) ? valor : SEM_ESCOLHA} aria-label={t("Atendente")} onChange={(e) => onChange(e.target.value)}>
        <option value={SEM_ESCOLHA}>{isLoading ? t("Carregando…") : t("Escolher a pessoa…")}</option>
        {(data ?? []).map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.full_name ?? m.user_id.slice(0, 8)}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">{t("A carteira do contato e as conversas abertas dele que estão com outra pessoa passam para ela. Conversa sem dono fica onde está.")}</p>
    </div>
  );
}

/** O funil e a etapa para onde o negócio do contato vai. Etapa de ganho ou perda fecha o negócio, e a de perda pede o motivo. */
function SeletorDeEtapaDoNegocio({ a, onChange }: { a: Extract<Acao, { tipo: "negocio" }>; onChange(x: Acao): void }) {
  const t = useT();
  const { data, isLoading } = useFunisDoFluxo();
  const funil = (data ?? []).find((f) => f.id === a.pipeline_id);
  const etapa = funil?.etapas.find((e) => e.id === a.stage_id);
  return (
    <div className="space-y-2">
      <select
        className={cn(selectClasse, "w-full")}
        value={funil ? a.pipeline_id : SEM_ESCOLHA}
        aria-label={t("Funil")}
        onChange={(e) => onChange({ ...a, pipeline_id: e.target.value, stage_id: SEM_ESCOLHA, motivo_perda: undefined })}
      >
        <option value={SEM_ESCOLHA}>{isLoading ? t("Carregando…") : t("Escolher o funil…")}</option>
        {(data ?? []).map((f) => (
          <option key={f.id} value={f.id}>
            {f.nome}
          </option>
        ))}
      </select>
      {funil && (
        <select
          className={cn(selectClasse, "w-full")}
          value={etapa ? a.stage_id : SEM_ESCOLHA}
          aria-label={t("Etapa")}
          onChange={(e) => onChange({ ...a, stage_id: e.target.value, motivo_perda: undefined })}
        >
          <option value={SEM_ESCOLHA}>{t("Escolher a etapa…")}</option>
          {funil.etapas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nome}
              {e.tipo === "ganho" ? ` · ${t("ganho")}` : e.tipo === "perdido" ? ` · ${t("perdido")}` : ""}
            </option>
          ))}
        </select>
      )}
      {etapa?.tipo === "perdido" && (
        <Input value={a.motivo_perda ?? ""} maxLength={120} placeholder={t("Motivo da perda")} aria-label={t("Motivo da perda")} onChange={(e) => onChange({ ...a, motivo_perda: e.target.value })} />
      )}
      <p className="text-xs text-muted-foreground">
        {t("Move o negócio aberto do contato para a etapa. Se ele não tem negócio, cria um. Etapa de ganho ou de perda fecha o negócio.")}
      </p>
    </div>
  );
}

/** O fluxo a começar em seguida: qualquer outro fluxo da organização (ele precisa ter o gatilho "Execução manual" e estar no ar). */
function SeletorDeOutroFluxo({ valor, onChange }: { valor: string; onChange(v: string): void }) {
  const t = useT();
  const { data } = useFluxos();
  return (
    <div className="space-y-1">
      <select className={cn(selectClasse, "w-full")} value={valor} aria-label={t("Qual fluxo iniciar")} onChange={(e) => onChange(e.target.value)}>
        <option value="00000000-0000-4000-8000-000000000000">{t("Escolher um fluxo…")}</option>
        {(data ?? []).map((f) => (
          <option key={f.id} value={f.id}>
            {f.nome}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">{t("O outro fluxo precisa estar no ar e ter o gatilho \"Execução manual\".")}</p>
    </div>
  );
}

function PainelDasAcoes({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "acoes" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const mudar = (fn: (l: Acao[]) => Acao[]) => onChange((x) => (x.tipo === "acoes" ? { ...x, lista: fn(x.lista) } : x));
  const trocar = (i: number, a: Acao) => mudar((l) => l.map((o, j) => (j === i ? a : o)));
  return (
    <div className="space-y-3">
      <p className="text-sm">{t("Faz tudo isto, nesta ordem. Se uma ação falhar, as seguintes não rodam e o fluxo segue por \"Se der erro\".")}</p>
      {n.lista.map((a, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-3" data-testid={`acao-${i}`}>
          <div className="flex items-center gap-2">
            <select className={cn(selectClasse, "flex-1")} value={a.tipo} aria-label={t("Tipo de ação")} onChange={(e) => trocar(i, acaoNova(e.target.value as Acao["tipo"]))}>
              {TIPOS_DE_ACAO.map((ta) => (
                <option key={ta.id} value={ta.id}>
                  {t(ta.rotulo)}
                </option>
              ))}
            </select>
            {n.lista.length > 1 && (
              <Button type="button" variant="ghost" size="icon" aria-label={t("Tirar a ação")} onClick={() => mudar((l) => l.filter((_, j) => j !== i))}>
                <Trash size={14} aria-hidden />
              </Button>
            )}
          </div>
          {(a.tipo === "adicionar_etiqueta" || a.tipo === "remover_etiqueta") && <SeletorDeEtiqueta valor={a.etiqueta} remover={a.tipo === "remover_etiqueta"} onChange={(v) => trocar(i, { ...a, etiqueta: v })} />}
          {(a.tipo === "definir_campo" || a.tipo === "limpar_campo") && <SeletorDeCampo valor={a.campo} limpar={a.tipo === "limpar_campo"} onChange={(v) => trocar(i, { ...a, campo: v })} />}
          {a.tipo === "comentario_negocio" && (
            <div className="space-y-1">
              <CampoDeTextoComVariaveis multilinha valor={a.texto} maxLength={500} rows={3} aria-label={t("Texto do comentário")} placeholder={t("O que registrar no negócio. Use {{nome}} para personalizar.")} onChange={(v) => trocar(i, { ...a, texto: v })} />
              <p className="text-xs text-muted-foreground">{t("Vira uma nota na linha do tempo do negócio aberto do contato. Se ele não tiver negócio aberto, o passo falha.")}</p>
            </div>
          )}
          {a.tipo === "notificar" && (
            <div className="space-y-2">
              <CampoDeTextoComVariaveis valor={a.titulo} maxLength={80} placeholder={t("Título do aviso")} aria-label={t("Título do aviso")} onChange={(v) => trocar(i, { ...a, titulo: v })} />
              <CampoDeTextoComVariaveis multilinha valor={a.mensagem} maxLength={400} rows={3} placeholder={t("Mensagem (opcional). Use {{nome}} para personalizar.")} aria-label={t("Mensagem do aviso")} onChange={(v) => trocar(i, { ...a, mensagem: v })} />
              <p className="text-xs text-muted-foreground">{t("O aviso aparece na Central de avisos da equipe, com um atalho para o contato. Nada é enviado para fora.")}</p>
            </div>
          )}
          {a.tipo === "atendente" && <SeletorDeAtendente valor={a.user_id} onChange={(v) => trocar(i, { ...a, user_id: v })} />}
          {a.tipo === "negocio" && <SeletorDeEtapaDoNegocio a={a} onChange={(x) => trocar(i, x)} />}
          {a.tipo === "iniciar_fluxo" && <SeletorDeOutroFluxo valor={a.fluxo_id} onChange={(v) => trocar(i, { ...a, fluxo_id: v })} />}
          {a.tipo === "definir_variavel" && <Input value={a.nome} maxLength={60} aria-label={t("Nome da variável")} onChange={(e) => trocar(i, { ...a, nome: e.target.value })} />}
          {(a.tipo === "definir_campo" || a.tipo === "definir_variavel") && <CampoDeTextoComVariaveis valor={a.valor} maxLength={300} placeholder={t("Valor, com variáveis")} aria-label={t("Valor")} onChange={(v) => trocar(i, { ...a, valor: v })} />}
        </div>
      ))}
      {n.lista.length < 20 && (
        <Button type="button" variant="outline" size="sm" onClick={() => mudar((l) => [...l, acaoNova("adicionar_etiqueta")])}>
          <Plus size={14} aria-hidden />
          <span>{t("Adicionar ação")}</span>
        </Button>
      )}
      <AjudaDeVariaveis />
    </div>
  );
}

function PainelDoSorteio({ n, onChange }: { n: Extract<NoDoFluxo, { tipo: "randomizador" }>; onChange(m: (n: NoDoFluxo) => NoDoFluxo): void }) {
  const t = useT();
  const soma = n.ramos.reduce((s, r) => s + r.percentual, 0);
  const mudar = (id: string, p: Partial<{ nome: string; percentual: number }>) =>
    onChange((x) => (x.tipo === "randomizador" ? { ...x, ramos: x.ramos.map((r) => (r.id === id ? { ...r, ...p } : r)) } : x));
  return (
    <div className="space-y-3">
      <p className="text-sm">{t("Divide as pessoas entre os caminhos, ao acaso. Ao adicionar um caminho, os 100% se dividem por igual; depois você ajusta.")}</p>
      {n.ramos.map((r) => (
        <div key={r.id} className="flex items-center gap-2">
          <Input value={r.nome} maxLength={40} aria-label={t("Nome do caminho")} onChange={(e) => mudar(r.id, { nome: e.target.value })} />
          <Input type="number" min={0} max={100} className="w-20" value={r.percentual} aria-label={`${t("Percentual")} ${r.nome}`} onChange={(e) => mudar(r.id, { percentual: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
          <span className="text-sm">%</span>
          {n.ramos.length > 2 && (
            <Button type="button" variant="ghost" size="icon" aria-label={t("Remover caminho")} onClick={() =>
                onChange((x) => {
                  if (x.tipo !== "randomizador") return x;
                  const resto = x.ramos.filter((o) => o.id !== r.id);
                  const partes = dividirIgual(resto.length);
                  return { ...x, ramos: resto.map((o, i) => ({ ...o, percentual: partes[i]! })) };
                })
              }>
              <Trash size={14} aria-hidden />
            </Button>
          )}
        </div>
      ))}
      <p className={cn("text-xs", soma === 100 ? "text-muted-foreground" : "text-error-fg")} role="status">
        {soma === 100 ? t("Somam 100%.") : `${t("Precisam somar 100%; hoje somam")} ${soma}%.`}
      </p>
      {n.ramos.length < 30 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange((x) => {
              if (x.tipo !== "randomizador") return x;
              const usados = new Set(x.ramos.map((r) => r.id));
              let k = 1;
              while (usados.has(`r${k}`)) k++;
              // Cada caminho novo divide os 100% por igual entre todos; o ajuste fino fica com a pessoa.
              const novos = [...x.ramos, { id: `r${k}`, nome: x.ramos.length < 26 ? String.fromCharCode(65 + x.ramos.length) : `Caminho ${x.ramos.length + 1}`, percentual: 0 }];
              const partes = dividirIgual(novos.length);
              return { ...x, ramos: novos.map((r, i) => ({ ...r, percentual: partes[i]! })) };
            })
          }
        >
          <Plus size={14} aria-hidden />
          <span>{t("Adicionar caminho")}</span>
        </Button>
      )}
    </div>
  );
}

/* ─────────────────────────────  o painel  ───────────────────────────── */

export interface PropsDoPainel {
  alvo: { tipo: "gatilho"; gatilhos: Gatilho[] } | { tipo: "no"; n: NoDoFluxo };
  onNo(id: string, m: (n: NoDoFluxo) => NoDoFluxo): void;
  onGatilho(id: string, m: (g: Gatilho) => Gatilho): void;
  /** Acrescenta um gatilho ao node (todos seguem o mesmo caminho). */
  onAdicionarGatilho(): void;
  /** Tira um gatilho (o último não se tira). */
  onRemoverGatilho(id: string): void;
  onRemover(id: string): void;
  onFechar(): void;
  /** O último gatilho não se remove. */
  podeRemover: boolean;
  /** As contas do Instagram conectadas, para o gatilho escolher. */
  contas: ContaDoFluxo[];
  /** O fluxo aberto: o gatilho Webhook mostra a URL e as entregas DELE. */
  fluxoId: string;
  /** Os passos do fluxo: o botão "Inserir variável" oferece as variáveis definidas e as respostas de URL deles. */
  nos?: readonly NoDoFluxo[];
}

export function PainelDoNo({ alvo, onNo, onGatilho, onAdicionarGatilho, onRemoverGatilho, onRemover, onFechar, podeRemover, contas, fluxoId, nos = [] }: PropsDoPainel) {
  const t = useT();
  const [confirmando, setConfirmando] = useState(false);
  const variaveis = useMemo(() => variaveisDoFluxo(nos), [nos]);
  const id = alvo.tipo === "gatilho" ? alvo.gatilhos[0]!.id : alvo.n.id;
  const v = VISUAL[alvo.tipo === "gatilho" ? "gatilho" : alvo.n.tipo];
  const mudarNo = (m: (n: NoDoFluxo) => NoDoFluxo) => onNo(id, m);

  return (
    <aside className="flex h-full w-full flex-col border-l border-border bg-surface" aria-label={t("Configuração do passo")} data-testid="painel-do-no">
      <header className={cn("flex items-center justify-between gap-2 px-4 py-3", v.chip)}>
        <span className="flex items-center gap-2 text-sm font-semibold">
          <v.Icone size={18} aria-hidden />
          {t(v.rotulo)}
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Fechar painel")} onClick={onFechar}>
          <X size={16} aria-hidden />
        </Button>
      </header>
      <ContextoDeVariaveis.Provider value={variaveis}>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {alvo.tipo === "gatilho" && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">{t("Qualquer um destes gatilhos inicia o mesmo caminho.")}</p>
            {alvo.gatilhos.map((g, i) => (
              <div key={g.id} className="space-y-3 rounded-lg border border-border p-3" data-testid={`gatilho-${g.id}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{`${t("Gatilho")} ${i + 1}`}</span>
                  {alvo.gatilhos.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" aria-label={`${t("Remover este gatilho")} ${i + 1}`} onClick={() => onRemoverGatilho(g.id)}>
                      <Trash size={14} aria-hidden />
                    </Button>
                  )}
                </div>
                <PainelDoGatilho g={g} contas={contas} fluxoId={fluxoId} onChange={(m) => onGatilho(g.id, m)} />
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={onAdicionarGatilho}>
              <Plus size={14} aria-hidden />
              <span>{t("Adicionar gatilho")}</span>
            </Button>
          </div>
        )}
        {alvo.tipo === "no" && alvo.n.tipo === "mensagem" && <PainelDaMensagem n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "responder_comentario" && <PainelDaResposta n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "condicao" && <PainelDaCondicao n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "esperar" && <PainelDaEspera n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "etiquetar" && <PainelDaEtiqueta n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "randomizador" && <PainelDoSorteio n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "acoes" && <PainelDasAcoes n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "definir_campo" && <PainelDoCampo n={alvo.n} onChange={mudarNo} />}
        {alvo.tipo === "no" && alvo.n.tipo === "http" && <PainelDoHttp n={alvo.n} onChange={mudarNo} />}
      </div>
      </ContextoDeVariaveis.Provider>
      {podeRemover && alvo.tipo === "no" && (
        <footer className="border-t border-border p-3">
          {confirmando ? (
            <div className="flex items-center gap-2">
              <Button type="button" variant="destructive" size="sm" onClick={() => onRemover(id)}>
                {t("Confirmar remoção")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmando(false)}>
                {t("Cancelar")}
              </Button>
            </div>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmando(true)}>
              <Trash size={14} aria-hidden />
              <span>{t("Remover este passo")}</span>
            </Button>
          )}
        </footer>
      )}
    </aside>
  );
}
