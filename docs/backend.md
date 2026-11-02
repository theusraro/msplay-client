# Backend inicial

A função `admin-api` é a primeira fronteira administrativa do MSPLAY.

## Operação disponível

- `POST` com `action: "invite_user"`, `email` e opcionalmente `display_name`.

A função exige um JWT válido do Supabase Auth e confirma no banco que o perfil autenticado tem `role = admin`. A chave privilegiada é lida apenas do ambiente da Edge Function.

## Configuração e publicação

1. Instale o Supabase CLI.
2. Autentique o CLI e vincule o projeto pelo ID configurado em `supabase/config.toml`.
3. Use as variáveis padrão disponibilizadas no ambiente das Edge Functions do projeto Supabase. Não copie chaves privadas para o repositório.
4. Publique `admin-api` com o Supabase CLI.
5. Teste com o JWT do administrador e confirme que um usuário comum recebe HTTP 403.

Não coloque a chave privilegiada em arquivos do repositório, no painel web ou no aplicativo Android.

## Limites desta etapa

Esta versão implementa apenas convites de usuários. Ainda não implementa limites de requisição, gestão de assinaturas, sessões de dispositivos, integração com provedores ou painel administrativo. Essas operações serão adicionadas após testes da autenticação e autorização.
