import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const canvas = document.getElementById("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc8d2);
scene.fog = new THREE.Fog(0x9cc8d2, 45, 105);

const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 180);
camera.position.set(0, 1.65, 10);

const clock = new THREE.Clock();
const keys = {};
const groundRaycaster = new THREE.Raycaster();
const groundDirection = new THREE.Vector3(0, -1, 0);
const mapCollisionMeshes = [];
let playerGroundOffset = 1.65;
const playerPosition = new THREE.Vector3(0, 0, 10);
let yaw = 0;
let pitch = 0;
let playing = false;
let health = 100;

const ui = {
  health: document.getElementById("health"),
  healthBar: document.getElementById("healthBar"),
  menu: document.getElementById("menu"),
  gameOver: document.getElementById("gameOver")
};

scene.add(new THREE.HemisphereLight(0xe4f6ff, 0x86785a, 2));
const sun = new THREE.DirectionalLight(0xffedcc, 2.5);
sun.position.set(-18, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x788589, roughness: .8, metalness: .12 });
const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x34454a, roughness: .65, metalness: .35 });
const crateMaterial = new THREE.MeshStandardMaterial({ color: 0x987449, roughness: .86 });
const cyanMaterial = new THREE.MeshBasicMaterial({ color: 0x42daf1 });
const redMaterial = new THREE.MeshBasicMaterial({ color: 0xff3b50 });

function box(w, h, d, x, y, z, material = wallMaterial) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  obstacles.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  return mesh;
}

const obstacles = [];
box(70, 2.6, 1.2, 0, 1.3, -34, wallMaterial);
box(70, 2.6, 1.2, 0, 1.3, 34, wallMaterial);
box(1.2, 2.6, 70, -34, 1.3, 0, wallMaterial);
box(1.2, 2.6, 70, 34, 1.3, 0, wallMaterial);

const mapRoot = new THREE.Group();
scene.add(mapRoot);

new GLTFLoader().load(
  "5v5_game_map.glb",
  (gltf) => {
    const map = gltf.scene;
    mapRoot.add(map);

    const bounds = new THREE.Box3().setFromObject(map);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 140 / Math.max(size.x, size.z);

    map.scale.setScalar(scale);
    map.position.set(
      -center.x * scale,
      -bounds.min.y * scale,
      -center.z * scale
    );

    map.updateMatrixWorld(true);
    map.traverse((child) => {
      if (child.isMesh) {
        let removable = false;
        let ancestor = child;
        while (ancestor) {
          const name = ancestor.name || "";
          if (
            name.includes("PVPMonster") ||
            /BlueBird|RedBaba|Lizard|bear/i.test(name)
          ) {
            removable = true;
            break;
          }
          ancestor = ancestor.parent;
        }
        if (removable) {
          child.removeFromParent();
          return;
        }
        child.castShadow = true;
        child.receiveShadow = true;
        mapCollisionMeshes.push(child);
      }
    });
  },
  undefined,
  (error) => console.error("無法載入 5v5 地圖:", error)
);

// Low cover and supply crates keep the coastal yard open and navigable.
box(7, 2.4, 3, -15, 1.2, -12, darkMaterial);
box(7, 2.4, 3, 15, 1.2, 12, darkMaterial);
box(4, 1.25, 1, -8, .625, 3, wallMaterial);
box(4, 1.25, 1, 8, .625, -3, wallMaterial);
box(2.2, 1.35, 2.2, -20, .675, 8, crateMaterial);
box(2.2, 1.35, 2.2, 20, .675, -8, crateMaterial);
box(2.2, 1.35, 2.2, 9, .675, 19, crateMaterial);
box(2.2, 1.35, 2.2, -9, .675, -19, crateMaterial);

for (let i = -2; i <= 2; i++) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 1.8, 8), darkMaterial);
  post.position.set(i * 5, .9, -29);
  post.castShadow = true;
  scene.add(post);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(.3, .12, .3), i % 2 ? cyanMaterial : redMaterial);
  lamp.position.set(i * 5, 1.85, -29);
  scene.add(lamp);
}

scene.add(camera);

const player = new THREE.Group();
const playerBodyMaterial = new THREE.MeshStandardMaterial({
  color: 0x263b45,
  roughness: .55,
  metalness: .18
});
const playerAccentMaterial = new THREE.MeshStandardMaterial({
  color: 0x42daf1,
  roughness: .35,
  metalness: .25
});

function addPlayerPart(geometry, material, x, y, z) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  part.castShadow = true;
  part.receiveShadow = true;
  player.add(part);
  return part;
}

