import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { guestResponse, guestVersionResponse } from '../public-guest-mode.js';

const kinds=['about','explore','shop','pokemon','dino'];
for(const kind of kinds){
  test(kind+' serves a read-only, public preview',async()=>{
    const response=guestResponse(kind);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/text\/html/);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const html=await response.text();
    assert.match(html,/Join the Reading Frenzy!/);
    assert.match(html,/Continue Browsing as a Guest/);
    assert.match(html,/rf_auth=signup/);
    assert.match(html,/rf_auth=signin/);
    assert.match(html,/\/pokemon\//);
    assert.match(html,/\/dino\//);
    // The explicit guest path has no Supabase client, no member state or live action handlers.
    assert.doesNotMatch(html,/supabase-js|localStorage|sessionStorage|\.rpc\(|\.from\(|<form\b/i);
    for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
  });
}
test('default challenge and shop routes can check an existing session without creating one',async()=>{
  for(const kind of ['pokemon','dino','shop']){
    const html=await guestResponse(kind,true).text();
    const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
    assert.equal(scripts.length,2);
    assert.match(scripts[1],/auth\.getUser\(\)/);
    assert.match(scripts[1],/is_anonymous/);
    assert.doesNotMatch(scripts[1],/signInAnonymously|signUp\(|\.rpc\(|\.from\(/);
    new vm.Script(scripts[1]);
    let attempted=false;
    const storage={getItem:()=>null};
    await vm.runInNewContext(scripts[1],{localStorage:storage,sessionStorage:storage,document:{createElement(){attempted=true;throw Error('Unexpected network boot');}}});
    assert.equal(attempted,false,'fresh guests should not initialize the auth client');
  }
});
test('unknown preview kind is not exposed',()=>assert.equal(guestResponse('private').status,404));

test('mocked session routing checks the user before opening the member runtime',async()=>{
  const html=await guestResponse('pokemon',true).text();
  const boot=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
  for(const [data,error,shouldRedirect] of [
    [{user:{id:'fixture-member'}},null,true],
    [{user:null},{message:'Expired'},false],
    [{user:{id:'fixture-guest',is_anonymous:true}},null,false]
  ]){
    let destination=null;
    const storage={getItem:()=>'fixture-only'};
    const script={};
    const context={
      URL,localStorage:storage,sessionStorage:storage,
      location:{href:'https://thereadingfrenzy.com/pokemon/#pokedex',replace(url){destination=url;}},
      setTimeout:()=>1,clearTimeout(){},
      document:{
        createElement(tag){return tag==='script'?script:{style:{},setAttribute(){},remove(){}};},
        body:{prepend(){}},head:{appendChild(){script.onload();}}
      },
      window:{supabase:{createClient(){return {auth:{async getUser(){return {data,error};}}};}}}
    };
    await vm.runInNewContext(boot,context);
    if(shouldRedirect)assert.equal(destination,'https://thereadingfrenzy.com/pokemon/?rf_member=1#pokedex');
    else assert.equal(destination,null);
  }
});

test('existing informational FAQ and sample visual elements are available',async()=>{
  const pokemon=await guestResponse('pokemon').text();
  assert.match(pokemon,/What is the Pokémon Reading Challenge\?/);
  assert.match(pokemon,/Safari Zone/);
  const dino=await guestResponse('dino').text();
  assert.match(dino,/How Do I Unlock More Museum Space\?/);
  assert.match(dino,/Curator Ranks/);
  const explore=await guestResponse('explore').text();
  assert.match(explore,/Find a Signal/);
  assert.match(explore,/seven days/);
  assert.match(explore,/30 days/);
  assert.match(explore,/No countdown/);
});

test('owner build metadata remains available without serving the member UI',async()=>{
  for(const html of ['<!-- RF_BUILD:123 --><!-- RF_PATCH_NAME:Fixture build --><body>member fixture</body>','<script>const RF_BUILD = "DINO-108"; const RF_PATCH_NAME = "Fixture museum";</script>']){
    const response=await guestVersionResponse(new Request('https://thereadingfrenzy.com/pokemon/?_rfversioncheck=1'),{ASSETS:{fetch:()=>new Response(html)}});
    assert.equal(response.status,200);
    const body=await response.text();
    assert.match(body,/rf-build/);assert.match(body,/rf-patch-name/);
    assert.doesNotMatch(body,/member fixture|<script>/);
  }
});
