/** Build-time SVG vocabulary: matte faces, small hard contact shadow, exact geometry.
 * Coordinates are in the single 320×200 design space. Words/numerals are native
 * overlays, never baked into generated raster art. No runtime SVG filters.
 */
export const PIGMENTS = {
  memory: ['#C82D6B', '#F472B6', '#A82257'], attention: ['#D9531E', '#FB923C', '#B54114'],
  speed: ['#CA8A04', '#FACC15', '#8A5E00'], math: ['#2563EB', '#60A5FA', '#1D4ED8'],
  language: ['#0284C7', '#38BDF8', '#0369A1'], logic: ['#0D9488', '#2DD4BF', '#0F766E'],
  flexibility: ['#7C3AED', '#A78BFA', '#6D28D9'], spatial: ['#15803D', '#4ADE80', '#166534'],
};
export const INK = '#111827';
export const PAPER = '#FFFFFF';
export const MUTE = '#CBD5E1';
export function escape(s) { return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'); }
export function rect(x,y,w,h,fill=PAPER,r=10,extra='') { return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`; }
export function line(x1,y1,x2,y2,color=INK,width=3,extra='') { return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${extra}/>`; }
export function path(d,fill='none',stroke=INK,width=3,extra='') { return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`; }
export function circle(x,y,r,fill=PAPER,extra='') {return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;}
export function group(body,transform='',extra='') {return `<g transform="${transform}" ${extra}>${body}</g>`;}
export function arrow(x1,y1,x2,y2,color=INK,width=4) {
  const a=Math.atan2(y2-y1,x2-x1),s=10;
  return line(x1,y1,x2,y2,color,width)+path(`M${x2-s*Math.cos(a-.6)} ${y2-s*Math.sin(a-.6)} L${x2} ${y2} L${x2-s*Math.cos(a+.6)} ${y2-s*Math.sin(a+.6)}`,'none',color,width);
}
export function tile(x,y,w,h,fill=PAPER,r=10) {
  return rect(x,y+3,w,h,INK,r,'opacity=".11"')+rect(x,y,w,h,fill,r);
}
export function disc(x,y,r,fill) {
  return circle(x,y+3,r,INK,'opacity=".11"')+circle(x,y,r,fill);
}
export function symbol(kind,x,y,s,fill=INK) {
  if(kind==='circle') return circle(x,y,s/2,fill);
  if(kind==='square') return rect(x-s/2,y-s/2,s,s,fill,4);
  if(kind==='triangle') return path(`M${x} ${y-s*.56} L${x+s*.54} ${y+s*.44} L${x-s*.54} ${y+s*.44}Z`,fill,fill,1);
  if(kind==='diamond') return path(`M${x} ${y-s*.6} L${x+s*.5} ${y} L${x} ${y+s*.6} L${x-s*.5} ${y}Z`,fill,fill,1);
  if(kind==='star') {
    const pts=Array.from({length:10},(_,i)=>{const a=-Math.PI/2+i*Math.PI/5,r=s*(i%2?.23:.53);return `${x+Math.cos(a)*r},${y+Math.sin(a)*r}`;});
    return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
  }
  return '';
}
export function grid(x,y,cols,rows,cell,active=[],fill='#C82D6B',gap=4) {
  return Array.from({length:cols*rows},(_,i)=>tile(x+(i%cols)*(cell+gap),y+Math.floor(i/cols)*(cell+gap),cell,cell,active.includes(i)?fill:PAPER,4)).join('');
}
export function label(x,y,text,size=24,color=INK,extra={}) { return {x,y,text,size,color,...extra}; }
export function scene(svg,labels=[]) { return {svg,labels}; }
export function svgDocument(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="320" viewBox="0 0 320 200">${body}</svg>`;
}
