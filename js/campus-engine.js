/**
 * Campus Slide 3D Engine — dynamically loaded ONLY after the user clicks to experience.
 * Supports smooth desktop, mobile touch, guided tour glides, native WebXR VR, and stereo split view.
 */
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const DESKTOP_EYE_H = 1.65;

// Accessible campus walkways (Pedestrian Boulevard -> Front Steps -> Breezeway -> Courtyard Overlook)
const WALK_RECTS = [
  { name: 'Pedestrian Boulevard',   x0: -8.6,  x1:  6.8,  z0: -64.0, z1: 55.0 },
  { name: 'Main Front Steps',       x0: -11.4, x1: -7.0,  z0:  -2.4, z1:  4.4 },
  { name: 'East Colonnade',         x0: -14.0, x1: -10.8, z0:  -2.5, z1: 24.0 },
  { name: 'Main Breezeway',         x0: -39.6, x1: -13.6, z0:  -1.4, z1:  3.4 },
  { name: 'Courtyard Overlook',     x0: -42.5, x1: -39.2, z0:  -9.6, z1:  9.6 },
];

function findWalkZone(x, z) {
  for (const r of WALK_RECTS) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  }
  return null;
}

function floorHeightAt(x, z) {
  if (x <= -7.2 && x >= -11.0 && z >= -2.6 && z <= 4.6) {
    const u = Math.max(0, Math.min(1, (-7.2 - x) / (11.0 - 7.2)));
    return u * 1.2;
  }
  if (x < -10.8) return 1.2;
  return 0.0;
}

function lookAngles(pos, look) {
  const eyeY = pos[1] + DESKTOP_EYE_H;
  const dir = new THREE.Vector3(look[0] - pos[0], look[1] - eyeY, look[2] - pos[2]).normalize();
  return {
    yaw: Math.atan2(-dir.x, -dir.z),
    pitch: Math.asin(Math.max(-0.92, Math.min(0.92, dir.y))),
  };
}

