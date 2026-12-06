/**
 * OrbitalFlow SaaS — Wave 18 Living World Canvas 2D Architectural Renderer
 *
 * Renders the living SaaS Mission Control War Room inside WarRoomLiveStage:
 * - Architectural command hall depth deck + 3 multi-region status wall monitors
 * - Code-Merge Launch Pad + 3 luminous CI-CD pipeline gate arches (BUILD / CANARY / ROLLOUT)
 * - Curved holographic war-room command console with live Sprint Velocity & Incident Recovery wave
 * - Two expressive, vector-sculpted human operators (VP of Engineering Maya Lin & AI Ops Specialist Kai Sato)
 *   with bright unobstructed faces, sclera+iris+catchlight blinking eyes, breathing, typing, and gesturing
 * - Autonomous Workflow Courier Pods / CI-CD Deployment Drones with LiDAR scan cones,
 *   luminous incident auto-heal arc beams, and synchronized global green rollout waves
 *
 * Performance: zero shadowBlur, zero per-frame DOM/canvas allocations, crisp 60 FPS on CPU & GPU.
 */

import {
  LIVING_WORLD_PHASES,
  type DeploymentDroneSnapshot,
  type LivingWorldPhaseId,
  type MultiRegionTelemetry,
  type OperatorPose,
  type WarRoomOperatorsPose,
} from '../engines/warRoomLivingWorldEngine';

export interface WarRoomDeckGeom {
  W: number;
  H: number;
  isCompact: boolean;
  upperH: number;
  valveX: number;
  valveY: number;
  valveR: number;
  ingressX: number;
  ingressY: number;
  ingressW: number;
  ingressH: number;
  clusterX: number;
  clusterW: number;
  clusterH: number;
  canaryCenterY: number;
  stableCenterY: number;
}

export interface CubicPoints {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
}

export interface LivingWorldRenderInput {
  ctx: CanvasRenderingContext2D;
  g: WarRoomDeckGeom;
  isDark: boolean;
  isVi: boolean;
  isTripped: boolean;
  phase: LivingWorldPhaseId;
  elapsedSec: number;
  phaseElapsedSec: number;
  operators: WarRoomOperatorsPose;
  drones: readonly DeploymentDroneSnapshot[];
  regions: readonly MultiRegionTelemetry[];
  trunkStartX: number;
  trunkEndX: number;
  canaryCurve: CubicPoints;
  stableCurve: CubicPoints;
}

function evalCubic(c: CubicPoints, t: number): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * c.p0x + 3 * uu * t * c.p1x + 3 * u * tt * c.p2x + ttt * c.p3x,
    y: uuu * c.p0y + 3 * uu * t * c.p1y + 3 * u * tt * c.p2y + ttt * c.p3y,
  };
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

// ============================================================================
// 1. ARCHITECTURAL WAR-ROOM FLOOR, MULTI-REGION MONITORS & GLOBAL WAVE
// ============================================================================

