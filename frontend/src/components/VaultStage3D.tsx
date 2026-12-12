import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Theme } from '../lib/url';

export interface VaultStage3DProps {
  theme: Theme;
  state: 'locked' | 'scoped' | 'drifting';
  ruleCode?: string | null;
  stateLabel: string;
  riskScore?: number;
}

const turn = Math.PI * 2;
const degree = Math.PI / 180;
const stops = {
  locked:   { open: 0.38, index: 0,    rail: 0,    pawl: 0.09, light: 0.45 },
  scoped:   { open: 1,    index: 0.74, rail: 1,    pawl: 0,    light: 1.45 },
  drifting: { open: 0.82, index: 0.38, rail: 0.55, pawl: 0.05, light: 0.85 },
};

function studio(renderer: THREE.WebGLRenderer, dark: boolean) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(dark ? '#263044' : '#788494');
  const plane = new THREE.PlaneGeometry();
  const materials: THREE.MeshBasicMaterial[] = [];
  function card(x: number, y: number, z: number, w: number, h: number, color: string, strength = 1) {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
    materials.push(material);
    const box = new THREE.Mesh(plane, material);
    box.position.set(x, y, z);
    box.scale.set(w, h, 1);
    box.lookAt(0, 0, 0);
    envScene.add(box);
  }
  card(0, 6, 1, 10, 5, '#ffffff', dark ? 1.9 : 2.6);
  card(-6, 2, 2, 2.5, 10, dark ? '#60a5fa' : '#dbeafe', dark ? 0.65 : 1.8);
  card(5, -3, 2, 6, 8, dark ? '#1e293b' : '#f1f5f9');
  card(5, 4, -1, 5, 8, '#020617');
  card(-3, 1, -5, 7, 8, '#020617');
  card(-2, 1, 6, 3, 9, '#ffffff', dark ? 0.8 : 1.6);
  card(-5, 2, 4, 1.2, 8, '#ffffff', dark ? 0.95 : 2.1);
  card(1, -5, -4, 8, 1, '#ffffff', 2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    return pmrem.fromScene(envScene, 0.04);
  } finally {
    pmrem.dispose();
    plane.dispose();
    materials.forEach((material) => material.dispose());
  }
}

function canvasMap(size: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(size / 2, size / 2);
  draw(ctx);
  return new THREE.CanvasTexture(canvas);
}

function brushedMetalMap() {
  return canvasMap(512, (ctx) => {
    ctx.fillStyle = '#eeeeee';
    ctx.fillRect(-256, -256, 512, 512);
    ctx.lineWidth = 0.65;
    for (let r = 1; r < 365; r++) {
      const grey = 175 + Math.floor(72 * Math.abs(Math.sin(12.9898 * r)));
      ctx.strokeStyle = `rgb(${grey} ${grey} ${grey})`;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, turn);
      ctx.stroke();
    }
  });
}

function dialTicksMap(renderer: THREE.WebGLRenderer) {
  const map = canvasMap(1024, (ctx) => {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 60; i++) {
      // Fifteen divisions per hour. The origin is also the four-hour stop.
      const major = i % 15 === 0;
      const width = major ? 14 : i % 5 === 0 ? 8 : 5;
      ctx.fillRect(-width / 2, -495, width, major ? 94 : i % 5 === 0 ? 68 : 42);
      ctx.rotate(turn / 60);
    }
  });
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return map;
}

function polygon(points: number[][], depth: number, bevel: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3,
  });
}

