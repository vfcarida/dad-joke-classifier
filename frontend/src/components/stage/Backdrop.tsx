/**
 * Pure SVG + CSS stage scenery (no image files, no loading flicker): banded night sky, pixel stars,
 * cream moon with glow rings, layered pixel city skyline with lit windows, stage floor, velvet
 * curtains and the valance. Geometry comes from a seeded PRNG, so server and client render the same.
 */

const W = 1920;
const SKYLINE_H = 330;
const FLOOR_H = 46;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Building extends Rect {
  windows: Array<Rect & { fill: string; blink: boolean }>;
}

const LAYERS: ReadonlyArray<{ fill: string; minH: number; maxH: number; minW: number; maxW: number; lit: number; seed: number }> = [
  { fill: "#1C1746", minH: 150, maxH: 300, minW: 70, maxW: 140, lit: 0.18, seed: 11 },
  { fill: "#151136", minH: 100, maxH: 240, minW: 80, maxW: 160, lit: 0.26, seed: 23 },
  { fill: "#0D0A24", minH: 60, maxH: 170, minW: 90, maxW: 190, lit: 0.32, seed: 37 },
];

function buildLayer(layer: (typeof LAYERS)[number]): Building[] {
  const rand = mulberry32(layer.seed);
  const buildings: Building[] = [];
  let x = -20 + Math.floor(rand() * 40);
  while (x < W) {
    const w = 8 * Math.round((layer.minW + rand() * (layer.maxW - layer.minW)) / 8);
    const h = 8 * Math.round((layer.minH + rand() * (layer.maxH - layer.minH)) / 8);
    const y = SKYLINE_H - h;
    const windows: Building["windows"] = [];
    for (let wy = y + 16; wy < SKYLINE_H - 16; wy += 24) {
      for (let wx = x + 12; wx < x + w - 16; wx += 20) {
        if (rand() < layer.lit) {
          const ice = rand() < 0.12;
          windows.push({ x: wx, y: wy, w: 8, h: 8, fill: ice ? "#8CE0FF" : "#FFE07D", blink: rand() < 0.02 });
        }
      }
    }
    buildings.push({ x, y, w, h, windows });
    x += w + 8 * Math.floor(rand() * 3);
  }
  return buildings;
}

const SKYLINE = LAYERS.map((layer) => ({ fill: layer.fill, buildings: buildLayer(layer) }));

const STARS = (() => {
  const rand = mulberry32(5);
  return Array.from({ length: 70 }, () => ({
    x: 8 * Math.floor((140 + rand() * 1640) / 8),
    y: 8 * Math.floor((60 + rand() * 520) / 8),
    s: rand() < 0.2 ? 6 : 4,
    twinkle: rand() < 0.2,
    delay: Math.round(rand() * 2800),
  }));
})();

export function Backdrop() {
  return (
    <div className="stage-sky pointer-events-none absolute inset-0" aria-hidden>
      <svg className="absolute inset-0" width={W} height={1080} shapeRendering="crispEdges">
        {STARS.map((star, i) => (
          <rect
            key={i}
            x={star.x}
            y={star.y}
            width={star.s}
            height={star.s}
            fill="#F5E8B5"
            opacity={star.twinkle ? undefined : 0.55}
            className={star.twinkle ? "animate-twinkle" : undefined}
            style={star.twinkle ? { animationDelay: `${star.delay}ms` } : undefined}
          />
        ))}
      </svg>
      {/* Moon with 3 concentric glow rings (flat translucent circles, no blur). */}
      <svg className="absolute" style={{ left: 1500, top: 50 }} width={380} height={380}>
        <circle cx={190} cy={190} r={186} fill="rgba(245,232,181,0.04)" />
        <circle cx={190} cy={190} r={146} fill="rgba(245,232,181,0.08)" />
        <circle cx={190} cy={190} r={106} fill="rgba(245,232,181,0.14)" />
        <circle cx={190} cy={190} r={66} fill="#F5E8B5" />
        <rect x={160} y={162} width={16} height={16} fill="#E4D49A" shapeRendering="crispEdges" />
        <rect x={204} y={196} width={24} height={24} fill="#E4D49A" shapeRendering="crispEdges" />
        <rect x={172} y={214} width={10} height={10} fill="#E4D49A" shapeRendering="crispEdges" />
      </svg>
      <svg className="absolute left-0" style={{ bottom: FLOOR_H }} width={W} height={SKYLINE_H} shapeRendering="crispEdges">
        {SKYLINE.map((layer, li) => (
          <g key={li}>
            {layer.buildings.map((b, bi) => (
              <g key={bi}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={layer.fill} />
                {b.windows.map((win, wi) => (
                  <rect key={wi} x={win.x} y={win.y} width={win.w} height={win.h} fill={win.fill} className={win.blink ? "animate-blink" : undefined} />
                ))}
              </g>
            ))}
          </g>
        ))}
      </svg>
      <div className="absolute inset-x-0 bottom-0" style={{ height: FLOOR_H, background: "#070412", borderTop: "4px solid #1C1746" }} />
      <div className="curtain absolute inset-y-0 left-0" style={{ width: 115 }} />
      <div className="curtain absolute inset-y-0 right-0" style={{ width: 115 }} />
      <div className="valance absolute inset-x-0 top-0" style={{ height: 44 }} />
    </div>
  );
}
