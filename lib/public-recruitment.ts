export type PublicRecruitmentGame={source_type:string;game_id:string};
export type PublicRecruitmentRow={source_type:string;game_id:string;recruiting:boolean};
type PublicClient={rpc(name:string,args:{p_games:PublicRecruitmentGame[]}):PromiseLike<{data:unknown;error:{code?:string}|null}>};

// The database RPC intentionally caps each request at 12 games. Catalogue pages
// are larger, so split them instead of sending an oversized request that fails.
export async function publicRecruitment(client:PublicClient,games:PublicRecruitmentGame[]):Promise<PublicRecruitmentRow[]>{
 if(!games.length)return [];
 try{
  const batches=Array.from({length:Math.ceil(games.length/12)},(_,i)=>games.slice(i*12,(i+1)*12));
  const results=await Promise.all(batches.map(p_games=>client.rpc("get_public_recruitment",{p_games})));
  if(results.some(result=>result.error||!Array.isArray(result.data)))return [];
  return results.flatMap(result=>result.data as PublicRecruitmentRow[]);
 }catch{return [];}
}
