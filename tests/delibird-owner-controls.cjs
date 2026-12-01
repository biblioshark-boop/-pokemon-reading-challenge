const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
class Elem {
  constructor(tag){this.tagName=tag;this.children=[];this.className='';this.open=false;this.value='';this.events={};this.classList={add(){},remove(){},contains(){return true;}};}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  appendChild(n){this.append(n);}
  insertBefore(n,ref){n.parent=this;this.children.splice(this.children.indexOf(ref),0,n);}
  before(n){this.parent.insertBefore(n,this);}
  replaceChildren(){for(const child of this.children)child.parent=null;this.children=[];}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
  setAttribute(){}
  addEventListener(k,fn){this.events[k]=fn;}
  showModal(){this.open=true;}
  close(){this.open=false;this.events.close?.();}
  get isConnected(){return !!this.parent;}
  querySelector(selector){const match=n=>selector==='select'?n.tagName==='select':selector.includes('rf-winter-owner')?n.className==='rf-winter-owner'&&(!selector.includes('[open]')||n.open):false;for(const c of this.children){if(match(c))return c;const v=c.querySelector(selector);if(v)return v;}return null;}
  findText(text){if(this.textContent===text)return this;for(const c of this.children){const v=c.findText(text);if(v)return v;}}
}
(async()=>{
  const body=new Elem('body'),home=new Elem('section'),anchor=new Elem('div');body.append(home);home.append(anchor);
  const document={body,createElement:t=>new Elem(t),getElementById:id=>id==='homePage'?home:id==='homeLatestUpdate'?anchor:body.children.find(n=>n.id===id),addEventListener(){}};
  let now=100000,timer,requests=[];
  let s={visible:true,owner:true,test:true,active:false,starts_on:'2026-12-01',ends_on:'2027-02-28',today:'2026-12-01',fallback_points:1000,available:[],history:[]};
  const context={document,user:{id:'owner'},publicMode:false,window:{},console,Date:class extends Date{static now(){return now;}},crypto:{randomUUID:()=> 'sim-id'},matchMedia:()=>({matches:true}),setInterval:f=>{timer=f;},toast:()=>{},sb:{rpc:async(_,args)=>{requests.push(args);if(args.p_action==='book')s={...s,available:['sim-gift']};if(args.p_action==='open')s={...s,available:[],reward:{kind:'points',amount:Number(args.p_payload.force)}};return {data:s};}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../rf-delibird-winter.js'),'utf8'),context);
  await new Promise(setImmediate);
  let controls=body.querySelector('.rf-winter-owner');assert(controls);controls.open=true;controls.events.toggle();controls.querySelector('select').value='10000';controls.querySelector('select').events.change();
  now+=60000;timer();await new Promise(setImmediate);assert.equal(body.querySelector('.rf-winter-owner'),controls);assert(controls.open);assert.equal(controls.querySelector('select').value,'10000');
  await controls.findText('Generate simulated reward').events.click();await new Promise(setImmediate);
  assert.deepEqual(requests.map(r=>r.p_action),['state','book','open']);assert.equal(requests[2].p_payload.gift_id,'sim-gift');assert.equal(requests[2].p_payload.force,'10000');
  controls=body.querySelector('.rf-winter-owner');assert(controls.open);assert.equal(controls.querySelector('select').value,'10000');assert(body.findText('Delibird delivered 10,000 RF Points!'));
  console.log('Passed: one-click simulated gift from zero, reward selection, and open controls across polling and redemption.');
})().catch(e=>{console.error(e);process.exitCode=1});
