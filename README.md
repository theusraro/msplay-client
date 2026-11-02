# MSPLAY Client

Aplicativo MSPLAY para Android e Android TV.

> Estado: fundação do projeto. Nenhuma integração de produção está configurada ainda.

## Decisões aprovadas

- Experiência visual premium.
- Player integrado ao aplicativo.
- Contas criadas exclusivamente pelo administrador.
- Um aplicativo Android adaptável a celulares e Android TV.
- Controle de dispositivos e sessões.
- Integração com fontes Xtream Codes somente para conteúdo autorizado e após auditoria técnica.
- Configurações operacionais distribuídas remotamente pelo backend, sem exigir atualização do APK para cada mudança compatível.

## Arquitetura proposta

- **Cliente Android:** Kotlin + Jetpack Compose.
- **Reprodução:** AndroidX Media3 (ExoPlayer), sujeito à validação dos formatos e protocolos necessários.
- **Backend:** API própria como fronteira de confiança para autenticação, autorização, sessões, configurações e integração com provedores.
- **Dados:** Supabase Postgres e Auth, com RLS e políticas mínimas.
- **Painel administrativo:** aplicação web separada (React + TypeScript), consumindo a API administrativa.
- **TV:** mesma base de código Android, com navegação por foco/controle remoto e layouts adaptados.

## Segurança — requisitos obrigatórios

1. Não incluir chaves service-role, segredos administrativos ou credenciais compartilhadas no APK.
2. Não confiar em identificadores de dispositivo, permissões ou estado de conta enviados pelo cliente sem validação no servidor.
3. Criar, renovar e revogar sessões no backend; limitar dispositivos por política configurável.
4. Guardar credenciais de provedores no backend sempre que a integração permitir. Documentar riscos antes de qualquer fluxo que exija credencial no cliente.
5. Aplicar RLS em tabelas expostas e testar acesso entre usuários.
6. Registrar eventos administrativos e revogações sem armazenar senhas ou tokens em logs.
7. Usar apenas fontes de conteúdo e credenciais que o operador esteja autorizado a utilizar.

## Etapas

1. Auditar o aplicativo legado e identificar componentes reaproveitáveis.
2. Definir contratos da API, modelo de dados e fluxo de sessão.
3. Criar projeto Supabase e ambiente de desenvolvimento.
4. Implementar o esqueleto Android e autenticação.
5. Implementar catálogo e player após validar formatos reais autorizados.
6. Implementar painel administrativo e gerenciamento remoto.
7. Testar Android, Android TV, segurança, falhas de rede e revogação de sessões.

## Antes de iniciar a implementação

- Não presumir disponibilidade de API do Painel Alerquina.
- Não automatizar acesso ao painel nem contornar controles de autenticação.
- Fazer primeiro a auditoria dos recursos e permissões realmente disponíveis.
- Não armazenar dados de acesso reais em issues, commits, documentação ou screenshots.

## Estrutura planejada

```
app/                  # Aplicativo Android
backend/              # API e serviços de confiança
admin/                # Painel administrativo web
supabase/             # Migrações e políticas SQL
docs/                 # Arquitetura, contratos e decisões
```

A estrutura acima é o destino planejado; diretórios serão adicionados conforme cada etapa for implementada e validada.