// Device tilt for the motion effects (3D cover, sliding light, foil, background parallax).
//
// One sensor subscription for the whole app, shared by every effect on screen (ref-counted).
// Nothing re-renders while the phone moves: the two Animated values are created on the
// native driver, so each sample is a single `setAnimatedNodeValue` and every bound transform
// / opacity is updated on the UI side.
//
// How the tilt is measured
//  • The gyroscope's rotation rate is integrated into an angle, and that angle leaks back to
//    zero with a time constant of a few seconds (a high-pass filter). The effect therefore
//    always re-centres on however the phone is being held — lying down, standing, in a car —
//    which is how iOS's own parallax (UIInterpolatingMotionEffect) behaves. No calibration,
//    no gimbal lock near upright (Euler angles flip there), no drift.
//  • Output is a "viewer offset" in −1…1, like UIKit's: x > 0 = the eye is to the right of the
//    screen's normal, y > 0 = the eye is below it. Layers in front move against it, layers
//    behind move with it, a surface turns to face it.
//  • expo-sensors' iOS module reports rotationRate.beta = Y axis and .gamma = X axis (the W3C
//    event uses different axes). The installed Android module emits X, Y, Z as alpha, beta, gamma.
//
//  • Only real movement crosses to the UI thread. Every tilt-bound layer (cover, light,
//    backdrop, glow, dust) is re-composited when the values change — and under a music video's
//    ambient blur that means a full-screen blur pass. A phone held still (or lying on a table)
//    still reports gyro noise and a slowly leaking angle, which used to cost a frame update at
//    60 Hz forever. Now rates under the gyro's noise floor count as zero, and a value is only
//    pushed when it moved by more than ~a quarter of a point on the largest layer; once it has
//    settled near the centre it snaps to 0 and stays quiet.
//
//  • The axes follow the screen, not the phone's body: when the interface turns (the landscape
//    player, the full-screen video), "right" and "down" are the screen's, so leaning toward
//    the screen's right edge always moves the scene the same way as in portrait.
//
// Web (preview): there is no gyroscope on a desktop, so the pointer position stands in for
// the eye, eased toward on each animation frame.

import { Animated, AppState, AppStateStatus, Platform } from 'react-native';
import { perfCount } from '../perfProbe';

const NATIVE = Platform.OS !== 'web';

/** seconds for a held tilt to fade back to centre (iOS parallax re-centres similarly);
 *  Settings › Motion effects › Re-centre picks it */
let LEAK_TAU = 3.2;
export const RECENTER_TAU = { fast: 1.8, normal: 3.2, slow: 7 } as const;
export type RecenterSpeed = keyof typeof RECENTER_TAU;

/** the interface's rotation: 0 portrait, 1 landscape with the top on the right (home side
 *  left), 2 upside down, 3 landscape with the top on the left */
let quarter = 0;
let orientSub: { remove: () => void } | null = null;
function setQuarterFrom(o: number) {
  // expo-screen-orientation: 1 PORTRAIT_UP · 2 PORTRAIT_DOWN · 3 LANDSCAPE_LEFT · 4 LANDSCAPE_RIGHT
  // (UIInterfaceOrientation: LandscapeLeft = the home side on the left, the top on the right)
  const q = o === 3 ? 1 : o === 2 ? 2 : o === 4 ? 3 : 0;
  if (q !== quarter) {
    quarter = q;
    angX = angY = 0; // a new frame of reference: start from the centre (smoothly)
  }
}
function watchOrientation() {
  if (!NATIVE || orientSub) return;
  try {
    const SO = require('expo-screen-orientation');
    SO.getOrientationAsync()
      .then((o: number) => setQuarterFrom(o))
      .catch(() => undefined);
    orientSub = SO.addOrientationChangeListener((e: any) =>
      setQuarterFrom(Number(e?.orientationInfo?.orientation) || 1)
    );
  } catch {
    // no module: portrait axes
  }
}
function unwatchOrientation() {
  orientSub?.remove();
  orientSub = null;
}
/** degrees of tilt that read as ~76 % of the near part of the effect (tanh(1)) */
const RANGE_DEG = 10;

