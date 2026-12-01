import { useEffect, useRef } from 'react';

export function ParticleField({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!context) return;
    let timer = 0;
    let width = 0;
    let height = 0;
    let particles: { x: number; y: number; vx: number; vy: number; r: number }[] = [];
    const resize = () => {
      // 1.25x is visually indistinguishable from 2x at these soft particle sizes,
      // while cutting the canvas backing store and per-frame fill cost by ~60%.
      const ratio = Math.min(window.devicePixelRatio || 1, 1.25);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(22, Math.floor(width / 64));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.12,
        vy: (Math.random() - 0.5) * 0.12,
        r: Math.random() * 1.2 + 0.3,
      }));
    };
    const draw = () => {
      context.clearRect(0, 0, width, height);
      context.fillStyle = 'rgba(150, 136, 255, .25)';
      context.beginPath();
      particles.forEach((particle, index) => {
        particle.x += particle.vx;
        particle.y += particle.vy;
        if (particle.x < 0 || particle.x > width) particle.vx *= -1;
        if (particle.y < 0 || particle.y > height) particle.vy *= -1;
        context.moveTo(particle.x + particle.r, particle.y);
        context.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2);
        for (let next = index + 1; next < particles.length; next += 1) {
          const other = particles[next];
          const dx = particle.x - other.x;
          const dy = particle.y - other.y;
          if (dx * dx + dy * dy < 9025) {
            context.moveTo(particle.x, particle.y);
            context.lineTo(other.x, other.y);
          }
        }
      });
      context.strokeStyle = 'rgba(129, 118, 255, .055)';
      context.lineWidth = 1;
      context.stroke();
      context.fill();
    };
    const start = () => {
      if (timer) return;
      // 15 fps keeps the field alive without pinning a core at 60 fps.
      timer = window.setInterval(draw, 66);
    };
    const stop = () => {
      if (!timer) return;
      window.clearInterval(timer);
      timer = 0;
    };
    const visibility = () => (document.hidden ? stop() : start());
    resize();
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);
  return enabled ? <canvas className="particle-field" ref={canvasRef} /> : null;
}

