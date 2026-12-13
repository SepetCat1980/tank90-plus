import { buildStageEnemyQueue, buildStageGrid, EAGLE_WALL_CELLS, TOTAL_STAGES } from './maps';
import {
  BulletState,
  Direction,
  EnemyType,
  GameEvent,
  GRID_SIZE,
  PlayerInput,
  PowerUpKind,
  PowerUpState,
  TANK_SIZE,
  TankState,
  TileType,
  WorldSnapshot,
} from './types';

const DIR_VEC: Record<Direction, { dx: number; dy: number }> = {
  UP: { dx: 0, dy: -1 },
  DOWN: { dx: 0, dy: 1 },
  LEFT: { dx: -1, dy: 0 },
  RIGHT: { dx: 1, dy: 0 },
};

const ALL_DIRS: Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

const POWERUP_POOL: PowerUpKind[] = [
  'STAR',
  'STAR',
  'PISTOL',
  'SHIP',
  'SHIELD',
  'BOMB',
  'CLOCK',
  'SHOVEL',
  'TANK',
];

const ENEMY_SPAWN_POINTS = [
  { x: 12, y: 0 },
  { x: 0, y: 0 },
  { x: 24, y: 0 },
];

const PLAYER_SPAWN_POINTS: Record<1 | 2, { x: number; y: number }> = {
  1: { x: 8, y: 24 },
  2: { x: 16, y: 24 },
};

export class GameEngine {
  public state: WorldSnapshot;
  private pendingEvents: GameEvent[] = [];
  private nextEntityId = 1;
  private enemySpawnCooldown = 0.6;
  private enemySpawnIndex = 0;
  private enemySpawnedCount = 0;
  private stageClearDelay = -1;
  private inputs: Record<1 | 2, PlayerInput> = {
    1: { dir: null, fire: false },
    2: { dir: null, fire: false },
  };

  constructor(mode: 'SINGLE' | 'COOP' = 'SINGLE', startStage = 1) {
    this.state = {
      tick: 0,
      mode,
      phase: 'STAGE_INTRO',
      phaseTimer: 1.5,
      stage: startStage,
      totalStages: TOTAL_STAGES,
      grid: buildStageGrid(startStage),
      players: [],
      enemies: [],
      bullets: [],
      powerUps: [],
      enemiesRemainingQueue: [],
      freezeTimer: 0,
      shovelTimer: 0,
      eagleAlive: true,
      paused: false,
    };
    this.initPlayers(mode);
    this.loadStage(startStage, true);
  }

  private genId(prefix: string): string {
    return `${prefix}_${this.nextEntityId++}`;
  }

  private emit(ev: GameEvent): void {
    this.pendingEvents.push(ev);
  }

  public setModeAndRestart(mode: 'SINGLE' | 'COOP', startStage = 1): void {
    this.state.mode = mode;
    this.pendingEvents = [];
    this.initPlayers(mode);
    this.loadStage(startStage, true);
  }

  private initPlayers(mode: 'SINGLE' | 'COOP'): void {
    const createPlayer = (slot: 1 | 2): TankState => ({
      id: `p${slot}`,
      isPlayer: true,
      playerSlot: slot,
      x: PLAYER_SPAWN_POINTS[slot].x,
      y: PLAYER_SPAWN_POINTS[slot].y,
      dir: 'UP',
      hp: 1,
      maxHp: 1,
      tier: 0,
      hasBoat: false,
      shieldTimer: 4.0,
      slideTimer: 0,
      fireCooldown: 0,
      alive: true,
      respawnTimer: 0,
      lives: 3,
      score: 0,
      kills: 0,
      spawnAnimTimer: 0.7,
    });

    this.state.players = mode === 'COOP' ? [createPlayer(1), createPlayer(2)] : [createPlayer(1)];
  }

