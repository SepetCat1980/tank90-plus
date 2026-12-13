import * as THREE from 'three';
import { EAGLE_WALL_CELLS } from '../shared/maps';
import {
  BulletState,
  Direction,
  GameEvent,
  GRID_SIZE,
  PowerUpKind,
  PowerUpState,
  TankState,
  TileType,
  WorldSnapshot,
} from '../shared/types';

const MAX_CELLS = GRID_SIZE * GRID_SIZE;

const DIR_ANGLE: Record<Direction, number> = {
  UP: Math.PI,        // -Z
  DOWN: 0,            // +Z
  LEFT: -Math.PI / 2, // -X
  RIGHT: Math.PI / 2, // +X
};

const DIR_VEC3: Record<Direction, { x: number; z: number }> = {
  UP: { x: 0, z: -1 },
  DOWN: { x: 0, z: 1 },
  LEFT: { x: -1, z: 0 },
  RIGHT: { x: 1, z: 0 },
};

interface TankRig {
  id: string;
  isPlayer: boolean;
  root: THREE.Group;
  suspension: THREE.Group;
  hullMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  turret: THREE.Group;
  barrelSlide: THREE.Group;
  tierGroups: THREE.Group[]; // 0, 1, 2, 3
  boatGroup: THREE.Group;
  shieldMesh: THREE.Mesh;
  warpStar: THREE.Mesh;
  redBeacon: THREE.Mesh;

  // Interpolated transform & spring recoil state
  renderX: number;
  renderZ: number;
  renderYaw: number;
  barrelOffset: number;
  barrelVel: number;
  pitchAngle: number;
  pitchVel: number;
  hullKick: number;
  lastTier: number;
}

interface Particle3D {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  gravity: number;
  life: number;
  maxLife: number;
  scaleGrow: number;
  bounce: boolean;
}

interface PowerUpRig {
  id: string;
  kind: PowerUpKind;
  group: THREE.Group;
}

export class BattlefieldRenderer3D {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;

  private boardGroup: THREE.Group;
  private showcaseGroup: THREE.Group;
  private showcaseTanks: TankRig[] = [];
  private showcaseFireTimer = 1.4;
  private isShowcase = true;

  // Instanced terrain meshes
  private brickInst!: THREE.InstancedMesh;
  private steelBaseInst!: THREE.InstancedMesh;
  private steelCapInst!: THREE.InstancedMesh;
  private waterInst!: THREE.InstancedMesh;
  private forestTrunkInst!: THREE.InstancedMesh;
  private forestCrownInst!: THREE.InstancedMesh;
  private iceInst!: THREE.InstancedMesh;
  private waterMat!: THREE.MeshStandardMaterial;

  private eagleGroup!: THREE.Group;
  private eagleAliveVisual = true;
  private lastGridHash = '';
  private lastShovelBlink = false;

  // Dynamic entities
  private tankRigs = new Map<string, TankRig>();
  private bulletMeshes = new Map<string, THREE.Group>();
  private powerUpRigs = new Map<string, PowerUpRig>();
  private particles: Particle3D[] = [];

  // Shared geometries & materials for particles
  private cubeGeo = new THREE.BoxGeometry(1, 1, 1);
  private sphereGeo = new THREE.SphereGeometry(0.5, 10, 10);
  private ringGeo = new THREE.TorusGeometry(0.5, 0.11, 8, 20);

