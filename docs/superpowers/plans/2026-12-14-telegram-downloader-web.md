# Telegram Downloader Web Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Ler a origem aberta no Telegram Web e salvar um ZIP local completo das mídias autorizadas.
**Architecture:** Painel lateral Manifest V3, leitor isolado acionado pelo clique, índice por origem e escritor local. Versão 1 permanece publicada até a prova real.
**Tech Stack:** Chrome 120+, JavaScript, zip.js e esbuild existentes.
**Spec:** docs/superpowers/specs/2026-12-14-telegram-downloader-web-design.md

## Global Constraints
Atuar só em apps/telegram-downloader-extension até a homologação. Sem credenciais, chamadas privadas, alteração do Sync ou exportação de conteúdo protegido. Uma origem por vez.

## Review Focus
- Paginação virtualizada sem evidência de início ou fim deve interromper.
- Troca de tópico, aba ou conta invalida referências.
- Álbuns com nomes iguais precisam manter todas as posições.
- Permissão desconhecida bloqueia leitura do original.
- Queda, cancelamento ou truncamento não podem confirmar um ZIP parcial.

### 1. Provar a leitura
- [ ] Verificar WebK e WebA no Chrome e no código público de interface. Registrar se existem sinais observáveis de conta, histórico completo, tópicos, permissões e originais.
- [ ] Criar testes em web.test.mjs para os quatro primeiros riscos e verificar falha inicial com node --test web.test.mjs.
- [ ] Implementar em web.mjs a validação de escopo e a indexação local das páginas. Retestar e registrar commit isolado.

### 2. Piloto local
- [ ] Validar com arquivos de teste o fluxo de ZIP, cancelamento e tamanhos em web.test.mjs antes de implementar archive.mjs.
- [ ] Montar piloto em subpasta web com manifest.json, background.js, painel, estilos e leitor. Empacotar separadamente com build-web.mjs. Não distribuir um modo sem comprovação.
- [ ] Testar o pacote no Chrome isolado, extração e comparação dos bytes. Registrar limitações e commit.

### 3. Homologação e distribuição
- [ ] No Chrome scale validar canal, grupo privado autorizado, Geral e dois tópicos nos dois clientes. Conferir hashes e contagens de mídias em várias páginas.
- [ ] Se qualquer capacidade faltar, bloquear distribuição e documentar a evidência. Se tudo passar, atualizar o ZIP em src/lib/tool-packages, src/lib/downloads.ts, src/lib/tool-packages.server.ts, src/routes/telegram-downloader.tsx e src/lib/tool-catalog.ts.
- [ ] Testar build, conferir revisão, commit, publicação e hash do download na Mousefy.
