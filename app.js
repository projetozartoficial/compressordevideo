/* Zart Compressor — compressão de vídeo 100% no navegador (ffmpeg.wasm). */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const CDN = 'https://cdn.jsdelivr.net/npm/';

/* Bibliotecas: primeiro a cópia do próprio site (vendor/), depois o CDN.
   Cada arquivo tem o hash conferido antes de rodar: se alguém trocar o arquivo
   (no CDN ou no caminho), ele é recusado. */
const LIB = {
  ffmpeg: { local: 'vendor/ffmpeg/ffmpeg.js', cdn: CDN + '@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js', sri: 'sha384-HJcOheArWWImG8iIDY0pbuK4nyRXZYGkzfaCq+ghw2CcjBlDShKWGpC9sTL42Lcu' },
  util: { local: 'vendor/ffmpeg/util.js', cdn: CDN + '@ffmpeg/util@0.12.1/dist/umd/index.js', sri: 'sha384-77TSno5UBOIFbP0dHjJN2umKfrf22jDQ8tKw2BfJqKvoJfUsWnmtW6a5LlkDVdNu' },
  worker: { local: 'vendor/ffmpeg/814.ffmpeg.js', cdn: CDN + '@ffmpeg/ffmpeg@0.12.10/dist/umd/814.ffmpeg.js', sha: 'c4702e2f749671b2f9cf07e4738abaf4511fc0d89525ad6a93bc3c2a8ad0822a', mime: 'text/javascript' },
  core: { local: 'vendor/ffmpeg/ffmpeg-core.js', cdn: CDN + '@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.js', sha: 'c972f5abeafcd5f3949e54edfbdc74a9badb27025809feb1945d468ffbcfb7f1', mime: 'text/javascript' },
  wasm: { local: 'vendor/ffmpeg/ffmpeg-core.wasm', cdn: CDN + '@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.wasm', sha: '2390efa7fb66e7e42dbae15427571a5ffc96b829480904c30f471f0a78967f61', mime: 'application/wasm' }
};

/* Valores aceitos: tudo que vira comando do ffmpeg passa por aqui. */
const ALLOWED = {
  res: ['0', '1080', '720', '540', '480', '360'],
  fps: ['0', '60', '30', '24'],
  aud: ['128', '96', '64', '0'],
  preset: ['ultrafast', 'veryfast', 'medium'],
  engine: ['ff', 'mr']
};
const CRF_MIN = 18, CRF_MAX = 40, MB_MIN = 1, MB_MAX = 4000;
const clampInt = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
const pick = (id) => { const v = $(id).value; return ALLOWED[id].includes(v) ? v : ALLOWED[id][0]; };
const crfVal = () => clampInt($('crf').value, CRF_MIN, CRF_MAX, 27);
const mbVal = () => clampInt($('mb').value, MB_MIN, MB_MAX, 25);

const S = { file: null, dur: 0, w: 0, h: 0, mode: 'q', out: null, outName: '', running: false, cancelled: false };
let ff = null, ffLoad = null, recStop = null, dlApi = null;

const fmtB = b => b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const crfTxt = c => c <= 20 ? 'praticamente sem perda, arquivo maior' : c <= 24 ? 'qualidade alta' : c <= 29 ? 'quase igual ao original, bem mais leve' : c <= 34 ? 'bem leve, perde detalhe em movimento' : 'muito leve, qualidade baixa';

/* ---------- ajustes lembrados (só com consentimento) ---------- */
const KEEP = ['crf', 'mb', 'res', 'fps', 'aud', 'preset', 'engine'];
const PREF_KEY = 'zart-compressor-ajustes';
const consent = window.zartConsent || { preferencias: () => false, onChange: () => {} };
function loadPrefs() {
  if (!consent.preferencias()) return;
  try {
    const s = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (s && typeof s === 'object') {
      if (s.crf != null) $('crf').value = clampInt(s.crf, CRF_MIN, CRF_MAX, 27);
      if (s.mb != null) $('mb').value = clampInt(s.mb, MB_MIN, MB_MAX, 25);
      ['res', 'fps', 'aud', 'preset', 'engine'].forEach(k => { if (ALLOWED[k].includes(String(s[k]))) $(k).value = String(s[k]); });
      if (s.mode === 'q' || s.mode === 's') setMode(s.mode, true);
    }
  } catch (e) {}
}
function savePrefs() {
  if (!consent.preferencias()) return;
  try { const o = { mode: S.mode }; KEEP.forEach(k => o[k] = $(k).value); localStorage.setItem(PREF_KEY, JSON.stringify(o)); } catch (e) {}
}
consent.onChange(ok => { if (ok) savePrefs(); else { try { localStorage.removeItem(PREF_KEY); } catch (e) {} } });