  // Camera shake
  private shakeIntensity = 0;
  private clockTime = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1017);
    this.scene.fog = new THREE.FogExp2(0x0c1017, 0.0085);

    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 160);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.boardGroup = new THREE.Group();
    this.showcaseGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    this.scene.add(this.showcaseGroup);

    this.setupLights();
    this.setupWarTableFrame();
    this.setupInstancedTerrain();
    this.setupEagleMonument();
    this.setupShowcaseTurntable();

    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xddeeff, 0x232a36, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff3dd, 1.9);
    sun.position.set(8, 34, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 75;
    const d = 17.5;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0008;
    sun.target.position.set(13, 0, 13);
    this.scene.add(sun);
    this.scene.add(sun.target);

    const rim = new THREE.DirectionalLight(0x66aaff, 0.55);
    rim.position.set(28, 18, -8);
    this.scene.add(rim);
  }

  private createBrickTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    // Mortar base
    ctx.fillStyle = '#3b241c';
    ctx.fillRect(0, 0, 128, 128);

    const rows = 4;
    const rowH = 128 / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * 32;
      for (let c = -1; c < 3; c++) {
        const bx = c * 64 + offset + 3;
        const by = r * rowH + 3;
        const bw = 58;
        const bh = rowH - 6;

        // Main terracotta brick fill
        ctx.fillStyle = (r + c) % 2 === 0 ? '#b84627' : '#a63c20';
        ctx.fillRect(bx, by, bw, bh);

        // Top bevel highlight
        ctx.fillStyle = '#d96441';
        ctx.fillRect(bx, by, bw, 4);

        // Bottom bevel shadow
        ctx.fillStyle = '#732512';
        ctx.fillRect(bx, by + bh - 4, bw, 4);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createFloorTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#141922';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#1d2533';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);

    ctx.fillStyle = '#19202c';
    ctx.fillRect(14, 14, 228, 228);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(13, 13);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private setupWarTableFrame(): void {
    // Tactical 26x26 floor
    const floorTex = this.createFloorTexture();
    const floorGeo = new THREE.BoxGeometry(GRID_SIZE, 0.5, GRID_SIZE);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.82,
      metalness: 0.22,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(GRID_SIZE / 2, -0.25, GRID_SIZE / 2);
    floor.receiveShadow = true;
    this.boardGroup.add(floor);

    // Thick 3D beveled armored frame around the 26x26 arena
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x262f3d,
      roughness: 0.42,
      metalness: 0.78,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a23a,
      roughness: 0.32,
      metalness: 0.88,
    });

    const wallThick = 1.15;
    const wallHeight = 1.35;
    const span = GRID_SIZE + wallThick * 2;

    const topBorder = new THREE.Mesh(new THREE.BoxGeometry(span, wallHeight, wallThick), frameMat);
    topBorder.position.set(13, wallHeight * 0.35, -wallThick / 2);
    topBorder.castShadow = true;
    topBorder.receiveShadow = true;

    const botBorder = new THREE.Mesh(new THREE.BoxGeometry(span, wallHeight, wallThick), frameMat);
    botBorder.position.set(13, wallHeight * 0.35, GRID_SIZE + wallThick / 2);
    botBorder.castShadow = true;
    botBorder.receiveShadow = true;

    const leftBorder = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallHeight, GRID_SIZE), frameMat);
    leftBorder.position.set(-wallThick / 2, wallHeight * 0.35, 13);
    leftBorder.castShadow = true;
    leftBorder.receiveShadow = true;

    const rightBorder = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallHeight, GRID_SIZE), frameMat);
    rightBorder.position.set(GRID_SIZE + wallThick / 2, wallHeight * 0.35, 13);
    rightBorder.castShadow = true;
    rightBorder.receiveShadow = true;

    this.boardGroup.add(topBorder, botBorder, leftBorder, rightBorder);

    // Brass corner rivets on war table
    const corners = [
      [-wallThick * 0.5, -wallThick * 0.5],
      [GRID_SIZE + wallThick * 0.5, -wallThick * 0.5],
      [-wallThick * 0.5, GRID_SIZE + wallThick * 0.5],
      [GRID_SIZE + wallThick * 0.5, GRID_SIZE + wallThick * 0.5],
    ];
    const rivetGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.3, 8);
    for (const [cx, cz] of corners) {
      const r = new THREE.Mesh(rivetGeo, brassMat);
      r.position.set(cx, wallHeight * 0.85, cz);
      this.boardGroup.add(r);
    }
  }

  private setupInstancedTerrain(): void {
    const brickTex = this.createBrickTexture();
    const brickGeo = new THREE.BoxGeometry(0.96, 1.08, 0.96);
    const brickMat = new THREE.MeshStandardMaterial({
      map: brickTex,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.brickInst = new THREE.InstancedMesh(brickGeo, brickMat, MAX_CELLS);
    this.brickInst.castShadow = true;
    this.brickInst.receiveShadow = true;
    this.brickInst.count = 0;

    // Steel base + raised beveled cap
    const steelBaseGeo = new THREE.BoxGeometry(0.98, 1.16, 0.98);
    const steelBaseMat = new THREE.MeshStandardMaterial({
      color: 0x7a8899,
      roughness: 0.35,
      metalness: 0.82,
    });
    this.steelBaseInst = new THREE.InstancedMesh(steelBaseGeo, steelBaseMat, MAX_CELLS);
    this.steelBaseInst.castShadow = true;
    this.steelBaseInst.receiveShadow = true;
    this.steelBaseInst.count = 0;

    const steelCapGeo = new THREE.BoxGeometry(0.74, 0.18, 0.74);
    const steelCapMat = new THREE.MeshStandardMaterial({
      color: 0xd8e4f0,
      roughness: 0.2,
      metalness: 0.92,
    });
    this.steelCapInst = new THREE.InstancedMesh(steelCapGeo, steelCapMat, MAX_CELLS);
    this.steelCapInst.castShadow = true;
    this.steelCapInst.count = 0;

    // Water
    const waterGeo = new THREE.BoxGeometry(1.0, 0.22, 1.0);
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x1578d8,
      emissive: 0x072b58,
      roughness: 0.16,
      metalness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    this.waterInst = new THREE.InstancedMesh(waterGeo, this.waterMat, MAX_CELLS);
    this.waterInst.receiveShadow = true;
    this.waterInst.count = 0;

    // Forest canopy (semi-transparent elevated 3D trees so tanks show beneath!)
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.6, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b321c, roughness: 0.9 });
    this.forestTrunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, MAX_CELLS);
    this.forestTrunkInst.count = 0;

    const crownGeo = new THREE.DodecahedronGeometry(0.56, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0x2ea844,
      emissive: 0x0a2e10,
      roughness: 0.62,
      transparent: true,
      opacity: 0.78,
    });
    this.forestCrownInst = new THREE.InstancedMesh(crownGeo, crownMat, MAX_CELLS);
    this.forestCrownInst.castShadow = true;
    this.forestCrownInst.count = 0;

    // Ice slabs
    const iceGeo = new THREE.BoxGeometry(0.98, 0.08, 0.98);
    const iceMat = new THREE.MeshStandardMaterial({
      color: 0x9ce6ff,
      emissive: 0x184860,
      roughness: 0.08,
      metalness: 0.45,
      transparent: true,
      opacity: 0.82,
    });
    this.iceInst = new THREE.InstancedMesh(iceGeo, iceMat, MAX_CELLS);
    this.iceInst.count = 0;

    this.boardGroup.add(
      this.brickInst,
      this.steelBaseInst,
      this.steelCapInst,
      this.waterInst,
      this.forestTrunkInst,
      this.forestCrownInst,
      this.iceInst
    );
  }

  private setupEagleMonument(): void {
    this.eagleGroup = new THREE.Group();
    // Eagle base occupies (12..14, 24..26) -> center at (13, 0, 25)
    this.eagleGroup.position.set(13, 0, 25);
    this.boardGroup.add(this.eagleGroup);
    this.rebuildEagleMesh(true);
  }

  private rebuildEagleMesh(alive: boolean): void {
    while (this.eagleGroup.children.length > 0) {
      this.eagleGroup.remove(this.eagleGroup.children[0]);
    }
    this.eagleAliveVisual = alive;

    const pedMat = new THREE.MeshStandardMaterial({
      color: alive ? 0x323c4e : 0x221f1f,
      roughness: 0.5,
      metalness: 0.65,
    });
    const ped = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.35, 1.9), pedMat);
    ped.position.y = 0.175;
    ped.castShadow = true;
    ped.receiveShadow = true;
    this.eagleGroup.add(ped);

    if (alive) {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xffc83b,
        emissive: 0x4a2f00,
        roughness: 0.24,
        metalness: 0.9,
      });

      // Sculpted 3D Golden Eagle Crest
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 0.65), goldMat);
      body.position.set(0, 0.85, 0.05);
      body.castShadow = true;

      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.82, 0.32), goldMat);
      wingL.position.set(-0.62, 0.98, 0);
      wingL.rotation.z = 0.26;
      wingL.castShadow = true;

      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.82, 0.32), goldMat);
      wingR.position.set(0.62, 0.98, 0);
      wingR.rotation.z = -0.26;
      wingR.castShadow = true;

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.52), goldMat);
      head.position.set(0, 1.5, 0.12);
      head.castShadow = true;

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 4), goldMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 1.46, 0.48);

      this.eagleGroup.add(body, wingL, wingR, head, beak);
    } else {
      // Charred rubble
      const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x2b2626, roughness: 0.95 });
      for (let i = 0; i < 5; i++) {
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), rubbleMat);
        chunk.position.set((Math.random() - 0.5) * 1.1, 0.42, (Math.random() - 0.5) * 1.1);
        this.eagleGroup.add(chunk);
      }
    }
  }

  private setupShowcaseTurntable(): void {
    // Rotating armored podium for Lobby / Room background!
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x1e2634,
      roughness: 0.38,
      metalness: 0.82,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xd9a438,
      emissive: 0x3b2605,
      roughness: 0.25,
      metalness: 0.9,
    });

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.8, 0.48, 36), baseMat);
    disc.position.y = -0.24;
    disc.receiveShadow = true;

    const trim = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.12, 10, 48), ringMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.02;

    this.showcaseGroup.add(disc, trim);

    // 1P Golden-Yellow Heavy Tier-3 Tank & 2P Emerald-Green Boat Tank
    const demoP1 = this.buildTankRig('demo_p1', true, 1, undefined);
    demoP1.root.position.set(-1.7, 0, 0.4);
    demoP1.root.rotation.y = 0.35;
    this.setRigTier(demoP1, 3);
    this.showcaseGroup.add(demoP1.root);

    const demoP2 = this.buildTankRig('demo_p2', true, 2, undefined);
    demoP2.root.position.set(1.85, 0, -0.45);
    demoP2.root.rotation.y = -0.45;
    this.setRigTier(demoP2, 2);
    demoP2.boatGroup.visible = true;
    this.showcaseGroup.add(demoP2.root);

    this.showcaseTanks = [demoP1, demoP2];
  }

  public setShowcaseMode(showcase: boolean): void {
    if (this.isShowcase === showcase) return;
    this.isShowcase = showcase;
    this.boardGroup.visible = !showcase;
    this.showcaseGroup.visible = showcase;
    this.handleResize();
  }

  public handleResize(): void {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.positionCamera(w, h);
  }

  private positionCamera(w: number, h: number): void {
    if (this.isShowcase) {
      this.camera.position.set(0, 6.2, 11.8);
      this.camera.lookAt(0, 0.7, 0);
      return;
    }

    // 68-degree miniature diorama perspective camera!
    // Auto-calculate distance so the 28.5 x 28.5 framed war table fits height AND width cleanly
    const aspect = w / h;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    // Board apparent vertical span at 68 deg tilt (~sin(68deg)*28.8 + height)
    const targetSpanV = 27.6;
    const targetSpanH = aspect < 1.55 ? 31.0 : 34.5; // Extra horizontal margin for mobile touch pads

    const distForV = (targetSpanV * 0.5) / Math.tan(vFovRad * 0.5);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * aspect);
    const distForH = (targetSpanH * 0.5) / Math.tan(hFovRad * 0.5);
    const dist = Math.max(distForV, distForH);

    // 68 degrees elevation from horizontal
    const elevRad = THREE.MathUtils.degToRad(68);
    const camY = Math.sin(elevRad) * dist;
    const camZOffset = Math.cos(elevRad) * dist;

    this.camera.position.set(13, camY, 13.6 + camZOffset);
    this.camera.lookAt(13, 0, 13.3);
  }

  /**
   * Builds a multi-part 3D Tank Rig with suspension group, tracks, beveled hull,
   * boat pontoon, rotating turret, sliding recoil barrel mount, and 4 evolution tiers.
   */
  private buildTankRig(
    id: string,
    isPlayer: boolean,
    playerSlot?: 1 | 2,
    enemyType?: TankState['enemyType']
  ): TankRig {
    const root = new THREE.Group();
    const suspension = new THREE.Group();
    root.add(suspension);

    let mainColor = 0xf2b624; // 1P Classic Golden-Yellow
    let accentColor = 0xb57808;
    if (isPlayer && playerSlot === 2) {
      mainColor = 0x36c968; // 2P Classic Emerald-Green
      accentColor = 0x197a3b;
    } else if (!isPlayer) {
      if (enemyType === 'FAST') {
        mainColor = 0x62c5da;
        accentColor = 0x2c6e80;
      } else if (enemyType === 'POWER') {
        mainColor = 0xd68b45;
        accentColor = 0x7d4716;
      } else if (enemyType === 'ARMOR') {
        mainColor = 0x5c8a47;
        accentColor = 0x334f26;
      } else {
        mainColor = 0xa8b3c2;
        accentColor = 0x5a6575;
      }
    }

    const hullMat = new THREE.MeshStandardMaterial({
      color: mainColor,
      roughness: 0.36,
      metalness: 0.55,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.45,
      metalness: 0.62,
    });
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x20242c,
      roughness: 0.85,
      metalness: 0.3,
    });
    const steelBarrelMat = new THREE.MeshStandardMaterial({
      color: 0xdce5f0,
      roughness: 0.25,
      metalness: 0.88,
    });

    // Left & Right 3D Caterpillar Tracks with tread cleats
    const trackW = 0.42;
    const trackH = 0.52;
    const trackL = enemyType === 'ARMOR' ? 1.88 : 1.76;
    const leftTrack = new THREE.Mesh(new THREE.BoxGeometry(trackW, trackH, trackL), trackMat);
    leftTrack.position.set(-0.68, trackH * 0.5, 0);
    leftTrack.castShadow = true;

    const rightTrack = new THREE.Mesh(new THREE.BoxGeometry(trackW, trackH, trackL), trackMat);
    rightTrack.position.set(0.68, trackH * 0.5, 0);
    rightTrack.castShadow = true;
    suspension.add(leftTrack, rightTrack);

    // Track cleats (3D ribs along top of treads)
    const cleatGeo = new THREE.BoxGeometry(0.45, 0.07, 0.14);
    for (let i = -3; i <= 3; i++) {
      const cl = new THREE.Mesh(cleatGeo, accentMat);
      cl.position.set(-0.68, trackH + 0.02, i * 0.24);
      const cr = new THREE.Mesh(cleatGeo, accentMat);
      cr.position.set(0.68, trackH + 0.02, i * 0.24);
      suspension.add(cl, cr);
    }

    // Armored Hull Chassis (lower + beveled glacis upper deck)
    const hullW = enemyType === 'ARMOR' ? 1.18 : 1.06;
    const hullL = enemyType === 'FAST' ? 1.66 : 1.54;
    const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(hullW, 0.44, hullL), hullMat);
    lowerHull.position.set(0, 0.42, 0);
    lowerHull.castShadow = true;
    lowerHull.receiveShadow = true;

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(hullW * 0.88, 0.2, hullL * 0.82), accentMat);
    upperDeck.position.set(0, 0.68, -0.05);
    upperDeck.castShadow = true;

    // Rear twin exhaust mufflers
    const exhGeo = new THREE.CylinderGeometry(0.09, 0.1, 0.36, 8);
    const exhL = new THREE.Mesh(exhGeo, trackMat);
    exhL.rotation.x = 0.35;
    exhL.position.set(-0.28, 0.68, -hullL * 0.48);
    const exhR = new THREE.Mesh(exhGeo, trackMat);
    exhR.rotation.x = 0.35;
    exhR.position.set(0.28, 0.68, -hullL * 0.48);

    suspension.add(lowerHull, upperDeck, exhL, exhR);

    // 3D Armored Boat / Hover-Pontoon Collar (YanShan 90 Boat item!)
    const boatGroup = new THREE.Group();
    const boatMat = new THREE.MeshStandardMaterial({
      color: 0x19b5fe,
      emissive: 0x063452,
      roughness: 0.28,
      metalness: 0.65,
    });
    const boatTrimMat = new THREE.MeshStandardMaterial({
      color: 0xffd24c,
      roughness: 0.3,
      metalness: 0.8,
    });
    const sideHullGeo = new THREE.BoxGeometry(0.24, 0.42, 2.05);
    const bLeft = new THREE.Mesh(sideHullGeo, boatMat);
    bLeft.position.set(-0.98, 0.3, 0.04);
    const bRight = new THREE.Mesh(sideHullGeo, boatMat);
    bRight.position.set(0.98, 0.3, 0.04);
    const bBow = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.4, 0.38), boatMat);
    bBow.position.set(0, 0.32, 0.96);
    const bStern = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.36, 0.26), boatTrimMat);
    bStern.position.set(0, 0.3, -0.94);
    boatGroup.add(bLeft, bRight, bBow, bStern);
    boatGroup.visible = false;
    suspension.add(boatGroup);

    // 3D Turret + Commander Hatch
    const turret = new THREE.Group();
    turret.position.set(0, 0.78, -0.04);
    const turretW = enemyType === 'ARMOR' ? 0.98 : 0.84;
    const turretMesh = new THREE.Mesh(new THREE.BoxGeometry(turretW, 0.38, 0.92), hullMat);
    turretMesh.position.y = 0.18;
    turretMesh.castShadow = true;

    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.14, 10), accentMat);
    cupola.position.set(0, 0.42, -0.1);
    turret.add(turretMesh, cupola);
    suspension.add(turret);

    // Recoil Sliding Barrel Mount (local +Z is forward when yaw=0 -> DOWN!)
    const barrelSlide = new THREE.Group();
    barrelSlide.position.set(0, 0.2, 0.44);
    turret.add(barrelSlide);

    // 4 Visual Evolution Tiers (0..3)
    const tierGroups: THREE.Group[] = [];

    // Tier 0: Standard Cannon
    const t0 = new THREE.Group();
    const b0 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.82, 10), steelBarrelMat);
    b0.rotation.x = Math.PI / 2;
    b0.position.z = 0.36;
    b0.castShadow = true;
    const tip0 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 10), accentMat);
    tip0.rotation.x = Math.PI / 2;
    tip0.position.z = 0.74;
    t0.add(b0, tip0);
    tierGroups.push(t0);

    // Tier 1: High-Velocity Long Cannon
    const t1 = new THREE.Group();
    const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 1.12, 10), steelBarrelMat);
    b1.rotation.x = Math.PI / 2;
    b1.position.z = 0.5;
    b1.castShadow = true;
    const tip1 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.18, 10), hullMat);
    tip1.rotation.x = Math.PI / 2;
    tip1.position.z = 1.02;
    t1.add(b1, tip1);
    tierGroups.push(t1);

    // Tier 2: Twin Rapid-Fire Cannons
    const t2 = new THREE.Group();
    for (const side of [-0.18, 0.18]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 1.06, 10), steelBarrelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side, 0, 0.48);
      barrel.castShadow = true;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.15, 10), accentMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(side, 0, 0.96);
      t2.add(barrel, collar);
    }
    tierGroups.push(t2);

    // Tier 3 (3 Stars or YanShan Pistol!): Heavy Dual Armor-Piercing Cannons + Slotted Muzzle Brakes!
    const t3 = new THREE.Group();
    const goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xffd644,
      emissive: 0x442a00,
      roughness: 0.22,
      metalness: 0.92,
    });
    const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.28, 0.28), accentMat);
    mantlet.position.z = 0.08;
    t3.add(mantlet);
    for (const side of [-0.2, 0.2]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 1.18, 10), steelBarrelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side, 0, 0.56);
      barrel.castShadow = true;
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.26), goldRingMat);
      brake.position.set(side, 0, 1.12);
      t3.add(barrel, brake);
    }
    tierGroups.push(t3);

    for (let i = 0; i < tierGroups.length; i++) {
      tierGroups[i].visible = i === 0;
      barrelSlide.add(tierGroups[i]);
    }

    // 3D Energy Shield Dome (Steel Helmet / Spawn Shield)
    const shieldGeo = new THREE.IcosahedronGeometry(1.32, 1);
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0x4de8ff,
      emissive: 0x1674a8,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    shieldMesh.position.y = 0.65;
    shieldMesh.visible = false;
    root.add(shieldMesh);

    // 3D Spawn Warp Crystal Star
    const warpGeo = new THREE.OctahedronGeometry(0.95, 0);
    const warpMat = new THREE.MeshStandardMaterial({
      color: 0xfff088,
      emissive: 0xd49b1a,
      roughness: 0.15,
      metalness: 0.9,
    });
    const warpStar = new THREE.Mesh(warpGeo, warpMat);
    warpStar.position.y = 0.75;
    warpStar.visible = false;
    root.add(warpStar);

    // Red Treasure Carrier Glowing Ring Beacon
    const redBeacon = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.07, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff2e4c })
    );
    redBeacon.rotation.x = Math.PI / 2;
    redBeacon.position.y = 0.08;
    redBeacon.visible = false;
    root.add(redBeacon);

    return {
      id,
      isPlayer,
      root,
      suspension,
      hullMat,
      accentMat,
      turret,
      barrelSlide,
      tierGroups,
      boatGroup,
      shieldMesh,
      warpStar,
      redBeacon,
      renderX: 13,
      renderZ: 13,
      renderYaw: 0,
      barrelOffset: 0,
      barrelVel: 0,
      pitchAngle: 0,
      pitchVel: 0,
      hullKick: 0,
      lastTier: 0,
    };
  }

  private setRigTier(rig: TankRig, tier: number): void {
    const clamped = Math.max(0, Math.min(3, tier));
    rig.lastTier = clamped;
    for (let i = 0; i < rig.tierGroups.length; i++) {
      rig.tierGroups[i].visible = i === clamped;
    }
  }

  /**
   * Triggers multi-layered physical recoil on the firing tank:
   * 1. Barrel rapid kickback & spring rebound
   * 2. Chassis suspension pitch-up rocking
   * 3. Backward hull micro-jolt + 3D muzzle flash & expanding smoke ring!
   */
  private triggerTankRecoil(rig: TankRig, tier: number): void {
    const heavy = tier >= 3;
    rig.barrelOffset = heavy ? -0.68 : -0.52;
    rig.barrelVel = 0;
    // Negative X rotation pitches the +Z nose UP!
    rig.pitchVel = heavy ? -5.8 : -4.5;
    rig.hullKick = heavy ? -0.22 : -0.15;

    // Spawn 3D Muzzle Flash & Smoke Ring in world space
    const yaw = rig.root.rotation.y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const muzzleDist = tier >= 3 ? 1.55 : tier >= 1 ? 1.42 : 1.18;
    const mx = rig.root.position.x + fwdX * muzzleDist;
    const my = 0.98;
    const mz = rig.root.position.z + fwdZ * muzzleDist;

    // Bright fiery muzzle flash core
    this.spawnParticle({
      geo: this.sphereGeo,
      color: heavy ? 0xffaa22 : 0xffe46b,
      emissive: 0xff6600,
      x: mx,
      y: my,
      z: mz,
      scale: heavy ? 0.85 : 0.62,
      vx: fwdX * 2.4,
      vy: 0.4,
      vz: fwdZ * 2.4,
      gravity: 0,
      life: 0.11,
      scaleGrow: 3.5,
      bounce: false,
    });

    // Expanding 3D smoke ring
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xd8dee9,
      roughness: 0.9,
      transparent: true,
      opacity: 0.72,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.set(mx, my, mz);
    ringMesh.lookAt(mx + fwdX, my, mz + fwdZ);
    ringMesh.scale.setScalar(0.45);
    this.scene.add(ringMesh);
    this.particles.push({
      mesh: ringMesh,
      vx: fwdX * 3.2,
      vy: 0.6,
      vz: fwdZ * 3.2,
      rx: 0,
      ry: 0,
      rz: 0,
      gravity: -0.5,
      life: 0.34,
      maxLife: 0.34,
      scaleGrow: 3.4,
      bounce: false,
    });

    if (rig.isPlayer && !this.isShowcase) {
      this.addCameraShake(heavy ? 0.19 : 0.11);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(heavy ? 24 : 14);
      }
    }
  }

  private updateRigSpringPhysics(rig: TankRig, dt: number): void {
    // 1. Damped spring for barrel recoil slide
    const kBarrel = 190;
    const cBarrel = 22;
    const accB = -kBarrel * rig.barrelOffset - cBarrel * rig.barrelVel;
    rig.barrelVel += accB * dt;
    rig.barrelOffset += rig.barrelVel * dt;
    rig.barrelSlide.position.z = 0.44 + rig.barrelOffset;

    // 2. Under-damped suspension spring for realistic hull nose pitch-up & rock!
    const kPitch = 135;
    const cPitch = 13.5;
    const accP = -kPitch * rig.pitchAngle - cPitch * rig.pitchVel;
    rig.pitchVel += accP * dt;
    rig.pitchAngle += rig.pitchVel * dt;
    rig.suspension.rotation.x = rig.pitchAngle;

    // 3. Hull backward jolt recovery
    rig.hullKick = THREE.MathUtils.lerp(rig.hullKick, 0, Math.min(1, dt * 16));
    rig.suspension.position.z = rig.hullKick;
  }

  public syncWorld(snapshot: WorldSnapshot, events: GameEvent[], dt: number): void {
    this.clockTime += dt;
    const clampedDt = Math.min(dt, 0.05);

    if (this.isShowcase) {
      this.updateShowcase(clampedDt);
      this.updateParticles(clampedDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 1. Sync 26x26 terrain instances efficiently
    this.syncTerrain(snapshot);

    // 2. Sync Eagle monument
    if (snapshot.eagleAlive !== this.eagleAliveVisual) {
      this.rebuildEagleMesh(snapshot.eagleAlive);
    }

    // 3. Sync Tanks (Players + Enemies)
    const activeTankIds = new Set<string>();
    const allTanks = [...snapshot.players, ...snapshot.enemies];

    for (const t of allTanks) {
      if (!t.alive) continue;
      activeTankIds.add(t.id);

      let rig = this.tankRigs.get(t.id);
      if (!rig) {
        rig = this.buildTankRig(t.id, t.isPlayer, t.playerSlot, t.enemyType);
        rig.renderX = t.x + 1;
        rig.renderZ = t.y + 1;
        rig.renderYaw = DIR_ANGLE[t.dir];
        this.boardGroup.add(rig.root);
        this.tankRigs.set(t.id, rig);
      }

      const targetX = t.x + 1;
      const targetZ = t.y + 1;
      const dist = Math.hypot(targetX - rig.renderX, targetZ - rig.renderZ);
      if (dist > 3.5) {
        // Snap on respawn
        rig.renderX = targetX;
        rig.renderZ = targetZ;
      } else {
        const interp = Math.min(1, clampedDt * 24);
        rig.renderX = THREE.MathUtils.lerp(rig.renderX, targetX, interp);
        rig.renderZ = THREE.MathUtils.lerp(rig.renderZ, targetZ, interp);
      }

      // Smooth shortest-angle yaw turn
      const targetYaw = DIR_ANGLE[t.dir];
      let diff = targetYaw - rig.renderYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.renderYaw += diff * Math.min(1, clampedDt * 22);

      // Spawn warp animation vs active combat state
      if (t.spawnAnimTimer > 0) {
        rig.suspension.visible = false;
        rig.warpStar.visible = true;
        rig.warpStar.rotation.y += clampedDt * 9;
        rig.warpStar.rotation.x += clampedDt * 5;
        const pulse = 0.65 + Math.sin(this.clockTime * 22) * 0.25;
        rig.warpStar.scale.setScalar(pulse);
      } else {
        rig.suspension.visible = true;
        rig.warpStar.visible = false;
      }

      rig.root.position.set(rig.renderX, 0, rig.renderZ);
      rig.root.rotation.y = rig.renderYaw;

      if (t.tier !== rig.lastTier) {
        this.setRigTier(rig, t.tier);
      }

      // Boat pontoon & buoyant bobbing
      rig.boatGroup.visible = t.hasBoat;
      if (t.hasBoat) {
        rig.boatGroup.position.y = Math.sin(this.clockTime * 6) * 0.03;
      }

      // Hexagonal 3D Shield Dome
      rig.shieldMesh.visible = t.shieldTimer > 0 && t.spawnAnimTimer <= 0;
      if (rig.shieldMesh.visible) {
        rig.shieldMesh.rotation.y += clampedDt * 3.2;
        rig.shieldMesh.rotation.z += clampedDt * 1.8;
        const blink = t.shieldTimer < 2.0 ? Math.sin(this.clockTime * 28) > -0.2 : true;
        rig.shieldMesh.visible = blink;
      }

      // Enemy dynamic armor colors (Red treasure carrier, 4-HP Armor progression, Clock freeze!)
      if (!t.isPlayer) {
        this.updateEnemyArmorColor(rig, t, snapshot.freezeTimer > 0);
      }

      this.updateRigSpringPhysics(rig, clampedDt);
    }

    // Remove dead tank rigs
    for (const [id, rig] of this.tankRigs.entries()) {
      if (!activeTankIds.has(id)) {
        this.boardGroup.remove(rig.root);
        this.tankRigs.delete(id);
      }
    }

    // 4. Sync Bullets
    this.syncBullets(snapshot.bullets);

    // 5. Sync 3D Floating Power-Ups
    this.syncPowerUps(snapshot.powerUps, clampedDt);

    // 6. Process Combat Events (Recoil, 3D Brick Debris, Sparks, Explosions)
    for (const ev of events) {
      this.handleGameEvent(ev);
    }

    // 7. Animate Water Shimmer & Particles & Camera Shake
    this.waterMat.emissiveIntensity = 0.75 + Math.sin(this.clockTime * 3.8) * 0.3;
    this.updateParticles(clampedDt);
    this.applyCameraShake(clampedDt);

    this.renderer.render(this.scene, this.camera);
  }

  public renderShowcaseFrame(dt: number): void {
    this.clockTime += dt;
    const clampedDt = Math.min(dt, 0.05);
    this.updateShowcase(clampedDt);
    this.updateParticles(clampedDt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateShowcase(dt: number): void {
    this.showcaseGroup.rotation.y += dt * 0.45;
    this.showcaseFireTimer -= dt;
    if (this.showcaseFireTimer <= 0 && this.showcaseTanks.length > 0) {
      const idx = Math.random() < 0.5 ? 0 : 1;
      const rig = this.showcaseTanks[idx];
      // Trigger demo recoil on showcase tank!
      rig.barrelOffset = -0.62;
      rig.pitchVel = -5.0;
      rig.hullKick = -0.18;
      this.showcaseFireTimer = 1.6 + Math.random() * 0.9;
    }
    for (const rig of this.showcaseTanks) {
      this.updateRigSpringPhysics(rig, dt);
    }
  }

  private updateEnemyArmorColor(rig: TankRig, t: TankState, frozen: boolean): void {
    const flashRed = t.isRed && Math.sin(this.clockTime * 16) > -0.15;
    rig.redBeacon.visible = Boolean(t.isRed);
    if (rig.redBeacon.visible) {
      const s = 0.9 + Math.sin(this.clockTime * 12) * 0.14;
      rig.redBeacon.scale.setScalar(s);
    }

    if (flashRed) {
      rig.hullMat.color.setHex(0xff2a3c);
      rig.hullMat.emissive.setHex(0x550812);
      return;
    }

    if (frozen) {
      rig.hullMat.color.setHex(0x6ad8ff);
      rig.hullMat.emissive.setHex(0x103c58);
      return;
    }

    rig.hullMat.emissive.setHex(0x000000);
    if (t.enemyType === 'ARMOR') {
      // Classic 4-HP color shift: 4=Olive Green -> 3=Amber Gold -> 2=Teal Steel -> 1=Silver White
      if (t.hp >= 4) rig.hullMat.color.setHex(0x4c9442);
      else if (t.hp === 3) rig.hullMat.color.setHex(0xdba632);
      else if (t.hp === 2) rig.hullMat.color.setHex(0x4fa4b8);
      else rig.hullMat.color.setHex(0xe8eef5);
    } else if (t.enemyType === 'FAST') {
      rig.hullMat.color.setHex(0x62c5da);
    } else if (t.enemyType === 'POWER') {
      rig.hullMat.color.setHex(0xd68b45);
    } else {
      rig.hullMat.color.setHex(0xa8b3c2);
    }
  }

  private syncTerrain(snapshot: WorldSnapshot): void {
    // Shovel warning blink in last 3.5 seconds!
    const shovelWarningBlink =
      snapshot.shovelTimer > 0 &&
      snapshot.shovelTimer < 3.5 &&
      Math.floor(this.clockTime * 7) % 2 === 0;

    const hash = snapshot.grid.join('') + (shovelWarningBlink ? '_B1' : '_B0');
    if (hash === this.lastGridHash && shovelWarningBlink === this.lastShovelBlink) {
      return;
    }
    this.lastGridHash = hash;
    this.lastShovelBlink = shovelWarningBlink;

    const eagleWallSet = new Set(EAGLE_WALL_CELLS.map((c) => `${c.x},${c.y}`));
    const dummy = new THREE.Object3D();

    let brickIdx = 0;
    let steelIdx = 0;
    let waterIdx = 0;
    let forestIdx = 0;
    let iceIdx = 0;

    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        let tile = snapshot.grid[y * GRID_SIZE + x];
        if (tile === TileType.STEEL && shovelWarningBlink && eagleWallSet.has(`${x},${y}`)) {
          tile = TileType.BRICK;
        }

        const wx = x + 0.5;
        const wz = y + 0.5;

        if (tile === TileType.BRICK) {
          dummy.position.set(wx, 0.54, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.brickInst.setMatrixAt(brickIdx++, dummy.matrix);
        } else if (tile === TileType.STEEL) {
          dummy.position.set(wx, 0.58, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.steelBaseInst.setMatrixAt(steelIdx, dummy.matrix);

          dummy.position.set(wx, 1.2, wz);
          dummy.updateMatrix();
          this.steelCapInst.setMatrixAt(steelIdx, dummy.matrix);
          steelIdx++;
        } else if (tile === TileType.WATER) {
          dummy.position.set(wx, 0.04, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.waterInst.setMatrixAt(waterIdx++, dummy.matrix);
        } else if (tile === TileType.FOREST) {
          dummy.position.set(wx, 0.3, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.forestTrunkInst.setMatrixAt(forestIdx, dummy.matrix);

          dummy.position.set(wx, 1.22, wz);
          dummy.rotation.set(0, (x * 1.7 + y * 2.3) % Math.PI, 0);
          dummy.updateMatrix();
          this.forestCrownInst.setMatrixAt(forestIdx, dummy.matrix);
          forestIdx++;
        } else if (tile === TileType.ICE) {
          dummy.position.set(wx, 0.03, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.iceInst.setMatrixAt(iceIdx++, dummy.matrix);
        }
      }
    }

    this.brickInst.count = brickIdx;
    this.steelBaseInst.count = steelIdx;
    this.steelCapInst.count = steelIdx;
    this.waterInst.count = waterIdx;
    this.forestTrunkInst.count = forestIdx;
    this.forestCrownInst.count = forestIdx;
    this.iceInst.count = iceIdx;

    this.brickInst.instanceMatrix.needsUpdate = true;
    this.steelBaseInst.instanceMatrix.needsUpdate = true;
    this.steelCapInst.instanceMatrix.needsUpdate = true;
    this.waterInst.instanceMatrix.needsUpdate = true;
    this.forestTrunkInst.instanceMatrix.needsUpdate = true;
    this.forestCrownInst.instanceMatrix.needsUpdate = true;
    this.iceInst.instanceMatrix.needsUpdate = true;
  }

  private syncBullets(bullets: BulletState[]): void {
    const activeIds = new Set<string>();

    for (const b of bullets) {
      activeIds.add(b.id);
      let meshGroup = this.bulletMeshes.get(b.id);
      if (!meshGroup) {
        meshGroup = new THREE.Group();
        const heavy = b.tier >= 3;
        const shellMat = new THREE.MeshStandardMaterial({
          color: heavy ? 0xffaa22 : b.isPlayer ? 0xfff088 : 0xff6b6b,
          emissive: heavy ? 0xff5500 : b.isPlayer ? 0xd49b00 : 0xaa1111,
          roughness: 0.15,
          metalness: 0.8,
        });
        const shell = new THREE.Mesh(
          new THREE.CapsuleGeometry(heavy ? 0.17 : 0.13, heavy ? 0.34 : 0.22, 4, 8),
          shellMat
        );
        shell.rotation.x = Math.PI / 2;
        meshGroup.add(shell);
        this.boardGroup.add(meshGroup);
        this.bulletMeshes.set(b.id, meshGroup);
      }

      meshGroup.position.set(b.x, 0.92, b.y);
      meshGroup.rotation.y = DIR_ANGLE[b.dir];
    }

    for (const [id, mesh] of this.bulletMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.boardGroup.remove(mesh);
        this.bulletMeshes.delete(id);
      }
    }
  }

  private syncPowerUps(powerUps: PowerUpState[], dt: number): void {
    const activeIds = new Set<string>();

    for (const pu of powerUps) {
      activeIds.add(pu.id);
      let rig = this.powerUpRigs.get(pu.id);
      if (!rig) {
        rig = this.buildPowerUpRig(pu);
        this.boardGroup.add(rig.group);
        this.powerUpRigs.set(pu.id, rig);
      }

      rig.group.position.set(pu.x + 1, 0.65 + Math.sin(this.clockTime * 4.5) * 0.16, pu.y + 1);
      rig.group.rotation.y += dt * 2.2;

      // Blink when expiring (< 4.0s)
      if (pu.timer < 4.0) {
        rig.group.visible = Math.floor(this.clockTime * 10) % 2 === 0;
      } else {
        rig.group.visible = true;
      }
    }

    for (const [id, rig] of this.powerUpRigs.entries()) {
      if (!activeIds.has(id)) {
        this.boardGroup.remove(rig.group);
        this.powerUpRigs.delete(id);
      }
    }
  }

  private buildPowerUpRig(pu: PowerUpState): PowerUpRig {
    const group = new THREE.Group();

    const colorMap: Record<PowerUpKind, { main: number; label: string }> = {
      STAR: { main: 0xffd230, label: '★升星' },
      PISTOL: { main: 0xff4655, label: '🔫满级枪' },
      SHIP: { main: 0x19c8ff, label: '⛵装甲船' },
      SHIELD: { main: 0x5882ff, label: '🛡无敌罩' },
      BOMB: { main: 0xff6e2e, label: '💣全屏雷' },
      CLOCK: { main: 0x7ef9ff, label: '⏱定身钟' },
      SHOVEL: { main: 0xd99b26, label: '⛏钢墙锹' },
      TANK: { main: 0x42e66c, label: '🎖加一命' },
    };

    const cfg = colorMap[pu.kind];

    // 3D Floating Armored Supply Crate + Glowing Badge Texture on Top!
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#141b26';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#' + cfg.main.toString(16).padStart(6, '0');
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 112, 112);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.label, 64, 66);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const crateMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: cfg.main,
      emissiveIntensity: 0.24,
      roughness: 0.3,
      metalness: 0.5,
    });

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.72, 1.32), crateMat);
    box.castShadow = true;

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.96, 0.06, 8, 24),
      new THREE.MeshBasicMaterial({ color: cfg.main })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = -0.35;

    group.add(box, halo);
    return { id: pu.id, kind: pu.kind, group };
  }

  private handleGameEvent(ev: GameEvent): void {
    switch (ev.type) {
      case 'shoot': {
        const rig = this.tankRigs.get(ev.actorId);
        if (rig) {
          this.triggerTankRecoil(rig, ev.tier);
        }
        break;
      }
      case 'brick_hit': {
        const dirV = DIR_VEC3[ev.dir];
        for (const cell of ev.cells) {
          const cx = cell.x + 0.5;
          const cz = cell.y + 0.5;
          for (let i = 0; i < 5; i++) {
            this.spawnParticle({
              geo: this.cubeGeo,
              color: i % 2 === 0 ? 0xc24927 : 0x8f3117,
              x: cx + (Math.random() - 0.5) * 0.6,
              y: 0.4 + Math.random() * 0.6,
              z: cz + (Math.random() - 0.5) * 0.6,
              scale: 0.22 + Math.random() * 0.16,
              vx: dirV.x * (2.2 + Math.random() * 3) + (Math.random() - 0.5) * 5,
              vy: 3.5 + Math.random() * 4.5,
              vz: dirV.z * (2.2 + Math.random() * 3) + (Math.random() - 0.5) * 5,
              gravity: 16,
              life: 0.55 + Math.random() * 0.25,
              scaleGrow: -0.4,
              bounce: true,
            });
          }
        }
        break;
      }
      case 'steel_hit': {
        const count = ev.destroyed ? 12 : 6;
        for (let i = 0; i < count; i++) {
          this.spawnParticle({
            geo: this.cubeGeo,
            color: ev.destroyed ? 0xdbe6f2 : 0xffcc44,
            emissive: ev.destroyed ? 0x334455 : 0xff8800,
            x: ev.x,
            y: 0.85,
            z: ev.y,
            scale: ev.destroyed ? 0.24 : 0.13,
            vx: (Math.random() - 0.5) * 8,
            vy: 3 + Math.random() * 5,
            vz: (Math.random() - 0.5) * 8,
            gravity: 15,
            life: 0.35 + Math.random() * 0.2,
            scaleGrow: -0.5,
            bounce: true,
          });
        }
        break;
      }
      case 'bullet_clash': {
        for (let i = 0; i < 7; i++) {
          this.spawnParticle({
            geo: this.sphereGeo,
            color: 0xffee77,
            emissive: 0xffaa00,
            x: ev.x,
            y: 0.9,
            z: ev.y,
            scale: 0.18,
            vx: (Math.random() - 0.5) * 7,
            vy: 2 + Math.random() * 4,
            vz: (Math.random() - 0.5) * 7,
            gravity: 10,
            life: 0.26,
            scaleGrow: -0.5,
            bounce: false,
          });
        }
        break;
      }
      case 'tank_hit': {
        for (let i = 0; i < (ev.boatBroken ? 12 : 7); i++) {
          this.spawnParticle({
            geo: this.cubeGeo,
            color: ev.boatBroken ? 0x19c8ff : 0xffbb33,
            emissive: ev.boatBroken ? 0x085588 : 0xcc5500,
            x: ev.x,
            y: 0.75,
            z: ev.y,
            scale: ev.boatBroken ? 0.24 : 0.16,
            vx: (Math.random() - 0.5) * 8,
            vy: 3.5 + Math.random() * 4,
            vz: (Math.random() - 0.5) * 8,
            gravity: 15,
            life: 0.42,
            scaleGrow: -0.4,
            bounce: true,
          });
        }
        break;
      }
      case 'tank_explode': {
        this.spawnExplosion3D(ev.x, ev.y, ev.isPlayer ? 0xffbb22 : 0xff5522, 1.0);
        this.addCameraShake(ev.isPlayer ? 0.55 : 0.34);
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(ev.isPlayer ? [40, 30, 60] : 38);
        }
        break;
      }
      case 'base_destroy': {
        this.spawnExplosion3D(ev.x, ev.y, 0xff3300, 1.8);
        this.addCameraShake(1.1);
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([80, 40, 120]);
        }
        break;
      }
      case 'powerup_pickup': {
        // Celebratory rising energy ring
        const ring = new THREE.Mesh(
          this.ringGeo,
          new THREE.MeshBasicMaterial({ color: 0xffe055, transparent: true, opacity: 0.9 })
        );
        ring.position.set(ev.x, 0.5, ev.y);
        ring.rotation.x = Math.PI / 2;
        this.scene.add(ring);
        this.particles.push({
          mesh: ring,
          vx: 0,
          vy: 3.5,
          vz: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          gravity: 0,
          life: 0.48,
          maxLife: 0.48,
          scaleGrow: 4.5,
          bounce: false,
        });
        break;
      }
    }
  }

  private spawnExplosion3D(wx: number, wz: number, coreColor: number, scaleMul: number): void {
    // Central fireball
    this.spawnParticle({
      geo: this.sphereGeo,
      color: 0xfff0aa,
      emissive: coreColor,
      x: wx,
      y: 0.8,
      z: wz,
      scale: 1.1 * scaleMul,
      vx: 0,
      vy: 1.2,
      vz: 0,
      gravity: 0,
      life: 0.36,
      scaleGrow: 4.2,
      bounce: false,
    });

    // Ground shockwave ring
    const wave = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({ color: coreColor, transparent: true, opacity: 0.85 })
    );
    wave.position.set(wx, 0.15, wz);
    wave.rotation.x = Math.PI / 2;
    wave.scale.setScalar(0.7 * scaleMul);
    this.scene.add(wave);
    this.particles.push({
      mesh: wave,
      vx: 0,
      vy: 0.1,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      gravity: 0,
      life: 0.42,
      maxLife: 0.42,
      scaleGrow: 6.5 * scaleMul,
      bounce: false,
    });

    // Flying 3D armor & track fragments
    const count = Math.round(16 * scaleMul);
    for (let i = 0; i < count; i++) {
      this.spawnParticle({
        geo: this.cubeGeo,
        color: i % 3 === 0 ? coreColor : i % 2 === 0 ? 0x323a46 : 0x8a95a5,
        emissive: i % 3 === 0 ? 0x882200 : 0x000000,
        x: wx + (Math.random() - 0.5) * 0.9,
        y: 0.5 + Math.random() * 0.7,
        z: wz + (Math.random() - 0.5) * 0.9,
        scale: (0.22 + Math.random() * 0.24) * scaleMul,
        vx: (Math.random() - 0.5) * 12 * scaleMul,
        vy: (4.5 + Math.random() * 7) * scaleMul,
        vz: (Math.random() - 0.5) * 12 * scaleMul,
        gravity: 18,
        life: 0.65 + Math.random() * 0.35,
        scaleGrow: -0.3,
        bounce: true,
      });
    }
  }

  private spawnParticle(opts: {
    geo: THREE.BufferGeometry;
    color: number;
    emissive?: number;
    x: number;
    y: number;
    z: number;
    scale: number;
    vx: number;
    vy: number;
    vz: number;
    gravity: number;
    life: number;
    scaleGrow: number;
    bounce: boolean;
  }): void {
    const mat = new THREE.MeshStandardMaterial({
      color: opts.color,
      emissive: opts.emissive ?? 0x000000,
      roughness: 0.45,
      transparent: true,
      opacity: 1,
    });
    const mesh = new THREE.Mesh(opts.geo, mat);
    mesh.position.set(opts.x, opts.y, opts.z);
    mesh.scale.setScalar(opts.scale);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      vx: opts.vx,
      vy: opts.vy,
      vz: opts.vz,
      rx: (Math.random() - 0.5) * 14,
      ry: (Math.random() - 0.5) * 14,
      rz: (Math.random() - 0.5) * 14,
      gravity: opts.gravity,
      life: opts.life,
      maxLife: opts.life,
      scaleGrow: opts.scaleGrow,
      bounce: opts.bounce,
    });
  }

  private updateParticles(dt: number): void {
    const alive: Particle3D[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        continue;
      }

      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;

      if (p.bounce && p.mesh.position.y < 0.12) {
        p.mesh.position.y = 0.12;
        p.vy = Math.abs(p.vy) * 0.42;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }

      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;
      p.mesh.rotation.z += p.rz * dt;

      if (p.scaleGrow !== 0) {
        const s = Math.max(0.02, p.mesh.scale.x + p.scaleGrow * dt);
        p.mesh.scale.setScalar(s);
      }

      const ratio = Math.max(0, p.life / p.maxLife);
      const mat = p.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.min(1, ratio * 1.35);
      alive.push(p);
    }
    this.particles = alive;
  }

  private addCameraShake(amount: number): void {
    this.shakeIntensity = Math.min(1.3, this.shakeIntensity + amount);
  }

  private applyCameraShake(dt: number): void {
    if (this.isShowcase) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.positionCamera(w, h);

    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.z += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.4);
    }
  }
}
