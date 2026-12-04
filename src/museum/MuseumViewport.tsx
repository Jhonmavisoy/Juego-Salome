import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BENCH_OBSTACLES,
  PARTITION_OBSTACLES,
  SHELF_ANCHORS,
  clampPlayerPosition,
  isInsideBlackRoom,
} from '../lib/museumLogic';
import type { CinemaConfig, MuseumComment, ShelfExhibit } from '../lib/museumTypes';
import salonArtBotanicalUrl from '../assets/images/exhibit_botanical_glass_1796349816213.jpg';
import salonArtBrutalistUrl from '../assets/images/exhibit_brutalist_light_1796349816397.jpg';
import salonArtDesertUrl from '../assets/images/exhibit_desert_dunes_1796349816700.jpg';
import salonArtNordicUrl from '../assets/images/exhibit_nordic_coast_1796349815549.jpg';
import { createMuseumBirds } from './museumBirds';
import {
  createCinemaStandbyTexture,
  createContactShadowTexture,
  createContainedExhibitTexture,
  createEmptyShelfTexture,
  createExhibitionHeaderTexture,
  createHerringboneParquetTexture,
  createLeatherTuftTexture,
  createPaintedWallTexture,
  createPlaqueTexture,
  createSunsetWindowTexture,
  createVideoPosterTexture,
  createWalnutWoodTexture,
} from './proceduralTextures';

export interface MuseumViewportHandle {
  teleportTo: (x: number, z: number, yaw?: number) => void;
  setCinemaPlaying: (playing: boolean) => void;
  setJoystickVector: (vx: number, vy: number) => void;
  getPlayerPose: () => { x: number; z: number; yaw: number };
}