/**
 * Reach (Settings › Motion effects › Tilt range): how wide a turn of the phone the effects
 * keep following. The response has two parts — a quick one near the centre (so small,
 * everyday tilts still read at once) and a long one that keeps moving the scene as the
 * phone turns further, up to ±MAX degrees: ±135° = a 270° sweep for "full".
 *  • normal: the old curve, done by ~20°, capped at ±28°
 *  • wide:   keeps going to ±75° (≈ 150°)
 *  • full:   keeps going to ±135° (270°)
 * `travel` = how much further the far layers that have room for it (backgrounds, the light
 * behind the cover, dust, the cover's 3D turn) may move — see useMotionReach().
 */
export const TILT_REACH = {
  normal: { max: 28, near: 1, nearDeg: RANGE_DEG, far: 0, farDeg: 40, travel: 1 },
  wide: { max: 75, near: 0.66, nearDeg: 8.5, far: 0.34, farDeg: 38, travel: 1.3 },
  full: { max: 135, near: 0.56, nearDeg: 8, far: 0.44, farDeg: 64, travel: 1.6 },
} as const;
export type TiltReach = keyof typeof TILT_REACH;
let reach: (typeof TILT_REACH)[TiltReach] = TILT_REACH.full;
/** hard limit on the integrated angle (degrees), so a fast spin can't wind it up */
let MAX_DEG: number = reach.max;
/** sensor interval (ms) — 60 Hz; CoreMotion fuses at 100 Hz+ anyway. Settings › Performance can
 *  ask for 30 Hz (half the sensor callbacks and bridge traffic; the output smoothing keeps the
 *  layers gliding) */
let INTERVAL_MS = 16;
/** deg/s below which the gyroscope is just noise / bias (CoreMotion's is ~0.1–0.3 °/s) */
const NOISE_DPS = 0.35;
/** smallest change worth sending: × ~150 pt (the cover light's travel) ≈ 0.2 pt */
const EPS = 0.0015;
/** seconds of smoothing on what is sent: irons out sensor jitter and uneven sample timing (a
 *  busy JS frame delivers two samples at once) — layers glide instead of stepping. Short
 *  enough (≈ 3 frames) not to feel late. */
const OUT_TAU = 0.055;

function makeValue() {
  return new Animated.Value(0, NATIVE ? { useNativeDriver: true } : undefined);
}

/** eye offset, −1…1 (× gain): right / down are positive */
const X = makeValue();
const Y = makeValue();

type Sub = { remove: () => void };
type SampleListener = (s: MotionSample) => void;

/** raw-ish sample handed to other motion features (shake…) on the same subscription */
export interface MotionSample {
  /** user acceleration (gravity removed), m/s², device axes */
  ux: number;
  uy: number;
  uz: number;
  /** seconds since the previous sample */
  dt: number;
}

let refs = 0;
/** holders that draw with the tilt values (shake alone doesn't need them updated) */
let visualRefs = 0;
let gain = 1;
let sensorSub: Sub | null = null;
let appSub: Sub | null = null;
/** 'unknown' (launch) counts as in front; only background / inactive stop the sensor */
const isFront = (st: string | null | undefined) => st !== 'background' && st !== 'inactive';
let appActive = isFront(AppState.currentState);
let angX = 0; // eye-right, degrees
let angY = 0; // eye-down, degrees
let lastT = 0;
let lastSample: number | undefined;
/** last values sent to the UI side */
let sentX = 0;
let sentY = 0;
/** smoothed output (before it is sent) */
let smX = 0;
let smY = 0;
let sensorOk: boolean | null = null;
const sampleListeners = new Set<SampleListener>();
/** low-passed gravity, only for sources without a gravity-free acceleration */
const grav = { x: 0, y: 0, z: 0 };

