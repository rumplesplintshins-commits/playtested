import fs from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const slots=[],effects=[],pending=[];let cursor=0;
const react={...require('react'),useCallback(callback){return callback;},useId(){return 'fixture-id';},useState(initial){const index=cursor++;if(!(index in slots))slots[index]=initial;return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];},useRef(value){const index=cursor++;return slots[index]??(slots[index]={current:value});},useEffect(effect,deps){const index=cursor++;if(!slots[index]||deps.some((value,i)=>value!==slots[index].deps[i])){slots[index]?.cleanup?.();effects.push(()=>{slots[index]={deps,cleanup:effect()};});}}};
const client={from(){const query={select(){return query;},in(){return query;},then(resolve){return Promise.resolve({data:[],error:null}).then(resolve);}};return query;},rpc(name,args){if(name==='get_developer_tester_invitation_statuses')return Promise.resolve({data:[],error:null});return new Promise(resolve=>pending.push({name,id:args.p_playtest_id,resolve}));}};
const exports={};
const code=ts.transpileModule(fs.readFileSync('app/components/StartPlaytest.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
new Function('exports','require',code+'\nexports.Panel=BuildResultsPanel;exports.Dashboard=ResultsDashboard;')(exports,name=>name==='./BuildReceptionSummary'?{emitBuildReception:()=>{},receptionFromReports:()=>({})}:['./DisclosureControl','./DisclosureHeading','./DurationPicker','./FeedbackUsefulness','./AnonymousTesterLabel','./PrintFeedback','./UsefulFeedbackBadge','./TesterInvitationAction'].includes(name)?{default:()=>null,PrintFeedbackButton:()=>null}:name==='react'?react:name==='next/navigation'?{useRouter:()=>({})}:name.endsWith('/supabase')?{createClient:()=>client}:name.includes('DeveloperPlan')?{useDeveloperPlan:()=>({data:null,loading:false})}:name.includes('TestingPolicy')||name.includes('CampaignAudienceFields')||name.includes('FeedbackActions')?{}:(name.startsWith('@/lib/')||name.includes('GameLinksEngagement'))?{}:require(name));
const a={id:'a',status:'open',releaseLabel:'Build A',createdAt:'2026-10-28'},b={...a,id:'b',releaseLabel:'Build B'};
function render(){cursor=0;const tree=exports.Panel({currentPlaytest:a,playtests:[a,b]});while(effects.length)effects.shift()();return tree;}
function find(node,type){if(!node||typeof node!=='object')return null;if(node.type===type)return node;for(const child of [node.props?.children].flat(Infinity)){const result=find(child,type);if(result)return result;}return null;}
render();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(pending.filter(request=>request.id==='a').length,6);slots[1]='individual';slots[2]=true;
slots[0]='b';render();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(pending.filter(request=>request.id==='b').length,6);
for(const request of pending.filter(request=>request.id==='b'))request.resolve({error:null,data:request.name.includes('accepted')?[{test_id:'report-b'}]:[]});
await new Promise(resolve=>setTimeout(resolve,0));
let dashboard=find(render(),exports.Dashboard);assert.equal(dashboard.props.playtest.id,'b');assert.equal(dashboard.props.feedbackTab,'individual','Selected feedback tab survives build load/unmount');assert.equal(dashboard.props.acceptedFeedback[0].test_id,'report-b');
for(const request of pending.filter(request=>request.id==='a'))request.resolve({error:null,data:request.name.includes('accepted')?[{test_id:'report-a'}]:[]});
await new Promise(resolve=>setTimeout(resolve,0));
dashboard=find(render(),exports.Dashboard);assert.equal(dashboard.props.playtest.id,'b');assert.equal(dashboard.props.acceptedFeedback[0].test_id,'report-b','Late Build A must not overwrite selected Build B');
slots[0]='a';assert.equal(find(render(),exports.Dashboard),null,'Never display old data beneath a new build label');
await new Promise(resolve=>setTimeout(resolve,0));const requests=pending.filter(request=>request.id==='a').slice(-5);for(const request of requests)request.resolve({error:{message:'Fixture results unavailable'},data:null});
await new Promise(resolve=>setTimeout(resolve,0));assert.equal(find(render(),exports.Dashboard),null,'Failure must not render an empty-success dashboard');
console.log('PASS: actual build-results request sequencing, correct report/build association, loading guard and failure state. Mocked RPCs; campaign actions unchanged.');

if(process.argv.includes('--browser'))await feedbackTabBrowser();

async function feedbackTabBrowser(){
 const {chromium,expect}=await import('playwright/test');const fixtureDir='app/build-feedback-fixture',componentFile='app/components/_build_feedback_fixture.tsx',origin=process.env.TEST_APP_URL||'http://localhost:3000';if(fs.existsSync(fixtureDir)||fs.existsSync(componentFile))throw Error('Fixture exists; refusing overwrite');
 fs.writeFileSync(componentFile,fs.readFileSync('app/components/StartPlaytest.tsx','utf8')+'\nexport {BuildResultsPanel};\n');fs.mkdirSync(fixtureDir);fs.writeFileSync(fixtureDir+'/page.tsx',`import Workspace from '../components/DeveloperWorkspace';import ListingControls from '../components/ListingControls';import{BuildResultsPanel}from'../components/_build_feedback_fixture';const build=(id:string,label:string)=>({id,status:'open' as const,releaseLabel:label,createdAt:'2026-10-28',publishedAt:'2026-10-28',shareToken:id,accessLink:'https://example.test',instructions:'Test controls',focusAreas:[id==='b'?'Historical performance':'Controls'],audience:'both' as const,targetTesters:4,estimatedMinutes:30});const a=build('a','Build A'),b={...build('b','Build B'),status:'closed' as const},c=build('c','Build C');export default function Fixture(){return <main className="min-h-screen bg-[#090b0a] p-4 text-white"><div style={{maxWidth:1050}}><Workspace showPlan games={[{id:'alpha',title:'Alpha',status:'Open',content:<><BuildResultsPanel gameTitle="Alpha" developerName="Fixture Studio" currentPlaytest={a} playtests={[a,b]}/><ListingControls id="listing-a" title="Alpha" approved collapsed/></>},{id:'beta',title:'Beta',status:'Open',content:<BuildResultsPanel gameTitle="Beta" developerName="Other Studio" currentPlaytest={c} playtests={[c]}/>}]} submissions={[]} claims={[]}/></div></main>}`);
 const endpoint=process.env.NEXT_PUBLIC_SUPABASE_URL||/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^\r\n"']+)/m.exec(fs.readFileSync('.env.local','utf8'))[1],backend=new URL(endpoint.trim()),uid='d1000000-0000-4000-8000-000000000001',encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),expiry=Math.floor(Date.now()/1000)+3600,user={id:uid,aud:'authenticated',role:'authenticated',email:'fixture@example.test',app_metadata:{provider:'email'},user_metadata:{}};const session={access_token:encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:uid,exp:expiry,role:'authenticated'})+'.fixture',refresh_token:'fixture',expires_in:3600,expires_at:expiry,token_type:'bearer',user};
 const browser=await chromium.launch({headless:true});let delayed=null,waiting=[],failed=null,printThree=false,archived=false;const empty=new Set();
 try{
  const context=await browser.newContext();await context.addCookies([{name:'sb-'+backend.hostname.split('.')[0]+'-auth-token',value:'base64-'+encode(session),url:origin}]);
  await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===origin){const headers={...req.headers()};delete headers.cookie;return route.continue({headers})}if(url.origin!==backend.origin)return route.abort();const rpc=url.pathname.split('/').at(-1),name=rpc==='get_pro_feedback_export'?'get_developer_accepted_playtest_feedback':rpc,args=req.postDataJSON()||{},id=args.p_playtest_id||args.p_id;
   if(delayed===id&&['get_developer_community_playtest_results','get_developer_playtested_test_progress','get_developer_accepted_playtest_feedback','get_developer_feedback_genres','get_developer_private_playtest_evidence'].includes(name))await new Promise(resolve=>waiting.push(resolve));
   if(failed===id&&name==='get_developer_accepted_playtest_feedback')return route.fulfill({status:400,json:{message:'Fixture results unavailable',code:'fixture'}});
   let data;if(name==='get_my_developer_plan')data={plan:'pro',launch_limit:5,window_hours:720,gap_hours:48,rounds_used:0,rank_targeting:true,genre_targeting:true,next_at:null,quota_until:null,cooldown_until:null,can_assign:false,server_now:new Date().toISOString()};else if(name==='get_listing_controls')data={archived,is_admin_test:false};else if(name==='set_listing_control'){assert.equal(args.p_action,'archive');assert.equal(args.p_confirmation,'Alpha');archived=true;data={archived,is_admin_test:false};}else if(name==='user')data=user;else if(name==='get_test_feedback_usefulness_for_developer')data=[];
 else if(name==='get_campaign_testing_details')data={capacity:5,submitted:5,testing:0,available:0};else if(name==='get_developer_quality_reports')data=[{id:'report-'+id,review_outcome:'accepted',quality_rubric_version:2,feedback_quality_score:60,base_xp_amount:60}];
   else if(name==='get_developer_feedback_genres')data=[];
   else if(name==='get_developer_private_playtest_evidence')data=empty.has(id)?[]:[{test_id:'report-'+id,document_url:'https://docs.google.com/document/d/LOCAL_DOC_'+id+'/edit',recording_url:'https://drive.google.com/file/d/LOCAL_VIDEO_'+id+'/view'}];
   else if(name==='get_feedback_tester_identities')data=(args.p_test_ids||[]).map(test_id=>({test_id,current_rank:0}));
   else if(name==='get_developer_playtested_test_progress')data=[{accepted_count:empty.has(id)?0:1,total_testers:empty.has(id)?0:1,claimed_count:0,in_progress_count:0,submitted_count:0,reviewed_count:1,rejected_count:0}];
   else if(name==='get_developer_accepted_playtest_feedback')data=empty.has(id)?[]:[{test_id:'report-'+id,gameplay_score:8,performance_score:7,overall_score:8,hours_played:1,continue_playing:'probably',recommend_game:'probably',enjoyed_most:id+' enjoyment VERBATIM',frustrations:id+' frustration VERBATIM',biggest_improvement:id+' improvement VERBATIM',bugs_found:id+' technical VERBATIM',feedback:id+' complete additional report',focus_responses:{Controls:'Control notes'},submitted_at:'2026-10-28T10:00:00Z'}];
   else if(name==='get_developer_community_playtest_results')data={responses:empty.has(id)?[]:[{feedback_id:'community-'+id,overall_score:8,gameplay_score:8,controls_score:8,performance_score:7,enjoyed:id+' community enjoyment',struggled:id+' community frustration',improvements:id+' community improvement',bugs:id+' community technical',recommendation:'yes',additional_comments:id+' community complete',submitted_at:'2026-10-28T11:00:00Z'}]};else throw Error('Unexpected backend request: '+name);
   if(name==='get_developer_accepted_playtest_feedback'&&id==='a'&&printThree&&!empty.has(id)){
    data.push(
     {...data[0],test_id:'report-a-2',overall_score:4,gameplay_score:2,performance_score:null,continue_playing:'probably_not',recommend_game:null,hours_played:2,bugs_found:null,feedback:'Additional accepted report 2\nVerbatim second line.'},
     {...data[0],test_id:'report-a-3',overall_score:null,gameplay_score:6,performance_score:9,continue_playing:null,recommend_game:'definitely',hours_played:null,bugs_found:null,feedback:'Additional accepted report 3\nVerbatim second line.'},
    );
   }
   if(name==='get_developer_accepted_playtest_feedback'&&id==='b'&&data.length){
    Object.assign(data[0],{continue_playing:null,recommend_game:null,hours_played:null,bugs_found:null});
   }
   if(name==='get_developer_community_playtest_results'&&id==='b'&&data.responses.length)data.responses[0].bugs=null;
   return route.fulfill({json:data});
  });
  const page=await context.newPage({viewport:{width:1280,height:900}});await page.goto(origin+'/build-feedback-fixture?game=alpha');const tabs=()=>page.getByRole('tablist',{name:'Build feedback'}),tab=label=>tabs().getByRole('tab',{name:label,exact:true}),panel=()=>page.getByRole('tabpanel').filter({has:page.getByText('Verbatim feedback for this build, grouped without rewriting tester responses.',{exact:true})});
  await expect(tab('What testers said')).toHaveAttribute('aria-selected','true');await expect(panel().getByText('a enjoyment VERBATIM',{exact:true})).toBeVisible();assert.equal(await tabs().getByRole('tab').count(),3);const ids=await tabs().getByRole('tab').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-controls')));assert.equal(await page.evaluate(ids=>ids.filter(id=>document.getElementById(id)).length,ids),1,'Only the selected feedback panel is mounted');await expect(page.getByRole('region',{name:'Feedback action list'})).toHaveCount(0);
  const snapshot=page.getByRole('region',{name:'Results snapshot',exact:true});const hide=()=>snapshot.getByRole('button',{name:'Collapse Results snapshot',exact:false});await expect(hide()).toHaveAttribute('aria-expanded','true');await snapshot.getByText('1 accepted independent | 1 community',{exact:true}).click();await expect(hide()).toHaveAttribute('aria-expanded','true');await hide().click();await expect(snapshot.getByText('Gameplay',{exact:true})).toBeHidden();await expect(page.getByLabel('Testing focus',{exact:true}).filter({visible:true})).toBeVisible();await expect(page.getByLabel('Testing focus',{exact:true}).filter({visible:true})).toContainText('Controls');assert.equal(await page.getByLabel('Testing focus',{exact:true}).filter({visible:true}).count(),1);assert.equal(await page.getByText(/focus areas/).count(),0);const disclosure=snapshot.getByRole('button',{name:'Expand Results snapshot',exact:true});await disclosure.focus();await page.keyboard.press('Space');await expect(hide()).toBeFocused();assert((await hide().boundingBox()).height>=48);const progress=page.getByRole('region',{name:'Tester Hub feedback progress'});await expect(progress).toContainText('5 awaiting admin review');await expect(progress).toContainText('0 available');await expect(progress).toContainText('1 quality-accepted reports');assert.equal(await progress.locator('summary').count(),1);await progress.locator('summary').click();await expect(progress.getByText(/Submitted feedback, provisional rejections and active disputes keep their place/)).toBeVisible();
  await tab('Feedback to follow up').click();const actions=page.getByRole('region',{name:'Feedback action list'});const action=()=>actions.getByLabel('Developer action for Playtested tester',{exact:true});await expect(action()).toBeEnabled();await action().selectOption('Planned');await actions.getByRole('button',{name:'Planned 1',exact:true}).click();await expect(actions.getByRole('button',{name:'Planned 1',exact:true})).toHaveAttribute('aria-pressed','true');assert.equal(await page.evaluate(owner=>JSON.parse(localStorage.getItem('playtested:feedback-actions:v2:'+owner+':a')).values['independent:report-a'],uid),'Planned');
  const card=actions.locator('article').first(),grid=card.locator('..');assert(Math.abs((await card.boundingBox()).width-(await grid.boundingBox()).width)<2,'Follow-up cards use full width');assert(await card.locator('dd').first().evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=16),'Readable report text');
  await tab('Feedback to follow up').focus();await page.keyboard.press('ArrowRight');await expect(tab('Individual responses')).toBeFocused();const individualId=await tab('Individual responses').getAttribute('aria-controls'),individual=page.locator('#'+individualId);await expect(individual).toHaveAttribute('aria-labelledby',await tab('Individual responses').getAttribute('id'));assert.equal(await individual.locator('details[open]').count(),0);await individual.locator('summary').first().click();await expect(individual.getByText('a complete additional report',{exact:true})).toBeVisible();
   await expect(individual.getByRole('link',{name:'Open feedback document'})).toHaveAttribute('href','https://docs.google.com/document/d/LOCAL_DOC_a/edit');
   await expect(individual.getByRole('link',{name:'Watch gameplay recording'})).toHaveAttribute('href','https://drive.google.com/file/d/LOCAL_VIDEO_a/view');
  await page.getByRole('button',{name:'Read issue responses',exact:false}).click();await expect(tab('What testers said')).toHaveAttribute('aria-selected','true');const issueId=await page.getByRole('button',{name:'Read issue responses',exact:false}).getAttribute('aria-controls');await expect(page.locator('#'+issueId)).toBeFocused();await expect(page.locator('#'+issueId).getByText('a technical VERBATIM',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'View individual responses',exact:true}).click();await expect(tab('Individual responses')).toHaveAttribute('aria-selected','true');await expect(page.locator('#'+individualId)).toBeFocused();assert.equal(await page.locator('#'+individualId).locator('details[open]').count(),0,'Shortcut does not expand every report');
  await tab('Feedback to follow up').click();await expect(action()).toHaveValue('Planned');await expect(actions.getByRole('button',{name:'Planned 1',exact:true})).toHaveAttribute('aria-pressed','true');
  const print=page.getByRole('button',{name:'Print feedback',exact:true});
  delayed='b';await page.getByRole('button',{name:'Build B',exact:true}).click();await expect(page.getByText('Loading results for this build...')).toBeVisible();await expect(print).toBeVisible();await expect(print).toBeDisabled();await expect(page.getByText('a enjoyment VERBATIM',{exact:true})).toHaveCount(0);await expect.poll(()=>waiting.length).toBe(5);delayed=null;waiting.splice(0).forEach(resolve=>resolve());await expect(tab('Feedback to follow up')).toHaveAttribute('aria-selected','true');await expect(action()).toHaveValue('To investigate');await expect(page.getByLabel('Testing focus',{exact:true}).filter({visible:true})).toContainText('Historical performance');await expect(page.getByLabel('Testing focus',{exact:true}).filter({visible:true})).not.toContainText('Controls');await action().selectOption('Fixed');
  await page.getByRole('button',{name:/Build A/}).click();await expect(action()).toHaveValue('Planned');await expect(actions.getByRole('button',{name:'Planned 1',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:/Beta Open/}).click();await expect(tab('What testers said')).toHaveAttribute('aria-selected','true');await expect(panel().getByText('c enjoyment VERBATIM',{exact:true})).toBeVisible();await page.getByRole('button',{name:/Alpha Open/}).click();await expect(tab('What testers said')).toHaveAttribute('aria-selected','true');await expect(panel().getByText('a enjoyment VERBATIM',{exact:true})).toBeVisible();
  failed='b';await page.getByRole('button',{name:'Build B',exact:true}).click();await expect(page.getByText('Fixture results unavailable')).toBeVisible();await expect(print).toBeDisabled();await expect(page.getByText('a enjoyment VERBATIM',{exact:true})).toHaveCount(0);failed=null;await page.getByRole('button',{name:'Refresh results',exact:true}).click();await expect(tab('What testers said')).toHaveAttribute('aria-selected','true');
  for(const width of[1280,390]){await page.setViewportSize({width,height:900});for(const label of['What testers said','Feedback to follow up','Individual responses'])await expect(tab(label)).toBeVisible();await tab('Feedback to follow up').click();await expect(action()).toHaveValue('Fixed');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await tab('Feedback to follow up').focus();await page.keyboard.press('Home');await expect(tab('What testers said')).toBeFocused();}
  await page.evaluate(()=>{window.print=()=>{window.printCalls=(window.printCalls||0)+1;};});
  const report=page.locator('body > .feedback-print');
  let printCalls=0;
  async function checkPrint(build, count, activeTab) {
   const dashboard=page.getByRole('region',{name:'Results snapshot',exact:true});
   const expand=dashboard.getByRole('button',{name:'Expand Results snapshot'});
   const collapse=dashboard.getByRole('button',{name:'Collapse Results snapshot'});
   if(await expand.count())await expand.click();
   const metrics=count===3 ? [
    ['Overall experience','6.7/10'],['Gameplay','6/10'],['Performance','7.7/10'],
    ['Would continue playing','1 out of 2 positive'],['Would recommend','2 out of 2 positive'],
    ['Average playtime','1.5 h','Average play time','1.5h'],
    ['Total reported playtime','3 h','Total reported playtime','3h'],['Issue responses','2'],
   ] : [
    ['Overall experience','8/10'],['Gameplay','8/10'],['Performance','7/10'],
    ['Would continue playing','N/A','Would continue playing','No answers yet'],
    ['Would recommend','N/A','Would recommend','No answers yet'],
    ['Average playtime','N/A','Average play time','Not reported'],
    ['Total reported playtime','N/A','Total reported playtime','Not reported'],['Issue responses','0'],
   ];
   for(const [label,value,dashboardLabel=label,dashboardValue=value] of metrics){
    await expect(dashboard.getByText(dashboardLabel,{exact:true}).locator('..').locator('p').nth(1)).toHaveText(dashboardValue);
   }
   await collapse.click();
   await expect(dashboard.getByText('Overall experience',{exact:true})).toBeHidden();
   await tab(activeTab).click();
   await expect(print).toBeEnabled();
   const panelId=await tab(activeTab).getAttribute('aria-controls');
   await expect(page.locator('#'+panelId).getByRole('button',{name:'Print feedback',exact:true})).toHaveCount(0);
   await expect(page.locator('[data-build-selection-row]').getByRole('button',{name:'Print feedback',exact:true})).toBeVisible();
   await expect(page.locator('[data-build-feedback]:visible [data-print-tester-rank]').first()).toHaveText('Bronze Tester');
   await print.click();
   await expect(report.locator('article')).toHaveCount(count);
   await expect(report.locator('article').first()).toContainText('Bronze Tester');
   const printedSnapshot=report.locator('.feedback-print-snapshot');
   await expect(printedSnapshot).toContainText('Early feedback: results are directional while the sample is small.');
   await expect(report.locator('header')).toContainText('Quality-accepted independent tester reports: '+count);
   for(const [label,value] of metrics){
    await expect(printedSnapshot.getByText(label,{exact:true}).locator('..').locator('dd')).toHaveText(value);
   }
   assert(await printedSnapshot.evaluate(section=>Boolean(section.parentElement.nextElementSibling?.matches('article'))));
   assert.equal(await page.evaluate(()=>window.printCalls),++printCalls);
   await expect(report).toContainText('Build: '+build);
   await expect(report).toContainText('Developer: Fixture Studio');
   await expect(report).toContainText('Report date:');
   await expect(report).toContainText('Gameplay: 8/10');
   await expect(report).toContainText('Performance: 7/10');
   await expect(report).not.toContainText('community complete');
   await expect(report.locator('a')).toHaveCount(0);
   await expect(report).not.toContainText(build==='Build B'?'a complete additional report':'b complete additional report');
   if(count===3){
    await expect(report).toContainText('Additional accepted report 3');
    assert.match(await report.innerText(),/Additional accepted report 2\nVerbatim second line\./);
   }
   await page.emulateMedia({media:'print'});
   await expect(report).toBeVisible();
   await expect(printedSnapshot).toBeVisible();
   await expect(tabs()).toBeHidden();
   const pdf=await page.pdf({preferCSSPageSize:true});
   assert(pdf.subarray(0,5).equals(Buffer.from('%PDF-'))&&pdf.length>5000);
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   await expect(report).toHaveCount(0);
   await page.emulateMedia({media:'screen'});
  }
  await page.setViewportSize({width:1280,height:900});
  const row=page.locator('[data-build-selection-row]').filter({visible:true});
  const [rowBox,printBox,buildBox]=await Promise.all([row.boundingBox(),print.boundingBox(),row.getByRole('button',{name:'Build B',exact:true}).boundingBox()]);
  assert(Math.abs(rowBox.x+rowBox.width-printBox.x-printBox.width)<2,'Print is right-aligned');
  assert(Math.abs(buildBox.y+buildBox.height/2-printBox.y-printBox.height/2)<2,'Print shares the build button row');
  await checkPrint('Build B',1,'What testers said');
  printThree=true;
  await page.getByRole('button',{name:/Build A/}).click();
  await checkPrint('Build A',3,'Feedback to follow up');
  await page.setViewportSize({width:390,height:900});
  await checkPrint('Build A',3,'Individual responses');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const settings=page.locator('summary').filter({hasText:'Listing & publication settings'});
  const archive=page.getByRole('button',{name:'Archive / unpublish',exact:true});
  await expect(settings).toBeVisible();
  await expect(archive).toBeHidden();
  await settings.click();
  await archive.click();
  const confirm=page.getByRole('button',{name:'Confirm archive',exact:true});
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Type the exact game title to confirm:').fill('Alpha');
  await confirm.click();
  await expect(page.getByRole('button',{name:'Restore listing'})).toBeVisible();
  assert(archived,'Archive still uses the existing safeguarded RPC');

  await page.getByRole('button',{name:'Build B',exact:true}).click();
  await tab('What testers said').click();
  empty.add('b');await page.getByRole('button',{name:'Refresh results',exact:true}).click();await expect(page.getByText('No responses yet.',{exact:true}).first()).toBeVisible();await tab('Individual responses').click();await expect(page.getByText('No accepted or completed responses yet.',{exact:true})).toBeVisible();await expect(print).toBeDisabled();
  console.log('PASS browser: actual build feedback tabs/ARIA/keyboard, one mounted panel, explicit snapshot-only toggle/plain counts, one historical-build focus row, compact capacity vs quality/rules, verbatim grouping/full expandable reports, saved action/filter persistence, build loading/error isolation, game reset, post-render focused shortcuts, empty states and desktop/mobile full-width cards. All backend requests mocked; no live writes.');
 }finally{await browser.close();fs.unlinkSync(fixtureDir+'/page.tsx');fs.rmdirSync(fixtureDir);fs.unlinkSync(componentFile);}
}