interface MuseumViewportProps {
  shelves: ShelfExhibit[];
  cinema: CinemaConfig;
  comments: MuseumComment[];
  cinemaPlaying: boolean;
  onSelectShelf: (shelf: ShelfExhibit) => void;
  onSelectComment: (comment: MuseumComment) => void;
  onEnterBlackRoomChange: (inBlackRoom: boolean) => void;
  onNearbyShelfChange: (shelf: ShelfExhibit | null) => void;
  onCinemaEnded: () => void;
  onPressCinemaPlay: () => void;
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();

const GALLERY_BG_COLOR = new THREE.Color('#14100D');
const BLACK_BG_COLOR = new THREE.Color('#000000');

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function shouldSetCrossOrigin(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    return new URL(url, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

export const MuseumViewport = forwardRef<MuseumViewportHandle, MuseumViewportProps>(
  function MuseumViewport(
    {
      shelves,
      cinema,
      comments,
      cinemaPlaying,
      onSelectShelf,
      onSelectComment,
      onEnterBlackRoomChange,
      onNearbyShelfChange,
      onCinemaEnded,
      onPressCinemaPlay,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);

    const shelvesRef = useRef(shelves);
    shelvesRef.current = shelves;

    const cinemaRef = useRef(cinema);
    cinemaRef.current = cinema;

    const commentsRef = useRef(comments);
    commentsRef.current = comments;

    const cinemaPlayingRef = useRef(cinemaPlaying);
    cinemaPlayingRef.current = cinemaPlaying;

    const callbacksRef = useRef({
      onSelectShelf,
      onSelectComment,
      onEnterBlackRoomChange,
      onNearbyShelfChange,
      onCinemaEnded,
      onPressCinemaPlay,
    });
    callbacksRef.current = {
      onSelectShelf,
      onSelectComment,
      onEnterBlackRoomChange,
      onNearbyShelfChange,
      onCinemaEnded,
      onPressCinemaPlay,
    };

    // Start in south gallery nave looking North down the architectural corridor
    const playerRef = useRef({
      x: 0.45,
      y: 1.65,
      z: 11.8,
      yaw: 0.04,
      pitch: 0,
      joystickX: 0,
      joystickY: 0,
      inBlackRoom: false,
      nearbySlot: -1,
    });

    const sceneRefs = useRef<{
      syncShelves?: (nextShelves: ShelfExhibit[]) => void;
      syncCinema?: (nextCinema: CinemaConfig, playing: boolean) => void;
      syncComments?: (nextComments: MuseumComment[]) => void;
      cinemaVideoEl?: HTMLVideoElement;
    }>({});

    useImperativeHandle(ref, () => ({
      teleportTo(x: number, z: number, yaw = 0) {
        const clamped = clampPlayerPosition(x, z);
        playerRef.current.x = clamped.x;
        playerRef.current.z = clamped.z;
        playerRef.current.yaw = yaw;
        playerRef.current.pitch = 0;
      },
      setCinemaPlaying(playing: boolean) {
        sceneRefs.current.syncCinema?.(cinemaRef.current, playing);
      },
      setJoystickVector(vx: number, vy: number) {
        playerRef.current.joystickX = vx;
        playerRef.current.joystickY = vy;
      },
      getPlayerPose() {
        return {
          x: Number(playerRef.current.x.toFixed(2)),
          z: Number(playerRef.current.z.toFixed(2)),
          yaw: Number(playerRef.current.yaw.toFixed(2)),
        };
      },
    }));

    // Mount Three.js scene ONCE
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebGL();

      const scene = new THREE.Scene();
      scene.background = GALLERY_BG_COLOR.clone();
      scene.fog = new THREE.FogExp2('#14100D', 0.011);

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const initialAspect = width / Math.max(1, height);
      const camera = new THREE.PerspectiveCamera(
        initialAspect < 0.85 ? 78 : 65,
        initialAspect,
        0.1,
        100,
      );
      camera.rotation.order = 'YXZ';
      camera.position.set(
        playerRef.current.x,
        playerRef.current.y,
        playerRef.current.z,
      );
      camera.rotation.set(playerRef.current.pitch, playerRef.current.yaw, 0, 'YXZ');

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.94;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTexture;
      pmremGenerator.dispose();

      const disposables: Array<{ dispose: () => void }> = [envTexture];

      // --- Lighting Rig (Moody Warm Sunset + Gallery Track Spots; drops to 0 in Black Room) ---
      const HEMI_GALLERY_INTENSITY = 0.36;
      const KEY_GALLERY_INTENSITY = 0.95;
      const POINT_GALLERY_INTENSITY = 5.8;

      const hemiLight = new THREE.HemisphereLight('#788AA8', '#26180F', HEMI_GALLERY_INTENSITY);
      hemiLight.position.set(0, 10, 0);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#FFB870', KEY_GALLERY_INTENSITY);
      keyLight.position.set(12, 8, 2);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.near = 1;
        keyLight.shadow.camera.far = 42;
        keyLight.shadow.camera.left = -14;
        keyLight.shadow.camera.right = 14;
        keyLight.shadow.camera.top = 18;
        keyLight.shadow.camera.bottom = -18;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.02;
      }
      scene.add(keyLight);

      const galleryPointLights: THREE.PointLight[] = [];
      const lightCoords: Array<[number, number, number]> = [
        [-4.8, 5.1, 7.5],
        [-3.6, 5.1, -2.5],
        [2.6, 5.1, -6.2],
        [0.0, 5.1, -18.5],
      ];
      for (const [lx, ly, lz] of lightCoords) {
        const pl = new THREE.PointLight('#FFC98A', POINT_GALLERY_INTENSITY, 18, 1.45);
        pl.position.set(lx, ly, lz);
        scene.add(pl);
        galleryPointLights.push(pl);
      }

      const applyBlackoutMode = (darkRoom: boolean) => {
        if (darkRoom) {
          scene.background = BLACK_BG_COLOR;
          if (scene.fog) scene.fog.color.copy(BLACK_BG_COLOR);
          scene.environment = null;
          hemiLight.intensity = 0;
          keyLight.intensity = 0;
          for (const pl of galleryPointLights) {
            pl.intensity = 0;
          }
        } else {
          scene.background = GALLERY_BG_COLOR;
          if (scene.fog) scene.fog.color.copy(GALLERY_BG_COLOR);
          scene.environment = envTexture;
          hemiLight.intensity = HEMI_GALLERY_INTENSITY;
          keyLight.intensity = KEY_GALLERY_INTENSITY;
          for (const pl of galleryPointLights) {
            pl.intensity = POINT_GALLERY_INTENSITY;
          }
        }
      };

      // --- Materials & Reference-Matched Textures ---
      const floorTex = createHerringboneParquetTexture(maxAnisotropy);
      const slateBlueTex = createPaintedWallTexture('#1D2B38', maxAnisotropy, 5, 2);
      const sagePartitionTex = createPaintedWallTexture('#293830', maxAnisotropy, 3, 2);
      const eastWallTex = createPaintedWallTexture('#1E2825', maxAnisotropy, 5, 2);
      const walnutTex = createWalnutWoodTexture(maxAnisotropy);
      const leatherTex = createLeatherTuftTexture(maxAnisotropy);
      const sunsetWindowTex = createSunsetWindowTexture();
      const shadowDiscTex = createContactShadowTexture();

      disposables.push(
        floorTex.map,
        floorTex.roughnessMap,
        slateBlueTex,
        sagePartitionTex,
        eastWallTex,
        walnutTex,
        leatherTex,
        sunsetWindowTex,
        shadowDiscTex,
      );

      const parquetFloorMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: floorTex.map,
        roughnessMap: floorTex.roughnessMap,
        roughness: 0.56,
        metalness: 0.02,
        envMapIntensity: 0.2,
      });
      const westSlateMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: slateBlueTex,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.12,
      });
      const sagePartitionMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: sagePartitionTex,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.12,
      });
      const eastSageMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: eastWallTex,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.12,
      });
      const stonePilasterMat = new THREE.MeshStandardMaterial({
        color: '#6A6762',
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.15,
      });
      const ceilingBeamMat = new THREE.MeshStandardMaterial({
        color: '#2A2521',
        roughness: 0.86,
        metalness: 0.04,
      });
      const ceilingCofferMat = new THREE.MeshStandardMaterial({
        color: '#191614',
        roughness: 0.92,
        metalness: 0.02,
      });
      const darkBronzeMat = new THREE.MeshStandardMaterial({
        color: '#1A1715',
        roughness: 0.44,
        metalness: 0.65,
      });
      const brassMat = new THREE.MeshStandardMaterial({
        color: '#C9A462',
        roughness: 0.25,
        metalness: 0.88,
      });
      const ropeVelvetMat = new THREE.MeshStandardMaterial({
        color: '#5C3A28',
        roughness: 0.75,
        metalness: 0.08,
      });
      const walnutMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: walnutTex,
        roughness: 0.48,
        metalness: 0.06,
      });
      const tuftedLeatherMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        map: leatherTex,
        roughness: 0.38,
        metalness: 0.08,
      });
      const matPassePartout = new THREE.MeshStandardMaterial({
        color: '#F3EEE4',
        roughness: 0.92,
        metalness: 0.0,
      });
      const trackLensMat = new THREE.MeshBasicMaterial({
        color: '#FFE7BD',
      });
      const sunsetWindowMat = new THREE.MeshBasicMaterial({
        map: sunsetWindowTex,
        transparent: true,
        alphaTest: 0.2,
      });
      const planterMat = new THREE.MeshStandardMaterial({
        color: '#7D7569',
        roughness: 0.76,
        metalness: 0.04,
      });
      const soilMat = new THREE.MeshStandardMaterial({
        color: '#1F1812',
        roughness: 0.95,
      });
      const foliageDarkMat = new THREE.MeshStandardMaterial({
        color: '#233B27',
        roughness: 0.56,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      const foliageLightMat = new THREE.MeshStandardMaterial({
        color: '#345536',
        roughness: 0.5,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });

      // Pure unlit pitch-black material for Sala Negra walls, ceiling & floor (ZERO light reflection)
      const pureVoidBlackMat = new THREE.MeshBasicMaterial({
        color: '#000000',
      });

      disposables.push(
        parquetFloorMat,
        westSlateMat,
        sagePartitionMat,
        eastSageMat,
        stonePilasterMat,
        ceilingBeamMat,
        ceilingCofferMat,
        darkBronzeMat,
        brassMat,
        ropeVelvetMat,
        walnutMat,
        tuftedLeatherMat,
        matPassePartout,
        trackLensMat,
        sunsetWindowMat,
        planterMat,
        soilMat,
        foliageDarkMat,
        foliageLightMat,
        pureVoidBlackMat,
      );

      const addStaticBox = (
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.Material,
        cast = false,
        receive = true,
      ) => {
        const geo = new THREE.BoxGeometry(w, h, d);
        disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = !isSoftwareGl && cast;
        mesh.receiveShadow = !isSoftwareGl && receive;
        scene.add(mesh);
        return mesh;
      };

      // --- 1. Main Gallery Architecture ---
      // Dark Walnut Herringbone Parquet Floor (x in [-9.2, 9.2], z in [-24.0, 14.6])
      addStaticBox(18.4, 0.2, 38.6, 0, -0.1, -4.7, parquetFloorMat, false, true);

      // Coffered Architectural Ceiling (y = 6.2m)
      addStaticBox(18.4, 0.24, 38.6, 0, 6.32, -4.7, ceilingCofferMat, false, false);
      // Longitudinal ceiling beams
      for (const bx of [-8.6, -2.9, 2.9, 8.6]) {
        addStaticBox(0.38, 0.36, 38.4, bx, 6.02, -4.7, ceilingBeamMat, false, false);
      }
      // Transverse coffer cross-beams
      for (let bz = 13.0; bz >= -23.0; bz -= 6.0) {
        addStaticBox(18.0, 0.34, 0.36, 0, 6.03, bz, ceilingBeamMat, false, false);
      }

      // Black Suspended Track Rails & Track Spotlights
      const trackCanGeo = new THREE.CylinderGeometry(0.065, 0.085, 0.26, 12);
      const trackLensGeo = new THREE.CircleGeometry(0.068, 12);
      disposables.push(trackCanGeo, trackLensGeo);

      for (const tx of [-6.8, -0.4, 6.8]) {
        addStaticBox(0.06, 0.06, 35.0, tx, 5.72, -5.0, darkBronzeMat, false, false);
        for (let tz = 10.0; tz >= -21.0; tz -= 4.5) {
          const can = new THREE.Mesh(trackCanGeo, darkBronzeMat);
          can.position.set(tx, 5.56, tz);
          can.rotation.z = tx < 0 ? 0.55 : -0.55;
          scene.add(can);

          const lens = new THREE.Mesh(trackLensGeo, trackLensMat);
          lens.position.set(tx + (tx < 0 ? -0.06 : 0.06), 5.45, tz);
          lens.rotation.x = Math.PI / 2;
          scene.add(lens);
        }
      }

      // West Slate-Blue Wall (x = -9.0, inner face at -8.80)
      addStaticBox(0.4, 6.2, 38.6, -9.0, 3.1, -4.7, westSlateMat);
      addStaticBox(0.08, 0.24, 38.4, -8.78, 0.12, -4.7, darkBronzeMat); // baseboard
      addStaticBox(0.08, 0.09, 38.4, -8.78, 4.15, -4.7, westSlateMat); // picture rail

      // Classical Gray Stone Pilasters along West Wall (between exhibits)
      for (const pz of [11.2, 4.8, -2.0, -9.0, -16.0, -23.0]) {
        addStaticBox(0.36, 5.9, 0.44, -8.64, 2.95, pz, stonePilasterMat, true, true);
        addStaticBox(0.44, 0.48, 0.54, -8.64, 0.24, pz, stonePilasterMat, false, true);
        addStaticBox(0.46, 0.28, 0.56, -8.64, 5.76, pz, stonePilasterMat, false, false);
      }

      // East Sage-Charcoal Wall (x = +9.0, inner face at +8.80) with Sunset Arched Windows
      addStaticBox(0.4, 6.2, 38.6, 9.0, 3.1, -4.7, eastSageMat);
      addStaticBox(0.14, 1.05, 38.4, 8.75, 0.525, -4.7, eastSageMat); // wainscoting lower panelling
      addStaticBox(0.18, 0.1, 38.4, 8.75, 1.08, -4.7, darkBronzeMat); // dado rail

      for (const pz of [11.5, 4.5, -2.5, -9.5, -16.5, -23.3]) {
        addStaticBox(0.36, 5.9, 0.44, 8.64, 2.95, pz, stonePilasterMat, true, true);
        addStaticBox(0.44, 0.48, 0.54, 8.64, 0.24, pz, stonePilasterMat, false, true);
        addStaticBox(0.46, 0.28, 0.56, 8.64, 5.76, pz, stonePilasterMat, false, false);
      }

      // 4 Tall Arched Sunset Windows on East Wall
      const winPlaneGeo = new THREE.PlaneGeometry(3.4, 4.55);
      disposables.push(winPlaneGeo);
      for (const wz of [8.0, 1.0, -6.0, -13.0]) {
        const winMesh = new THREE.Mesh(winPlaneGeo, sunsetWindowMat);
        winMesh.position.set(8.76, 3.42, wz);
        winMesh.rotation.y = -Math.PI / 2;
        scene.add(winMesh);

        // Window sill ledge
        addStaticBox(0.24, 0.1, 3.55, 8.7, 1.14, wz, stonePilasterMat);
      }

      // South Entrance Wall (behind spawn at z = 14.4)
      addStaticBox(18.4, 6.2, 0.4, 0, 3.1, 14.4, westSlateMat);
      addStaticBox(18.0, 0.22, 0.08, 0, 0.11, 14.18, darkBronzeMat);

      // North Dividing Wall at z = -23.8 (Portal opening x in [-1.85, 1.85], height 3.95m)
      addStaticBox(7.35, 6.2, 0.5, -5.525, 3.1, -23.8, eastSageMat, true, true);
      addStaticBox(7.35, 6.2, 0.5, 5.525, 3.1, -23.8, eastSageMat, true, true);
      addStaticBox(3.7, 2.25, 0.5, 0, 5.075, -23.8, eastSageMat, true, true);
      // Dark architectural jambs around portal
      addStaticBox(0.14, 3.95, 0.58, -1.85, 1.975, -23.8, darkBronzeMat);
      addStaticBox(0.14, 3.95, 0.58, 1.85, 1.975, -23.8, darkBronzeMat);
      addStaticBox(3.84, 0.16, 0.58, 0, 3.98, -23.8, darkBronzeMat);

      // Architectural Wall Lettering ("EXPOSICIÓN PERMANENTE") on North Wall right side
      const headerTex = createExhibitionHeaderTexture('EXPOSICIÓN PERMANENTE');
      const headerMat = new THREE.MeshBasicMaterial({
        map: headerTex,
        transparent: true,
      });
      const headerGeo = new THREE.PlaneGeometry(5.6, 0.88);
      disposables.push(headerTex, headerMat, headerGeo);
      const headerMesh = new THREE.Mesh(headerGeo, headerMat);
      headerMesh.position.set(3.2, 5.22, -23.52);
      scene.add(headerMesh);

      // Portal Lintel Sign ("SALA NEGRA")
      const portalSignTex = createPlaqueTexture('SALA NEGRA', 'Proyección Inmersiva');
      const portalSignMat = new THREE.MeshStandardMaterial({
        map: portalSignTex,
        roughness: 0.45,
        metalness: 0.25,
      });
      const portalSignGeo = new THREE.PlaneGeometry(1.7, 0.55);
      disposables.push(portalSignTex, portalSignMat, portalSignGeo);
      const portalSign = new THREE.Mesh(portalSignGeo, portalSignMat);
      portalSign.position.set(0, 4.42, -23.52);
      scene.add(portalSign);

      // --- 2. Freestanding Staggered Green Exhibition Partitions ---
      for (const part of PARTITION_OBSTACLES) {
        const w = part.halfW * 2;
        const d = part.halfD * 2;
        // Partition body
        addStaticBox(w, 4.18, d, part.x, 2.09, part.z, sagePartitionMat, true, true);
        // Dark plinth base & subtle crown cap
        addStaticBox(w + 0.04, 0.18, d + 0.04, part.x, 0.09, part.z, darkBronzeMat);
        addStaticBox(w + 0.06, 0.07, d + 0.06, part.x, 4.2, part.z, darkBronzeMat);
      }

      // --- 3. Brass Stanchions & Velvet Ropes along Partitions ---
      const stBaseGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.04, 16);
      const stPoleGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.84, 12);
      const stBallGeo = new THREE.SphereGeometry(0.045, 12, 12);
      disposables.push(stBaseGeo, stPoleGeo, stBallGeo);

      const addStanchionRun = (points: Array<[number, number]>) => {
        for (let i = 0; i < points.length; i++) {
          const [px, pz] = points[i];
          const post = new THREE.Group();
          post.position.set(px, 0, pz);

          const base = new THREE.Mesh(stBaseGeo, darkBronzeMat);
          base.position.y = 0.02;
          post.add(base);

          const pole = new THREE.Mesh(stPoleGeo, brassMat);
          pole.position.y = 0.44;
          pole.castShadow = !isSoftwareGl;
          post.add(pole);

          const ball = new THREE.Mesh(stBallGeo, brassMat);
          ball.position.y = 0.88;
          post.add(ball);

          scene.add(post);

          if (i < points.length - 1) {
            const [nx, nz] = points[i + 1];
            const midX = (px + nx) / 2;
            const midZ = (pz + nz) / 2;
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(px, 0.78, pz),
              new THREE.Vector3(midX, 0.62, midZ),
              new THREE.Vector3(nx, 0.78, nz),
            );
            const ropeGeo = new THREE.TubeGeometry(curve, 12, 0.016, 8, false);
            disposables.push(ropeGeo);
            const rope = new THREE.Mesh(ropeGeo, ropeVelvetMat);
            scene.add(rope);
          }
        }
      };

      // Stanchions neatly flanking Partition A east side, Partition B south front, and Partition C south front
      addStanchionRun([
        [-1.42, 5.2],
        [-1.42, 3.1],
        [-1.42, 1.0],
        [-1.42, -0.9],
      ]);
      addStanchionRun([
        [0.45, -7.45],
        [2.8, -7.45],
        [5.15, -7.45],
      ]);
      addStanchionRun([
        [1.55, -15.25],
        [3.8, -15.25],
        [6.05, -15.25],
      ]);

      // --- 4. Multi-Part Potted Gallery Plants (10-part Sculpted Leaf Groups) ---
      const potBodyGeo = new THREE.CylinderGeometry(0.28, 0.21, 0.68, 18);
      const potRimGeo = new THREE.TorusGeometry(0.28, 0.03, 10, 20);
      const soilGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.04, 16);
      const stemGeo = new THREE.CylinderGeometry(0.015, 0.024, 0.68, 8);
      const leafBladeGeo = new THREE.ConeGeometry(0.14, 0.54, 6);
      leafBladeGeo.scale(1.25, 1.0, 0.18);
      const plantShadowGeo = new THREE.PlaneGeometry(1.1, 1.1);
      const plantShadowMat = new THREE.MeshBasicMaterial({
        map: shadowDiscTex,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      disposables.push(
        potBodyGeo,
        potRimGeo,
        soilGeo,
        stemGeo,
        leafBladeGeo,
        plantShadowGeo,
        plantShadowMat,
      );

      const addPottedPlant = (px: number, pz: number) => {
        const plant = new THREE.Group();
        plant.position.set(px, 0, pz);

        const shadow = new THREE.Mesh(plantShadowGeo, plantShadowMat);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.012;
        plant.add(shadow);

        const pot = new THREE.Mesh(potBodyGeo, planterMat);
        pot.position.y = 0.34;
        pot.castShadow = !isSoftwareGl;
        pot.receiveShadow = !isSoftwareGl;
        plant.add(pot);

        const rim = new THREE.Mesh(potRimGeo, planterMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.67;
        plant.add(rim);

        const soil = new THREE.Mesh(soilGeo, soilMat);
        soil.position.y = 0.64;
        plant.add(soil);

        const leafAngles = [0, 0.78, 1.57, 2.35, 3.14, 3.92, 4.71, 5.5];
        for (let i = 0; i < leafAngles.length; i++) {
          const a = leafAngles[i];
          const stem = new THREE.Mesh(stemGeo, foliageDarkMat);
          stem.position.set(Math.cos(a) * 0.08, 0.92 + (i % 2) * 0.08, Math.sin(a) * 0.08);
          stem.rotation.z = Math.cos(a) * 0.24;
          stem.rotation.x = -Math.sin(a) * 0.24;
          plant.add(stem);

          const leaf = new THREE.Mesh(leafBladeGeo, i % 2 === 0 ? foliageDarkMat : foliageLightMat);
          leaf.position.set(Math.cos(a) * 0.23, 1.18 + (i % 3) * 0.11, Math.sin(a) * 0.23);
          leaf.rotation.y = -a + Math.PI / 2;
          leaf.rotation.x = 0.64 + (i % 2) * 0.22;
          leaf.castShadow = !isSoftwareGl;
          plant.add(leaf);
        }

        scene.add(plant);
      };

      addPottedPlant(-2.2, 5.88);
      addPottedPlant(-0.25, -8.4);

      // --- 5. Multi-Part Tufted Dark Leather Museum Benches ---
      const benchShadowGeo = new THREE.PlaneGeometry(2.8, 1.35);
      const benchShadowMat = new THREE.MeshBasicMaterial({
        map: shadowDiscTex,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      });
      const cushionGeo = new THREE.BoxGeometry(2.26, 0.14, 0.92);
      const crownGeo = new THREE.BoxGeometry(2.14, 0.05, 0.8);
      const apronGeo = new THREE.BoxGeometry(2.14, 0.1, 0.82);
      const legGeo = new THREE.CylinderGeometry(0.036, 0.024, 0.34, 10);
      disposables.push(benchShadowGeo, benchShadowMat, cushionGeo, crownGeo, apronGeo, legGeo);

      for (const b of BENCH_OBSTACLES) {
        const benchGroup = new THREE.Group();
        benchGroup.position.set(b.x, 0, b.z);

        const shadowPlane = new THREE.Mesh(benchShadowGeo, benchShadowMat);
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.y = 0.012;
        benchGroup.add(shadowPlane);

        const cushion = new THREE.Mesh(cushionGeo, tuftedLeatherMat);
        cushion.position.y = 0.45;
        cushion.castShadow = !isSoftwareGl;
        cushion.receiveShadow = !isSoftwareGl;
        benchGroup.add(cushion);

        const crown = new THREE.Mesh(crownGeo, tuftedLeatherMat);
        crown.position.y = 0.53;
        benchGroup.add(crown);

        const apron = new THREE.Mesh(apronGeo, walnutMat);
        apron.position.y = 0.34;
        apron.castShadow = !isSoftwareGl;
        benchGroup.add(apron);

        for (const [lx, lz] of [
          [-0.95, -0.34],
          [0.95, -0.34],
          [-0.95, 0.34],
          [0.95, 0.34],
        ]) {
          const leg = new THREE.Mesh(legGeo, darkBronzeMat);
          leg.position.set(lx, 0.17, lz);
          leg.castShadow = !isSoftwareGl;
          benchGroup.add(leg);
        }

        scene.add(benchGroup);
      }

      // --- 6. Subtle Decorative Salon Gallery Accent Frames (Non-interactive upper/outer bays) ---
      const salonOuterGeo = new THREE.BoxGeometry(1.18, 0.92, 0.06);
      const salonPasseGeo = new THREE.PlaneGeometry(1.06, 0.8);
      const salonArtGeo = new THREE.PlaneGeometry(0.84, 0.6);
      const salonArtUrls = [
        salonArtBrutalistUrl,
        salonArtNordicUrl,
        salonArtBotanicalUrl,
        salonArtDesertUrl,
      ];
      disposables.push(salonOuterGeo, salonPasseGeo, salonArtGeo);

      const texLoader = new THREE.TextureLoader();
      const addDecorativeSalonFrame = (
        x: number,
        y: number,
        z: number,
        rotY: number,
        imgIdx: number,
      ) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rotY;

        const frame = new THREE.Mesh(salonOuterGeo, darkBronzeMat);
        frame.position.z = 0.03;
        g.add(frame);

        const passe = new THREE.Mesh(salonPasseGeo, matPassePartout);
        passe.position.z = 0.062;
        g.add(passe);

        const artMat = new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.48,
        });
        disposables.push(artMat);
        const art = new THREE.Mesh(salonArtGeo, artMat);
        art.position.z = 0.065;
        g.add(art);

        texLoader.load(salonArtUrls[imgIdx % salonArtUrls.length], (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          disposables.push(tex);
          artMat.map = tex;
          artMat.needsUpdate = true;
        });

        scene.add(g);
      };

      // Decorative salon prints on South Entrance Wall & Partition C North Face (clear of Estantes 01..13)
      addDecorativeSalonFrame(-5.4, 2.75, 14.16, 0, 1);
      addDecorativeSalonFrame(-5.4, 1.65, 14.16, 0, 3);
      addDecorativeSalonFrame(5.4, 2.75, 14.16, 0, 2);
      addDecorativeSalonFrame(3.8, 2.25, -16.46, Math.PI, 0);

      // --- 7. La Sala Negra (100% Pitch Black #000000 Room — ONLY the Big Screen Visible) ---
      addStaticBox(15.2, 0.2, 13.6, 0, -0.09, -30.6, pureVoidBlackMat, false, false); // floor
      addStaticBox(15.2, 0.2, 13.6, 0, 6.2, -30.6, pureVoidBlackMat, false, false); // ceiling
      addStaticBox(0.4, 6.4, 13.6, -7.4, 3.1, -30.6, pureVoidBlackMat, false, false); // west
      addStaticBox(0.4, 6.4, 13.6, 7.4, 3.1, -30.6, pureVoidBlackMat, false, false); // east
      addStaticBox(15.2, 6.4, 0.4, 0, 3.1, -37.2, pureVoidBlackMat, false, false); // back wall

      // Giant Cinema Screen (7.6m x 4.28m) floating cleanly in complete darkness
      const cinemaScreenGeo = new THREE.PlaneGeometry(7.6, 4.28);
      const cinemaScreenMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
      disposables.push(cinemaScreenGeo, cinemaScreenMat);
      const cinemaScreenMesh = new THREE.Mesh(cinemaScreenGeo, cinemaScreenMat);
      cinemaScreenMesh.position.set(0, 2.65, -35.6);
      cinemaScreenMesh.userData.isCinemaScreen = true;
      cinemaScreenMesh.layers.enable(1);
      scene.add(cinemaScreenMesh);

      const cinemaVideoEl = document.createElement('video');
      cinemaVideoEl.playsInline = true;
      cinemaVideoEl.preload = 'metadata';
      cinemaVideoEl.muted = false;
      cinemaVideoEl.addEventListener('ended', () => {
        callbacksRef.current.onCinemaEnded();
      });
      sceneRefs.current.cinemaVideoEl = cinemaVideoEl;

      const fallbackCinemaCanvas = document.createElement('canvas');
      fallbackCinemaCanvas.width = 640;
      fallbackCinemaCanvas.height = 360;
      const fallbackCinemaCtx = fallbackCinemaCanvas.getContext('2d')!;
      const fallbackCinemaTex = new THREE.CanvasTexture(fallbackCinemaCanvas);
      fallbackCinemaTex.colorSpace = THREE.SRGBColorSpace;
      disposables.push(fallbackCinemaTex);

      let activeCinemaTex: THREE.Texture | null = null;
      let activeCinemaUrl: string | null = null;

      const drawProceduralProjection = (t: number) => {
        const ctx = fallbackCinemaCtx;
        ctx.fillStyle = '#030304';
        ctx.fillRect(0, 0, 640, 360);

        for (let i = 0; i < 6; i++) {
          const offset = t * 0.8 + i * 0.7;
          const x = 320 + Math.sin(offset) * 190;
          const y = 180 + Math.cos(offset * 0.65) * 90;
          const rad = 110 + Math.sin(offset * 1.2) * 35;
          const g = ctx.createRadialGradient(x, y, 4, x, y, rad);
          g.addColorStop(
            0,
            i % 2 === 0 ? 'rgba(217, 185, 126, 0.42)' : 'rgba(148, 178, 214, 0.28)',
          );
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 640, 360);
        }

        ctx.fillStyle = 'rgba(247, 243, 235, 0.92)';
        ctx.font = '600 28px "Cormorant Garamond", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(cinemaRef.current.title || 'Proyección Sala Negra', 320, 176);

        ctx.fillStyle = 'rgba(217, 185, 126, 0.92)';
        ctx.font = '500 13px "JetBrains Mono", monospace';
        ctx.fillText('PROYECCIÓN EN CURSO', 320, 210);

        fallbackCinemaTex.needsUpdate = true;
      };

      const syncCinema = (nextCinema: CinemaConfig, playing: boolean) => {
        if (nextCinema.videoUrl) {
          if (activeCinemaUrl !== nextCinema.videoUrl) {
            activeCinemaUrl = nextCinema.videoUrl;
            if (shouldSetCrossOrigin(nextCinema.videoUrl)) {
              cinemaVideoEl.crossOrigin = 'anonymous';
            } else {
              cinemaVideoEl.removeAttribute('crossorigin');
            }
            cinemaVideoEl.src = nextCinema.videoUrl;
            cinemaVideoEl.load();
            if (activeCinemaTex) activeCinemaTex.dispose();
            const vidTex = new THREE.VideoTexture(cinemaVideoEl);
            vidTex.colorSpace = THREE.SRGBColorSpace;
            vidTex.minFilter = THREE.LinearFilter;
            vidTex.magFilter = THREE.LinearFilter;
            activeCinemaTex = vidTex;
          }

          if (playing) {
            cinemaScreenMat.map = activeCinemaTex;
            cinemaScreenMat.needsUpdate = true;
            if (cinemaVideoEl.paused) {
              cinemaVideoEl.play().catch(() => {});
            }
          } else {
            if (!cinemaVideoEl.paused) {
              cinemaVideoEl.pause();
            }
            const standby = createCinemaStandbyTexture(true, nextCinema.title);
            if (activeCinemaTex && !(activeCinemaTex instanceof THREE.VideoTexture)) {
              activeCinemaTex.dispose();
            }
            cinemaScreenMat.map = standby;
            cinemaScreenMat.needsUpdate = true;
          }
        } else {
          activeCinemaUrl = null;
          if (!cinemaVideoEl.paused) cinemaVideoEl.pause();
          if (playing) {
            drawProceduralProjection(0.4);
            cinemaScreenMat.map = fallbackCinemaTex;
            cinemaScreenMat.needsUpdate = true;
          } else {
            const standby = createCinemaStandbyTexture(false, nextCinema.title);
            if (activeCinemaTex) activeCinemaTex.dispose();
            activeCinemaTex = standby;
            cinemaScreenMat.map = standby;
            cinemaScreenMat.needsUpdate = true;
          }
        }
      };

      sceneRefs.current.syncCinema = syncCinema;

      // --- 8. 13 Curated Museum Wall Stations (Estantes 01..13) ---
      interface ShelfNode {
        slotIndex: number;
        artworkMesh: THREE.Mesh;
        artworkMat: THREE.MeshStandardMaterial;
        plaqueMat: THREE.MeshStandardMaterial;
        hitMesh: THREE.Mesh;
        ringMat: THREE.MeshBasicMaterial;
        currentSignature: string;
        currentTexture: THREE.Texture | null;
        loadGeneration: number;
        videoPreviewEl: HTMLVideoElement | null;
      }

      const shelfNodes: ShelfNode[] = [];
      const interactables: THREE.Object3D[] = [cinemaScreenMesh];

      const frameOuterGeo = new THREE.BoxGeometry(2.68, 1.98, 0.08);
      const passePartoutGeo = new THREE.BoxGeometry(2.42, 1.72, 0.03);
      const artPlaneGeo = new THREE.PlaneGeometry(2.14, 1.46);
      const plaqueGeo = new THREE.PlaneGeometry(0.46, 0.31);
      const hitBoxGeo = new THREE.BoxGeometry(2.9, 2.35, 0.9);
      const ringGeo = new THREE.RingGeometry(0.45, 0.56, 28);

      disposables.push(
        frameOuterGeo,
        passePartoutGeo,
        artPlaneGeo,
        plaqueGeo,
        hitBoxGeo,
        ringGeo,
      );

      for (const anchor of SHELF_ANCHORS) {
        const station = new THREE.Group();
        station.position.set(anchor.x, 0, anchor.z);
        station.rotation.y = anchor.facingY;

        // Architectural Frame flush on wall/partition
        const frameOuter = new THREE.Mesh(frameOuterGeo, darkBronzeMat);
        frameOuter.position.set(0, 2.25, 0.04);
        frameOuter.castShadow = !isSoftwareGl;
        station.add(frameOuter);

        const passeMesh = new THREE.Mesh(passePartoutGeo, matPassePartout);
        passeMesh.position.set(0, 2.25, 0.085);
        station.add(passeMesh);

        const artworkMat = new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.4,
          metalness: 0.04,
        });
        disposables.push(artworkMat);
        const artworkMesh = new THREE.Mesh(artPlaneGeo, artworkMat);
        artworkMesh.position.set(0, 2.25, 0.105);
        station.add(artworkMesh);

        // Ivory museum wall placard mounted right beside the frame
        const plaqueTex = createPlaqueTexture(
          `ESTANTE ${String(anchor.slotIndex + 1).padStart(2, '0')}`,
          'Disponible',
        );
        const plaqueMat = new THREE.MeshStandardMaterial({
          map: plaqueTex,
          roughness: 0.72,
          metalness: 0.02,
        });
        disposables.push(plaqueTex, plaqueMat);
        const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
        plaqueMesh.position.set(1.62, 1.82, 0.045);
        station.add(plaqueMesh);

        // Subtle floor inspection marker
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#D9B97E',
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        disposables.push(ringMat);
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = -Math.PI / 2;
        ringMesh.position.set(0, 0.016, 1.55);
        station.add(ringMesh);

        // Invisible proxy hitbox on layer 1 for effortless tapping/clicking
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        disposables.push(hitMat);
        const hitMesh = new THREE.Mesh(hitBoxGeo, hitMat);
        hitMesh.position.set(0, 2.25, 0.35);
        hitMesh.userData.slotIndex = anchor.slotIndex;
        hitMesh.layers.enable(1);
        station.add(hitMesh);

        interactables.push(hitMesh);
        scene.add(station);

        shelfNodes.push({
          slotIndex: anchor.slotIndex,
          artworkMesh,
          artworkMat,
          plaqueMat,
          hitMesh,
          ringMat,
          currentSignature: '',
          currentTexture: null,
          loadGeneration: 0,
          videoPreviewEl: null,
        });
      }

      const applyNodeTexture = (node: ShelfNode, nextTex: THREE.Texture) => {
        if (node.currentTexture) {
          node.currentTexture.dispose();
        }
        node.currentTexture = nextTex;
        node.artworkMat.map = nextTex;
        node.artworkMat.needsUpdate = true;
      };

      const releaseShelfPreviewVideo = (node: ShelfNode) => {
        if (node.videoPreviewEl) {
          node.videoPreviewEl.pause();
          node.videoPreviewEl.removeAttribute('src');
          node.videoPreviewEl.load();
          node.videoPreviewEl = null;
        }
      };

      const syncShelves = (nextShelves: ShelfExhibit[]) => {
        for (const node of shelfNodes) {
          const item = nextShelves[node.slotIndex];
          if (!item) continue;
          const sig = `${item.mediaKind || 'none'}|${item.mediaUrl || ''}|${item.title}|${item.updatedAt}`;
          if (sig === node.currentSignature) continue;
          node.currentSignature = sig;
          const gen = ++node.loadGeneration;
          releaseShelfPreviewVideo(node);

          const nextPlaque = createPlaqueTexture(
            `ESTANTE ${String(node.slotIndex + 1).padStart(2, '0')}`,
            item.mediaUrl ? item.title : 'Disponible',
          );
          const prevPlaque = node.plaqueMat.map;
          node.plaqueMat.map = nextPlaque;
          node.plaqueMat.needsUpdate = true;
          if (prevPlaque) prevPlaque.dispose();

          if (item.mediaUrl && item.mediaKind === 'photo') {
            const mediaUrl = item.mediaUrl;
            const img = new Image();
            if (shouldSetCrossOrigin(mediaUrl)) {
              img.crossOrigin = 'anonymous';
            }
            img.referrerPolicy = 'no-referrer';
            img.onload = () => {
              if (disposed || node.loadGeneration !== gen) return;
              try {
                const tex = createContainedExhibitTexture(img, false, maxAnisotropy);
                applyNodeTexture(node, tex);
              } catch {
                texLoader.load(
                  mediaUrl,
                  (rawTex) => {
                    if (disposed || node.loadGeneration !== gen) {
                      rawTex.dispose();
                      return;
                    }
                    rawTex.colorSpace = THREE.SRGBColorSpace;
                    applyNodeTexture(node, rawTex);
                  },
                  undefined,
                  () => {
                    if (!disposed && node.loadGeneration === gen) {
                      applyNodeTexture(node, createEmptyShelfTexture(node.slotIndex + 1));
                    }
                  },
                );
              }
            };
            img.onerror = () => {
              if (disposed || node.loadGeneration !== gen) return;
              const fallback = createEmptyShelfTexture(node.slotIndex + 1);
              applyNodeTexture(node, fallback);
            };
            img.src = mediaUrl;
          } else if (item.mediaUrl && item.mediaKind === 'video') {
            const mediaUrl = item.mediaUrl;
            const poster = createVideoPosterTexture(node.slotIndex + 1, item.title);
            applyNodeTexture(node, poster);

            const vid = document.createElement('video');
            vid.muted = true;
            vid.playsInline = true;
            if (shouldSetCrossOrigin(mediaUrl)) {
              vid.crossOrigin = 'anonymous';
            }
            vid.preload = 'auto';
            node.videoPreviewEl = vid;

            let captured = false;
            const captureFrame = () => {
              if (
                captured ||
                disposed ||
                node.loadGeneration !== gen ||
                vid.videoWidth <= 0 ||
                vid.videoHeight <= 0
              ) {
                return;
              }
              captured = true;
              try {
                const tex = createContainedExhibitTexture(vid, true, maxAnisotropy);
                applyNodeTexture(node, tex);
              } catch {
                // Keep crisp poster texture if frame draw fails
              } finally {
                releaseShelfPreviewVideo(node);
              }
            };

            vid.addEventListener('error', () => {
              if (!disposed && node.loadGeneration === gen) {
                releaseShelfPreviewVideo(node);
              }
            });
            vid.addEventListener('loadeddata', () => {
              if (disposed || node.loadGeneration !== gen) return;
              if (vid.duration && Number.isFinite(vid.duration) && vid.duration > 0.35) {
                try {
                  vid.currentTime = 0.25;
                } catch {
                  captureFrame();
                }
              } else {
                captureFrame();
              }
              // Mobile browsers often defer frame decode until muted playback starts briefly
              window.setTimeout(() => {
                if (!captured && !disposed && node.loadGeneration === gen) {
                  vid.play()
                    .then(() => {
                      window.setTimeout(captureFrame, 120);
                    })
                    .catch(() => {
                      captureFrame();
                    });
                }
              }, 260);
            });
            vid.addEventListener('seeked', captureFrame);
            vid.addEventListener('canplay', () => {
              window.setTimeout(captureFrame, 120);
            });
            vid.src = mediaUrl;
            vid.load();
          } else {
            const empty = createEmptyShelfTexture(node.slotIndex + 1);
            applyNodeTexture(node, empty);
          }
        }
      };

      sceneRefs.current.syncShelves = syncShelves;

      // --- 8b. Brown Pigeons & Green Parakeets + Spatial Comment Markers ---
      const birdsController = createMuseumBirds(scene, isSoftwareGl, disposables);

      const commentMarkersGroup = new THREE.Group();
      scene.add(commentMarkersGroup);
      const commentPinGeo = new THREE.OctahedronGeometry(0.14, 0);
      const commentRingGeo = new THREE.RingGeometry(0.18, 0.24, 24);
      const commentHitGeo = new THREE.BoxGeometry(0.55, 0.9, 0.55);
      const commentHitMat = new THREE.MeshBasicMaterial({ visible: false });
      const commentPinMat = new THREE.MeshStandardMaterial({
        color: '#D9B97E',
        roughness: 0.25,
        metalness: 0.85,
        emissive: '#3D2E14',
        emissiveIntensity: 0.45,
      });
      const commentRingMat = new THREE.MeshBasicMaterial({
        color: '#D9B97E',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      disposables.push(
        commentPinGeo,
        commentRingGeo,
        commentHitGeo,
        commentHitMat,
        commentPinMat,
        commentRingMat,
      );

      let commentHitMeshes: THREE.Object3D[] = [];
      const animatedPins: Array<{ mesh: THREE.Object3D; phase: number }> = [];

      const syncComments = (nextComments: MuseumComment[]) => {
        for (const h of commentHitMeshes) {
          const idx = interactables.indexOf(h);
          if (idx >= 0) interactables.splice(idx, 1);
        }
        commentHitMeshes = [];
        animatedPins.length = 0;
        while (commentMarkersGroup.children.length > 0) {
          commentMarkersGroup.remove(commentMarkersGroup.children[0]);
        }

        const spatial = nextComments.filter(
          (c) => c.targetType === 'space' && typeof c.x === 'number' && typeof c.z === 'number',
        );
        spatial.forEach((c, idx) => {
          const g = new THREE.Group();
          g.position.set(c.x as number, 0, c.z as number);

          const pin = new THREE.Mesh(commentPinGeo, commentPinMat);
          pin.position.set(0, 1.35, 0);
          g.add(pin);
          animatedPins.push({ mesh: pin, phase: idx * 1.1 });

          const halo = new THREE.Mesh(commentRingGeo, commentRingMat);
          halo.rotation.x = -Math.PI / 2;
          halo.position.set(0, 0.018, 0);
          g.add(halo);

          const hit = new THREE.Mesh(commentHitGeo, commentHitMat);
          hit.position.set(0, 1.35, 0);
          hit.userData.commentId = c.id;
          hit.layers.enable(1);
          g.add(hit);

          commentMarkersGroup.add(g);
          interactables.push(hit);
          commentHitMeshes.push(hit);
        });
      };
      sceneRefs.current.syncComments = syncComments;

      syncShelves(shelvesRef.current);
      syncComments(commentsRef.current);
      syncCinema(cinemaRef.current, cinemaPlayingRef.current);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // --- 9. First-Person Controls (WASD / Arrows + Touch Drag Look + Raycast Tap) ---
      const keys: Record<string, boolean> = {};
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          document.activeElement &&
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
        ) {
          return;
        }
        keys[e.code] = true;
      };
      const onKeyUp = (e: KeyboardEvent) => {
        keys[e.code] = false;
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);

      let dragging = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let lastX = 0;
      let lastY = 0;
      let totalDragDist = 0;
      let activePointerId: number | null = null;

      const canvas = renderer.domElement;

      const handleTapRaycast = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

        _raycaster.layers.set(1);
        _raycaster.far = 24;
        _raycaster.setFromCamera(_pointerNdc, camera);
        const hits = _raycaster.intersectObjects(interactables, false);
        if (hits.length > 0) {
          const hitObj = hits[0].object;
          if (hitObj.userData.isCinemaScreen) {
            callbacksRef.current.onPressCinemaPlay();
            return;
          }
          if (typeof hitObj.userData.commentId === 'string') {
            const found = commentsRef.current.find((c) => c.id === hitObj.userData.commentId);
            if (found) {
              callbacksRef.current.onSelectComment(found);
              return;
            }
          }
          const slot = hitObj.userData.slotIndex;
          if (typeof slot === 'number' && shelvesRef.current[slot]) {
            callbacksRef.current.onSelectShelf(shelvesRef.current[slot]);
          }
        }
      };

      const onPointerDown = (e: PointerEvent) => {
        if (activePointerId !== null) return;
        activePointerId = e.pointerId;
        dragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        lastX = e.clientX;
        lastY = e.clientY;
        totalDragDist = 0;
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!dragging || e.pointerId !== activePointerId) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        totalDragDist += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;

        const sensitivity = e.pointerType === 'touch' ? 0.0046 : 0.0034;
        playerRef.current.yaw -= dx * sensitivity;
        playerRef.current.pitch = THREE.MathUtils.clamp(
          playerRef.current.pitch - dy * sensitivity,
          -1.05,
          1.05,
        );
      };

      const onPointerUp = (e: PointerEvent) => {
        if (e.pointerId !== activePointerId) return;
        const wasTap =
          totalDragDist < 10 && Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < 10;
        dragging = false;
        activePointerId = null;
        if (wasTap) {
          handleTapRaycast(e.clientX, e.clientY);
        }
      };

      canvas.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);

      const onResize = () => {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        const nextAspect = w / Math.max(1, h);
        camera.fov = nextAspect < 0.85 ? 78 : 65;
        camera.aspect = nextAspect;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        renderer.render(scene, camera);
      };
      window.addEventListener('resize', onResize);

      // --- 10. Render Loop ---
      let frameId = 0;
      let disposed = false;
      let lastTime = performance.now();
      let projectionPhase = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync =
          typeof gl.fenceSync === 'function'
            ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
            : null;
        gl.flush();
        let polls = 0;
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          polls += 1;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED && polls < 20) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const tick = () => {
        if (disposed) return;

        const now = performance.now();
        const dt = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        const p = playerRef.current;

        let moveForward = 0;
        let moveRight = 0;

        if (keys['KeyW'] || keys['ArrowUp']) moveForward += 1;
        if (keys['KeyS'] || keys['ArrowDown']) moveForward -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) moveRight += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) moveRight -= 1;

        if (keys['KeyQ']) p.yaw += 1.65 * dt;
        if (keys['KeyE']) p.yaw -= 1.65 * dt;

        moveRight += p.joystickX;
        moveForward += p.joystickY;

        const mag = Math.hypot(moveForward, moveRight);
        if (mag > 0.04) {
          const clampedMag = Math.min(1, mag);
          const nf = (moveForward / mag) * clampedMag;
          const nr = (moveRight / mag) * clampedMag;
          const speed = 4.6;

          _forward.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
          _right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));

          const nextX = p.x + (_forward.x * nf + _right.x * nr) * speed * dt;
          const nextZ = p.z + (_forward.z * nf + _right.z * nr) * speed * dt;
          const clamped = clampPlayerPosition(nextX, nextZ);
          p.x = clamped.x;
          p.z = clamped.z;
        }

        camera.position.set(p.x, p.y, p.z);
        camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');

        // Enter/Exit 100% Pitch-Black Sala Negra
        const nowBlackRoom = isInsideBlackRoom(p.x, p.z);
        if (nowBlackRoom !== p.inBlackRoom) {
          p.inBlackRoom = nowBlackRoom;
          applyBlackoutMode(nowBlackRoom);
          commentMarkersGroup.visible = !nowBlackRoom;
          callbacksRef.current.onEnterBlackRoomChange(nowBlackRoom);
        }

        const elapsedSec = now * 0.001;
        birdsController.update(elapsedSec, nowBlackRoom);
        if (!nowBlackRoom) {
          for (const ap of animatedPins) {
            ap.mesh.rotation.y = elapsedSec * 1.1 + ap.phase;
            ap.mesh.position.y = 1.35 + Math.sin(elapsedSec * 2.2 + ap.phase) * 0.06;
          }
        }

        // Check nearest shelf within 4.1m for contextual HUD inspect button (muted when inside Black Room)
        let closestSlot = -1;
        if (!nowBlackRoom) {
          let closestDistSq = 4.1 * 4.1;
          for (const anchor of SHELF_ANCHORS) {
            const dx = p.x - anchor.x;
            const dz = p.z - anchor.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < closestDistSq) {
              closestDistSq = dSq;
              closestSlot = anchor.slotIndex;
            }
          }
        }
        if (closestSlot !== p.nearbySlot) {
          p.nearbySlot = closestSlot;
          callbacksRef.current.onNearbyShelfChange(
            closestSlot >= 0 ? shelvesRef.current[closestSlot] || null : null,
          );
        }

        for (const node of shelfNodes) {
          node.ringMat.opacity = node.slotIndex === p.nearbySlot ? 0.85 : 0.2;
        }

        if (cinemaPlayingRef.current && !cinemaRef.current.videoUrl) {
          projectionPhase += dt;
          if (
            !isSoftwareGl ||
            Math.floor(projectionPhase * 2.5) !== Math.floor((projectionPhase - dt) * 2.5)
          ) {
            drawProceduralProjection(projectionPhase);
          }
        }

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      };

      if (isSoftwareGl) {
        renderer.render(scene, camera);
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('resize', onResize);
        cinemaVideoEl.pause();
        cinemaVideoEl.src = '';
        for (const node of shelfNodes) {
          releaseShelfPreviewVideo(node);
          if (node.currentTexture) node.currentTexture.dispose();
        }
        if (activeCinemaTex) activeCinemaTex.dispose();
        for (const d of disposables) {
          d.dispose();
        }
        renderer.dispose();
      };
    }, []);

    useEffect(() => {
      sceneRefs.current.syncShelves?.(shelves);
    }, [shelves]);

    useEffect(() => {
      sceneRefs.current.syncComments?.(comments);
    }, [comments]);

    useEffect(() => {
      sceneRefs.current.syncCinema?.(cinema, cinemaPlaying);
    }, [cinema, cinemaPlaying]);

    return (
      <div
        ref={mountRef}
        data-testid="museum-canvas-mount"
        className="w-full h-full touch-none-canvas relative bg-[#000000]"
      />
    );
  },
);