addPlayerPart(new THREE.CapsuleGeometry(.24, .62, 4, 8), playerBodyMaterial, 0, 1.08, 0);
addPlayerPart(new THREE.SphereGeometry(.22, 12, 8), playerBodyMaterial, 0, 1.78, 0);
addPlayerPart(new THREE.BoxGeometry(.42, .08, .08), playerAccentMaterial, 0, 1.78, -.21);
addPlayerPart(new THREE.CapsuleGeometry(.09, .48, 4, 8), playerBodyMaterial, -.34, .9, 0);
addPlayerPart(new THREE.CapsuleGeometry(.09, .48, 4, 8), playerBodyMaterial, .34, .9, 0);
addPlayerPart(new THREE.CapsuleGeometry(.11, .52, 4, 8), playerBodyMaterial, -.18, .26, 0);
addPlayerPart(new THREE.CapsuleGeometry(.11, .52, 4, 8), playerBodyMaterial, .18, .26, 0);
player.scale.setScalar(.65);
scene.add(player);
player.visible = false;

function resetGame() {
  health = 100;
  playerPosition.set(0, 0, 10);
  player.position.copy(playerPosition);
  camera.position.set(0, 1.65, 10);
  yaw = 0;
  pitch = 0;
  updateHud();
}

function updateHud() {
  ui.health.textContent = Math.max(0, Math.ceil(health));
  ui.healthBar.style.width = `${Math.max(0, health)}%`;
  ui.healthBar.style.background = health > 35 ? "var(--cyan)" : "var(--red)";
}

function blocked(x, z) {
  for (const o of obstacles) {
    if (x > o.minX - .35 && x < o.maxX + .35 && z > o.minZ - .35 && z < o.maxZ + .35) return true;
  }
  return x < -68 || x > 68 || z < -68 || z > 68;
}

document.getElementById("startButton").addEventListener("click", () => {
  ui.menu.classList.add("hidden");
  playing = true;
  try {
    canvas.requestPointerLock();
  } catch (_) {
    // The game remains playable if the browser disallows pointer lock.
  }
});

document.getElementById("restartButton").addEventListener("click", () => {
  ui.gameOver.classList.add("hidden");
  resetGame();
  playing = true;
  try {
    canvas.requestPointerLock();
  } catch (_) {
    // The game remains playable if the browser disallows pointer lock.
  }
});

document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === canvas) {
    playing = true;
  } else if (playing && !ui.gameOver.classList.contains("hidden") === false) {
    playing = false;
  }
});

document.addEventListener("mousemove", (event) => {
  if (!playing || document.pointerLockElement !== canvas) return;
  yaw -= event.movementX * .0021;
  pitch -= event.movementY * .0021;
  pitch = Math.max(-1.35, Math.min(1.35, pitch));
});

document.addEventListener("keydown", (event) => {
  const code = {
    ArrowUp: "KeyW",
    ArrowDown: "KeyS",
    ArrowLeft: "KeyA",
    ArrowRight: "KeyD"
  }[event.code] || event.code;
  keys[code] = true;
});
document.addEventListener("keyup", (event) => {
  const code = {
    ArrowUp: "KeyW",
    ArrowDown: "KeyS",
    ArrowLeft: "KeyA",
    ArrowRight: "KeyD"
  }[event.code] || event.code;
  keys[code] = false;
});

document.querySelectorAll("[data-key]").forEach((button) => {
  const code = button.dataset.key;
  const press = (event) => {
    event.preventDefault();
    keys[code] = true;
  };
  const release = (event) => {
    event.preventDefault();
    keys[code] = false;
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
});

function updatePlayer(dt) {
  if (!playing) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  if (move.lengthSq()) {
    move.normalize();
    const speed = keys.ShiftLeft || keys.ShiftRight ? 7.5 : 4.5;
    const nextX = camera.position.x + move.x * speed * dt;
    const nextZ = camera.position.z + move.z * speed * dt;
    if (!blocked(nextX, camera.position.z)) camera.position.x = nextX;
    if (!blocked(camera.position.x, nextZ)) camera.position.z = nextZ;
  }

  if (mapCollisionMeshes.length) {
    groundRaycaster.set(
      new THREE.Vector3(camera.position.x, 100, camera.position.z),
      groundDirection
    );
    groundRaycaster.far = 200;
    const groundHits = groundRaycaster.intersectObjects(mapCollisionMeshes, false);
    if (groundHits.length) {
      const targetHeight = groundHits[0].point.y + playerGroundOffset;
      camera.position.y += (targetHeight - camera.position.y) * Math.min(1, dt * 12);
    }
  }

  camera.rotation.order = "YXZ";
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

function gameOver() {
  playing = false;
  document.exitPointerLock();
  ui.gameOver.classList.remove("hidden");
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  updatePlayer(dt);
  renderer.render(scene, camera);
}

resetGame();
playing = false;
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