function setMode(m, quiet) {
  S.mode = m === 's' ? 's' : 'q';
  $('mQ').setAttribute('aria-pressed', String(S.mode === 'q'));
  $('mS').setAttribute('aria-pressed', String(S.mode === 's'));
  $('boxQ').hidden = S.mode !== 'q'; $('boxS').hidden = S.mode !== 's';
  if (!quiet) savePrefs();
  sync();
}
$('mQ').addEventListener('click', () => setMode('q'));
$('mS').addEventListener('click', () => setMode('s'));

function setHint(el, strong, rest, warn) {
  el.textContent = ''; el.classList.toggle('warn', !!warn);
  if (strong) { const b = document.createElement('b'); b.textContent = strong; el.append(b, ' '); }
  el.append(rest);
}
function sync() {
  const c = crfVal(); $('crfV').textContent = c; $('crfTxt').textContent = crfTxt(c);
  document.querySelectorAll('#qChips button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.crf === c)));
  document.querySelectorAll('#sChips button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.mb === mbVal())));
  if (S.dur && S.file) {
    const k = vKbps();
    if (k <= 150) setHint($('sHint'), 'Muito apertado:', 'vai ficar borrado. Aumente o tamanho ou baixe a resolução.', true);
    else setHint($('sHint'), '', 'O vídeo vai sair a uns ' + k + ' kbps' + (mbVal() * 1048576 >= S.file.size ? ' (o original já é menor que isso).' : '.'));
  }
}
$('qChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('crf').value = b.dataset.crf; sync(); savePrefs(); } });
$('sChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('mb').value = b.dataset.mb; sync(); savePrefs(); } });
KEEP.forEach(k => $(k).addEventListener('input', () => { sync(); savePrefs(); }));
$('mb').addEventListener('change', () => { $('mb').value = mbVal(); sync(); savePrefs(); });

function vKbps() {
  const a = +pick('aud');
  const total = mbVal() * 8388.608 * 0.96 / S.dur;
  return Math.max(50, Math.floor(total - a));
}

/* ---------- escolher arquivo ---------- */
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f && !S.running) useFile(f); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f && !S.running) useFile(f); });
$('pick').addEventListener('change', e => { const f = e.target.files[0]; if (f) useFile(f); e.target.value = ''; });
const choose = () => { if (!S.running) $('pick').click(); };
$('swap').addEventListener('click', choose);
$('newv').addEventListener('click', choose);

function useFile(f) {
  S.file = f; S.dur = 0; S.out = null;
  $('out').style.display = 'none';
  const v = $('preview'); if (v.src) URL.revokeObjectURL(v.src);
  v.src = URL.createObjectURL(f); v.style.display = 'block'; drop.style.display = 'none'; $('info').style.display = 'flex';
  $('iName').textContent = f.name; $('iSize').textContent = fmtB(f.size); $('iDur').textContent = '…'; $('iRes').textContent = '…';
  $('go').disabled = false;
  v.onloadedmetadata = () => { S.dur = isFinite(v.duration) ? v.duration : 0; S.w = v.videoWidth; S.h = v.videoHeight; $('iDur').textContent = S.dur ? fmtT(S.dur) : '?'; $('iRes').textContent = S.w ? S.w + '×' + S.h : '?'; sync(); };
  v.onerror = () => { $('iDur').textContent = '?'; $('iRes').textContent = 'prévia indisponível'; };
}

