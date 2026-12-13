import { EnemyType, GRID_SIZE, TileType } from './types';

/**
 * 35 Classic Battle City / Tank 1990 Stages (13x13 macro blocks -> 26x26 sub-tiles).
 * Legend per 2x2 sub-tile macro cell:
 * '.' : Empty
 * 'B' : Full 2x2 Brick
 * 'u' : Top-half Brick (2x1)
 * 'd' : Bottom-half Brick (2x1)
 * 'l' : Left-half Brick (1x2)
 * 'r' : Right-half Brick (1x2)
 * 'S' : Full 2x2 Steel
 * 't' : Top-half Steel
 * 'b' : Bottom-half Steel
 * 'W' : Full 2x2 Water
 * 'F' : Full 2x2 Forest
 * 'I' : Full 2x2 Ice
 */
export const STAGE_LAYOUTS: string[][] = [
  // Stage 1 - Classic Columns
  [
    '.............',
    '.B.B.B.B.B.B.',
    '.B.B.B.B.B.B.',
    '.B.B.B.B.B.B.',
    '.B.B.BSB.B.B.',
    '.B.B.d.d.B.B.',
    '.d.d..B..d.d.',
    '..u..dBd..u..',
    'd..B.B.B.B..d',
    '.B.B.B.B.B.B.',
    '.B.B.B.B.B.B.',
    '.B.B.....B.B.',
    '.............',
  ],
  // Stage 2 - Steel Bastions
  [
    '...S.....B...',
    '.B.S.B..B..B.',
    '.B...B.B...B.',
    '.B.B..S..S.B.',
    '...B....B....',
    'S..B.FB..FFS.',
    'FF...FB.B..B.',
    'FF.B..S..B.B.',
    '..SB.B.B.BS..',
    '.B.B.B.B.B.B.',
    '.B.B.SBS.B.B.',
    '.B.........B.',
    '.............',
  ],
  // Stage 3 - Forest Ambush
  [
    '....B...B....',
    '.FFF.....B.B.',
    'FFFF..B..B.B.',
    'FFFF.BBB.....',
    'FFF..BSB.SSS.',
    '.....BBB.....',
    '.SS.......B..',
    '.BB.BB.BB.BB.',
    '....BB.BB....',
    '.B..B...B.FFF',
    '.B..B.S.B.FFF',
    '.B........FFF',
    '........B.FFF',
  ],
  // Stage 4 - Twin Rivers
  [
    '..F.......F..',
    '.FFB.BBB.BFF.',
    '.F.B..S..B.F.',
    '...B.BBB.B...',
    'WW.W.....W.WW',
    '...B.BBB.B...',
    '.S.B.FSF.B.S.',
    '...B.BBB.B...',
    'WW.W.....W.WW',
    '...B..B..B...',
    '.B.BB...BB.B.',
    '.B.........B.',
    '.............',
  ],
  // Stage 5 - Urban Crossfire
  [
    '..B..S.S..B..',
    '.BB.......BB.',
    '..S.BB.BB.S..',
    'B...B...B...B',
    'WW..B.S.B..WW',
    '....BB.BB....',
    '.BB.......BB.',
    'S..B.WWW.B..S',
    '...B.....B...',
    '.BBB.BBB.BBB.',
    '.B....S....B.',
    '....B...B....',
    '.............',
  ],
  // Stage 6 - Citadel Corridor
  [
    '..B...B...B..',
    '.B.S.B.B.S.B.',
    '.B...F.F...B.',
    '...BBFFFB....',
    '.S.B.FFF.B.S.',
    '...B..S..B...',
    'BB..B...B..BB',
    '..B.BB.BB.B..',
    '.S.........S.',
    '.B.BB.S.BB.B.',
    '.B.B.....B.B.',
    '...B.....B...',
    '.............',
  ],
  // Stage 7 - Glacier Fortress
  [
    '.............',
    '.B.III.III.B.',
    '.B.I.B.B.I.B.',
    '...I.BSB.I...',
    '.S.III.III.S.',
    '...B.....B...',
    '.BBB.FFF.BBB.',
    '.....FSF.....',
    '.III.FFF.III.',
    '.I.B.....B.I.',
    '.I.BB.S.BB.I.',
    '.............',
    '.............',
  ],
  // Stage 8 - Canal Bridges
  [
    '...B.....B...',
    '.B.B.BBB.B.B.',
    '.B....S....B.',
    'WWWW.WWW.WWWW',
    '.....F.F.....',
    '.BBB.FSF.BBB.',
    '.S...F.F...S.',
    'WW.WWWWWWW.WW',
    '...B.....B...',
    '.B.BB.B.BB.B.',
    '.B....S....B.',
    '...B.....B...',
    '.............',
  ],
  // Stage 9 - Iron Diamond
  [
    '.....B.B.....',
    '..BB..S..BB..',
    '.B...B.B...B.',
    '.S.B..S..B.S.',
    '...B.BBB.B...',
    '.B..S...S..B.',
    '..B..FFF..B..',
    '.S.B.FSF.B.S.',
    '...B.FFF.B...',
    '.BB..B.B..BB.',
    '..B...S...B..',
    '....B...B....',
    '.............',
  ],
  // Stage 10 - YanShan Harbor (Great for Boat!)
  [
    '...W.....W...',
    '.B.W.BBB.W.B.',
    '.B.W..S..W.B.',
    '...WW...WW...',
    'BB....F....BB',
    '..S.FFFFF.S..',
    'WWWW..S..WWWW',
    '....FFFFF....',
    '.BB...W...BB.',
    '.B..W.S.W..B.',
    '....W...W....',
    '..B.......B..',
    '.............',
  ],
  // Stage 11 - Jungle Maze
  [
    '..FFF...FFF..',
    '.FF.B.S.B.FF.',
    '.F..B...B..F.',
    '...BB.B.BB...',
    'FF....S....FF',
    'FFF.BBBBB.FFF',
    'FF..B.F.B..FF',
    '....B.S.B....',
    '.BB.BB.BB.BB.',
    '.F.........F.',
    '.FF.B.S.B.FF.',
    '..F.B...B.F..',
    '.............',
  ],
  // Stage 12 - Frozen Lake
  [
    '..B.......B..',
    '.BB.IIIII.BB.',
    '....I.S.I....',
    '.S..I.B.I..S.',
    '...IIIIIII...',
    'WW..B...B..WW',
    '....BS.SB....',
    'WW..B...B..WW',
    '...IIIIIII...',
    '.B..I...I..B.',
    '.BB.IISII.BB.',
    '.............',
    '.............',
  ],
  // Stage 13 - Checkerboard Blitz
  [
    '.............',
    '.B.S.B.B.S.B.',
    '.............',
    '.S.B.F.F.B.S.',
    '.....FFF.....',
    '.B.F.FSF.F.B.',
    '.....FFF.....',
    '.S.B.F.F.B.S.',
    '.............',
    '.B.S.B.B.S.B.',
    '.............',
    '.B.B.....B.B.',
    '.............',
  ],
  // Stage 14 - Moat & Drawbridge
  [
    '....B...B....',
    '.BB.B.S.B.BB.',
    '.B.........B.',
    '...WWWWWWW...',
    '.S.W.BBB.W.S.',
    '...W.BSB.W...',
    '.F.W.BBB.W.F.',
    '.F.WW...WW.F.',
    '.F.........F.',
    '.BB.BB.BB.BB.',
    '..S.......S..',
    '..B.......B..',
    '.............',
  ],
  // Stage 15 - Heavy Bunker
  [
    '...S.....S...',
    '.B.S.BBB.S.B.',
    '.B...B.B...B.',
    '.BBB..S..BBB.',
    '.....FFF.....',
    'SS.B.FSF.B.SS',
    '...B.FFF.B...',
    '.B.BB...BB.B.',
    '.B..S.B.S..B.',
    '...BB.B.BB...',
    '.B....S....B.',
    '.B.........B.',
    '.............',
  ],
  // Stage 16 - River Delta
  [
    '..W.......W..',
    '.WW.B.B.B.WW.',
    '....B.S.B....',
    'WW.........WW',
    '..WW.FFF.WW..',
    '.B...FSF...B.',
    '.B.S.FFF.S.B.',
    '..WW.....WW..',
    'WW..BB.BB..WW',
    '....B...B....',
    '.BB...S...BB.',
    '..B.......B..',
    '.............',
  ],
  // Stage 17 - Spiral Ramparts
  [
    '.............',
    '.BBBBBBBBBBB.',
    '.B.........S.',
    '.B.BBBBBBB.B.',
    '.B.B.....B.B.',
    '.B.B.FSF.B.B.',
    '.B.B.FFF.B.B.',
    '.B.B.....B.B.',
    '.S.BBBBBBB.B.',
    '...........B.',
    '.BBBBB.BBBBB.',
    '.............',
    '.............',
  ],
  // Stage 18 - Arctic Trench
  [
    '...I.....I...',
    '.B.I.BBB.I.B.',
    '.S.I.BSB.I.S.',
    '...IIIIIII...',
    'FF.........FF',
    'FF.BB.S.BB.FF',
    '...B.....B...',
    'WW.B.III.B.WW',
    '...I..S..I...',
    '.B.I.B.B.I.B.',
    '.B.III.III.B.',
    '.............',
    '.............',
  ],
  // Stage 19 - Steel Cross
  [
    '....B...B....',
    '.B..B.S.B..B.',
    '.BB...S...BB.',
    '....B.S.B....',
    '.SSSB.S.BSSS.',
    '......F......',
    '.BBBBFSFBBBB.',
    '......F......',
    '.SSSB...BSSS.',
    '....B.B.B....',
    '.BB...S...BB.',
    '.B.........B.',
    '.............',
  ],
  // Stage 20 - Island Hopping
  [
    '.............',
    '.BB.WW.WW.BB.',
    '.BS.WW.WW.SB.',
    '.............',
    'WW.FFF.FFF.WW',
    'WW.FSF.FSF.WW',
    '.............',
    '.BB.WW.WW.BB.',
    '.B..WW.WW..B.',
    '.............',
    '.B.BB.S.BB.B.',
    '.B.........B.',
    '.............',
  ],
  // Stage 21 - Twin Towers
  [
    '...B.....B...',
    '.B.S.BBB.S.B.',
    '.B.S.B.B.S.B.',
    '.B.S.FFF.S.B.',
    '...B.FSF.B...',
    '.BBB.FFF.BBB.',
    '.............',
    '.S.BB...BB.S.',
    '.B.BS.B.SB.B.',
    '.B.BB.B.BB.B.',
    '......S......',
    '..BB.....BB..',
    '.............',
  ],
  // Stage 22 - Emerald Canopy
  [
    '..FFFF.FFFF..',
    '.FFFFB.BFFFF.',
    '.FF..BSB..FF.',
    '.F.B.....B.F.',
    '...BB.S.BB...',
    'WW..FFFFF..WW',
    'WW..FFSFF..WW',
    '...BB.F.BB...',
    '.F.B.....B.F.',
    '.FF.BB.BB.FF.',
    '.FF...S...FF.',
    '..F.......F..',
    '.............',
  ],
  // Stage 23 - Ice Speedway
  [
    '..IIII.IIII..',
    '.II..B.B..II.',
    '.I.S.BSB.S.I.',
    '.I.........I.',
    '.IIIIIIIIIII.',
    '...B.FFF.B...',
    '.S.B.FSF.B.S.',
    '...B.FFF.B...',
    '.IIIIIIIIIII.',
    '.I.B.....B.I.',
    '.I.BB.S.BB.I.',
    '.............',
    '.............',
  ],
  // Stage 24 - Pillbox Alley
  [
    '.............',
    '.BSB.BSB.BSB.',
    '.BBB.BBB.BBB.',
    '.............',
    '.FFF.BSB.FFF.',
    '.FSF.BBB.FSF.',
    '.FFF.....FFF.',
    '.....BSB.....',
    '.BSB.BBB.BSB.',
    '.BBB.....BBB.',
    '.....BSB.....',
    '.BB.......BB.',
    '.............',
  ],
  // Stage 25 - Grand Canal
  [
    '...W.....W...',
    '.B.W.B.B.W.B.',
    '.B.W.BSB.W.B.',
    '...W.....W...',
    'WWWW..S..WWWW',
    '.....FFF.....',
    '.BSB.FSF.BSB.',
    '.....FFF.....',
    'WWWW..S..WWWW',
    '...W.....W...',
    '.B.W.B.B.W.B.',
    '.B...B.B...B.',
    '.............',
  ],
  // Stage 26 - Fortress Gates
  [
    '..S.......S..',
    '.BSB.BBB.BSB.',
    '.B...B.B...B.',
    '...S.BBB.S...',
    '.BBB.....BBB.',
    '.F...SSS...F.',
    '.FF.BB.BB.FF.',
    '.F..B...B..F.',
    '...BB.S.BB...',
    '.S.B.....B.S.',
    '.B.BB...BB.B.',
    '.............',
    '.............',
  ],
  // Stage 27 - Frost & Fire
  [
    '...I.....I...',
    '.FFI.BSB.IFF.',
    '.FFI.BBB.IFF.',
    '...IIIIIII...',
    'WW...B.B...WW',
    '..SS.BSB.SS..',
    'WW...B.B...WW',
    '...IIIIIII...',
    '.B.I.FFF.I.B.',
    '.S.I.FSF.I.S.',
    '.B.I.....I.B.',
    '.............',
    '.............',
  ],
  // Stage 28 - Labyrinth 90
  [
    '..B...S...B..',
    '.B.BB...BB.B.',
    '.B..S.B.S..B.',
    '...BB.B.BB...',
    '.B....S....B.',
    '.BB.BB.BB.BB.',
    '....B...B....',
    '.SS.B.F.B.SS.',
    '....BFFFB....',
    '.BB..FSF..BB.',
    '..B..FFF..B..',
    '..B.......B..',
    '.............',
  ],
  // Stage 29 - Naval Blockade
  [
    '.............',
    '.WW.BB.BB.WW.',
    '.WW.BS.SB.WW.',
    '....WW.WW....',
    '.BB.......BB.',
    '.FSF.WWW.FSF.',
    '.FFF.WSW.FFF.',
    '.....WWW.....',
    '.BB.WW.WW.BB.',
    '.S..WW.WW..S.',
    '.B..B...B..B.',
    '....B...B....',
    '.............',
  ],
  // Stage 30 - Iron Curtain
  [
    '....S...S....',
    '.BB.S.B.S.BB.',
    '.B....B....B.',
    '.S.BBBBBBB.S.',
    '...B.FFF.B...',
    '.B.S.FSF.S.B.',
    '...B.FFF.B...',
    '.S.BBBBBBB.S.',
    '.B....B....B.',
    '.BB.S.B.S.BB.',
    '....S...S....',
    '..B.......B..',
    '.............',
  ],
  // Stage 31 - Emerald Fortress
  [
    '..FFF...FFF..',
    '.FFBSB.BSBFF.',
    '.FFBBB.BBBFF.',
    '.....FFF.....',
    'WW.B.FSF.B.WW',
    'WW.S.FFF.S.WW',
    '...B.....B...',
    '.FFBB.S.BBFF.',
    '.FFB.....BFF.',
    '...BB.B.BB...',
    '.S....B....S.',
    '..B.......B..',
    '.............',
  ],
  // Stage 32 - Polar Bastion
  [
    '..III...III..',
    '.IIBSB.BSBII.',
    '.IIBBB.BBBII.',
    '.....III.....',
    '.S.IIIIIII.S.',
    '...I.FSF.I...',
    '.B.I.FFF.I.B.',
    '...IIIIIII...',
    '.BB..B.B..BB.',
    '.BS..BSB..SB.',
    '..B.......B..',
    '.............',
    '.............',
  ],
  // Stage 33 - Crossed Swords
  [
    '.S.........S.',
    '.BS.B...B.SB.',
    '..BSB.S.BSB..',
    '...BSB.BSB...',
    '.F..BSBSB..F.',
    '.FF..BSB..FF.',
    '.FFF..S..FFF.',
    '.FF..BSB..FF.',
    '...BB...BB...',
    '.B.S.BBB.S.B.',
    '.B...B.B...B.',
    '.............',
    '.............',
  ],
  // Stage 34 - Moat Citadel
  [
    '.............',
    '.WWWW.B.WWWW.',
    '.W..W.S.W..W.',
    '.W.BS...SB.W.',
    '.W.BB.F.BB.W.',
    '.....FFF.....',
    '.BSB.FSF.BSB.',
    '.....FFF.....',
    '.WWWW...WWWW.',
    '....BB.BB....',
    '.BS.B...B.SB.',
    '.B.........B.',
    '.............',
  ],
  // Stage 35 - Final Monolid Cat Command Fortress
  [
    '...S..B..S...',
    '.B.S.BSB.S.B.',
    '.B...BBB...B.',
    'WW.S.FFF.S.WW',
    'WW...FSF...WW',
    '.BBB.FFF.BBB.',
    '.S..II.II..S.',
    '...IIBSBII...',
    'WW.IIBBBII.WW',
    '...B.....B...',
    '.BSB.BSB.BSB.',
    '.B.........B.',
    '.............',
  ],
];

