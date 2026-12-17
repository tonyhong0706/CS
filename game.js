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
scene.background = new THREE.Color(0x91bcc2);
scene.fog = new THREE.FogExp2(0x91b0a8, .006);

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
let ammo = 30;
let reserveAmmo = 90;
let reloading = false;
let shootCooldown = 0;
let muzzleVisible = 0;
let recoilKick = 0;
let impactTimer = 0;

const ui = {
  menu: document.getElementById("menu"),
  ammo: document.getElementById("ammo"),
  reserve: document.getElementById("reserve"),
  reload: document.getElementById("reloadPrompt"),
  impact: document.getElementById("impactMarker")
};

scene.add(new THREE.HemisphereLight(0xe5fff6, 0x4f6a45, 2.35));
const sun = new THREE.DirectionalLight(0xffedcc, 2.5);
sun.position.set(-18, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

const weapon = new THREE.Group();
const gunMetal = new THREE.MeshStandardMaterial({ color: 0x263238, metalness: .75, roughness: .32 });
const gunPolymer = new THREE.MeshStandardMaterial({ color: 0x11191c, metalness: .18, roughness: .68 });
const gunAccent = new THREE.MeshStandardMaterial({ color: 0xb5a48f, metalness: .42, roughness: .48 });

function gunPart(geometry, material, x, y, z, rotationX = 0) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  part.rotation.x = rotationX;
  weapon.add(part);
  return part;
}

gunPart(new THREE.BoxGeometry(.22, .18, .52), gunMetal, .32, -.24, -.38);
gunPart(new THREE.CylinderGeometry(.045, .055, .58, 12), gunMetal, .32, -.21, -.82, Math.PI / 2);
gunPart(new THREE.CylinderGeometry(.068, .068, .08, 12), gunAccent, .32, -.21, -1.12, Math.PI / 2);
gunPart(new THREE.BoxGeometry(.15, .31, .22), gunPolymer, .32, -.46, -.32, -.16);
gunPart(new THREE.BoxGeometry(.13, .34, .22), gunMetal, .32, -.51, -.49, -.10);
gunPart(new THREE.BoxGeometry(.23, .11, .39), gunPolymer, .32, -.20, .02);

const muzzleFlash = new THREE.Mesh(
  new THREE.ConeGeometry(.11, .32, 8),
  new THREE.MeshBasicMaterial({ color: 0xffc36a })
);
muzzleFlash.rotation.x = Math.PI / 2;
muzzleFlash.position.set(.32, -.21, -1.27);
muzzleFlash.visible = false;
weapon.add(muzzleFlash);
weapon.scale.setScalar(.58);
weapon.position.set(.03, -.10, -.56);
camera.add(weapon);
scene.add(camera);

const mapRoot = new THREE.Group();
scene.add(mapRoot);
const animatedTowerTurrets = [];
const towerBeacons = [];
let ambientParticles = null;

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
    const towerRoots = new Set();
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
        if (child.name.includes("PVP_M_PGD19Tower")) {
          let towerRoot = child;
          let parent = child.parent;
          while (parent && parent !== map) {
            if (parent.name && parent.name.includes("PVP_M_PGD19Tower")) {
              towerRoot = parent;
            }
            parent = parent.parent;
          }
          towerRoots.add(towerRoot);
        }
        child.castShadow = true;
        child.receiveShadow = true;
        mapCollisionMeshes.push(child);
      }
    });

    for (const towerRoot of towerRoots) {
      const bounds = new THREE.Box3().setFromObject(towerRoot);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const isBlue = towerRoot.name.includes("Blue");
      const beaconColor = isBlue ? 0x58dfff : 0xff6666;
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(.12, .55, 8, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: beaconColor,
          transparent: true,
          opacity: .12,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      );
      beacon.position.set(center.x, center.y + size.y * .95, center.z);
      mapRoot.add(beacon);
      towerBeacons.push({ beacon, baseHeight: beacon.position.y, phase: Math.random() * Math.PI * 2 });

      const turretPivot = new THREE.Group();
      turretPivot.position.set(center.x, bounds.min.y + size.y * .72, center.z);
      mapRoot.add(turretPivot);

      const topThreshold = bounds.min.y + size.y * .64;
      const turretParts = [];
      towerRoot.traverse((child) => {
        if (!child.isMesh) return;
        const partBounds = new THREE.Box3().setFromObject(child);
        if (partBounds.getCenter(new THREE.Vector3()).y >= topThreshold) {
          turretParts.push(child);
        }
      });
      for (const part of turretParts) {
        turretPivot.attach(part);
      }
      if (turretParts.length) animatedTowerTurrets.push(turretPivot);
    }

    const particleCount = 260;
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3] = (Math.random() - .5) * 120;
      particlePositions[i * 3 + 1] = .8 + Math.random() * 5;
      particlePositions[i * 3 + 2] = (Math.random() - .5) * 120;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: 0xbaf8cf,
      size: .12,
      transparent: true,
      opacity: .65,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    ambientParticles = new THREE.Points(particleGeometry, particleMaterial);
    mapRoot.add(ambientParticles);
  },
  undefined,
  (error) => console.error("無法載入 5v5 地圖:", error)
);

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
  playerPosition.set(0, 0, 10);
  player.position.copy(playerPosition);
  camera.position.set(0, 1.65, 10);
  yaw = 0;
  pitch = 0;
  ammo = 30;
  reserveAmmo = 90;
  reloading = false;
  shootCooldown = 0;
  recoilKick = 0;
  updateAmmoHud();
}

