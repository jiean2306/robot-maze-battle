(function (root) {
  'use strict';

  let isRunning = false;
  let stopRequested = false;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initHeadlessUI() {
    const Engine = root.MazeBots && root.MazeBots.Engine;
    if (!Engine) return;

    const modal = document.getElementById('turbo-modal');
    const btnSetup = document.getElementById('btn-turbo-setup');
    const btnArena = document.getElementById('btn-turbo-arena');
    const btnVictory = document.getElementById('btn-turbo-victory');
    const btnClose = document.getElementById('btn-close-turbo');
    const btnClose2 = document.getElementById('btn-close-turbo-2');
    const countSelect = document.getElementById('turbo-count-select');
    const btnStart = document.getElementById('btn-turbo-start');
    const btnStop = document.getElementById('btn-turbo-stop');
    const btnOpenLb = document.getElementById('btn-turbo-open-lb');
    const progressFill = document.getElementById('turbo-progress-fill');
    const statusText = document.getElementById('turbo-status-text');
    const standingsPreview = document.getElementById('turbo-standings-preview');
    const logList = document.getElementById('turbo-log-list');

    if (!modal) return;

    function renderStandings() {
      if (!standingsPreview) return;
      const lb = Engine.getLeaderboardState();
      const entries = Object.values(lb.entries || {}).sort((a, b) => (b.points || 0) - (a.points || 0));
      if (!entries.length) {
        standingsPreview.innerHTML = '<div class="turbo-empty">Run a batch to populate tournament standings and evolve self-learning brains.</div>';
        return;
      }
      standingsPreview.innerHTML = entries.slice(0, 4).map((e, i) => {
        const gp = Math.max(1, e.games || 0);
        const winPct = Math.round(((e.wins || 0) / gp) * 100);
        return `
          <div class="turbo-standing-chip">
            <span class="podium-dot" style="background:${e.color || '#2563eb'};"></span>
            <div class="turbo-standing-meta">
              <strong>#${i + 1} ${escapeHtml(e.name)}</strong>
              <span>${e.points} pts · ${e.wins}W/${gp}G (${winPct}%) · ${e.kills} kills</span>
            </div>
          </div>
        `;
      }).join('');
    }

    function openTurboModal(autoStart = false) {
      if (!isRunning) {
        if (progressFill) progressFill.style.width = '0%';
        if (statusText) statusText.textContent = 'Ready — lockstep physics + Worker ticks (zero dropped frames, zero audio).';
        renderStandings();
      }
      modal.classList.remove('hidden');
      if (autoStart && !isRunning) {
        runBatch();
      }
    }

    function closeTurboModal() {
      if (isRunning) {
        stopRequested = true;
        Engine.stopAllAudioAndWorkers();
      }
      modal.classList.add('hidden');
    }

    async function runBatch() {
      if (isRunning) return;
      const total = Math.max(1, Math.min(100, Number(countSelect?.value) || 10));
      isRunning = true;
      stopRequested = false;

      if (btnStart) btnStart.disabled = true;
      if (btnStop) btnStop.disabled = false;
      if (countSelect) countSelect.disabled = true;
      if (logList) logList.innerHTML = '';
      if (progressFill) progressFill.style.width = '0%';

      const tStart = performance.now();
      let completed = 0;

      try {
        for (let m = 1; m <= total; m++) {
          if (stopRequested) break;
          if (statusText) {
            statusText.textContent = `Simulating match ${m} / ${total} in lockstep...`;
          }

          const res = await Engine.runHeadlessMatch();
          if (res && res.aborted) {
            stopRequested = true;
            break;
          }
          completed = m;
          const pct = Math.round((m / total) * 100);
          if (progressFill) progressFill.style.width = `${pct}%`;

          if (logList) {
            const wName = res.winner ? res.winner.name : 'Draw';
            const wColor = res.winner ? res.winner.color : '#64748b';
            const notesHtml = res.learningNotes && res.learningNotes.length
              ? `<div class="turbo-learn-note">${escapeHtml(res.learningNotes[0])}</div>`
              : '';
            const li = document.createElement('li');
            li.className = 'turbo-log-item';
            li.innerHTML = `
              <div class="turbo-log-top">
                <span><strong>Match #${m}</strong> · Winner: <strong style="color:${wColor};">${escapeHtml(wName)}</strong> (${res.winner ? res.winner.kills : 0} kills)</span>
                <span>${escapeHtml(res.duration)}</span>
              </div>
              ${notesHtml}
            `;
            logList.prepend(li);
          }

          renderStandings();
          await new Promise(r => setTimeout(r, 12));
        }

        const elapsedSec = ((performance.now() - tStart) / 1000).toFixed(2);
        if (statusText) {
          statusText.textContent = stopRequested
            ? `Stopped after ${completed} match${completed === 1 ? '' : 'es'} (${elapsedSec}s).`
            : `Completed ${completed} lockstep match${completed === 1 ? '' : 'es'} in ${elapsedSec}s! ✓`;
        }
        Engine.refreshSetupUI();
      } catch (err) {
        if (statusText) statusText.textContent = `Turbo error: ${err.message || err}`;
      } finally {
        isRunning = false;
        stopRequested = false;
        if (btnStart) btnStart.disabled = false;
        if (btnStop) btnStop.disabled = true;
        if (countSelect) countSelect.disabled = false;
      }
    }

    if (btnSetup) btnSetup.addEventListener('click', () => openTurboModal(false));
    if (btnArena) btnArena.addEventListener('click', () => openTurboModal(false));
    if (btnVictory) btnVictory.addEventListener('click', () => openTurboModal(false));
    if (btnClose) btnClose.addEventListener('click', closeTurboModal);
    if (btnClose2) btnClose2.addEventListener('click', closeTurboModal);
    modal.addEventListener('click', e => {
      if (e.target === modal) closeTurboModal();
    });
    if (btnStart) btnStart.addEventListener('click', runBatch);
    if (btnStop) {
      btnStop.addEventListener('click', () => {
        stopRequested = true;
        if (statusText) statusText.textContent = 'Stopping after current match...';
      });
    }
    if (btnOpenLb) {
      btnOpenLb.addEventListener('click', () => {
        closeTurboModal();
        Engine.openLeaderboardModal();
      });
    }

    root.MazeBots.Headless = {
      openTurboModal,
      closeTurboModal,
      runBatch,
      isRunning: () => isRunning
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeadlessUI);
  } else {
    setTimeout(initHeadlessUI, 0);
  }
})(typeof window !== 'undefined' ? window : globalThis);