  public loadStage(stageNumber: number, isFreshStart = false): void {
    const clampedStage = Math.max(1, Math.min(TOTAL_STAGES, stageNumber));
    this.state.stage = clampedStage;
    this.state.grid = buildStageGrid(clampedStage);
    this.state.enemies = [];
    this.state.bullets = [];
    this.state.powerUps = [];
    this.state.enemiesRemainingQueue = buildStageEnemyQueue(clampedStage);
    this.state.freezeTimer = 0;
    this.state.shovelTimer = 0;
    this.state.eagleAlive = true;
    this.state.phase = 'STAGE_INTRO';
    this.state.phaseTimer = 1.4;
    this.enemySpawnCooldown = 0.5;
    this.enemySpawnIndex = 0;
    this.enemySpawnedCount = 0;
    this.stageClearDelay = -1;

    for (const p of this.state.players) {
      const slot = p.playerSlot || 1;
      if (isFreshStart || p.alive || p.lives > 0) {
        if (!p.alive && p.lives > 0 && !isFreshStart) {
          p.lives -= 1;
        }
        p.alive = true;
        p.respawnTimer = 0;
        p.x = PLAYER_SPAWN_POINTS[slot].x;
        p.y = PLAYER_SPAWN_POINTS[slot].y;
        p.dir = 'UP';
        p.shieldTimer = 4.0;
        p.slideTimer = 0;
        p.fireCooldown = 0;
        p.spawnAnimTimer = 0.7;
      }
    }

    this.emit({ type: 'stage_start', stage: clampedStage });
  }

  public setPlayerInput(slot: 1 | 2, input: PlayerInput): void {
    const prevBorrow = this.inputs[slot].borrowLife;
    this.inputs[slot] = {
      dir: input.dir,
      fire: input.fire,
      borrowLife: input.borrowLife || prevBorrow,
    };
  }

  public step(dt: number): GameEvent[] {
    this.pendingEvents = [];
    if (this.state.paused) return this.pendingEvents;

    const clampedDt = Math.min(dt, 0.05);
    this.state.tick++;

    if (this.state.phase === 'STAGE_INTRO') {
      this.state.phaseTimer -= clampedDt;
      if (this.state.phaseTimer <= 0) {
        this.state.phase = 'PLAYING';
      }
      return this.pendingEvents;
    }

    if (this.state.phase === 'STAGE_CLEAR') {
      this.state.phaseTimer -= clampedDt;
      if (this.state.phaseTimer <= 0) {
        if (this.state.stage >= TOTAL_STAGES) {
          this.state.phase = 'VICTORY';
        } else {
          this.loadStage(this.state.stage + 1, false);
        }
      }
      return this.pendingEvents;
    }

    if (this.state.phase !== 'PLAYING') {
      return this.pendingEvents;
    }

    // Update global timers
    if (this.state.freezeTimer > 0) {
      this.state.freezeTimer = Math.max(0, this.state.freezeTimer - clampedDt);
    }

    if (this.state.shovelTimer > 0) {
      this.state.shovelTimer -= clampedDt;
      if (this.state.shovelTimer <= 0) {
        this.state.shovelTimer = 0;
        this.setEagleWallType(TileType.BRICK);
      }
    }

    // Spawn enemies
    this.updateEnemySpawner(clampedDt);

    // Update players
    for (const p of this.state.players) {
      this.updatePlayer(p, clampedDt);
    }

    // Update enemies
    for (const e of this.state.enemies) {
      if (e.alive) {
        this.updateEnemy(e, clampedDt);
      }
    }

    // Update bullets
    this.updateBullets(clampedDt);

    // Cleanup dead enemies
    this.state.enemies = this.state.enemies.filter((e) => e.alive);

    // Update power-ups (ONLY players can pick them up!)
    this.updatePowerUps(clampedDt);

    // Check victory / defeat conditions
    if (!this.state.eagleAlive) {
      this.state.phase = 'GAME_OVER';
      this.state.phaseTimer = 3.0;
      return this.pendingEvents;
    }

    const anyPlayerAliveOrHasLife = this.state.players.some((p) => p.alive || p.lives > 0);
    if (!anyPlayerAliveOrHasLife) {
      this.state.phase = 'GAME_OVER';
      this.state.phaseTimer = 3.0;
      return this.pendingEvents;
    }

    if (this.state.enemiesRemainingQueue.length === 0 && this.state.enemies.length === 0) {
      if (this.stageClearDelay < 0) {
        this.stageClearDelay = 2.0;
      } else {
        this.stageClearDelay -= clampedDt;
        if (this.stageClearDelay <= 0) {
          this.state.phase = 'STAGE_CLEAR';
          this.state.phaseTimer = 2.6;
          this.emit({ type: 'stage_clear', stage: this.state.stage });
        }
      }
    }

    return this.pendingEvents;
  }

  private setEagleWallType(tile: TileType): void {
    for (const cell of EAGLE_WALL_CELLS) {
      const idx = cell.y * GRID_SIZE + cell.x;
      if (this.state.grid[idx] !== TileType.BASE && this.state.grid[idx] !== TileType.BASE_DEAD) {
        this.state.grid[idx] = tile;
      }
    }
  }

