# Auditoria inicial do aplicativo legado

- Repositório analisado: `theusraro/msplayapkfinal`.
- Escopo: leitura estática dos arquivos e diretórios disponíveis no GitHub; não foi executado build, teste dinâmico, nem teste contra servidor externo.
- Data da auditoria: 2026-11-02.

## Inventário observado

- Frontend React 18 + Vite, empacotado com Capacitor 8.
- Estado global com Zustand e navegação com React Router.
- Fluxos de login, TV ao vivo, filmes, séries, player, favoritos e navegação por controle remoto.
- Integração Xtream Codes e parser M3U; reprodução HLS via hls.js no cliente web.
- Projeto Android existente é um wrapper Capacitor, não um cliente Android nativo Compose.
- Há proxy-worker separado e um worker local para desenvolvimento.

## Componentes potencialmente reaproveitáveis

- Regras de parsing M3U e normalização de metadados, após revisão e testes.
- Modelos de domínio para canais, filmes, séries, categorias e EPG, após revisão.
- Referências visuais e decisões de UX do tema premium escuro/vermelho.
- Casos de uso de navegação, favoritos e histórico como requisitos funcionais, não como código a copiar automaticamente.

## Riscos e problemas que precisam ser corrigidos no novo desenho

### Alta prioridade

1. `src/pages/LoginPage.jsx` salva usuário e senha em texto puro no `localStorage` quando a opção lembrar login é marcada. Não transportar esse comportamento para o novo app.
2. `src/config/servers.js` mantém endereços de servidores e regras de failover diretamente no bundle do cliente. O novo app deve receber configuração pública e não sensível do backend; segredos e credenciais devem permanecer no servidor sempre que possível.
3. `src/services/xtreamApi.js` monta requisições com usuário e senha nos parâmetros da URL e cria URLs de reprodução que também contêm credenciais. URLs podem aparecer em logs, histórico, telemetria e ferramentas de diagnóstico. O novo backend deve intermediar a integração e reduzir exposição.
4. `android/app/src/main/AndroidManifest.xml` habilita tráfego cleartext global (`usesCleartextTraffic=true`). O novo aplicativo deve usar HTTPS por padrão e não liberar HTTP globalmente.

### Média prioridade

5. O worker de proxy aceita destinos de uma allow-list, mas segue redirecionamentos sem revalidar o host final. A validação do destino precisa ocorrer também após redirects, com bloqueio de IPs privados/locais e limites de tamanho/tempo.
6. O worker responde com `Access-Control-Allow-Origin: *`. CORS não substitui autenticação; qualquer proxy de produção precisa de autenticação, limites de uso, proteção contra abuso e política de origem apropriada.
7. O Manifest antigo usa `allowBackup=true`; revisar dados sensíveis e política de backup no app novo.
8. O código do cliente tem uma lista de endpoints e uma URL de proxy de produção fixas. Isso não é um mecanismo seguro de configuração remota nem de controle de dispositivos.

## Decisões para o projeto novo

- Não copiar o login nem o armazenamento de credenciais do legado.
- Não copiar a lista de servidores, domínios ou regras de failover como fonte de verdade no APK.
- Não assumir que o Painel Alerquina oferece API. A integração só será desenhada depois de confirmar os recursos permitidos pelo acesso normal de usuário e as condições de uso.
- Separar identidade MSPLAY (conta e sessão do app) da autenticação do provedor de conteúdo.
- O backend deve validar conta, status, limite de dispositivos, sessão e permissões antes de emitir autorização de reprodução.
- Media3 será avaliado com amostras de streams de teste autorizados; hls.js não será reaproveitado como player Android nativo.
- Reutilizar somente lógica de domínio independente da UI e depois de revisão de segurança/licença.

## Próximas verificações necessárias

1. Auditar o restante do fluxo de sessão e do armazenamento Zustand.
2. Verificar a implementação completa do player, headers, codecs, DRM quando aplicável e comportamento de reconexão.
3. Identificar a origem autorizada dos metadados e dos streams e confirmar quais interfaces são oficialmente suportadas.
4. Definir contrato do backend e esquema Supabase antes de gravar credenciais ou criar tabelas de produção.
5. Gerar um protótipo mínimo Compose + Media3 e validar em celular e Android TV.

## Limitações desta auditoria

Esta é uma revisão estática parcial dos arquivos principais. Não constitui auditoria de segurança completa, não confirma funcionamento atual dos servidores e não valida autorização contratual de qualquer fonte de conteúdo.