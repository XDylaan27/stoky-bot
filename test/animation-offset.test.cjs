const {test}=require('node:test');const assert=require('node:assert/strict');
test('ANMF coordinates are converted from two-pixel units before compositing',async()=>{
 const w=require('node-webpmux');const {normalizeAnimatedWebp}=await import('../src/services/animatedWebpService.js');await w.Image.initLib();
 const tile=await w.Image.getEmptyImage();await tile.setImageData(Buffer.from(Array(4).fill([255,0,0,255]).flat()),{width:2,height:2,lossless:6});
 const frame=await w.Image.generateFrame({img:tile,x:1,y:1,blend:false,dispose:true,delay:100});
 const source=await w.Image.save(null,{width:8,height:8,frames:[frame,frame],bgColor:[0,0,0,0]});
 const output=new w.Image();await output.load(await normalizeAnimatedWebp(source));const pixels=await output.getFrameData(0);
 assert.equal(pixels[(80*512+80)*4+3],0,'old incorrect position stays transparent');
 assert.equal(pixels[(180*512+180)*4+3],255,'tile is at actual x=2 y=2');
 assert.ok(pixels[(180*512+180)*4]>220);
});
test('bilinear resize interpolates edges without white transparent halos',async()=>{
 const {resizeCanvas}=await import('../src/services/animatedWebpService.js');const out=resizeCanvas(Buffer.from([255,0,0,255,255,255,255,0]),2,1);const at=(256*512+256)*4;
 assert.ok(out[at+3]>100&&out[at+3]<150);assert.equal(out[at],255);assert.equal(out[at+1],0);
});
