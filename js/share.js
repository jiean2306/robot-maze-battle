(function (root) {
  'use strict';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bytesToBase64Url(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(b64u) {
    const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function encodePayload(obj) {
    const json = JSON.stringify(obj);
    const rawBytes = new TextEncoder().encode(json);
    if (typeof CompressionStream === 'function') {
      try {
        const cs = new CompressionStream('gzip');
        const writer = cs.writable.getWriter();
        writer.write(rawBytes);
        writer.close();
        const buf = await new Response(cs.readable).arrayBuffer();
        return 'gz.' + bytesToBase64Url(new Uint8Array(buf));
      } catch (_) {}
    }
    return 'raw.' + bytesToBase64Url(rawBytes);
  }

  async function decodePayload(token) {
    if (!token || typeof token !== 'string') throw new Error('Empty share payload');
    if (token.startsWith('gz.')) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('This browser does not support gzip share link decoding.');
      }
      const bytes = base64UrlToBytes(token.slice(3));
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const text = await new Response(ds.readable).text();
      return JSON.parse(text);
    }
    if (token.startsWith('raw.')) {
      const bytes = base64UrlToBytes(token.slice(4));
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    throw new Error('Unknown share format');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
    return Promise.resolve();
  }

  function buildShareUrl(token) {
    const base = window.location.href.split('#')[0];
    return `${base}#share=${token}`;
  }

  function initShare() {
    const Engine = root.MazeBots && root.MazeBots.Engine;
    if (!Engine) return;

    const btnShareChallenge = document.getElementById('btn-share-challenge');
    const btnShareBot = document.getElementById('btn-share-bot');
    const codeStatus = document.getElementById('code-validation-status');

    const modal = document.getElementById('share-modal');
    const summaryEl = document.getElementById('share-preview-summary');
    const codeWrap = document.getElementById('share-code-preview-wrap');
    const codePre = document.getElementById('share-code-preview');
    const statusEl = document.getElementById('share-modal-status');
    const btnAcceptBattle = document.getElementById('btn-share-accept-battle');
    const btnAcceptSetup = document.getElementById('btn-share-accept-setup');
    const btnDismiss = document.getElementById('btn-share-dismiss');
    const btnClose = document.getElementById('btn-close-share');

    let pendingPayload = null;

    function buildChallengePayload() {
      const count = Engine.getActiveBotCount();
      const configs = Engine.getConfigs();
      const slots = [];
      for (let i = 0; i < count; i++) {
        const c = configs[i];
        const entry = {
          role: c.role,
          name: c.name,
          skin: c.skin
        };
        if (c.role === 'ai') {
          entry.presetId = c.presetId;
          entry.aggression = c.aggression;
          entry.caution = c.caution;
          entry.ricochet = c.ricochet;
        } else if (c.role === 'code') {
          entry.codeSource = c.codeSource;
        }
        slots.push(entry);
      }
      return {
        v: 1,
        kind: 'challenge',
        rules: Engine.getRules(),
        slots
      };
    }

    function buildSingleBotPayload() {
      const idx = Engine.getEditingCodeSlotIdx();
      const cfg = Engine.getSlotConfig(idx);
      const draft = Engine.getCodeModalDraft();
      const codeSource = (draft && draft.trim()) ? draft : (cfg ? cfg.codeSource : '');
      return {
        v: 1,
        kind: 'bot',
        slots: [{
          role: 'code',
          name: cfg ? cfg.name : 'SharedBot',
          skin: cfg ? cfg.skin : null,
          codeSource
        }]
      };
    }

    async function shareChallenge() {
      const payload = buildChallengePayload();
      const token = await encodePayload(payload);
      const url = buildShareUrl(token);
      await copyText(url);
      if (btnShareChallenge) {
        const orig = btnShareChallenge.textContent;
        btnShareChallenge.textContent = url.length > 24000 ? 'Copied (Long URL!)' : 'Copied Share Link! ✓';
        setTimeout(() => { btnShareChallenge.textContent = orig; }, 2200);
      }
    }

    async function shareSingleBot() {
      const payload = buildSingleBotPayload();
      const token = await encodePayload(payload);
      const url = buildShareUrl(token);
      await copyText(url);
      if (codeStatus) {
        codeStatus.textContent = url.length > 24000
          ? 'Bot link copied (very large — consider Export .js or Gist for shorter URL).'
          : 'Shareable Bot Link copied to clipboard! ✓';
        codeStatus.className = 'modal-status ok';
      }
    }

    function renderSharePreview(payload, sourceLabel) {
      pendingPayload = payload;
      if (!modal || !summaryEl) return;

      const slots = Array.isArray(payload.slots) ? payload.slots : [];
      const rules = payload.rules;

      const slotsHtml = slots.map((s, idx) => {
        const col = (s.skin && s.skin.primary) || '#2563eb';
        const roleLabel = s.role === 'code' ? 'Custom Code AI' : s.role === 'p1' ? 'Player 1' : s.role === 'p2' ? 'Player 2' : `Built-in AI (${s.presetId || 'preset'})`;
        return `
          <div class="share-slot-pill">
            <span class="podium-dot" style="background:${escapeHtml(col)};"></span>
            <div>
              <strong>Slot ${idx + 1}: ${escapeHtml(s.name || 'Robot')}</strong>
              <span>${escapeHtml(roleLabel)}</span>
            </div>
          </div>
        `;
      }).join('');

      const rulesHtml = rules
        ? `<div class="share-rules-chip">Rules: ${rules.aiAmmo} ammo · ${rules.maxHp} HP · ${rules.bulletDamage} dmg · ${rules.maxBounces} bounces · Storm ${rules.suddenDeathStart > 0 ? rules.suddenDeathStart + 's' : 'OFF'}${rules.seed ? ' · Seed: ' + escapeHtml(rules.seed) : ''}</div>`
        : '<div class="share-rules-chip">Single Fighter Import (keeps your current Arena Rules)</div>';

      summaryEl.innerHTML = `
        <div class="share-source-tag">${escapeHtml(sourceLabel)}</div>
        <div class="share-slots-grid">${slotsHtml}</div>
        ${rulesHtml}
      `;

      const codeBots = slots.filter(s => s.codeSource);
      if (codeWrap && codePre) {
        if (codeBots.length > 0) {
          codeWrap.classList.remove('hidden');
          codePre.textContent = codeBots.map((b, i) => `// === ${b.name || 'Bot ' + (i + 1)} ===\n${b.codeSource}`).join('\n\n');
        } else {
          codeWrap.classList.add('hidden');
          codePre.textContent = '';
        }
      }

      if (statusEl) {
        statusEl.textContent = codeBots.length > 0
          ? 'Review shared JS code above before accepting into your sandbox.'
          : 'Ready to load shared match setup!';
        statusEl.className = 'modal-status';
      }
      modal.classList.remove('hidden');
    }

    function clearHashAndClose() {
      if (window.location.hash) {
        try {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (_) {
          window.location.hash = '';
        }
      }
      pendingPayload = null;
      if (modal) modal.classList.add('hidden');
    }

    async function checkHashForShare() {
      const hash = window.location.hash || '';
      if (!hash || hash.length < 4) return;

      try {
        if (hash.startsWith('#share=')) {
          const token = hash.slice('#share='.length);
          const payload = await decodePayload(token);
          renderSharePreview(payload, 'Shared Arena Link (#share)');
        } else if (hash.startsWith('#gist=')) {
          const gistId = hash.slice('#gist='.length).replace(/[^a-zA-Z0-9]/g, '');
          if (!gistId) return;
          const resp = await fetch(`https://api.github.com/gists/${gistId}`);
          if (!resp.ok) throw new Error(`Gist HTTP ${resp.status}`);
          const data = await resp.json();
          const files = Object.values(data.files || {});
          const jsFile = files.find(f => f.filename && f.filename.endsWith('.js')) || files[0];
          if (!jsFile || !jsFile.content) throw new Error('No bot JS found in Gist.');
          renderSharePreview({
            v: 1,
            kind: 'bot',
            slots: [{ role: 'code', name: (jsFile.filename || 'GistBot').replace(/\.js$/i, '').slice(0, 18), codeSource: jsFile.content }]
          }, `GitHub Gist (#gist=${gistId})`);
        } else if (hash.startsWith('#botUrl=')) {
          const rawUrl = decodeURIComponent(hash.slice('#botUrl='.length));
          if (!rawUrl.startsWith('https://')) throw new Error('Only https:// bot URLs are supported.');
          const resp = await fetch(rawUrl);
          if (!resp.ok) throw new Error(`URL HTTP ${resp.status}`);
          const text = await resp.text();
          renderSharePreview({
            v: 1,
            kind: 'bot',
            slots: [{ role: 'code', name: 'RemoteBot', codeSource: text }]
          }, `Remote Bot URL`);
        }
      } catch (err) {
        if (modal && summaryEl && statusEl) {
          summaryEl.innerHTML = `<div class="share-source-tag err">Could not load share link: ${escapeHtml(err.message || err)}</div>`;
          if (codeWrap) codeWrap.classList.add('hidden');
          statusEl.textContent = 'Invalid or unreachable share link.';
          statusEl.className = 'modal-status err';
          modal.classList.remove('hidden');
        }
      }
    }

    if (btnShareChallenge) btnShareChallenge.addEventListener('click', shareChallenge);
    if (btnShareBot) btnShareBot.addEventListener('click', shareSingleBot);
    if (btnDismiss) btnDismiss.addEventListener('click', clearHashAndClose);
    if (btnClose) btnClose.addEventListener('click', clearHashAndClose);
    if (modal) {
      modal.addEventListener('click', e => {
        if (e.target === modal) clearHashAndClose();
      });
    }
    if (btnAcceptSetup) {
      btnAcceptSetup.addEventListener('click', async () => {
        if (!pendingPayload) return;
        const p = pendingPayload;
        clearHashAndClose();
        await Engine.applySharedSetup(p, false);
      });
    }
    if (btnAcceptBattle) {
      btnAcceptBattle.addEventListener('click', async () => {
        if (!pendingPayload) return;
        const p = pendingPayload;
        clearHashAndClose();
        await Engine.applySharedSetup(p, true);
      });
    }

    window.addEventListener('hashchange', checkHashForShare);
    checkHashForShare();

    root.MazeBots.Share = {
      encodePayload,
      decodePayload,
      buildShareUrl,
      shareChallenge,
      shareSingleBot,
      checkHashForShare,
      closeShareModal: clearHashAndClose
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShare);
  } else {
    setTimeout(initShare, 0);
  }
})(typeof window !== 'undefined' ? window : globalThis);