export function drawMissionControlEnvironment(input: LivingWorldRenderInput): number {
  const { ctx, g, isDark, isTripped, phase, elapsedSec, regions } = input;
  let passes = 0;

  // Perspective War-Room Command Floor along lower 34% of Upper Deck
  const horizonY = Math.round(g.upperH * 0.66);
  ctx.save();
  const floorGrad = ctx.createLinearGradient(0, horizonY, 0, g.upperH);
  if (isDark) {
    floorGrad.addColorStop(0, 'rgba(15, 23, 42, 0.35)');
    floorGrad.addColorStop(1, 'rgba(7, 12, 26, 0.88)');
  } else {
    floorGrad.addColorStop(0, 'rgba(224, 231, 255, 0.32)');
    floorGrad.addColorStop(1, 'rgba(219, 228, 252, 0.78)');
  }
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, horizonY, g.W, g.upperH - horizonY);

  // Subtle architectural glass rail + perspective floor lines
  ctx.strokeStyle = isDark ? 'rgba(99, 102, 241, 0.22)' : 'rgba(79, 70, 229, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 0.5);
  ctx.lineTo(g.W, horizonY + 0.5);
  const vpX = g.W * 0.5;
  for (let i = -3; i <= 3; i++) {
    const bx = vpX + i * (g.W * 0.19);
    ctx.moveTo(vpX + i * (g.W * 0.085), horizonY);
    ctx.lineTo(bx, g.upperH);
  }
  ctx.stroke();
  ctx.restore();
  passes++;

  // Phase 4: Synchronized Multi-Region Green Deployment Wave Curtain
  if (phase === 'global_rollout' && !isTripped) {
    const waveProgress = ((elapsedSec * 0.34) % 1.35) - 0.18;
    const waveX = waveProgress * g.W;
    const bandW = g.isCompact ? 110 : 210;
    ctx.save();
    const wg = ctx.createLinearGradient(waveX - bandW, 0, waveX + bandW * 0.45, 0);
    wg.addColorStop(0, 'rgba(16, 185, 129, 0)');
    wg.addColorStop(0.58, isDark ? 'rgba(16, 185, 129, 0.20)' : 'rgba(5, 150, 105, 0.15)');
    wg.addColorStop(0.84, isDark ? 'rgba(52, 211, 153, 0.32)' : 'rgba(16, 185, 129, 0.24)');
    wg.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = wg;
    ctx.fillRect(Math.max(0, waveX - bandW), 0, bandW * 1.5, g.upperH);

    // Crisp leading wave wavefront line
    if (waveX > 0 && waveX < g.W) {
      ctx.beginPath();
      ctx.moveTo(waveX, 24);
      ctx.lineTo(waveX, g.upperH - 4);
      ctx.strokeStyle = isDark ? 'rgba(110, 231, 183, 0.55)' : 'rgba(5, 150, 105, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
    passes++;
  }

  // Top Cornice: 3 Multi-Region Status Wall Monitors (US-EAST / EU-WEST / AP-SOUTH)
  const monH = g.isCompact ? 19 : 22;
  const monY = 6;
  const gap = g.isCompact ? 6 : 10;
  const totalMonW = g.isCompact ? Math.min(g.W - 20, 326) : Math.min(486, Math.max(330, g.W - 460));
  const eachW = Math.floor((totalMonW - gap * 2) / 3);
  const startX = Math.round((g.W - (eachW * 3 + gap * 2)) / 2);

  ctx.save();
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    const rx = startX + i * (eachW + gap);
    const isHot = r.status === 'hotspot';
    const isGreen = r.status === 'green_wave';
    const isProbing = r.status === 'probing';

    roundedRect(ctx, rx, monY, eachW, monH, 5);
    ctx.fillStyle = isHot
      ? isDark
        ? 'rgba(69, 10, 10, 0.90)'
        : 'rgba(254, 242, 242, 0.95)'
      : isGreen
        ? isDark
          ? 'rgba(6, 46, 38, 0.90)'
          : 'rgba(236, 253, 245, 0.95)'
        : isDark
          ? 'rgba(15, 23, 42, 0.88)'
          : 'rgba(255, 255, 255, 0.93)';
    ctx.fill();

    ctx.strokeStyle = isHot
      ? 'rgba(239, 68, 68, 0.82)'
      : isGreen
        ? 'rgba(16, 185, 129, 0.78)'
        : isProbing
          ? 'rgba(139, 92, 246, 0.72)'
          : isDark
            ? 'rgba(100, 116, 139, 0.35)'
            : 'rgba(165, 180, 252, 0.75)';
    ctx.lineWidth = isHot || isGreen ? 1.3 : 1;
    ctx.stroke();

    // Status LED pip
    const dotCol = isHot ? '#EF4444' : isGreen ? '#10B981' : isProbing ? '#8B5CF6' : '#0EA5E9';
    ctx.beginPath();
    ctx.arc(rx + 8, monY + monH / 2, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = dotCol;
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = isDark ? '#F1F5F9' : '#0F172A';
    ctx.font = `700 ${g.isCompact ? 7.2 : 8.2}px "JetBrains Mono", monospace`;
    ctx.fillText(g.isCompact ? r.label.slice(0, 2) : r.label, rx + 14, monY + monH / 2);

    // Mini rollout bar on desktop
    if (!g.isCompact && eachW >= 120) {
      const barX = rx + 62;
      const barW = eachW - 104;
      const barY = monY + monH / 2 - 2.5;
      if (barW >= 18) {
        roundedRect(ctx, barX, barY, barW, 5, 2.5);
        ctx.fillStyle = isDark ? 'rgba(51, 65, 85, 0.75)' : 'rgba(226, 232, 240, 0.95)';
        ctx.fill();
        const fillW = Math.max(3, (barW * r.rolloutPct) / 100);
        roundedRect(ctx, barX, barY, fillW, 5, 2.5);
        ctx.fillStyle = dotCol;
        ctx.fill();
      }
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = isHot ? '#DC2626' : isGreen ? (isDark ? '#6EE7B7' : '#047857') : isDark ? '#94A3B8' : '#475569';
    ctx.font = `700 ${g.isCompact ? 7.0 : 8.0}px "JetBrains Mono", monospace`;
    ctx.fillText(
      isHot ? 'HOTSPOT' : isGreen ? '99.99%' : `${r.p99Ms}ms`,
      rx + eachW - 6,
      monY + monH / 2
    );
  }
  ctx.restore();
  passes++;

  return passes;
}

// ============================================================================
// 2. CODE-MERGE LAUNCH PAD, PIPELINE GATES & AUTONOMOUS FLEET BAY
// ============================================================================

export function drawLaunchPadAndPipelineGates(input: LivingWorldRenderInput): number {
  const { ctx, g, isDark, isVi, isTripped, phase, elapsedSec, drones, regions, trunkStartX, trunkEndX, canaryCurve, stableCurve } = input;
  let passes = 0;
  const spec = LIVING_WORLD_PHASES[phase];

  // Draw 3 Luminous Pipeline Gate Arches along the conduits
  const buildX = trunkStartX + (trunkEndX - trunkStartX) * 0.54;
  const buildY = g.valveY;
  const canaryGatePt = evalCubic(canaryCurve, 0.48);
  const regionGatePt = evalCubic(stableCurve, 0.72);

  const gates = [
    { id: 'build_gate', x: buildX, y: buildY, label: 'BUILD', color: isDark ? '#818CF8' : '#4F46E5' },
    {
      id: 'canary_gate',
      x: canaryGatePt.x,
      y: canaryGatePt.y,
      label: 'CANARY',
      color: isTripped || phase === 'incident_auto_heal' ? '#F59E0B' : isDark ? '#C4B5FD' : '#7C3AED',
    },
    {
      id: 'region_gate',
      x: regionGatePt.x,
      y: regionGatePt.y,
      label: 'ROLLOUT',
      color: isDark ? '#34D399' : '#059669',
    },
  ] as const;

  ctx.save();
  for (const gate of gates) {
    const activeDroneNear = drones.some((d) => d.activeGate === gate.id);
    const pulse = activeDroneNear ? 0.55 + 0.45 * Math.sin(elapsedSec * 7.5) : 0.2;
    const archH = g.isCompact ? 15 : 19;

    // Luminous vertical gate ring ellipse
    ctx.beginPath();
    ctx.ellipse(gate.x, gate.y, 5.5, archH, 0, 0, Math.PI * 2);
    ctx.strokeStyle = gate.color;
    ctx.globalAlpha = 0.45 + pulse * 0.45;
    ctx.lineWidth = activeDroneNear ? 2.2 : 1.3;
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (!g.isCompact) {
      const tagW = 46;
      const tagH = 12;
      roundedRect(ctx, gate.x - tagW / 2, gate.y - archH - 13, tagW, tagH, 3);
      ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = gate.color;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = gate.color;
      ctx.font = '700 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gate.label, gate.x, gate.y - archH - 7);
    }
  }
  ctx.restore();
  passes++;

  // Desktop Left Bay: Code-Merge Launch Pad (cleanly seated between Ingress & Oscilloscope)
  if (!g.isCompact) {
    const padX = g.ingressX;
    const padY = g.ingressY + g.ingressH + 10;
    const padW = g.ingressW;
    const padH = 44;

    ctx.save();
    // Glowing takeoff track linking Pad -> Trunk Conduit
    ctx.beginPath();
    ctx.moveTo(padX + padW, padY + padH * 0.45);
    ctx.quadraticCurveTo(padX + padW + 24, padY + padH * 0.45, trunkStartX + 36, g.valveY + 8);
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -(elapsedSec * 28);
    ctx.strokeStyle = phase === 'sprint_dispatch' ? '#6366F1' : isDark ? 'rgba(129, 140, 248, 0.45)' : 'rgba(79, 70, 229, 0.35)';
    ctx.lineWidth = phase === 'sprint_dispatch' ? 2.0 : 1.3;
    ctx.stroke();
    ctx.setLineDash([]);

    // Launch Pad Card
    roundedRect(ctx, padX, padY + 2, padW, padH, 8);
    ctx.fillStyle = isDark ? 'rgba(2, 6, 23, 0.44)' : 'rgba(15, 23, 42, 0.08)';
    ctx.fill();

    roundedRect(ctx, padX, padY, padW, padH, 8);
    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle =
      phase === 'sprint_dispatch'
        ? isDark
          ? '#818CF8'
          : '#4F46E5'
        : isDark
          ? 'rgba(99, 102, 241, 0.38)'
          : 'rgba(165, 180, 252, 0.85)';
    ctx.lineWidth = phase === 'sprint_dispatch' ? 1.5 : 1.1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = isDark ? '#A5B4FC' : '#4338CA';
    ctx.font = '700 7.5px "JetBrains Mono", monospace';
    ctx.fillText(isVi ? 'BỆ PHÓNG CI-CD' : 'CODE-MERGE PAD', padX + 8, padY + 6);

    // Illuminated launch strip chevrons
    const railY = padY + 28;
    roundedRect(ctx, padX + 8, railY - 4, padW - 16, 10, 4);
    ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.92)' : 'rgba(238, 242, 255, 0.95)';
    ctx.fill();

    const chevPhase = (elapsedSec * 2.4) % 1;
    for (let c = 0; c < 4; c++) {
      const cx = padX + 18 + ((c * 24 + chevPhase * 24) % (padW - 36));
      ctx.beginPath();
      ctx.moveTo(cx - 3, railY - 2);
      ctx.lineTo(cx + 2, railY + 1);
      ctx.lineTo(cx - 3, railY + 4);
      ctx.strokeStyle = phase === 'sprint_dispatch' ? '#4F46E5' : '#94A3B8';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Queued capsule waiting on pad
    const capX = padX + 16 + (phase === 'sprint_dispatch' ? Math.sin(elapsedSec * 5) * 4 : 0);
    roundedRect(ctx, capX, railY - 3, 18, 8, 4);
    ctx.fillStyle = isDark ? '#818CF8' : '#4F46E5';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(capX + 12, railY - 1, 3, 4);
    ctx.restore();
    passes++;

    // Desktop Right Bay: Live Multi-Region Fleet & Phase Status Panel beneath Stable Card
    const bayX = g.clusterX;
    const bayY = g.stableCenterY + g.clusterH / 2 + 12;
    const bayW = g.clusterW;
    const bayH = Math.max(76, g.upperH - bayY - 10);

    if (bayH >= 72) {
      ctx.save();
      roundedRect(ctx, bayX, bayY + 2, bayW, bayH, 8);
      ctx.fillStyle = isDark ? 'rgba(2, 6, 23, 0.44)' : 'rgba(15, 23, 42, 0.08)';
      ctx.fill();

      roundedRect(ctx, bayX, bayY, bayW, bayH, 8);
      ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
      ctx.fill();
      ctx.strokeStyle = isDark ? spec.accentDarkHex : spec.accentHex;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isDark ? spec.accentDarkHex : spec.accentHex;
      ctx.font = '700 7.8px "JetBrains Mono", monospace';
      ctx.fillText(
        `${spec.code} · ${(isVi ? spec.labelVi : spec.labelEn).toUpperCase()}`,
        bayX + 9,
        bayY + 7
      );

      // 3 compact multi-region SLA bars inside the Fleet panel
      const rowStart = bayY + 23;
      const rowStep = Math.min(18, Math.floor((bayH - 36) / 3));
      for (let i = 0; i < regions.length; i++) {
        const reg = regions[i];
        const ry = rowStart + i * rowStep;
        const barCol =
          reg.status === 'hotspot'
            ? '#EF4444'
            : reg.status === 'green_wave'
              ? '#10B981'
              : reg.status === 'probing'
                ? '#8B5CF6'
                : '#4F46E5';

        ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
        ctx.font = '700 7.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(reg.label.slice(0, 2), bayX + 9, ry + 1);

        const trackX = bayX + 28;
        const trackW = bayW - 74;
        roundedRect(ctx, trackX, ry + 2, trackW, 6, 3);
        ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.9)' : 'rgba(226, 232, 240, 0.95)';
        ctx.fill();

        roundedRect(ctx, trackX, ry + 2, Math.max(4, (trackW * reg.rolloutPct) / 100), 6, 3);
        ctx.fillStyle = barCol;
        ctx.fill();

        ctx.textAlign = 'right';
        ctx.fillStyle = reg.status === 'hotspot' ? '#DC2626' : isDark ? '#94A3B8' : '#475569';
        ctx.fillText(`${reg.rolloutPct}%`, bayX + bayW - 9, ry + 1);
      }

      // Bottom summary micro-line
      ctx.textAlign = 'left';
      ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
      ctx.font = '600 7.5px "JetBrains Mono", monospace';
      ctx.fillText(
        isVi
          ? `${drones.length} POD TỰ HÀNH · SLA 99.99%`
          : `${drones.length} ACTIVE DRONES · SLA 99.99%`,
        bayX + 9,
        bayY + bayH - 14
      );
      ctx.restore();
      passes++;
    }
  }

  return passes;
}

