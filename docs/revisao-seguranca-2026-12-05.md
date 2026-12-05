# Revisão de segurança da Mousefy

Data da verificação: 5 de dezembro de 2026, horário de São Paulo.

## Atualização da publicação

- A Vercel concluiu o deploy do commit `977ab75`. HTTPS, CSP, Permissions Policy, cache privado e o novo service worker foram verificados no endereço público.
- O Supabase aplicou `20261205191338_avisa_novo_login_admin.sql`. O worker verifica navegador e prefixo de rede novos na sessão do administrador e envia um aviso aos próprios dispositivos inscritos, sem IP nem dados do navegador na notificação. A fila e a deduplicação foram testadas localmente. Não foi disparado um alerta real.
- O upload público sem assinatura saiu do aplicativo. O novo fluxo exige autorização, valida formato e tamanho real até 4 MiB e assina no servidor. As credenciais do Cloudinary em produção não foram confirmadas. O preset antigo ainda precisa ser revogado no painel do Cloudinary caso esteja ativo.
- Os limites de tentativas, a expiração hospedada da recuperação, MFA e o cookie HttpOnly continuam pendentes. O painel do Supabase não estava acessível neste chat.
- Passaram 287 testes, TypeScript e build no preset Vercel.

## Corrigido e verificado em produção

- O Supabase já tinha RLS nas tabelas públicas verificadas. Nenhuma tinha permissão de leitura para o papel anônimo. Contas autenticadas também estavam impedidas de ler as tabelas de tokens do Instagram e referências privadas do Drive.
- A migração `20261205185932_restringir_funcoes_internas.sql` revogou a execução anônima de duas funções de consulta de participação em workspaces e retirou o acesso direto ao gatilho de mídia de Reels. Verifiquei a revogação e a permissão esperada para usuários autenticados.
- A Vercel respondeu com redirecionamento HTTP 308 para HTTPS e enviou HSTS. Os caminhos `/.env` e `/.git/config` retornaram 404.
- Um aviso sem assinatura para o webhook SyncPay retornou 401. No código, a assinatura é verificada sobre o corpo antes de registrar o evento. O servidor consulta o preço e a duração do plano na SyncPay e reconcilia a assinatura.
- O Supabase armazena senhas com bcrypt. A consulta confirmou o formato nas quatro contas com senha cadastrada, sem ler ou exportar os hashes.
- Os buckets do Automatic Post são privados e têm limites de tamanho e tipos MIME configurados no provedor. Os arquivos do Google Drive são lidos usando a integração do servidor.
- A varredura Gitleaks dos refs locais, com redação, encontrou dois apontamentos para o mesmo tipo de chave publicável em um `.env` antigo. Os dois valores têm prefixo `sb_publishable_`. A varredura não confirmou credencial privada exposta que exigisse rotação. O `.env` atual está ignorado pelo Git.

## Preparado no código para o próximo deploy

- Proteção de origem para chamadas de funções do servidor, em conjunto com o middleware CSRF do TanStack. A API da aplicação não publica CORS permissivo. Webhooks externos continuam usando a verificação própria.
- Respostas privadas sem cache, bloqueio de caminhos de configuração e Git, CSP que restringe objetos, URL-base e enquadramento, política de permissões e mensagens de erro de produção sem conteúdo bruto de exceção.
- Validação da chave pública do Supabase e lista de variáveis de navegador autorizadas no build da Vercel. O cliente continua usando a chave publicável para autenticar e acessar a API protegida por RLS.
- Restrições nos valores usados para gerar CSS de gráficos. Comentários de publicação são enviados como texto à Meta. A CSP desta entrega não impõe nonce a todos os scripts.
- Fluxo de recuperação por e-mail usando Supabase Auth e PKCE. Depois da troca de senha, o fluxo pede o encerramento global das sessões.
- Atualizações de dependências e remoção das declarações diretas não usadas de `@hookform/resolvers` e `date-fns`. O React Day Picker ainda instala `date-fns` como dependência própria.

## Pendências antes de considerar o checklist encerrado

- **Supabase Auth.** Conferir no painel os limites efetivos de tentativas, a expiração dos links e as URLs permitidas. O Supabase tem controles nativos, mas os valores da configuração hospedada não foram verificados. Verificar SMTP com um e-mail de teste e confirmar o fluxo real de recuperação. O Advisor sinalizou proteção contra senhas vazadas desativada. Avaliar MFA obrigatória para administradores.
- **Sessões.** A arquitetura vigente usa token Bearer e persistência no navegador. Migrar a sessão para cookie HttpOnly exige mover as chamadas diretas do Supabase para uma camada de servidor e validar login, atualização de sessão e saída. Nenhum cookie HttpOnly novo foi implantado.
- **Alertas de login.** A tabela de auditoria do Auth não tinha eventos nos últimos sete dias consultados. Não foi implantado alerta de login incomum. Verificar o recebimento dos logs do Auth e definir o destino do alerta.
- **Uploads fora do Automatic Post.** O fluxo Cloudinary para Imagem → Links usa preset sem assinatura. Os controles do navegador não substituem restrições do provedor. Revisar o preset aplicado, exigir upload assinado e validar formato e tamanho no provedor.
- **Cobertura.** Nem todos os formulários da plataforma, regras do Cloudinary e integrações externas foram revisados ponta a ponta. Restou um aviso baixo do esbuild para o servidor de desenvolvimento no Windows. O código de hardening não foi publicado na Vercel neste trabalho.

## Testes

- 285 testes automatizados passaram em instalação isolada. TypeScript e build passaram. A auditoria de dependências de produção ficou sem alertas altos, críticos ou moderados.
- Testes locais em PostgreSQL validaram papéis, limites dos planos, convites, permissões de workspace e a fila de Stories. O Chrome validou, com dados de teste, a sessão e a transição de acesso no Automatic Post.
- A execução automatizada de uma verificação HTTP local adicional com origem externa foi bloqueada pela revisão automática. O controle de origem foi coberto por testes unitários. Não houve tentativa de invasão, força bruta ou publicação real.

## Referências

- [Configuração de autenticação no Supabase](https://supabase.com/docs/guides/security/production-checklist)
- [Segurança de senhas no Supabase](https://supabase.com/docs/guides/auth/password-security)
- [Limites de autenticação no Supabase](https://supabase.com/docs/guides/auth/rate-limits)
- [Aviso remanescente do esbuild](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr)
