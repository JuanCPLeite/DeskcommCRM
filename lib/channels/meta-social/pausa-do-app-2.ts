/**
 * O app 2 (teste do login novo) está EM PAUSA: nenhum botão leva a ele e a rota recusa iniciar a conexão por ele.
 *
 * O que continua valendo, de propósito: a configuração guardada (tela do admin da plataforma), o webhook (a
 * assinatura e o handshake dos dois apps) e o fim da volta OAuth de quem já tinha começado — pausa só fecha a
 * PORTA DE ENTRADA, não desmonta nada. A Meta ainda recusa o login do app (ícone ausente, pendência medida em
 * 05/12/2026), então a porta aberta só levaria a uma tela de erro.
 *
 * Para religar: troque para `false` e publique. É constante e não variável de ambiente para que religar seja um
 * commit revisado, e não um `.env` editado na VPS por quem não viu o motivo da pausa.
 */
export const APP_2_EM_PAUSA = true;
