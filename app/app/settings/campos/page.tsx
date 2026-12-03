/**
 * Configurações → Campos. Onde a organização define os campos personalizados do
 * CONTATO (o CPF, o convênio, o código do cliente) que a ficha e o cadastro
 * passam a mostrar e gravar, que o PATCH passa a validar e que a ferramenta de
 * diagnóstico do MCP (`crm_save_lead_diagnosis`) passa a respeitar.
 *
 * `manager` para entrar, igual a Tags: mudar a definição reescreve a ficha de
 * toda a organização — configuração, não atendimento. Mesmo critério da rota
 * `/api/v1/contact-fields`, que recusa escrita abaixo de `manager`; sem atalho
 * de platform admin, pelo mesmo motivo da tela de Tags (a tela e a rota dizem a
 * mesma coisa).
 */
import { redirect } from "next/navigation";

import { CabecalhoDaSubTela } from "@/components/settings/CabecalhoDaSubTela";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { PainelDeCampos } from "./_painel";

export const metadata = { title: "Campos" };
export const dynamic = "force-dynamic";

export default async function CamposPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/403");

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto md:p-6">
      <CabecalhoDaSubTela titulo={t("Campos")} idioma={idioma}>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Os campos personalizados do contato: aparecem na ficha e no cadastro e podem ser lidos pelos agentes e pela API.",
          )}
        </p>
      </CabecalhoDaSubTela>
      <PainelDeCampos podeEscrever />
    </div>
  );
}
