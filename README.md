# Zart Compressor

Compressor de vídeo grátis que roda no navegador. Um projeto do grupo Zart.

O vídeo não sai do seu aparelho: a compressão é feita com FFmpeg (ffmpeg.wasm) direto no navegador.

- Modos: por qualidade (CRF) ou tamanho final em MB
- Resolução, FPS e áudio ajustáveis; saída em MP4 (H.264 + AAC)
- Instalável como app no PC (Chrome/Edge → "Instalar Zart Compressor") e funciona offline depois do primeiro uso
- Sem cadastro, sem analytics, sem rastreamento

Site: https://projetozartoficial.github.io/compressordevideo/

## Estrutura

- `index.html`, `app.js` — o compressor
- `assets/js/consent.js` — aviso de cookies (LGPD)
- `privacidade.html`, `termos.html`, `reembolso.html` — páginas legais
- `sw.js`, `manifest.json` — app instalável / offline
- `vendor/ffmpeg/` — motor de compressão (ver `vendor/ffmpeg/LICENSE.md`); o app confere o hash SHA-256 antes de usar

Responsável: wasmorf · Grupo Zart · projetozart@gmail.com
