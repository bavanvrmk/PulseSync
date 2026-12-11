const test = require("node:test");
const assert = require("node:assert/strict");
const {roomProjection,positionChannel} = require("../ui/geometry.js");
test("perspective calibration recovers signed positions and pair distances",()=>{
  const photo=(u,v)=>({x:(180*u+12*v+120)/(1+.13*v),y:(8*u+185*v+90)/(1+.13*v)});
  const project=roomProjection([[0,0],[4,0],[4,5],[0,5]].map(p=>photo(...p)),4,5);
  const a=project(photo(1,.5)),b=project(photo(3,.5));
  assert.ok(Math.abs(a.x+1)<1e-8 && Math.abs(a.y-2)<1e-8);
  assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-2)<1e-8);
  assert.equal(positionChannel(a),0);assert.equal(positionChannel(b),1);
  assert.equal(positionChannel(project(photo(2,.1))),2);
  assert.equal(positionChannel({x:-2,y:-1}),4);assert.equal(positionChannel({x:2,y:-1}),5);
});
test("ambiguous listener and boundary positions require review",()=>{
  assert.equal(positionChannel({x:0,y:0}),null);
  assert.equal(positionChannel({x:0,y:-2}),null);
  assert.equal(positionChannel({x:Math.tan(Math.PI/12),y:1}),null);
  assert.throws(()=>roomProjection(Array(4).fill({x:0,y:0}),3,4));
});
