import * as THREE from 'three';

interface PigeonWalker {
  group: THREE.Group;
  head: THREE.Group;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
}

interface PigeonPercher {
  group: THREE.Group;
  head: THREE.Group;
  baseYaw: number;
  phase: number;
}

interface ParakeetFlyer {
  group: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  centerX: number;
  centerZ: number;
  baseY: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
}

interface ParakeetPercher {
  group: THREE.Group;
  head: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  baseYaw: number;
  phase: number;
}

export interface MuseumBirdsController {
  update: (elapsed: number, inBlackRoom: boolean) => void;
}

export function createMuseumBirds(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
): MuseumBirdsController {
  const birdsGroup = new THREE.Group();
  scene.add(birdsGroup);

  // --- Shared Pigeon Geometries & Materials (Brown Pigeons / Palomas Cafés) ---
  const pigeonBodyMat = new THREE.MeshStandardMaterial({
    color: '#7A523B',
    roughness: 0.72,
    metalness: 0.04,
  });
  const pigeonWingMat = new THREE.MeshStandardMaterial({
    color: '#4B3122',
    roughness: 0.78,
    metalness: 0.04,
  });
  const pigeonNeckMat = new THREE.MeshStandardMaterial({
    color: '#5F4A44',
    roughness: 0.52,
    metalness: 0.14,
  });
  const pigeonTailMat = new THREE.MeshStandardMaterial({
    color: '#3A261C',
    roughness: 0.82,
  });
  const darkBeakMat = new THREE.MeshStandardMaterial({
    color: '#231D19',
    roughness: 0.45,
  });
  const legRoseMat = new THREE.MeshStandardMaterial({
    color: '#A86B63',
    roughness: 0.65,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#0E0D0C' });

  // --- Shared Parakeet Geometries & Materials (Green Parakeets / Periquitos Verdes) ---
  const parakeetBodyMat = new THREE.MeshStandardMaterial({
    color: '#32A348',
    roughness: 0.58,
    metalness: 0.04,
  });
  const parakeetHeadMat = new THREE.MeshStandardMaterial({
    color: '#E9D446',
    roughness: 0.55,
    metalness: 0.03,
  });
  const parakeetWingMat = new THREE.MeshStandardMaterial({
    color: '#227533',
    roughness: 0.62,
    metalness: 0.05,
  });
  const parakeetTailMat = new THREE.MeshStandardMaterial({
    color: '#1C6345',
    roughness: 0.64,
  });

  const bodyGeo = new THREE.SphereGeometry(0.11, 12, 10);
  const headGeo = new THREE.SphereGeometry(0.062, 10, 8);
  const collarGeo = new THREE.CylinderGeometry(0.056, 0.072, 0.055, 10);
  const beakGeo = new THREE.ConeGeometry(0.018, 0.055, 6);
  const eyeGeo = new THREE.SphereGeometry(0.011, 6, 6);
  const pigeonWingGeo = new THREE.BoxGeometry(0.035, 0.11, 0.24);
  const pigeonTailGeo = new THREE.BoxGeometry(0.11, 0.025, 0.15);
  const legGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6);

  const budgieBodyGeo = new THREE.SphereGeometry(0.075, 10, 8);
  const budgieHeadGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const budgieWingGeo = new THREE.BoxGeometry(0.18, 0.016, 0.075);
  const budgieTailGeo = new THREE.ConeGeometry(0.026, 0.22, 6);

  disposables.push(
    pigeonBodyMat,
    pigeonWingMat,
    pigeonNeckMat,
    pigeonTailMat,
    darkBeakMat,
    legRoseMat,
    eyeMat,
    parakeetBodyMat,
    parakeetHeadMat,
    parakeetWingMat,
    parakeetTailMat,
    bodyGeo,
    headGeo,
    collarGeo,
    beakGeo,
    eyeGeo,
    pigeonWingGeo,
    pigeonTailGeo,
    legGeo,
    budgieBodyGeo,
    budgieHeadGeo,
    budgieWingGeo,
    budgieTailGeo,
  );

  function buildPigeonMesh(): { group: THREE.Group; head: THREE.Group } {
    const group = new THREE.Group();

    const torso = new THREE.Mesh(bodyGeo, pigeonBodyMat);
    torso.scale.set(0.86, 0.78, 1.38);
    torso.position.set(0, 0.13, 0);
    torso.castShadow = !isSoftwareGl;
    group.add(torso);

    const collar = new THREE.Mesh(collarGeo, pigeonNeckMat);
    collar.position.set(0, 0.2, 0.1);
    collar.rotation.x = 0.35;
    group.add(collar);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.24, 0.13);

    const head = new THREE.Mesh(headGeo, pigeonBodyMat);
    headGroup.add(head);

    const beak = new THREE.Mesh(beakGeo, darkBeakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.008, 0.068);
    headGroup.add(beak);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.042, 0.015, 0.032);
      headGroup.add(eye);
    }
    group.add(headGroup);

    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(pigeonWingGeo, pigeonWingMat);
      wing.position.set(sx * 0.09, 0.145, -0.02);
      wing.rotation.z = sx * -0.14;
      wing.rotation.x = -0.12;
      group.add(wing);

      const leg = new THREE.Mesh(legGeo, legRoseMat);
      leg.position.set(sx * 0.042, 0.04, 0.0);
      group.add(leg);
    }

    const tail = new THREE.Mesh(pigeonTailGeo, pigeonTailMat);
    tail.position.set(0, 0.1, -0.18);
    tail.rotation.x = -0.22;
    group.add(tail);

    birdsGroup.add(group);
    return { group, head: headGroup };
  }

  function buildParakeetMesh(): {
    group: THREE.Group;
    head: THREE.Group;
    leftWing: THREE.Group;
    rightWing: THREE.Group;
  } {
    const group = new THREE.Group();

    const torso = new THREE.Mesh(budgieBodyGeo, parakeetBodyMat);
    torso.scale.set(0.78, 0.8, 1.45);
    torso.position.set(0, 0.09, 0);
    torso.castShadow = !isSoftwareGl;
    group.add(torso);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.155, 0.095);

    const head = new THREE.Mesh(budgieHeadGeo, parakeetHeadMat);
    headGroup.add(head);

    const beak = new THREE.Mesh(beakGeo, darkBeakMat);
    beak.scale.set(0.72, 0.65, 0.72);
    beak.rotation.x = Math.PI / 1.75;
    beak.position.set(0, -0.012, 0.045);
    headGroup.add(beak);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.scale.setScalar(0.85);
      eye.position.set(sx * 0.035, 0.012, 0.025);
      headGroup.add(eye);
    }
    group.add(headGroup);

    const leftWing = new THREE.Group();
    leftWing.position.set(0.055, 0.11, 0.01);
    const lwMesh = new THREE.Mesh(budgieWingGeo, parakeetWingMat);
    lwMesh.position.set(0.09, 0, -0.01);
    leftWing.add(lwMesh);
    group.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.position.set(-0.055, 0.11, 0.01);
    const rwMesh = new THREE.Mesh(budgieWingGeo, parakeetWingMat);
    rwMesh.position.set(-0.09, 0, -0.01);
    rightWing.add(rwMesh);
    group.add(rightWing);

    const tail = new THREE.Mesh(budgieTailGeo, parakeetTailMat);
    tail.rotation.x = -Math.PI / 2 - 0.15;
    tail.position.set(0, 0.06, -0.18);
    group.add(tail);

    birdsGroup.add(group);
    return { group, head: headGroup, leftWing, rightWing };
  }

  // --- Populate 8 Brown Pigeons (4 floor walkers + 4 perched) ---
  const walkingPigeons: PigeonWalker[] = [];
  const walkerConfigs = [
    { cx: 1.6, cz: 8.6, rx: 1.4, rz: 1.1, speed: 0.48, phase: 0.2 },
    { cx: -5.4, cz: 3.8, rx: 1.2, rz: 1.8, speed: 0.42, phase: 1.9 },
    { cx: 1.8, cz: -14.8, rx: 1.9, rz: 1.4, speed: 0.5, phase: 3.4 },
    { cx: -5.2, cz: -7.5, rx: 1.1, rz: 1.6, speed: 0.44, phase: 5.1 },
  ];
  for (const cfg of walkerConfigs) {
    const built = buildPigeonMesh();
    built.group.position.set(cfg.cx, 0, cfg.cz);
    walkingPigeons.push({
      group: built.group,
      head: built.head,
      centerX: cfg.cx,
      centerZ: cfg.cz,
      radiusX: cfg.rx,
      radiusZ: cfg.rz,
      speed: cfg.speed,
      phase: cfg.phase,
    });
  }

  const perchedPigeons: PigeonPercher[] = [];
  const perchedPigeonSpots: Array<[number, number, number, number]> = [
    [-2.2, 4.24, 3.6, 0.9], // Partition A top
    [1.3, 4.24, -8.4, 0.2], // Partition B top
    [8.66, 1.19, 8.2, -1.6], // East sunset window sill
    [8.66, 1.19, -5.8, -1.3], // East sunset window sill 2
  ];
  perchedPigeonSpots.forEach(([x, y, z, yaw], i) => {
    const built = buildPigeonMesh();
    built.group.position.set(x, y, z);
    built.group.rotation.y = yaw;
    perchedPigeons.push({
      group: built.group,
      head: built.head,
      baseYaw: yaw,
      phase: i * 1.7,
    });
  });

  // --- Populate 8 Green Parakeets (4 gliding/flying high + 4 perched) ---
  const flyingParakeets: ParakeetFlyer[] = [];
  const flyerConfigs = [
    { cx: 0.5, cz: 2.5, y: 4.15, rx: 4.2, rz: 6.0, speed: 0.55, phase: 0.0 },
    { cx: 2.4, cz: -12.5, y: 3.75, rx: 3.8, rz: 5.2, speed: 0.62, phase: 2.1 },
    { cx: -4.2, cz: -3.5, y: 4.45, rx: 2.2, rz: 7.4, speed: 0.52, phase: 4.2 },
    { cx: 1.0, cz: -4.0, y: 3.55, rx: 5.0, rz: 8.5, speed: 0.46, phase: 1.1 },
  ];
  for (const cfg of flyerConfigs) {
    const built = buildParakeetMesh();
    built.group.position.set(cfg.cx, cfg.y, cfg.cz);
    flyingParakeets.push({
      group: built.group,
      leftWing: built.leftWing,
      rightWing: built.rightWing,
      centerX: cfg.cx,
      centerZ: cfg.cz,
      baseY: cfg.y,
      radiusX: cfg.rx,
      radiusZ: cfg.rz,
      speed: cfg.speed,
      phase: cfg.phase,
    });
  }

  const perchedParakeets: ParakeetPercher[] = [];
  const perchedParakeetSpots: Array<[number, number, number, number]> = [
    [-2.2, 4.24, 0.7, 1.3], // Partition A top
    [4.2, 4.24, -8.4, -0.4], // Partition B top
    [-0.4, 5.75, 4.8, 0.6], // Ceiling track rail
    [8.66, 1.19, 1.2, -1.7], // East sunset window sill
  ];
  perchedParakeetSpots.forEach(([x, y, z, yaw], i) => {
    const built = buildParakeetMesh();
    built.group.position.set(x, y, z);
    built.group.rotation.y = yaw;
    built.leftWing.rotation.z = -1.15;
    built.rightWing.rotation.z = 1.15;
    perchedParakeets.push({
      group: built.group,
      head: built.head,
      leftWing: built.leftWing,
      rightWing: built.rightWing,
      baseYaw: yaw,
      phase: i * 1.9,
    });
  });

  return {
    update(elapsed: number, inBlackRoom: boolean) {
      birdsGroup.visible = !inBlackRoom;
      if (inBlackRoom) return;

      // Walking brown pigeons with rhythmic head-bob
      for (const p of walkingPigeons) {
        const t = elapsed * p.speed + p.phase;
        const x = p.centerX + Math.cos(t) * p.radiusX;
        const z = p.centerZ + Math.sin(t * 0.85) * p.radiusZ;
        const dx = -Math.sin(t) * p.radiusX * p.speed;
        const dz = Math.cos(t * 0.85) * p.radiusZ * p.speed * 0.85;
        p.group.position.set(x, 0, z);
        p.group.rotation.y = Math.atan2(dx, dz);
        p.head.position.z = 0.13 + Math.sin(elapsed * 7.5 + p.phase) * 0.018;
      }

      // Perched brown pigeons gentle head turns
      for (const p of perchedPigeons) {
        p.head.rotation.y = Math.sin(elapsed * 1.4 + p.phase) * 0.45;
      }

      // Flying green parakeets soaring with wing flaps
      for (const b of flyingParakeets) {
        const t = elapsed * b.speed + b.phase;
        const x = b.centerX + Math.cos(t) * b.radiusX;
        const z = b.centerZ + Math.sin(t) * b.radiusZ;
        const y = b.baseY + Math.sin(t * 2.2) * 0.24;
        const dx = -Math.sin(t) * b.radiusX;
        const dz = Math.cos(t) * b.radiusZ;
        b.group.position.set(x, y, z);
        b.group.rotation.y = Math.atan2(dx, dz);
        b.group.rotation.z = -0.18;
        const flap = Math.sin(elapsed * 12.5 + b.phase) * 0.72;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      }

      // Perched green parakeets subtle idle flutter
      for (const b of perchedParakeets) {
        b.head.rotation.y = Math.sin(elapsed * 2.1 + b.phase) * 0.55;
        const flutter = Math.max(0, Math.sin(elapsed * 3.0 + b.phase) - 0.85) * 1.2;
        b.leftWing.rotation.z = -1.15 + flutter;
        b.rightWing.rotation.z = 1.15 - flutter;
      }
    },
  };
}
