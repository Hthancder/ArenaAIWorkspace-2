// Layout contract for the keyboard-open queue. Uses the actual RN Yoga
// engine, with synthetic text heights. No UIKit font or keyboard simulation.
#include <yoga/Yoga.h>
#include <algorithm>
#include <cassert>
#include <cmath>
#include <iostream>
static YGNodeRef child(YGNodeRef p,float w=0,float h=0){
  auto n=YGNodeNew();
  YGNodeInsertChild(p,n,YGNodeGetChildCount(p));
  if(w)YGNodeStyleSetWidth(n,w);
  if(h)YGNodeStyleSetHeight(n,h);
  return n;
}
int main(){
  float w,h,l,r,t,b,scale;
  int rail,line,n=0;
  while(std::cin>>w>>h>>l>>r>>t>>b>>scale>>rail>>line){
    auto root=YGNodeNew();
    YGNodeStyleSetPadding(root,YGEdgeTop,t);
    YGNodeStyleSetPadding(root,YGEdgeBottom,b);
    YGNodeStyleSetPadding(root,YGEdgeLeft,l);
    YGNodeStyleSetPadding(root,YGEdgeRight,r);
    auto queue=child(root);
    YGNodeStyleSetFlex(queue,1);
    YGNodeStyleSetMargin(queue,YGEdgeVertical,6);
    float toolbar=std::max(44.f,20*scale+14);
    auto find=child(queue,0,line?toolbar+5:std::min(toolbar+54+32*scale,h-b-t-12-60));
    YGNodeStyleSetFlexDirection(find,YGFlexDirectionRow);
    YGNodeStyleSetPadding(find,YGEdgeHorizontal,5);
    child(find,44,44);
    auto input=child(find);
    YGNodeStyleSetFlex(input,1);
    child(find,44,44);child(find,44,44);
    if(line)child(find,202,44);
    auto list=child(queue);
    YGNodeStyleSetFlex(list,1);
    if(rail)child(root,0,std::max(50.f,36*scale));
    YGNodeCalculateLayout(root,w,h,YGDirectionLTR);
    auto end=YGNodeLayoutGetTop(queue)+YGNodeLayoutGetTop(list)+YGNodeLayoutGetHeight(list);
    assert(YGNodeLayoutGetWidth(input)>=90);
    assert(YGNodeLayoutGetHeight(find)>=44);
    assert(YGNodeLayoutGetHeight(list)>=50);
    assert(YGNodeLayoutGetLeft(queue)>=l&&end<=h-b);
    std::cout<<w<<"x"<<h<<" scale="<<scale<<" list="<<YGNodeLayoutGetHeight(list)<<" bottom="<<end<<" limit="<<h-b<<"\n";
    YGNodeFreeRecursive(root);++n;
  }
  assert(n==24);
}
