import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium,expect} from 'playwright/test';

const origin=process.env.TEST_APP_URL||'http://localhost:3000';
const fixture='app/developer-workspace-mobile-fixture/page.tsx';
if(fs.existsSync(fixture))throw new Error('Mobile workspace fixture already exists; refusing to overwrite.');
fs.mkdirSync('app/developer-workspace-mobile-fixture');
fs.writeFileSync(fixture,`import Workspace from '../components/DeveloperWorkspace';
export default function Fixture(){return <main className="min-h-screen bg-[#090b0a] p-4 text-white"><Workspace games={[
 {id:'alpha',title:'Alpha',status:'Playtest closed',content:<article><h2>Alpha playtest workspace</h2></article>},
 {id:'beta',title:'Beta',status:'Playtest closed',content:<article><h2>Beta playtest workspace</h2></article>}
]} submissions={[]} claims={[]} studios={[{id:'studio',name:'Test studio',role:'owner'}]}/></main>;}`);

const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const testHost=new URL(origin).hostname;
 await page.route('**/*',route=>new URL(route.request().url()).hostname===testHost?route.continue():route.abort());
 await page.goto(origin+'/developer-workspace-mobile-fixture');
 const team=page.getByRole('link',{name:'Manage Team'});
 const workspace=page.locator('label').filter({hasText:'Workspace'}).locator('select');
 await expect(team).toBeVisible();
 await expect(workspace).toBeVisible();
 const gap=await page.evaluate(()=>{const link=[...document.querySelectorAll('a')].find(node=>node.textContent?.includes('Manage Team'));const select=document.querySelector('label select');return link&&select?select.parentElement.getBoundingClientRect().top-link.getBoundingClientRect().bottom:0;});
 assert(gap>=12,`Mobile Workspace selector should have visible separation from Manage Team (actual ${gap}px)`);
 await expect(page.getByText('2 of 2 games shown. Select a game card below to manage its playtests and feedback.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Alpha Playtest closed/}).click();
 await expect(page.getByRole('heading',{name:'Alpha playtest workspace'})).toBeVisible();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile workspace must not overflow horizontally');
 console.log(`PASS developer workspace mobile guidance: ${gap}px gap below Manage Team, clear game-card instruction, card opens playtest workspace, no horizontal overflow.`);
}finally{
 await browser.close();
 fs.unlinkSync(fixture);
 fs.rmdirSync('app/developer-workspace-mobile-fixture');
}
