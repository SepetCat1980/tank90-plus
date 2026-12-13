import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { WebSocket, WebSocketServer } from 'ws';
import { GameEngine } from '../shared/engine';
import { TOTAL_STAGES } from '../shared/maps';
import {
  ClientToServerMsg,
  GameEvent,
  RoomInfo,
  ServerToClientMsg,
  TankState,
} from '../shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const PORT = Number(process.env.PORT || 3090);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

interface ClientSession {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  slot: 1 | 2;
  name: string;
  ready: boolean;
}

interface RoomInstance {
  code: string;
  hostSlot: 1 | 2;
  stage: number;
  inGame: boolean;
  clients: Map<1 | 2, ClientSession>;
  engine: GameEngine | null;
  bufferedEvents: GameEvent[];
}

const rooms = new Map<string, RoomInstance>();
let nextClientSeq = 1;

function sendMsg(ws: WebSocket, msg: ServerToClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function getRoomInfo(room: RoomInstance): RoomInfo {
  const players = Array.from(room.clients.values())
    .sort((a, b) => a.slot - b.slot)
    .map((c) => ({
      slot: c.slot,
      name: c.name,
      connected: c.ws.readyState === WebSocket.OPEN,
      ready: c.ready,
    }));

  return {
    code: room.code,
    hostSlot: room.hostSlot,
    stage: room.stage,
    inGame: room.inGame,
    players,
  };
}

function broadcastRoomInfo(room: RoomInstance): void {
  const info = getRoomInfo(room);
  for (const client of room.clients.values()) {
    sendMsg(client.ws, { type: 'room_updated', room: info });
  }
}

function generateRoomCode(): string {
  for (let i = 0; i < 100; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function ensureSecondPlayerInEngine(engine: GameEngine): void {
  const hasP2 = engine.state.players.some((p) => p.playerSlot === 2);
  engine.state.mode = 'COOP';
  if (!hasP2) {
    const p2: TankState = {
      id: 'p2',
      isPlayer: true,
      playerSlot: 2,
      x: 16,
      y: 24,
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
    };
    engine.state.players.push(p2);
  }
}

function removeClientFromRoom(session: ClientSession): void {
  if (!session.roomCode) return;
  const room = rooms.get(session.roomCode);
  session.roomCode = null;
  if (!room) return;

  room.clients.delete(session.slot);

  if (room.clients.size === 0) {
    rooms.delete(room.code);
    return;
  }

  // Transfer host if host left
  if (room.hostSlot === session.slot) {
    const remaining = Array.from(room.clients.keys())[0];
    if (remaining) {
      room.hostSlot = remaining;
    }
  }

  // Clear left player's movement input so tank stops cleanly
  if (room.engine) {
    room.engine.setPlayerInput(session.slot, { dir: null, fire: false });
  }

  broadcastRoomInfo(room);
}

// HTTP Server (Serves Vite dist/ + health check with Gzip cache)
const staticGzipCache = new Map<string, { raw: Buffer; gz: Buffer; mtimeMs: number }>();

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        title: '《单眼皮猫定制版》90坦克PLUS',
        activeRooms: rooms.size,
      })
    );
    return;
  }

  let relPath = decodeURIComponent(reqUrl.pathname);
  if (relPath === '/') relPath = '/index.html';

  const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(DIST_DIR, safeRel);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const pubFallback = path.join(PUBLIC_DIR, safeRel);
    if (fs.existsSync(pubFallback) && fs.statSync(pubFallback).isFile()) {
      filePath = pubFallback;
    } else {
      filePath = path.join(DIST_DIR, 'index.html');
    }
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('前端资源尚未构建，请先运行 npm run build');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const compressible = ['.html', '.js', '.mjs', '.css', '.json', '.svg'].includes(ext);
  const acceptEncoding = String(req.headers['accept-encoding'] || '');

  let cached = staticGzipCache.get(filePath);
  if (!cached || cached.mtimeMs !== stat.mtimeMs) {
    const raw = fs.readFileSync(filePath);
    const gz = compressible ? zlib.gzipSync(raw, { level: 6 }) : raw;
    cached = { raw, gz, mtimeMs: stat.mtimeMs };
    staticGzipCache.set(filePath, cached);
  }

  const headers: Record<string, string | number> = {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  };

  if (compressible && acceptEncoding.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = cached.gz.length;
    res.writeHead(200, headers);
    res.end(cached.gz);
  } else {
    headers['Content-Length'] = cached.raw.length;
    res.writeHead(200, headers);
    res.end(cached.raw);
  }
});

