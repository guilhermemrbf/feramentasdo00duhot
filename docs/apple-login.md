# Login com Apple na Mousefy

A opção fica oculta por padrão. O acesso com Google continua disponível. A configuração vale para o formulário de acesso e convite, para os espaços de trabalho e para o Instagram Intelligence.

## Configuração

1. No Apple Developer, habilite Sign in with Apple no App ID e associe um Services ID para a web. Cadastre o domínio de autenticação e a URL de retorno exibida pelo Supabase, normalmente `https://<projeto>.supabase.co/auth/v1/callback`.
2. No Supabase Auth, habilite Apple com o Services ID e o segredo gerado para o provedor. Guarde a chave privada fora do repositório e do navegador. Programe a renovação do segredo antes de expirar, no máximo a cada seis meses. Consulte o [guia oficial do Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple).
3. Nas URLs de redirecionamento do Supabase, confira os destinos autorizados da Mousefy em cada ambiente. Inclua `/`, `/convite`, `/automacao-instagram`, `/manychat` e `/instagram-intelligence`, com os parâmetros usados na navegação, inclusive `?modo=revisao`.
4. Defina `VITE_APPLE_LOGIN_ENABLED=true` no ambiente de compilação. Reinicie o servidor local ou gere uma nova compilação. Para ocultar a opção, remova a variável ou defina `false` e compile novamente. A flag controla a interface. Para desativar o provedor no servidor, use o painel do Supabase.

## Validação

Execute `node --experimental-strip-types --test tests/apple-login.test.mjs`. Os testes locais verificam a exibição condicional, a chamada OAuth, o destino e o tratamento de erros sem abrir uma sessão externa.

Após configurar o provedor, confira em homologação se o login retorna à tela de origem, preserva o convite e o modo de revisão e permite encerrar a sessão. Teste também o cancelamento e o acesso com Google. Se usar Ocultar Meu E-mail, confira se o endereço privado da Apple corresponde à conta esperada antes de aceitar um convite.
