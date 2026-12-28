/**
 * Virtual touch thumbstick for smooth walking on phones and tablets.
 */
export function createTouchJoystick(containerEl, knobEl, onMove) {
  const maxRadius = 28;
  let activePointerId = null;
  let originX = 0;
  let originY = 0;
  const vector = { x: 0, y: 0 };

  function updateStick(clientX, clientY) {
    let dx = clientX - originX;
    let dy = clientY - originY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    knobEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    vector.x = dx / maxRadius;
    vector.y = -dy / maxRadius; // Forward is +Y
    onMove?.(vector.x, vector.y);
  }

  function resetStick() {
    activePointerId = null;
    containerEl.classList.remove('active');
    knobEl.style.transform = 'translate3d(0, 0, 0)';
    vector.x = 0;
    vector.y = 0;
    onMove?.(0, 0);
  }

  containerEl.addEventListener('pointerdown', (e) => {
    if (activePointerId !== null) return;
    e.stopPropagation();
    e.preventDefault();
    activePointerId = e.pointerId;
    const rect = containerEl.querySelector('.joystick-base').getBoundingClientRect();
    originX = rect.left + rect.width / 2;
    originY = rect.top + rect.height / 2;
    containerEl.classList.add('active');
    try { containerEl.setPointerCapture(e.pointerId); } catch (_) {}
    updateStick(e.clientX, e.clientY);
  });

  containerEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePointerId) return;
    e.stopPropagation();
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  });

  const endHandler = (e) => {
    if (e.pointerId !== activePointerId) return;
    e.stopPropagation();
    resetStick();
  };

  containerEl.addEventListener('pointerup', endHandler);
  containerEl.addEventListener('pointercancel', endHandler);

  return {
    getVector: () => vector,
    reset: resetStick,
    show: () => { containerEl.hidden = false; },
    hide: () => { containerEl.hidden = true; resetStick(); },
  };
}
