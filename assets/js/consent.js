/*
 * Aviso de cookies e armazenamento local (LGPD) — Zart Compressor.
 *
 * O site não usa cookies de rastreamento, anúncios nem analytics.
 * - Essencial (sempre ativo): guardar a própria escolha deste aviso e a cópia
 *   offline do site/motor de compressão (para o app instalado funcionar).
 * - Preferências (opcional): lembrar os ajustes de compressão entre visitas.
 *   Só é gravado se a pessoa clicar em "Aceitar".
 * O link "Preferências de cookies" no rodapé reabre este aviso.
 */
(function () {
  'use strict';
  var KEY = 'zart-consentimento';
  var listeners = [];

  function read() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v.preferencias === 'boolean' ? v : null; }
    catch (e) { return null; }
  }
  function write(pref) {
    try { localStorage.setItem(KEY, JSON.stringify({ preferencias: pref, data: new Date().toISOString() })); } catch (e) {}
    listeners.forEach(function (cb) { try { cb(pref); } catch (e) {} });
  }

  window.zartConsent = {
    preferencias: function () { var v = read(); return !!(v && v.preferencias); },
    onChange: function (cb) { listeners.push(cb); }
  };

  var css = '#zc-cookies{position:fixed;left:12px;right:12px;bottom:12px;z-index:50;max-width:720px;margin:0 auto;background:#05060d;color:#eef0ff;border:1px solid #4a55c9;border-radius:16px;padding:18px 20px;box-shadow:0 20px 50px rgba(0,0,0,.55);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
    '#zc-cookies h2{font-size:18px;margin:0 0 6px}#zc-cookies p{margin:0 0 12px;color:#b4bbe0}#zc-cookies a{color:#9aa6ff}' +
    '#zc-cookies .b{display:flex;flex-wrap:wrap;gap:10px}#zc-cookies button{font:inherit;font-weight:700;min-height:44px;padding:8px 18px;border-radius:10px;cursor:pointer}' +
    '#zc-cookies .ok{background:#9aa6ff;color:#0b1440;border:0}#zc-cookies .no{background:none;color:#eef0ff;border:1px solid #4a55c9}' +
    '#zc-cookies button:focus-visible,#zc-cookies a:focus-visible{outline:3px solid #ffd479;outline-offset:2px}';

  var box = null, lastFocus = null;
  function close() { if (box) { box.remove(); box = null; } if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  function open(fromUser) {
    if (box) return;
    lastFocus = fromUser ? document.activeElement : null;
    if (!document.getElementById('zc-css')) { var s = document.createElement('style'); s.id = 'zc-css'; s.textContent = css; document.head.appendChild(s); }
    box = document.createElement('section');
    box.id = 'zc-cookies';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-labelledby', 'zc-t');
    box.innerHTML = '<h2 id="zc-t">Cookies e dados no seu navegador</h2>' +
      '<p>Não usamos cookies de rastreamento nem anúncios. Com a sua permissão, guardamos só os seus ajustes de compressão neste navegador, para você não ter que escolher de novo. ' +
      'Saiba mais na <a href="privacidade.html">Política de Privacidade</a>.</p>' +
      '<div class="b"><button type="button" class="ok">Aceitar</button><button type="button" class="no">Recusar</button></div>';
    box.querySelector('.ok').addEventListener('click', function () { write(true); close(); });
    box.querySelector('.no').addEventListener('click', function () { write(false); close(); });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && read()) { e.stopPropagation(); close(); } });
    document.body.appendChild(box);
    if (fromUser) box.querySelector('.ok').focus();
  }

  function init() {
    if (!read()) open(false);
    document.querySelectorAll('[data-cookies]').forEach(function (b) { b.addEventListener('click', function () { open(true); }); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
