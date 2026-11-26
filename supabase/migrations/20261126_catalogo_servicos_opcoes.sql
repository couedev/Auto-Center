-- AUTO CT: subservicos, precificacao por servico e snapshots de orcamento.
-- Aplicar uma vez em projetos que ja executaram o schema.sql anterior.
-- O arquivo e transacional e pode ser aplicado pelo SQL Editor do Supabase.

begin;

alter table public.catalogo
  add column if not exists servico_pai_id uuid,
  add column if not exists ordem integer not null default 0,
  add column if not exists modelo_precificacao text not null default 'fixo';

alter table public.catalogo alter column preco drop not null;
alter table public.catalogo drop constraint if exists catalogo_tipo_campos;
alter table public.catalogo drop constraint if exists catalogo_modelo_precificacao_campos;
alter table public.catalogo drop constraint if exists catalogo_nao_pode_ser_proprio_pai;
alter table public.catalogo
  add constraint catalogo_modelo_precificacao_campos check (
    modelo_precificacao in ('fixo', 'a_combinar', 'opcoes')
    and ordem >= 0
    and (
      (tipo = 'produto' and servico_pai_id is null and modelo_precificacao = 'fixo'
        and preco is not null and duracao_minutos is null)
      or (tipo = 'servico' and (
        (modelo_precificacao = 'fixo' and preco is not null and duracao_minutos between 15 and 480)
        or (modelo_precificacao = 'a_combinar' and preco is null and duracao_minutos between 15 and 480)
        or (modelo_precificacao = 'opcoes' and servico_pai_id is null and preco is null and duracao_minutos is null)
      ))
    )
  ),
  add constraint catalogo_nao_pode_ser_proprio_pai check (
    servico_pai_id is null or servico_pai_id <> id
  );

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'catalogo_servico_pai_id_fkey'
      and conrelid = 'public.catalogo'::regclass
  ) then
    alter table public.catalogo
      add constraint catalogo_servico_pai_id_fkey
      foreign key (servico_pai_id) references public.catalogo(id) on delete cascade;
  end if;
end
$$;

alter table public.pedidos alter column valor_total drop not null;
alter table public.pedidos
  add column if not exists valor_a_combinar boolean not null default false;
alter table public.pedidos drop constraint if exists pedidos_valor_conhecido;
alter table public.pedidos drop constraint if exists pedidos_valor_indefinido_nao_pago;
alter table public.pedidos
  add constraint pedidos_valor_conhecido check (
    (valor_a_combinar and valor_total is null)
    or (not valor_a_combinar and valor_total is not null)
  ),
  add constraint pedidos_valor_indefinido_nao_pago check (
    status_pagamento <> 'pago' or not valor_a_combinar
  );

alter table public.pedido_itens alter column preco_unitario drop not null;
alter table public.pedido_itens
  add column if not exists nome_servico_pai text,
  add column if not exists preco_a_combinar boolean not null default false;
alter table public.pedido_itens drop constraint if exists pedido_itens_preco_conhecido;
alter table public.pedido_itens
  add constraint pedido_itens_preco_conhecido check (
    (preco_a_combinar and preco_unitario is null)
    or (not preco_a_combinar and preco_unitario is not null)
  );

create index if not exists idx_catalogo_servico_pai_ativo
  on public.catalogo(servico_pai_id, ativo, ordem, nome)
  where tipo = 'servico' and servico_pai_id is not null;

create or replace function private.validar_hierarquia_catalogo()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_parent_tipo text;
  v_parent_modelo text;
  v_parent_id uuid;
