"use client";
import Link from "next/link";

import { useT } from "@/hooks/i18n/useT";

/** Onde os campos do contato se criam: Configurações › Campos. Uma constante só. */
export const TELA_DOS_CAMPOS_DO_CONTATO = "/app/settings/campos";

/**
 * A CAIXA "CAMPOS PERSONALIZADOS" QUANDO AINDA NÃO HÁ CAMPO (#4744).
 *
 * A ficha só mostrava a caixa com campo já criado, e com zero campos nada na
 * tela dizia onde criar. Os campos do contato têm tela própria (Configurações ›
 * Campos), e a leitura vem da fonte única (`useCamposDoContato`).
 *
 * O link abre em OUTRA ABA: esta caixa mora dentro de um formulário aberto, e
 * navegar na mesma aba apagaria em silêncio o que já foi digitado.
 *
 * A frase é montada em pedaços porque `t()` não interpola.
 *
 * Quem decide QUANDO aparece é o diálogo (papel, leitura concluída, nenhum campo).
 */
export function ComoCriarCamposDoContato() {
  const t = useT();
  return (
    <div
      className="space-y-1 rounded-md border border-dashed border-border p-3"
      data-testid="como-criar-campos-do-contato"
    >
      <h3 className="text-sm font-medium">{t("Campos personalizados")}</h3>
      <p className="text-xs text-muted-foreground">
        {t("Você pode criar campos do contato em Configurações › Campos.")}{" "}
        <Link
          href={TELA_DOS_CAMPOS_DO_CONTATO}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-2"
          data-testid="link-criar-campos-do-contato"
        >
          {t("Abrir Configurações › Campos em outra aba")}
        </Link>
      </p>
    </div>
  );
}
