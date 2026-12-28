/**
 * Campus Slide App Shell — lightweight entry controller.
 * Keeps the landing screen 100% instant: ZERO 3D engine or GLB bytes are requested
 * until the visitor clicks/taps "Click to Experience".
 */
import { createTouchJoystick } from './touch-controls.js';

const body = document.body;
const isTouchDevice = () =>
  window.matchMedia?.('(pointer: coarse)').matches ||
  'ontouchstart' in window ||
  (navigator.maxTouchPoints || 0) > 0;

// Elements
const startBtn = document.getElementById('startExperienceBtn');
const startBtnLabel = document.getElementById('startBtnLabel');
const landingScreen = document.getElementById('landing-screen');
const loadingScreen = document.getElementById('loading-screen');
const campusHud = document.getElementById('campus-hud');
const canvasWrap = document.getElementById('canvas-wrap');
const crosshair = document.getElementById('crosshair');

const progressBar = document.getElementById('progressBar');
const progressFill = document.getElementById('progressFill');
const loadingStage = document.getElementById('loadingStage');
const loadingPct = document.getElementById('loadingPct');
const loadingError = document.getElementById('loadingError');
const loadingErrorMsg = document.getElementById('loadingErrorMsg');
const retryLoadBtn = document.getElementById('retryLoadBtn');

const currentPlaceEl = document.getElementById('currentPlace');
const placeCaptionEl = document.getElementById('placeCaption');
const stopChipsEl = document.getElementById('stopChips');
const placesDock = document.getElementById('placesDock');
const showDockBtn = document.getElementById('showDockBtn');

const tourToggleBtn = document.getElementById('tourToggleBtn');
const tourBtnText = document.getElementById('tourBtnText');
const iconPlay = tourToggleBtn.querySelector('.icon-play');
const iconPause = tourToggleBtn.querySelector('.icon-pause');

const vrBtn = document.getElementById('vrBtn');
const vrBtnText = document.getElementById('vrBtnText');
const exitStereoBtn = document.getElementById('exitStereoBtn');

const helpBtn = document.getElementById('helpBtn');
const helpModal = document.getElementById('helpModal');
const closeHelpBtn = document.getElementById('closeHelpBtn');
const gotItHelpBtn = document.getElementById('gotItHelpBtn');
const helpLookDesc = document.getElementById('helpLookDesc');
const helpWalkDesc = document.getElementById('helpWalkDesc');

const moreBtn = document.getElementById('moreBtn');
const moreMenu = document.getElementById('moreMenu');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const fullscreenState = document.getElementById('fullscreenState');
const freeLookBtn = document.getElementById('freeLookBtn');
const stereoVrBtn = document.getElementById('stereoVrBtn');
const stereoState = document.getElementById('stereoState');
const toggleDockBtn = document.getElementById('toggleDockBtn');
const dockState = document.getElementById('dockState');
const returnCoverBtn = document.getElementById('returnCoverBtn');

const hintToast = document.getElementById('hintToast');
const hintToastText = document.getElementById('hintToastText');
const touchJoystickEl = document.getElementById('touchJoystick');
const joystickKnobEl = document.getElementById('joystickKnob');

let engine = null;
let loadingInFlight = false;
let hintTimeout = null;
let hintDismissed = false;
let dockHidden = false;

// Tailor copy subtly for touch vs desktop visitors
if (isTouchDevice()) {
  startBtnLabel.textContent = 'Tap to Experience';
  hintToastText.textContent = 'Drag to look around · Use the Walk pad or choose a spot below';
  helpLookDesc.textContent = 'Slide one finger anywhere on the screen to look around smoothly.';
  helpWalkDesc.innerHTML = 'Use the translucent <strong>Walk</strong> pad in the bottom-left to stroll along the boulevard and up the steps.';
}

const joystick = createTouchJoystick(touchJoystickEl, joystickKnobEl, (x, y) => {
  engine?.setJoystickVector(x, y);
});

function setAppState(state) {
  body.classList.remove('state-landing', 'state-loading', 'state-campus');
  body.classList.add(`state-${state}`);
  landingScreen.setAttribute('aria-hidden', state !== 'landing' ? 'true' : 'false');
  loadingScreen.setAttribute('aria-hidden', state !== 'loading' ? 'true' : 'false');
  campusHud.setAttribute('aria-hidden', state !== 'campus' ? 'true' : 'false');
}

function setProgress(pct, stage) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressFill.style.width = `${clamped}%`;
  progressBar.setAttribute('aria-valuenow', String(clamped));
  loadingPct.textContent = `${clamped}%`;
  if (stage) loadingStage.textContent = stage;
}

function showHintTemporarily() {
  if (hintDismissed) return;
  clearTimeout(hintTimeout);
  hintToast.classList.add('visible');
  hintTimeout = setTimeout(() => {
    hintToast.classList.remove('visible');
  }, 5600);
}

function dismissHint() {
  hintDismissed = true;
  clearTimeout(hintTimeout);
  hintToast.classList.remove('visible');
}

function closeMoreMenu() {
  moreMenu.hidden = true;
  moreBtn.setAttribute('aria-expanded', 'false');
}

function renderStopChips(stops) {
  stopChipsEl.innerHTML = '';
  stops.forEach((stop, index) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'stop-chip' + (index === 0 ? ' active' : '');
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
    chip.textContent = stop.label;
    chip.addEventListener('click', () => {
      dismissHint();
      engine?.setAutoTour(false);
      engine?.goToStop(index);
    });
    stopChipsEl.appendChild(chip);
  });
}

function highlightStop(index, stop) {
  const chips = stopChipsEl.querySelectorAll('.stop-chip');
  chips.forEach((chip, i) => {
    const active = i === index;
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      chip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });
  if (stop) {
    currentPlaceEl.textContent = stop.label;
    placeCaptionEl.textContent = stop.desc;
  }
}

