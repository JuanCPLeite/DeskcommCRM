import type { RegraDeMapeamento } from "./mapear";

/**
 * O mapeamento padrão, usado quando o gatilho não define regras: cobre os nomes mais comuns de telefone, nome e e-mail
 * (inclusive aninhados em `cliente`, `customer`, `lead`), para a primeira chamada de teste já achar o contato.
 */
export const REGRAS_PADRAO: readonly RegraDeMapeamento[] = [
  {
    destino: "telefone",
    caminhos: ["telefone", "phone", "whatsapp", "celular", "mobile", "cliente.telefone", "customer.phone", "lead.telefone", "contact.phone", "data.phone", "buyer.phone", "cliente.fones[0].numero"],
    transformar: "so_digitos",
  },
  { destino: "nome", caminhos: ["nome", "name", "full_name", "cliente.nome", "customer.name", "lead.nome", "contact.name", "data.name", "buyer.name"], transformar: "texto" },
  { destino: "email", caminhos: ["email", "e-mail", "cliente.email", "customer.email", "lead.email", "contact.email", "data.email", "buyer.email"], transformar: "minusculas" },
  { destino: "etiquetas", caminhos: ["etiquetas", "tags"], transformar: "lista" },
];
