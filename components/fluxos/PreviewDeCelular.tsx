"use client";
/**
 * A mensagem como a pessoa a vê no celular: o balão, os botões e quem enviou. O texto passa pelo MESMO
 * `preencher` que o motor usa, com uma pessoa de exemplo, então `{{nome}}` aparece como "Maria" e o que sobra
 * sem valor some — o preview mostra o que sairá, não o que foi digitado.
 */
import { useT } from "@/hooks/i18n/useT";
import type { ConteudoDeMensagem } from "@/lib/fluxos/schema";
import { preencher, type ContextoDoFluxo } from "@/lib/fluxos/variaveis";

const PESSOA_DE_EXEMPLO: ContextoDoFluxo = {
  origem: "comentario_reel",
  palavra: "molde",
  primeiraVez: true,
  etiquetas: new Set(),
  nome: "Maria Silva",
  usuario: "maria.silva",
  hora: 14,
};

export function PreviewDeCelular({ conteudos, envio }: { conteudos: ConteudoDeMensagem[]; envio: "automatico" | "dentro_da_janela" | "resposta_privada" }) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-[260px] rounded-[28px] border-4 border-border bg-surface-elevated p-3" data-testid="preview-de-celular" aria-label={t("Como a pessoa vai ver")}>
      <p className="pb-2 text-center text-[11px] text-muted-foreground">
        {envio === "resposta_privada" ? t("Resposta privada ao comentário") : t("Mensagem direta")}
      </p>
      <div className="space-y-1.5">
        {conteudos.map((c, i) => (
          <div key={i} className="space-y-1">
            <div className="max-w-[92%] whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-surface px-3 py-2 text-[13px] shadow-sm">
              {preencher(c.texto, PESSOA_DE_EXEMPLO) || <span className="text-muted-foreground">{t("(mensagem vazia)")}</span>}
            </div>
            {c.botoes.map((b) => (
              <div key={b.id} className="max-w-[92%] rounded-xl border border-border bg-surface px-3 py-1.5 text-center text-[13px] font-medium text-accent">
                {b.titulo || t("(botão sem título)")}
              </div>
            ))}
            {c.respostas_rapidas.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {c.respostas_rapidas.map((r) => (
                  <span key={r.id} className="rounded-full border border-accent/50 bg-surface px-2.5 py-1 text-xs font-medium text-accent">
                    {r.titulo || t("(resposta sem título)")}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
