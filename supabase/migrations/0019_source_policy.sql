-- Quem pode mexer nas conexões entre tabelas (fontes conectadas) de cada banco.
-- A regra fica em pages.row_properties.__sourcePolicy do banco: {"mode": "admins" | "people" | "editors", "people": [ids]}.
-- Sem regra vale "admins": só o dono e os administradores do time conectam, trocam, revisam e desconectam.
-- Só acrescenta uma trava: quem já podia editar o banco continua podendo mudar todo o resto.

create or replace function public.can_manage_sources(p_props jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
    or public.is_team_manager()
    or coalesce(p_props->'__sourcePolicy'->>'mode', 'admins') = 'editors'
    or (coalesce(p_props->'__sourcePolicy'->>'mode', 'admins') = 'people'
        and coalesce(p_props->'__sourcePolicy'->'people', '[]'::jsonb) ? auth.uid()::text)
$$;

create or replace function public.guard_source_changes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Cron e servidor (sem usuário logado) seguem livres.
  if auth.uid() is null then return new; end if;
  if (new.row_properties->'__sourcePolicy') is distinct from (old.row_properties->'__sourcePolicy')
     and not public.is_team_manager() then
    raise exception 'Só o dono e os administradores mudam quem pode mexer nas conexões.' using errcode = '42501';
  end if;
  -- Vale a regra que estava antes da alteração: ninguém se libera e conecta na mesma gravação.
  if ((new.row_properties->'__sources') is distinct from (old.row_properties->'__sources')
      or (new.row_properties->'__sourceMaps') is distinct from (old.row_properties->'__sourceMaps'))
     and not public.can_manage_sources(old.row_properties) then
    raise exception 'Você não tem permissão para mexer nas conexões deste banco.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists pages_guard_sources on public.pages;
create trigger pages_guard_sources before update of row_properties on public.pages
for each row execute function public.guard_source_changes();

revoke execute on function public.can_manage_sources(jsonb) from public, anon;
grant execute on function public.can_manage_sources(jsonb) to authenticated;