// web pointer fallback
let rafId: number | null = null;
let pointerX = 0;
let pointerY = 0;
let curX = 0;
let curY = 0;
let detachPointer: (() => void) | null = null;

const now = () =>
  typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

function shape(deg: number) {
  const r = reach;
  return (r.near * Math.tanh(deg / r.nearDeg) + r.far * Math.tanh(deg / r.farDeg)) * gain;
}

/** send x / y to the UI side only when they moved visibly; snap to rest near the centre */
function push(x: number, y: number) {
  if (Math.abs(x) < EPS * 2) x = 0;
  if (Math.abs(y) < EPS * 2) y = 0;
  if (Math.abs(x - sentX) > EPS || (x === 0 && sentX !== 0)) {
    sentX = x;
    X.setValue(x);
    perfCount('setValue:tilt');
  }
  if (Math.abs(y - sentY) > EPS || (y === 0 && sentY !== 0)) {
    sentY = y;
    Y.setValue(y);
    perfCount('setValue:tilt');
  }
}

function onMotion(m: any) {
  const t = now();
  const rr = m?.rotationRate;
  // CoreMotion and SensorEvent both report seconds. Use the capture interval even
  // when a busy JS thread receives several callbacks in one burst.
  const stamp = Number.isFinite(rr?.timestamp) ? rr.timestamp : undefined;
  const elapsed = stamp !== undefined && lastSample !== undefined
    ? stamp - lastSample
    : lastT ? (t - lastT) / 1000 : 0;
  if (elapsed < 0) return;
  lastSample = stamp;
  lastT = t;
  const dt = Math.min(0.1, elapsed);
  if (rr && visualRefs > 0 && dt > 0) {
    // degrees / second around the device's X (pitch) and Y (left/right) axes
    let rateX = Platform.OS === 'ios' ? Number(rr.gamma) : Number(rr.alpha);
    let rateY = Number(rr.beta);
    if (Number.isFinite(rateX) && Number.isFinite(rateY)) {
      // a still phone: noise, not motion (keeps the angle from wandering). A soft threshold
      // (the noise floor is taken off every rate) instead of a hard cut: a slow, steady turn no
      // longer stutters between "moving" and "still" around the floor
      rateX = Math.sign(rateX) * Math.max(0, Math.abs(rateX) - NOISE_DPS);
      rateY = Math.sign(rateY) * Math.max(0, Math.abs(rateY) - NOISE_DPS);
      // into the screen's axes: rates around the screen's "up" and "right" directions
      let up = rateY;
      let right = rateX;
      if (quarter === 1) {
        // top of the phone on the right: screen up = −device X, screen right = +device Y
        up = -rateX;
        right = rateY;
      } else if (quarter === 2) {
        up = -rateY;
        right = -rateX;
      } else if (quarter === 3) {
        // top of the phone on the left: screen up = +device X, screen right = −device Y
        up = rateX;
        right = -rateY;
      }
      // right-hand rule: turning about "up" swings the right edge away → the eye moves left of
      // the normal; turning about "right" brings the top edge toward you → the eye moves below
      if (up || right || angX || angY || smX || smY) {
        const decay = Math.exp(-dt / LEAK_TAU);
        const travel = LEAK_TAU * (1 - decay);
        angX = Math.max(-MAX_DEG, Math.min(MAX_DEG, angX * decay - up * travel));
        angY = Math.max(-MAX_DEG, Math.min(MAX_DEG, angY * decay + right * travel));
        // Quick turns catch up sooner. Slow changes keep their fine control.
        const speed = Math.max(Math.abs(up), Math.abs(right));
        const tau = OUT_TAU - 0.032 * speed / (speed + 24);
        const a = 1 - Math.exp(-dt / tau);
        const tx = shape(angX);
        const ty = shape(angY);
        smX += (tx - smX) * a;
        smY += (ty - smY) * a;
        if (!up && Math.abs(tx) < EPS && Math.abs(smX) < EPS) angX = smX = 0;
        if (!right && Math.abs(ty) < EPS && Math.abs(smY) < EPS) angY = smY = 0;
        push(smX, smY);
      }
    }
  }
  if (sampleListeners.size) {
    // gravity-free acceleration (CoreMotion's userAcceleration); a few web browsers only give
    // the version with gravity — then remove a steady 1 g estimate from its magnitude's axis
    const u = m?.acceleration;
    let s: MotionSample | null = null;
    if (u && Number.isFinite(+u.x)) s = { ux: +u.x || 0, uy: +u.y || 0, uz: +u.z || 0, dt };
    else if (m?.accelerationIncludingGravity) {
      const g = m.accelerationIncludingGravity;
      grav.x += (+g.x - grav.x) * 0.1;
      grav.y += (+g.y - grav.y) * 0.1;
      grav.z += (+g.z - grav.z) * 0.1;
      s = { ux: +g.x - grav.x, uy: +g.y - grav.y, uz: +g.z - grav.z, dt };
    }
    if (!s) return;
    const sample = s;
    sampleListeners.forEach((fn) => {
      try {
        fn(sample);
      } catch {
        /* one bad listener must not stop the others */
      }
    });
  }
}