function blocked(x, z) {
  return x < -68 || x > 68 || z < -68 || z > 68;
}

function updateAmmoHud() {
  ui.ammo.textContent = ammo;
  ui.reserve.textContent = reserveAmmo;
  ui.reload.style.display = reloading ? "block" : "none";
}

function reload() {
  if (!playing || reloading || ammo === 30 || reserveAmmo <= 0) return;
  reloading = true;
  updateAmmoHud();
  setTimeout(() => {
    const needed = 30 - ammo;
    const loaded = Math.min(needed, reserveAmmo);
    ammo += loaded;
    reserveAmmo -= loaded;
    reloading = false;
    updateAmmoHud();
  }, 2200);
}

function shoot() {
  if (!playing || reloading || shootCooldown > 0) return;
  if (ammo <= 0) {
    reload();
    return;
  }

  ammo--;
  shootCooldown = .09;
  muzzleVisible = .055;
  recoilKick = Math.min(.18, recoilKick + .055);
  pitch = Math.max(-1.35, pitch + recoilKick * .035);
  updateAmmoHud();

  const raycaster = new THREE.Raycaster();
  const spread = .0015 * (4 + recoilKick * 10);
  raycaster.setFromCamera(
    new THREE.Vector2((Math.random() - .5) * spread, (Math.random() - .5) * spread),
    camera
  );
  const intersections = raycaster.intersectObjects(mapCollisionMeshes, false);
  if (intersections.length) {
    const impact = intersections[0];
    impactTimer = .10;
    ui.impact.style.opacity = "1";
    ui.impact.style.transform = "translate(-50%, -50%) rotate(45deg) scale(1)";
  }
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

document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === canvas) {
    playing = true;
  } else if (playing) {
    playing = false;
  }
});

document.addEventListener("mousemove", (event) => {
  if (!playing || document.pointerLockElement !== canvas) return;
  yaw -= event.movementX * .0021;
  pitch -= event.movementY * .0021;
  pitch = Math.max(-1.35, Math.min(1.35, pitch));
});

document.addEventListener("mousedown", (event) => {
  if (event.button === 0) shoot();
});

document.addEventListener("keydown", (event) => {
  const code = {
    ArrowUp: "KeyW",
    ArrowDown: "KeyS",
    ArrowLeft: "KeyA",
    ArrowRight: "KeyD"
  }[event.code] || event.code;
  keys[code] = true;
  if (event.code === "KeyR") reload();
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
    const sprinting = keys.ShiftLeft || keys.ShiftRight;
    const crouching = keys.ControlLeft || keys.ControlRight;
    const speed = sprinting ? 7.5 : crouching ? 2.5 : 4.5;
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
      const crouching = keys.ControlLeft || keys.ControlRight;
      const targetHeight = groundHits[0].point.y + (crouching ? 1.05 : playerGroundOffset);
      camera.position.y += (targetHeight - camera.position.y) * Math.min(1, dt * 12);
    }
  }

  camera.rotation.order = "YXZ";
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  const elapsed = performance.now() * .001;

  shootCooldown = Math.max(0, shootCooldown - dt);
  muzzleVisible = Math.max(0, muzzleVisible - dt);
  recoilKick = Math.max(0, recoilKick - dt * .38);
  muzzleFlash.visible = muzzleVisible > 0;
  weapon.position.y = -.10 - recoilKick * .12 + Math.sin(elapsed * 1.8) * .003;
  weapon.position.z = -.56 + recoilKick * .12;

  if (impactTimer > 0) {
    impactTimer -= dt;
    if (impactTimer <= 0) {
      ui.impact.style.opacity = "0";
      ui.impact.style.transform = "translate(-50%, -50%) rotate(45deg) scale(.4)";
    }
  }

  for (let i = 0; i < animatedTowerTurrets.length; i++) {
    animatedTowerTurrets[i].rotation.y += dt * (.35 + i * .04);
  }

  for (const towerBeacon of towerBeacons) {
    const pulse = .85 + Math.sin(elapsed * 1.8 + towerBeacon.phase) * .15;
    towerBeacon.beacon.scale.x = pulse;
    towerBeacon.beacon.scale.z = pulse;
    towerBeacon.beacon.material.opacity = .09 + (pulse - .7) * .05;
  }

  if (ambientParticles) {
    ambientParticles.rotation.y += dt * .025;
    const positions = ambientParticles.geometry.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] += Math.sin(elapsed * .7 + positions[i + 2]) * dt * .018;
      positions[i + 1] += Math.sin(elapsed * .9 + positions[i]) * dt * .012;
    }
    ambientParticles.geometry.attributes.position.needsUpdate = true;
  }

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
