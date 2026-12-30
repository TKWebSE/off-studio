// Pointer proximity is visual feedback only. Buttons keep their original hit areas.
export function proximityScale(distance, sigma=42, amplitude=.14) {
  if (!Number.isFinite(distance) || !Number.isFinite(sigma) || sigma <= 0) return 1;
  return 1 + amplitude * Math.exp(-.5 * (distance / sigma) ** 2);
}
export function attachProximity(group, buttonSelector) {
  if (!group) return;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const fine=matchMedia('(any-hover: hover) and (any-pointer: fine)');
  let frame=0, latest;
  const buttons=()=>group.querySelectorAll(buttonSelector);
  const reset=()=>{
    if(frame) cancelAnimationFrame(frame);
    frame=0; latest=null;
    for(const b of buttons()) b.style.removeProperty('--near-scale');
  };
  group.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||e.buttons!==0||motion.matches||!fine.matches){reset();return;}
    latest={x:e.clientX,y:e.clientY};
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!latest||motion.matches||!fine.matches){reset();return;}
      for(const b of buttons()){
        if(b.disabled) { b.style.removeProperty('--near-scale'); continue; }
        const r=b.getBoundingClientRect();
        const d=Math.hypot(latest.x-r.x-r.width/2,latest.y-r.y-r.height/2);
        b.style.setProperty('--near-scale', proximityScale(d).toFixed(3));
      }
    });
  },{passive:true});
  for(const type of ['pointerleave','pointerdown','pointercancel']) group.addEventListener(type,reset,{passive:true});
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',reset);
  motion.addEventListener('change',reset); fine.addEventListener('change',reset);
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded',()=>attachProximity(document.querySelector('.nav'),'button[data-nav]'),{once:true});
}
