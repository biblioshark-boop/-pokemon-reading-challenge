/* Delibird's Winter Surprise: optional, server-authorized home panel. */
(() => {
  'use strict';
  let panel, state, busy = false, testing = false, account = null, lastRefresh = 0;
  let ownerExpanded = false, selectedReward = '';
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const button = (text, fn, cls) => { const b = el('button', text, cls); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const dateLabel = value => new Date(value+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  function currentUser(){ return typeof user !== 'undefined' && user && !publicMode ? user.id : null; }
  async function call(action, payload={}) {
    const {data,error} = await sb.rpc('rf_delibird_event',{p_action:action,p_payload:{...payload,test:testing}});
    if(error) throw Error(error.message); return data;
  }
  function dialog(title){
    document.getElementById('rfWinterDialog')?.remove();
    const modal=el('dialog',null,'rf-winter-dialog'); modal.id='rfWinterDialog';
    const heading=el('h2',title); modal.append(heading);
    const close=button('Close',()=>modal.close()); modal.append(close);
    const content=el('div',null,'rf-winter-dialog-content'); modal.insertBefore(content,close);
    modal.addEventListener('close',()=>modal.remove(),{once:true}); document.body.append(modal); modal.showModal(); return content;
  }
  function describe(r){
    if(r.kind==='points')return `Delibird delivered ${Number(r.amount).toLocaleString()} RF Points!`;
    if(r.kind==='ticket')return 'Delibird delivered a Shiny Ticket! Check your Reading Frenzy inbox to choose your Pokémon.';
    return `Delibird delivered a Shiny ${r.name}! It has been added to your ${r.caught?'collection':'Saved to Catch Later collection'}.`;
  }
  function rewardNode(r){
    const box=el('div',null,'rf-winter-reward');
    if(r.art){const img=el('img');img.src=r.art;img.alt=`Shiny ${r.name}`;box.append(img);}
    else box.append(el('span',r.kind==='ticket'?'🎟️':'⭐','rf-winter-icon'));
    box.append(el('p',describe(r)));if(r.redeemed_at)box.append(el('small',new Date(r.redeemed_at).toLocaleString()));return box;
  }
  function history(){const content=dialog(state.test?'Simulated Gift History':'Gift History');for(const r of state.history||[])content.append(rewardNode(r));if(!state.history?.length)content.append(el('p','No gifts opened yet.'));}
  function book(){
    const content=dialog(state.test?'Add a simulated book':'Record a finished book');
    content.append(el('p','Books already entered for Pokémon catches count automatically when Date Read is provided. Only add a separate reading here if needed. A reread counts on its actual, different completion date.'));
    const form=el('form');const fields={};
    for(const [key,label,type] of [['title','Title','text'],['author','Author','text'],['date','Date Finished','date']]){
      const wrap=el('label',label),input=el('input');input.type=type;input.required=true;input.maxLength=500;if(type==='date'){if(!state.test)input.max=state.today;input.value=state.today;}wrap.append(input);form.append(wrap);fields[key]=input;
    }
    const submit=el('button','Record Book');submit.type='submit';form.append(submit);const msg=el('p');msg.setAttribute('role','status');form.append(msg);content.append(form);
    form.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;try{state=await call('book',Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value])));render();msg.textContent='Book recorded. Duplicate readings do not earn another gift.';}catch(err){msg.textContent=err.message;}finally{submit.disabled=false;}});
  }
  async function openGift(force, generate=false){
    if(busy||!state?.visible)return;
    if(generate&&(!state.owner||!state.test))return;
    if(!generate&&!state.available?.length)return;
    busy=true;render();
    const started=Date.now();panel.classList.add('rf-winter-sparkling');
    try{
      if(generate&&!state.available?.length){
        state=await call('book',{title:'Test '+crypto.randomUUID(),author:'Simulation',date:state.today});
      }
      const id=state.available?.[0];
      if(!id)throw Error('No eligible simulated gift was generated. Check the event dates.');
      state=await call('open',{gift_id:id,force});
      if(!state.test&&state.reward?.kind==='shiny'){await loadSave();renderHome();}
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)await new Promise(resolve=>setTimeout(resolve,Math.max(0,650-(Date.now()-started))));
      if(state.reward){const content=dialog(state.test?'Simulated winter surprise':'Your winter surprise!');content.append(rewardNode(state.reward));}
    }catch(err){dialog('Gift opening').append(el('p',err.message+' Your gift is safe if the reward did not complete. Check Gift History before retrying.'));}
    finally{busy=false;panel.classList.remove('rf-winter-sparkling');render();}
  }
  function ownerControls(){
    const controls=el('details',null,'rf-winter-owner');controls.open=ownerExpanded;controls.append(el('summary','Owner event controls'));
    controls.addEventListener('toggle',()=>{if(controls.isConnected)ownerExpanded=controls.open;});
    controls.append(el('p',state.test?'SIMULATION ONLY — no real rewards or book records are altered.':'Live mode. Public members can access the event during its dates.'));
    if(state.active)controls.append(button(state.test?'Switch to real event':'Switch to simulation',async()=>{testing=!state.test;await refresh(true);}));
    if(state.test){
      const select=el('select');select.setAttribute('aria-label','Simulated reward');for(const [k,v] of [['','Random'],['500','500 Points'],['1000','1,000 Points'],['5000','5,000 Points'],['10000','10,000 Points'],['ticket','Shiny Ticket'],['shiny-caught','Shiny — caught'],['shiny-saved','Shiny — saved']]){const o=el('option',v);o.value=k;select.append(o);}
      select.value=selectedReward;select.addEventListener('change',()=>{selectedReward=select.value;});
      const simulate=button(busy?'Opening…':'Generate simulated reward',()=>openGift(select.value,true));simulate.disabled=busy;
      controls.append(select,simulate,button('Generate test gift',async()=>{try{state=await call('book',{title:'Test '+crypto.randomUUID(),author:'Simulation',date:state.today});render();}catch(e){toast(e.message);}}),button('Reset test data',async()=>{if(confirm('Reset simulated books and rewards only?')){state=await call('reset');render();}}));
    }
    const start=el('input'),end=el('input'),fallback=el('input');start.type=end.type='date';start.value=state.starts_on;end.value=state.ends_on;fallback.type='number';fallback.min=1;fallback.value=state.fallback_points;
    for(const [label,input] of [['Starts',start],['Ends',end],['Exhausted shiny pool fallback Points',fallback]]){const wrap=el('label',label);wrap.append(input);controls.append(wrap);}
    controls.append(button('Save event settings',async()=>{try{state=await call('configure',{starts_on:start.value,ends_on:end.value,fallback_points:Number(fallback.value)});render();}catch(e){toast(e.message);}}),button(state.active?'Deactivate public event':'Activate public event',async()=>{if(!confirm(state.active?'Hide the public event?':'Release Delibird’s Winter Surprise to all regular members?'))return;try{testing=false;state=await call('configure',{active:!state.active});render();}catch(e){toast(e.message);}}));return controls;
  }
  function render(){
    if(!panel)return;panel.hidden=!state?.visible;if(panel.hidden)return;
    const existing=panel.querySelector('.rf-winter-owner');if(existing){ownerExpanded=existing.open;selectedReward=existing.querySelector('select')?.value??selectedReward;}
    panel.replaceChildren();const heading=el('div',null,'rf-winter-heading');heading.append(el('h2','❄ Delibird’s Winter Surprise ❄'),el('p',`${dateLabel(state.starts_on)} – ${dateLabel(state.ends_on)}`));if(state.test)heading.append(el('strong','OWNER PREVIEW • SIMULATED REWARDS'));panel.append(heading);
    const scene=el('div',null,'rf-winter-scene');const art=el('img');art.src='assets/delibird/delibird.png';art.alt='Delibird holding a sack of presents';scene.append(art);
    const sack=button('✦',()=>openGift(),'rf-winter-sack');sack.setAttribute('aria-label','Open Delibird’s sack of presents');sack.disabled=busy||!state.available?.length;scene.append(sack);panel.append(scene);
    const info=el('div',null,'rf-winter-info');info.append(el('p','Delibird has arrived with a sack full of mysterious winter surprises! Every book you finish during the event earns you a chance to discover what’s inside. Open presents to discover Reading Frenzy Points, Shiny Tickets, and shiny winter Pokémon!'));
    const count=el('strong',`🎁 Available Gifts: ${state.available?.length||0}`,'rf-winter-count');count.setAttribute('aria-live','polite');info.append(count);
    const open=button(busy?'Opening…':'🎁 Open a Gift!',()=>openGift(),'rf-winter-open');open.disabled=busy||!state.available?.length;info.append(open);
    if(!state.available?.length)info.append(el('p','Delibird is waiting for your next reading adventure! Finish another book to earn a winter surprise.'));
    const actions=el('div',null,'rf-winter-actions');actions.append(button('Gift History',history),button('Record Book',book));info.append(actions);panel.append(info);if(state.owner)panel.append(ownerControls());
  }
  async function refresh(force=false){
    const uid=currentUser();if(uid!==account){account=uid;state=null;testing=false;ownerExpanded=false;selectedReward='';if(panel){panel.hidden=true;panel.replaceChildren();}lastRefresh=0;}
    if(!uid||busy||(!force&&Date.now()-lastRefresh<30000))return;
    // Passive polling must not replace open controls or discard their input.
    if(!force&&panel?.querySelector('.rf-winter-owner[open]'))return;
    const anchor=document.getElementById('homeLatestUpdate');if(!anchor)return;
    if(!panel){panel=el('section',null,'rf-winter-panel');panel.hidden=true;anchor.before(panel);}
    lastRefresh=Date.now();try{const data=await call('state');if(uid!==currentUser()||busy||(!force&&panel.querySelector('.rf-winter-owner[open]')))return;state=data;render();}catch(err){console.warn('Winter event unavailable',err.message);}
  }
  window.rfDelibirdRefresh=()=>refresh(true);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
  setInterval(()=>{if(document.getElementById('homePage')?.classList.contains('active'))refresh();},3000);
  refresh(true);
})();
