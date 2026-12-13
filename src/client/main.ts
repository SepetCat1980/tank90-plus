import './style.css';
import { GameEngine } from '../shared/engine';
import { TOTAL_STAGES } from '../shared/maps';
import {
  ClientToServerMsg,
  Direction,
  GameEvent,
  PlayerInput,
  PowerUpKind,
  RoomInfo,
  ServerToClientMsg,
  WorldSnapshot,
} from '../shared/types';
import { SoundEngine } from './audio';
import { BattlefieldRenderer3D } from './renderer3d';

const POWERUP_NAMES: Record<PowerUpKind, string> = {
  STAR: '★ 五角星：火力升级！',
  PISTOL: '🔫 烟山手枪：直升满级破钢重炮！',
  SHIP: '⛵ 烟山装甲船：自由过河 + 抵挡一次炮击！',
  SHIELD: '🛡 钢盔护盾：12秒立体能量无敌罩！',
  BOMB: '💣 全屏手雷：敌军装甲群引爆！',
  CLOCK: '⏱ 定时钟：全屏敌军冰封定身10秒！',
  SHOVEL: '⛏ 铁锹加固：老鹰基地变身钢墙守护！',
  TANK: '🎖 装甲增援：生命 +1！',
};

class Tank90PlusClient {
  private renderer3d: BattlefieldRenderer3D | null = null;
  private sound = new SoundEngine();

  // Mode state
  private appScreen: 'HOME' | 'ROOM' | 'GAME' = 'HOME';
  private playMode: 'SINGLE' | 'ONLINE' = 'SINGLE';
  private selectedStage = 1;

  // Single-player local engine
  private localEngine: GameEngine | null = null;

  // Online WebSocket state
  private ws: WebSocket | null = null;
  private mySlot: 1 | 2 = 1;
  private currentRoom: RoomInfo | null = null;
  private latestServerSnapshot: WorldSnapshot | null = null;
  private pendingServerEvents: GameEvent[] = [];
  private pingMs = 0;
  private joinCodeBuffer = '';

  // Unified input state (Touch + Keyboard)
  private touchDir: Direction | null = null;
  private touchFire = false;
  private keyStack: Direction[] = [];
  private keyFire = false;
  private borrowRequested = false;
  private lastSentInputJson = '';

  // UI elements
  private elHome = document.getElementById('screen-home')!;
  private elModalJoin = document.getElementById('modal-join')!;
  private elRoom = document.getElementById('screen-room')!;
  private elHud = document.getElementById('screen-hud')!;
  private elBanner = document.getElementById('battle-banner')!;
  private elBannerTitle = document.getElementById('banner-title')!;
  private elBannerSub = document.getElementById('banner-sub')!;
  private elBannerActions = document.getElementById('banner-actions')!;
  private elToast = document.getElementById('powerup-toast')!;
  private elBorrowBtn = document.getElementById('btn-borrow-life')!;
  private elExitBtn = document.getElementById('btn-exit-battle')!;
  private elPingBadge = document.getElementById('ping-badge')!;
  private toastTimer = 0;

  private lastFrameTime = performance.now();

