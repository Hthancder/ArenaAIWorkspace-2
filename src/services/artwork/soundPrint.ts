// Spot colours from the top of the sky down to the foreground, then sunlight.
// Key by recording so a renamed download keeps its sleeve across surfaces.
const inks = [
  ['#34203F','#C45153','#FFBD70','#B74A46','#753142','#291F39','#FFF3BD'],
  ['#122342','#437894','#9BD6CA','#31787C','#185561','#10263D','#FFE6A1'],
  ['#251F4D','#7155A0','#FFA78D','#906497','#523961','#231F45','#FFF3D7'],
  ['#153F44','#387F75','#F5C979','#428678','#1F5858','#0C3038','#FFF2BC'],
  ['#4C2547','#DB627A','#FFB480','#CA6064','#822E53','#381F41','#FFE3BB'],
  ['#111C3D','#2C5091','#EC9C93','#50579D','#313370','#121B41','#FDE4CE'],
  ['#612E33','#E36C35','#FFDA83','#C55F35','#8B3533','#3A212F','#FFFACE'],
  ['#1F304F','#5974AA','#F6C1B9','#5179A5','#364577','#191F3D','#FFE0CF'],
] as const;

export function printFor(key:string) {
  let h=0x811c9dc5;
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),0x01000193);
  const seed=(h^(h>>>16))>>>0;
  return {
    colors:inks[seed%inks.length],
    scene:(seed>>>5)%3,
    mirror:!!(seed&256),
    sun:113+((seed>>>9)%46), radius:43+((seed>>>15)%22),
    horizon:93+((seed>>>21)%40),
  };
}

// Mix It uses the greeting's local clock, even without a network connection.
export const mixPrint={
  morning:'mix4',noon:'mix0',afternoon:'mix1',evening:'mix7',night:'mix2',
} as const;
