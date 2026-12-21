/** Album backdrop separated from global dark controls and animated room layers. */
type Corners = {primary:string; secondary:string; corners:readonly string[]};
export function coverRoomGradient(art:Corners): readonly [string,string,string] {
  const shade=(value:string,k:number)=>{
    const raw=/^#[a-f\d]{6}$/i.test(value)?value.substring(1):'484351';
    return '#'+[7,7,10].map((floor,i)=>Math.round(floor*(1-k)+k*parseInt(raw.substring(i*2,i*2+2),16))
      .toString(16).padStart(2,'0')).join('');
  };
  return [shade(art.corners[0]||art.primary,.44),shade(art.primary,.37),shade(art.corners[3]||art.secondary,.25)];
}