  private updateEnemySpawner(dt: number): void {
    if (this.state.enemiesRemainingQueue.length === 0) return;
    const maxConcurrent = this.state.mode === 'COOP' ? 6 : 4;
    if (this.state.enemies.length >= maxConcurrent) return;

    this.enemySpawnCooldown -= dt;
    if (this.enemySpawnCooldown > 0) return;

    // Try spawn points in round-robin order
    for (let attempt = 0; attempt < ENEMY_SPAWN_POINTS.length; attempt++) {
      const spIdx = (this.enemySpawnIndex + attempt) % ENEMY_SPAWN_POINTS.length;
      const sp = ENEMY_SPAWN_POINTS[spIdx];
      if (!this.isTankAreaOccupied(sp.x, sp.y, null)) {
        const type = this.state.enemiesRemainingQueue.shift()!;
        this.enemySpawnIndex = (spIdx + 1) % ENEMY_SPAWN_POINTS.length;
        this.enemySpawnedCount++;

        // Enemies #4, #8, #11, #15, #18 are red flashing treasure carriers!
        const isRed = [4, 8, 11, 15, 18].includes(this.enemySpawnedCount);
        const maxHp = type === 'ARMOR' ? 4 : 1;

        const enemy: TankState = {
          id: this.genId('e'),
          isPlayer: false,
          enemyType: type,
          x: sp.x,
          y: sp.y,
          dir: 'DOWN',
          hp: maxHp,
          maxHp,
          tier: type === 'POWER' ? 1 : 0,
          hasBoat: false,
          shieldTimer: 0,
          slideTimer: 0,
          fireCooldown: 0.8,
          alive: true,
          respawnTimer: 0,
          lives: 0,
          score: 0,
          kills: 0,
          isRed,
          aiTurnTimer: 0.9 + Math.random() * 1.4,
          aiShootTimer: 0.5 + Math.random() * 1.1,
          spawnAnimTimer: 0.85,
        };
        this.state.enemies.push(enemy);
        this.enemySpawnCooldown = this.state.mode === 'COOP' ? 1.9 : 2.5;
        return;
      }
    }
    this.enemySpawnCooldown = 0.5;
  }