/* ---------- carregar bibliotecas com verificação ---------- */
function loadScript(src, sri) {
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.integrity = sri; s.crossOrigin = 'anonymous';
    s.onload = ok; s.onerror = () => { s.remove(); no(new Error('falhou: ' + src)); };
    document.head.appendChild(s);
  });
}
async function loadLibScripts() {
  if (window.FFmpegWASM && window.FFmpegUtil) return;
  for (const k of ['ffmpeg', 'util']) {
    try { await loadScript(LIB[k].local, LIB[k].sri); }
    catch (e) { await loadScript(LIB[k].cdn, LIB[k].sri); }
  }
}
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
async function fetchBytes(url, onProgress) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const total = +r.headers.get('Content-Length') || 0;
  if (!r.body || !onProgress) return await r.arrayBuffer();
  const rd = r.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress(got, total); }
  const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}
async function verifiedBlobURL(lib, onProgress) {
  let lastErr, badHash = null;
  for (const url of [lib.local, lib.cdn]) {
    try {
      const buf = await fetchBytes(url, onProgress);
      const h = hex(await crypto.subtle.digest('SHA-256', buf));
      if (h !== lib.sha) { badHash = new Error('arquivo do motor não confere (hash diferente), por segurança ele foi recusado'); continue; }
      return URL.createObjectURL(new Blob([buf], { type: lib.mime }));
    } catch (e) { lastErr = e; }
  }
  throw badHash || lastErr;
}

/* ---------- motor ffmpeg ---------- */
function loadFF() {
  if (ffLoad) return ffLoad;
  ffLoad = (async () => {
    if (!window.crypto || !crypto.subtle) throw new Error('o navegador não tem verificação de arquivos (abra por https)');
    status('Baixando o motor de compressão (só na primeira vez)…', 0);
    await loadLibScripts();
    const worker = await verifiedBlobURL(LIB.worker);
    const core = await verifiedBlobURL(LIB.core);
    const wasm = await verifiedBlobURL(LIB.wasm, (got, total) => { if (total) status('Baixando o motor: ' + fmtB(got) + ' de ' + fmtB(total), got / total * 100); });
    const f = new FFmpegWASM.FFmpeg();
    f.on('log', ({ message }) => onLog(message));
    status('Ligando o motor…', 100);
    await f.load({ coreURL: core, wasmURL: wasm, classWorkerURL: worker });
    ff = f; return f;
  })();
  ffLoad.catch(() => { ffLoad = null; });
  return ffLoad;
}
function onLog(m) {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(m);
  if (d && !S.dur) S.dur = +d[1] * 3600 + +d[2] * 60 + +d[3];
  const t = /time=\s*(\d+):(\d+):([\d.]+)/.exec(m);
  if (t && S.dur) {
    const s = +t[1] * 3600 + +t[2] * 60 + +t[3]; const sp = /speed=\s*([\d.]+)x/.exec(m);
    let msg = 'Comprimindo: ' + fmtT(s) + ' de ' + fmtT(S.dur);
    if (sp && +sp[1] > 0) msg += ' · ' + (+sp[1]).toFixed(2) + 'x · faltam ~' + fmtT((S.dur - s) / +sp[1]);
    status(msg, Math.min(99, s / S.dur * 100));
  }
}

async function runFF() {
  const f = await loadFF(); if (S.cancelled) return null;
  // nome interno fixo: o nome do arquivo do usuário nunca entra no comando
  const ext = ((S.file.name.match(/\.[a-z0-9]{1,5}$/i) || ['.mp4'])[0]).toLowerCase();
  let inp, mounted = false;
  try {
    const named = new File([S.file], 'entrada' + ext, { type: S.file.type });
    await f.createDir('/in').catch(() => {});
    await f.mount('WORKERFS', { files: [named] }, '/in'); inp = '/in/entrada' + ext; mounted = true;
  } catch (e) {
    status('Carregando o vídeo na memória…', 0);
    inp = 'entrada' + ext; await f.writeFile(inp, new Uint8Array(await S.file.arrayBuffer()));
  }
  const out = 'saida.mp4', args = ['-hide_banner', '-i', inp];
  const vf = [], r = +pick('res'), fps = +pick('fps');
  if (r && S.h && Math.min(S.w, S.h) > r) vf.push(S.w >= S.h ? 'scale=-2:' + r : 'scale=' + r + ':-2');
  if (fps) vf.push('fps=' + fps);
  if (vf.length) args.push('-vf', vf.join(','));
  args.push('-c:v', 'libx264', '-preset', pick('preset'), '-pix_fmt', 'yuv420p');
  if (S.mode === 'q') args.push('-crf', String(crfVal()));
  else { const k = vKbps(); args.push('-b:v', k + 'k', '-maxrate', Math.round(k * 1.3) + 'k', '-bufsize', k * 2 + 'k'); }
  const a = +pick('aud'); if (a) args.push('-c:a', 'aac', '-b:a', a + 'k'); else args.push('-an');
  args.push('-movflags', '+faststart', '-y', out);
  status('Comprimindo…', 0);
  const code = await f.exec(args);
  if (S.cancelled) return null;
  if (code !== 0) throw new Error('o ffmpeg não conseguiu ler esse vídeo (código ' + code + ')');
  const data = await f.readFile(out);
  try { await f.deleteFile(out); } catch (e) {}
  if (mounted) { try { await f.unmount('/in'); } catch (e) {} } else { try { await f.deleteFile(inp); } catch (e) {} }
  return new Blob([data.buffer], { type: 'video/mp4' });
}

