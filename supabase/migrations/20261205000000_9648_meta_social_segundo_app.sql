-- manifest: **A instalação passa a guardar DOIS apps Meta para Instagram/Facebook (vagas 1 e 2).** Hoje a tabela `platform_meta_social_app` é singleton (`check (id = 1)`), o que impede testar o login novo da Meta (Página) ao lado do app que já atende as contas. A vaga 1 continua sendo o app atual; a vaga 2 nasce vazia e só é usada quando o dono da instalação a preenche. Nada muda para quem não usa a vaga 2.

-- ─── Por quê ───────────────────────────────────────────────────────────────
-- A Meta está trocando o login do Instagram pelo login unificado (Página + token de Página), e a
-- instalação vai receber um app de provedor de tecnologia. Os dois precisam conviver: o app 1 segue
-- atendendo as contas conectadas, e o app 2 é provado numa conta de teste sem parar o primeiro.
--
-- ─── O que muda ────────────────────────────────────────────────────────────
-- A trava de linha única vira "id 1 ou 2". Mesma tabela, mesmos grants, mesma RLS (ligada sem policies,
-- acesso só pelo service_role atrás do gate administrativo). Não há dado para migrar: a linha existente
-- é a vaga 1 e continua como está.
alter table public.platform_meta_social_app
  drop constraint if exists platform_meta_social_app_singleton;

alter table public.platform_meta_social_app
  drop constraint if exists platform_meta_social_app_vaga;

alter table public.platform_meta_social_app
  add constraint platform_meta_social_app_vaga check (id in (1, 2));

comment on table public.platform_meta_social_app is
  'Os apps Meta DESTA INSTALAÇÃO para Instagram/Facebook, em até duas vagas (id 1 e 2): ID do app e da configuração do login (públicos), chave secreta que assina o webhook e token de verificação do handshake (cifrados). A vaga 1 é o app em uso; a vaga 2 convive com ela para provar o login novo. Server-side only: RLS ligada sem policies e grants revogados de anon/authenticated.';

notify pgrst, 'reload schema';
