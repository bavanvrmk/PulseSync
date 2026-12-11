"use strict";
// Decode locally, off the playback thread. Overlapping crops isolate neighbouring codes.
importScripts("jsQR.js");
onmessage = ({data:{pixels,width,height}}) => {
  const found = new Map();
  function scan(left,top,w,h) {
    const bytes=new Uint8ClampedArray(w*h*4);
    for(let row=0;row<h;row++){
      const start=((row+top)*width+left)*4;
      bytes.set(pixels.subarray(start,start+w*4),row*w*4);
    }
    const qr=jsQR(bytes,w,h,{inversionAttempts:"dontInvert"});
    if(!qr || !/^PS1:[a-f0-9]{16}$/.test(qr.data)) return;
    const corners=["topLeftCorner","topRightCorner","bottomRightCorner","bottomLeftCorner"]
      .map(key=>({x:qr.location[key].x+left,y:qr.location[key].y+top}));
    found.set(qr.data.slice(4),corners);
  }
  scan(0,0,width,height);
  for(const divisions of [2,4,8]){
    const w=Math.ceil(width/divisions),h=Math.ceil(height/divisions);
    for(let y=0;y<height-h/2;y+=Math.max(1,Math.floor(h*.65)))
      for(let x=0;x<width-w/2;x+=Math.max(1,Math.floor(w*.65)))
        scan(Math.min(x,width-w),Math.min(y,height-h),w,h);
  }
  postMessage([...found]);
};
