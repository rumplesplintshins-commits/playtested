import assert from 'node:assert/strict';
import {chromium,expect} from 'playwright/test';

const origin=process.env.TEST_APP_URL||'http://localhost:3000';
const uid='d3000000-0000-4000-8000-000000000001';
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const user={id:uid,aud:'authenticated',role:'authenticated',email:'xp-history@example.test',app_metadata:{provider:'email'},user_metadata:{}};
const expiry=Math.floor(Date.now()/1000)+3600;
const session={access_token:encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:uid,exp:expiry,role:'authenticated'})+'.fixture',refresh_token:'fixture',expires_in:3600,expires_at:expiry,token_type:'bearer',user};
const awards=[
 {id:'award-new',xp_amount:10,description:'Reviewed accepted tester feedback: +10 Developer XP.',created_at:'2026-10-29T14:35:00.000Z'},
 {id:'award-old',xp_amount:5,description:'Supported an approved game listing: +5 Developer XP.',created_at:'2026-10-28T09:05:00.000Z'},
];

const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();
 await context.addCookies([{name:'sb-mock-auth-token',value:'base64-'+encode(session),url:origin}]);
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});return route.continue();}
  if(url.origin!=='https://mock.supabase.test')return route.abort();
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  let data=[];
  if(url.pathname==='/auth/v1/user')data=user;
  else if(url.pathname==='/rest/v1/profiles')data={roles:['player','developer'],tester_xp:0,developer_xp:125};
  else if(url.pathname==='/rest/v1/rpc/get_my_developer_xp_history')data=awards;
  else if(url.pathname==='/rest/v1/rpc/get_my_notifications')data=[];
  else if(url.pathname==='/rest/v1/account_pc_specs')data=[];
  else if(request.method()!=='GET')throw new Error('Unexpected mocked mutation: '+request.method()+' '+url.pathname);
  return route.fulfill({status:200,headers,json:data});
 });

 const page=await context.newPage();
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'/account');
 await expect(page.getByRole('heading',{name:'Your account',exact:true})).toBeVisible();
 const history=page.locator('#developer-xp-history'),hardware=page.locator('#pc-specifications'),summary=history.locator('summary');
 assert(await hardware.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('#developer-xp-history'))&Node.DOCUMENT_POSITION_FOLLOWING)),'Developer XP history follows Tester Hardware');
 await expect(summary).toHaveAttribute('aria-expanded','false');
 await expect(history).toHaveClass(/rounded-2xl/);
 await expect(history).toHaveClass(/bg-\[#0d110f\]/);
 await expect(summary.locator('svg')).toHaveCount(1);
 await summary.click();
 await expect(summary).toHaveAttribute('aria-expanded','true');
 const rows=history.locator('ol > li');await expect(rows).toHaveCount(2);
 await expect(rows.nth(0)).toContainText(awards[0].description);await expect(rows.nth(1)).toContainText(awards[1].description);
 await expect(rows.nth(0).locator('time')).toHaveAttribute('datetime',awards[0].created_at);
 await expect(rows.nth(0).getByText('+10 Developer XP',{exact:true})).toHaveClass(/text-\[#77f29b\]/);
 assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).flexDirection),'column','Mobile history rows stack without pushing the XP amount offscreen');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile account has no horizontal overflow');
 await page.setViewportSize({width:1280,height:900});
 assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).flexDirection),'row','Desktop history rows align amount beside the event');
 await expect(rows.first().getByText('+10 Developer XP',{exact:true})).toBeVisible();
 await summary.click();await expect(summary).toHaveAttribute('aria-expanded','false');
 console.log('PASS Developer XP history UI: follows Tester Hardware; retains mocked history order/data; readable date, green amount, custom disclosure chevron and mobile/desktop row layout. All backend requests mocked; no writes.');
}finally{await browser.close();}
