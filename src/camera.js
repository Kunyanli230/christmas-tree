// Hand measurements follow the source project's wrist-to-palm ratio.
export function readHand(points) {
  const distance = (first, second) => Math.hypot(points[first].x - points[second].x, points[first].y - points[second].y);
  const handSize = distance(9, 0);
  if (handSize < 0.02) return null;
  const extension = [8, 12, 16, 20].reduce((sum, tip) => sum + distance(tip, 0), 0) / (4 * handSize);
  const pinch = distance(4, 8) / handSize;
  let action = null;
  if (extension < 1.45) action = 'tree';
  else if (pinch < 0.34) action = 'photo';
  else if (extension > 1.72 && pinch > 0.5) action = 'scatter';
  return { action, x: 1 - points[9].x, y: points[9].y };
}

export function createCamera(video, onGesture, onError) {
  let stream;
  let landmarker;
  let pending = false;
  let frameId;
  let session = 0;

  function stop() {
    session += 1;
    cancelAnimationFrame(frameId);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.pause();
    video.srcObject = null;
    landmarker?.close();
    landmarker = undefined;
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
      let lastFrameTime = 0;
      let candidate;
      let heldFrames = 0;
      let lastAction;
      function tick(now) {
        if (now - lastFrameTime >= 45 && video.currentTime !== lastVideoTime && video.readyState >= 2) {
          lastVideoTime = video.currentTime;
          lastFrameTime = now;
          try {
            const [points] = landmarker.detectForVideo(video, now).landmarks;
            const hand = points ? readHand(points) : null;
            if (hand?.action !== candidate) {
              candidate = hand?.action;
              heldFrames = 0;
            }
            heldFrames += 1;
            if (heldFrames >= 4 && candidate !== lastAction) {
              lastAction = candidate;
              if (candidate) onGesture(hand);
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
