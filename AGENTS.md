# Architecture rules
- Keep batch metadata cleaning browser-local in isolated media helpers and a dedicated section below the existing individual tool; user media must never leave the device.
- Use a single FFmpeg WASM worker for stream-copy video cleaning and sequential ZIP writes; terminate the worker on cancellation and release per-file resources.
- Keep tool destinations and descriptions in the shared catalog so home, navigation, search and saved tool IDs stay consistent; retired tool URLs use route redirects.
# Interface da Mousefy
- Em telas operacionais, use linguagem acessível para quem está começando. Mostre a conta afetada, o estado observado, a regra dos indicadores e o próximo passo no próprio painel. Diferencie erros da integração de restrições confirmadas pelo provedor.
