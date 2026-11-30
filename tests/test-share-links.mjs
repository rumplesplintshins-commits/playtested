import fs from 'node:fs';import assert from 'node:assert/strict';import ts from 'typescript';import{createRequire}from'node:module';const require=createRequire(import.meta.url);
const load=(file,imports={})=>{const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(exports,name=>imports[name]||require(name));return exports};
const links=load('lib/share-links.ts');const token='a'.repeat(64),tags={source:'reddit',medium:'social',campaign:'summer-demo'};const path=links.taggedPath('/tester?campaign=fixture&keep=yes#details',tags,token);const parsed=new URL(path,'https://example.test');assert.equal(parsed.searchParams.get('keep'),'yes');assert.equal(parsed.hash,'#details');assert.equal(links.journeyToken(parsed.search),token);assert.equal(links.marketingTag('Summer & Demo'),'summer-demo');for(const bad of['person@example.test','https://example.test','123456789'])assert.throws(()=>links.marketingTag(bad));for(const bad of['//evil.test','https://evil.test','/admin','/tester\\evil'])assert.throws(()=>links.taggedPath(bad,tags));
const navigation=load('lib/auth-navigation.ts');assert.equal(navigation.getSafeNextPath(path),path,'Legacy tagged internal paths remain safe navigation inputs');
let rpcCalls=0;const route=load('app/api/engagement/route.ts',{'next/server':{NextResponse:{json:(body,init)=>Response.json(body,init)}},'@/lib/share-server':{shareService:()=>{rpcCalls++;throw Error('Disabled endpoint must not create a service client')}},'@/lib/share-links':links,'@/lib/supabase-server':{createClient:async()=>{rpcCalls++;throw Error('Disabled endpoint must not read auth')}}});
const request=body=>new Request('https://playtested.test/api/engagement',{method:'POST',headers:{origin:'https://playtested.test','content-type':'application/json'},body:JSON.stringify(body)});
for(const body of[{action:'visit',link:'b1100000-0000-4000-8000-000000000010'},{action:'context',token,path:'/tester'},{action:'access',token,path:'/tester',campaign:'b1100000-0000-4000-8000-000000000020'}]){const response=await route.POST(request(body));assert.equal(response.status,410);assert.equal(response.headers.get('set-cookie'),null);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{disabled:true});}
assert.equal(rpcCalls,0,'Disabled engagement endpoint must not call auth or attribution RPCs');
const journeySource=fs.readFileSync('app/components/ShareJourney.tsx','utf8');assert(!journeySource.includes('/api/engagement'),'Share journey UI must not report engagement');assert(!journeySource.includes('currentJourney('),'Share journey UI must not read journey tokens');assert(!journeySource.includes('carryJourney('),'Share journey UI must not propagate journey tokens');assert(journeySource.includes('href={context.path}'),'Share entry must preserve ordinary destination navigation');
for(const file of['lib/share-links.ts','app/components/ShareJourney.tsx','app/components/GameLinksEngagement.tsx'])assert(!/localStorage|sessionStorage|document\.cookie/.test(fs.readFileSync(file,'utf8')),file+' must not persist analytics');
console.log('PASS unit: share-link helpers remain safe, ordinary share navigation is preserved, journey UI does not report or propagate attribution, and /api/engagement is an inert 410 compatibility endpoint with no auth/service/RPC calls.');

const shareUi = fs.readFileSync('app/components/GameLinksEngagement.tsx','utf8');
const shareMigration = fs.readFileSync('supabase/migrations/20261130110000_clean_reusable_share_links.sql','utf8');
assert.match(shareUi, /One reusable link per platform, campaign and build/i);
assert.match(shareUi, /'itch\\.io'/i, 'itch.io must be a first-class sharing source');
assert.match(shareUi, /Link performance/, 'Reporting controls must be separated from link creation');
assert.doesNotMatch(shareUi, /From \(UTC\)|Through \(UTC\)|value="custom"/, 'Remove confusing manual date controls from the share area');
assert.match(shareUi, /const active=new Map<string,SavedLink>/, 'Current active links should be grouped instead of listing every historical row');
assert.match(shareUi, /Unavailable previous links/, 'Unavailable historical destinations must not be offered as copyable links');
assert.match(shareMigration, /public\.beta_fixture_hidden\(p_id\)/, 'Hidden beta fixtures must not be offered as public share destinations');
assert.match(shareMigration, /campaign_id is not distinct from p_campaign/, 'Link reuse must be scoped to the same campaign/build destination');
assert.match(shareMigration, /update public\.engagement_links[\s\S]*where id=l\.id[\s\S]*returning \* into l/, 'Reusing a link must preserve its ID and existing event history');
assert.doesNotMatch(shareMigration, /delete from public\.engagement_(links|events)/i, 'Link reuse must not delete historical tracking records');

assert.match(shareUi, /const groupedBreakdown=shown\?/, 'Historical engagement should be grouped by platform and campaign');

assert.match(shareMigration, /revoke all on function public\.get_share_context\(text,uuid\),public\.create_share_link\([\s\S]*?\) from public,anon/i, 'Share RPCs must remain unavailable to anonymous users');

assert.match(shareMigration, /This demo listing is hidden and cannot be shared publicly/, 'Hidden demo fixture state must be explained in the share UI');
