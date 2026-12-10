const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
function load(file,name){const source=fs.readFileSync(file,'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export \{.*\}.*\r?\n/gm,'').replace(/^export /gm,'');return vm.runInNewContext(source+'\n'+name,{fs:{existsSync:()=>false,mkdirSync(){},writeFileSync(){},renameSync(){}},path,crypto:require('node:crypto'),structuredClone,process:{env:{}},console,setInterval:()=>({unref(){}})});}
test('10000 catalog codes never repeat',()=>{const c=load('src/services/catalogService.js','catalogService');const codes=Array.from({length:10000},(_,i)=>c.generateNextCode(i+1));assert.equal(new Set(codes).size,codes.length);assert.equal(codes[240],'AA1');});
test('private default, exact kick and persistent pause state',()=>{const s=load('src/services/stateService.js','stateService');assert.equal(s.isUserAllowed('unknown'),false);s.state.whitelist=['573001@s.whatsapp.net','573002@s.whatsapp.net'];assert.equal(s.kickUser('57300'),false);assert.equal(s.kickUser('573001'),true);s.setPaused('chat',true);assert.equal(s.isPaused('chat'),true);s.setPaused('chat',false);assert.equal(s.isPaused('chat'),false);});
test('truncated WebP does not throw',()=>{const source=fs.readFileSync('src/services/stickerService.js','utf8').match(/export function detectBufferType\(buf\) \{[\s\S]*?\n\}/)[0].replace('export ','');const detect=vm.runInNewContext(source+'\ndetectBufferType;');const b=Buffer.alloc(12);b.write('RIFF');b.write('WEBP',8);assert.doesNotThrow(()=>detect(b));});

test('animated metadata preserves frames, removes duplicate EXIF and clears white background',()=>{
 const source=fs.readFileSync('src/services/stickerService.js','utf8');
 const start=source.indexOf('function buildExifPayload');const end=source.indexOf('export async function injectExifToStaticWebp');
 const code=source.slice(start,end).replaceAll('export ','');
 const inject=vm.runInNewContext(code+'\ninjectExifToAnimatedWebp;',{Buffer,STICKER_PACK:'Test',STICKER_AUTHOR:'Test'});
 const original=fs.readFileSync('data/stickers_cache/A1.webp');
 const chunks=b=>{const a=[];for(let o=12;o<b.length;){const n=b.readUInt32LE(o+4);a.push({tag:b.toString('ascii',o,o+4),body:b.subarray(o+8,o+8+n)});o+=8+n+n%2;}return a;};
 const result=inject(inject(original));const c=chunks(result);
 assert.equal(c.filter(x=>x.tag==='EXIF').length,1);
 assert.equal(c.find(x=>x.tag==='ANIM').body.readUInt32LE(0),0);
 assert.deepEqual(c.filter(x=>x.tag==='ANMF').map(x=>x.body),chunks(original).filter(x=>x.tag==='ANMF').map(x=>x.body));
 assert.equal(result.readUInt32LE(4),result.length-8);
});

test('quota exhaustion switches to second key and duplicate keys are rejected', async()=>{
 const source=fs.readFileSync('src/services/tiktokService.js','utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export \{.*\}.*\r?\n/gm,'').replace(/^export /gm,'');
 const used=[];const quiet={info(){},warn(){},error(){},log(){}};
 const api=vm.runInNewContext(source+'\n({executeRapidApiRequest,getQuotaStatus,addDynamicApiKey});',{RAPIDAPI_KEYS:['first','second'],RAPIDAPI_HOST:'tiktok-scraper7.p.rapidapi.com',RAPIDAPI_ENDPOINT:'https://example.invalid',trace:()=>{},logger:quiet,console:quiet,Buffer,URL,axios:{get:async(url,options)=>{used.push(options.headers['x-rapidapi-key']);return {data:{code:0},headers:{'x-ratelimit-requests-limit':'10','x-ratelimit-requests-remaining':used.length===1?'0':'9','x-ratelimit-requests-reset':'3600'}};}}});
 await api.executeRapidApiRequest({});await api.executeRapidApiRequest({});assert.deepEqual(used,['first','second']);assert.equal((await api.addDynamicApiKey('second')).success,false);
});

test('partial frames replace or blend without retaining disposed pixels',async()=>{const {compositeFrame}=await import('../src/services/animatedWebpService.js');const canvas=Buffer.from([255,0,0,255,0,0,0,0]);compositeFrame(canvas,2,1,Buffer.from([0,0,255,128]),{x:0,y:0,width:1,height:1,blend:true});assert.equal(canvas[3],255);assert.ok(canvas[2]>=127);compositeFrame(canvas,2,1,Buffer.alloc(4),{x:0,y:0,width:1,height:1,blend:false});assert.equal(canvas[3],0);});
test('real animated fixture becomes independent transparent 512px frames',async()=>{const {normalizeAnimatedWebp}=await import('../src/services/animatedWebpService.js');const w=require('node-webpmux');const b=await normalizeAnimatedWebp(fs.readFileSync('data/stickers_cache/A1.webp'));const image=new w.Image();await image.load(b);assert.equal(image.width,512);assert.equal(image.height,512);assert.equal(image.frames.length,25);assert.ok(b.length<=480*1024);assert.ok(image.frames.every(f=>!f.blend&&f.dispose&&f.width===512&&f.height===512));for(let i=0;i<image.frames.length;i++){const pixels=await image.getFrameData(i);assert.equal(pixels.length,512*512*4);assert.ok(pixels.some((v,j)=>j%4===3&&v>0));}});