function settle() {
  angX = angY = 0;
  smX = smY = 0;
  curX = curY = 0;
  sentX = sentY = 0;
  lastT = 0;
  lastSample = undefined;
  if (NATIVE) {
    [X, Y].forEach((v) =>
      Animated.spring(v, {
        toValue: 0,
        useNativeDriver: true,
        friction: 9,
        tension: 40,
      }).start()
    );
  } else {
    X.setValue(0);
    Y.setValue(0);
  }
}

async function startSensor() {
  if (sensorSub || !appActive) return;
  if (!NATIVE) return startPointer();
  try {
    // required lazily: a build without the native module simply has no motion effects
    const { DeviceMotion } = require('expo-sensors');
    if (sensorOk === null) sensorOk = await DeviceMotion.isAvailableAsync().catch(() => false);
    if (!sensorOk || sensorSub || refs === 0 || !appActive) return;
    DeviceMotion.setUpdateInterval(INTERVAL_MS);
    lastT = 0;
    sensorSub = DeviceMotion.addListener(onMotion);
  } catch {
    sensorOk = false;
  }
}

function stopSensor() {
  sensorSub?.remove();
  sensorSub = null;
  stopPointer();
  settle();
}

// ---------------------------------------------------------------- web pointer stand-in

function startPointer() {
  if (typeof window === 'undefined' || detachPointer || !visualRefs) return;
  let previous = 0;
  const tick = (time: number) => {
    rafId = null;
    if (!visualRefs || !appActive) return;
    const elapsed = previous ? Math.min(80, time - previous) : 16;
    previous = time;
    const a = 1 - Math.exp(-elapsed / 78);
    curX += (pointerX - curX) * a;
    curY += (pointerY - curY) * a;
    if (Math.abs(pointerX - curX) < EPS) curX = pointerX;
    if (Math.abs(pointerY - curY) < EPS) curY = pointerY;
    push(curX * gain, curY * gain);
    if (curX !== pointerX || curY !== pointerY) rafId = requestAnimationFrame(tick);
    else previous = 0;
  };
  const wake = () => {
    if (rafId === null) rafId = requestAnimationFrame(tick);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.buttons) return;
    pointerX = Math.max(-1, Math.min(1, (e.clientX / (window.innerWidth || 1)) * 2 - 1));
    pointerY = Math.max(-1, Math.min(1, (e.clientY / (window.innerHeight || 1)) * 2 - 1));
    wake();
  };
  const leave = () => {
    pointerX = pointerY = 0;
    wake();
  };
  window.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
  detachPointer = () => {
    window.removeEventListener('pointermove', move);
    document.removeEventListener('pointerleave', leave);
    window.removeEventListener('blur', leave);
  };
}

