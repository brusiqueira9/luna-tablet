/* Motor Canvas 2D leve (30fps) para GPU Mali-400 MP2 / Android 5.1.1 — Zero WebGL2 */

export class NucleoLuna2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.corHex = '#f2ede4';
    this.energia = 0;
    this.pausado = false;
    this.angulo = 0;
    this.ultimoQuadro = 0;
    this.timer = null;

    // 220 partículas em espiral Fibonacci 3D projetadas em 2D
    const total = 220;
    const phi = Math.PI * (3 - Math.sqrt(5));
    this.pontos = [];
    for (let i = 0; i < total; i++) {
      const y = 1 - (i / (total - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = phi * i;
      this.pontos.push({
        x: Math.cos(theta) * r,
        y,
        z: Math.sin(theta) * r,
        fase: (i / total) * Math.PI * 6,
      });
    }
  }

  definirCor(hex) {
    if (typeof hex === 'string' && hex.startsWith('#')) this.corHex = hex;
  }

  definirEnergia(valor) {
    this.energia = Math.max(0, Math.min(1, Number(valor) || 0));
  }

  definirPausado(pausado) {
    this.pausado = Boolean(pausado);
    if (!this.pausado && !this.timer) this.iniciar();
  }

  iniciar() {
    if (this.timer) return;
    const passo = (agora) => {
      if (this.pausado) {
        this.timer = null;
        return;
      }
      // Limita a ~30 fps para economizar CPU/bateria no SM-T285M
      if (agora - this.ultimoQuadro >= 32) {
        this.ultimoQuadro = agora;
        this.desenhar(agora * 0.001);
      }
      this.timer = requestAnimationFrame(passo);
    };
    this.timer = requestAnimationFrame(passo);
  }

  desenhar(t) {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const raio = Math.min(w, h) * 0.3;

    ctx.clearRect(0, 0, w, h);

    this.angulo += 0.012 + this.energia * 0.035;
    const cosY = Math.cos(this.angulo);
    const sinY = Math.sin(this.angulo);
    const cosX = Math.cos(0.28);
    const sinX = Math.sin(0.28);

    // 3 anéis orbitais elípticos inclinados
    const aneis = [
      { rx: raio * 1.44, ry: raio * 0.56, rot: 0.45 + t * 0.25, op: 0.42 },
      { rx: raio * 1.56, ry: raio * 0.48, rot: -0.62 - t * 0.19, op: 0.30 },
      { rx: raio * 1.34, ry: raio * 0.64, rot: 1.25 + t * 0.14, op: 0.22 },
    ];
    for (let i = 0; i < aneis.length; i++) {
      const a = aneis[i];
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, a.rx, a.ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = this.corHex;
      ctx.globalAlpha = a.op + this.energia * 0.22;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Nó satélite orbital
      const angNo = t * (1.1 + i * 0.35);
      const nx = Math.cos(angNo) * a.rx;
      const ny = Math.sin(angNo) * a.ry;
      ctx.beginPath();
      ctx.arc(nx, ny, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#f2ede4';
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.restore();
    }

    // Núcleo escuro interno
    ctx.beginPath();
    ctx.arc(cx, cy, raio * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = '#141722';
    ctx.globalAlpha = 0.95;
    ctx.fill();

    // Partículas Fibonacci 3D
    for (let i = 0; i < this.pontos.length; i++) {
      const p = this.pontos[i];
      const onda = Math.sin(p.y * 5 + t * 3 + p.fase) * (0.04 + this.energia * 0.18);
      const px = p.x * (1 + onda);
      const py = p.y * (1 + onda);
      const pz = p.z * (1 + onda);

      const rx = px * cosY + pz * sinY;
      const rz = -px * sinY + pz * cosY;
      const ry = py * cosX - rz * sinX;
      const zFinal = py * sinX + rz * cosX;

      const escala = 2.5 / (3.1 - zFinal);
      const sx = cx + rx * raio * escala;
      const sy = cy + ry * raio * escala;
      const prof = (zFinal + 1.2) / 2.4;
      const tam = Math.max(0.9, (1.1 + prof * 1.9) * (1 + this.energia * 0.25));

      ctx.beginPath();
      ctx.arc(sx, sy, tam, 0, Math.PI * 2);
      ctx.fillStyle = prof > 0.65 ? '#f2ede4' : this.corHex;
      ctx.globalAlpha = Math.max(0.18, Math.min(0.95, prof * 0.9));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  destruir() {
    this.pausado = true;
    if (this.timer) {
      cancelAnimationFrame(this.timer);
      this.timer = null;
    }
  }
}
