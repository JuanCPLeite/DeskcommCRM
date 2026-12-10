"use client";
/**
 * O canvas de um fluxo. O `Fluxo` (o JSON do formato) é a ÚNICA fonte: cada gesto passa por uma função de
 * `lib/fluxos/ui/editar.ts` que devolve o `Fluxo` seguinte, e o que o React Flow mostra é derivado dele. O
 * rascunho é salvo sozinho depois de um instante; publicar valida o grafo inteiro e diz, em frases, o que falta.
 */
import {
  applyNodeChanges,
  Background,
  ControlButton,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type FinalConnectionState,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAtivarFluxo, useContadores, useContasDoFluxo, useExecucoes, usePublicarFluxo, useReiniciarExecucao, useSalvarRascunho } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { ApiError } from "@/lib/api/types";
import { avisosDeCanal, canaisDoFluxo, type Canal } from "@/lib/fluxos/canais";
import { lerFluxo, type Fluxo, type TipoDeNo } from "@/lib/fluxos/schema";
import {
  adicionarGatilho,
  adicionarPasso,
  adicionarPassoSolto,
  atualizarGatilho,
  atualizarNo,
  avisosDoFluxo,
  desligar,
  ligar,
  moverNo,
  organizar,
  removerNo,
  duplicarPasso,
} from "@/lib/fluxos/ui/editar";
import { fluxoParaCanvas, type NoDoCanvas } from "@/lib/fluxos/ui/grafo-para-canvas";
import { ArrowLeft, DownloadSimple, Play, Plus, Trash, TreeStructure } from "@/lib/ui/icons";

import { TODOS_OS_GATILHOS } from "@/lib/fluxos/relatorio";

import { ContextoDoCanvasCtx, type AbaDoLog } from "./contexto";
import { EscolhaDoPasso, ListaDePassos } from "./EscolhaDoPasso";
import { NoDoFluxo } from "./NoDoFluxo";
import { VISUAL } from "./visual";
import { PainelDoNo } from "./PainelDoNo";
import { RelatorioDoNo } from "./RelatorioDoNo";
import { SimuladorDeFluxo } from "./SimuladorDeFluxo";

const nodeTypes = { fluxo: NoDoFluxo };

export interface PropsDoCanvas {
  id: string;
  fluxoInicial: Fluxo;
  ativo: boolean;
  versao: number;
}

function problemasDoErro(e: unknown): string[] {
  if (e instanceof ApiError) {
    const p = (e.details as { problemas?: unknown } | undefined)?.problemas;
    return Array.isArray(p) ? p.map(String) : [e.message];
  }
  return [e instanceof Error ? e.message : String(e)];
}

const ROTULO_DO_ESTADO: Record<string, string> = {
  rodando: "Rodando",
  esperando: "Esperando",
  concluida: "Concluída",
  falhou: "Falhou",
  cancelada: "Cancelada",
};