function stopPointer() {
  if (rafId != null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(rafId);
  rafId = null;
  detachPointer?.();
  detachPointer = null;
  pointerX = pointerY = 0;
}

// ---------------------------------------------------------------- lifecycle

function onAppState(s: AppStateStatus) {
  const active = isFront(s);
  if (active === appActive) return;
  appActive = active;
  // backgrounded / Control Centre / call: the sensor stops; it resumes on return
  if (!active) stopSensor();
  else if (refs > 0) startSensor();
}

function retain() {
  refs += 1;
  if (refs === 1) {
    appSub = AppState.addEventListener('change', onAppState) as unknown as Sub;
    appActive = isFront(AppState.currentState);
    watchOrientation();
    startSensor();
  }
}

function release() {
  refs = Math.max(0, refs - 1);
  if (refs === 0) {
    appSub?.remove();
    appSub = null;
    unwatchOrientation();
    stopSensor();
  }
}

export const Tilt = {
  /** eye offset right (+) / left (−) */
  x: X as Animated.Value,
  /** eye offset below (+) / above (−) */
  y: Y as Animated.Value,
  /**
   * Start using the sensor; call the returned function when done (ref-counted).
   * `visual: false` = only raw samples are needed (shake): the tilt values aren't pushed.
   */
  acquire(opts?: { visual?: boolean }): () => void {
    const visual = opts?.visual !== false;
    if (visual) {
      // first effect on screen: start from the centre, not from an angle wound up unseen
      if (visualRefs === 0) angX = angY = smX = smY = 0;
      visualRefs += 1;
    }
    retain();
    if (!NATIVE && appActive && visual) startPointer();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (visual) {
        visualRefs = Math.max(0, visualRefs - 1);
        // the last effect left but the sensor keeps running (shake): ease back to centre
        if (visualRefs === 0 && refs > 1) {
          stopPointer();
          settle();
        }
      }
      release();
    };
  },
  /** sensor rate: 'smooth' 60 Hz · 'eco' 30 Hz (Settings › Performance) */
  setRate(rate: 'smooth' | 'eco' | undefined) {
    const next = rate === 'eco' ? 33 : 16;
    if (next === INTERVAL_MS) return;
    INTERVAL_MS = next;
    if (sensorSub && NATIVE) {
      try {
        require('expo-sensors').DeviceMotion.setUpdateInterval(INTERVAL_MS);
      } catch {
        // ignore
      }
    }
  },
  /** strength multiplier from Settings (0.6 subtle · 1 medium · 1.45 strong) */
  setGain(g: number) {
    gain = Math.max(0, Math.min(2, g));
    if (!NATIVE && visualRefs) push(curX * gain, curY * gain);
  },
  /** how wide a turn the effects follow (Settings › Motion effects › Tilt range) */
  setReach(r: TiltReach | undefined) {
    reach = TILT_REACH[r ?? 'full'] ?? TILT_REACH.full;
    MAX_DEG = reach.max;
  },
  /** how fast a held tilt eases back to centre (Settings › Motion effects) */
  setRecenter(speed: RecenterSpeed | undefined) {
    LEAK_TAU = RECENTER_TAU[speed ?? 'normal'] ?? 3.2;
  },
  /** listen to raw samples while the sensor runs (does not keep it running by itself) */
  onSample(fn: SampleListener): () => void {
    sampleListeners.add(fn);
    return () => {
      sampleListeners.delete(fn);
    };
  },
  /** true once the device reported it has no motion sensor */
  get unavailable() {
    return sensorOk === false;
  },
  /** tests / diagnostics */
  get running() {
    return !!sensorSub || !!detachPointer;
  },
};

/** Strength names → gain. */
export const TILT_GAIN = { off: 0, low: 0.6, medium: 1, high: 1.45 } as const;
export type TiltStrength = keyof typeof TILT_GAIN;
