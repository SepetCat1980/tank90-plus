export const GRID_SIZE = 26; // 26x26 sub-tiles (13x13 macro blocks, tank = 2x2 sub-tiles)
export const TANK_SIZE = 2;

export enum TileType {
  EMPTY = 0,
  BRICK = 1,
  STEEL = 2,
  WATER = 3,
  FOREST = 4,
  ICE = 5,
  BASE = 6,      // Top-left anchor or cells of the 2x2 Eagle base
  BASE_DEAD = 7,
}

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export type EnemyType = 'BASIC' | 'FAST' | 'POWER' | 'ARMOR';

export type PowerUpKind =
  | 'STAR'     // 五角星: 升1级火力 (最高3级破钢)
  | 'PISTOL'   // 烟山手枪: 直接升满3级重炮破钢板
  | 'SHIP'     // 烟山船: 可过水面 + 抵挡一次致命炮击
  | 'SHIELD'   // 钢盔: 12秒立体能量无敌罩
  | 'BOMB'     // 手雷: 全屏敌坦引爆
  | 'CLOCK'    // 定时钟: 全屏敌坦冰封定身10秒
  | 'SHOVEL'   // 铁锹: 老鹰基地变钢墙守护18秒
  | 'TANK';    // 坦克: 生命+1

export interface PlayerInput {
  dir: Direction | null;
  fire: boolean;
  borrowLife?: boolean;
}

export interface TankState {
  id: string;            // 'p1' | 'p2' | 'e_1' ...
  isPlayer: boolean;
  playerSlot?: 1 | 2;
  enemyType?: EnemyType;
  x: number;             // Top-left in [0, 24], float
  y: number;             // Top-left in [0, 24], float
  dir: Direction;
  hp: number;
  maxHp: number;
  tier: number;          // 0..3
  hasBoat: boolean;
  shieldTimer: number;   // >0 means invulnerable
  slideTimer: number;    // Ice inertia
  fireCooldown: number;
  alive: boolean;
  respawnTimer: number;
  lives: number;         // Reserve lives for players
  score: number;
  kills: number;
  isRed?: boolean;       // Flashing red treasure carrier
  aiTurnTimer?: number;
  aiShootTimer?: number;
  spawnAnimTimer: number; // >0 means warp-in star animation before active
}

export interface BulletState {
  id: string;
  ownerId: string;
  isPlayer: boolean;
  playerSlot?: 1 | 2;
  x: number;             // Center coordinate in [0, 26]
  y: number;
  dir: Direction;
  speed: number;         // Sub-tiles per second
  tier: number;          // >=3 breaks steel & double bricks
}

export interface PowerUpState {
  id: string;
  kind: PowerUpKind;
  x: number;             // Top-left of 2x2 sub-tile area
  y: number;
  timer: number;         // Remaining lifetime in seconds
}

export type GamePhase = 'LOBBY' | 'STAGE_INTRO' | 'PLAYING' | 'STAGE_CLEAR' | 'GAME_OVER' | 'VICTORY';

export type GameEvent =
  | { type: 'shoot'; actorId: string; isPlayer: boolean; x: number; y: number; dir: Direction; tier: number }
  | { type: 'brick_hit'; cells: Array<{ x: number; y: number }>; x: number; y: number; dir: Direction }
  | { type: 'steel_hit'; cells: Array<{ x: number; y: number }>; x: number; y: number; destroyed: boolean }
  | { type: 'bullet_clash'; x: number; y: number }
  | { type: 'tank_hit'; actorId: string; x: number; y: number; hpLeft: number; boatBroken: boolean }
  | { type: 'tank_explode'; actorId: string; isPlayer: boolean; enemyType?: EnemyType; x: number; y: number; score?: number }
  | { type: 'powerup_spawn'; id: string; kind: PowerUpKind; x: number; y: number }
  | { type: 'powerup_pickup'; playerId: string; playerSlot: 1 | 2; kind: PowerUpKind; x: number; y: number }
  | { type: 'base_destroy'; x: number; y: number }
  | { type: 'stage_start'; stage: number }
  | { type: 'stage_clear'; stage: number }
  | { type: 'borrow_life'; fromSlot: 1 | 2; toSlot: 1 | 2 };

export interface WorldSnapshot {
  tick: number;
  mode: 'SINGLE' | 'COOP';
  phase: GamePhase;
  phaseTimer: number;
  stage: number;
  totalStages: number;
  grid: number[];         // Flat 26*26 TileType array
  players: TankState[];
  enemies: TankState[];
  bullets: BulletState[];
  powerUps: PowerUpState[];
  enemiesRemainingQueue: EnemyType[]; // Remaining unspawned enemies (starts at 20)
  freezeTimer: number;
  shovelTimer: number;
  eagleAlive: boolean;
  paused: boolean;
}

// Multiplayer Room Protocol
export interface RoomPlayerInfo {
  slot: 1 | 2;
  name: string;
  connected: boolean;
  ready: boolean;
}

export interface RoomInfo {
  code: string;
  hostSlot: 1 | 2;
  stage: number;
  inGame: boolean;
  players: RoomPlayerInfo[];
}

export type ClientToServerMsg =
  | { type: 'create_room'; name: string; stage: number }
  | { type: 'join_room'; code: string; name: string }
  | { type: 'leave_room' }
  | { type: 'set_stage'; stage: number }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_game'; stage?: number }
  | { type: 'player_input'; input: PlayerInput }
  | { type: 'restart_game'; stage?: number }
  | { type: 'ping'; t: number };

export type ServerToClientMsg =
  | { type: 'welcome'; clientId: string }
  | { type: 'room_joined'; slot: 1 | 2; room: RoomInfo }
  | { type: 'room_updated'; room: RoomInfo }
  | { type: 'room_error'; message: string }
  | { type: 'world_state'; snapshot: WorldSnapshot; events: GameEvent[] }
  | { type: 'pong'; t: number };
