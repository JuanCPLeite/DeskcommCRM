"use client";
/**
 * A lista de Fluxos: o que cada fluxo é, se está no ar e o que dá para fazer com ele.
 *
 * Criar abre o canvas na hora. Importar lê um arquivo JSON exportado e mostra, quando ele não serve, o
 * CAMINHO de cada problema (não um "arquivo inválido" mudo). Um fluxo só vai ao ar depois de PUBLICADO: ligar
 * um fluxo que nunca foi publicado é recusado pela API e a tela diz o que fazer.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { EmptyState } from "@/components/empty";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { GATILHO_VISUAL, VISUAL } from "@/components/fluxos/visual";
import { useApagarPasta, useArquivarFluxo, useAtivarFluxo, useCriarFluxo, useContasDoFluxo, useCriarPasta, useDuplicarFluxo, useFluxos, useImportarFluxo, useMoverFluxo, usePastasDeFluxos, useRenomearFluxo, useRenomearPasta, type FluxoDaLista, type PastaDeFluxo } from "@/hooks/fluxos/useFluxos";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { ApiError } from "@/lib/api/types";
import { filtrarFluxos, haFiltroAtivo, SEM_FILTROS, type FiltrosDaLista } from "@/lib/fluxos/busca-da-lista";
import { CANAIS, ROTULO_DO_CANAL } from "@/lib/fluxos/canais";
import { TIPOS_DE_GATILHO } from "@/lib/fluxos/schema";
import type { ResumoDoFluxo } from "@/lib/fluxos/relatorio";
import { Copy, DotsThree, DownloadSimple, FlowArrow, FolderSimple, FolderSimplePlus, MagnifyingGlass, PencilSimple, Plus, Trash, UploadSimple } from "@/lib/ui/icons";

function problemasDoErro(e: unknown): string[] {
  if (e instanceof ApiError) {
    const p = (e.details as { problemas?: unknown } | undefined)?.problemas;
    if (Array.isArray(p)) return p.map(String);
    return [e.message];
  }
  return [e instanceof Error ? e.message : String(e)];
}

function ResumoDoCard({ resumo }: { resumo: ResumoDoFluxo }) {
  const t = useT();
  if (resumo.entraram === 0) {
    return <p className="mt-2 text-xs text-muted-foreground">{t("Ninguém passou por este fluxo ainda.")}</p>;
  }
  const taxa = resumo.taxa_continuaram === null ? "—" : `${Math.round(resumo.taxa_continuaram * 100)}%`;
  const itens: { rotulo: string; valor: string | number; dica?: string }[] = [
    { rotulo: t("Entraram"), valor: resumo.entraram },
    { rotulo: t("Continuaram"), valor: taxa, dica: t("Das pessoas que chegaram a uma espera (clique, resposta ou prazo), quantas seguiram em frente.") },
    { rotulo: t("Concluíram"), valor: resumo.concluidas },
    { rotulo: t("Esperando"), valor: resumo.esperando },
    { rotulo: t("Falharam"), valor: resumo.falhas },
  ];
  return (
    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs" data-testid="resumo-do-fluxo">
      {itens.map((i) => (
        <div key={i.rotulo} className="flex items-baseline gap-1" title={i.dica}>
          <dd className="font-semibold tabular-nums">{i.valor}</dd>
          <dt className="text-muted-foreground">{i.rotulo}</dt>
        </div>
      ))}
    </dl>
  );
}

function ChipDePasta({ ativo, onClick, rotulo, contagem, comIcone }: { ativo: boolean; onClick: () => void; rotulo: string; contagem: number; comIcone?: boolean }) {
  return (
    <Button variant={ativo ? "secondary" : "ghost"} size="sm" onClick={onClick} aria-pressed={ativo}>
      {comIcone && <FolderSimple size={16} aria-hidden />}
      <span className="max-w-40 truncate">{rotulo}</span>
      <span className="text-xs tabular-nums text-muted-foreground">{contagem}</span>
    </Button>
  );
}

export function ListaDeFluxos() {
  const t = useT();
  const idioma = useTagDeIdioma();
  const router = useRouter();
  const q = useFluxos();
  const criar = useCriarFluxo();
  const importar = useImportarFluxo();
  const ativar = useAtivarFluxo();
  const arquivar = useArquivarFluxo();
  const duplicar = useDuplicarFluxo();
  const pastasQ = usePastasDeFluxos();
  const contasQ = useContasDoFluxo();
  const [filtros, setFiltros] = useState<FiltrosDaLista>(SEM_FILTROS);
  const criarPasta = useCriarPasta();
  const renomearPasta = useRenomearPasta();
  const apagarPasta = useApagarPasta();
  const mover = useMoverFluxo();
  // "todas" = sem filtro; "sem" = fluxos fora de qualquer pasta; senão, o id da pasta.
  const [pastaAtual, setPastaAtual] = useState<string>("todas");
  const [novaPastaAberta, setNovaPastaAberta] = useState(false);
  const [pastaParaRenomear, setPastaParaRenomear] = useState<PastaDeFluxo | null>(null);
  const [pastaParaApagar, setPastaParaApagar] = useState<PastaDeFluxo | null>(null);
  const [paraMover, setParaMover] = useState<FluxoDaLista | null>(null);
  const [destinoDaMudanca, setDestinoDaMudanca] = useState<string>("sem");
  const [nomeDaPasta, setNomeDaPasta] = useState("");
  const renomear = useRenomearFluxo();
  const [paraDuplicar, setParaDuplicar] = useState<FluxoDaLista | null>(null);
  const [paraRenomear, setParaRenomear] = useState<FluxoDaLista | null>(null);
  const [nomeDoDialogo, setNomeDoDialogo] = useState("");
  const [novoAberto, setNovoAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [problemas, setProblemas] = useState<string[] | null>(null);
  const [paraArquivar, setParaArquivar] = useState<FluxoDaLista | null>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  async function criarEAbrir() {
    const n = nome.trim();
    if (!n) return;
    const id = await criar.mutateAsync(n);
    // Criado com uma pasta aberta: o fluxo já nasce nela.
    if (pastaAtual !== "todas" && pastaAtual !== "sem") await mover.mutateAsync({ id, pasta_id: pastaAtual });
    setNovoAberto(false);
    setNome("");
    router.push(`/app/fluxos/${id}`);
  }

  async function confirmarNovaPasta() {
    const n = nomeDaPasta.trim();
    if (!n) return;
    const id = await criarPasta.mutateAsync(n);
    setNovaPastaAberta(false);
    setNomeDaPasta("");
    setPastaAtual(id);
  }

  async function confirmarRenomearPasta() {
    const n = nomeDaPasta.trim();
    if (!pastaParaRenomear || !n) return;
    await renomearPasta.mutateAsync({ id: pastaParaRenomear.id, nome: n });
    setPastaParaRenomear(null);
  }

  async function confirmarApagarPasta() {
    if (!pastaParaApagar) return;
    const id = pastaParaApagar.id;
    await apagarPasta.mutateAsync(id);
    if (pastaAtual === id) setPastaAtual("todas");
    setPastaParaApagar(null);
  }

  function abrirMover(f: FluxoDaLista) {
    setDestinoDaMudanca(f.pasta_id ?? "sem");
    setParaMover(f);
  }

  async function confirmarMover() {
    if (!paraMover) return;
    await mover.mutateAsync({ id: paraMover.id, pasta_id: destinoDaMudanca === "sem" ? null : destinoDaMudanca });
    setParaMover(null);
  }

  function abrirDuplicar(f: FluxoDaLista) {
    setNomeDoDialogo(`${f.nome} (Copy)`.slice(0, 80));
    setParaDuplicar(f);
  }

  function abrirRenomear(f: FluxoDaLista) {
    setNomeDoDialogo(f.nome);
    setParaRenomear(f);
  }

  async function confirmarDuplicar() {
    const n = nomeDoDialogo.trim();
    if (!paraDuplicar || !n) return;
    await duplicar.mutateAsync({ id: paraDuplicar.id, nome: n });
    setParaDuplicar(null);
  }

  async function confirmarRenomear() {
    const n = nomeDoDialogo.trim();
    if (!paraRenomear || !n) return;
    await renomear.mutateAsync({ id: paraRenomear.id, nome: n });
    setParaRenomear(null);
  }

  async function lerArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    setProblemas(null);
    let json: unknown;
    try {
      json = JSON.parse(await arquivo.text());
    } catch {
      setProblemas([t("O arquivo não é um JSON legível.")]);
      return;
    }
    try {
      const id = await importar.mutateAsync(json);
      router.push(`/app/fluxos/${id}`);
    } catch (e) {
      setProblemas(problemasDoErro(e));
    }
  }

  const todos = q.data ?? [];
  const pastas = pastasQ.data ?? [];
  const contagemPorPasta = new Map<string, number>();
  for (const f of todos) if (f.pasta_id) contagemPorPasta.set(f.pasta_id, (contagemPorPasta.get(f.pasta_id) ?? 0) + 1);
  const naPasta = todos.filter((f) => (pastaAtual === "todas" ? true : pastaAtual === "sem" ? f.pasta_id === null : f.pasta_id === pastaAtual));
  const rotulos = { gatilho: (tipo: string) => t((GATILHO_VISUAL as Record<string, { titulo: string }>)[tipo]?.titulo ?? tipo), passo: (tipo: string) => t((VISUAL as Record<string, { rotulo: string }>)[tipo]?.rotulo ?? tipo) };
  const fluxos = filtrarFluxos(naPasta, filtros, contasQ.data ?? [], rotulos);
  const filtrando = haFiltroAtivo(filtros);
  const mudar = (parcial: Partial<FiltrosDaLista>) => setFiltros((f) => ({ ...f, ...parcial }));

  return (
    <div className="space-y-4 p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{t("Fluxos")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Monte o que acontece quando alguém comenta, manda uma DM ou responde um Story.")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input ref={arquivoRef} type="file" accept="application/json,.json" className="hidden" data-testid="importar-arquivo" onChange={(e) => void lerArquivo(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => arquivoRef.current?.click()} disabled={importar.isPending}>
            <UploadSimple size={16} aria-hidden />
            <span>{t("Importar")}</span>
          </Button>
          <Button onClick={() => setNovoAberto(true)}>
            <Plus size={16} weight="bold" aria-hidden />
            <span>{t("Novo fluxo")}</span>
          </Button>
        </div>
      </header>

      {(pastas.length > 0 || todos.length > 0) && (
        <nav className="flex flex-wrap items-center gap-2" aria-label={t("Pastas")} data-testid="pastas-de-fluxos">
          <ChipDePasta ativo={pastaAtual === "todas"} onClick={() => setPastaAtual("todas")} rotulo={t("Todos")} contagem={todos.length} />
          {pastas.length > 0 && (
            <ChipDePasta ativo={pastaAtual === "sem"} onClick={() => setPastaAtual("sem")} rotulo={t("Sem pasta")} contagem={todos.filter((f) => f.pasta_id === null).length} />
          )}
          {pastas.map((p) => (
            <span key={p.id} className="inline-flex items-center">
              <ChipDePasta ativo={pastaAtual === p.id} onClick={() => setPastaAtual(p.id)} rotulo={p.nome} contagem={contagemPorPasta.get(p.id) ?? 0} comIcone />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`${t("Ações da pasta")} ${p.nome}`}>
                    <DotsThree size={16} weight="bold" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem
                    onSelect={() => {
                      setNomeDaPasta(p.nome);
                      setPastaParaRenomear(p);
                    }}
                  >
                    <PencilSimple size={16} aria-hidden />
                    <span>{t("Renomear pasta")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem className="text-destructive" onSelect={() => setPastaParaApagar(p)}>
                    <Trash size={16} aria-hidden />
                    <span>{t("Apagar pasta")}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNomeDaPasta("");
              setNovaPastaAberta(true);
            }}
          >
            <FolderSimplePlus size={16} aria-hidden />
            <span>{t("Nova pasta")}</span>
          </Button>
        </nav>
      )}

      {todos.length > 0 && (
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center" data-testid="busca-de-fluxos">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={filtros.texto}
              onChange={(e) => mudar({ texto: e.target.value })}
              placeholder={t("Buscar por nome, gatilho, passo, canal ou conta")}
              aria-label={t("Buscar fluxos")}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={filtros.estado} onValueChange={(v) => mudar({ estado: v as FiltrosDaLista["estado"] })}>
              <SelectTrigger className="w-44" aria-label={t("Filtrar por situação")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">{t("Toda situação")}</SelectItem>
                <SelectItem value="no_ar">{t("No ar")}</SelectItem>
                <SelectItem value="desligado">{t("Desligado")}</SelectItem>
                <SelectItem value="rascunho">{t("Rascunho")}</SelectItem>
                <SelectItem value="nao_publicado">{t("Alterações não publicadas")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filtros.gatilho} onValueChange={(v) => mudar({ gatilho: v })}>
              <SelectTrigger className="w-44" aria-label={t("Filtrar por gatilho")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">{t("Todo gatilho")}</SelectItem>
                {TIPOS_DE_GATILHO.map((tipo) => (
                  <SelectItem key={tipo} value={tipo}>
                    {t(GATILHO_VISUAL[tipo].titulo)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filtros.passo} onValueChange={(v) => mudar({ passo: v })}>
              <SelectTrigger className="w-44" aria-label={t("Filtrar por passo")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">{t("Todo passo")}</SelectItem>
                {(Object.keys(VISUAL) as (keyof typeof VISUAL)[])
                  .filter((tipo) => tipo !== "gatilho")
                  .map((tipo) => (
                    <SelectItem key={tipo} value={tipo}>
                      {t(VISUAL[tipo].rotulo)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Select value={filtros.canal} onValueChange={(v) => mudar({ canal: v as FiltrosDaLista["canal"] })}>
              <SelectTrigger className="w-40" aria-label={t("Filtrar por canal")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">{t("Todo canal")}</SelectItem>
                {CANAIS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {ROTULO_DO_CANAL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {filtrando && (
              <Button variant="ghost" size="sm" onClick={() => setFiltros(SEM_FILTROS)}>
                {t("Limpar filtros")}
              </Button>
            )}
          </div>
        </div>
      )}

      {problemas && (
        <Card className="border-destructive/40 p-4" role="alert">
          <p className="font-medium">{t("Esse arquivo não é um fluxo válido.")}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {problemas.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Card>
      )}

      {q.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : q.isError ? (
        <Card className="p-4" role="alert">
          {t("Não foi possível carregar os fluxos.")}
        </Card>
      ) : todos.length > 0 && fluxos.length === 0 && filtrando ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">{t("Nenhum fluxo bate com a busca e os filtros.")}</Card>
      ) : todos.length > 0 && fluxos.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">{t("Nenhum fluxo nesta pasta ainda. Use \"Mover para pasta\" no menu de um fluxo.")}</Card>
      ) : fluxos.length === 0 ? (
        <EmptyState
          icon={FlowArrow}
          headline={t("Nenhum fluxo ainda")}
          subcopy={t("Crie o primeiro: por exemplo, responder quem comenta uma palavra no seu Reel com uma DM e um botão.")}
          primary={{ label: t("Novo fluxo"), onClick: () => setNovoAberto(true) }}
        />
      ) : (
        <ul className="space-y-2">
          {fluxos.map((f) => (
            <li key={f.id}>
              <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/fluxos/${f.id}`} className="truncate font-medium hover:underline">
                      {f.nome}
                    </Link>
                    <Badge variant={f.ativo ? "success" : f.publicado ? "neutral" : "warning"}>
                      {f.ativo ? t("No ar") : f.publicado ? t("Desligado") : t("Rascunho")}
                    </Badge>
                    {f.alteracoes_nao_publicadas && (
                      <Badge variant="warning" title={t("Há edições salvas que ainda não foram publicadas. O que está no ar é a última versão publicada.")}>
                        {t("Alterações não publicadas")}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {f.publicado_em
                      ? `${t("Versão")} ${f.versao} · ${t("publicada em")} ${new Date(f.publicado_em).toLocaleString(idioma)}`
                      : t("Ainda não publicado")}
                  </p>
                  <ResumoDoCard resumo={f.resumo} />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={f.ativo}
                      disabled={ativar.isPending || (!f.publicado && !f.ativo)}
                      onCheckedChange={(v) => ativar.mutate({ id: f.id, ativo: v })}
                      aria-label={t("No ar")}
                    />
                    <span className="text-muted-foreground">{f.ativo ? t("Ligado") : t("Desligado")}</span>
                  </label>
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/app/fluxos/${f.id}`}>{t("Abrir")}</Link>
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={t("Mais ações")}>
                        <DotsThree size={18} weight="bold" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => abrirRenomear(f)}>
                        <PencilSimple size={16} aria-hidden />
                        <span>{t("Renomear")}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => abrirMover(f)}>
                        <FolderSimple size={16} aria-hidden />
                        <span>{t("Mover para pasta")}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => abrirDuplicar(f)}>
                        <Copy size={16} aria-hidden />
                        <span>{t("Duplicar")}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <a href={`/api/v1/fluxos/${f.id}/exportar`}>
                          <DownloadSimple size={16} aria-hidden />
                          <span>{t("Exportar")}</span>
                        </a>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive" onSelect={() => setParaArquivar(f)}>
                        <Trash size={16} aria-hidden />
                        <span>{t("Arquivar")}</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={novoAberto} onOpenChange={setNovoAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Novo fluxo")}</DialogTitle>
            <DialogDescription>{t("Dê um nome que você reconheça na lista. Dá para trocar depois.")}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={nome}
            maxLength={80}
            placeholder={t("Ex.: Molde por comentário")}
            aria-label={t("Nome do fluxo")}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void criarEAbrir();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovoAberto(false)}>
              {t("Cancelar")}
            </Button>
            <Button onClick={() => void criarEAbrir()} disabled={!nome.trim() || criar.isPending}>
              {t("Criar e abrir")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={novaPastaAberta} onOpenChange={setNovaPastaAberta}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Nova pasta")}</DialogTitle>
            <DialogDescription>{t("Pastas separam seus fluxos por assunto, campanha ou cliente.")}</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={nomeDaPasta} maxLength={60} placeholder={t("Ex.: Campanha de Natal")} aria-label={t("Nome da pasta")} onChange={(e) => setNomeDaPasta(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void confirmarNovaPasta(); }} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovaPastaAberta(false)}>{t("Cancelar")}</Button>
            <Button onClick={() => void confirmarNovaPasta()} disabled={!nomeDaPasta.trim() || criarPasta.isPending}>{t("Criar pasta")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pastaParaRenomear !== null} onOpenChange={(o) => !o && setPastaParaRenomear(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Renomear pasta")}</DialogTitle>
          </DialogHeader>
          <Input autoFocus value={nomeDaPasta} maxLength={60} aria-label={t("Nome da pasta")} onChange={(e) => setNomeDaPasta(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void confirmarRenomearPasta(); }} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPastaParaRenomear(null)}>{t("Cancelar")}</Button>
            <Button onClick={() => void confirmarRenomearPasta()} disabled={!nomeDaPasta.trim() || renomearPasta.isPending}>{t("Salvar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pastaParaApagar !== null} onOpenChange={(o) => !o && setPastaParaApagar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Apagar esta pasta?")}</DialogTitle>
            <DialogDescription>{t("Os fluxos dela não são apagados: voltam para \"Sem pasta\".")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPastaParaApagar(null)}>{t("Cancelar")}</Button>
            <Button variant="destructive" onClick={() => void confirmarApagarPasta()} disabled={apagarPasta.isPending}>{t("Apagar pasta")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paraMover !== null} onOpenChange={(o) => !o && setParaMover(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Mover para pasta")}</DialogTitle>
            <DialogDescription>{t("O que está no ar não muda: só o lugar do fluxo na lista.")}</DialogDescription>
          </DialogHeader>
          <Select value={destinoDaMudanca} onValueChange={setDestinoDaMudanca}>
            <SelectTrigger aria-label={t("Pasta de destino")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sem">{t("Sem pasta")}</SelectItem>
              {pastas.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaMover(null)}>{t("Cancelar")}</Button>
            <Button onClick={() => void confirmarMover()} disabled={mover.isPending}>{t("Mover")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paraDuplicar !== null} onOpenChange={(o) => !o && setParaDuplicar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Duplicar fluxo")}</DialogTitle>
            <DialogDescription>
              {t("A cópia nasce desligada e como rascunho. Abra, edite o que quiser e só vai ao ar quando você publicar.")}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={nomeDoDialogo}
            maxLength={80}
            aria-label={t("Nome do fluxo")}
            onChange={(e) => setNomeDoDialogo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void confirmarDuplicar();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaDuplicar(null)}>
              {t("Cancelar")}
            </Button>
            <Button onClick={() => void confirmarDuplicar()} disabled={!nomeDoDialogo.trim() || duplicar.isPending}>
              {t("Duplicar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paraRenomear !== null} onOpenChange={(o) => !o && setParaRenomear(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Renomear fluxo")}</DialogTitle>
            <DialogDescription>{t("Só o nome muda; o que está no ar segue igual.")}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={nomeDoDialogo}
            maxLength={80}
            aria-label={t("Nome do fluxo")}
            onChange={(e) => setNomeDoDialogo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void confirmarRenomear();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaRenomear(null)}>
              {t("Cancelar")}
            </Button>
            <Button onClick={() => void confirmarRenomear()} disabled={!nomeDoDialogo.trim() || renomear.isPending}>
              {t("Salvar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paraArquivar !== null} onOpenChange={(o) => !o && setParaArquivar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Arquivar este fluxo?")}</DialogTitle>
            <DialogDescription>
              {t("Ele sai da lista e é desligado. O histórico de quem passou por ele é mantido.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaArquivar(null)}>
              {t("Cancelar")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (paraArquivar) arquivar.mutate(paraArquivar.id);
                setParaArquivar(null);
              }}
            >
              {t("Arquivar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
