/** Return only the next logical scroll offset; the live gesture owns animation and cancellation. */
export function queueDragEdge(y:number, viewport:number, previous:number, content:number, dt:number):number {
  if (![y,viewport,previous,content,dt].every(Number.isFinite)||viewport<24||content<=viewport)return previous;
  const band=Math.max(16,Math.min(76,viewport*.26));
  const near=y<band?-Math.min(1,(band-y)/band):y>viewport-band?Math.min(1,(y-viewport+band)/band):0;
  return Math.max(0,Math.min(content-viewport,previous+near*Math.abs(near)*.8*Math.max(0,Math.min(32,dt))));
}
