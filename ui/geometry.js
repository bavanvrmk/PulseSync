"use strict";
// Map four image points to a rectangle on the speaker plane.
function roomProjection(points, width, depth) {
  if (points.length !== 4 || ![width,depth].every(v => Number.isFinite(v) && v >= .25 && v <= 30))
    throw Error("Enter reference dimensions between 0.25 and 30 metres.");
  const cross = (a,b,c) => (b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
  const turns = points.map((p,i)=>cross(p,points[(i+1)%4],points[(i+2)%4]));
  if (!turns.every(v=>v>100) && !turns.every(v=>v < -100))
    throw Error("Mark a larger rectangle in the indicated corner order.");
  const targets = [[0,0],[width,0],[width,depth],[0,depth]];
  const matrix = [];
  points.forEach(({x,y},i)=>{
    const [u,v] = targets[i];
    matrix.push([x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]);
  });
  for (let i=0;i<8;i++) {
    let pivot=i;
    for(let j=i+1;j<8;j++) if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i])) pivot=j;
    [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]];
    const scale=matrix[i][i];
    if(Math.abs(scale)<1e-9) throw Error("Reference corners are too close together.");
    matrix[i]=matrix[i].map(x=>x/scale);
    for(let j=0;j<8;j++) if(j!==i) {
      const factor=matrix[j][i];
      matrix[j]=matrix[j].map((x,k)=>x-factor*matrix[i][k]);
    }
  }
  const [a,b,c,d,e,f,g,h]=matrix.map(row=>row[8]);
  return ({x,y})=>({x:(a*x+b*y+c)/(g*x+h*y+1)-width/2,
    y:depth/2-(d*x+e*y+f)/(g*x+h*y+1)});
}
function positionChannel({x,y}) {
  if(Math.hypot(x,y)<.25) return null;
  const angle=Math.atan2(x,y)*180/Math.PI;
  const directions=[[-110,4],[-30,0],[0,2],[30,1],[110,5]];
  const ranked=directions.map(([deg,channel])=>({channel,delta:Math.abs(((angle-deg+540)%360)-180)}))
    .sort((a,b)=>a.delta-b.delta);
  return ranked[0].delta>45 || ranked[1].delta-ranked[0].delta<8 ? null : ranked[0].channel;
}
if(typeof module!=="undefined") module.exports={roomProjection,positionChannel};