begin
  if new.servico_pai_id is not null then
    select tipo, modelo_precificacao, servico_pai_id
      into v_parent_tipo, v_parent_modelo, v_parent_id
      from public.catalogo
     where id = new.servico_pai_id
     for update;
    if not found or v_parent_tipo <> 'servico' or v_parent_modelo <> 'opcoes' or v_parent_id is not null then
      raise exception 'O servico pai precisa ser um servico principal com opcoes';
    end if;
  end if;

  if tg_op = 'UPDATE' and exists (
    select 1 from public.catalogo filho where filho.servico_pai_id = new.id
  ) and (new.tipo <> 'servico' or new.modelo_precificacao <> 'opcoes') then
    raise exception 'Remova as opcoes antes de alterar o modelo de precificacao do servico';
  end if;

  return new;
end;
$$;

revoke all on function private.validar_hierarquia_catalogo() from public, anon, authenticated;
drop trigger if exists trg_catalogo_hierarquia on public.catalogo;
create trigger trg_catalogo_hierarquia
  before insert or update of tipo, servico_pai_id, modelo_precificacao on public.catalogo
  for each row execute function private.validar_hierarquia_catalogo();

create or replace function private.horarios_disponiveis_impl(p_servico_id uuid, p_data date)
returns table(horario text, disponivel boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cfg public.configuracoes%rowtype;
  v_duracao integer;
  v_dia jsonb;
  v_cursor timestamp;
  v_fim timestamp;
  v_ini_tz timestamptz;
  v_fim_tz timestamptz;
begin
  if p_data is null then return; end if;
  select * into v_cfg from public.configuracoes where id = 1;
  select duracao_minutos into v_duracao from public.catalogo
    where id = p_servico_id and tipo = 'servico' and ativo
      and modelo_precificacao <> 'opcoes';
  if v_duracao is null then return; end if;
  if p_data < (now() at time zone v_cfg.fuso_horario)::date or
     p_data > (now() at time zone v_cfg.fuso_horario)::date + 90 then
    return;
  end if;
  v_dia := v_cfg.horarios_funcionamento -> extract(isodow from p_data)::integer::text;
  if v_dia is null or jsonb_typeof(v_dia) <> 'object' then return; end if;
  v_cursor := p_data + (v_dia ->> 'abre')::time;
  v_fim := p_data + (v_dia ->> 'fecha')::time;
  while v_cursor + make_interval(mins => v_duracao) <= v_fim loop
    v_ini_tz := v_cursor at time zone v_cfg.fuso_horario;
    v_fim_tz := (v_cursor + make_interval(mins => v_duracao)) at time zone v_cfg.fuso_horario;
    horario := to_char(v_cursor, 'HH24:MI');
    disponivel := v_ini_tz > now() and not exists (
      select 1 from public.agendamentos a
      where a.status in ('pendente','em_andamento')
        and tstzrange(a.data_inicio, a.data_fim, '[)') && tstzrange(v_ini_tz, v_fim_tz, '[)')
    );
    return next;
    v_cursor := v_cursor + interval '30 minutes';
  end loop;
end;
$$;

create or replace function private.criar_agendamento_impl(
  p_servico_id uuid, p_nome text, p_telefone text, p_email text,
  p_veiculo text, p_placa text, p_inicio timestamptz, p_canal text, p_cliente_id uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_serv public.catalogo%rowtype;
  v_cfg public.configuracoes%rowtype;
  v_fim timestamptz;
  v_inicio_local timestamp;
  v_fim_local timestamp;
  v_dia jsonb;
  v_telefone text;
  v_token text;
  v_id uuid;
  v_ag_id uuid;
  v_cliente_id uuid;
begin
  if length(btrim(coalesce(p_nome,''))) not between 2 and 120 or
     length(btrim(coalesce(p_veiculo,''))) not between 2 and 100 then
    raise exception 'Informe nome e veiculo validos';
  end if;
  v_telefone := regexp_replace(coalesce(p_telefone,''), '[^0-9]', '', 'g');
  if length(v_telefone) not between 10 and 13 then
    raise exception 'Telefone invalido';
  end if;
  if p_email is not null and btrim(p_email) <> '' and (
    length(p_email) > 254 or p_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Email invalido';
  end if;
  if p_inicio is null or p_canal not in ('app','whatsapp') then
    raise exception 'Data ou canal invalido';
  end if;

  select * into v_cfg from public.configuracoes where id = 1;
  select * into v_serv from public.catalogo
   where id = p_servico_id and ativo and tipo = 'servico'
     and modelo_precificacao <> 'opcoes';
  if not found then raise exception 'Servico indisponivel'; end if;
  v_fim := p_inicio + make_interval(mins => v_serv.duracao_minutos);
  v_inicio_local := p_inicio at time zone v_cfg.fuso_horario;
  v_fim_local := v_fim at time zone v_cfg.fuso_horario;
  if p_inicio <= now() or
     v_inicio_local::date > (now() at time zone v_cfg.fuso_horario)::date + 90 then
    raise exception 'Data fora do periodo permitido';
  end if;
  v_dia := v_cfg.horarios_funcionamento -> extract(isodow from v_inicio_local)::integer::text;
  if v_dia is null or jsonb_typeof(v_dia) <> 'object' or
     v_inicio_local::date <> v_fim_local::date or
     v_inicio_local::time < (v_dia ->> 'abre')::time or
     v_fim_local::time > (v_dia ->> 'fecha')::time or
     extract(minute from v_inicio_local)::integer % 30 <> 0 or
     extract(second from v_inicio_local) <> 0 then
    raise exception 'Horario indisponivel ou fora do funcionamento';
  end if;
  if exists (
    select 1 from public.agendamentos a
    where a.status in ('pendente','em_andamento')
      and tstzrange(a.data_inicio, a.data_fim, '[)') && tstzrange(p_inicio, v_fim, '[)')
  ) then
    raise exception 'Horario ja reservado';
  end if;

  v_cliente_id := p_cliente_id;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.pedidos (
    cliente_id, nome_contato, telefone_contato, email_contato,
    valor_total, valor_a_combinar, canal_checkout, token_vinculacao_hash, token_expira_em
  ) values (
    v_cliente_id, btrim(p_nome), v_telefone, nullif(lower(btrim(p_email)), ''),
    case when v_serv.modelo_precificacao = 'a_combinar' then null else v_serv.preco end,
    v_serv.modelo_precificacao = 'a_combinar', p_canal,
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + interval '90 days'
  ) returning id into v_id;

  insert into public.pedido_itens(
    pedido_id, item_id, nome_item, nome_servico_pai, quantidade, preco_unitario, preco_a_combinar
  ) values (
    v_id, v_serv.id, v_serv.nome,
    (select pai.nome from public.catalogo pai where pai.id = v_serv.servico_pai_id),
    1,
    case when v_serv.modelo_precificacao = 'a_combinar' then null else v_serv.preco end,
    v_serv.modelo_precificacao = 'a_combinar'
  );

  insert into public.agendamentos(pedido_id, data_inicio, data_fim, veiculo, placa)
  values (v_id, p_inicio, v_fim, btrim(p_veiculo), nullif(upper(btrim(p_placa)), ''))
  returning id into v_ag_id;

  return jsonb_build_object(
    'pedido_id', v_id, 'agendamento_id', v_ag_id,
    'token_vinculacao', case when v_cliente_id is null then v_token else null end,
    'valor_total', case when v_serv.modelo_precificacao = 'a_combinar' then null else v_serv.preco end,
    'valor_a_combinar', v_serv.modelo_precificacao = 'a_combinar', 'status', 'pendente',
    'whatsapp_ativo', v_cfg.whatsapp_ativo and nullif(v_cfg.whatsapp_numero, '') is not null,
    'whatsapp_numero', case when v_cfg.whatsapp_ativo then v_cfg.whatsapp_numero else null end
  );
exception when exclusion_violation then
  raise exception 'Este horario acabou de ser reservado; selecione outro';
end;
$$;

commit;