  private updatePlayer(p: TankState, dt: number): void {
    const slot = p.playerSlot || 1;
    const input = this.inputs[slot];

    if (!p.alive) {
      if (p.lives > 0) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.lives -= 1;
          this.respawnPlayerTank(p);
        }
      } else if (this.state.mode === 'COOP' && input.borrowLife) {
        // Borrow life from teammate!
        input.borrowLife = false;
        const mate = this.state.players.find((other) => other.playerSlot !== slot);
        if (mate && mate.lives > 0) {
          mate.lives -= 1;
          this.respawnPlayerTank(p);
          this.emit({ type: 'borrow_life', fromSlot: mate.playerSlot!, toSlot: slot });
        }
      } else {
        input.borrowLife = false;
      }
      return;
    }

    input.borrowLife = false;

    if (p.spawnAnimTimer > 0) {
      p.spawnAnimTimer = Math.max(0, p.spawnAnimTimer - dt);
      return;
    }

    if (p.shieldTimer > 0) {
      p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    }
    if (p.fireCooldown > 0) {
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    }

    const baseSpeed = 5.8 + (p.tier >= 1 ? 0.45 : 0); // Sub-tiles/sec
    const onIce = this.isTankOnTile(p.x, p.y, TileType.ICE);

    if (input.dir) {
      if (input.dir !== p.dir) {
        this.alignTankOnTurn(p, p.dir, input.dir);
        p.dir = input.dir;
      }
      this.moveTankWithCornerAssist(p, p.dir, baseSpeed * dt);
      if (onIce) {
        p.slideTimer = 0.32;
      }
    } else if (p.slideTimer > 0 && onIce) {
      p.slideTimer = Math.max(0, p.slideTimer - dt);
      this.moveTankWithCornerAssist(p, p.dir, baseSpeed * 0.7 * dt);
    } else {
      p.slideTimer = 0;
    }

    if (input.fire && p.fireCooldown <= 0) {
      this.tryFireBullet(p);
    }
  }

  private respawnPlayerTank(p: TankState): void {
    const slot = p.playerSlot || 1;
    p.alive = true;
    p.x = PLAYER_SPAWN_POINTS[slot].x;
    p.y = PLAYER_SPAWN_POINTS[slot].y;
    p.dir = 'UP';
    p.hp = 1;
    p.tier = 0;
    p.hasBoat = false;
    p.shieldTimer = 4.0;
    p.slideTimer = 0;
    p.fireCooldown = 0;
    p.spawnAnimTimer = 0.7;
  }

  private updateEnemy(e: TankState, dt: number): void {
    if (e.spawnAnimTimer > 0) {
      e.spawnAnimTimer = Math.max(0, e.spawnAnimTimer - dt);
      return;
    }

    if (e.fireCooldown > 0) {
      e.fireCooldown = Math.max(0, e.fireCooldown - dt);
    }

    // Frozen by Clock power-up!
    if (this.state.freezeTimer > 0) {
      return;
    }

    let speed = 4.2;
    if (e.enemyType === 'FAST') speed = 6.8;
    else if (e.enemyType === 'POWER') speed = 4.7;
    else if (e.enemyType === 'ARMOR') speed = 3.7;

    e.aiTurnTimer = (e.aiTurnTimer ?? 1.0) - dt;
    const moved = this.moveTankWithCornerAssist(e, e.dir, speed * dt);

    if (!moved || e.aiTurnTimer <= 0) {
      // Biased toward moving DOWN / toward Eagle base as battle progresses
      const pickRoll = Math.random();
      let nextDir: Direction;
      if (pickRoll < 0.42) {
        nextDir = 'DOWN';
      } else if (pickRoll < 0.78) {
        // Aim horizontally toward eagle center x=12
        nextDir = e.x < 11 ? 'RIGHT' : e.x > 13 ? 'LEFT' : ALL_DIRS[Math.floor(Math.random() * 4)];
      } else {
        nextDir = ALL_DIRS[Math.floor(Math.random() * 4)];
      }
      if (nextDir !== e.dir) {
        this.alignTankOnTurn(e, e.dir, nextDir);
        e.dir = nextDir;
      }
      e.aiTurnTimer = moved ? 0.8 + Math.random() * 1.6 : 0.25 + Math.random() * 0.6;
    }

    e.aiShootTimer = (e.aiShootTimer ?? 0.8) - dt;
    if (e.aiShootTimer <= 0 && e.fireCooldown <= 0) {
      this.tryFireBullet(e);
      e.aiShootTimer = e.enemyType === 'POWER' ? 0.45 + Math.random() * 0.75 : 0.75 + Math.random() * 1.3;
    }
  }

  /**
   * Snaps perpendicular coordinate to nearest 1.0 sub-tile grid line when turning 90 degrees,
   * just like authentic FC Battle City, so turns never snag on half-brick edges.
   */
  private alignTankOnTurn(tank: TankState, oldDir: Direction, newDir: Direction): void {
    const wasVertical = oldDir === 'UP' || oldDir === 'DOWN';
    const nowVertical = newDir === 'UP' || newDir === 'DOWN';
    if (wasVertical === nowVertical) return;

    if (nowVertical) {
      // Snap X
      const snappedX = Math.round(tank.x);
      if (Math.abs(snappedX - tank.x) <= 0.58 && this.canTankOccupy(tank, snappedX, tank.y)) {
        tank.x = snappedX;
      }
    } else {
      // Snap Y
      const snappedY = Math.round(tank.y);
      if (Math.abs(snappedY - tank.y) <= 0.58 && this.canTankOccupy(tank, tank.x, snappedY)) {
        tank.y = snappedY;
      }
    }
  }

  /**
   * Moves tank along `dir`, automatically sliding perpendicular axis into an adjacent open corridor
   * if within 0.55 sub-tiles of an opening (essential for silky-smooth mobile D-pad control).
   */
  private moveTankWithCornerAssist(tank: TankState, dir: Direction, dist: number): boolean {
    const { dx, dy } = DIR_VEC[dir];
    const nx = Math.max(0, Math.min(GRID_SIZE - TANK_SIZE, tank.x + dx * dist));
    const ny = Math.max(0, Math.min(GRID_SIZE - TANK_SIZE, tank.y + dy * dist));

    if (this.canTankOccupy(tank, nx, ny)) {
      const changed = Math.abs(nx - tank.x) > 1e-4 || Math.abs(ny - tank.y) > 1e-4;
      tank.x = nx;
      tank.y = ny;
      return changed;
    }

    // Corner assist: check if snapping the perpendicular axis opens the path!
    if (dx !== 0) {
      const snapY = Math.round(tank.y);
      if (Math.abs(snapY - tank.y) <= 0.55 && this.canTankOccupy(tank, nx, snapY)) {
        tank.y = snapY;
        tank.x = nx;
        return true;
      }
    } else if (dy !== 0) {
      const snapX = Math.round(tank.x);
      if (Math.abs(snapX - tank.x) <= 0.55 && this.canTankOccupy(tank, snapX, ny)) {
        tank.x = snapX;
        tank.y = ny;
        return true;
      }
    }

    // Clamp flush against the obstacle boundary
    const halfStepX = Math.max(0, Math.min(GRID_SIZE - TANK_SIZE, tank.x + dx * dist * 0.35));
    const halfStepY = Math.max(0, Math.min(GRID_SIZE - TANK_SIZE, tank.y + dy * dist * 0.35));
    if (this.canTankOccupy(tank, halfStepX, halfStepY)) {
      const changed = Math.abs(halfStepX - tank.x) > 1e-4 || Math.abs(halfStepY - tank.y) > 1e-4;
      tank.x = halfStepX;
      tank.y = halfStepY;
      return changed;
    }

    return false;
  }

  private canTankOccupy(tank: TankState, nx: number, ny: number): boolean {
    const eps = 0.04;
    const minX = Math.floor(nx + eps);
    const maxX = Math.floor(nx + TANK_SIZE - eps);
    const minY = Math.floor(ny + eps);
    const maxY = Math.floor(ny + TANK_SIZE - eps);

    // Cells currently overlapped by tank (used so a tank whose boat breaks on water can drive OUT)
    const curMinX = Math.floor(tank.x + eps);
    const curMaxX = Math.floor(tank.x + TANK_SIZE - eps);
    const curMinY = Math.floor(tank.y + eps);
    const curMaxY = Math.floor(tank.y + TANK_SIZE - eps);

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (cx < 0 || cx >= GRID_SIZE || cy < 0 || cy >= GRID_SIZE) return false;
        const t = this.state.grid[cy * GRID_SIZE + cx];
        if (
          t === TileType.BRICK ||
          t === TileType.STEEL ||
          t === TileType.BASE ||
          t === TileType.BASE_DEAD
        ) {
          return false;
        }
        if (t === TileType.WATER && !tank.hasBoat) {
          const alreadyInThisWaterCell =
            cx >= curMinX && cx <= curMaxX && cy >= curMinY && cy <= curMaxY;
          if (!alreadyInThisWaterCell) {
            return false;
          }
        }
      }
    }

    // Check against other active tanks (allow moving away if currently overlapping)
    const allTanks = [...this.state.players, ...this.state.enemies];
    for (const other of allTanks) {
      if (other.id === tank.id || !other.alive) continue;
      const overlapNew =
        nx < other.x + TANK_SIZE - 0.08 &&
        nx + TANK_SIZE - 0.08 > other.x &&
        ny < other.y + TANK_SIZE - 0.08 &&
        ny + TANK_SIZE - 0.08 > other.y;
      if (overlapNew) {
        const curDist = Math.hypot(tank.x - other.x, tank.y - other.y);
        const newDist = Math.hypot(nx - other.x, ny - other.y);
        if (newDist < curDist - 1e-4) {
          return false;
        }
      }
    }

    return true;
  }

  private isTankAreaOccupied(x: number, y: number, ignoreId: string | null): boolean {
    const allTanks = [...this.state.players, ...this.state.enemies];
    for (const t of allTanks) {
      if (!t.alive || t.id === ignoreId) continue;
      if (
        x < t.x + TANK_SIZE - 0.05 &&
        x + TANK_SIZE - 0.05 > t.x &&
        y < t.y + TANK_SIZE - 0.05 &&
        y + TANK_SIZE - 0.05 > t.y
      ) {
        return true;
      }
    }
    return false;
  }

  private isTankOnTile(x: number, y: number, tile: TileType): boolean {
    const cx = Math.floor(x + 1);
    const cy = Math.floor(y + 1);
    if (cx < 0 || cx >= GRID_SIZE || cy < 0 || cy >= GRID_SIZE) return false;
    return this.state.grid[cy * GRID_SIZE + cx] === tile;
  }

  private tryFireBullet(tank: TankState): void {
    const maxBullets = tank.isPlayer && tank.tier >= 2 ? 2 : 1;
    const activeCount = this.state.bullets.filter((b) => b.ownerId === tank.id).length;
    if (activeCount >= maxBullets) return;

    let speed = 13.5;
    if (tank.isPlayer) {
      if (tank.tier === 1) speed = 20.0;
      else if (tank.tier === 2) speed = 21.5;
      else if (tank.tier >= 3) speed = 24.0;
    } else {
      if (tank.enemyType === 'POWER') speed = 20.5;
      else if (tank.enemyType === 'ARMOR') speed = 15.0;
    }

    const { dx, dy } = DIR_VEC[tank.dir];
    const startX = tank.x + 1.0 + dx * 0.95;
    const startY = tank.y + 1.0 + dy * 0.95;

    const bullet: BulletState = {
      id: this.genId('b'),
      ownerId: tank.id,
      isPlayer: tank.isPlayer,
      playerSlot: tank.playerSlot,
      x: startX,
      y: startY,
      dir: tank.dir,
      speed,
      tier: tank.tier,
    };

    this.state.bullets.push(bullet);
    tank.fireCooldown = tank.isPlayer ? (tank.tier >= 2 ? 0.17 : 0.26) : 0.55;

    this.emit({
      type: 'shoot',
      actorId: tank.id,
      isPlayer: tank.isPlayer,
      x: startX,
      y: startY,
      dir: tank.dir,
      tier: tank.tier,
    });
  }

  private updateBullets(dt: number): void {
    const deadBulletIds = new Set<string>();

    // Advance bullets
    for (const b of this.state.bullets) {
      const { dx, dy } = DIR_VEC[b.dir];
      b.x += dx * b.speed * dt;
      b.y += dy * b.speed * dt;

      if (b.x < 0 || b.x >= GRID_SIZE || b.y < 0 || b.y >= GRID_SIZE) {
        deadBulletIds.add(b.id);
        this.emit({
          type: 'steel_hit',
          cells: [],
          x: Math.max(0, Math.min(GRID_SIZE, b.x)),
          y: Math.max(0, Math.min(GRID_SIZE, b.y)),
          destroyed: false,
        });
        continue;
      }

      // Terrain collision across the 2-subtile corridor width
      if (this.checkBulletTerrainHit(b)) {
        deadBulletIds.add(b.id);
      }
    }

    // Bullet vs Bullet clash (Player vs Enemy)
    for (let i = 0; i < this.state.bullets.length; i++) {
      const b1 = this.state.bullets[i];
      if (deadBulletIds.has(b1.id)) continue;
      for (let j = i + 1; j < this.state.bullets.length; j++) {
        const b2 = this.state.bullets[j];
        if (deadBulletIds.has(b2.id)) continue;
        if (b1.isPlayer === b2.isPlayer) continue;

        if (Math.abs(b1.x - b2.x) < 0.65 && Math.abs(b1.y - b2.y) < 0.65) {
          deadBulletIds.add(b1.id);
          deadBulletIds.add(b2.id);
          this.emit({
            type: 'bullet_clash',
            x: (b1.x + b2.x) * 0.5,
            y: (b1.y + b2.y) * 0.5,
          });
          break;
        }
      }
    }

    // Bullet vs Tanks (Strictly NO friendly fire / NO freezing teammate!)
    for (const b of this.state.bullets) {
      if (deadBulletIds.has(b.id)) continue;

      if (b.isPlayer) {
        // Check against enemies
        for (const e of this.state.enemies) {
          if (!e.alive || e.spawnAnimTimer > 0) continue;
          if (this.isPointInTank(b.x, b.y, e)) {
            deadBulletIds.add(b.id);
            this.handleEnemyHit(e, b);
            break;
          }
        }
      } else {
        // Check against players
        for (const p of this.state.players) {
          if (!p.alive || p.spawnAnimTimer > 0) continue;
          if (this.isPointInTank(b.x, b.y, p)) {
            deadBulletIds.add(b.id);
            this.handlePlayerHit(p);
            break;
          }
        }
      }
    }

    if (deadBulletIds.size > 0) {
      this.state.bullets = this.state.bullets.filter((b) => !deadBulletIds.has(b.id));
    }
  }

  private isPointInTank(px: number, py: number, tank: TankState): boolean {
    const pad = 0.22;
    return (
      px >= tank.x - pad &&
      px <= tank.x + TANK_SIZE + pad &&
      py >= tank.y - pad &&
      py <= tank.y + TANK_SIZE + pad
    );
  }

  private checkBulletTerrainHit(b: BulletState): boolean {
    const isVert = b.dir === 'UP' || b.dir === 'DOWN';
    const leadCell = isVert ? Math.floor(b.y) : Math.floor(b.x);
    const perpCoord = isVert ? b.x : b.y;
    const p0 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(perpCoord - 0.42)));
    const p1 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(perpCoord + 0.42)));
    const perps = p0 === p1 ? [p0] : [p0, p1];

    const coords: Array<{ x: number; y: number }> = perps.map((p) =>
      isVert ? { x: p, y: leadCell } : { x: leadCell, y: p }
    );

    let hitAnySolid = false;
    const destroyedBricks: Array<{ x: number; y: number }> = [];
    const hitSteels: Array<{ x: number; y: number }> = [];
    let steelDestroyed = false;

    for (const c of coords) {
      if (c.x < 0 || c.x >= GRID_SIZE || c.y < 0 || c.y >= GRID_SIZE) continue;
      const idx = c.y * GRID_SIZE + c.x;
      const t = this.state.grid[idx];

      if (t === TileType.BASE) {
        this.destroyEagleBase();
        return true;
      }
      if (t === TileType.BASE_DEAD) {
        return true;
      }
      if (t === TileType.BRICK) {
        hitAnySolid = true;
        this.state.grid[idx] = TileType.EMPTY;
        destroyedBricks.push(c);
      } else if (t === TileType.STEEL) {
        hitAnySolid = true;
        hitSteels.push(c);
        if (b.tier >= 3) {
          this.state.grid[idx] = TileType.EMPTY;
          steelDestroyed = true;
        }
      }
    }

    // Tier 3 (3-star or Pistol) destroys an extra layer of brick depth!
    if (hitAnySolid && b.tier >= 3 && destroyedBricks.length > 0) {
      const step = b.dir === 'DOWN' || b.dir === 'RIGHT' ? 1 : -1;
      const nextLead = leadCell + step;
      if (nextLead >= 0 && nextLead < GRID_SIZE) {
        for (const p of perps) {
          const cx = isVert ? p : nextLead;
          const cy = isVert ? nextLead : p;
          const idx = cy * GRID_SIZE + cx;
          if (this.state.grid[idx] === TileType.BRICK) {
            this.state.grid[idx] = TileType.EMPTY;
            destroyedBricks.push({ x: cx, y: cy });
          }
        }
      }
    }

    if (destroyedBricks.length > 0) {
      this.emit({
        type: 'brick_hit',
        cells: destroyedBricks,
        x: b.x,
        y: b.y,
        dir: b.dir,
      });
    }
    if (hitSteels.length > 0) {
      this.emit({
        type: 'steel_hit',
        cells: hitSteels,
        x: b.x,
        y: b.y,
        destroyed: steelDestroyed,
      });
    }

    return hitAnySolid;
  }

  private destroyEagleBase(): void {
    if (!this.state.eagleAlive) return;
    this.state.eagleAlive = false;
    const baseCells = [
      { x: 12, y: 24 },
      { x: 13, y: 24 },
      { x: 12, y: 25 },
      { x: 13, y: 25 },
    ];
    for (const c of baseCells) {
      this.state.grid[c.y * GRID_SIZE + c.x] = TileType.BASE_DEAD;
    }
    this.emit({ type: 'base_destroy', x: 13, y: 25 });
  }

  private handleEnemyHit(e: TankState, b: BulletState): void {
    // Red flashing carrier drops a Tank 1990 power-up!
    if (e.isRed) {
      e.isRed = false;
      this.spawnRandomPowerUp();
    }

    const damage = b.tier >= 3 ? 2 : 1;
    e.hp -= damage;

    const shooter = this.state.players.find((p) => p.id === b.ownerId);

    if (e.hp <= 0) {
      e.alive = false;
      const pts =
        e.enemyType === 'ARMOR'
          ? 400
          : e.enemyType === 'POWER'
          ? 300
          : e.enemyType === 'FAST'
          ? 200
          : 100;
      if (shooter) {
        shooter.score += pts;
        shooter.kills += 1;
      }
      this.emit({
        type: 'tank_explode',
        actorId: e.id,
        isPlayer: false,
        enemyType: e.enemyType,
        x: e.x + 1,
        y: e.y + 1,
        score: pts,
      });
    } else {
      this.emit({
        type: 'tank_hit',
        actorId: e.id,
        x: e.x + 1,
        y: e.y + 1,
        hpLeft: e.hp,
        boatBroken: false,
      });
    }
  }

  private handlePlayerHit(p: TankState): void {
    if (p.shieldTimer > 0) {
      this.emit({
        type: 'tank_hit',
        actorId: p.id,
        x: p.x + 1,
        y: p.y + 1,
        hpLeft: p.hp,
        boatBroken: false,
      });
      return;
    }

    // Boat absorbs 1 fatal hit!
    if (p.hasBoat) {
      p.hasBoat = false;
      p.shieldTimer = 0.65;
      this.emit({
        type: 'tank_hit',
        actorId: p.id,
        x: p.x + 1,
        y: p.y + 1,
        hpLeft: p.hp,
        boatBroken: true,
      });
      return;
    }

    p.alive = false;
    p.tier = 0;
    p.hasBoat = false;
    p.respawnTimer = 1.6;
    this.emit({
      type: 'tank_explode',
      actorId: p.id,
      isPlayer: true,
      x: p.x + 1,
      y: p.y + 1,
    });
  }

  private spawnRandomPowerUp(): void {
    const kind = POWERUP_POOL[Math.floor(Math.random() * POWERUP_POOL.length)];

    // Find a reachable 2x2 position away from Eagle base and solid steel clusters
    let bestX = 12;
    let bestY = 12;
    for (let attempt = 0; attempt < 30; attempt++) {
      const rx = 2 + Math.floor(Math.random() * 21); // 2..22
      const ry = 2 + Math.floor(Math.random() * 19); // 2..20 (above base area)
      let blockedBySteelOrWater = false;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const t = this.state.grid[(ry + dy) * GRID_SIZE + (rx + dx)];
          if (t === TileType.STEEL || t === TileType.WATER || t === TileType.BASE) {
            blockedBySteelOrWater = true;
          }
        }
      }
      if (!blockedBySteelOrWater) {
        bestX = rx;
        bestY = ry;
        break;
      }
    }

    const pu: PowerUpState = {
      id: this.genId('pu'),
      kind,
      x: bestX,
      y: bestY,
      timer: 20.0,
    };

    // Keep up to 2 simultaneous power-ups on map so players don't lose a newly spawned one immediately
    if (this.state.powerUps.length >= 2) {
      this.state.powerUps.shift();
    }
    this.state.powerUps.push(pu);

    this.emit({
      type: 'powerup_spawn',
      id: pu.id,
      kind: pu.kind,
      x: pu.x,
      y: pu.y,
    });
  }

  private updatePowerUps(dt: number): void {
    const remaining: PowerUpState[] = [];

    for (const pu of this.state.powerUps) {
      pu.timer -= dt;
      if (pu.timer <= 0) continue;

      let pickedBy: TankState | null = null;
      // STRICT RULE: Only players can eat skills/power-ups; enemies NEVER pick them up!
      for (const p of this.state.players) {
        if (!p.alive || p.spawnAnimTimer > 0) continue;
        if (Math.abs(p.x - pu.x) < 1.75 && Math.abs(p.y - pu.y) < 1.75) {
          pickedBy = p;
          break;
        }
      }

      if (pickedBy) {
        this.applyPowerUp(pickedBy, pu);
      } else {
        remaining.push(pu);
      }
    }

    this.state.powerUps = remaining;
  }

  private applyPowerUp(player: TankState, pu: PowerUpState): void {
    player.score += 500;
    const slot = player.playerSlot || 1;

    switch (pu.kind) {
      case 'STAR':
        player.tier = Math.min(3, player.tier + 1);
        break;
      case 'PISTOL':
        // YanShan 90 Pistol: instant max Tier 3 armor-piercing heavy cannon!
        player.tier = 3;
        break;
      case 'SHIP':
        // YanShan 90 Boat: cross water + extra hit shield!
        player.hasBoat = true;
        break;
      case 'SHIELD':
        player.shieldTimer = 12.0;
        break;
      case 'TANK':
        player.lives += 1;
        break;
      case 'CLOCK':
        this.state.freezeTimer = 10.0;
        break;
      case 'SHOVEL':
        this.state.shovelTimer = 18.0;
        this.setEagleWallType(TileType.STEEL);
        break;
      case 'BOMB':
        for (const e of this.state.enemies) {
          if (!e.alive) continue;
          e.alive = false;
          player.kills += 1;
          player.score += 200;
          this.emit({
            type: 'tank_explode',
            actorId: e.id,
            isPlayer: false,
            enemyType: e.enemyType,
            x: e.x + 1,
            y: e.y + 1,
            score: 200,
          });
        }
        break;
    }

    this.emit({
      type: 'powerup_pickup',
      playerId: player.id,
      playerSlot: slot,
      kind: pu.kind,
      x: pu.x + 1,
      y: pu.y + 1,
    });
  }
}
