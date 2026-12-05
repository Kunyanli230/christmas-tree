const FING = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

function analyseHand(landmarks) {
  const wrist = landmarks[0];
  const palm = dist3(wrist, landmarks[9]) || 0.09;
  let ext = 0;
  let cur = 0;
  const ratios = [];
  for (const [mcp, , tip] of FING) {
    const k = dist3(landmarks[tip], wrist) / Math.max(dist3(landmarks[mcp], wrist), 1e-4);
    ratios.push(k);
    if (k > 1.6) ext += 1;
    else if (k < 1.3) cur += 1;
  }
  return { ext, cur, ratios, pinch: dist3(landmarks[4], landmarks[8]) / palm };
}

function classifyHand(a) {
  if (a.pinch < 0.32 && a.ratios[0] > 1.2) return 'pinch';
  if (a.cur >= 3 && a.ext === 0) return 'fist';
  if (a.ext >= 3 && a.cur === 0 && a.pinch > 0.5) return 'open';
  return 'neutral';
}

export function createCamera(video, onFrame, onError) {
  let stream;
  let landmarker;
  let pending = false;
  let frameId;
  let session = 0;

  const hist = [];
  const swipeBuf = [];
  let gState = 'neutral';
  let lastFire = 0;
  let lastSwipe = 0;
  let gx = 0.5;
  let gy = 0.5;

  function resetTracking() {
    hist.length = 0;
    swipeBuf.length = 0;
    gState = 'neutral';
  }

  function stop() {
    session += 1;
    cancelAnimationFrame(frameId);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.pause();
    video.srcObject = null;
    landmarker?.close();
    landmarker = undefined;
    resetTracking();
  }

  async function start() {
    if (pending || stream) return false;
    pending = true;
    const activeSession = ++session;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器无法使用摄像头');
      const requestedStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (activeSession !== session) {
        requestedStream.getTracks().forEach((track) => track.stop());
        return false;
      }
      stream = requestedStream;
      video.srcObject = stream;
      await video.play();
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
      const simd = await FilesetResolver.isSimdSupported();
      const vision = simd ? {
        wasmLoaderPath: new URL('../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', import.meta.url).href,
        wasmBinaryPath: new URL('../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', import.meta.url).href,
      } : {
        wasmLoaderPath: new URL('../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js', import.meta.url).href,
        wasmBinaryPath: new URL('../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm', import.meta.url).href,
      };
      const options = {
        baseOptions: {
          modelAssetPath: `${import.meta.env.BASE_URL}models/hand_landmarker.task`,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      };
      let model;
      try {
        model = await HandLandmarker.createFromOptions(vision, options);
      } catch {
        if (activeSession !== session) return false;
        options.baseOptions.delegate = 'CPU';
        model = await HandLandmarker.createFromOptions(vision, options);
      }
      if (activeSession !== session) {
        model.close();
        return false;
      }
      landmarker = model;

      let lastVideoTime = -1;
      function tick(now) {
        if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
          lastVideoTime = video.currentTime;
          try {
            const res = landmarker.detectForVideo(video, now);
            const lm = res.landmarks?.[0];
            if (!lm) {
              resetTracking();
              onFrame({ detected: false });
            } else {
              const wl = res.worldLandmarks?.[0] || lm;
              gx = gx + (1 - (lm[4].x + lm[8].x) / 2 - gx) * 0.45;
              gy = gy + ((lm[4].y + lm[8].y) / 2 - gy) * 0.45;
              const rawPose = classifyHand(analyseHand(wl));
              hist.push(rawPose);
              if (hist.length > 8) hist.shift();

              const counts = {};
              for (const item of hist) counts[item] = (counts[item] || 0) + 1;
              let best = 'neutral';
              let bestCount = 0;
              for (const k in counts) {
                if (counts[k] > bestCount) {
                  best = k;
                  bestCount = counts[k];
                }
              }

              let firedGesture = null;
              if (bestCount >= 5 && best !== gState) {
                gState = best;
                if (now - lastFire > 600) {
                  firedGesture = gState;
                  lastFire = now;
                }
              }

              const palmX = 1 - lm[9].x;
              let swipeDir = 0;
              if (rawPose === 'open' || rawPose === 'neutral') {
                swipeBuf.push([now, palmX]);
                while (swipeBuf.length && now - swipeBuf[0][0] > 420) swipeBuf.shift();
                if (swipeBuf.length > 3) {
                  const dx = swipeBuf[swipeBuf.length - 1][1] - swipeBuf[0][1];
                  if (Math.abs(dx) > 0.26 && now - lastSwipe > 900) {
                    swipeDir = dx > 0 ? 1 : -1;
                    lastSwipe = now;
                    swipeBuf.length = 0;
                  }
                }
              } else {
                swipeBuf.length = 0;
              }

              onFrame({
                detected: true,
                cursorX: gx,
                cursorY: gy,
                palmX,
                rawPose,
                stableGesture: best,
                confidence: best === 'neutral' ? 0 : bestCount / 8,
                firedGesture,
                swipeDir,
              });
            }
          } catch (error) {
            stop();
            onError(error);
            return;
          }
        }
        frameId = requestAnimationFrame(tick);
      }
      frameId = requestAnimationFrame(tick);
      return true;
    } catch (error) {
      if (activeSession !== session) return false;
      stop();
      throw error;
    } finally {
      pending = false;
    }
  }

  return { start, stop };
}