async function enterCampus() {
  // If already loaded (e.g. user went Back to Cover and re-enters), reveal immediately!
  if (engine?.loaded) {
    setAppState('campus');
    if (isTouchDevice()) joystick.show();
    engine.startIntroGlide();
    return;
  }

  if (loadingInFlight) return;
  loadingInFlight = true;
  loadingError.hidden = true;
  setProgress(4, 'Preparing your campus walk…');
  setAppState('loading');

  try {
    // Dynamic imports ensure 0 bytes of Three.js/GLB load on the landing screen!
    const [manifest, engineMod] = await Promise.all([
      fetch('./campus-manifest.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error('Could not reach campus data.');
        return r.json();
      }),
      import('./campus-engine.js'),
    ]);

    setProgress(10, 'Opening the 3D campus…');
    renderStopChips(manifest.stops || []);

    engine = new engineMod.CampusEngine(canvasWrap, {
      onStopChange: (idx, stop) => highlightStop(idx, stop),
      onPlaceChange: (name) => {
        currentPlaceEl.textContent = name;
      },
      onAutoTourChange: (active) => {
        tourToggleBtn.classList.toggle('active', active);
        tourBtnText.textContent = active ? 'Pause Tour' : 'Guided Tour';
        iconPlay.hidden = active;
        iconPause.hidden = !active;
      },
      onPointerLockChange: (locked) => {
        crosshair.classList.toggle('show', locked);
      },
      onFirstInteract: () => {
        dismissHint();
      },
      onVRSupport: (supported) => {
        vrBtn.hidden = !supported;
      },
      onVRStateChange: (inVR) => {
        vrBtnText.textContent = inVR ? 'Exit VR' : 'Enter VR';
        vrBtn.classList.toggle('active', inVR);
      },
      onStereoChange: (active) => {
        body.classList.toggle('stereo-active', active);
        exitStereoBtn.hidden = !active;
        stereoVrBtn.classList.toggle('on', active);
        stereoState.textContent = active ? 'On' : 'Off';
      },
    });

    await engine.load(manifest, ({ pct, stage }) => setProgress(pct, stage));

    // Brief beat at 100% so the user feels the clean completion before the silky dissolve
    await new Promise((r) => setTimeout(r, 260));

    setAppState('campus');
    if (isTouchDevice()) joystick.show();
    engine.startIntroGlide();
    hintDismissed = false;
    hintTimeout = setTimeout(showHintTemporarily, 1300);
  } catch (err) {
    console.error('[Campus Slide] Load error:', err);
    loadingErrorMsg.textContent = 'Connection interrupted while loading campus assets.';
    loadingError.hidden = false;
  } finally {
    loadingInFlight = false;
  }
}

// Auto-enable touch walk pad on hybrid touchscreen laptops on first touch
canvasWrap.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && body.classList.contains('state-campus')) {
    joystick.show();
  }
});

// ── UI Event Wiring ─────────────────────────────────────────────────────────
startBtn.addEventListener('click', enterCampus);
retryLoadBtn.addEventListener('click', enterCampus);

tourToggleBtn.addEventListener('click', () => {
  dismissHint();
  closeMoreMenu();
  if (!engine) return;
  engine.setAutoTour(!engine.autoTour);
});

vrBtn.addEventListener('click', () => {
  closeMoreMenu();
  engine?.toggleVR();
});

exitStereoBtn.addEventListener('click', () => {
  engine?.setStereoMode(false);
});

// Help modal
function openHelp() {
  closeMoreMenu();
  helpModal.hidden = false;
}
function closeHelp() {
  helpModal.hidden = true;
}
helpBtn.addEventListener('click', openHelp);
closeHelpBtn.addEventListener('click', closeHelp);
gotItHelpBtn.addEventListener('click', closeHelp);
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) closeHelp();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeHelp();
    closeMoreMenu();
  }
});

// More menu
moreBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const next = moreMenu.hidden;
  moreMenu.hidden = !next;
  moreBtn.setAttribute('aria-expanded', String(next));
});

document.addEventListener('click', (e) => {
  if (!moreMenu.hidden && !moreMenu.contains(e.target) && e.target !== moreBtn) {
    closeMoreMenu();
  }
});

fullscreenBtn.addEventListener('click', async () => {
  closeMoreMenu();
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (_) {}
});

document.addEventListener('fullscreenchange', () => {
  const on = Boolean(document.fullscreenElement);
  fullscreenBtn.classList.toggle('on', on);
  fullscreenState.textContent = on ? 'On' : 'Off';
});

freeLookBtn.addEventListener('click', () => {
  closeMoreMenu();
  dismissHint();
  engine?.requestPointerLock();
});

stereoVrBtn.addEventListener('click', () => {
  closeMoreMenu();
  if (!engine) return;
  engine.setStereoMode(!engine.stereoMode);
});

function setDockHidden(hidden) {
  dockHidden = hidden;
  placesDock.classList.toggle('dock-hidden', hidden);
  body.classList.toggle('dock-collapsed', hidden);
  showDockBtn.hidden = !hidden;
  dockState.textContent = hidden ? 'Hidden' : 'Shown';
  toggleDockBtn.querySelector('span').textContent = hidden ? 'Show Places Bar' : 'Hide Places Bar';
}

toggleDockBtn.addEventListener('click', () => {
  closeMoreMenu();
  setDockHidden(!dockHidden);
});

showDockBtn.addEventListener('click', () => {
  setDockHidden(false);
});

returnCoverBtn.addEventListener('click', () => {
  closeMoreMenu();
  dismissHint();
  engine?.setStereoMode(false);
  engine?.setPaused(true);
  joystick.hide();
  setAppState('landing');
});
