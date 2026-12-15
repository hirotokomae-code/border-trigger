import * as THREE from 'three';

/**
 * 外部画像不要で高品質なPBR用 CanvasTexture（Color / Roughness / Bump / GlowSprite）を生成・キャッシュするファクトリ。
 */
export class ProceduralTextures {
  static _cache = new Map();

  static _get(key, builder) {
    if (this._cache.has(key)) return this._cache.get(key);
    const tex = builder();
    this._cache.set(key, tex);
    return tex;
  }

  /**
   * ソフト発光パーティクル／マズルフラッシュ用の円形ラジアルグローテクスチャ
   */
  static softGlowSprite() {
    return this._get('softGlowSprite', () => {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(220,248,255,0.75)');
      g.addColorStop(0.62, 'rgba(100,210,255,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
  }

  /**
   * 訓練室用：ネオングリッド＆メタリックパネル床テクスチャ
   */
  static cyberFloor() {
    return this._get('cyberFloor', () => {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#071324';
      ctx.fillRect(0, 0, size, size);

      // パネル濃淡＋微細な斜めハッチング
      ctx.fillStyle = '#0b1d35';
      ctx.fillRect(10, 10, 236, 236);
      ctx.fillRect(266, 266, 236, 236);

      ctx.strokeStyle = 'rgba(28, 130, 185, 0.22)';
      ctx.lineWidth = 2;
      for (let i = 64; i < size; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, size);
        ctx.moveTo(0, i);
        ctx.lineTo(size, i);
        ctx.stroke();
      }

      // メインネオン枠（白飛びしない鮮やかシアン）
      ctx.strokeStyle = '#22c8e8';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(2, 2, size - 4, size - 4);

      ctx.fillStyle = '#5ee8ff';
      for (const [x, y] of [[0, 0], [size - 9, 0], [0, size - 9], [size - 9, size - 9]]) {
        ctx.fillRect(x, y, 9, 9);
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(21, 21);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    });
  }

  /**
   * 訓練室床用ラフネスマップ（パネル中央は光沢、溝はマット）
   */
  static cyberFloorRoughness() {
    return this._get('cyberFloorRoughness', () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#686868';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#383838';
      ctx.fillRect(8, 8, 112, 112);
      ctx.fillRect(136, 136, 112, 112);
      ctx.strokeStyle = '#cccccc';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, size - 4, size - 4);

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(21, 21);
      return tex;
    });
  }

  /**
   * 市街地用：アスファルト路面カラーテクスチャ
   */
  static urbanAsphalt() {
    return this._get('urbanAsphalt', () => {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#1b222d';
      ctx.fillRect(0, 0, size, size);

      // 雨上がりの微かな湿り斑
      for (let i = 0; i < 18; i++) {
        const rx = Math.random() * size;
        const ry = Math.random() * size;
        const rad = 28 + Math.random() * 68;
        const g = ctx.createRadialGradient(rx, ry, 4, rx, ry, rad);
        g.addColorStop(0, 'rgba(10, 15, 24, 0.35)');
        g.addColorStop(1, 'rgba(10, 15, 24, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(rx, ry, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // アスファルト粒子
      for (let i = 0; i < 7500; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const v = 22 + Math.floor(Math.random() * 26);
        ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 10})`;
        ctx.fillRect(x, y, 2, 2);
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(22, 22);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    });
  }

  /**
   * 雨上がりの濡れアスファルト用ラフネスマップ（暗い斑＝水たまりで街灯が反射！）
   */
  static urbanAsphaltRoughness() {
    return this._get('urbanAsphaltRoughness', () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      // 基本は乾いたマット路面 (#c8)
      ctx.fillStyle = '#c4c4c4';
      ctx.fillRect(0, 0, size, size);

      // 湿った反射エリア (#30〜#55)
      for (let i = 0; i < 22; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const r = 16 + Math.random() * 44;
        const g = ctx.createRadialGradient(x, y, 2, x, y, r);
        g.addColorStop(0, 'rgba(38, 38, 38, 0.85)');
        g.addColorStop(1, 'rgba(196, 196, 196, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(14, 14);
      return tex;
    });
  }

  /**
   * 市街地ビル側面：コンクリート＆発光窓ファサード＋対応ラフネスマップ
   */
  static buildingFacade(litTint = '#7dd3fc') {
    return this._get(`building_${litTint}`, () => {
      const w = 256;
      const h = 512;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#263040';
      ctx.fillRect(0, 0, w, h);

      // 階ごとのコンクリート外壁テクスチャ＆ウェザリング
      for (let y = 0; y < h; y += 34) {
        ctx.fillStyle = y % 68 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(0, y, w, 34);
        ctx.strokeStyle = 'rgba(12, 18, 28, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // 窓グリッド（暖かい室内光・冷光オフィス・夜景反射ガラス）
      for (let row = 1; row < 14; row++) {
        for (let col = 0; col < 6; col++) {
          const wx = 14 + col * 39;
          const wy = row * 34 + 6;
          const rnd = Math.sin(row * 17.3 + col * 31.7);
          if (rnd > 0.32) {
            const grad = ctx.createLinearGradient(wx, wy, wx, wy + 20);
            grad.addColorStop(0, litTint);
            grad.addColorStop(1, '#3b5169');
            ctx.fillStyle = grad;
          } else if (rnd > -0.25) {
            ctx.fillStyle = '#182436';
          } else {
            ctx.fillStyle = '#0e1624';
          }
          ctx.fillRect(wx, wy, 26, 20);
          // 窓枠＆ブラインド線
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(wx, wy, 26, 20);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    });
  }

  /**
   * ビル側面用ラフネスマップ（窓ガラスだけ光沢反射、コンクリート壁はマット）
   */
  static buildingRoughness() {
    return this._get('buildingRoughness', () => {
      const w = 256;
      const h = 512;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#dedede'; // マットなコンクリート
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#1e1e1e'; // 反射する窓ガラス
      for (let row = 1; row < 14; row++) {
        for (let col = 0; col < 6; col++) {
          ctx.fillRect(14 + col * 39, row * 34 + 6, 26, 20);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    });
  }

  /**
   * 破壊可能バリケード用：警告ハザードストライプテクスチャ
   */
  static destructibleBarrier() {
    return this._get('destructibleBarrier', () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#3f4754';
      ctx.fillRect(0, 0, size, size);

      ctx.strokeStyle = 'rgba(15, 20, 28, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(45, 20);
      ctx.lineTo(80, 95);
      ctx.lineTo(62, 165);
      ctx.moveTo(190, 60);
      ctx.lineTo(155, 130);
      ctx.lineTo(185, 210);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, size - 48, size, 48);
      ctx.clip();
      ctx.fillStyle = '#1e2430';
      ctx.fillRect(0, size - 48, size, 48);
      ctx.fillStyle = '#f59e0b';
      for (let x = -64; x < size + 64; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, size);
        ctx.lineTo(x + 18, size);
        ctx.lineTo(x + 42, size - 48);
        ctx.lineTo(x + 24, size - 48);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
  }

  /**
   * 訓練室用：ボーダー防衛機関ホログラムエンブレム
   */
  static borderEmblem() {
    return this._get('borderEmblem', () => {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const cx = size / 2;
      const cy = size / 2;

      ctx.clearRect(0, 0, size, size);

      ctx.strokeStyle = 'rgba(56, 217, 255, 0.85)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 224, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(52, 245, 168, 0.65)';
      ctx.lineWidth = 3;
      ctx.setLineDash([24, 14]);
      ctx.beginPath();
      ctx.arc(cx, cy, 194, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#7ef8ff';
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = cx + Math.cos(a) * 135;
        const py = cy + Math.sin(a) * 135;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#a5f3fc';
      ctx.font = 'bold 44px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BORDER', cx, cy - 16);
      ctx.font = 'bold 22px Consolas, monospace';
      ctx.fillStyle = '#34f5a8';
      ctx.fillText('TRION SIMULATOR', cx, cy + 32);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
  }

  /**
   * 市街地ネオン看板テクスチャ
   */
  static neonSign(text, bg, fg) {
    return this._get(`sign_${text}`, () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, 248, 88);

      ctx.fillStyle = fg;
      ctx.font = 'bold 34px "Yu Gothic UI", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 50);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
  }
}
