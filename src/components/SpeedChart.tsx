import { useId, useMemo } from 'react';
import { formatSpeed } from '../utils';

export function SpeedChart({ history, speed, label = '实时吞吐' }: { history: number[]; speed: number; label?: string }) {
  const id = useId().replaceAll(':', '');
  const { line, area, points, max } = useMemo(() => {
    const source = history.length > 1 ? history.slice(-48) : [0, speed || 0, 0];
    const maximum = Math.max(...source, 1024, speed) * 1.2;
    const width = 640;
    const height = 116;
    const coords = source.map((value, index) => ({
      x: index / (source.length - 1) * width,
      y: height - (value / maximum) * (height - 15),
    }));
    const linePath = coords.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
    return {
      line: linePath,
      area: `${linePath} L ${width} ${height} L 0 ${height} Z`,
      points: coords,
      max: maximum,
    };
  }, [history, speed]);
  const latest = points.at(-2) || points.at(-1);
  return (
    <div className="speed-chart">
      <div className="chart-heading"><span>{label}</span><small>峰值 {formatSpeed(max / 1.2)}</small></div>
      <svg viewBox="0 0 640 130" preserveAspectRatio="none" role="img" aria-label="下载速度曲线">
        <defs>
          <linearGradient id={`area-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity=".3" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`stroke-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--accent-secondary)" />
            <stop offset="100%" stopColor="var(--accent)" />
          </linearGradient>
          <filter id={`glow-${id}`}><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {[25, 55, 85, 115].map((y) => <line key={y} x1="0" y1={y} x2="640" y2={y} className="chart-grid" />)}
        <path d={area} fill={`url(#area-${id})`} />
        <path d={line} fill="none" stroke={`url(#stroke-${id})`} strokeWidth="2.2" vectorEffect="non-scaling-stroke" className="chart-line" />
        {latest && speed > 0 && <circle cx={latest.x} cy={latest.y} r="4" fill="var(--accent)" filter={`url(#glow-${id})`} className="chart-point" />}
      </svg>
    </div>
  );
}
