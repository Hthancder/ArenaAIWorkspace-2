const {visibleFrame,queueGeometry}=require('../../src/services/ui/iosViewport.ts');
for (const [width,height,top,bottom,side,keyboard] of [
 [320,568,20,0,0,253],[375,667,20,0,0,291],[390,844,47,34,0,336],[393,852,59,34,0,346],
 [430,932,59,34,0,346],[844,390,0,21,47,210],[852,393,0,21,59,216],[1024,768,24,20,0,310]
])for(const scale of [1,1.4,2]){
 const local={width,height,left:side,right:side,top,bottom,keyboard};
 const {overlap}=visibleFrame(local);
 const q=queueGeometry(width,height,local,overlap,scale);
 const margin=Math.max(side,width<360?16:20);
 console.log(width,height,margin,margin,q.top,q.bottom,scale,+q.transport,+q.inline);
}
