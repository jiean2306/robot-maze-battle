(function (root) {
  'use strict';

  function initTouch() {
    const Engine = root.MazeBots && root.MazeBots.Engine;
    if (!Engine) return;

    const bar = document.getElementById('touch-controls-bar');
    const joyBase = document.getElementById('touch-joystick-base');
    const joyThumb = document.getElementById('touch-joystick-thumb');
    const btnFire = document.getElementById('touch-btn-fire');
    const btnRegen = document.getElementById('touch-btn-regen');
    const btnToggle = document.getElementById('btn-touch-toggle');

    const isCoarsePointer = Boolean(
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (navigator.maxTouchPoints && navigator.maxTouchPoints > 0)
    );

    let touchMode = 'auto'; // 'auto' | 'on' | 'off'
    const state = {
      active: false,
      angle: 0,
      magnitude: 0,
      fire: false,
      regen: false
    };

    let joyPointerId = null;
    const firePointerIds = new Set();

    function shouldShowBar() {
      const ctx = Engine.getTouchContext();
      if (!ctx.inArena || !ctx.hasHuman) return false;
      if (touchMode === 'on') return true;
      if (touchMode === 'off') return false;
      return isCoarsePointer || window.innerWidth <= 900;
    }

    function updateToggleUI() {
      if (!btnToggle) return;
      const label = touchMode === 'on' ? 'Touch: ON' : touchMode === 'off' ? 'Touch: OFF' : 'Touch: Auto';
      btnToggle.textContent = label;
      btnToggle.classList.toggle('toggle-on', touchMode === 'on' || (touchMode === 'auto' && isCoarsePointer));
    }

    function refreshVisibility() {
      if (!bar) return;
      const show = shouldShowBar();
      bar.classList.toggle('hidden', !show);
      if (!show) {
        joyPointerId = null;
        firePointerIds.clear();
        state.active = false;
        state.magnitude = 0;
        state.fire = false;
        state.regen = false;
        if (joyThumb) joyThumb.style.transform = 'translate(0px, 0px)';
        return;
      }

      const ctx = Engine.getTouchContext();
      const hb = ctx.humanBot;
      if (hb && btnFire) {
        btnFire.classList.toggle('aimbot-armed', hb.aimbotReady);
        btnFire.textContent = hb.aimbotReady ? 'FIRE · AIMBOT!' : `FIRE (${hb.ammo})`;
      }
      if (hb && btnRegen) {
        const canRegen = hb.regenCooldown <= 0 && hb.ammo >= 3 && hb.hp < hb.maxHp;
        btnRegen.classList.toggle('regen-ready', canRegen);
        btnRegen.textContent = hb.regenCooldown > 0
          ? `REGEN (${Math.ceil(hb.regenCooldown)}s)`
          : 'REGEN (+10%)';
      }
    }

    function updateJoystickFromPoint(clientX, clientY) {
      if (!joyBase || !joyThumb) return;
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.36;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, maxR);
      const ang = Math.atan2(dy, dx);
      const tx = Math.cos(ang) * clamped;
      const ty = Math.sin(ang) * clamped;

      joyThumb.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
      state.active = true;
      state.angle = ang;
      state.magnitude = maxR > 0 ? Math.min(1, clamped / maxR) : 0;
    }

    if (joyBase) {
      joyBase.addEventListener('pointerdown', e => {
        if (joyPointerId !== null) return;
        e.preventDefault();
        joyPointerId = e.pointerId;
        try { joyBase.setPointerCapture(e.pointerId); } catch (_) {}
        updateJoystickFromPoint(e.clientX, e.clientY);
      });

      joyBase.addEventListener('pointermove', e => {
        if (e.pointerId !== joyPointerId) return;
        e.preventDefault();
        updateJoystickFromPoint(e.clientX, e.clientY);
      });

      const releaseJoy = e => {
        if (e.pointerId !== joyPointerId) return;
        joyPointerId = null;
        state.active = false;
        state.magnitude = 0;
        if (joyThumb) joyThumb.style.transform = 'translate(0px, 0px)';
      };
      joyBase.addEventListener('pointerup', releaseJoy);
      joyBase.addEventListener('pointercancel', releaseJoy);
    }

    if (btnFire) {
      btnFire.addEventListener('pointerdown', e => {
        e.preventDefault();
        firePointerIds.add(e.pointerId);
        state.fire = true;
        btnFire.classList.add('pressed');
        try { btnFire.setPointerCapture(e.pointerId); } catch (_) {}
      });
      const releaseFire = e => {
        firePointerIds.delete(e.pointerId);
        if (firePointerIds.size === 0) {
          state.fire = false;
          btnFire.classList.remove('pressed');
        }
      };
      btnFire.addEventListener('pointerup', releaseFire);
      btnFire.addEventListener('pointercancel', releaseFire);
    }

    if (btnRegen) {
      btnRegen.addEventListener('pointerdown', e => {
        e.preventDefault();
        state.regen = true;
        btnRegen.classList.add('pressed');
      });
      const releaseRegen = () => {
        state.regen = false;
        btnRegen.classList.remove('pressed');
      };
      btnRegen.addEventListener('pointerup', releaseRegen);
      btnRegen.addEventListener('pointercancel', releaseRegen);
    }

    if (btnToggle) {
      btnToggle.addEventListener('click', () => {
        touchMode = touchMode === 'auto' ? 'on' : touchMode === 'on' ? 'off' : 'auto';
        updateToggleUI();
        refreshVisibility();
      });
    }

    updateToggleUI();
    window.addEventListener('resize', refreshVisibility);
    setInterval(refreshVisibility, 160);

    root.MazeBots.Touch = {
      getInput: () => ({
        active: state.active,
        angle: state.angle,
        magnitude: state.magnitude,
        fire: state.fire,
        regen: state.regen
      }),
      refreshVisibility,
      setMode: mode => {
        if (mode === 'auto' || mode === 'on' || mode === 'off') {
          touchMode = mode;
          updateToggleUI();
          refreshVisibility();
        }
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTouch);
  } else {
    setTimeout(initTouch, 0);
  }
})(typeof window !== 'undefined' ? window : globalThis);
