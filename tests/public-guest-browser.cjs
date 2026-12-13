// Browser validation runs against generated HTML with mocked network responses only.
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const {guestResponse}=await import('../public-guest-mode.js');
 const browser=await chromium.launch();
 try{
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
   const context=await browser.newContext({viewport});
   const page=await context.newPage();
   const errors=[],unexpected=[];
   page.on('pageerror',e=>errors.push(e.message));
   const lookup={'/about':'about','/explore':'explore','/shop.html':'shop','/pokemon/':'pokemon','/dino/':'dino'};
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='https://thereadingfrenzy.com'&&lookup[url.pathname]&&route.request().isNavigationRequest())
     return route.fulfill({contentType:'text/html',body:await guestResponse(lookup[url.pathname],true).text()});
    if(route.request().resourceType()==='image'||url.pathname==='/favicon.ico')
     return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"/>'});
    unexpected.push(route.request().url());return route.abort();
   });
   for(const path of Object.keys(lookup)){
    await page.goto('https://thereadingfrenzy.com'+path);
    await page.locator('h1').waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),path+' overflow');
    const restricted=page.locator('[data-account-required]').first();
    if(await restricted.count()){
     await restricted.click();
     assert(await page.locator('dialog').evaluate(d=>d.open));
     assert.equal(await page.locator('dialog h2').textContent(),'Join the Reading Frenzy!');
     assert((await page.locator('dialog a').first().getAttribute('href')).includes('rf_auth=signup'));
     await page.getByRole('button',{name:'Continue Browsing as a Guest'}).click();
     assert.equal(await page.locator('dialog').evaluate(d=>d.open),false);
     await restricted.click();await page.keyboard.press('Escape');
     assert.equal(await page.locator('dialog').evaluate(d=>d.open),false);
    }
   }
   await page.getByRole('navigation',{name:'Reading Frenzy navigation'}).getByRole('link',{name:'Pokémon',exact:true}).click();
   assert.equal(new URL(page.url()).pathname,'/pokemon/');
   await page.getByRole('navigation',{name:'Reading Frenzy navigation'}).getByRole('link',{name:'Dinosaur Museum'}).click();
   assert.equal(new URL(page.url()).pathname,'/dino/');
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   assert.equal(await page.evaluate(()=>localStorage.length),0);
   console.log('PASS preview browser checks',viewport);
   await context.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
