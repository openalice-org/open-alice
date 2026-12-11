interface Rect { left:number; right:number; top:number; bottom:number }
interface PlacementInput {
  x:number; y:number; width:number; height:number;
  viewportWidth:number; viewportHeight:number; rightBoundary?:number;
  obstacles:Rect[];
}

/** Prefer beside the anchor, flipping left before covering a neighbouring roster. */
export function personCardPlacement({x,y,width,height,viewportWidth,viewportHeight,rightBoundary,obstacles}:PlacementInput) {
  const margin=8, gap=16;
  const right=Math.min(viewportWidth-margin,rightBoundary??viewportWidth-margin);
  const clampX=(value:number)=>Math.max(margin,Math.min(right-width,value));
  const top=Math.max(margin,Math.min(viewportHeight-height-margin,y+gap));
  const besideRight=x+gap, besideLeft=x-width-gap;
  const candidates=(besideRight+width<=right ? [besideRight,besideLeft] : [besideLeft,besideRight])
    .concat(obstacles.flatMap(panel=>[panel.left-width-gap,panel.right+gap])).map(clampX);
  const overlap=(left:number)=>obstacles.reduce((area,panel)=>area+
    Math.max(0,Math.min(left+width,panel.right+gap)-Math.max(left,panel.left-gap))*
    Math.max(0,Math.min(top+height,panel.bottom+gap)-Math.max(top,panel.top-gap)),0);
  let left=candidates[0], least=overlap(left);
  for(const candidate of candidates.slice(1)) {
    if(least===0) break;
    const area=overlap(candidate);
    if(area<least) {left=candidate;least=area;}
  }
  return {x:left,y:top};
}
