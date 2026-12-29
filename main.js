import * as THREE from './vendor/three.module.js';

const canvas = document.querySelector('#world');
const hero = document.querySelector('.hero');
const approach = document.querySelector('.approach');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = value => value * value * (3 - 2 * value);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  document.documentElement.classList.add('no-webgl');
  console.warn('WebGL scene unavailable', error);
}

if (renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0d12');
  scene.fog = new THREE.FogExp2('#0b0d12', .028);
  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, .1, 100);
  const world = new THREE.Group();
  scene.add(world);

  const boxGeometry = new THREE.BoxGeometry(.94, .94, .94);
  const blockMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .82, metalness: .06 });
  const accentMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .48, metalness: .18, emissive: 0x5b2f0b, emissiveIntensity: .35 });
  const blocks = [];
  const accents = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const topColors = ['#43515c', '#4b5963', '#364650', '#53616a'];
  const sideColors = ['#1c2933', '#22313b', '#18252f'];

  const hash = (x, z) => {
    const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const heightAt = (x, z) => {
    const radius = Math.hypot(x, z);
    if (radius > 7.2) return null;
    const wave = Math.sin(x * .55 + z * .28) * 1.3 + Math.cos(z * .62 - x * .24) * 1.1;
    const detail = (hash(x, z) - .5) * 1.2;
    return Math.max(1, Math.round(2.4 + wave + detail + Math.max(0, 2.2 - radius * .25)));
  };

  for (let x = -8; x <= 8; x += 1) {
    for (let z = -8; z <= 8; z += 1) {
      const height = heightAt(x, z);
      if (height === null) continue;
      const bottom = -1 - Math.floor(hash(x + 20, z - 10) * 3);
      for (let y = bottom; y <= height; y += 1) {
        const isTop = y === height;
        const pathX = Math.round(Math.sin(z * .55) * 2);
        const isPath = isTop && z >= -5 && z <= 5 && Math.abs(x - pathX) === 0;
        const block = { x, y, z, color: isTop ? topColors[Math.floor(hash(x, z) * topColors.length)] : sideColors[Math.floor(hash(x + 4, z + 8) * sideColors.length)] };
        if (isPath) accents.push({ ...block, color: '#d99a4e' });
        else blocks.push(block);
      }
    }
  }

  const centerHeight = heightAt(0, 0) ?? 3;
  for (let y = centerHeight + 1; y <= centerHeight + 3; y += 1) {
    accents.push({ x: 0, y, z: 0, color: y === centerHeight + 3 ? '#f2b66d' : '#9a6a3c' });
  }
  accents.push({ x: 1, y: centerHeight + 1, z: 0, color: '#5d4935' });

  const makeBlocks = (items, material) => {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(boxGeometry, material, items.length);
    items.forEach((block, index) => {
      dummy.position.set(block.x, block.y, block.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.set(block.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    world.add(mesh);
  };
  makeBlocks(blocks, blockMaterial);
  makeBlocks(accents, accentMaterial);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ color: 0x000000, opacity: .3 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -3.55;
  ground.receiveShadow = true;
  scene.add(ground);

  scene.add(new THREE.HemisphereLight(0x9fb4d0, 0x11151b, 1.1));
  const keyLight = new THREE.DirectionalLight(0xc4d2e8, 2.4);
  keyLight.position.set(-6, 12, 8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -12;
  keyLight.shadow.camera.right = 12;
  keyLight.shadow.camera.top = 12;
  keyLight.shadow.camera.bottom = -12;
  keyLight.shadow.bias = -.0005;
  scene.add(keyLight);
  const lamp = new THREE.PointLight(0xf2b66d, 45, 18, 2);
  lamp.position.set(0, centerHeight + 5, 0);
  scene.add(lamp);

  const cameraA = new THREE.Vector3();
  const cameraB = new THREE.Vector3();
  const cameraC = new THREE.Vector3();
  const targetCamera = new THREE.Vector3();
  const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, drag: 0 };
  let dragging = false;
  let lastPointerX = 0;
  let heroHeight = 1;
  let approachStart = 1;
  let approachEnd = 1;
  let travel = 0;
  let approachProgress = 0;

  const measure = () => {
    heroHeight = Math.max(hero.offsetHeight, 1);
    approachStart = approach.getBoundingClientRect().top + window.scrollY;
    approachEnd = approachStart + approach.offsetHeight;
    const mobile = window.innerWidth < 600;
    world.position.x = mobile ? 0 : 2.4;
    cameraA.set(20, mobile ? 16 : 15, mobile ? 30 : 28);
    cameraB.set(-18, 13, mobile ? 27 : 25);
    cameraC.set(-12, 9, mobile ? 21 : 20);
  };

  const updateScrollState = () => {
    const y = window.scrollY;
    const travelEnd = Math.max(approachStart - window.innerHeight, heroHeight);
    travel = smooth(clamp(y / travelEnd));
    approachProgress = smooth(clamp((y - travelEnd) / Math.max(approachEnd - travelEnd, 1)));
    const heroVisibility = clamp(1 - y / Math.max(heroHeight * .9, 1));
    const approachVisibility = clamp(1 - Math.abs(approachStart - y) / Math.max(window.innerHeight * 1.4, 1));
    canvas.style.opacity = Math.max(heroVisibility, approachVisibility * .92).toFixed(3);
    if (y < travelEnd) targetCamera.lerpVectors(cameraA, cameraB, travel);
    else targetCamera.lerpVectors(cameraB, cameraC, approachProgress);
  };

  const onScroll = () => updateScrollState();
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    measure();
    updateScrollState();
  };

  hero.addEventListener('pointerdown', event => {
    if (event.target.closest('a, button') || event.pointerType === 'touch') return;
    dragging = true;
    lastPointerX = event.clientX;
  });
  hero.addEventListener('pointermove', event => {
    const rect = hero.getBoundingClientRect();
    pointer.targetX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointer.targetY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    if (dragging) {
      pointer.drag += (event.clientX - lastPointerX) * .004;
      lastPointerX = event.clientX;
    }
  });
  hero.addEventListener('pointerleave', () => {
    if (!dragging) {
      pointer.targetX = 0;
      pointer.targetY = 0;
    }
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);

  measure();
  updateScrollState();
  camera.position.copy(targetCamera);

  const render = () => {
    const easing = motionQuery.matches ? 1 : .08;
    pointer.x += (pointer.targetX - pointer.x) * easing;
    pointer.y += (pointer.targetY - pointer.y) * easing;
    const rotation = -.28 + travel * .7 + approachProgress * .3 + pointer.drag + pointer.x * .12;
    world.rotation.y += (rotation - world.rotation.y) * easing;
    world.rotation.x += (pointer.y * .045 - world.rotation.x) * easing;
    camera.position.lerp(targetCamera, easing);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  };
  render();
}