function buildVault(renderer: THREE.WebGLRenderer, theme: Theme) {
  const dark = theme === 'dark';
  const scene = new THREE.Scene();
  // A long lens keeps the dial circular while giving the rear of the
  // platform a little perspective and the front lip a visible chamfer.
  const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 24);
  camera.position.z = dark ? 8 : 10;
  renderer.toneMappingExposure = dark ? 1.15 : 1.05;
  const environment = studio(renderer, dark);
  scene.environment = environment.texture;
  const resources = new Set<{ dispose(): void }>([environment]);
  function own<T extends { dispose(): void }>(item: T) {
    resources.add(item);
    return item;
  }
  const body = new THREE.Group();
  scene.add(body);
  // Bind the PMREM explicitly so each material retains its own reflection intensity.
  const metal = (params: THREE.MeshPhysicalMaterialParameters) =>
    own(new THREE.MeshPhysicalMaterial({ envMap: environment.texture, ...params }));
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, z: number, parent: THREE.Object3D = body) {
    const part = new THREE.Mesh(own(geometry), own(material));
    part.position.z = z;
    parent.add(part);
    return part;
  }

  const grain = own(brushedMetalMap());
  const titanium = metal({
    color: dark ? '#475569' : '#cbd5e1', metalness: dark ? 0.90 : 0.88, roughness: dark ? 0.26 : 0.24,
    clearcoat: dark ? 0.25 : 0.18, clearcoatRoughness: dark ? 0.30 : 0.35, envMapIntensity: dark ? 1.45 : 1.25,
    roughnessMap: grain, bumpMap: grain, bumpScale: 0.008,
  });
  const polished = metal({ color: dark ? '#94a3b8' : '#e2e8f0', metalness: 0.95, roughness: 0.15, envMapIntensity: 1.55 });
  const channel = metal({ color: '#101827', roughness: 0.46, metalness: 0.66 });
  const gunmetal = metal({ color: '#1e293b', metalness: 0.76, roughness: 0.38, envMapIntensity: 0.6 });
  const crimson = metal({ color: '#dc2626', metalness: 0.55, roughness: 0.32, clearcoat: 0.45, envMapIntensity: 0.5 });
  const emerald = metal({ color: '#059669', metalness: 0.48, roughness: 0.30, clearcoat: 0.40, envMapIntensity: 0.45 });
  const amber = metal({ color: '#d97706', metalness: 0.38, roughness: 0.30, clearcoat: 0.40, emissive: '#d97706', emissiveIntensity: 0.35 });

  const key = new THREE.DirectionalLight(0xffffff, dark ? 2.2 : 2.6);
  key.position.set(-4, 6, 4);
  const rim = new THREE.DirectionalLight(0xdbeafe, dark ? 1.5 : 2);
  rim.position.set(5, 2, 1);
  scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x8296ad, dark ? 0.45 : 1.1));

  const shadow = own(canvasMap(256, (ctx) => {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 128);
    gradient.addColorStop(0, 'rgba(6, 14, 25, 0.65)');
    gradient.addColorStop(dark ? 0.74 : 0.46, dark ? 'rgba(1, 4, 10, 0.88)' : 'rgba(6, 14, 25, 0.15)');
    gradient.addColorStop(1, 'rgba(6, 14, 25, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(-128, -128, 256, 256);
  }));
  shadow.colorSpace = THREE.SRGBColorSpace;
  const contact = new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false, toneMapped: false });
  if (dark) {
    const obsidian = metal({ color: '#111827', roughness: 0.72, metalness: 0.18, envMapIntensity: 0.15 });
    mesh(polygon([[-1.64, -1.64], [1.64, -1.64], [1.64, 1.64], [-1.64, 1.64]], 0.18, 0.05), obsidian, -0.58);
    mesh(new THREE.PlaneGeometry(3.35, 3.35), contact, -0.34);
    mesh(new THREE.PlaneGeometry(5.2, 4.6), contact, -0.65);
  } else {
    mesh(new THREE.PlaneGeometry(3.35, 0.44), contact, -0.8, scene).position.set(0.2, -1.70, -0.8);
  }

  // Turn a radius/depth profile about the optical axis. Project UVs across the face
  // so the lathe grooves stay concentric through each bevel.
  function lathe(profile: number[][], material: THREE.Material, parent = body) {
    const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 96);
    geometry.rotateX(Math.PI / 2);
    const { position, uv } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / 3 + 0.5, position.getY(i) / 3 + 0.5);
    mesh(geometry, material, 0, parent);
  }
  function ring(r: number, tube: number, z: number, material: THREE.Material, parent = body) {
    return mesh(new THREE.TorusGeometry(r, tube, 12, 96), material, z, parent);
  }
  lathe([[0, -0.33], [1.39, -0.33], [1.45, -0.27], [1.45, -0.09], [1.43, -0.06], [1.42, -0.06],
    [1.42, -0.025], [1.48, 0], [1.48, 0.12], [1.42, 0.18], [0.62, 0.18], [0.62, -0.14]], titanium);
  ring(1.43, 0.018, -0.047, channel);
  ring(1.459, 0.014, 0.14, polished);
  ring(1.34, 0.056, 0.151, channel);
  ring(1.26, 0.024, 0.194, gunmetal);
  const bezel = new THREE.Group();
  body.add(bezel);
  lathe([[1.265, 0.175], [1.265, 0.243], [1.217, 0.292], [1.145, 0.292], [1.122, 0.266],
    [0.874, 0.266], [0.84, 0.305], [0.79, 0.305], [0.74, 0.256], [0.68, 0.256], [0.68, 0.19]], titanium, bezel);
  ring(1.213, 0.014, 0.289, polished, bezel);
  ring(1.129, 0.011, 0.277, channel, bezel);
  ring(0.87, 0.01, 0.273, polished, bezel);
  ring(0.77, 0.014, 0.279, channel, bezel);
  ring(0.69, 0.017, 0.247, polished, bezel);
  mesh(new THREE.RingGeometry(0.878, 1.12, 96), new THREE.MeshBasicMaterial({
    color: dark ? '#cbd5e1' : '#334155', map: own(dialTicksMap(renderer)), transparent: true, depthWrite: false,
  }), 0.269, bezel);
  // A single engraved index on the rim meets the latch at the one-hour stop.
  mesh(new THREE.BoxGeometry(0.056, 0.065, 0.012), channel, 0.292, bezel).position.y = -1.18;

  const sapphire = metal({
    color: '#1b4bd6', metalness: 0.08, roughness: 0.08, transmission: 0.72, ior: 1.77, thickness: 0.9,
    attenuationColor: new THREE.Color('#1d4ed8'), attenuationDistance: 1.1, flatShading: true,
    emissive: '#1b4bd6', emissiveIntensity: 0.32, envMapIntensity: 0.34,
  });
  const crystal = mesh(new THREE.IcosahedronGeometry(0.56, 1), sapphire, -0.136);
  crystal.scale.z = 0.44;
  crystal.rotation.z = 0.22;
  // The opaque pavilion is visible through both transmissive surfaces in the
  // WebGL refraction pass. Each triangular facet returns a different intensity.
  const facets = new THREE.IcosahedronGeometry(0.547, 1);
  const colors = [];
  for (let i = 0; i < facets.attributes.position.count; i += 3) {
    const shade = new THREE.Color('#1b4bd6').multiplyScalar(0.05 + 1.5 * Math.sin(i * 2.4) ** 4);
    for (let j = 0; j < 3; j++) colors.push(shade.r, shade.g, shade.b);
  }
  facets.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const pavilion = mesh(facets, metal({ vertexColors: true, metalness: 0.28, flatShading: true,
    roughness: 0.12, envMapIntensity: 0.15 }), -0.135);
  pavilion.scale.z = 0.4;
  pavilion.rotation.z = 0.22;
  mesh(new THREE.CircleGeometry(0.68, 96), metal({ color: '#041137', roughness: 0.8 }), -0.38);
  ring(0.573, 0.031, 0.02, polished);
  ring(0.62, 0.025, 0.06, gunmetal);
  const light = new THREE.PointLight('#2563eb', 0.45, 1.2);
  light.position.set(-0.21, 0.23, 0.13);
  body.add(light);
  const lens = mesh(new THREE.SphereGeometry(0.625, 64, 32, 0, turn, 0, Math.PI / 2),
    metal({ transmission: 0.92, roughness: 0.04, ior: 1.65, clearcoat: 1, thickness: 0.08,
      envMapIntensity: 0.14, color: '#3264ed' }), 0.047);
  lens.geometry.rotateX(Math.PI / 2);
  lens.scale.z = 0.21;

  const bladeGeometry = polygon([[0, -0.28], [0, 0.28], [0.16, 0.52], [0.38, 0.56], [0.50, 0.21], [0.45, -0.52], [0.21, -0.40]], 0.009, 0.005);
  // Shade each overlapping leaf toward its trailing edge, where the next
  // leaf occludes the softbox. The shared geometry rotates with the iris.
  const bladeColors = [];
  const vertices = bladeGeometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const shade = THREE.MathUtils.clamp(0.85 - vertices.getY(i) * 1.65, 0.22, 1.3);
    bladeColors.push(shade, shade, shade);
  }
  bladeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(bladeColors, 3));
  const leaf = gunmetal.clone();
  leaf.vertexColors = true;
  const iris = new THREE.Group();
  body.add(iris);
  const blades = Array.from({ length: 8 }, (_, index) => {
    const pivot = new THREE.Group();
    pivot.rotation.z = index * turn / 8;
    iris.add(pivot);
    const blade = mesh(bladeGeometry, leaf, 0.204, pivot);
    blade.rotation.x = -0.039;
    return blade;
  });

  const rail = mesh(new THREE.TorusGeometry(1.34, 0.038, 16, 96, Math.PI * 0.62), crimson, 0.18);
  const latch = new THREE.Group();
  latch.rotation.z = -Math.PI / 2 + 0.74;
  body.add(latch);
  const pawl = new THREE.Group();
  latch.add(pawl);
  mesh(polygon([[-0.14, -0.036], [-0.018, -0.036], [-0.018, -0.115], [0.078, -0.115],
    [0.078, 0.115], [-0.018, 0.115], [-0.018, 0.036], [-0.14, 0.036]], 0.07, 0.012), emerald, 0.254, pawl);
  const pin = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.13, 32), emerald, 0.29, pawl);
  pin.rotation.x = Math.PI / 2;
  pin.position.x = 0.028;
  const screw = mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.013, 24), polished, 0.358, pawl);
  screw.rotation.x = Math.PI / 2;
  screw.position.x = 0.028;

  return {
    resize(width: number, height: number) {
      camera.aspect = width / height;
      const span = Math.max((dark ? 4.37 : 3.67) / camera.aspect, dark ? 3.32 : 3.88);
      camera.fov = 2 * Math.atan(span / (2 * camera.position.z)) / degree;
      camera.updateProjectionMatrix();
    },
    render(pose: Pose, state: VaultStage3DProps['state']) {
      body.rotation.set((dark ? -0.97 : -0.14) + pose.pitch, (dark ? 0 : -0.38) + pose.yaw, 0);
      body.position.y = dark ? 0.17 : 0.06;
      bezel.rotation.z = pose.index;
      iris.rotation.z = pose.open * 0.52 + pose.trim;
      for (const blade of blades) blade.position.x = 0.68 * pose.open;
      rail.rotation.z = latch.rotation.z + 0.13 + pose.rail * 54 * degree;
      rail.position.z = 0.176 + (1 - pose.rail) * 0.06;
      pawl.position.x = 1.324 + pose.pawl;
      pin.material = state === 'drifting' ? amber : emerald;
      light.intensity = pose.light;
      sapphire.emissiveIntensity = pose.light * 0.66;
      renderer.render(scene, camera);
    },
    dispose() {
      resources.forEach((resource) => resource.dispose());
    },
  };
}

