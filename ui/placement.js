"use strict";
class Placement {
  constructor() {
    $("showMarker").onclick=()=>{
      const code=qrcode(0,"M");
      code.addData("PS1:"+workspace.id); code.make();
      const n=code.getModuleCount(), canvas=$("marker"), size=10;
      canvas.width=canvas.height=(n+8)*size;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="white"; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle="black";
      for(let y=0;y<n;y++) for(let x=0;x<n;x++)
        if(code.isDark(y,x)) ctx.fillRect((x+4)*size,(y+4)*size,size,size);
      $("markerDialog").showModal();
    };
    $("hideMarker").onclick=()=>$("markerDialog").close();
    $("roomPhoto").onchange=()=>this.load();
    $("resetCorners").onclick=()=>{this.points=[];this.preview();};
    $("roomMap").onclick=e=>{
      if(!this.photo || this.points.length===4) return;
      const box=e.target.getBoundingClientRect();
      this.points.push({x:(e.clientX-box.left)*this.photo.width/box.width,
        y:(e.clientY-box.top)*this.photo.height/box.height});
      this.preview();
    };
    for(const id of ["roomWidth","roomDepth"]) $(id).oninput=()=>this.preview();
    $("applyPlacement").onclick=()=>this.apply();
    this.clear();
  }
  clear() {
    this.worker?.terminate(); this.worker=null;
    this.revision=(this.revision||0)+1;
    this.photo=null; this.codes=null; this.points=[]; this.results=[];
    this.report=new Map();
    this.lastRoster="";
    $("roomMap").hidden=$("resetCorners").hidden=true;
    $("applyPlacement").disabled=true;
    $("roomPhoto").value="";
    for(const id of ["roomResults","placementHint","myPosition"]) $(id).textContent="";
    if($("markerDialog").open) $("markerDialog").close();
  }
  members() { return [workspace.deviceConfig(),...workspace.members.values()]; }
  update() {
    const host=state.role==="host" && state.platform==="Windows";
    $("placement").hidden=!host && state.role!=="guest";
    $("placementHost").hidden=!host;
    const roster=this.members().map(d=>d.id+"-"+d.channel).sort().join(",");
    if(host && roster!==this.lastRoster && this.photo) this.preview();
    this.lastRoster=roster;
  }
  async load() {
    const file=$("roomPhoto").files[0];
    this.clear();
    if(!file) return;
    const revision=this.revision;
    try {
      const img=await createImageBitmap(file);
      if(revision!==this.revision){img.close();return;}
      const ratio=Math.min(1,2000/Math.max(img.width,img.height));
      const photo=document.createElement("canvas");
      photo.width=Math.max(1,Math.round(img.width*ratio)); photo.height=Math.max(1,Math.round(img.height*ratio));
      const ctx=photo.getContext("2d"); ctx.drawImage(img,0,0,photo.width,photo.height); img.close();
      this.photo=photo; this.preview();
      const pixels=ctx.getImageData(0,0,photo.width,photo.height).data;
      const worker=new Worker("placement-worker.js");
      this.worker=worker;
      worker.onmessage=e=>{
        if(revision===this.revision){this.codes=new Map(e.data); this.preview();}
        worker.terminate();
      };
      worker.onerror=()=>{worker.terminate();$("placementHint").textContent="Could not read markers. Reload the photo to retry.";};
      worker.postMessage({pixels,width:photo.width,height:photo.height},[pixels.buffer]);
    } catch {if(revision===this.revision) $("placementHint").textContent="Could not open this image. Try a smaller JPEG or PNG.";}
  }
  preview() {
    this.results=[]; $("applyPlacement").disabled=true; $("roomResults").textContent="";
    if(!this.photo) return;
    const map=$("roomMap"); map.hidden=$("resetCorners").hidden=false;
    map.width=this.photo.width; map.height=this.photo.height;
    const ctx=map.getContext("2d"); ctx.drawImage(this.photo,0,0);
    ctx.fillStyle="#ff7030"; ctx.font=Math.max(16,map.width*.025)+"px sans-serif";
    this.points.forEach(({x,y},i)=>{ctx.beginPath();ctx.arc(x,y,Math.max(4,map.width/180),0,2*Math.PI);ctx.fill();ctx.fillText(String(i+1),x+7,y-7);});
    const next=["front left","front right","rear right","rear left"][this.points.length];
    const hint=$("placementHint");
    if(next){hint.textContent="Tap the "+next+" corner of the reference rectangle.";return;}
    if(!this.codes){hint.textContent="Reading speaker markers…";return;}
    try {
      const w=$("roomWidth").valueAsNumber,d=$("roomDepth").valueAsNumber;
      const project=roomProjection(this.points,w,d);
      const roster=this.members();
      for(const device of roster){
        const corners=this.codes.get(device.id);
        if(!corners) continue;
        const world=corners.map(project);
        const x=world.reduce((n,p)=>n+p.x,0)/4,y=world.reduce((n,p)=>n+p.y,0)/4;
        if(!Number.isFinite(x+y)||Math.abs(x)>w/2 ||Math.abs(y)>d/2) continue;
        const channel=device.channel===3?3:positionChannel({x,y});
        this.results.push({id:device.id,x,y,channel,platform:device.platform});
        ctx.fillText(device.id.slice(-4),corners[0].x,corners[0].y);
      }
      const rows=this.results;
      const used=rows.map(r=>r.channel);
      // Keep duplicate directional assignments for manual review.
      for(const r of rows) if(used.filter(c=>c===r.channel).length>1) r.channel=null;
      const text=rows.map(r=>r.platform+" "+r.id.slice(-4)+" · "+this.describe(r));
      for(const [i,a] of rows.entries()) for(const b of rows.slice(i+1))
        text.push(a.id.slice(-4)+" ↔ "+b.id.slice(-4)+"   "+Math.hypot(a.x-b.x,a.y-b.y).toFixed(2)+" m");
      $("roomResults").textContent=text.join("\n");
      hint.textContent=rows.length+" of "+roster.length+" reeve devices located. "+(rows.length?"Check estimates before applying.":"Use larger, unobstructed markers inside the rectangle.");
      $("applyPlacement").disabled=rows.length===0;
    } catch(e){hint.textContent=e.message;}
  }
  describe(r) {
    return (r.channel===null?"Manual channel review":speakerNames[r.channel])+" · "+
      Math.abs(r.x).toFixed(2)+" m "+(r.x<0?"left":"right")+", "+
      Math.abs(r.y).toFixed(2)+" m "+(r.y<0?"behind":"ahead of")+" listener";
  }
  apply() {
    if(state.role!=="host") return;
    this.preview();
    if(!this.results.length) return;
    this.receive("position-reset");
    post("publish","position-reset");
    for(const r of this.results){
      const ch=r.channel===null?-1:r.channel;
      const msg=["position",r.id,r.x.toFixed(3),r.y.toFixed(3),ch].join(" ");
      post("publish",msg);
      this.receive(msg);
    }
    $("placementHint").textContent="Shared estimated positions. Ambiguous channels keep their current assignment.";
  }
  receive(msg) {
    if(msg==="position-reset"){this.report.clear();$("myPosition").textContent="";return true;}
    const [op,id,sx,sy,sc]=msg.split(" ");
    if(op!=="position") return false;
    const x=Number(sx),y=Number(sy),channel=Number(sc);
    if(!validDevice(id)||![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=30) ||
        !Number.isInteger(channel)||channel < -1 ||channel>5) return true;
    this.report.set(id,{x,y,channel:channel===-1?null:channel});
    const self=this.report.get(workspace.id);
    if(id===workspace.id && channel>=0) workspace.localConfig({channel,trim:surround.trim});
    if(self) {
      const lines=[this.describe(self)];
      for(const [peer,pos] of this.report) if(peer!==workspace.id)
        lines.push(peer.slice(-4)+" · "+Math.hypot(self.x-pos.x,self.y-pos.y).toFixed(2)+" m away");
      $("myPosition").textContent=lines.join("\n");
    }
    return true;
  }
}