function Execucoes({ id, nomesDosNos }: { id: string; nomesDosNos: Record<string, string> }) {
  const t = useT();
  const q = useExecucoes(id);
  const reiniciar = useReiniciarExecucao(id);
  const [aberta, setAberta] = useState<string | null>(null);
  const lista = q.data ?? [];
  const nome = (no: string) => nomesDosNos[no] ?? no;
  return (
    <div className="flex h-full flex-col border-l border-border bg-surface" data-testid="painel-de-execucoes">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="text-sm font-semibold">{t("Execuções recentes")}</p>
      </div>
      <ul className="flex-1 space-y-2 overflow-y-auto p-3">
        {lista.length === 0 && <li className="text-sm text-muted-foreground">{t("Ninguém passou por este fluxo ainda.")}</li>}
        {lista.map((e) => (
          <li key={e.id} className="rounded-md border border-border text-sm">
            <button type="button" className="flex w-full items-center justify-between gap-2 p-2 text-left" onClick={() => setAberta(aberta === e.id ? null : e.id)} aria-expanded={aberta === e.id}>
              <span className="min-w-0">
                <span className="block truncate font-medium">{e.contato_nome ?? t("Contato")}</span>
                <span className="block text-xs text-muted-foreground">{e.iniciada_em ? new Date(e.iniciada_em).toLocaleString() : ""}</span>
              </span>
              <Badge variant={e.estado === "falhou" ? "error" : e.estado === "concluida" ? "success" : e.estado === "esperando" ? "info" : "neutral"}>{t(ROTULO_DO_ESTADO[e.estado] ?? e.estado)}</Badge>
            </button>
            {e.motivo && <p className="break-words px-2 pb-2 text-xs text-error-fg">{e.motivo}</p>}
            {aberta === e.id && (
              <div className="space-y-2 border-t border-border p-2" data-testid="caminho-da-execucao">
                <p className="text-xs font-medium text-muted-foreground">{t("Por onde foi")}</p>
                <ol className="space-y-1">
                  {e.historico.length === 0 && <li className="text-xs text-muted-foreground">{t("Ainda sem passos.")}</li>}
                  {e.historico.map((p, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs">
                      <span className={p.estado === "falhou" ? "text-error-fg" : p.estado === "esperando" ? "text-info-fg" : "text-success-fg"}>
                        {p.estado === "falhou" ? "✕" : p.estado === "esperando" ? "…" : "✓"}
                      </span>
                      <span className="min-w-0">
                        <span className="font-medium">{nome(p.no)}</span>
                        {p.detalhe && <span className="block break-words text-muted-foreground">{p.detalhe}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
                {e.estado === "falhou" && (
                  <Button size="sm" variant="outline" onClick={() => reiniciar.mutate(e.id)} disabled={reiniciar.isPending}>
                    {t("Tentar de novo")}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Canvas({ id, fluxoInicial, ativo, versao }: PropsDoCanvas) {
  const t = useT();
  const [f, setF] = useState<Fluxo>(fluxoInicial);
  const [sujo, setSujo] = useState(false);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [problemas, setProblemas] = useState<string[] | null>(null);
  const [verExecucoes, setVerExecucoes] = useState(false);
  const [testando, setTestando] = useState(false);
  const salvar = useSalvarRascunho(id);
  const publicarM = usePublicarFluxo(id);
  const ativarM = useAtivarFluxo();
  const contasQ = useContasDoFluxo();
  const contadoresQ = useContadores(id);
  const [filtroNo, setFiltroNo] = useState<string | null>(null);
  const [abaDoLog, setAbaDoLog] = useState<AbaDoLog>("entraram");
  // O menu da linha clicada: excluir a conexão entre dois nodes.
  const [arestaMenu, setArestaMenu] = useState<{ de: string; porta: string; x: number; y: number } | null>(null);
  const contasDaOrg = useMemo(() => contasQ.data ?? [], [contasQ.data]);
  const mapaDeContas = useMemo(() => Object.fromEntries(contasDaOrg.map((c) => [c.ig_id, c.username])), [contasDaOrg]);
  const canalDaConta = useMemo(() => Object.fromEntries(contasDaOrg.map((c) => [c.ig_id, c.canal])) as Record<string, Canal>, [contasDaOrg]);
  const { fitView, screenToFlowPosition } = useReactFlow();
  // O menu que abre quando se solta uma ligação no vazio: de qual saída veio e onde aparece na tela.
  const [soltou, setSoltou] = useState<{ de: string; porta: string; x: number; y: number } | null>(null);

  const mudar = useCallback((fn: (anterior: Fluxo) => Fluxo) => {
    setF((anterior) => fn(anterior));
    setSujo(true);
  }, []);

  const base = useMemo(() => fluxoParaCanvas(f), [f]);
  const [nodes, setNodes] = useState<NoDoCanvas[]>(base.nodes);
  useEffect(() => {
    setNodes(base.nodes.map((n) => ({ ...n, selected: n.id === selecionado })));
  }, [base.nodes, selecionado]);

  const edges = useMemo(
    () => base.edges.map((e) => ({ ...e, style: e.data?.erro ? { stroke: "#ef4444", strokeDasharray: "6 4" } : undefined })),
    [base.edges],
  );
  const canaisAtuais = useMemo(() => canaisDoFluxo(f, contasDaOrg), [f, contasDaOrg]);
  const avisos = useMemo(() => {
    const base = avisosDoFluxo(f);
    for (const [no, lista] of Object.entries(avisosDeCanal(f, contasDaOrg))) base[no] = [...(base[no] ?? []), ...lista];
    return base;
  }, [f, contasDaOrg]);

  // O rascunho é salvo sozinho, um instante depois da última mudança, e só quando tem a FORMA certa: uma
  // mudança pela metade (percentuais que não somam 100) fica na tela, avisada, sem virar 422 a cada tecla.
  const forma = useMemo(() => lerFluxo(f), [f]);
  const naoSalvo = sujo && !forma.ok ? (forma.problemas[0] ?? t("O fluxo tem problemas.")) : null;
  useEffect(() => {
    if (!sujo || !forma.ok) return;
    const h = setTimeout(() => {
      salvar.mutate(f, { onSuccess: () => setSujo(false) });
    }, 1200);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `salvar` é estável o bastante; refazer o timer a cada render o adiaria para sempre
  }, [f, sujo, forma.ok]);

  const adicionar = useCallback(
    (de: string, porta: string, tipo: TipoDeNo) => {
      const r = adicionarPasso(f, de, porta, tipo);
      setF(r.fluxo);
      setSujo(true);
      setSelecionado(r.id);
    },
    [f],
  );
  const duplicar = useCallback(
    (rid: string) => {
      const r = duplicarPasso(f, rid);
      if (!r) return;
      setF(r.fluxo);
      setSujo(true);
      setSelecionado(r.id);
    },
    [f],
  );
  const remover = useCallback(
    (rid: string) => {
      mudar((fl) => removerNo(fl, rid));
      setSelecionado(null);
    },
    [mudar],
  );
  const verLog = useCallback((no: string, aba: AbaDoLog = "entraram") => {
    setFiltroNo(no);
    setAbaDoLog(aba);
    setVerExecucoes(true);
    setSelecionado(null);
  }, []);
  const contexto = useMemo(
    () => ({ ligacoes: f.ligacoes, avisos, adicionar, contas: mapaDeContas, gatilhos: f.gatilhos, canaisDoFluxo: canaisAtuais, canalDaConta, remover, duplicar, contadores: contadoresQ.data?.contadores ?? {}, verLog }),
    [f.ligacoes, avisos, adicionar, mapaDeContas, f.gatilhos, canaisAtuais, canalDaConta, remover, duplicar, contadoresQ.data?.contadores, verLog],
  );
  const nomesDosNos = useMemo(() => Object.fromEntries(f.nos.map((n) => [n.id, t(VISUAL[n.tipo].rotulo)])), [f.nos, t]);

  const onNodesChange = useCallback(
    (changes: NodeChange<NoDoCanvas>[]) => {
      // A remoção só vale quando o `Fluxo` aceita (o último gatilho não sai): ela volta pelo estado, não pela mudança local.
      setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== "remove" && c.type !== "select"), ns));
      const removidos = changes.filter((c) => c.type === "remove").map((c) => c.id);
      if (removidos.length > 0) mudar((fl) => removidos.reduce((acc, nid) => removerNo(acc, nid), fl));
    },
    [mudar],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      for (const c of changes) {
        if (c.type !== "remove") continue;
        const e = base.edges.find((x) => x.id === c.id);
        if (e?.sourceHandle) mudar((fl) => desligar(fl, e.source, e.sourceHandle!));
      }
    },
    [base.edges, mudar],
  );
  const onConnect = useCallback(
    (c: Connection) => {
      if (c.source && c.sourceHandle && c.target) mudar((fl) => ligar(fl, c.source, c.sourceHandle!, c.target));
    },
    [mudar],
  );

  // Puxar a ligação de uma saída e soltar no vazio abre a escolha do passo ali mesmo (o mesmo menu do +).
  const onConnectEnd = useCallback((evento: MouseEvent | TouchEvent, estado: FinalConnectionState) => {
    if (estado.isValid || !estado.fromNode || estado.fromHandle?.type !== "source" || !estado.fromHandle.id) return;
    const ponto = "changedTouches" in evento ? evento.changedTouches[0] : evento;
    if (!ponto) return;
    setSoltou({ de: estado.fromNode.id, porta: estado.fromHandle.id, x: ponto.clientX, y: ponto.clientY });
  }, []);

  const adicionarSolto = useCallback(
    (tipo: TipoDeNo) => {
      // No meio da tela, com um deslocamento por passo para dois seguidos não nascerem um em cima do outro.
      const centro = screenToFlowPosition({ x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 - 120 });
      const r = adicionarPassoSolto(f, tipo, { x: centro.x + f.nos.length * 18, y: centro.y + f.nos.length * 18 });
      setF(r.fluxo);
      setSujo(true);
      setSelecionado(r.id);
      setVerExecucoes(false);
    },
    [f, screenToFlowPosition],
  );
  const organizarFluxo = useCallback(() => {
    setF((anterior) => organizar(anterior));
    setSujo(true);
    // Depois que os cartões chegam ao lugar novo, o enquadramento acompanha.
    setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1, duration: 300 }), 60);
  }, [fitView]);

  async function publicar() {
    setProblemas(null);
    try {
      const lido = lerFluxo(f);
      if (!lido.ok) {
        setProblemas(lido.problemas);
        return;
      }
      if (sujo) {
        await salvar.mutateAsync(f);
        setSujo(false);
      }
      const v = await publicarM.mutateAsync();
      toast.success(`${t("Publicado: versão")} ${v}`);
    } catch (e) {
      setProblemas(problemasDoErro(e));
    }
  }

  // Os gatilhos são UM node (o do primeiro gatilho): abrir esse node abre a lista de todos.
  const gatilhoAberto = selecionado && selecionado === f.gatilhos[0]?.id ? f.gatilhos : undefined;
  const noAberto = selecionado ? f.nos.find((n) => n.id === selecionado) : undefined;
  const painelAberto = Boolean(gatilhoAberto ?? noAberto);
  const publicado = versao > 0;

  return (
    <ContextoDoCanvasCtx.Provider value={contexto}>
      <div className="flex h-[calc(100dvh-4rem)] min-h-[560px] flex-col" data-testid="canvas-de-fluxo">
        <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/app/fluxos">
              <ArrowLeft size={14} aria-hidden />
              <span>{t("Fluxos")}</span>
            </Link>
          </Button>
          <Input
            className="max-w-xs font-medium"
            value={f.nome}
            maxLength={80}
            aria-label={t("Nome do fluxo")}
            onChange={(e) => mudar((fl) => ({ ...fl, nome: e.target.value }))}
          />
          <span className="text-xs text-muted-foreground" role="status" data-testid="estado-do-salvamento">
            {naoSalvo ? `${t("Não salvo")}: ${naoSalvo}` : salvar.isPending ? t("Salvando…") : sujo ? t("Alterações não salvas") : t("Salvo")}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setTestando(true)} data-testid="testar-fluxo">
              <Play size={14} aria-hidden />
              <span>{t("Testar")}</span>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/v1/fluxos/${id}/exportar`}>
                <DownloadSimple size={14} aria-hidden />
                <span>{t("Exportar")}</span>
              </a>
            </Button>
            <Button variant="outline" size="sm" onClick={() => { setFiltroNo(null); setVerExecucoes((v) => !v); }} aria-pressed={verExecucoes}>
              {t("Execuções")}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={ativo} disabled={!publicado || ativarM.isPending} onCheckedChange={(v) => ativarM.mutate({ id, ativo: v })} aria-label={t("No ar")} />
              <span>{ativo ? t("No ar") : publicado ? t("Desligado") : t("Rascunho")}</span>
            </label>
            <Button size="sm" onClick={() => void publicar()} disabled={publicarM.isPending || salvar.isPending}>
              {t("Publicar")}
            </Button>
          </div>
        </header>

        {problemas && (
          <div className="border-b border-border bg-warning-bg px-4 py-2 text-sm text-warning-fg" role="alert" data-testid="problemas-da-publicacao">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{t("O fluxo ainda não pode ser publicado:")}</p>
                <ul className="list-disc pl-5">
                  {problemas.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setProblemas(null)}>
                {t("Fechar")}
              </Button>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onConnectEnd={onConnectEnd}
              onNodeClick={(_e, n) => {
                setSelecionado(n.id);
                setVerExecucoes(false);
              }}
              onNodeDragStop={(_e, n) => mudar((fl) => moverNo(fl, n.id, n.position.x, n.position.y))}
              onPaneClick={() => {
                setSelecionado(null);
                setArestaMenu(null);
                setSoltou(null);
                setVerExecucoes(false);
              }}
              onEdgeClick={(e, aresta) => aresta.sourceHandle && setArestaMenu({ de: aresta.source, porta: aresta.sourceHandle, x: e.clientX, y: e.clientY })}
              fitView
              fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
              minZoom={0.25}
              proOptions={{ hideAttribution: true }}
              deleteKeyCode={["Backspace", "Delete"]}
            >
              <Background gap={20} />
              <Panel position="top-right">
                <EscolhaDoPasso
                  canais={canaisAtuais}
                  titulo={t("Adicionar ao fluxo")}
                  onEscolher={adicionarSolto}
                  onEscolherGatilho={() => {
                    mudar(adicionarGatilho);
                    setSelecionado(f.gatilhos[0]?.id ?? null);
                    setVerExecucoes(false);
                  }}
                >
                  <button
                    type="button"
                    title={t("Adicionar ao fluxo")}
                    aria-label={t("Adicionar ao fluxo")}
                    data-testid="adicionar-ao-fluxo"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-popover text-accent shadow-md hover:bg-surface-elevated"
                  >
                    <Plus size={20} weight="bold" aria-hidden />
                  </button>
                </EscolhaDoPasso>
              </Panel>
              <Controls showInteractive={false} position="top-right" style={{ top: "50%", bottom: "auto", transform: "translateY(-50%)" }}>
                <ControlButton onClick={organizarFluxo} title={t("Organizar o fluxo")} aria-label={t("Organizar o fluxo")} data-testid="organizar-fluxo">
                  <TreeStructure aria-hidden />
                </ControlButton>
              </Controls>
              <MiniMap pannable zoomable className="!hidden md:!block" />
            </ReactFlow>
          </div>
          {verExecucoes ? (
            <div className="w-[380px] shrink-0">
              {filtroNo ? (
                <RelatorioDoNo
                  fluxoId={id}
                  no={filtroNo}
                  titulo={filtroNo === TODOS_OS_GATILHOS ? t("Todos os gatilhos") : (nomesDosNos[filtroNo] ?? f.gatilhos.find((g) => g.id === filtroNo)?.tipo ?? filtroNo)}
                  aba={abaDoLog}
                  onAba={setAbaDoLog}
                  contador={contadoresQ.data?.contadores[filtroNo]}
                  nomesDosNos={nomesDosNos}
                  truncado={contadoresQ.data?.truncado ?? false}
                  onVerTodas={() => setFiltroNo(null)}
                />
              ) : (
                <Execucoes id={id} nomesDosNos={nomesDosNos} />
              )}
            </div>
          ) : painelAberto ? (
            <div className={gatilhoAberto ? "order-first w-[400px] shrink-0" : "w-[400px] shrink-0"}>
              <PainelDoNo
                alvo={gatilhoAberto ? { tipo: "gatilho", gatilhos: gatilhoAberto } : { tipo: "no", n: noAberto! }}
                onNo={(nid, m) => mudar((fl) => atualizarNo(fl, nid, m))}
                onGatilho={(gid, m) => mudar((fl) => atualizarGatilho(fl, gid, m))}
                onAdicionarGatilho={() => mudar(adicionarGatilho)}
                onRemoverGatilho={(gid) => mudar((fl) => removerNo(fl, gid))}
                onRemover={(rid) => {
                  mudar((fl) => removerNo(fl, rid));
                  setSelecionado(null);
                }}
                onFechar={() => setSelecionado(null)}
                podeRemover={!gatilhoAberto || f.gatilhos.length > 1}
                contas={contasDaOrg}
                fluxoId={id}
                nos={f.nos}
              />
            </div>
          ) : null}
        </div>
      </div>
      {testando && <SimuladorDeFluxo fluxo={f} aberto={testando} onFechar={() => setTestando(false)} />}
      {arestaMenu && (
        <div className="fixed inset-0 z-50" onClick={() => setArestaMenu(null)} role="presentation">
          <div
            className="absolute rounded-full border bg-popover p-1 text-popover-foreground shadow-md"
            style={{ left: Math.min(arestaMenu.x - 16, window.innerWidth - 48), top: Math.min(arestaMenu.y - 16, window.innerHeight - 48) }}
            onClick={(e) => e.stopPropagation()}
            data-testid="menu-da-conexao"
          >
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-full text-error-fg hover:bg-error-bg"
              title={t("Excluir conexão")}
              aria-label={t("Excluir conexão")}
              onClick={() => {
                mudar((fl) => desligar(fl, arestaMenu.de, arestaMenu.porta));
                setArestaMenu(null);
              }}
            >
              <Trash size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}
      {soltou && (
        <div className="fixed inset-0 z-50" onClick={() => setSoltou(null)} onKeyDown={(e) => e.key === "Escape" && setSoltou(null)} role="presentation">
          <div
            className="absolute w-72 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
            style={{ left: Math.min(soltou.x, window.innerWidth - 300), top: Math.min(soltou.y, window.innerHeight - 380) }}
            onClick={(e) => e.stopPropagation()}
            data-testid="menu-de-soltar"
          >
            <ListaDePassos
              canais={canaisAtuais}
              onEscolher={(tipo) => {
                adicionar(soltou.de, soltou.porta, tipo);
                setSoltou(null);
              }}
            />
          </div>
        </div>
      )}
    </ContextoDoCanvasCtx.Provider>
  );
}

export function CanvasDeFluxo(props: PropsDoCanvas) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
