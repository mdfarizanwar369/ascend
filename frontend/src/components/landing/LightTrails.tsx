"use client";

import { useEffect, useRef } from "react";
import s from "./landing.module.css";

// Project a bundle of twisting filaments once per resize. The phone moves
// independently so dragging it doesn't repaint thousands of points per frame.
function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!ctx || !w || !h) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2, 2300 / w);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  ctx.scale(scale, scale);
  let seed = 461;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const narrow = w < 921;
  ctx.globalCompositeOperation = "lighter";
  const colors = ctx.createLinearGradient(0, 0, w, 0);
  colors.addColorStop(0, "#5b47ed");
  colors.addColorStop(.33, "#6950eb");
  colors.addColorStop(.55, "#417bff");
  colors.addColorStop(.73, "#16cfed");
  colors.addColorStop(1, "#18eaca");

  function curve(x: number, strand: number, band: number) {
    const t = narrow ? .42 + x * .65 : x;
    const distance = Math.cos(10 * t + strand * 2.6 + band * 2.8);
    const angle = t * 8.9 + strand * 1.7 - band;
    const center = .691 - .36 * Math.sin((t - .56) * 4.1) - .09 * Math.sin((t - .695) * 11);
    const width = .082 + .056 * Math.cos(t * 15 - 1);
    return (center + width * Math.sin(angle) + .048 * strand * distance + band * (.31 - .31 * t)) * h;
  }

  for (let band = 0; band < 2; band++) {
    for (let i = 0; i < 70; i++) {
      const strand = i / 35 - 1;
      const path = new Path2D();
      for (let n = 0; n <= 200; n++) {
        const x = n / 200;
        path.lineTo(x * w, curve(x, strand, band));
      }
      ctx.strokeStyle = colors;
      ctx.globalAlpha = (.11 + .43 * Math.pow(random(), 4)) / (1 + band);
      ctx.lineWidth = .45 + .65 * random();
      ctx.stroke(path);
      if (i % 14 === 0) {
        ctx.globalAlpha = .049;
        ctx.lineWidth = 11;
        ctx.stroke(path);
        ctx.globalAlpha = .026;
        ctx.lineWidth = 52;
        ctx.stroke(path);
      }
    }
  }

  // A bright edge and its wider falloff bring the nearest curve forward.
  const edge = new Path2D();
  for (let n = 0; n <= 200; n++) edge.lineTo(n / 200 * w, curve(n / 200, -.84, 0));
  for (const [line, alpha] of [[65,.025],[33,.05],[15,.12],[6,.17],[2,.58],[.9,.9]]) {
    ctx.lineWidth = line;
    ctx.globalAlpha = alpha;
    ctx.stroke(edge);
  }
  ctx.fillStyle = colors;
  for (let i = 0; i < Math.min(10500, 8 * w); i++) {
    const x = random();
    const width = random();
    const y = i % 4 ? curve(x, random() * 2 - 1, 0) + (random() - .5) * width * h * .59 : random() * h;
    const size = .38 + 1.27 * random() ** 6;
    ctx.globalAlpha = random() ** 2 * .78;
    ctx.fillRect(x * w, y, size, size);
  }
}

export function LightTrails() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(() => paint(canvas));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return <canvas className={s.trails} ref={ref} aria-hidden="true" />;
}
