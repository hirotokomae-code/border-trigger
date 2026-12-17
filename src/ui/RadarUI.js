import { PHYSICS, SQUAD_META } from '../config/constants.js';

/**
 * サイバーSF風リアルタイム2Dタクティカルレーダー。
 * - スキャンライン＆回転スイープビーム
 * - プレイヤーの向きに連動するコンパス方位表示 (N/E/S/W)
 * - 敵感知時のレーダーパルス＆ノイズリング
 * - 壁裏（LOS遮断）およびバッグワーム起動中の敵は非表示
 */
export class RadarUI {
  constructor() {
    this.canvas = document.getElementById('radar-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elStealthBadge = document.getElementById('hud-stealth-badge');
    this.size = this.canvas.width;
    this.half = this.size / 2;
    this.range = PHYSICS.RADAR_RANGE;
    this.sweepAngle = 0;
    this._renderAccum = 0;
    this._sweepGrad = this.ctx.createRadialGradient(this.half, this.half, 4, this.half, this.half, this.half - 10);
    this._sweepGrad.addColorStop(0, 'rgba(52, 245, 168, 0.24)');
    this._sweepGrad.addColorStop(1, 'rgba(56, 217, 255, 0.02)');
  }

  render(player, fighters, physics, dt = 0.016) {
    if (!player) return;

    this.sweepAngle = (this.sweepAngle + dt * 2.1) % (Math.PI * 2);
    // 2Dレーダー再描画＋LOS判定を20Hz（50ms間隔）へ間引いてメインスレッド負荷を1/3へ削減
    this._renderAccum += dt;
    if (this._renderAccum < 0.05) return;
    this._renderAccum = 0;

    this.elStealthBadge.classList.toggle('hidden', !player.bagwormActive);

    const ctx = this.ctx;
    const w = this.size;
    const h = this.size;
    const cx = this.half;
    const cy = this.half;
    const radius = this.half - 10;
    const scale = radius / this.range;

    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, this.half - 2, 0, Math.PI * 2);
    ctx.clip();

    // 距離リング & クロスライン
    ctx.strokeStyle = 'rgba(56, 217, 255, 0.24)';
    ctx.lineWidth = 1;
    for (const rFrac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * rFrac, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(cx, 6);
    ctx.lineTo(cx, h - 6);
    ctx.moveTo(6, cy);
    ctx.lineTo(w - 6, cy);
    ctx.stroke();

    // 回転スキャン・スイープビーム（事前生成グラデーションを再利用）
    ctx.fillStyle = this._sweepGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, this.sweepAngle - 0.55, this.sweepAngle);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(52, 245, 168, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.sweepAngle) * radius, cy + Math.sin(this.sweepAngle) * radius);
    ctx.stroke();

    // 視界コーン（前方扇形）
    ctx.fillStyle = 'rgba(56, 217, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, -Math.PI / 2 - 0.58, -Math.PI / 2 + 0.58);
    ctx.closePath();
    ctx.fill();

    const cosY = Math.cos(player.yaw);
    const sinY = Math.sin(player.yaw);

    const toRadar = (wx, wz) => {
      const dx = wx - player.position.x;
      const dz = wz - player.position.z;
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      return {
        x: cx + rx * scale,
        y: cy + rz * scale,
      };
    };

    // マップ遮蔽物シルエット（通常・破壊可能でバッチ描画してCanvas呼び出しを激減）
    ctx.fillStyle = 'rgba(100, 175, 225, 0.28)';
    ctx.beginPath();
    for (const s of physics.solids) {
      if (s.destroyed || s.destructibleHp) continue;
      const c0 = toRadar(s.minX, s.minZ);
      const c1 = toRadar(s.maxX, s.minZ);
      const c2 = toRadar(s.maxX, s.maxZ);
      const c3 = toRadar(s.minX, s.maxZ);
      ctx.moveTo(c0.x, c0.y);
      ctx.lineTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.closePath();
    }
    ctx.fill();

    ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
    ctx.beginPath();
    for (const s of physics.solids) {
      if (s.destroyed || !s.destructibleHp) continue;
      const c0 = toRadar(s.minX, s.minZ);
      const c1 = toRadar(s.maxX, s.minZ);
      const c2 = toRadar(s.maxX, s.maxZ);
      const c3 = toRadar(s.minX, s.maxZ);
      ctx.moveTo(c0.x, c0.y);
      ctx.lineTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.closePath();
    }
    ctx.fill();

    // キャラクターの描画（味方 / 感知敵）
    const playerEye = player.getEyePosition();
    let enemyDetected = false;
    const pulse = (Math.sin(this.sweepAngle * 3) * 0.5 + 0.5);

    for (const f of fighters) {
      if (!f.alive || f === player) continue;

      const dist = player.position.distanceTo(f.position);
      if (dist > this.range) continue;

      const isAlly = f.team === player.team;

      if (!isAlly) {
        // 原作準拠：バッグワームのみレーダー隠蔽。カメレオンは視覚迷彩のためレーダーには映る！
        if (f.bagwormActive) continue;
        if (!physics.hasLineOfSight(playerEye, f.getCenterPosition())) continue;
        enemyDetected = true;
      }

      const p = toRadar(f.position.x, f.position.z);

      if (isAlly) {
        ctx.fillStyle = '#34f5a8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sqHex = (SQUAD_META[f.team] && SQUAD_META[f.team].hex) || '#ff4d6d';
        // 敵感知パルスリング＋微弱ノイズ（B級ランク戦の部隊別カラー対応）
        ctx.strokeStyle = sqHex;
        ctx.globalAlpha = 0.35 + pulse * 0.45;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6.5 + pulse * 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        const jx = (Math.random() - 0.5) * 1.1;
        const jy = (Math.random() - 0.5) * 1.1;
        ctx.fillStyle = sqHex;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x + jx, p.y - 5.2 + jy);
        ctx.lineTo(p.x + 5.2 + jx, p.y + jy);
        ctx.lineTo(p.x + jx, p.y + 5.2 + jy);
        ctx.lineTo(p.x - 5.2 + jx, p.y + jy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // ホログラムスキャンライン
    ctx.fillStyle = 'rgba(56, 217, 255, 0.045)';
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1);
    }

    // 敵感知時の微弱サイバーノイズバー
    if (enemyDetected && Math.random() < 0.22) {
      ctx.fillStyle = 'rgba(255, 77, 109, 0.14)';
      ctx.fillRect(0, Math.random() * h, w, 2);
    }

    // コンパス方位表示 (N / E / S / W)
    const compassDirs = [
      { label: 'N', wx: 0, wz: -1, color: '#38e8ff' },
      { label: 'E', wx: 1, wz: 0, color: '#88a4be' },
      { label: 'S', wx: 0, wz: 1, color: '#88a4be' },
      { label: 'W', wx: -1, wz: 0, color: '#88a4be' },
    ];
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of compassDirs) {
      const rx = c.wx * cosY - c.wz * sinY;
      const rz = c.wx * sinY + c.wz * cosY;
      const tx = cx + rx * (this.half - 11);
      const ty = cy + rz * (this.half - 11);
      ctx.fillStyle = c.color;
      ctx.fillText(c.label, tx, ty);
    }

    // プレイヤー自身（中央三角）
    ctx.fillStyle = '#38e8ff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 4.5, cy + 5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx - 4.5, cy + 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
