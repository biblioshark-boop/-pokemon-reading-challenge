// Run: node tests/my-team-compact-hud.cjs
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const html=read('index.html'), css=read('styles/sections/my-team-stage1-styles.css');
const fragment=read('source-fragments/my-team-page-render.js'), prepare=read('cloudflare_prepare.py');
const page=html.slice(html.indexOf('<section id="myteamPage"'),html.indexOf('</section>',html.indexOf('<section id="myteamPage"')));
assert(page.includes('myteam-hud-header') && page.includes('myteam-hud-grid'));
for(const id of ['myTeamPageHero','myTeamContributorsPanel','myTeamTopContributors','myTeamActivity','myTeamCheerFeed','myTeamCheerChoices','myTeamMembersList','myTeamBonusPanel']){
 assert.equal(page.split('id="'+id+'"').length-1,1,'unique '+id);
}
assert(page.indexOf('myTeamCheerFeed')<page.indexOf('myTeamCheerChoices'));
assert(!prepare.includes('enforceMyTeamRightRail'),'retired runtime rail must not reparent HUD panels');
assert(css.includes('height:100dvh') && css.includes('grid-template-rows:auto minmax(0,1fr) auto'));
assert(css.includes('overflow:auto'),'long member lists must remain accessible');
new vm.Script(fragment);
assert(fragment.includes('get_team_page_preview') && fragment.includes('renderMyTeamCheerFeedRows'));
for(const p of ['pokemon-my-team-bonus-points.patch.json','pokemon-my-team-personal-contribution.patch.json']){
 let source=fragment;
 for(const change of JSON.parse(read(p))){
  assert.equal(source.split(change.old).length-1,1,'patch context '+p);
  source=source.replace(change.old,change.new);
 }
}
console.log('PASS: compact HUD markup, unique controls, viewport sizing, render syntax and patch contexts');