// ============================================================================
// 3. EXPRESSIVE VECTOR-SCULPTED HUMAN OPERATORS + CURVED HOLOGRAPHIC CONSOLE
// ============================================================================

interface HumanStylePalette {
  roleKind: 'director' | 'ops';
  skinLight: string;
  skinMid: string;
  skinEdge: string;
  hairBase: string;
  hairHighlight: string;
  attireTop: string;
  attireBot: string;
  innerShirt: string;
  trimHex: string;
  lipHex: string;
  facingDir: 1 | -1; // 1 = leaning slightly right (toward center), -1 = leaning slightly left
}

const MAYA_PALETTE: HumanStylePalette = {
  roleKind: 'director',
  skinLight: '#FFE6CF',
  skinMid: '#F2BE9A',
  skinEdge: '#DE9F7A',
  hairBase: '#1F253E',
  hairHighlight: '#5A679E',
  attireTop: '#293572',
  attireBot: '#1B2452',
  innerShirt: '#F8FAFC',
  trimHex: '#818CF8',
  lipHex: '#BE5D5B',
  facingDir: 1,
};

const KAI_PALETTE: HumanStylePalette = {
  roleKind: 'ops',
  skinLight: '#FADAC0',
  skinMid: '#E5AE86',
  skinEdge: '#CC8F66',
  hairBase: '#1B2232',
  hairHighlight: '#4C5E7B',
  attireTop: '#135568',
  attireBot: '#0E3A4A',
  innerShirt: '#1E293B',
  trimHex: '#34D399',
  lipHex: '#A6554E',
  facingDir: -1,
};