function shortestAngleDiff(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class CampusEngine {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.cb = callbacks;
    this.manifest = null;
    this.stops = [];
    this.paused = true;
    this.loaded = false;

    // Navigation & smooth damping state
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.keys = new Set();
    this.joyInput = { x: 0, y: 0 };
    this.scrollMomentum = 0;

    // Look interaction state
    this.pointerLocked = false;
    this.activeLookPointer = null;
    this.lastLookX = 0;
    this.lastLookY = 0;

    // Guided tour & glide state
    this.autoTour = false;
    this.activeStopIndex = 0;
    this.autoTimer = 0;
    this.glide = null;
    this.lastZoneName = '';
    this.hasInteracted = false;

    // VR state
    this.stereoMode = false;
    this.xrSession = null;

    this._initRenderer();
    this._initScene();
    this._bindInputs();
    this._detectWebXR();
  }

  _initRenderer() {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.5 : 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.renderer.xr.enabled = true;
    this.container.appendChild(this.renderer.domElement);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xa8cde8);
    this.scene.fog = new THREE.FogExp2(0xc9e0f2, 0.0038);

    // Lightweight Bulawayo daylight sky gradient dome
    const skyGeo = new THREE.SphereGeometry(420, 24, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topCol: { value: new THREE.Color(0x2f75bd) },
        horCol: { value: new THREE.Color(0xd7eaf8) },
        botCol: { value: new THREE.Color(0xc4bbb0) },
      },
      vertexShader: `
        varying vec3 vP;
        void main() {
          vP = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topCol, horCol, botCol;
        varying vec3 vP;
        void main() {
          float h = vP.y;
          vec3 col = h >= 0.0
            ? mix(horCol, topCol, pow(clamp(h, 0.0, 1.0), 0.52))
            : mix(horCol, botCol, clamp(-h * 3.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    this.rig = new THREE.Group();
    this.scene.add(this.rig);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 600);
    this.camera.position.y = DESKTOP_EYE_H;
    this.rig.add(this.camera);

    this.stereoCam = new THREE.StereoCamera();
    this.stereoCam.eyeSep = 0.064;

    // Warm Bulawayo daylight rig (no expensive shadow maps so phones & laptops stay silky smooth)
    this.scene.add(new THREE.HemisphereLight(0xe4f3ff, 0x7b7164, 1.15));

    const sun = new THREE.DirectionalLight(0xfff5e4, 1.82);
    sun.position.set(60, 110, 48);
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xb2d8fa, 0.54);
    fill.position.set(-65, 45, -60);
    this.scene.add(fill);

    // Gentle warm interior bounce inside the breezeway for the 3D Monument Wall
    const bzLight = new THREE.PointLight(0xfff4e0, 2.2, 26, 1.3);
    bzLight.position.set(-24.0, 5.2, 1.0);
    this.scene.add(bzLight);

    this.siteRoot = new THREE.Group();
    this.scene.add(this.siteRoot);
  }

  _detectWebXR() {
    if (!('xr' in navigator)) return;
    navigator.xr.isSessionSupported('immersive-vr')
      .then((supported) => {
        if (supported) this.cb.onVRSupport?.(true);
      })
      .catch(() => {});
  }

  async load(manifest, onProgress) {
    if (this.loaded) return;
    this.manifest = manifest;
    this.stops = manifest.stops || [];
    const modules = manifest.modules || [];
    const totalBytes = modules.reduce((acc, m) => acc + (m.bytes || 100000), 0) || 1;
    const loadedPerFile = new Array(modules.length).fill(0);

    const loader = new GLTFLoader();
    const maxAniso = Math.min(
      16,
      this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 8
    );

    const report = (stageText) => {
      const doneBytes = loadedPerFile.reduce((a, b) => a + b, 0);
      // Reserve 12%..95% for GLB streaming and final 5% for shader warm-up
      const pct = Math.min(95, Math.round(12 + (doneBytes / totalBytes) * 83));
      onProgress?.({ pct, stage: stageText });
    };

    onProgress?.({ pct: 12, stage: modules[0]?.stage || 'Loading campus…' });

    await Promise.all(
      modules.map((mod, idx) => new Promise((resolve, reject) => {
        const expected = mod.bytes || 100000;
        loader.load(
          `./models/${mod.file}`,
          (gltf) => {
            loadedPerFile[idx] = expected;
            gltf.scene.traverse((obj) => {
              if (obj.isMesh && obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                for (const mt of mats) {
                  for (const tk of ['map', 'normalMap', 'roughnessMap']) {
                    if (mt[tk]) {
                      mt[tk].anisotropy = maxAniso;
                      mt[tk].needsUpdate = true;
                    }
                  }
                }
              }
            });
            this.siteRoot.add(gltf.scene);
            report(mod.stage || 'Preparing campus…');
            resolve();
          },
          (evt) => {
            if (evt && evt.loaded > 0) {
              loadedPerFile[idx] = Math.min(expected, evt.loaded);
              report(mod.stage || 'Preparing campus…');
            }
          },
          (err) => reject(err || new Error(`Failed loading ${mod.file}`))
        );
      }))
    );

    // Position camera at the scenic intro start before warming shaders
    const intro = manifest.intro;
    if (intro?.fromPos && intro?.fromLook) {
      this.setPose(intro.fromPos, intro.fromLook);
    } else if (this.stops[0]) {
      this.setPose(this.stops[0].pos, this.stops[0].look);
    }

    onProgress?.({ pct: 97, stage: 'Setting the daylight…' });
    this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);

    // Yield one frame so GPU uploads complete cleanly before fade-in
    await new Promise((r) => requestAnimationFrame(() => {
      this.renderer.render(this.scene, this.camera);
      r();
    }));

    this.loaded = true;
    onProgress?.({ pct: 100, stage: 'Welcome to Campus' });
    this._startLoop();
  }

  startIntroGlide() {
    this.paused = false;
    const targetIdx = this.manifest?.intro?.toStopIndex ?? 0;
    const stop = this.stops[targetIdx];
    if (!stop) return;
    this.activeStopIndex = targetIdx;
    this.cb.onStopChange?.(targetIdx, stop);
    this.goToStop(targetIdx, { duration: 1.9, fromIntro: true });
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.setAutoTour(false);
      this.keys.clear();
      this.joyInput.x = 0;
      this.joyInput.y = 0;
      this.scrollMomentum = 0;
    }
  }

  setPose(pos, look) {
    this.rig.position.set(pos[0], pos[1], pos[2]);
    const a = lookAngles(pos, look);
    this.yaw = this.targetYaw = a.yaw;
    this.pitch = this.targetPitch = a.pitch;
    this._applyCameraRotation();
  }

  goToStop(idx, opts = {}) {
    const stop = this.stops[idx];
    if (!stop) return;
    this.activeStopIndex = idx;
    this.cb.onStopChange?.(idx, stop);
    this.cb.onPlaceChange?.(stop.label);

    const angles = lookAngles(stop.pos, stop.look);
    if (opts.instant) {
      this.glide = null;
      this.setPose(stop.pos, stop.look);
      return;
    }

    this.glide = {
      startPos: this.rig.position.clone(),
      endPos: new THREE.Vector3(...stop.pos),
      startYaw: this.yaw,
      deltaYaw: shortestAngleDiff(this.yaw, angles.yaw),
      startPitch: this.pitch,
      endPitch: angles.pitch,
      elapsed: 0,
      duration: opts.duration || 1.25,
    };
  }

  setAutoTour(enabled) {
    this.autoTour = enabled;
    this.cb.onAutoTourChange?.(enabled);
    if (enabled) {
      this.autoTimer = 0;
      const next = (this.activeStopIndex + 1) % this.stops.length;
      this.goToStop(next, { duration: 1.5 });
    }
  }

  setJoystickVector(x, y) {
    this.joyInput.x = x;
    this.joyInput.y = y;
    if (Math.hypot(x, y) > 0.08) {
      this._cancelAutomatedMotion();
    }
  }

  requestPointerLock() {
    this._cancelAutomatedMotion();
    this.renderer.domElement.requestPointerLock?.();
  }

  setStereoMode(enabled) {
    this.stereoMode = enabled;
    if (!enabled) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    }
    this.cb.onStereoChange?.(enabled);
  }

  async toggleVR() {
    if (!('xr' in navigator)) return;
    if (this.xrSession) {
      await this.xrSession.end();
      return;
    }
    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor'],
      });
      this.xrSession = session;
      this.setStereoMode(false);
      this._cancelAutomatedMotion();
      session.addEventListener('end', () => {
        this.xrSession = null;
        this.camera.position.y = DESKTOP_EYE_H;
        this.cb.onVRStateChange?.(false);
      });
      this.camera.position.y = 0;
      await this.renderer.xr.setSession(session);
      this.cb.onVRStateChange?.(true);
    } catch (_) {
      this.cb.onVRStateChange?.(false);
    }
  }

  _cancelAutomatedMotion() {
    this.glide = null;
    if (this.autoTour) {
      this.autoTour = false;
      this.cb.onAutoTourChange?.(false);
    }
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.cb.onFirstInteract?.();
    }
  }

  _applyCameraRotation() {
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  _moveRigWithCollision(dx, dz, dt) {
    const curX = this.rig.position.x;
    const curZ = this.rig.position.z;
    let nextX = curX;
    let nextZ = curZ;

    if (dx !== 0 && findWalkZone(curX + dx, curZ)) nextX = curX + dx;
    if (dz !== 0 && findWalkZone(nextX, curZ + dz)) nextZ = curZ + dz;

    this.rig.position.x = nextX;
    this.rig.position.z = nextZ;

    const targetY = floorHeightAt(nextX, nextZ);
    this.rig.position.y += (targetY - this.rig.position.y) * Math.min(1, 10 * dt);

    const zInfo = findWalkZone(nextX, nextZ);
    if (zInfo && zInfo.name !== this.lastZoneName) {
      this.lastZoneName = zInfo.name;
      this.cb.onPlaceChange?.(zInfo.name);
    }
  }

  _bindInputs() {
    const dom = this.renderer.domElement;

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === dom;
      this.cb.onPointerLockChange?.(this.pointerLocked);
    });

    window.addEventListener('keydown', (e) => {
      if (this.paused) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        this.keys.add(e.code);
        this._cancelAutomatedMotion();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.keys.add(e.code);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.activeLookPointer = null;
    });

    // Unified Pointer Events handle both desktop mouse drag and phone/tablet touch drag smoothly!
    dom.addEventListener('pointerdown', (e) => {
      if (this.paused || this.pointerLocked) return;
      if (this.activeLookPointer !== null) return;
      this.activeLookPointer = e.pointerId;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this._cancelAutomatedMotion();
      try { dom.setPointerCapture(e.pointerId); } catch (_) {}
    });

    dom.addEventListener('pointermove', (e) => {
      if (this.paused) return;
      if (this.pointerLocked) {
        this.targetYaw -= e.movementX * 0.0022;
        this.targetPitch = Math.max(-1.12, Math.min(1.12, this.targetPitch - e.movementY * 0.0022));
        return;
      }
      if (e.pointerId !== this.activeLookPointer) return;
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;

      const sensitivity = e.pointerType === 'touch' ? 0.0044 : 0.0036;
      this.targetYaw -= dx * sensitivity;
      this.targetPitch = Math.max(-1.12, Math.min(1.12, this.targetPitch - dy * sensitivity));
    });

    const releaseLook = (e) => {
      if (e.pointerId === this.activeLookPointer) {
        this.activeLookPointer = null;
      }
    };
    dom.addEventListener('pointerup', releaseLook);
    dom.addEventListener('pointercancel', releaseLook);

    // Mouse move when pointer locked fires on window cleanly across all browsers
    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || this.paused) return;
      this.targetYaw -= e.movementX * 0.0022;
      this.targetPitch = Math.max(-1.12, Math.min(1.12, this.targetPitch - e.movementY * 0.0022));
    });

    // Gentle scroll wheel / trackpad nudge along gaze direction
    dom.addEventListener('wheel', (e) => {
      if (this.paused) return;
      e.preventDefault();
      this._cancelAutomatedMotion();
      const delta = Math.max(-80, Math.min(80, e.deltaY));
      this.scrollMomentum = Math.max(-5.5, Math.min(5.5, this.scrollMomentum - delta * 0.035));
    }, { passive: false });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _startLoop() {
    let lastTs = 0;
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const xrDir = new THREE.Vector3();

    this.renderer.setAnimationLoop((ts) => {
      if ((document.hidden || this.paused) && !this.renderer.xr.isPresenting) {
        lastTs = 0;
        return;
      }

      const dt = lastTs > 0 ? Math.min(0.06, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      if (this.renderer.xr.isPresenting) {
        // Basic WebXR controller thumbstick walking inside walkable bounds
        const session = this.renderer.xr.getSession();
        if (session) {
          let moveX = 0;
          let moveZ = 0;
          for (const src of session.inputSources) {
            const axes = src.gamepad?.axes;
            if (!axes || axes.length < 2) continue;
            const ax = axes.length >= 4 ? axes[2] : axes[0];
            const ay = axes.length >= 4 ? axes[3] : axes[1];
            if (Math.abs(ax) > 0.16) moveX += ax;
            if (Math.abs(ay) > 0.16) moveZ += -ay;
          }
          if (moveX !== 0 || moveZ !== 0) {
            const xrCam = this.renderer.xr.getCamera();
            xrCam.getWorldDirection(xrDir);
            xrDir.y = 0;
            if (xrDir.lengthSq() > 0.0001) {
              xrDir.normalize();
              right.set(-xrDir.z, 0, xrDir.x);
              const speed = 2.6 * dt;
              const dx = (xrDir.x * moveZ + right.x * moveX) * speed;
              const dz = (xrDir.z * moveZ + right.z * moveX) * speed;
              this._moveRigWithCollision(dx, dz, dt);
            }
          }
        }
      } else {
        if (this.autoTour) {
          this.autoTimer += dt;
          if (this.autoTimer > 6.2) {
            this.autoTimer = 0;
            const next = (this.activeStopIndex + 1) % this.stops.length;
            this.goToStop(next, { duration: 1.6 });
          }
        }

        if (this.glide) {
          this.glide.elapsed += dt;
          const u = Math.min(1, this.glide.elapsed / this.glide.duration);
          // Smooth cubic ease-in-out
          const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
          this.rig.position.lerpVectors(this.glide.startPos, this.glide.endPos, e);
          this.yaw = this.targetYaw = this.glide.startYaw + this.glide.deltaYaw * e;
          this.pitch = this.targetPitch =
            this.glide.startPitch + (this.glide.endPitch - this.glide.startPitch) * e;
          if (u >= 1) this.glide = null;
        } else {
          // Silky damped rotation
          const lookAlpha = 1 - Math.exp(-16 * dt);
          this.yaw += (this.targetYaw - this.yaw) * lookAlpha;
          this.pitch += (this.targetPitch - this.pitch) * lookAlpha;

          // Combine keyboard + touch joystick + gentle scroll walk
          const brisk = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
          const speed = brisk ? 6.8 : 3.6;

          fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
          right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

          let forwardAmt = this.joyInput.y;
          let strafeAmt = this.joyInput.x;

          if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forwardAmt += 1;
          if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forwardAmt -= 1;
          if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafeAmt += 1;
          if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafeAmt -= 1;

          const mag = Math.hypot(forwardAmt, strafeAmt);
          if (mag > 1) {
            forwardAmt /= mag;
            strafeAmt /= mag;
          }

          let dx = (fwd.x * forwardAmt + right.x * strafeAmt) * speed * dt;
          let dz = (fwd.z * forwardAmt + right.z * strafeAmt) * speed * dt;

          if (Math.abs(this.scrollMomentum) > 0.01) {
            dx += fwd.x * this.scrollMomentum * dt;
            dz += fwd.z * this.scrollMomentum * dt;
            this.scrollMomentum *= Math.exp(-7 * dt);
          } else {
            this.scrollMomentum = 0;
          }

          if (dx !== 0 || dz !== 0) {
            this._moveRigWithCollision(dx, dz, dt);
          }
        }

        this._applyCameraRotation();
      }

      if (this.stereoMode && !this.renderer.xr.isPresenting) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.stereoCam.update(this.camera);
        this.renderer.setScissorTest(true);
        this.renderer.setScissor(0, 0, w * 0.5, h);
        this.renderer.setViewport(0, 0, w * 0.5, h);
        this.renderer.render(this.scene, this.stereoCam.cameraL);
        this.renderer.setScissor(w * 0.5, 0, w * 0.5, h);
        this.renderer.setViewport(w * 0.5, 0, w * 0.5, h);
        this.renderer.render(this.scene, this.stereoCam.cameraR);
        this.renderer.setScissorTest(false);
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    });
  }
}
