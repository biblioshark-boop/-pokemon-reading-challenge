import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../pokemon-worker.js';
const env={ASSETS:{fetch(){throw Error('Guest entry must not load member assets');}},CONTACT_EMAIL:{send(){throw Error('Guest entry must not send email');}}};
for(const [path,title] of [["/pokemon/","Pokémon Reading Challenge"],["/pokemon/index.html","Pokémon Reading Challenge"]]){
  test(path+' responds without loading member assets',async()=>{
    const result=await worker.fetch(new Request('https://thereadingfrenzy.com'+path),env);
    assert.equal(result.status,200);
    assert.match(await result.text(),new RegExp(title));
  });
}
