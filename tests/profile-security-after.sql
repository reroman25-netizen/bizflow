-- Same isolated connection as tests/profile-security.sql, after profile_security.sql.
do $$ begin
 if current_database() <> 'tiyin_profile_fixture' then raise exception 'Fixture only'; end if;
end $$;
set role authenticated;
do $$ begin
 begin
  update public.profiles set telegram_id='synthetic' where id=auth.uid();
  raise exception 'Unexpected identity update';
 exception when insufficient_privilege then null; end;
 begin
  update public.profiles set role='business' where id=auth.uid();
  raise exception 'Unexpected role update';
 exception when insufficient_privilege then null; end;
 update public.profiles set full_name='Test' where id=auth.uid();
 if not found then raise exception 'Edit denied'; end if;
end $$;
set request.jwt.claim.sub='20000000-0000-4000-8000-000000000002';
do $$ begin
 begin
  insert into public.profiles(id,role,telegram_id) values(auth.uid(),'client','synthetic');
  raise exception 'Unexpected identity insert';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.profiles(id,role) values(auth.uid(),'admin');
  raise exception 'Unexpected admin insert';
 exception when insufficient_privilege then null; end;
 insert into public.profiles(id,email,role,full_name) values(auth.uid(),'owner@example.test','business','Owner');
 update public.profiles set full_name='Cross' where id<>auth.uid();
 if found then raise exception 'Cross-profile modification'; end if;
end $$;
reset role;
set role service_role;
do $$ begin
 update public.profiles set telegram_id='synthetic',telegram_username='fixture' where id=auth.uid();
 if not found then raise exception 'Trusted binding denied'; end if;
end $$;
reset role;
