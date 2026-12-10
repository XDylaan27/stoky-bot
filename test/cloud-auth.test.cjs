const {test}=require('node:test');
const assert=require('node:assert/strict');
test('encrypted private state rejects tampering and survives a new client',async()=>{
 const {CloudStore}=await import('../src/services/cloudStore.js');
 const env={STOKY_STATE_URL:'https://example.invalid',STOKY_STATE_TOKEN:'test',STOKY_STATE_KEY:'01'.repeat(32)};
 const a=new CloudStore(env),b=new CloudStore(env),data={creds:{secret:'private'}};
 const encrypted=a.seal(data);assert.ok(!encrypted.includes('private'));assert.deepEqual(b.open(encrypted),data);
 const damaged=Buffer.from(encrypted,'base64');damaged[35]^=1;assert.throws(()=>b.open(damaged.toString('base64')));
});
test('auth credentials and Signal keys survive restart, including deletions',async()=>{
 const {useCloudAuth}=await import('../src/services/cloudAuth.js');
 const {BufferJSON}=await import('@whiskeysockets/baileys');
 let persisted={'creds.json':JSON.stringify({registered:true,key:Buffer.from([1,2])},BufferJSON.replacer)};
 const store={get:async()=>structuredClone(persisted),put:async(name,data)=>{persisted=structuredClone(data)}};
 const first=await useCloudAuth(store);
 await first.state.keys.set({session:{'a/b:c':Buffer.from([3,4])}});
 first.state.creds.counter=7;await first.saveCreds();
 const second=await useCloudAuth(store);
 assert.equal(second.state.creds.counter,7);assert.deepEqual(second.state.creds.key,Buffer.from([1,2]));
 assert.deepEqual((await second.state.keys.get('session',['a/b:c']))['a/b:c'],Buffer.from([3,4]));
 await second.state.keys.set({session:{'a/b:c':null}});
 const third=await useCloudAuth(store);assert.equal((await third.state.keys.get('session',['a/b:c']))['a/b:c'],null);
});