/* ---------- motor alternativo: gravador do navegador (tempo real) ---------- */
async function runRec() {
  if (!window.MediaRecorder) throw new Error('esse navegador não tem gravador de vídeo');
  const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)); if (!mime) throw new Error('formato de gravação não suportado');
  const v = document.createElement('video'); v.src = URL.createObjectURL(S.file); v.playsInline = true;
  await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('o navegador não abre esse formato')); });
  S.dur = v.duration; let w = v.videoWidth, h = v.videoHeight; const r = +pick('res');
  if (r && Math.min(w, h) > r) { const k = r / Math.min(w, h); w = Math.round(w * k / 2) * 2; h = Math.round(h * k / 2) * 2; }
  const fps = +pick('fps') || 30;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d');
  const stream = cv.captureStream(fps);
  const a = +pick('aud'); let ac = null;
  if (a) { try { ac = new AudioContext(); const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination(); src.connect(dst); dst.stream.getAudioTracks().forEach(t => stream.addTrack(t)); } catch (e) {} } else v.muted = true;
  const c = crfVal();
  const vb = S.mode === 's' ? vKbps() * 1000 : Math.round(w * h * fps * (c <= 22 ? 0.11 : c <= 27 ? 0.075 : c <= 32 ? 0.05 : 0.035));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: vb, audioBitsPerSecond: (a || 64) * 1000 });
  const parts = []; rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const draw = () => { cx.drawImage(v, 0, 0, w, h); if (S.dur) status('Gravando: ' + fmtT(v.currentTime) + ' de ' + fmtT(S.dur) + ' (leva o tempo do vídeo)', v.currentTime / S.dur * 100); if (!v.ended && !v.paused) v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw); };
  const done = new Promise(ok => { rec.onstop = ok; });
  recStop = () => { try { v.pause(); if (rec.state !== 'inactive') rec.stop(); } catch (e) {} };
  v.onended = () => { if (rec.state !== 'inactive') rec.stop(); };
  rec.start(1000); await v.play(); draw();
  await done; recStop = null;
  if (ac) ac.close(); URL.revokeObjectURL(v.src);
  if (S.cancelled) return null;
  return new Blob(parts, { type: mime.split(';')[0] });
}

/* ---------- rodar ---------- */
function status(t, p, err) {
  const st = $('stat'); st.textContent = t; st.classList.toggle('err', !!err);
  if (p != null) { const v = Math.floor(p); $('barI').style.width = p + '%'; $('pct').textContent = v + '%'; $('bar').setAttribute('aria-valuenow', String(v)); }
}
function setControls(dis) { document.querySelectorAll('.tool select,.tool input,.chips button,.tabs button').forEach(e => e.disabled = dis); $('swap').disabled = dis; }
function lock(on) { S.running = on; $('go').disabled = on || !S.file; $('run').style.display = on ? 'block' : 'none'; setControls(on); }

