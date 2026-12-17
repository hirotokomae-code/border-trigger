import { PHYSICS, SQUAD_META } from '../config/constants.js';

/**
 * サイバーSF風リアルタイム2Dタクティカルレーダー（原作準拠）。
 * - バッグワーム起動時以外、距離・遮蔽物に関係なく全ユニット（味方＆敵）を常時表示
 * - 味方はバッグワーム起動中でも表示（ステルスリング付き）
 * - 敵はバッグワーム起動中のみレーダーから完全消去
 * - マップ全体を見渡せる広域スケール＋範囲外ユニットの端クランプ表示
 */
export class RadarUI {
  constructor() {
    this.canvas = document.getElementById('radar-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elStealthBadge = document.getElementById('hud-stealth-badge');
    this.elFooter = document.getElementById('radar-footer');
    this.size = this.canvas.width;
    this.half = this.size / 2;
    this.range = PHYSICS.RADAR_RANGE;
    this.sweepAngle = 0;
    this._renderAccum = 0;
    this._lastFooterText = '';
    this._sweepGrad = this.ctx.createRadialGradient(this.half, this.half, 4, this.half, this.half, this.half - 10);
    this._sweepGrad.addColorStop(0, 'rgba(52, 245, 168, 0.24)');
    this._sweepGrad.addColorStop(1, 'rgba(56, 217, 255, 0.02)');
  }

  setMapSize(mapSize) {
    if (typeof mapSize === 'number' && mapSize > 0) {
      // マップ全体が見渡せるよう、マップ幅に応じた広域レンジへ自動調整
      this.range = Math.max(82, Math.round(mapSize * 0.96));
    } else {
      this.range = PHYSICS.RADAR_RANGE;
    }
    this._lastFooterText = '';
  }

  render(player, fighters, physics, dt = 0.016) {
    if (!player) return;

    this.sweepAngle = (this.sweepAngle + dt * 2.1) % (Math.PI * 2);
    // 2Dレーダー再描画を20Hz（50ms間隔）へ間引いてメインスレッド負荷を削減
    this._renderAccum += dt;
    if (this._renderAccum < 0.05) return;
    this._renderAccum = 0;

    if (this.elStealthBadge) {
      this.elStealthBadge.classList.toggle('hidden', !player.bagwormActive);
    }
    if (this.elFooter) {
      const footerText = player.bagwormActive
        ? `RANGE ${this.range}M // BAGWORM STEALTH`
        : `RANGE ${this.range}M // ALL-UNIT SCAN`;
      if (this._lastFooterText !== footerText) {
        this._lastFooterText = footerText;
        this.elFooter.textContent = footerText;
      }
    }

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

    // マップ遮蔽物シルエット（中大型建物・小型遮蔽で色分けバッチ描画。破壊済みは即除外）
    ctx.fillStyle = 'rgba(100, 175, 225, 0.28)';
    ctx.beginPath();
    for (const s of physics.solids) {
      if (s.destroyed || s.tier === 'small' || s.isEscudo) continue;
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
      if (s.destroyed || (s.tier !== 'small' && !s.isEscudo)) continue;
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

    // キャラクターの描画（原作準拠：バッグワーム起動中の敵のみ非表示、それ以外は距離・遮蔽に関係なく常時表示）
    let enemyDetected = false;
    const pulse = Math.sin(this.sweepAngle * 3) * 0.5 + 0.5;
    const maxBlipR = radius - 6;

    for (const f of fighters) {
      if (!f.alive || f === player) continue;

      const isAlly = f.team === player.team;

      if (!isAlly) {
        // 原作準拠：バッグワーム起動中の敵のみレーダーから完全消去（距離・遮蔽・カメレオンは問わない）
        if (f.bagwormActive) continue;
        enemyDetected = true;
      }

      const raw = toRadar(f.position.x, f.position.z);
      let ox = raw.x - cx;
      let oy = raw.y - cy;
      const rDist = Math.hypot(ox, oy);
      const clamped = rDist > maxBlipR;
      if (clamped && rDist > 0.001) {
        ox = (ox / rDist) * maxBlipR;
        oy = (oy / rDist) * maxBlipR;
      }
      const px = cx + ox;
      const py = cy + oy;

      if (isAlly) {
        // 味方（青・緑系）— バッグワーム起動中の味方も引き続き映り、ステルスリングで明示
        if (f.bagwormActive) {
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(px, py, 6.4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#34f5a8';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(px, py, 4.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const sqHex = (SQUAD_META[f.team] && SQUAD_META[f.team].hex) || '#ff3b5c';
        // 敵感知パルスリング（B級ランク戦の部隊別カラー対応・通常戦は赤系）
        ctx.strokeStyle = sqHex;
        ctx.globalAlpha = 0.32 + pulse * 0.42;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(px, py, (clamped ? 5.2 : 6.2) + pulse * 3.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        const rSize = clamped ? 4.4 : 5.1;
        ctx.fillStyle = sqHex;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(px, py - rSize);
        ctx.lineTo(px + rSize, py);
        ctx.lineTo(px, py + rSize);
        ctx.lineTo(px - rSize, py);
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
    if (enemyDetected && Math.random() < 0.16) {
      ctx.fillStyle = 'rgba(255, 77, 109, 0.12)';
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

    // プレイヤー自身（白・黄色の明確な方向矢印アイコン）
    if (player.bagwormActive) {
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7.5);
    ctx.lineTo(cx + 5.2, cy + 5.5);
    ctx.lineTo(cx, cy + 2.4);
    ctx.lineTo(cx - 5.2, cy + 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}
