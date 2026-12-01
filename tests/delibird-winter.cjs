const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<main style="max-width:900px;margin:auto"><section id="homePage" class="active"><div>Trainer card actions</div><div id="homeLatestUpdate">Latest update</div></section></main>');
  await page.addStyleTag({path:path.join(__dirname,'../styles/delibird-winter.css')});
  await page.evaluate(()=>{window.user={id:'owner'};window.publicMode=false;window.saveNow=async()=>{};window.loadSave=async()=>{};window.toast=()=>{};window.s={visible:true,test:true,owner:true,active:false,starts_on:'2026-12-01',ends_on:'2027-02-28',today:'2026-12-01',fallback_points:1000,available:['gift-1'],history:[]};window.sb={rpc:async(name,args)=>{if(args.p_action==='open'){const reward={kind:'points',amount:500};window.s={...window.s,available:[],reward,history:[{...reward,redeemed_at:new Date().toISOString()}]};}return {data:window.s};}};});
  await page.addScriptTag({path:path.join(__dirname,'../rf-delibird-winter.js')});
  const panel=page.locator('.rf-winter-panel');await panel.waitFor();
  assert.equal(await panel.evaluate(n=>n.nextElementSibling.id),'homeLatestUpdate');
  for(const width of [1200,768,375,320]){await page.setViewportSize({width,height:900});assert(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1),`overflow at ${width}`);}
  await page.getByRole('button',{name:'Open Delibird’s sack of presents'}).focus();await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();assert(await page.getByText('Delibird delivered 500 RF Points!').isVisible());
  await page.getByRole('button',{name:'Close',exact:true}).click();assert(await page.getByText('Available Gifts: 0').isVisible());
  assert(await page.getByRole('button',{name:'Open Delibird’s sack of presents'}).isDisabled());
  await page.getByRole('button',{name:'Gift History'}).click();assert(await page.getByText('Delibird delivered 500 RF Points!').isVisible());
  assert.deepEqual(errors,[]);console.log('Passed: panel placement, 4 viewport widths, keyboard opening, reward popup, empty state, gift history.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