$('go').addEventListener('click', async () => {
  if (!S.file || S.running) return;
  if (S.mode === 's') { $('mb').value = mbVal(); sync(); }
  S.cancelled = false; S.out = null; $('out').style.display = 'none'; lock(true); $('runT').textContent = 'Comprimindo…'; status('Preparando…', 0);
  $('cancel').focus();
  const t0 = performance.now(); let blob = null, engine = pick('engine');
  try {
    if (engine === 'ff') {
      try { blob = await runFF(); }
      catch (e) {
        if (S.cancelled) throw e; console.warn(e);
        if (!ff) { status('O motor ffmpeg não carregou aqui (' + (e.message || e) + '). Usando o gravador do navegador…', 0); engine = 'mr'; blob = await runRec(); }
        else throw e;
      }
    } else blob = await runRec();
    if (!blob || S.cancelled) { lock(false); return; }
    const isMp4 = blob.type.includes('mp4');
    const base = S.file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'video';
    S.out = blob; S.outName = base + '-comprimido.' + (isMp4 ? 'mp4' : 'webm');
    lock(false);
    showResult((performance.now() - t0) / 1000, engine);
  } catch (e) {
    if (S.cancelled) return;
    S.running = false; $('go').disabled = false; setControls(false);
    $('runT').textContent = 'Não deu certo';
    status('Erro: ' + (e.message || e) + '. Tente o outro motor ou outro vídeo.', null, true);
  }
});

function cancel() {
  if (!S.running) return; S.cancelled = true;
  if (recStop) recStop();
  if (ff) { try { ff.terminate(); } catch (e) {} ff = null; ffLoad = null; }
  lock(false); $('go').focus();
}
$('cancel').addEventListener('click', cancel);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.running) cancel(); });

function showResult(secs, engine) {
  const a = S.file.size, b = S.out.size, pct = Math.round((1 - b / a) * 100);
  const t = $('outT'); t.textContent = '';
  if (pct > 0) { const s = document.createElement('b'); s.textContent = pct + '%'; t.append('Ficou ', s, ' menor'); }
  else { const s = document.createElement('b'); s.textContent = 'CRF maior'; t.append('Não diminuiu: tente ', s, ' ou resolução menor'); }
  $('sA').textContent = fmtB(a); $('sB').textContent = fmtB(b);
  $('bB').style.width = Math.max(2, Math.min(100, b / a * 100)) + '%';
  const r = $('result'); if (r.src) URL.revokeObjectURL(r.src); r.src = URL.createObjectURL(S.out);
  $('dlMsg').textContent = 'Feito em ' + fmtT(secs) + (engine === 'mr' ? ' com o gravador do navegador' : '') + ' · ' + S.outName;
  $('out').style.display = 'grid';
  t.focus({ preventScroll: true });
  $('out').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
$('again').addEventListener('click', () => { document.querySelector('.tool').scrollIntoView(); $('go').focus({ preventScroll: true }); });

/* ---------- baixar ---------- */
try { const p = window.claude && window.claude.use && window.claude.use('downloads'); if (p) p.then(d => { dlApi = d; }).catch(() => {}); } catch (e) {}
$('dl').addEventListener('click', async () => {
  if (!S.out) return;
  if (dlApi) {
    try { await dlApi.save({ filename: S.outName, data: S.out }); $('dlMsg').textContent = 'Salvo: ' + S.outName; return; }
    catch (e) { if (e && e.code === 'declined') { $('dlMsg').textContent = 'Download cancelado.'; return; } if (e && e.code === 'rate_limited') { $('dlMsg').textContent = 'Espere um segundo e tente de novo.'; return; } }
  }
  const u = URL.createObjectURL(S.out), l = document.createElement('a'); l.href = u; l.download = S.outName; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  $('dlMsg').textContent = 'Se não baixou, clique com o botão direito no vídeo e escolha "Salvar vídeo como".';
});

/* ---------- instalar como app ---------- */
let instEv = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instEv = e; $('install').style.display = 'inline-flex'; });
addEventListener('appinstalled', () => { instEv = null; $('install').style.display = 'none'; });
$('install').addEventListener('click', async () => { if (!instEv) { $('instHelp').style.display = 'block'; return; } instEv.prompt(); try { await instEv.userChoice; } catch (e) {} instEv = null; $('install').style.display = 'none'; });
if ('launchQueue' in window) launchQueue.setConsumer(async p => { if (p.files && p.files.length) { const f = await p.files[0].getFile(); if (!S.running) useFile(f); } });
const standalone = matchMedia('(display-mode: standalone)').matches;
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/(^|\.)claude(usercontent)?\.(ai|com)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!standalone) setTimeout(() => { if (!instEv) $('instHelp').style.display = 'block'; }, 4000);
}

loadPrefs();
sync();
})();