type Pose = typeof stops.locked & { pitch: number; yaw: number; trim: number };

function attachStage(canvas: HTMLCanvasElement, initial: VaultStage3DProps) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const coarse = window.matchMedia('(pointer: coarse)');
  const target: Pose = { ...stops[initial.state], pitch: 0, yaw: 0, trim: 0 };
  const pose = { ...target };
  let props = initial;
  let renderer: THREE.WebGLRenderer | undefined;
  let model: ReturnType<typeof buildVault> | undefined;
  let visible = false;
  let lost = false;
  let dirty = true;
  let frame = 0;
  let previous = 0;
  let width = 0;
  let height = 0;
  let ratio = 0;
  let budget = 2;
  const samples: number[] = [];

  function pause() {
    cancelAnimationFrame(frame);
    frame = previous = 0;
  }

  function fallback() {
    lost = true;
    canvas.dataset.webglReady = 'false';
    pause();
  }

  function request() {
    if (visible && !document.hidden && !lost && !frame) frame = requestAnimationFrame(draw);
  }

  function draw(time: number) {
    frame = 0;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || lost || document.hidden || !visible) return;
    try {
      if (!renderer) {
        // Probe with the same attributes before Three can report an unavailable context.
        const options = { antialias: true, alpha: true, powerPreference: 'high-performance' } as const;
        const context = canvas.getContext('webgl2', options) as WebGL2RenderingContext | null;
        if (!context || context.isContextLost()) return fallback();
        renderer = new THREE.WebGLRenderer({ canvas, context, ...options });
        renderer.toneMapping = THREE.AgXToneMapping;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      if (!model) {
        model = buildVault(renderer, props.theme);
        width = 0;
        Object.assign(pose, target);
      }
      const delta = previous ? time - previous : 0;
      if (delta && budget > 1) {
        samples.push(delta);
        if (samples.length > 30) samples.shift();
        if (samples.length === 30 && samples.reduce((sum, ms) => sum + ms, 0) / 30 > 22) {
          budget = Math.max(1, ratio - 0.25);
          samples.length = 0;
        }
      }
      const mobile = window.innerWidth <= 768 || coarse.matches;
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2, budget);
      if (w !== width || h !== height || dpr !== ratio) {
        width = w;
        height = h;
        ratio = dpr;
        renderer.setDrawingBufferSize(w, h, dpr);
        model.resize(w, h);
        dirty = true;
      }
      // A mode change can deliver ResizeObserver after the first paint.
      // A settled pose already drawn at this resolution needs no second frame.
      if (!dirty) return;

      const dt = Math.min(delta || 16.67, 100) / 1000;
      const damping = 1 - Math.exp(-9 * dt);
      let moving = false;
      for (const key of Object.keys(target) as (keyof Pose)[]) {
        const error = target[key] - pose[key];
        if (motion.matches || Math.abs(error) < 0.0005) pose[key] = target[key];
        else {
          pose[key] += error * damping;
          moving = true;
        }
      }
      model.render(pose, props.state);
      if (lost || renderer.getContext().isContextLost()) return fallback();
      canvas.dataset.webglReady = 'true';
      dirty = moving;
      previous = moving ? time : 0;
      if (moving) request();
    } catch {
      fallback();
    }
  }

  function update(next: VaultStage3DProps) {
    if (next.theme !== props.theme) {
      model?.dispose();
      model = undefined;
      canvas.dataset.webglReady = 'false';
    }
    props = next;
    Object.assign(target, stops[props.state]);
    target.trim = (props.riskScore ?? 0) / 100 * 0.04;
    dirty = true;
    request();
  }

  function tilt(event: PointerEvent) {
    if (!fine.matches || motion.matches || event.pointerType === 'touch') return;
    const bounds = canvas.getBoundingClientRect();
    const axis = (value: number) => THREE.MathUtils.clamp(2 * value - 1, -1, 1);
    target.yaw = axis((event.clientX - bounds.left) / bounds.width) * 6 * degree;
    target.pitch = axis((event.clientY - bounds.top) / bounds.height) * 4 * degree;
    dirty = true;
    request();
  }
  function rest() {
    if (!target.yaw && !target.pitch) return;
    target.yaw = target.pitch = 0;
    dirty = true;
    request();
  }
  function visibility() {
    if (document.hidden || !visible) pause();
    else request();
  }
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    visibility();
  });
  const resize = new ResizeObserver(request);
  intersection.observe(canvas);
  resize.observe(canvas);
  canvas.addEventListener('webglcontextlost', fallback);
  canvas.addEventListener('pointermove', tilt);
  canvas.addEventListener('pointerleave', rest);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('resize', request);
  fine.addEventListener('change', rest);
  motion.addEventListener('change', rest);

  return {
    update,
    dispose() {
      fallback();
      intersection.disconnect();
      resize.disconnect();
      canvas.removeEventListener('webglcontextlost', fallback);
      canvas.removeEventListener('pointermove', tilt);
      canvas.removeEventListener('pointerleave', rest);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', request);
      fine.removeEventListener('change', rest);
      motion.removeEventListener('change', rest);
      model?.dispose();
      renderer?.dispose();
      if (renderer && !renderer.getContext().isContextLost()) renderer.forceContextLoss();
    },
  };
}

export default function VaultStage3D(props: VaultStage3DProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ReturnType<typeof attachStage> | null>(null);
  const initial = useRef(props);
  useEffect(() => {
    const instance = attachStage(canvas.current!, initial.current);
    stage.current = instance;
    return () => {
      instance.dispose();
      stage.current = null;
    };
  }, []);
  const { theme, state, riskScore, ruleCode, stateLabel } = props;
  useEffect(() => {
    stage.current?.update({ theme, state, riskScore, ruleCode, stateLabel });
  }, [theme, state, riskScore, ruleCode, stateLabel]);
  return <canvas ref={canvas} className="lp-vault-canvas" data-webgl-ready="false" data-state={state} aria-hidden="true" />;
}
