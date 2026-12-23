// The camera and the hand model. Pictures are read on this device, frame by
// frame, and never stored or sent anywhere. The model and its code are served
// with the page, so nothing else is contacted either.
//
// @mediapipe/tasks-vision stays pinned at 0.10.35. From 1.0.0 the library posts
// usage logs to Google, and there is no setting to stop it.

import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

const MODEL_URL = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;
const SLOW_MS = 24; // look for one hand only
const CRAWL_MS = 110; // there is no real graphics chip here; the processor is quicker

let ready = null; // the tracker is kept, so turning the camera on again is quick
let library = null;
let model = null;

async function fetchModel() {
  for (let tries = 0; ; tries += 1) {
    try {
      const res = await fetch(MODEL_URL);
      if (!res.ok) throw new Error(`Hand model: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (error) {
      if (tries >= 2) throw error;
      await new Promise((r) => setTimeout(r, 600 * (tries + 1)));
    }
  }
}

function create(delegate, numHands, limit) {
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => { late = true; reject(new Error(`${delegate} took too long`)); }, limit);
    library.HandLandmarker.createFromOptions(
      { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl },
      {
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: 'VIDEO',
        numHands,
        // Kept low on purpose. A blurred hand scores badly, and giving up on it is
        // what broke strokes. The lock and the pen throw out frames that make no sense.
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      },
    ).then((made) => {
      clearTimeout(timer);
      if (late) made.close(); else resolve(made);
    }, (error) => { clearTimeout(timer); reject(error); });
  });
}

function loadTracker() {
  ready ??= (async () => {
    [library, model] = await Promise.all([import('@mediapipe/tasks-vision'), fetchModel()]);
    // Two hands, so a second one can be told apart from yours. On phones that
    // costs too much, so they look for one.
    const numHands = window.matchMedia('(pointer: coarse)').matches ? 1 : 2;
    try {
      return { landmarker: await create('GPU', numHands, 15000), delegate: 'GPU', numHands };
    } catch (error) {
      console.warn('Hand tracking on the graphics chip failed, using the processor.', error);
      return { landmarker: await create('CPU', 1, 30000), delegate: 'CPU', numHands: 1 };
    }
  })().catch((error) => { ready = null; throw error; });
  return ready;
}

export class HandCamera {
  /** onFrame({ t, hands, aspect, light, fps, ms }) and onStop(error or null). */
  constructor(video, { onFrame, onStop }) {
    Object.assign(this, { video, onFrame, onStop });
    this.run = 0;
    this.stream = null;
  }

  get on() { return Boolean(this.stream); }

  async start() {
    this.stop();
    this.run += 1;
    const { run } = this;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera'), { name: 'NotFoundError' });

    // window.__hand can stand in for the model: the tests and the film on the
    // portfolio use it to play a scripted hand.
    const tracking = window.__hand ? null : loadTracker();
    tracking?.catch(() => {}); // reported below, after the camera's own answer

    // 640 by 480 at 30 is a mode every webcam has. The model looks at the hand at
    // 224 pixels, so a bigger picture adds work and no detail.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    if (run !== this.run) { stream.getTracks().forEach((track) => track.stop()); return false; }
    this.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (run === this.run) { this.stop(); this.onStop(Object.assign(new Error('Camera ended'), { name: 'NotReadableError' })); }
    });
    this.video.srcObject = stream;
    try {
      await this.video.play();
      this.tracker = await tracking;
    } catch (error) {
      if (run === this.run) this.stop();
      throw error;
    }
    if (run !== this.run) return false;
    Object.assign(this, { last: null, fps: null, ms: null, frames: 0, faults: 0, crawls: 0, light: null, lightAt: 0 });
    this.#next(run);
    return true;
  }

  stop() {
    this.run += 1;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  // One pass per camera frame, never more, and always on the newest frame.
  #next(run) {
    const go = (now, meta) => {
      if (run !== this.run) return;
      try { this.#frame(meta?.captureTime ?? now); } finally { this.#next(run); }
    };
    if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(go);
    else {
      requestAnimationFrame((now) => {
        if (run !== this.run) return;
        if (this.video.currentTime === this.seenTime) this.#next(run);
        else { this.seenTime = this.video.currentTime; go(now); }
      });
    }
  }

  #frame(time) {
    const { video } = this;
    if (!video.videoWidth) return;
    const t = this.last === null ? time : Math.max(this.last + 1, time);
    if (this.last !== null) {
      const f = 1000 / (t - this.last);
      this.fps = this.fps === null ? f : this.fps + 0.08 * (f - this.fps);
    }
    this.last = t;

    let hands = [];
    if (window.__hand) hands = window.__hand()?.multiHandLandmarks ?? [];
    else {
      const from = performance.now();
      try {
        hands = this.tracker.landmarker.detectForVideo(video, t).landmarks ?? [];
        this.faults = 0;
      } catch (error) { this.#fault(error); return; }
      const ms = performance.now() - from;
      this.frames += 1;
      // The first frames include setting up, so they say nothing about speed.
      if (this.frames > 10) this.ms = this.ms === null ? ms : this.ms + 0.1 * (ms - this.ms);
      if (this.frames > 2 && this.frames < 8 && ms > CRAWL_MS) this.crawls += 1;
      if (this.frames === 8 && this.crawls >= 4 && this.tracker.delegate === 'GPU') this.#useProcessor().catch(() => {});
      if (this.frames === 45 && this.ms > SLOW_MS && this.tracker.numHands === 2) {
        this.tracker.numHands = 1;
        this.tracker.landmarker.setOptions({ numHands: 1 });
      }
    }
    if (t - this.lightAt > 600) { this.lightAt = t; this.light = this.#brightness(); }
    this.onFrame({ t, hands, aspect: video.videoWidth / video.videoHeight, light: this.light, fps: this.frames > 20 || window.__hand ? this.fps : null, ms: this.ms });
  }

  async #useProcessor() {
    const old = this.tracker.landmarker;
    const landmarker = await create('CPU', 1, 30000);
    this.tracker = { landmarker, delegate: 'CPU', numHands: 1 };
    ready = Promise.resolve(this.tracker);
    Object.assign(this, { faults: 0, ms: null });
    try { old.close(); } catch { /* it had already failed */ }
  }

  // The graphics chip can be taken away at any time (sleep, a driver reset).
  async #fault(error) {
    this.faults += 1;
    if (this.faults !== 3) return;
    const { run } = this;
    try {
      if (this.tracker.delegate !== 'GPU') throw error;
      await this.#useProcessor();
    } catch (fatal) {
      ready = null;
      if (run === this.run) { this.stop(); this.onStop(fatal); }
    }
  }

  #brightness() {
    const c = (this.probe ??= Object.assign(document.createElement('canvas'), { width: 24, height: 18 }));
    const ctx = (this.probeCtx ??= c.getContext('2d', { willReadFrequently: true }));
    ctx.drawImage(this.video, 0, 0, c.width, c.height);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    return sum / (data.length / 4);
  }
}
