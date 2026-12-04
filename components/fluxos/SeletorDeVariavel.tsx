"use client";
/**
 * "Inserir variável" dos campos de texto do fluxo: um botão que abre a lista do que o motor DE FLUXO resolve em
 * `{{...}}` — o que vem do sistema, os campos do contato, as variáveis definidas neste fluxo e as respostas dos passos
 * "Chamar uma URL". Devolve o token pronto (`{{campo.cpf}}`); quem chama o põe na posição do cursor.
 *
 * ⚠️ NÃO ouve o documento. Um `pointerdown` em captura no documento já congelou o Chrome nesta tela: a lista fecha por
 * uma cortina transparente num portal (como `EscolhaDoPasso`) e por Esc no próprio painel. A lista própria (e não a do
 * catálogo geral de `components/variaveis`) existe porque o catálogo daquele é por RESOLVEDOR de campanha/automação,
 * e as variáveis do fluxo (`var.*`, `<id>.*`, `campo.*`) são outras.
 */
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useCamposExistentes } from "@/hooks/fluxos/useOpcoesDoContato";
import { useT } from "@/hooks/i18n/useT";
import { VARIAVEIS_DISPONIVEIS } from "@/lib/fluxos/variaveis";

export interface PropsDoSeletorDeVariavel {
  onEscolher(token: string): void;
  /** Os nomes definidos por "Definir variável do fluxo" neste fluxo. */
  variaveisDoFluxo: string[];
  /** Os passos "Chamar uma URL" do fluxo (o id entra em `{{<id>.campo}}`). */
  respostasDeUrl?: { id: string; rotulo: string }[];
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={titulo} className="mt-1">
      <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{titulo}</p>
      {children}
    </div>
  );
}

function Item({ token, texto, onClick }: { token: string; texto: string; onClick(): void }) {
  return (
    <button type="button" className="flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-hidden" onClick={onClick}>
      <span className="shrink-0 font-mono text-xs">{token}</span>
      <span className="truncate text-xs text-muted-foreground">{texto}</span>
    </button>
  );
}

export function SeletorDeVariavel({ onEscolher, variaveisDoFluxo, respostasDeUrl = [] }: PropsDoSeletorDeVariavel) {
  const t = useT();
  const { data: campos, isLoading } = useCamposExistentes();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const botao = useRef<HTMLButtonElement>(null);

  const fechar = () => setPos(null);
  const abrir = () => {
    const r = botao.current?.getBoundingClientRect();
    const largura = 288;
    setPos({ top: (r?.bottom ?? 0) + 4, left: Math.max(8, Math.min(r?.left ?? 8, (typeof window === "undefined" ? 1024 : window.innerWidth) - largura - 8)) });
  };
  const escolher = (chave: string) => {
    onEscolher(`{{${chave}}}`);
    fechar();
  };

  // `campo.chave` e os exemplos `var.nome` / `n3.campo` do catálogo viram os grupos próprios abaixo.
  const doSistema = VARIAVEIS_DISPONIVEIS.filter((v) => !v.chave.startsWith("campo.") && !v.chave.startsWith("var.") && !/^n\d+\./.test(v.chave));

  return (
    <>
      <button
        ref={botao}
        type="button"
        aria-label={t("Inserir variável")}
        title={t("Inserir variável")}
        aria-haspopup="dialog"
        aria-expanded={pos !== null}
        className="nodrag inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
        onClick={() => (pos ? fechar() : abrir())}
      >
        {"{{ }}"}
      </button>
      {pos !== null &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div data-testid="cortina-da-variavel" aria-hidden className="fixed inset-0 z-[60]" onClick={fechar} onContextMenu={(e) => { e.preventDefault(); fechar(); }} />
            <div
              role="dialog"
              aria-label={t("Inserir variável")}
              tabIndex={-1}
              ref={(el) => el?.focus()}
              style={{ top: pos.top, left: pos.left }}
              className="nodrag nowheel fixed z-[61] max-h-[60vh] w-72 overflow-y-auto rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md outline-hidden"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  fechar();
                }
              }}
            >
              <Grupo titulo={t("Do sistema")}>
                {doSistema.map((v) => (
                  <Item key={v.chave} token={`{{${v.chave}}}`} texto={t(v.descricao)} onClick={() => escolher(v.chave)} />
                ))}
              </Grupo>
              <Grupo titulo={t("Campos do contato")}>
                {isLoading && <p className="px-2 py-1 text-xs text-muted-foreground">{t("Carregando…")}</p>}
                {!isLoading && (campos ?? []).length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("Nenhum campo personalizado existe ainda.")}</p>}
                {(campos ?? []).map((c) => (
                  <Item key={c.key} token={`{{campo.${c.key}}}`} texto={c.label} onClick={() => escolher(`campo.${c.key}`)} />
                ))}
              </Grupo>
              <Grupo titulo={t("Só neste fluxo")}>
                {variaveisDoFluxo.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("Nenhuma variável definida ainda. Use o passo Ações › Definir variável do fluxo.")}</p>}
                {variaveisDoFluxo.map((nome) => (
                  <Item key={nome} token={`{{var.${nome}}}`} texto={t("Variável do fluxo")} onClick={() => escolher(`var.${nome}`)} />
                ))}
              </Grupo>
              <Grupo titulo={t("Respostas de URL")}>
                {respostasDeUrl.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("Nenhum passo Chamar uma URL neste fluxo.")}</p>}
                {respostasDeUrl.map((r) => (
                  <Item key={r.id} token={`{{${r.id}.campo}}`} texto={r.rotulo} onClick={() => escolher(`${r.id}.campo`)} />
                ))}
              </Grupo>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