// WebSocket Authoritative Multiplayer Room Server
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const session: ClientSession = {
    id: `c_${nextClientSeq++}`,
    ws,
    roomCode: null,
    slot: 1,
    name: '指挥官',
    ready: false,
  };

  sendMsg(ws, { type: 'welcome', clientId: session.id });

  ws.on('message', (raw) => {
    let msg: ClientToServerMsg;
    try {
      msg = JSON.parse(String(raw)) as ClientToServerMsg;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'ping': {
        sendMsg(ws, { type: 'pong', t: msg.t });
        break;
      }

      case 'create_room': {
        removeClientFromRoom(session);
        const code = generateRoomCode();
        const stage = Math.max(1, Math.min(TOTAL_STAGES, msg.stage || 1));
        session.slot = 1;
        session.name = (msg.name || '1P房主').slice(0, 12);
        session.ready = true;
        session.roomCode = code;

        const room: RoomInstance = {
          code,
          hostSlot: 1,
          stage,
          inGame: false,
          clients: new Map([[1, session]]),
          engine: null,
          bufferedEvents: [],
        };
        rooms.set(code, room);

        sendMsg(ws, {
          type: 'room_joined',
          slot: 1,
          room: getRoomInfo(room),
        });
        break;
      }

      case 'join_room': {
        const code = (msg.code || '').trim();
        const room = rooms.get(code);
        if (!room) {
          sendMsg(ws, { type: 'room_error', message: `房间 ${code} 不存在或已解散` });
          return;
        }
        if (room.clients.size >= 2 && !room.clients.has(session.slot)) {
          sendMsg(ws, { type: 'room_error', message: `房间 ${code} 已满员（最多2人合作）` });
          return;
        }

        removeClientFromRoom(session);
        const openSlot: 1 | 2 = room.clients.has(1) ? 2 : 1;
        session.slot = openSlot;
        session.name = (msg.name || `${openSlot}P战友`).slice(0, 12);
        session.ready = true;
        session.roomCode = room.code;
        room.clients.set(openSlot, session);

        // Hot-join support if host already started battle!
        if (room.inGame && room.engine) {
          ensureSecondPlayerInEngine(room.engine);
        }

        sendMsg(ws, {
          type: 'room_joined',
          slot: openSlot,
          room: getRoomInfo(room),
        });
        broadcastRoomInfo(room);

        if (room.inGame && room.engine) {
          sendMsg(ws, {
            type: 'world_state',
            snapshot: room.engine.state,
            events: [{ type: 'stage_start', stage: room.engine.state.stage }],
          });
        }
        break;
      }

      case 'leave_room': {
        removeClientFromRoom(session);
        break;
      }

      case 'set_stage': {
        if (!session.roomCode) return;
        const room = rooms.get(session.roomCode);
        if (!room || room.hostSlot !== session.slot) return;
        room.stage = Math.max(1, Math.min(TOTAL_STAGES, msg.stage));
        broadcastRoomInfo(room);
        break;
      }

      case 'set_ready': {
        if (!session.roomCode) return;
        const room = rooms.get(session.roomCode);
        if (!room) return;
        session.ready = Boolean(msg.ready);
        broadcastRoomInfo(room);
        break;
      }

      case 'start_game':
      case 'restart_game': {
        if (!session.roomCode) return;
        const room = rooms.get(session.roomCode);
        if (!room) return;
        if (msg.type === 'start_game' && room.hostSlot !== session.slot) return;

        if (msg.stage) {
          room.stage = Math.max(1, Math.min(TOTAL_STAGES, msg.stage));
        }
        const mode = room.clients.size >= 2 ? 'COOP' : 'SINGLE';
        room.engine = new GameEngine(mode, room.stage);
        room.inGame = true;
        room.bufferedEvents = [{ type: 'stage_start', stage: room.stage }];
        broadcastRoomInfo(room);
        break;
      }

      case 'player_input': {
        if (!session.roomCode) return;
        const room = rooms.get(session.roomCode);
        if (!room || !room.engine) return;
        room.engine.setPlayerInput(session.slot, msg.input);
        break;
      }
    }
  });

  ws.on('close', () => {
    removeClientFromRoom(session);
  });
});

// 60Hz Physics Tick & 30Hz Network Snapshot Broadcast
let tickCounter = 0;
const TICK_DT = 1 / 60;

setInterval(() => {
  tickCounter++;
  const shouldBroadcast = tickCounter % 2 === 0; // 30Hz network sync

  for (const room of rooms.values()) {
    if (!room.inGame || !room.engine) continue;

    const evs = room.engine.step(TICK_DT);
    if (evs.length > 0) {
      room.bufferedEvents.push(...evs);
    }

    if (shouldBroadcast) {
      const payload: ServerToClientMsg = {
        type: 'world_state',
        snapshot: room.engine.state,
        events: room.bufferedEvents,
      };
      room.bufferedEvents = [];
      const encoded = JSON.stringify(payload);
      for (const client of room.clients.values()) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(encoded);
        }
      }
    }
  }
}, 1000 / 60);

function getLanIPv4(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIPv4();
  console.log(`\n======================================================`);
  console.log(`🐱 《单眼皮猫定制版》90坦克PLUS 联机服务器已启动！`);
  console.log(`👉 本机浏览器访问: http://localhost:${PORT}`);
  console.log(`📱 同Wi-Fi手机访问: http://${lanIp}:${PORT}`);
  console.log(`======================================================\n`);
});
