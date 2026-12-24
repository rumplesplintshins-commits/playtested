revoke all on function public.create_community_playtest(uuid,uuid,uuid,text,text,text,text[],text,integer,integer,text,boolean,boolean,integer,text,boolean) from public, anon;
revoke all on function public.update_community_playtest(uuid,text,text,text,text[],text,integer,integer,text,text,boolean,integer,text,boolean) from public, anon;
grant execute on function public.create_community_playtest(uuid,uuid,uuid,text,text,text,text[],text,integer,integer,text,boolean,boolean,integer,text,boolean) to authenticated, service_role;
grant execute on function public.update_community_playtest(uuid,text,text,text,text[],text,integer,integer,text,text,boolean,integer,text,boolean) to authenticated, service_role;