  constructor() {
    // Bind UI & Touch controls FIRST so buttons ALWAYS respond on mobile even if 3D init is delayed
    this.initEnemyReliefGrid();
    this.bindUIEvents();
    this.bindTouchControls();
    this.bindKeyboardControls();
    this.updateStageReadouts();

    try {
      const mount = document.getElementById('canvas-wrap')!;
      this.renderer3d = new BattlefieldRenderer3D(mount);
      this.renderer3d.setShowcaseMode(true);
    } catch (err) {
      console.error('3D Renderer init error:', err);
      this.showToast('⚠️ 当前浏览器 3D 硬件加速受限，请用系统浏览器或 Chrome 打开', 6);
    }

    // Auto-join room if URL contains ?room=1234
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom && /^\d{4}$/.test(urlRoom)) {
      this.joinRoomByCode(urlRoom);
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  /**
   * Mobile-first zero-delay tap helper: responds immediately on touchend (immune to
   * CSS :active translateY shift & WebView 300ms/click drops) and deduplicates mouse click.
   */
  private onTap(el: HTMLElement | null, handler: () => void): void {
    if (!el) return;
    let startX = 0;
    let startY = 0;
    let trackingTouch = false;
    let lastTouchFireTime = 0;

    el.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length > 0) {
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          trackingTouch = true;
          el.classList.add('pressed');
        }
      },
      { passive: true }
    );

    el.addEventListener(
      'touchend',
      (e) => {
        el.classList.remove('pressed');
        if (!trackingTouch) return;
        trackingTouch = false;
        const t = e.changedTouches[0];
        if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 36) {
          return; // User scrolled instead of tapping
        }
        if (e.cancelable) e.preventDefault();
        lastTouchFireTime = Date.now();
        this.sound.unlock();
        handler();
      },
      { passive: false }
    );

    el.addEventListener('touchcancel', () => {
      trackingTouch = false;
      el.classList.remove('pressed');
    });

    el.addEventListener('click', (e) => {
      if (Date.now() - lastTouchFireTime < 480) {
        e.preventDefault();
        return;
      }
      this.sound.unlock();
      handler();
    });
  }

  private initEnemyReliefGrid(): void {
    const grid = document.getElementById('hud-enemy-grid')!;
    grid.innerHTML = '';
    for (let i = 0; i < 20; i++) {
      const div = document.createElement('div');
      div.className = 'mini-tank-icon';
      grid.appendChild(div);
    }
  }

  private bindUIEvents(): void {
    const unlockAudio = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: false, passive: true });
    window.addEventListener('touchstart', unlockAudio, { once: false, passive: true });

    // Top bar actions
    const btnSound = document.getElementById('btn-sound')!;
    this.onTap(btnSound, () => {
      this.sound.muted = !this.sound.muted;
      btnSound.textContent = this.sound.muted ? '🔇 静音' : '🔊 音效';
      this.sound.playUiClick();
    });

    const toggleFullAndLandscape = async () => {
      this.sound.playUiClick();
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          const scr = screen as unknown as { orientation?: { lock?: (o: string) => Promise<void> } };
          if (scr.orientation && scr.orientation.lock) {
            await scr.orientation.lock('landscape').catch(() => {});
          }
        } else {
          await document.exitFullscreen();
        }
      } catch {
        this.showToast('💡 请将手机横屏握持获得最佳视野', 2.0);
      }
    };

    this.onTap(document.getElementById('btn-fullscreen'), toggleFullAndLandscape);
    this.onTap(document.getElementById('btn-PortraitTip'), toggleFullAndLandscape);

    this.onTap(this.elExitBtn, () => {
      this.sound.playUiClick();
      this.returnToHome();
    });

    // Stage selection on Home
    const adjustStage = (delta: number) => {
      this.sound.playUiClick();
      this.selectedStage = Math.max(1, Math.min(TOTAL_STAGES, this.selectedStage + delta));
      this.updateStageReadouts();
    };
    this.onTap(document.getElementById('btn-stage-prev'), () => adjustStage(-1));
    this.onTap(document.getElementById('btn-stage-next'), () => adjustStage(1));
    this.onTap(document.getElementById('btn-stage-prev5'), () => adjustStage(-5));
    this.onTap(document.getElementById('btn-stage-next5'), () => adjustStage(5));

    // Single player launch
    this.onTap(document.getElementById('btn-single-start'), () => {
      this.sound.playUiClick();
      this.startSinglePlayer(this.selectedStage);
    });

    // Multiplayer Create & Join
    this.onTap(document.getElementById('btn-create-room'), () => {
      this.sound.playUiClick();
      this.showToast('正在创建联机房间...', 1.5);
      this.ensureSocketConnected(() => {
        this.sendWs({
          type: 'create_room',
          name: '1P指挥官',
          stage: this.selectedStage,
        });
      });
    });

    this.onTap(document.getElementById('btn-open-join'), () => {
      this.sound.playUiClick();
      this.joinCodeBuffer = '';
      this.renderJoinCodeSlots();
      this.elModalJoin.classList.remove('hidden');
    });

    this.onTap(document.getElementById('btn-close-join'), () => {
      this.sound.playUiClick();
      this.elModalJoin.classList.add('hidden');
    });

    // 3D Mechanical Keypad (bind each key directly with onTap!)
    document.querySelectorAll<HTMLButtonElement>('#mech-keypad [data-key]').forEach((btn) => {
      this.onTap(btn, () => {
        this.sound.playUiClick();
        const key = btn.dataset.key!;
        if (key === 'CLR') {
          this.joinCodeBuffer = '';
          this.renderJoinCodeSlots();
        } else if (key === 'OK') {
          if (this.joinCodeBuffer.length === 4) {
            this.joinRoomByCode(this.joinCodeBuffer);
          } else {
            this.showToast('请输入完整的 4 位房间号', 1.6);
          }
        } else if (this.joinCodeBuffer.length < 4) {
          this.joinCodeBuffer += key;
          this.renderJoinCodeSlots();
          if (this.joinCodeBuffer.length === 4) {
            setTimeout(() => this.joinRoomByCode(this.joinCodeBuffer), 140);
          }
        }
      });
    });

    // Waiting Room controls
    this.onTap(document.getElementById('btn-leave-room'), () => {
      this.sound.playUiClick();
      this.sendWs({ type: 'leave_room' });
      this.currentRoom = null;
      this.switchScreen('HOME');
    });

    this.onTap(document.getElementById('btn-copy-invite'), async () => {
      this.sound.playUiClick();
      if (!this.currentRoom) return;
      const inviteUrl = `${window.location.origin}/?room=${this.currentRoom.code}`;
      const shareText = `来玩《单眼皮猫定制版》90坦克PLUS！房间号：${this.currentRoom.code}，点链接直接进房：${inviteUrl}`;
      try {
        await navigator.clipboard.writeText(shareText);
        this.showToast(`📋 已复制房号 ${this.currentRoom.code} 与进房链接，发给好友即可！`);
      } catch {
        this.showToast(`房间号：${this.currentRoom.code}（直接告诉好友输入这4位数字即可！）`, 4.0);
      }
    });

    this.onTap(document.getElementById('btn-room-stage-prev'), () => {
      if (!this.currentRoom || this.currentRoom.hostSlot !== this.mySlot) return;
      this.sound.playUiClick();
      const next = Math.max(1, this.currentRoom.stage - 1);
      this.sendWs({ type: 'set_stage', stage: next });
    });

    this.onTap(document.getElementById('btn-room-stage-next'), () => {
      if (!this.currentRoom || this.currentRoom.hostSlot !== this.mySlot) return;
      this.sound.playUiClick();
      const next = Math.min(TOTAL_STAGES, this.currentRoom.stage + 1);
      this.sendWs({ type: 'set_stage', stage: next });
    });

    this.onTap(document.getElementById('btn-room-action'), () => {
      if (!this.currentRoom) return;
      this.sound.playUiClick();
      if (this.currentRoom.hostSlot === this.mySlot) {
        this.sendWs({ type: 'start_game', stage: this.currentRoom.stage });
      } else {
        const me = this.currentRoom.players.find((p) => p.slot === this.mySlot);
        this.sendWs({ type: 'set_ready', ready: !(me?.ready ?? false) });
      }
    });

    // Borrow teammate life button
    this.onTap(this.elBorrowBtn, () => {
      this.sound.playUiClick();
      this.borrowRequested = true;
    });

    // Rematch / Back to lobby on Game Over / Victory
    this.onTap(document.getElementById('btn-rematch'), () => {
      this.sound.playUiClick();
      if (this.playMode === 'SINGLE' && this.localEngine) {
        this.localEngine.setModeAndRestart('SINGLE', this.selectedStage);
      } else if (this.playMode === 'ONLINE') {
        this.sendWs({ type: 'restart_game', stage: this.currentRoom?.stage ?? 1 });
      }
    });

    this.onTap(document.getElementById('btn-back-lobby'), () => {
      this.sound.playUiClick();
      this.returnToHome();
    });
  }

  private renderJoinCodeSlots(): void {
    const digits = document.querySelectorAll('#join-code-slots .code-digit');
    digits.forEach((el, idx) => {
      el.textContent = this.joinCodeBuffer[idx] || '_';
    });
  }

  private updateStageReadouts(): void {
    const txt = String(this.selectedStage).padStart(2, '0');
    document.getElementById('home-stage-num')!.textContent = txt;
  }

  private bindTouchControls(): void {
    const dpadZone = document.getElementById('touch-dpad-zone')!;
    const arms: Record<Direction, HTMLElement> = {
      UP: document.getElementById('dpad-up')!,
      DOWN: document.getElementById('dpad-down')!,
      LEFT: document.getElementById('dpad-left')!,
      RIGHT: document.getElementById('dpad-right')!,
    };

    const setDpadDir = (dir: Direction | null) => {
      if (this.touchDir === dir) return;
      this.touchDir = dir;
      (Object.keys(arms) as Direction[]).forEach((d) => {
        arms[d].classList.toggle('active', d === dir);
      });
      if (dir && typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(6);
      }
    };

    const computeDirFromPoint = (clientX: number, clientY: number): Direction | null => {
      const rect = dpadZone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      if (Math.hypot(dx, dy) < 12) return null;
      if (Math.abs(dx) > Math.abs(dy)) {
        return dx > 0 ? 'RIGHT' : 'LEFT';
      }
      return dy > 0 ? 'DOWN' : 'UP';
    };

    // Explicit Touch.identifier tracking for vivo X200 multi-touch (immune to child e.target shifts!)
    let dpadTouchId: number | null = null;

    dpadZone.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        if (dpadTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          dpadTouchId = t.identifier;
          setDpadDir(computeDirFromPoint(t.clientX, t.clientY));
        }
      },
      { passive: false }
    );

    window.addEventListener(
      'touchmove',
      (e) => {
        if (dpadTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === dpadTouchId) {
            if (e.cancelable) e.preventDefault();
            setDpadDir(computeDirFromPoint(t.clientX, t.clientY));
            break;
          }
        }
      },
      { passive: false }
    );

    const endDpadTouch = (e: TouchEvent) => {
      if (dpadTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === dpadTouchId) {
          dpadTouchId = null;
          setDpadDir(null);
          break;
        }
      }
    };
    window.addEventListener('touchend', endDpadTouch, { passive: true });
    window.addEventListener('touchcancel', endDpadTouch, { passive: true });

    // Also support desktop mouse drag on D-pad for easy testing
    let mouseDownDpad = false;
    dpadZone.addEventListener('mousedown', (e) => {
      mouseDownDpad = true;
      setDpadDir(computeDirFromPoint(e.clientX, e.clientY));
    });
    window.addEventListener('mousemove', (e) => {
      if (mouseDownDpad) setDpadDir(computeDirFromPoint(e.clientX, e.clientY));
    });
    window.addEventListener('mouseup', () => {
      if (mouseDownDpad) {
        mouseDownDpad = false;
        setDpadDir(null);
      }
    });

    // Multi-touch safe Fire Zone & Button for vivo X200 right thumb
    const fireZone = document.getElementById('touch-fire-zone')!;
    const fireBtn = document.getElementById('btn-touch-fire')!;
    const fireTouchIds = new Set<number>();

    const setFireActive = (active: boolean) => {
      this.touchFire = active;
      fireBtn.classList.toggle('active', active);
    };

    fireZone.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        this.sound.unlock();
        for (let i = 0; i < e.changedTouches.length; i++) {
          fireTouchIds.add(e.changedTouches[i].identifier);
        }
        setFireActive(true);
      },
      { passive: false }
    );

    const endFireTouch = (e: TouchEvent) => {
      if (fireTouchIds.size === 0) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        fireTouchIds.delete(e.changedTouches[i].identifier);
      }
      if (fireTouchIds.size === 0) {
        setFireActive(false);
      }
    };
    window.addEventListener('touchend', endFireTouch, { passive: true });
    window.addEventListener('touchcancel', endFireTouch, { passive: true });
    fireZone.addEventListener('mousedown', () => setFireActive(true));
    window.addEventListener('mouseup', () => setFireActive(false));
  }

  private bindKeyboardControls(): void {
    const keyToDir = (code: string): Direction | null => {
      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          return 'UP';
        case 'KeyS':
        case 'ArrowDown':
          return 'DOWN';
        case 'KeyA':
        case 'ArrowLeft':
          return 'LEFT';
        case 'KeyD':
        case 'ArrowRight':
          return 'RIGHT';
        default:
          return null;
      }
    };

    window.addEventListener('keydown', (e) => {
      if (this.appScreen !== 'GAME') return;
      const d = keyToDir(e.code);
      if (d) {
        e.preventDefault();
        if (!this.keyStack.includes(d)) this.keyStack.push(d);
      } else if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') {
        e.preventDefault();
        this.keyFire = true;
      } else if (e.code === 'KeyB') {
        this.borrowRequested = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      const d = keyToDir(e.code);
      if (d) {
        this.keyStack = this.keyStack.filter((item) => item !== d);
      } else if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') {
        this.keyFire = false;
      }
    });
  }

  private getCombinedInput(): PlayerInput {
    const dir = this.touchDir ?? (this.keyStack.length > 0 ? this.keyStack[this.keyStack.length - 1] : null);
    const fire = this.touchFire || this.keyFire;
    const borrowLife = this.borrowRequested;
    this.borrowRequested = false;
    return { dir, fire, borrowLife };
  }

  // =========================================================
  // SINGLE PLAYER & ONLINE MULTIPLAYER FLOWS
  // =========================================================

  private startSinglePlayer(stage: number): void {
    this.playMode = 'SINGLE';
    this.mySlot = 1;
    this.localEngine = new GameEngine('SINGLE', stage);
    this.switchScreen('GAME');
    this.sound.playStageStart();
  }

  private joinRoomByCode(code: string): void {
    this.elModalJoin.classList.add('hidden');
    this.ensureSocketConnected(() => {
      this.sendWs({
        type: 'join_room',
        code: code.trim(),
        name: '2P战友',
      });
    });
  }

  private ensureSocketConnected(onOpen: () => void): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      onOpen();
      return;
    }
    if (this.ws) {
      this.ws.close();
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    const sock = new WebSocket(wsUrl);
    this.ws = sock;

    sock.addEventListener('open', () => {
      onOpen();
    });

    sock.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerToClientMsg;
        this.handleServerMessage(msg);
      } catch {
        // Ignore malformed packets
      }
    });

    sock.addEventListener('close', () => {
      if (this.playMode === 'ONLINE' && this.appScreen !== 'HOME') {
        this.showToast('⚠️ 与房间服务器连接已断开');
      }
      this.elPingBadge.classList.add('hidden');
    });

    sock.addEventListener('error', () => {
      this.showToast('⚠️ 无法连接联机服务，请确认服务端已启动');
    });
  }

  private sendWs(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleServerMessage(msg: ServerToClientMsg): void {
    switch (msg.type) {
      case 'room_joined': {
        this.playMode = 'ONLINE';
        this.mySlot = msg.slot;
        this.currentRoom = msg.room;
        this.elPingBadge.classList.remove('hidden');
        this.renderRoomUI(msg.room);
        if (!msg.room.inGame) {
          this.switchScreen('ROOM');
        }
        break;
      }
      case 'room_updated': {
        this.currentRoom = msg.room;
        this.renderRoomUI(msg.room);
        if (!msg.room.inGame && this.appScreen === 'GAME') {
          this.switchScreen('ROOM');
        }
        break;
      }
      case 'room_error': {
        this.showToast(`❌ ${msg.message}`, 3.5);
        break;
      }
      case 'world_state': {
        this.latestServerSnapshot = msg.snapshot;
        if (msg.events.length > 0) {
          this.pendingServerEvents.push(...msg.events);
        }
        if (this.appScreen !== 'GAME') {
          this.switchScreen('GAME');
        }
        break;
      }
      case 'pong': {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.elPingBadge.textContent = `${this.mySlot}P · ${this.pingMs}ms`;
        break;
      }
    }
  }

  private renderRoomUI(room: RoomInfo): void {
    document.getElementById('room-code-text')!.textContent = room.code;
    document.getElementById('room-stage-num')!.textContent = String(room.stage).padStart(2, '0');

    const p1 = room.players.find((p) => p.slot === 1);
    const p2 = room.players.find((p) => p.slot === 2);

    document.getElementById('seat-1-name')!.textContent = p1
      ? `${p1.name}${this.mySlot === 1 ? ' (你)' : ''}`
      : '空缺...';
    document.getElementById('seat-1-status')!.textContent = p1
      ? room.hostSlot === 1
        ? '👑 房主已就绪'
        : p1.ready
        ? '✅ 已准备'
        : '准备中...'
      : '等待加入';

    document.getElementById('seat-2-name')!.textContent = p2
      ? `${p2.name}${this.mySlot === 2 ? ' (你)' : ''}`
      : '等待好友进房...';
    document.getElementById('seat-2-status')!.textContent = p2
      ? room.hostSlot === 2
        ? '👑 房主已就绪'
        : p2.ready
        ? '✅ 已准备'
        : '点击下方准备'
      : '发4位房号或链接给好友';

    const isHost = room.hostSlot === this.mySlot;
    document.getElementById('btn-room-stage-prev')!.classList.toggle('hidden', !isHost);
    document.getElementById('btn-room-stage-next')!.classList.toggle('hidden', !isHost);

    const actionBtn = document.getElementById('btn-room-action')!;
    if (isHost) {
      actionBtn.innerHTML =
        room.players.length >= 2
          ? '<strong>🚀 双人齐聚 · 立即开战！</strong>'
          : '<strong>🚀 先单人开打（好友可随时进房）</strong>';
    } else {
      const me = room.players.find((p) => p.slot === this.mySlot);
      actionBtn.innerHTML = me?.ready
        ? '<strong>✅ 已准备（等待房主开战）</strong>'
        : '<strong>✋ 点击准备就绪</strong>';
    }
  }

  private switchScreen(target: 'HOME' | 'ROOM' | 'GAME'): void {
    this.appScreen = target;
    this.elHome.classList.toggle('hidden', target !== 'HOME');
    this.elRoom.classList.toggle('hidden', target !== 'ROOM');
    this.elHud.classList.toggle('hidden', target !== 'GAME');
    this.elExitBtn.classList.toggle('hidden', target !== 'GAME');
    this.renderer3d?.setShowcaseMode(target !== 'GAME');
  }

  private returnToHome(): void {
    if (this.playMode === 'ONLINE') {
      this.sendWs({ type: 'leave_room' });
      this.currentRoom = null;
      this.latestServerSnapshot = null;
      this.elPingBadge.classList.add('hidden');
    }
    this.localEngine = null;
    // Clear ?room= query parameter cleanly
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.switchScreen('HOME');
  }

  private showToast(text: string, duration = 2.6): void {
    this.elToast.textContent = text;
    this.elToast.classList.remove('hidden');
    this.toastTimer = duration;
  }

  private triggerAudioAndUIEvents(events: GameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'shoot':
          this.sound.playShoot(ev.isPlayer, ev.tier);
          break;
        case 'brick_hit':
          this.sound.playBrickHit();
          break;
        case 'steel_hit':
          this.sound.playSteelHit(ev.destroyed);
          break;
        case 'tank_hit':
          this.sound.playArmorHit(ev.boatBroken);
          if (ev.boatBroken) {
            this.showToast('⛵ 装甲船成功替你抵挡致命一击！', 2.0);
          }
          break;
        case 'tank_explode':
          this.sound.playExplosion(ev.isPlayer);
          break;
        case 'base_destroy':
          this.sound.playExplosion(true);
          break;
        case 'powerup_spawn':
          this.sound.playPowerUpSpawn();
          this.showToast('🎁 战场出现烟山宝物补给箱！', 1.8);
          break;
        case 'powerup_pickup':
          this.sound.playPowerUpPickup(ev.kind);
          this.showToast(`${ev.playerSlot}P 拾取 ${POWERUP_NAMES[ev.kind]}`, 2.5);
          break;
        case 'stage_start':
          this.sound.playStageStart();
          break;
        case 'borrow_life':
          this.sound.playPowerUpPickup('TANK');
          this.showToast(`⚡ ${ev.toSlot}P 借用 ${ev.fromSlot}P 一条命重返战场！`, 2.4);
          break;
      }
    }
  }

  private updateHUD(snap: WorldSnapshot): void {
    document.getElementById('hud-stage-val')!.textContent = String(snap.stage).padStart(2, '0');

    const totalEnemiesLeft = snap.enemiesRemainingQueue.length + snap.enemies.length;
    document.getElementById('hud-enemy-count')!.textContent = String(totalEnemiesLeft);

    const icons = document.querySelectorAll('#hud-enemy-grid .mini-tank-icon');
    icons.forEach((icon, idx) => {
      icon.classList.toggle('dead', idx >= totalEnemiesLeft);
    });

    const p1 = snap.players.find((p) => p.playerSlot === 1);
    if (p1) {
      document.getElementById('hud-p1-tier')!.textContent = `★${p1.tier}`;
      document.getElementById('hud-p1-boat')!.classList.toggle('hidden', !p1.hasBoat);
      document.getElementById('hud-p1-lives')!.textContent = String(p1.lives);
      document.getElementById('hud-p1-score')!.textContent = String(p1.score);
    }

    const p2Card = document.getElementById('hud-p2-card')!;
    const p2 = snap.players.find((p) => p.playerSlot === 2);
    if (p2) {
      p2Card.classList.remove('hidden');
      document.getElementById('hud-p2-tier')!.textContent = `★${p2.tier}`;
      document.getElementById('hud-p2-boat')!.classList.toggle('hidden', !p2.hasBoat);
      document.getElementById('hud-p2-lives')!.textContent = String(p2.lives);
      document.getElementById('hud-p2-score')!.textContent = String(p2.score);
    } else {
      p2Card.classList.add('hidden');
    }

    // Borrow Teammate Life prompt in Co-op!
    const me = snap.players.find((p) => p.playerSlot === this.mySlot);
    const mate = snap.players.find((p) => p.playerSlot !== this.mySlot);
    const canBorrow =
      snap.mode === 'COOP' &&
      snap.phase === 'PLAYING' &&
      me &&
      !me.alive &&
      me.lives === 0 &&
      mate &&
      mate.lives > 0;
    this.elBorrowBtn.classList.toggle('hidden', !canBorrow);

    // Phase Banner (Stage Intro / Stage Clear / Game Over / Victory)
    if (snap.phase === 'STAGE_INTRO') {
      this.elBanner.classList.remove('hidden');
      this.elBannerTitle.textContent = `第 ${String(snap.stage).padStart(2, '0')} 关`;
      this.elBannerSub.textContent = '《单眼皮猫定制版》90坦克PLUS · 准备开火！';
      this.elBannerActions.classList.add('hidden');
    } else if (snap.phase === 'STAGE_CLEAR') {
      this.elBanner.classList.remove('hidden');
      const totalScore = snap.players.reduce((s, p) => s + p.score, 0);
      this.elBannerTitle.textContent = `🎖 第 ${String(snap.stage).padStart(2, '0')} 关 胜利肃清！`;
      this.elBannerSub.textContent = `团队总分：${totalScore} · 即将挺进下一关`;
      this.elBannerActions.classList.add('hidden');
    } else if (snap.phase === 'GAME_OVER') {
      this.elBanner.classList.remove('hidden');
      this.elBannerTitle.textContent = snap.eagleAlive ? '💥 战车耗尽 · 作战失败' : '🦅 老鹰基地被毁 · 作战失败';
      const totalScore = snap.players.reduce((s, p) => s + p.score, 0);
      this.elBannerSub.textContent = `本局总战绩：${totalScore} 分`;
      this.elBannerActions.classList.remove('hidden');
    } else if (snap.phase === 'VICTORY') {
      this.elBanner.classList.remove('hidden');
      const totalScore = snap.players.reduce((s, p) => s + p.score, 0);
      this.elBannerTitle.textContent = '🏆 35关全制霸 · 单眼皮猫荣耀通关！';
      this.elBannerSub.textContent = `传奇总战绩：${totalScore} 分`;
      this.elBannerActions.classList.remove('hidden');
    } else {
      this.elBanner.classList.add('hidden');
    }
  }

  // =========================================================
  // MAIN RENDER & SIMULATION LOOP
  // =========================================================
  private pingTimer = 0;

  private loop(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.elToast.classList.add('hidden');
      }
    }

    if (this.appScreen !== 'GAME') {
      this.renderer3d?.renderShowcaseFrame(dt);
    } else if (this.playMode === 'SINGLE' && this.localEngine) {
      const input = this.getCombinedInput();
      this.localEngine.setPlayerInput(1, input);
      const events = this.localEngine.step(dt);
      this.triggerAudioAndUIEvents(events);
      this.renderer3d?.syncWorld(this.localEngine.state, events, dt);
      this.updateHUD(this.localEngine.state);
    } else if (this.playMode === 'ONLINE') {
      const input = this.getCombinedInput();
      const inputJson = JSON.stringify(input);
      if (inputJson !== this.lastSentInputJson || input.borrowLife) {
        this.lastSentInputJson = inputJson;
        this.sendWs({ type: 'player_input', input });
      }

      this.pingTimer += dt;
      if (this.pingTimer >= 2.0) {
        this.pingTimer = 0;
        this.sendWs({ type: 'ping', t: performance.now() });
      }

      if (this.latestServerSnapshot) {
        const events = this.pendingServerEvents.splice(0, this.pendingServerEvents.length);
        this.triggerAudioAndUIEvents(events);
        this.renderer3d?.syncWorld(this.latestServerSnapshot, events, dt);
        this.updateHUD(this.latestServerSnapshot);
      }
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

new Tank90PlusClient();