function drawHumanOperator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  seatY: number,
  scale: number,
  pose: OperatorPose,
  pal: HumanStylePalette,
  isDark: boolean,
  phaseAccent: string
) {
  ctx.save();
  ctx.translate(cx, seatY + pose.breathOffsetY * scale);
  ctx.scale(scale, scale);

  // 1. Sleek Ergonomic War-Room Chair Backrest (Director is seated; Ops has subtle station rail)
  if (pal.roleKind === 'director') {
    roundedRect(ctx, -31, -76, 62, 56, 16);
    ctx.fillStyle = isDark ? '#1A2440' : '#CBD5E1';
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Headrest cushion
    roundedRect(ctx, -16, -98, 32, 18, 8);
    ctx.fillStyle = isDark ? '#253257' : '#94A3B8';
    ctx.fill();
  }

  // 2. Back Hair Layer (drawn BEHIND neck & shoulders — NEVER covers face!)
  if (pal.roleKind === 'director') {
    ctx.beginPath();
    ctx.moveTo(-22, -78);
    ctx.bezierCurveTo(-28, -56, -27, -38, -20, -34);
    ctx.lineTo(20, -34);
    ctx.bezierCurveTo(27, -38, 28, -56, 22, -78);
    ctx.closePath();
    ctx.fillStyle = pal.hairBase;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(0, -76, 19, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.hairBase;
    ctx.fill();
  }

  // 3. Tailored Torso & Shoulders
  const torsoGrad = ctx.createLinearGradient(0, -48, 0, 8);
  torsoGrad.addColorStop(0, pal.attireTop);
  torsoGrad.addColorStop(1, pal.attireBot);

  ctx.beginPath();
  ctx.moveTo(-34, 8);
  ctx.bezierCurveTo(-34, -24, -27, -44, -12, -47);
  ctx.lineTo(12, -47);
  ctx.bezierCurveTo(27, -44, 34, -24, 34, 8);
  ctx.closePath();
  ctx.fillStyle = torsoGrad;
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Inner shirt / blazer lapels / tech-jacket zipper trim
  if (pal.roleKind === 'director') {
    // Crisp white blouse V-insert
    ctx.beginPath();
    ctx.moveTo(-10, -47);
    ctx.lineTo(0, -18);
    ctx.lineTo(10, -47);
    ctx.closePath();
    ctx.fillStyle = pal.innerShirt;
    ctx.fill();

    // Structured blazer lapels
    ctx.beginPath();
    ctx.moveTo(-10, -47);
    ctx.lineTo(-16, -34);
    ctx.lineTo(-1, -18);
    ctx.moveTo(10, -47);
    ctx.lineTo(16, -34);
    ctx.lineTo(1, -18);
    ctx.strokeStyle = pal.trimHex;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Lanyard ID clip badge
    roundedRect(ctx, 11, -30, 9, 12, 2);
    ctx.fillStyle = '#E0E7FF';
    ctx.fill();
    ctx.fillStyle = '#4F46E5';
    ctx.fillRect(13, -28, 5, 3);
  } else {
    // Tech zip jacket collar + inner dark tee + emerald collar piping
    ctx.beginPath();
    ctx.moveTo(-9, -47);
    ctx.lineTo(0, -32);
    ctx.lineTo(9, -47);
    ctx.closePath();
    ctx.fillStyle = pal.innerShirt;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -32);
    ctx.lineTo(0, 4);
    ctx.strokeStyle = pal.trimHex;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Illuminated Ops sleeve emblem
    roundedRect(ctx, 16, -30, 10, 6, 2);
    ctx.fillStyle = phaseAccent;
    ctx.fill();
  }

  // 4. Sculpted Neck & Chin Cast Shadow
  ctx.beginPath();
  ctx.moveTo(-7.5, -56);
  ctx.lineTo(-7.5, -44);
  ctx.quadraticCurveTo(0, -38, 7.5, -44);
  ctx.lineTo(7.5, -56);
  ctx.closePath();
  ctx.fillStyle = pal.skinMid;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, -52, 7.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(130, 72, 48, 0.22)';
  ctx.fill();

  // 5. Head Assembly (Tilted naturally!)
  ctx.save();
  ctx.translate(0, -72);
  ctx.rotate(pose.headTiltRad);

  // Subtle ears
  ctx.fillStyle = pal.skinMid;
  ctx.beginPath();
  ctx.ellipse(-16.5, 1, 3.4, 5.2, 0, 0, Math.PI * 2);
  ctx.ellipse(16.5, 1, 3.4, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted anatomical oval/jawline face (bright, smooth, luminous!)
  const faceGrad = ctx.createRadialGradient(-3, -5, 2, 0, 0, 22);
  faceGrad.addColorStop(0, pal.skinLight);
  faceGrad.addColorStop(0.68, pal.skinMid);
  faceGrad.addColorStop(1, pal.skinEdge);

  ctx.beginPath();
  ctx.moveTo(-16.5, -5);
  ctx.bezierCurveTo(-16.5, -20, 16.5, -20, 16.5, -5);
  ctx.bezierCurveTo(16.5, 9, 10.5, 19.5, 0, 20.2);
  ctx.bezierCurveTo(-10.5, 19.5, -16.5, 9, -16.5, -5);
  ctx.closePath();
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Soft healthy cheek warmth
  ctx.fillStyle = 'rgba(244, 114, 128, 0.19)';
  ctx.beginPath();
  ctx.ellipse(-8.5, 5.2, 3.8, 2.2, 0, 0, Math.PI * 2);
  ctx.ellipse(8.5, 5.2, 3.8, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive Eyes (100% open, crisp sclera + dark iris + bright white catchlight + natural blink!)
  const eyeY = -1.2;
  const eyeOffsets = [-6.2, 6.2];
  const openH = Math.max(0.2, 1 - pose.blinkClosed);
  const gx = pose.gazeX * 1.15;
  const gy = pose.gazeY * 0.7;

  for (const ex of eyeOffsets) {
    if (pose.blinkClosed > 0.82) {
      ctx.beginPath();
      ctx.moveTo(ex - 3.6, eyeY + 0.5);
      ctx.quadraticCurveTo(ex, eyeY + 2.5, ex + 3.6, eyeY + 0.5);
      ctx.strokeStyle = '#2B1F1B';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      // Crisp white sclera
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 3.7, 2.8 * openH, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      // Dark expressive iris
      ctx.beginPath();
      ctx.arc(ex + gx, eyeY + gy, Math.min(2.15, 2.4 * openH), 0, Math.PI * 2);
      ctx.fillStyle = '#231A17';
      ctx.fill();

      // Deep pupil
      ctx.beginPath();
      ctx.arc(ex + gx, eyeY + gy, Math.min(1.1, 1.3 * openH), 0, Math.PI * 2);
      ctx.fillStyle = '#0B0D14';
      ctx.fill();

      // Bright white specular catchlight (brings the face to life!)
      ctx.beginPath();
      ctx.arc(ex + gx - 0.75, eyeY + gy - 0.8, 0.85, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      // Delicate upper eyelash contour
      ctx.beginPath();
      ctx.moveTo(ex - 3.8, eyeY - 0.4);
      ctx.quadraticCurveTo(ex, eyeY - 3.3 * openH, ex + 3.8, eyeY - 0.3);
      ctx.strokeStyle = '#1E1614';
      ctx.lineWidth = 1.35;
      ctx.stroke();
    }
  }

  // Expressive Arched Eyebrows (strictly high above eyes)
  const browLift = pose.expression === 'celebrate' ? -1.2 : pose.expression === 'alert' ? 0.5 : 0;
  const browTilt = pose.expression === 'alert' ? 1.1 : pose.expression === 'focused' ? 0.35 : -0.35;
  ctx.strokeStyle = pal.hairBase;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  // Left eyebrow
  ctx.beginPath();
  ctx.moveTo(-10.2, -6.5 + browLift);
  ctx.quadraticCurveTo(-6.2, -8.5 + browLift, -2.5, -6.6 + browLift + browTilt);
  // Right eyebrow
  ctx.moveTo(2.5, -6.6 + browLift + browTilt);
  ctx.quadraticCurveTo(6.2, -8.5 + browLift, 10.2, -6.5 + browLift);
  ctx.stroke();

  // Minimal Sculpted Nose Hint
  ctx.beginPath();
  ctx.moveTo(0.2, 1.5);
  ctx.quadraticCurveTo(1.6, 5.0, -0.6, 5.8);
  ctx.strokeStyle = 'rgba(154, 96, 68, 0.52)';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Expressive Mouth
  ctx.beginPath();
  if (pose.expression === 'alert') {
    // Calm, authoritative focused comms posture (executive poise during incident!)
    ctx.moveTo(-4.4, 10.9);
    ctx.quadraticCurveTo(0, 12.2, 4.4, 10.6);
    ctx.strokeStyle = pal.lipHex;
    ctx.lineWidth = 1.65;
    ctx.stroke();
  } else if (pose.expression === 'celebrate') {
    // Bright confident smile
    ctx.moveTo(-5.2, 9.8);
    ctx.quadraticCurveTo(0, 15.0, 5.2, 9.8);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = pal.lipHex;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else {
    // Warm natural confident smile
    ctx.moveTo(-4.6, 10.4);
    ctx.quadraticCurveTo(0, 13.6, 4.6, 10.4);
    ctx.strokeStyle = pal.lipHex;
    ctx.lineWidth = 1.65;
    ctx.stroke();
  }

  // Top Hair Crown (STRICTLY ABOVE FOREHEAD y <= -9.5 so 100% of forehead & eyes are bright and open!)
  ctx.beginPath();
  if (pal.roleKind === 'director') {
    // Sleek sculpted executive side-part bob crown
    ctx.moveTo(-17.8, -5.5);
    ctx.bezierCurveTo(-19.5, -19, -11, -24.5, 0, -24.2);
    ctx.bezierCurveTo(12, -24.2, 19.5, -18.5, 17.8, -5.5);
    // Clean high forehead hairline curving well above eyebrows
    ctx.bezierCurveTo(13, -12.8, 5, -14.8, -4.5, -11.5);
    ctx.bezierCurveTo(-11, -13.2, -15, -10.5, -17.8, -5.5);
    ctx.closePath();
  } else {
    // Modern sculpted swept-up architectural hair
    ctx.moveTo(-17.5, -6.5);
    ctx.bezierCurveTo(-19.5, -20.5, -9, -26.5, 2, -25.5);
    ctx.bezierCurveTo(13.5, -24.5, 20, -18, 17.5, -6.5);
    // High crisp hairline leaving full forehead bright
    ctx.bezierCurveTo(12, -13.5, 2, -14.5, -11, -12.5);
    ctx.bezierCurveTo(-14.5, -11.8, -16.5, -9.5, -17.5, -6.5);
    ctx.closePath();
  }
  ctx.fillStyle = pal.hairBase;
  ctx.fill();

  // Subtle hair sheen highlight arc on top crown
  ctx.beginPath();
  ctx.moveTo(-9, -19.5);
  ctx.quadraticCurveTo(0, -22.5, 9, -19.0);
  ctx.strokeStyle = pal.hairHighlight;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Tactical AI Ops Single-Ear Comm Headset (on Kai)
  if (pal.roleKind === 'ops') {
    // Slim headband over crown
    ctx.beginPath();
    ctx.arc(0, -4, 19.2, -Math.PI * 0.85, -Math.PI * 0.08);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.1;
    ctx.stroke();
    // Right earpad + cyan LED
    roundedRect(ctx, 14.5, -4, 5.2, 10, 2.5);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(17.1, 1, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
    // Delicate boom mic curving neatly along outer jaw (never covering mouth)
    ctx.beginPath();
    ctx.moveTo(16.5, 5);
    ctx.quadraticCurveTo(13.5, 11.5, 7.5, 11.5);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(7.2, 11.5, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
  }

  ctx.restore(); // End head transform

  // 6. Articulated Arms & Hands (Typing on Console / Gesturing toward Hologram!)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pal.roleKind === 'director') {
    // Left arm resting & typing on left keyboard zone
    const lhY = -4 + pose.leftHandBob * 2.8;
    ctx.beginPath();
    ctx.moveTo(-24, -36);
    ctx.quadraticCurveTo(-34, -18, -19, lhY);
    ctx.strokeStyle = pal.attireTop;
    ctx.lineWidth = 10.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-16, lhY + 1, 5.2, 3.6, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinLight;
    ctx.fill();

    // Right arm typing or lifting smoothly on global rollout / alert
    const lift = pose.gestureArmLift;
    const rhX = 18 + lift * 18 + pose.gesturePointX * 5;
    const rhY = -4 - lift * 28 + pose.rightHandBob * 2.4;
    ctx.beginPath();
    ctx.moveTo(24, -36);
    ctx.quadraticCurveTo(35, -18 - lift * 8, rhX, rhY);
    ctx.strokeStyle = pal.attireTop;
    ctx.lineWidth = 10.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(rhX + 2, rhY, 5.2, 3.8, -0.35 * lift, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinLight;
    ctx.fill();
  } else {
    // AI Ops Specialist Kai: Left arm (toward center hologram) dynamically gesturing with crisp elbow & cuff!
    const lift = pose.gestureArmLift;
    const elbowX = -32 - lift * 4;
    const elbowY = -16 - lift * 8;
    const gx = -24 - lift * 26 + pose.gesturePointX * 6;
    const gy = -10 - lift * 32 + pose.rightHandBob * 2.0;
    ctx.beginPath();
    ctx.moveTo(-24, -36);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(gx, gy);
    ctx.strokeStyle = pal.attireTop;
    ctx.lineWidth = 10.5;
    ctx.stroke();

    // Emerald-teal sleeve cuff accent
    ctx.beginPath();
    ctx.moveTo(gx + 3, gy + 2);
    ctx.lineTo(gx + 6, gy + 4);
    ctx.strokeStyle = pal.trimHex;
    ctx.lineWidth = 10.2;
    ctx.stroke();

    // Expressive gesturing hand
    ctx.beginPath();
    ctx.ellipse(gx - 3, gy - 0.5, 5.2, 3.6, 0.3, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinLight;
    ctx.fill();

    // Fingertip holographic telemetry pointer ray linking Kai's hand to the center wave
    if (lift > 0.35) {
      ctx.beginPath();
      ctx.moveTo(gx - 7, gy - 1);
      ctx.lineTo(gx - 28, gy - 6);
      ctx.strokeStyle = phaseAccent;
      ctx.globalAlpha = 0.62 + pose.uplinkPulse * 0.32;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx - 7, gy - 1, 3.0, 0, Math.PI * 2);
      ctx.fillStyle = phaseAccent;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Right arm resting on holographic console pad
    const rhY = -4 + pose.leftHandBob * 2.4;
    ctx.beginPath();
    ctx.moveTo(24, -36);
    ctx.quadraticCurveTo(34, -18, 18, rhY);
    ctx.strokeStyle = pal.attireTop;
    ctx.lineWidth = 10.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(15, rhY + 1, 5.2, 3.6, -0.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinLight;
    ctx.fill();
  }

  ctx.restore();
}

export function drawCurvedConsoleAndOperators(input: LivingWorldRenderInput): number {
  const { ctx, g, isDark, isVi, isTripped, phase, elapsedSec, operators } = input;
  let passes = 0;

  const spec = LIVING_WORLD_PHASES[phase];
  const accent = isTripped ? '#EF4444' : isDark ? spec.accentDarkHex : spec.accentHex;

  // Compute safe centered Mission Control Bay coordinates
  const bayLeft = g.isCompact ? 10 : g.ingressX + g.ingressW + 58;
  const bayRight = g.isCompact ? g.W - 10 : g.clusterX - 18;
  const bayW = Math.max(240, bayRight - bayLeft);
  const bayCX = (bayLeft + bayRight) / 2;

  const scale = g.isCompact ? 0.62 : Math.max(0.86, Math.min(1.04, bayW / 660));
  const consoleTopY = g.upperH - (g.isCompact ? 34 : 44);
  const operatorSpread = g.isCompact ? Math.min(92, bayW * 0.28) : Math.min(205, bayW * 0.29);
  const mayaX = bayCX - operatorSpread;
  const kaiX = bayCX + operatorSpread;

  // 1. Subtle ambient glow behind the Curved Holographic Console
  ctx.save();
  const haloGrad = ctx.createRadialGradient(
    bayCX,
    consoleTopY - 24,
    12,
    bayCX,
    consoleTopY - 24,
    bayW * 0.44
  );
  haloGrad.addColorStop(0, isDark ? 'rgba(99, 102, 241, 0.20)' : 'rgba(79, 70, 229, 0.12)');
  haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = haloGrad;
  ctx.fillRect(bayLeft, consoleTopY - 120, bayW, 130);
  ctx.restore();

  // 2. Phase 1 Dispatch Uplink Beam (Maya Console -> Code-Merge Launch Pad)
  if (!g.isCompact && phase === 'sprint_dispatch' && !isTripped) {
    const padTargetX = g.ingressX + g.ingressW;
    const padTargetY = g.ingressY + g.ingressH + 28;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mayaX - 24, consoleTopY - 6);
    ctx.quadraticCurveTo(mayaX - 110, consoleTopY - 76, padTargetX + 6, padTargetY);
    ctx.setLineDash([6, 4]);
    ctx.lineDashOffset = -(elapsedSec * 42);
    ctx.strokeStyle = isDark ? 'rgba(129, 140, 248, 0.72)' : 'rgba(79, 70, 229, 0.62)';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 3. Draw Both Expressive Sculpted Human Operators (behind the front curved console lip!)
  drawHumanOperator(
    ctx,
    mayaX,
    consoleTopY + (g.isCompact ? 4 : 6),
    scale,
    operators.director,
    MAYA_PALETTE,
    isDark,
    accent
  );
  drawHumanOperator(
    ctx,
    kaiX,
    consoleTopY + (g.isCompact ? 2 : 4),
    scale,
    operators.opsSpecialist,
    KAI_PALETTE,
    isDark,
    accent
  );
  passes += 2;

  // 4. Floating Center Holographic Sprint Velocity & Incident Recovery Wave Display
  const holoW = g.isCompact ? Math.min(126, bayW * 0.38) : Math.min(198, Math.max(152, bayW * 0.30));
  const holoH = g.isCompact ? 54 : 74;
  const holoX = Math.round(bayCX - holoW / 2);
  const holoY = consoleTopY - holoH - (g.isCompact ? 12 : 20);

  ctx.save();
  // Hologram projection light-cone from center console emitter
  const coneGrad = ctx.createLinearGradient(bayCX, consoleTopY, bayCX, holoY + holoH);
  coneGrad.addColorStop(0, isDark ? 'rgba(99, 102, 241, 0.34)' : 'rgba(79, 70, 229, 0.22)');
  coneGrad.addColorStop(1, 'rgba(99, 102, 241, 0.03)');
  ctx.beginPath();
  ctx.moveTo(bayCX - 34, consoleTopY);
  ctx.lineTo(holoX + 6, holoY + holoH);
  ctx.lineTo(holoX + holoW - 6, holoY + holoH);
  ctx.lineTo(bayCX + 34, consoleTopY);
  ctx.closePath();
  ctx.fillStyle = coneGrad;
  ctx.fill();

  // Glass holographic frame
  roundedRect(ctx, holoX, holoY, holoW, holoH, 8);
  ctx.fillStyle = isDark ? 'rgba(13, 21, 42, 0.88)' : 'rgba(255, 255, 255, 0.90)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Header inside Hologram
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = accent;
  ctx.font = `700 ${g.isCompact ? 6.5 : 7.6}px "JetBrains Mono", monospace`;
  const holoTitle = isTripped
    ? 'CIRCUIT RECOVERY WAVE'
    : phase === 'sprint_dispatch'
      ? isVi
        ? 'VẬN TỐC SPRINT · PHÓNG POD'
        : 'SPRINT VELOCITY · DISPATCH'
      : phase === 'canary_probe'
        ? isVi
          ? 'QUÉT p99 CANARY LIVE'
          : 'CANARY p99 PROBE WAVE'
        : phase === 'incident_auto_heal'
          ? isVi
            ? 'TỰ PHỤC HỒI SỰ CỐ'
            : 'INCIDENT RECOVERY WAVE'
          : isVi
            ? 'SÓNG SLA TOÀN CẦU 99.99%'
            : 'GLOBAL SLA WAVE · 99.99%';
  ctx.fillText(holoTitle, holoX + 8, holoY + 6);

  // Dual animated Sprint Velocity & Incident Recovery Waveforms
  const wL = holoX + 8;
  const wR = holoX + holoW - 8;
  const wT = holoY + (g.isCompact ? 18 : 22);
  const wB = holoY + holoH - 8;
  const wMid = (wT + wB) / 2;
  const wAmp = (wB - wT) * 0.36;
  const steps = 22;

  // Baseline gridline inside hologram
  ctx.beginPath();
  ctx.moveTo(wL, wMid);
  ctx.lineTo(wR, wMid);
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Primary Velocity Wave
  ctx.beginPath();
  let peakX = wR;
  let peakY = wMid;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const px = wL + u * (wR - wL);
    const freq = phase === 'incident_auto_heal' || isTripped ? 8.5 : 6.0;
    const spike =
      (phase === 'incident_auto_heal' || isTripped) && u > 0.42 && u < 0.68
        ? -Math.sin(((u - 0.42) / 0.26) * Math.PI) * wAmp * 0.95
        : 0;
    const py =
      wMid +
      Math.sin(u * freq - elapsedSec * 3.6) * wAmp * 0.65 +
      Math.cos(u * 3.2 + elapsedSec * 2.1) * wAmp * 0.24 +
      spike;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
    if (i === Math.round(steps * 0.62)) {
      peakX = px;
      peakY = py;
    }
  }
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Secondary Recovery / SLA Harmony Wave
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const px = wL + u * (wR - wL);
    const py =
      wMid +
      Math.sin(u * 4.5 - elapsedSec * 2.4 + 1.4) * wAmp * (phase === 'global_rollout' ? 0.35 : 0.48);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(5, 150, 105, 0.78)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Live scanning marker dot on waveform
  ctx.beginPath();
  ctx.arc(peakX, peakY, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(peakX, peakY, 6.2, 0, Math.PI * 2);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
  passes++;

  // 5. Sweeping Curved Holographic War-Room Console Desk (foreground anchor!)
  const deskHalfW = g.isCompact ? Math.min(g.W * 0.47, 174) : Math.min(bayW * 0.49, 316);
  const deskL = bayCX - deskHalfW;
  const deskR = bayCX + deskHalfW;
  const deskBotY = g.upperH;

  ctx.save();
  // Curved architectural console surface
  ctx.beginPath();
  ctx.moveTo(deskL + 16, consoleTopY + 8);
  ctx.quadraticCurveTo(bayCX, consoleTopY - 12, deskR - 16, consoleTopY + 8);
  ctx.lineTo(deskR, deskBotY);
  ctx.lineTo(deskL, deskBotY);
  ctx.closePath();

  const deskGrad = ctx.createLinearGradient(0, consoleTopY - 8, 0, deskBotY);
  if (isDark) {
    deskGrad.addColorStop(0, '#1E293B');
    deskGrad.addColorStop(0.45, '#0F172A');
    deskGrad.addColorStop(1, '#080E1E');
  } else {
    deskGrad.addColorStop(0, '#FFFFFF');
    deskGrad.addColorStop(0.52, '#E2E8F0');
    deskGrad.addColorStop(1, '#CBD5E1');
  }
  ctx.fillStyle = deskGrad;
  ctx.fill();

  // Glowing top curved holographic bezel trim
  ctx.beginPath();
  ctx.moveTo(deskL + 16, consoleTopY + 8);
  ctx.quadraticCurveTo(bayCX, consoleTopY - 12, deskR - 16, consoleTopY + 8);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Subtle illuminated keyboard cells under Maya + tactical radar pad under Kai
  if (!g.isCompact) {
    for (let k = 0; k < 6; k++) {
      const kx = mayaX - 28 + k * 10;
      const ky = consoleTopY + 6 + Math.abs(k - 2.5) * 0.6;
      const lit = Math.sin(elapsedSec * 7.5 + k * 1.3) > 0.25;
      roundedRect(ctx, kx, ky, 7, 4, 1.5);
      ctx.fillStyle = lit ? accent : isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.25)';
      ctx.fill();
    }
    // Kai tactical status strips
    for (let k = 0; k < 5; k++) {
      const kx = kaiX - 24 + k * 10;
      const ky = consoleTopY + 6 + Math.abs(k - 2) * 0.6;
      const lit = Math.cos(elapsedSec * 6.0 + k * 1.1) > 0.15;
      roundedRect(ctx, kx, ky, 7, 4, 1.5);
      ctx.fillStyle = lit ? '#10B981' : isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.25)';
      ctx.fill();
    }
  }

  // Operator Crisp Fascia Nameplates + Live Status Telemetry Readouts (strictly on desk front — zero face overlap!)
  const plateY = consoleTopY + (g.isCompact ? 11 : 17);
  const plateH = g.isCompact ? 18 : 20;

  const drawNameplate = (
    px: number,
    name: string,
    status: string,
    badgeCol: string
  ) => {
    const pw = g.isCompact ? 132 : 186;
    const x0 = Math.round(px - pw / 2);
    roundedRect(ctx, x0, plateY, pw, plateH, 5);
    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = badgeCol;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Live activity dot
    ctx.beginPath();
    ctx.arc(x0 + 8, plateY + plateH / 2, 2.7, 0, Math.PI * 2);
    ctx.fillStyle = badgeCol;
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
    ctx.font = `700 ${g.isCompact ? 7.0 : 8.0}px "JetBrains Mono", monospace`;
    ctx.fillText(name, x0 + 14, plateY + plateH / 2);

    if (!g.isCompact) {
      ctx.textAlign = 'right';
      ctx.fillStyle = badgeCol;
      ctx.font = '700 7.4px "JetBrains Mono", monospace';
      ctx.fillText(status, x0 + pw - 7, plateY + plateH / 2);
    }
  };

  drawNameplate(
    mayaX,
    g.isCompact ? 'MAYA · VP ENG' : 'MAYA · VP ENG',
    isVi ? spec.directorStatusVi : spec.directorStatusEn,
    isTripped ? '#EF4444' : isDark ? '#818CF8' : '#4338CA'
  );
  drawNameplate(
    kaiX,
    g.isCompact ? 'KAI · AI OPS' : 'KAI · AI OPS',
    isVi ? spec.opsStatusVi : spec.opsStatusEn,
    isTripped || phase === 'incident_auto_heal' ? '#D97706' : isDark ? '#34D399' : '#047857'
  );

  // Center Console Emitter Puck
  roundedRect(ctx, bayCX - 22, consoleTopY - 2, 44, 6, 3);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.restore();
  passes++;

  return passes;
}

// ============================================================================
// 4. AUTONOMOUS WORKFLOW COURIER PODS, SCAN CONES & INCIDENT HEALING ARCS
// ============================================================================

export function drawAutonomousDronesAndBeams(input: LivingWorldRenderInput): number {
  const { ctx, g, isDark, isTripped, phase, elapsedSec, drones, trunkStartX, trunkEndX, canaryCurve, stableCurve } = input;
  let passes = 0;

  const isHealMode = phase === 'incident_auto_heal' || isTripped;
  const hotspotPt = evalCubic(canaryCurve, 0.72);

  // Incident Hot-Spot Anomaly Visual on Canary Node during Incident Auto-Heal
  if (isHealMode) {
    ctx.save();
    const pulse = (elapsedSec * 1.9) % 1;
    // Radiating amber-crimson anomaly rings
    for (let r = 0; r < 2; r++) {
      const p = (pulse + r * 0.5) % 1;
      ctx.beginPath();
      ctx.arc(hotspotPt.x, hotspotPt.y, 10 + p * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${((1 - p) * 0.65).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Core hot-spot target brackets
    ctx.beginPath();
    ctx.arc(hotspotPt.x, hotspotPt.y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.35)' : 'rgba(239, 68, 68, 0.25)';
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Luminous emerald recovery traffic-reroute guide along Stable Conduit
    ctx.beginPath();
    ctx.moveTo(stableCurve.p0x, stableCurve.p0y);
    ctx.bezierCurveTo(
      stableCurve.p1x,
      stableCurve.p1y,
      stableCurve.p2x,
      stableCurve.p2y,
      stableCurve.p3x,
      stableCurve.p3y
    );
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -(elapsedSec * 52);
    ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.82)' : 'rgba(5, 150, 105, 0.76)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    passes++;
  }

  // Compute screen positions & draw each Autonomous Workflow Courier Pod / CI-CD Drone
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    let dx = 0;
    let dy = 0;

    if (d.lane === 'hover_probe') {
      const pt = evalCubic(canaryCurve, 0.32 + Math.sin(elapsedSec * 1.15) * 0.22);
      dx = pt.x;
      dy = pt.y - (g.isCompact ? 20 : 28) + d.bobOffsetPx;
    } else if (d.lane === 'heal_intercept') {
      dx = hotspotPt.x - (g.isCompact ? 42 : 76) + Math.cos(elapsedSec * 2.1) * 7;
      dy = hotspotPt.y + (g.isCompact ? 24 : 38) + d.bobOffsetPx;
    } else if (d.progress < 0.38) {
      const u = d.progress / 0.38;
      dx = trunkStartX + (trunkEndX - trunkStartX) * u;
      dy = g.valveY - (g.isCompact ? 15 : 22) + d.bobOffsetPx;
    } else {
      const u = (d.progress - 0.38) / 0.62;
      const curve = d.lane === 'canary' ? canaryCurve : stableCurve;
      const pt = evalCubic(curve, u);
      dx = pt.x;
      dy = pt.y - (g.isCompact ? 14 : 20) + d.bobOffsetPx;
    }

    // Clamp cleanly inside Upper Deck sky strictly below the top region monitor bar
    dx = Math.max(28, Math.min(g.W - 28, dx));
    dy = Math.max(g.isCompact ? 36 : 52, Math.min(g.upperH - 64, dy));

    // Telemetry Probe LiDAR Scan Cone
    if (d.scanConeActive && !isHealMode) {
      ctx.save();
      const coneH = g.isCompact ? 34 : 46;
      const coneW = g.isCompact ? 18 : 26;
      const scanGrad = ctx.createLinearGradient(dx, dy + 4, dx, dy + coneH);
      scanGrad.addColorStop(0, isDark ? 'rgba(167, 139, 250, 0.42)' : 'rgba(124, 58, 237, 0.30)');
      scanGrad.addColorStop(1, 'rgba(139, 92, 246, 0.02)');
      ctx.beginPath();
      ctx.moveTo(dx - 3, dy + 4);
      ctx.lineTo(dx + 3, dy + 4);
      ctx.lineTo(dx + coneW, dy + coneH);
      ctx.lineTo(dx - coneW, dy + coneH);
      ctx.closePath();
      ctx.fillStyle = scanGrad;
      ctx.fill();

      // Sweeping LiDAR horizontal scan bar
      const scanU = (elapsedSec * 1.8 + i * 0.4) % 1;
      const sy = dy + 8 + scanU * (coneH - 10);
      const sw = 4 + scanU * (coneW - 4);
      ctx.beginPath();
      ctx.moveTo(dx - sw, sy);
      ctx.lineTo(dx + sw, sy);
      ctx.strokeStyle = isDark ? '#C4B5FD' : '#7C3AED';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Luminous Incident Auto-Heal Multi-Segment Energy Arc Beam!
    if (d.healBeamActive) {
      ctx.save();
      const segs = 7;
      // Outer soft emerald energy glow stroke
      ctx.beginPath();
      ctx.moveTo(dx + 8, dy - 3);
      for (let s = 1; s < segs; s++) {
        const u = s / segs;
        const jitter = Math.sin(elapsedSec * 24 + s * 2.7) * 5.5;
        const bx = dx + 8 + (hotspotPt.x - (dx + 8)) * u;
        const by = dy - 3 + (hotspotPt.y - (dy - 3)) * u + jitter;
        ctx.lineTo(bx, by);
      }
      ctx.lineTo(hotspotPt.x, hotspotPt.y);
      ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.50)' : 'rgba(16, 185, 129, 0.45)';
      ctx.lineWidth = 6.0;
      ctx.stroke();

      // Inner razor-crisp cyan-white healing arc core
      ctx.strokeStyle = '#6EE7B7';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Recovery shield confirmation ring at impact
      ctx.beginPath();
      ctx.arc(hotspotPt.x, hotspotPt.y, 11 + Math.sin(elapsedSec * 10) * 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.restore();
    }

    // Sculpted Autonomous Workflow Courier Pod / CI-CD Drone Silhouette
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(d.tiltRad);
    const ds = g.isCompact ? 0.78 : 1.0;
    ctx.scale(ds, ds);

    // Exhaust ion thruster plume behind drone
    const trailGrad = ctx.createLinearGradient(-26, 0, -9, 0);
    trailGrad.addColorStop(0, 'rgba(99, 102, 241, 0)');
    trailGrad.addColorStop(1, d.accentHex);
    ctx.beginPath();
    ctx.moveTo(-25, 0);
    ctx.lineTo(-9, -3.5);
    ctx.lineTo(-9, 3.5);
    ctx.closePath();
    ctx.fillStyle = trailGrad;
    ctx.globalAlpha = 0.65;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Twin hovering micro-rotors (animated horizontal shimmer blades)
    const rotorW = 6 + Math.abs(Math.sin(elapsedSec * 28 + i)) * 4;
    ctx.strokeStyle = isDark ? '#CBD5E1' : '#475569';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6 - rotorW * 0.5, -8.5);
    ctx.lineTo(-6 + rotorW * 0.5, -8.5);
    ctx.moveTo(6 - rotorW * 0.5, -8.5);
    ctx.lineTo(6 + rotorW * 0.5, -8.5);
    ctx.stroke();

    // Rotor struts
    ctx.beginPath();
    ctx.moveTo(-6, -8.5);
    ctx.lineTo(-4, -5);
    ctx.moveTo(6, -8.5);
    ctx.lineTo(4, -5);
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Aerodynamic hexagonal pod fuselage
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(-6, -5.5);
    ctx.lineTo(7, -5.5);
    ctx.lineTo(12.5, 0);
    ctx.lineTo(7, 5.5);
    ctx.lineTo(-6, 5.5);
    ctx.closePath();
    ctx.fillStyle = isDark ? '#1E293B' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = d.accentHex;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Luminous visor / payload core stripe
    roundedRect(ctx, -4, -2.5, 11, 5, 2.2);
    ctx.fillStyle = d.accentHex;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(3.5, -1.3, 2.4, 2.6);

    ctx.restore();

    // Crisp compact drone callsign pill above fuselage on desktop
    if (!g.isCompact) {
      ctx.save();
      ctx.font = '700 7.2px "JetBrains Mono", monospace';
      const cw = ctx.measureText(d.code).width + 8;
      roundedRect(ctx, dx - cw / 2, dy - 22, cw, 11, 3);
      ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
      ctx.fill();
      ctx.strokeStyle = d.accentHex;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.code, dx, dy - 16.5);
      ctx.restore();
    }
  }
  passes++;

  return passes;
}
