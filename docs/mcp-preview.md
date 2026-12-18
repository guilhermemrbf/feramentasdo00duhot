# Piloto remoto da Mousefy

Base 1d1aeac. A rota POST /api/mcp implementa o servidor de recurso OAuth e Streamable HTTP sem estado. O emissor de teste está separado em /oauth. Esta versão local restrita a um usuário não está pronta para ativação pública. Não há SSE, fila, agendamento ou envio. A única ferramenta, mousefy_preview_reel_02, não recebe argumentos. Os dados vêm do catálogo da GMR depois da confirmação de conta, arquivo, proprietário e acesso aprovado. O guia NUVEM permanece pendente.

## Configuração de servidor

- MOUSEFY_MCP_ORIGIN contém somente a origem HTTPS pública, sem barra final.
- MOUSEFY_MCP_ISSUER deve ser igual à origem do piloto. A descoberta está em /.well-known/oauth-authorization-server.
- MOUSEFY_MCP_PUBLIC_JWK contém a chave **pública** EC P-256 em JSON com kid. A rotação é manual. A chave privada correspondente é MOUSEFY_MCP_PRIVATE_JWK e fica exclusivamente no servidor. Nunca a incluir no cliente ou no repositório.
- MOUSEFY_MCP_CLIENT_ID identifica o cliente Codex pré-registrado. MOUSEFY_MCP_REDIRECT_URI fixa o callback HTTPS exato ou loopback local com porta fixa.
- MOUSEFY_MCP_USER_ID, MOUSEFY_MCP_WORKSPACE_ID, MOUSEFY_MCP_ACCOUNT_ID e MOUSEFY_MCP_ASSET_ID fixam o único proprietário, espaço, conta e Reel autorizados. O subject do emissor precisa ser o UUID do mesmo usuário no Supabase.
- O processo usa o cliente administrativo já existente da aplicação em consultas GET fixas. Não envia o JWT do MCP ao banco. O endpoint GET /api/mcp/reels/preview pertence à interface de usuário anterior, exige JWT de usuário do Supabase com RLS e não serve de alternativa para o protocolo MCP.

## Consentimento local

A rota /oauth/authorize usa a sessão existente da Mousefy. Quem não estiver conectado entra em outra aba. A decisão segue para /oauth/decision com verificação de origem, sessão, aprovação e propriedade. Aprovar gera código aleatório de uso único por 90 segundos. Recusar devolve access_denied. O SQL em supabase/migrations/20261219101000_mcp_code_once.sql armazena somente hashes e consome o código atomicamente. A troca em /oauth/token exige S256, client_id, redirect_uri e resource exatos. O access token ES256 vale 10 minutos com escopo mousefy.reels.read e audience da origem seguida de /api/mcp. Não há refresh token ou cadastro dinâmico. A identidade Supabase não é entregue ao cliente MCP.

O piloto não depende do OAuth nativo do Supabase. A [documentação de tokens](https://supabase.com/docs/guides/auth/oauth-server/token-security) descreve uma audience padrão distinta. O emissor próprio exige o [recurso MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) nas duas etapas.

## Limites para a versão em nuvem

Ainda faltam registrar clientes compatíveis e validar seus callbacks, selecionar workspace e ativo por usuário, persistir autorizações por operação, conferir autorização revogável por chamada, limitar tentativas, renovar e rotacionar credenciais, auditar decisões e validar o login em navegador com o cliente real. Os IDs fixos e a cópia do catálogo GMR são apenas dados do piloto. Não publicar esta versão como produto multiusuário.

## Verificação local

    node --experimental-strip-types --test tests/mcp-*.test.mjs
    node node_modules/typescript/bin/tsc --noEmit

Para incluir o teste SQL, usar MOUSEFY_TEST_PG=1 e @electric-sql/pglite disponível no Node. Os testes geram chaves efêmeras e simulam consultas externas. O teste de código usa Postgres em memória, incluindo corrida de duas trocas e expiração.
