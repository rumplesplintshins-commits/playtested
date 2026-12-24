export type ActivityMedia={test_id:string;game_id?:string;game_kind?:string;title?:string|null;developer_name?:string|null;image_url?:string|null;store_url?:string|null};

export function safeActivityImage(value:unknown){
 if(typeof value!=="string")return null;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
}

/**
 * Same-origin fallback for public Storage thumbnails. Only object paths from
 * this project's configured Supabase host and public game-thumbnails bucket
 * are eligible; the server route never accepts a caller-supplied host.
 */
export function activityArtworkProxy(value:unknown){
 const safe=safeActivityImage(value);
 const configured=process.env.NEXT_PUBLIC_SUPABASE_URL;
 if(!safe||!configured)return null;
 try{
  const image=new URL(safe),backend=new URL(configured);
  if(image.host!==backend.host)return null;
  const prefix="/storage/v1/object/public/game-thumbnails/";
  if(!image.pathname.startsWith(prefix))return null;
  const objectPath=image.pathname.slice(prefix.length).split("/").map(segment=>decodeURIComponent(segment));
  if(objectPath.length!==2)return null;
  const [owner,filename]=objectPath;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner))return null;
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(filename)||filename.includes(".."))return null;
  return `/api/game-artwork?path=${encodeURIComponent(objectPath.join("/"))}`;
 }catch{return null;}
}