export const TOTAL_STAGES = STAGE_LAYOUTS.length;

// Eagle surrounding sub-tile coordinates (8 cells around 12..13, 24..25)
export const EAGLE_WALL_CELLS: Array<{ x: number; y: number }> = [
  { x: 11, y: 23 },
  { x: 12, y: 23 },
  { x: 13, y: 23 },
  { x: 14, y: 23 },
  { x: 11, y: 24 },
  { x: 14, y: 24 },
  { x: 11, y: 25 },
  { x: 14, y: 25 },
];

export function buildStageGrid(stageNumber: number): number[] {
  const idx = ((stageNumber - 1) % TOTAL_STAGES + TOTAL_STAGES) % TOTAL_STAGES;
  const layout = STAGE_LAYOUTS[idx];
  const grid = new Array<number>(GRID_SIZE * GRID_SIZE).fill(TileType.EMPTY);

  const setCell = (x: number, y: number, t: TileType) => {
    if (x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE) {
      grid[y * GRID_SIZE + x] = t;
    }
  };

  const fillBlock = (mx: number, my: number, t: TileType) => {
    const sx = mx * 2;
    const sy = my * 2;
    setCell(sx, sy, t);
    setCell(sx + 1, sy, t);
    setCell(sx, sy + 1, t);
    setCell(sx + 1, sy + 1, t);
  };

  for (let my = 0; my < 13; my++) {
    const row = layout[my] || '.............';
    for (let mx = 0; mx < 13; mx++) {
      const ch = row[mx] || '.';
      const sx = mx * 2;
      const sy = my * 2;
      switch (ch) {
        case 'B':
          fillBlock(mx, my, TileType.BRICK);
          break;
        case 'u':
          setCell(sx, sy, TileType.BRICK);
          setCell(sx + 1, sy, TileType.BRICK);
          break;
        case 'd':
          setCell(sx, sy + 1, TileType.BRICK);
          setCell(sx + 1, sy + 1, TileType.BRICK);
          break;
        case 'l':
          setCell(sx, sy, TileType.BRICK);
          setCell(sx, sy + 1, TileType.BRICK);
          break;
        case 'r':
          setCell(sx + 1, sy, TileType.BRICK);
          setCell(sx + 1, sy + 1, TileType.BRICK);
          break;
        case 'S':
          fillBlock(mx, my, TileType.STEEL);
          break;
        case 't':
          setCell(sx, sy, TileType.STEEL);
          setCell(sx + 1, sy, TileType.STEEL);
          break;
        case 'b':
          setCell(sx, sy + 1, TileType.STEEL);
          setCell(sx + 1, sy + 1, TileType.STEEL);
          break;
        case 'W':
          fillBlock(mx, my, TileType.WATER);
          break;
        case 'F':
          fillBlock(mx, my, TileType.FOREST);
          break;
        case 'I':
          fillBlock(mx, my, TileType.ICE);
          break;
        default:
          break;
      }
    }
  }

  // Clear spawn zones: enemies (0,0), (12,0), (24,0) and players (8,24), (16,24)
  const spawns = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 24, y: 0 },
    { x: 8, y: 24 },
    { x: 16, y: 24 },
  ];
  for (const sp of spawns) {
    setCell(sp.x, sp.y, TileType.EMPTY);
    setCell(sp.x + 1, sp.y, TileType.EMPTY);
    setCell(sp.x, sp.y + 1, TileType.EMPTY);
    setCell(sp.x + 1, sp.y + 1, TileType.EMPTY);
  }

  // Stamp Eagle protective 1-subtile brick wall
  for (const cell of EAGLE_WALL_CELLS) {
    setCell(cell.x, cell.y, TileType.BRICK);
  }

  // Stamp 2x2 Eagle Base at (12..13, 24..25)
  setCell(12, 24, TileType.BASE);
  setCell(13, 24, TileType.BASE);
  setCell(12, 25, TileType.BASE);
  setCell(13, 25, TileType.BASE);

  return grid;
}

