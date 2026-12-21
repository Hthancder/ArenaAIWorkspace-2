export type Edges = {top:number;bottom:number;left:number;right:number};
export type LocalFrame = Edges & {width:number;height:number;keyboard:number};

// The bottom of UIKeyboardLayoutGuide includes the Home indicator when
// docked. When the keyboard is absent it can still report the safe inset.
export function visibleFrame(frame:LocalFrame) {
  const {width,height,top,bottom,left,right,keyboard}=frame;
  if(![width,height,top,bottom,left,right,keyboard].every(n=>Number.isFinite(n)&&n>=0)
    || width<=left+right || height<=top+bottom || keyboard>=height-top)return;
  const overlap=keyboard>bottom+1?keyboard:0;
  return {width:width-left-right,height:height-top-Math.max(bottom,overlap),overlap};
}

export function queueGeometry(width:number,height:number,insets:Edges,overlap:number,fontScale:number) {
  const editing=overlap>insets.bottom+1;
  const top=editing?Math.max(insets.top,6):insets.top;
  const bottom=editing?overlap:insets.bottom;
  const room=height-top-bottom;
  const wide=width-insets.left-insets.right>=500;
  // Keep enough space for input, match navigation and one song.
  const row=Math.max(60,Math.ceil(fontScale*36)+8);
  const transport=room>=Math.max(300,188+2*row);
  return {editing,top,bottom,room,transport,inline:editing&&wide&&room<240};
}
