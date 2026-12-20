/** Avoid animated travel across distant paragraphs; reduced motion is always instant. */
export function scrollToTarget(target:Element|null|undefined,options:{forceInstant?:boolean;block?:ScrollLogicalPosition}={}){
  if(!target)return;
  const rect=target.getBoundingClientRect();
  const distance=Math.abs(rect.top+rect.height/2-window.innerHeight/2);
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView?.({block:options.block || 'center',behavior:options.forceInstant || reduced || distance>Math.min(600,window.innerHeight*.75)?'instant':'smooth'});
}