/**
 * Generates the 20-enemy wave composition for any stage (1..35),
 * scaling from Basic/Fast in Stage 1 to heavy Armor/Power platoons in later stages.
 */
export function buildStageEnemyQueue(stageNumber: number): EnemyType[] {
  const s = Math.max(1, stageNumber);
  let armorCount = Math.min(8, Math.floor((s + 1) / 3));
  let powerCount = Math.min(6, Math.floor((s + 2) / 3));
  let fastCount = Math.min(6, 2 + Math.floor(s / 4));
  if (s === 1) {
    armorCount = 0;
    powerCount = 0;
    fastCount = 2;
  } else if (s === 2) {
    armorCount = 2;
    powerCount = 0;
    fastCount = 4;
  }
  const basicCount = Math.max(0, 20 - armorCount - powerCount - fastCount);

  const list: EnemyType[] = [];
  // Interleave so waves feel varied and exciting
  let b = basicCount;
  let f = fastCount;
  let p = powerCount;
  let a = armorCount;
  while (list.length < 20) {
    if (b > 0) { list.push('BASIC'); b--; }
    if (f > 0 && list.length < 20) { list.push('FAST'); f--; }
    if (p > 0 && list.length < 20) { list.push('POWER'); p--; }
    if (a > 0 && list.length < 20) { list.push('ARMOR'); a--; }
    if (b === 0 && f === 0 && p === 0 && a === 0) break;
  }
  while (list.length < 20) list.push('BASIC');
  return list;
}
