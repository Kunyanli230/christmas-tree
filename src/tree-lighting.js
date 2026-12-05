import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const GLOW_LAYER = 1;

export function supportsHDR(renderer) {
  const { capabilities, extensions } = renderer;
  return capabilities.isWebGL2
    ? extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float')
    : extensions.has('EXT_color_buffer_half_float') && extensions.has('OES_texture_half_float_linear');
}

export function makeStudioEnvironment(renderer) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x000000);
  const panels = [
    [-4.8, 5.4, 6.2, 3.2, 4.6, 0xfff1d7, 17],
    [4.5, 2.6, -4.0, 1.15, 4.5, 0xeaf4ff, 15],
    [1.2, 6.7, -0.8, 3.8, 1.7, 0xffd4a1, 12],
    [3.7, 0.1, 6.3, 0.78, 2.5, 0xffffff, 9],
  ];
  for (const [x, y, z, width, height, color, brightness] of panels) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(brightness) }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromScene(studio, 0.025);
  generator.dispose();
  for (const panel of studio.children) {
    panel.geometry.dispose();
    panel.material.dispose();
  }
  return environment;
}

const screenVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export function makeSelectiveBloom(renderer, scene, camera, occluders) {
  const base = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const highlights = base.clone();
  const blurX = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const blurY = blurX.clone();
  const blocker = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
  const originals = occluders.map(mesh => mesh.material);
  const quad = new FullScreenQuad();
  const blurMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uInput: { value: null },
      uStep: { value: new THREE.Vector2() },
      uThreshold: { value: 0.82 },
    },
    vertexShader: screenVertex,
    fragmentShader: `
      uniform sampler2D uInput;
      uniform vec2 uStep;
      uniform float uThreshold;
      varying vec2 vUv;

      vec3 sampleLight(vec2 offset) {
        vec3 color = texture2D(uInput, vUv + offset).rgb;
        float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
        return color * smoothstep(uThreshold, uThreshold + 0.18, luminance);
      }

      void main() {
        vec3 color = sampleLight(vec2(0.0)) * 0.227027;
        color += (sampleLight(uStep * 1.384615) + sampleLight(uStep * -1.384615)) * 0.316216;
        color += (sampleLight(uStep * 3.230769) + sampleLight(uStep * -3.230769)) * 0.070270;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });
  const compositeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: base.texture },
      uBloom: { value: blurY.texture },
      uBackground: { value: new THREE.Color(0x001711) },
      uBloomStrength: { value: 0.52 },
      uWashColor: { value: new THREE.Color(0x001711) },
      uWashStrength: { value: 0.0 },
    },
    vertexShader: screenVertex,
    fragmentShader: `
      uniform sampler2D uBase;
      uniform sampler2D uBloom;
      uniform vec3 uBackground;
      uniform float uBloomStrength;
      uniform vec3 uWashColor;
      uniform float uWashStrength;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(uBase, vUv);
        vec3 glow = texture2D(uBloom, vUv).rgb;
        gl_FragColor = vec4(base.rgb + glow * uBloomStrength, 1.0);
        #include <tonemapping_fragment>
        vec3 bg = mix(uBackground, uWashColor, uWashStrength * (0.35 + 0.65 * (1.0 - vUv.y)));
        gl_FragColor.rgb += bg * (1.0 - base.a);
        #include <colorspace_fragment>
      }
    `,
    depthWrite: false,
    depthTest: false,
  });

  function blur(input, output, x, y, threshold) {
    blurMaterial.uniforms.uInput.value = input.texture;
    blurMaterial.uniforms.uStep.value.set(x, y);
    blurMaterial.uniforms.uThreshold.value = threshold;
    quad.material = blurMaterial;
    renderer.setRenderTarget(output);
    quad.render(renderer);
  }

  return {
    setSize(width, height) {
      base.setSize(width, height);
      highlights.setSize(width, height);
      blurX.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
      blurY.setSize(blurX.width, blurX.height);
    },
    setBloomStrength(value) {
      compositeMaterial.uniforms.uBloomStrength.value = value;
    },
    setWash(color, strength) {
      if (color) compositeMaterial.uniforms.uWashColor.value.copy(color);
      compositeMaterial.uniforms.uWashStrength.value = strength;
    },
    render() {
      renderer.setRenderTarget(base);
      renderer.render(scene, camera);
      const cameraMask = camera.layers.mask;
      // Matte ornaments still occlude the bright objects in the light pass.
      camera.layers.set(GLOW_LAYER);
      occluders.forEach(mesh => {
        if (!mesh.userData.inFocus) mesh.material = blocker;
      });
      try {
        renderer.setRenderTarget(highlights);
        renderer.render(scene, camera);
      } finally {
        camera.layers.mask = cameraMask;
        occluders.forEach((mesh, index) => {
          if (!mesh.userData.inFocus) mesh.material = originals[index];
        });
      }
      blur(highlights, blurX, 2.0 / base.width, 0, 0.82);
      blur(blurX, blurY, 0, 2.0 / base.height, -1);
      quad.material = compositeMaterial;
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
  };
}
