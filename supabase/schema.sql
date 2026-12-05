-- =====================================================================
--  CEBOLLA FRITA · The Annual Girls Forecast 2026/27
--  Esquema completo de Supabase (tablas, seguridad RLS y funciones RPC).
--
--  Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este archivo
--  → Run. Se puede volver a ejecutar sin perder datos (es idempotente).
--
--  Principios:
--   * Ningún cliente toca las tablas directamente (RLS sin políticas).
--   * Todo pasa por funciones SECURITY DEFINER que comprueban permisos,
--     estado de la ronda y duplicados en el servidor.
--   * El único SELECT directo permitido es event_state (para Realtime), y
--     solo para quien está dentro del evento o es anfitriona.
--   * Las respuestas del quiz y el contenido privado nunca salen hacia los
--     móviles antes de que la anfitriona lo revele.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id                text primary key,              -- 'live' o 'test'
  name              text not null,
  invite_code       text not null,                 -- código de invitación (solo anfitriona)
  capsule_unlock_at timestamptz not null default '2027-12-01 00:00:00+01',
  created_at        timestamptz not null default now()
);

create table if not exists public.hosts (
  user_id    uuid primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  event_id text not null references public.events(id) on delete cascade,
  id       text not null,
  name     text not null,
  ord      int  not null,
  active   boolean not null default true,  -- juega activamente (cuenta para el progreso)
  remote   boolean not null default false, -- participa a distancia
  primary key (event_id, id)
);

-- Un dispositivo (usuario anónimo) ↔ una participante, por evento.
create table if not exists public.sessions (
  event_id       text not null references public.events(id) on delete cascade,
  participant_id text not null,
  user_id        uuid not null,
  created_at     timestamptz not null default now(),
  last_seen      timestamptz not null default now(),
  primary key (event_id, participant_id),
  unique (event_id, user_id),
  foreign key (event_id, participant_id) references public.participants(event_id, id) on delete cascade
);

create table if not exists public.event_state (
  event_id   text primary key references public.events(id) on delete cascade,
  state      jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Contenido editable: awards, forecast, quiz (incluye respuestas), wrapped,
-- capsule, notes.
create table if not exists public.content (
  event_id   text not null references public.events(id) on delete cascade,
  key        text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (event_id, key)
);

create table if not exists public.votes (
  event_id   text not null references public.events(id) on delete cascade,
  round      text not null check (round in ('awards','forecast')),
  item_id    text not null,
  voter      text not null,
  choice     text,                -- null = abstención
  created_at timestamptz not null default now(),
  primary key (event_id, round, item_id, voter)
);

create table if not exists public.submissions (
  event_id       text not null references public.events(id) on delete cascade,
  activity       text not null check (activity in ('awards','forecast','capsule')),
  participant_id text not null,
  submitted_at   timestamptz not null default now(),
  primary key (event_id, activity, participant_id)
);

create table if not exists public.quiz_answers (
  event_id       text not null references public.events(id) on delete cascade,
  question_id    text not null,
  participant_id text not null,
  choice         int  not null,
  answered_at    timestamptz not null default now(),
  primary key (event_id, question_id, participant_id)
);

-- Cápsulas cifradas en el propio móvil (AES-GCM). El servidor solo guarda
-- texto cifrado: ni la anfitriona ni el panel de Supabase pueden leerlas.
create table if not exists public.capsules (
  event_id       text not null references public.events(id) on delete cascade,
  participant_id text not null,
  lookup_hash    text not null unique,
  ciphertext     text not null,
  iv             text not null,
  salt           text not null,
  created_at     timestamptz not null default now(),
  primary key (event_id, participant_id)
);

-- Copias de resultados (para exportar y recuperar).
create table if not exists public.result_snapshots (
  id         bigint generated always as identity primary key,
  event_id   text not null references public.events(id) on delete cascade,
  kind       text not null,
  data       jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Seguridad: RLS en todo, nada accesible directamente salvo event_state.
-- ---------------------------------------------------------------------
alter table public.events           enable row level security;
alter table public.hosts            enable row level security;
alter table public.participants     enable row level security;
alter table public.sessions         enable row level security;
alter table public.event_state      enable row level security;
alter table public.content          enable row level security;
alter table public.votes            enable row level security;
alter table public.submissions      enable row level security;
alter table public.quiz_answers     enable row level security;
alter table public.capsules         enable row level security;
alter table public.result_snapshots enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.event_state to authenticated;

-- ---------------------------------------------------------------------
-- Funciones auxiliares
-- ---------------------------------------------------------------------
create or replace function public.is_host() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hosts where user_id = auth.uid());
$$;

create or replace function public.my_pid(p_event text) returns text
language sql stable security definer set search_path = public as $$
  select participant_id from public.sessions
   where event_id = p_event and user_id = auth.uid();
$$;

drop policy if exists event_state_read on public.event_state;
create policy event_state_read on public.event_state for select to authenticated
  using (public.is_host() or public.my_pid(event_id) is not null);

create or replace function public._require_host() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_host() then
    raise exception 'Solo la anfitriona puede hacer esto' using errcode = '42501';
  end if;
end $$;

create or replace function public._require_pid(p_event text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  v := public.my_pid(p_event);
  if v is null then
    raise exception 'NO_SESSION' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function public._state(p_event text) returns jsonb
language sql stable security definer set search_path = public as $$
  select state from public.event_state where event_id = p_event;
$$;

create or replace function public._content(p_event text, p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select data from public.content where event_id = p_event and key = p_key;
$$;

create or replace function public._default_state() returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'activity', 'lobby',
    'paused', false,
    'order', jsonb_build_array('awards','forecast','quiz','wrapped','capsule','finale'),
    'rounds', jsonb_build_object('awards','pending','forecast','pending','quiz','pending',
                                 'wrapped','pending','capsule','pending','finale','pending'),
    'screen', jsonb_build_object('type','welcome'),
    'quiz', jsonb_build_object('idx', null, 'qid', null, 'phase', 'idle', 'timer', null),
    'wrapped', jsonb_build_object('slide', 0),
    'show_ranking', false
  );
$$;

-- Escribe el estado y sube la versión (dispara Realtime).
create or replace function public._write_state(p_event text, p_state jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ver bigint;
begin
  update public.event_state
     set state = p_state, version = version + 1, updated_at = now()
   where event_id = p_event
  returning version into v_ver;
  return p_state || jsonb_build_object('_v', v_ver);
end $$;

-- Recuento de votos de una ronda (awards / forecast). Empates incluidos.
create or replace function public._tally(p_event text, p_round text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_items jsonb := coalesce(public._content(p_event, p_round), '[]'::jsonb);
  v_out jsonb := '[]'::jsonb;
  it jsonb; v_counts jsonb; v_max int; v_winners jsonb; v_abst int; v_total int;
begin
  for it in select * from jsonb_array_elements(v_items) loop
    select coalesce(jsonb_object_agg(choice, n), '{}'::jsonb), coalesce(max(n), 0)
      into v_counts, v_max
      from (select choice, count(*)::int n from public.votes
             where event_id = p_event and round = p_round and item_id = it->>'id' and choice is not null
             group by choice) s;
    select coalesce(jsonb_agg(choice order by choice), '[]'::jsonb) into v_winners
      from (select choice, count(*)::int n from public.votes
             where event_id = p_event and round = p_round and item_id = it->>'id' and choice is not null
             group by choice) s
     where v_max > 0 and n = v_max;
    select count(*) filter (where choice is null), count(*) into v_abst, v_total
      from public.votes where event_id = p_event and round = p_round and item_id = it->>'id';
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', it->>'id', 'title', it->>'title', 'description', it->>'description',
      'counts', v_counts, 'max', v_max, 'winners', v_winners,
      'tie', jsonb_array_length(v_winners) > 1,
      'abstentions', v_abst, 'total', v_total));
  end loop;
  return v_out;
end $$;

-- Puntuaciones del quiz: 1 punto por acierto, sin bonus de velocidad.
-- Ranking "de competición": empatadas comparten puesto (1, 1, 3...).
create or replace function public._quiz_scores(p_event text) returns jsonb
language sql stable security definer set search_path = public as $$
  with keyq as (
    select q->>'id' qid, (q->>'answer')::int ans
      from jsonb_array_elements(coalesce(public._content(p_event,'quiz'),'[]'::jsonb)) q
     where q ? 'answer' and q->>'answer' ~ '^\d+$'
  ),
  people as (
    select p.id, p.name, p.ord from public.participants p
     where p.event_id = p_event
       and (p.active or exists (select 1 from public.quiz_answers a where a.event_id = p_event and a.participant_id = p.id))
  ),
  sc as (
    select pe.id, pe.name, pe.ord,
           count(a.*) filter (where a.choice = k.ans)::int score,
           count(a.*)::int answered
      from people pe
      left join public.quiz_answers a on a.event_id = p_event and a.participant_id = pe.id
      left join keyq k on k.qid = a.question_id
     group by pe.id, pe.name, pe.ord
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'name', name, 'score', score, 'answered', answered,
           'rank', rnk) order by rnk, ord), '[]'::jsonb)
    from (select *, rank() over (order by score desc) rnk from sc) r;
$$;

-- ---------------------------------------------------------------------
-- Contenido por defecto (NO incluye nada privado: el quiz y las
-- estadísticas de WhatsApp se cargan aparte, desde el panel o con el
-- archivo privado que no está en GitHub).
-- ---------------------------------------------------------------------
create or replace function public._seed_event(p_event text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.events(id, name, invite_code)
  values (p_event, p_name, upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)))
  on conflict (id) do nothing;

  insert into public.participants(event_id, id, name, ord, active, remote) values
    (p_event,'andrea','Andrea',1,true,false),
    (p_event,'cristina','Cristina',2,true,false),
    (p_event,'fatima','Fátima',3,true,false),
    (p_event,'laura','Laura',4,true,false),
    (p_event,'nerea','Nerea',5,true,false),
    (p_event,'elia','Elia',6,false,true),
    (p_event,'anita','Anita',7,false,true)
  on conflict do nothing;

  insert into public.event_state(event_id, state) values (p_event, public._default_state())
  on conflict do nothing;

  insert into public.content(event_id, key, data) values
  (p_event, 'awards', $j$[
    {"id":"a01","title":"The Plot Twist Award","description":"La que ha dado el giro de guion más inesperado del año."},
    {"id":"a02","title":"The Delulu Award","description":"La que ha demostrado mayor capacidad para vivir en su propia realidad."},
    {"id":"a03","title":"The Ghost Employee Award","description":"La que sigue en plantilla, pero apenas ficha en el grupo."},
    {"id":"a04","title":"The Podcast Award","description":"La que confunde un audio de WhatsApp con un episodio de Spotify."},
    {"id":"a05","title":"The Financial Risk Award","description":"La que representa el mayor riesgo para la estabilidad financiera del grupo."},
    {"id":"a06","title":"The Character Development Award","description":"La que ha tenido la mejor evolución de personaje este año."},
    {"id":"a07","title":"The Emergency Contact Award","description":"La que siempre está disponible cuando hay que convocar un comité de crisis."},
    {"id":"a08","title":"The Lifetime Achievement Award","description":"La MVP del grupo. Reconocimiento a su contribución y desarrollo a lo largo de este 2026."}
  ]$j$::jsonb),
  (p_event, 'forecast', $j$[
    {"id":"f01","title":"¿Quién será la próxima en mudarse de ciudad o de país?"},
    {"id":"f02","title":"¿Quién anunciará un cambio radical en su vida?"},
    {"id":"f03","title":"¿Quién empezará un negocio completamente random?"},
    {"id":"f04","title":"¿Quién aparecerá un día con un tatuaje inesperado?"},
    {"id":"f05","title":"¿Quién nos dará la noticia más inesperada de 2027?"},
    {"id":"f06","title":"¿Quién se comprará un billete de avión sin tener absolutamente nada organizado?"},
    {"id":"f07","title":"¿Quién empezará un hobby y se comprará todo el equipamiento antes de practicarlo?"},
    {"id":"f08","title":"¿Quién acabará conociendo a algún famoso de la forma más random posible?"},
    {"id":"f09","title":"¿Quién hará algo que juró que nunca haría?"},
    {"id":"f10","title":"¿Quién desaparecerá del grupo durante tres días y volverá con una historia surrealista?"}
  ]$j$::jsonb),
  (p_event, 'quiz', '[]'::jsonb),
  (p_event, 'wrapped', '{}'::jsonb),
  (p_event, 'capsule', $j$[
    {"id":"c1","q":"¿Dónde crees que estarás dentro de un año?"},
    {"id":"c2","q":"¿Qué quieres conseguir en 2027?"},
    {"id":"c3","q":"¿Qué cosa de 2026 no quieres repetir?"},
    {"id":"c4","q":"¿Qué crees que será lo mejor de tu próximo año?"},
    {"id":"c5","q":"Una predicción para cada una de tus amigas.","per_friend":true},
    {"id":"c6","q":"Un plan que te gustaría que hiciéramos todas juntas."},
    {"id":"c7","q":"Un deseo para el grupo en 2027."},
    {"id":"c8","q":"Algo que esperas que nunca cambie entre nosotras."},
    {"id":"c9","q":"Un mensaje para tu yo de diciembre de 2027."}
  ]$j$::jsonb),
  (p_event, 'notes', $j${
    "lobby":"Da la bienvenida. Pide que todas abran el enlace (o escaneen el QR) y elijan su nombre. Comprueba en «Participantes» quién está dentro.",
    "awards":"8 categorías, voto anónimo. Se puede votar a una misma, repetir nombre y abstenerse. Abre la votación, deja que voten a su ritmo y cierra cuando estén todas. Los resultados pueden esperar a la Grand Finale.",
    "forecast":"10 predicciones para 2027. Mismo sistema que los Awards. Al cerrar puedes enseñar cada predicción con su reparto de votos.",
    "quiz":"10 preguntas, 1 punto por acierto, sin bonus por velocidad. Lee cada pregunta en voz alta, activa el temporizador si quieres y pulsa «Revelar respuesta» cuando hayan contestado.",
    "wrapped":"Sin móviles. Ve pasando las diapositivas con calma: cada dato tiene su momento. Datos del grupo principal, 1 de enero – 5 de diciembre de 2026.",
    "capsule":"Momento tranquilo. Cada una escribe en privado; se cifra en su móvil y nadie puede leerla hasta diciembre de 2027. Recuérdales guardar su código de recuperación.",
    "finale":"Primero el ranking del quiz y el podio, después los 8 premios uno a uno (el Lifetime Achievement el último), las predicciones y el cierre."
  }$j$::jsonb)
  on conflict do nothing;
end $$;

select public._seed_event('live', 'Cebolla Frita 2026/27');
select public._seed_event('test', 'Cebolla Frita 2026/27 · PRUEBA');

-- ---------------------------------------------------------------------
-- RPC · PARTICIPANTES
-- ---------------------------------------------------------------------

-- Nombres para la pantalla de entrada (requiere el código de invitación).
create or replace function public.event_lobby(p_event text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ok boolean;
begin
  select (invite_code = upper(trim(p_code))) into v_ok from public.events where id = p_event;
  if not coalesce(v_ok, false) then
    raise exception 'BAD_INVITE' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'participants', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                       'taken', exists(select 1 from public.sessions s where s.event_id = p.event_id and s.participant_id = p.id and s.user_id <> auth.uid()),
                       'mine',  exists(select 1 from public.sessions s where s.event_id = p.event_id and s.participant_id = p.id and s.user_id = auth.uid()))
                       order by p.ord)
                     from public.participants p where p.event_id = p_event));
end $$;

create or replace function public._has_responses(p_event text, p_pid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.submissions where event_id = p_event and participant_id = p_pid)
      or exists (select 1 from public.quiz_answers where event_id = p_event and participant_id = p_pid)
      or exists (select 1 from public.capsules where event_id = p_event and participant_id = p_pid);
$$;

create or replace function public.join_event(p_event text, p_code text, p_pid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ok boolean; v_cur text; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'NO_AUTH' using errcode = '42501'; end if;
  select (invite_code = upper(trim(p_code))) into v_ok from public.events where id = p_event;
  if not coalesce(v_ok, false) then raise exception 'BAD_INVITE' using errcode = '42501'; end if;
  if not exists (select 1 from public.participants where event_id = p_event and id = p_pid) then
    raise exception 'Participante desconocida';
  end if;

  v_cur := public.my_pid(p_event);
  if v_cur = p_pid then
    update public.sessions set last_seen = now() where event_id = p_event and participant_id = p_pid;
    return jsonb_build_object('ok', true, 'pid', p_pid);
  end if;

  select user_id into v_owner from public.sessions where event_id = p_event and participant_id = p_pid;
  if v_owner is not null then
    raise exception 'TAKEN' using errcode = 'P0001';
  end if;

  if v_cur is not null then
    -- Cambiar de nombre solo si aún no ha respondido nada con el anterior.
    if public._has_responses(p_event, v_cur) then
      raise exception 'ALREADY_PLAYING' using errcode = 'P0001';
    end if;
    delete from public.sessions where event_id = p_event and user_id = auth.uid();
  end if;

  insert into public.sessions(event_id, participant_id, user_id) values (p_event, p_pid, auth.uid());
  return jsonb_build_object('ok', true, 'pid', p_pid);
end $$;

create or replace function public.leave_event(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_pid text := public._require_pid(p_event);
begin
  if public._has_responses(p_event, v_pid) then
    raise exception 'ALREADY_PLAYING' using errcode = 'P0001';
  end if;
  delete from public.sessions where event_id = p_event and user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

-- Todo lo que el móvil necesita para pintar la pantalla actual.
create or replace function public.player_view(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pid text := public._require_pid(p_event);
  v_state jsonb; v_ver bigint; v_content jsonb := '{}'::jsonb; v_mine jsonb := '{}'::jsonb;
  v_rounds jsonb; v_qid text; v_score int;
begin
  update public.sessions set last_seen = now() where event_id = p_event and participant_id = v_pid;
  select state, version into v_state, v_ver from public.event_state where event_id = p_event;
  v_rounds := v_state->'rounds';

  if v_rounds->>'awards' = 'open' then
    v_content := v_content || jsonb_build_object('awards', public._content(p_event,'awards'));
  end if;
  if v_rounds->>'forecast' = 'open' then
    v_content := v_content || jsonb_build_object('forecast', public._content(p_event,'forecast'));
  end if;
  if v_rounds->>'capsule' = 'open' then
    v_content := v_content || jsonb_build_object('capsule', public._content(p_event,'capsule'));
  end if;

  v_qid := v_state->'quiz'->>'qid';
  if v_qid is not null then
    v_mine := v_mine || jsonb_build_object('quiz_answer',
      (select choice from public.quiz_answers where event_id = p_event and question_id = v_qid and participant_id = v_pid));
  end if;
  -- Puntos propios: solo cuentan preguntas ya reveladas.
  select count(*)::int into v_score
    from public.quiz_answers a
    join jsonb_array_elements(coalesce(public._content(p_event,'quiz'),'[]'::jsonb)) q on q->>'id' = a.question_id
   where a.event_id = p_event and a.participant_id = v_pid
     and (case when q->>'answer' ~ '^\d+$' then (q->>'answer')::int end) = a.choice
     and coalesce(v_state->'quiz'->'revealed', '[]'::jsonb) ? a.question_id;

  v_mine := v_mine || jsonb_build_object(
    'submitted', (select coalesce(jsonb_agg(activity), '[]'::jsonb) from public.submissions
                   where event_id = p_event and participant_id = v_pid),
    'quiz_score', v_score);

  return jsonb_build_object(
    'me', (select jsonb_build_object('id', id, 'name', name) from public.participants where event_id = p_event and id = v_pid),
    'participants', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by ord)
                       from public.participants where event_id = p_event),
    'state', v_state, 'version', v_ver, 'now', now(),
    'content', v_content, 'mine', v_mine);
end $$;

create or replace function public.submit_votes(p_event text, p_round text, p_votes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pid text := public._require_pid(p_event);
  v_state jsonb := public._state(p_event);
  v_items jsonb := public._content(p_event, p_round);
  it jsonb; v_choice text;
begin
  if p_round not in ('awards','forecast') then raise exception 'Ronda no válida'; end if;
  if v_state->'rounds'->>p_round <> 'open' then
    raise exception 'ROUND_CLOSED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.submissions where event_id = p_event and activity = p_round and participant_id = v_pid) then
    raise exception 'ALREADY_SUBMITTED' using errcode = 'P0001';
  end if;
  for it in select * from jsonb_array_elements(v_items) loop
    if not (p_votes ? (it->>'id')) then
      raise exception 'Falta votar: %', it->>'title';
    end if;
    v_choice := p_votes->>(it->>'id');   -- null = abstención
    if v_choice is not null and not exists (select 1 from public.participants where event_id = p_event and id = v_choice) then
      raise exception 'Voto no válido';
    end if;
    insert into public.votes(event_id, round, item_id, voter, choice)
    values (p_event, p_round, it->>'id', v_pid, v_choice);
  end loop;
  insert into public.submissions(event_id, activity, participant_id) values (p_event, p_round, v_pid);
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_quiz_answer(p_event text, p_qid text, p_choice int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pid text := public._require_pid(p_event);
  v_state jsonb := public._state(p_event);
  v_quiz jsonb := v_state->'quiz';
  v_n int;
begin
  if v_state->>'activity' <> 'quiz' or v_quiz->>'qid' is distinct from p_qid or v_quiz->>'phase' <> 'open' then
    raise exception 'QUESTION_CLOSED' using errcode = 'P0001';
  end if;
  if coalesce((v_state->>'paused')::boolean, false) then
    raise exception 'PAUSED' using errcode = 'P0001';
  end if;
  if v_quiz->'timer' is not null and jsonb_typeof(v_quiz->'timer') = 'object'
     and coalesce((v_quiz->'timer'->>'running')::boolean, false)
     and now() > (v_quiz->'timer'->>'ends_at')::timestamptz + interval '2 seconds' then
    raise exception 'TIME_UP' using errcode = 'P0001';
  end if;
  select jsonb_array_length(q->'options') into v_n
    from jsonb_array_elements(public._content(p_event,'quiz')) q where q->>'id' = p_qid;
  if v_n is null or p_choice < 0 or p_choice >= v_n then raise exception 'Opción no válida'; end if;
  insert into public.quiz_answers(event_id, question_id, participant_id, choice)
  values (p_event, p_qid, v_pid, p_choice);
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
exception when unique_violation then
  raise exception 'ALREADY_ANSWERED' using errcode = 'P0001';
end $$;

create or replace function public.submit_capsule(p_event text, p_lookup text, p_cipher text, p_iv text, p_salt text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_pid text := public._require_pid(p_event);
begin
  if public._state(p_event)->'rounds'->>'capsule' <> 'open' then
    raise exception 'ROUND_CLOSED' using errcode = 'P0001';
  end if;
  if length(p_cipher) > 400000 then raise exception 'Cápsula demasiado grande'; end if;
  if exists (select 1 from public.capsules where event_id = p_event and participant_id = v_pid) then
    raise exception 'ALREADY_SUBMITTED' using errcode = 'P0001';
  end if;
  insert into public.capsules(event_id, participant_id, lookup_hash, ciphertext, iv, salt)
  values (p_event, v_pid, p_lookup, p_cipher, p_iv, p_salt);
  insert into public.submissions(event_id, activity, participant_id) values (p_event, 'capsule', v_pid)
  on conflict do nothing;
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

-- Apertura de la cápsula (diciembre de 2027) con el código de recuperación.
-- Funciona sin sesión de participante: basta con el código.
create or replace function public.open_capsule(p_lookup text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select c.*, e.capsule_unlock_at, p.name into r
    from public.capsules c
    join public.events e on e.id = c.event_id
    join public.participants p on p.event_id = c.event_id and p.id = c.participant_id
   where c.lookup_hash = p_lookup;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if now() < r.capsule_unlock_at then
    return jsonb_build_object('locked', true, 'unlock_at', r.capsule_unlock_at, 'name', r.name);
  end if;
  return jsonb_build_object('locked', false, 'name', r.name, 'ciphertext', r.ciphertext,
                            'iv', r.iv, 'salt', r.salt, 'created_at', r.created_at);
end $$;

-- ---------------------------------------------------------------------
-- RPC · ANFITRIONA
-- ---------------------------------------------------------------------
create or replace function public.host_whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('host', public.is_host());
$$;

create or replace function public.host_overview(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state jsonb; v_ver bigint; v_qid text;
begin
  perform public._require_host();
  select state, version into v_state, v_ver from public.event_state where event_id = p_event;
  v_qid := v_state->'quiz'->>'qid';
  return jsonb_build_object(
    'state', v_state, 'version', v_ver, 'now', now(),
    'event', (select jsonb_build_object('id', id, 'name', name, 'invite_code', invite_code, 'capsule_unlock_at', capsule_unlock_at)
                from public.events where id = p_event),
    'participants', (select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'active', p.active, 'remote', p.remote,
        'joined', s.user_id is not null, 'last_seen', s.last_seen,
        'online', s.last_seen > now() - interval '45 seconds',
        'submitted', (select coalesce(jsonb_agg(activity), '[]'::jsonb) from public.submissions x
                       where x.event_id = p_event and x.participant_id = p.id),
        'quiz_answered', v_qid is not null and exists (select 1 from public.quiz_answers a
                       where a.event_id = p_event and a.question_id = v_qid and a.participant_id = p.id)
      ) order by p.ord)
      from public.participants p
      left join public.sessions s on s.event_id = p.event_id and s.participant_id = p.id
     where p.event_id = p_event),
    -- Contenido sin el quiz (para no ver respuestas mientras juegas).
    'content', (select jsonb_object_agg(key, data) from public.content where event_id = p_event and key <> 'quiz'),
    'quiz_meta', (select jsonb_build_object(
        'total', count(*),
        'ready', count(*) filter (where coalesce(q->>'status','') = 'verificada' and q->>'answer' ~ '^\d+$'),
        'list', coalesce(jsonb_agg(jsonb_build_object('id', q->>'id', 'type', q->>'type',
                  'status', coalesce(q->>'status','pendiente'))), '[]'::jsonb))
      from jsonb_array_elements(coalesce(public._content(p_event,'quiz'),'[]'::jsonb)) q)
  );
end $$;

-- Mezcla superficial de claves en el estado (la anfitriona manda).
create or replace function public.host_set_state(p_event text, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  if p_patch ? 'quiz' and (p_patch->'quiz' ? 'answer') then raise exception 'No permitido'; end if;
  return public._write_state(p_event, public._state(p_event) || p_patch);
end $$;

create or replace function public.host_results(p_event text, p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status text; v_res jsonb;
begin
  perform public._require_host();
  v_status := public._state(p_event)->'rounds'->>p_round;
  if v_status not in ('closed','revealed') then
    raise exception 'Cierra la votación antes de ver resultados' using errcode = 'P0001';
  end if;
  v_res := public._tally(p_event, p_round);
  insert into public.result_snapshots(event_id, kind, data) values (p_event, p_round, v_res);
  return v_res;
end $$;

-- Publica una pregunta del quiz (sin la respuesta) en el estado.
create or replace function public.host_quiz_open(p_event text, p_idx int, p_timer int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_quiz jsonb; v_q jsonb; v_state jsonb; v_playable jsonb;
begin
  perform public._require_host();
  v_state := public._state(p_event);
  select coalesce(jsonb_agg(q order by ord), '[]'::jsonb) into v_playable
    from jsonb_array_elements(coalesce(public._content(p_event,'quiz'),'[]'::jsonb)) with ordinality as t(q, ord)
   where coalesce(q->>'status','') = 'verificada' and q->>'answer' ~ '^\d+$';
  if p_idx < 0 or p_idx >= jsonb_array_length(v_playable) then raise exception 'Pregunta fuera de rango'; end if;
  v_q := v_playable->p_idx;
  v_quiz := jsonb_build_object(
    'idx', p_idx, 'qid', v_q->>'id', 'total', jsonb_array_length(v_playable), 'phase', 'open',
    'timer', case when p_timer is null then null else
       jsonb_build_object('duration', p_timer, 'running', true, 'ends_at', now() + make_interval(secs => p_timer), 'remaining', p_timer) end,
    'question', jsonb_build_object('id', v_q->>'id', 'type', v_q->>'type', 'prompt', v_q->>'prompt', 'options', v_q->'options'),
    'reveal', null,
    'revealed', coalesce(v_state->'quiz'->'revealed', '[]'::jsonb));
  return public._write_state(p_event, v_state || jsonb_build_object(
    'activity', 'quiz', 'quiz', v_quiz, 'screen', jsonb_build_object('type','quiz_question')));
end $$;

-- Temporizador: start / pause / resume / add / clear
create or replace function public.host_quiz_timer(p_event text, p_action text, p_secs int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state jsonb; v_t jsonb; v_rem numeric;
begin
  perform public._require_host();
  v_state := public._state(p_event);
  v_t := v_state->'quiz'->'timer';
  if p_action = 'start' then
    v_t := jsonb_build_object('duration', p_secs, 'running', true, 'ends_at', now() + make_interval(secs => p_secs), 'remaining', p_secs);
  elsif p_action = 'clear' then
    v_t := null;
  elsif v_t is null or jsonb_typeof(v_t) <> 'object' then
    raise exception 'No hay temporizador';
  elsif p_action = 'pause' and (v_t->>'running')::boolean then
    v_rem := greatest(0, extract(epoch from ((v_t->>'ends_at')::timestamptz - now())));
    v_t := v_t || jsonb_build_object('running', false, 'remaining', round(v_rem, 1));
  elsif p_action = 'resume' and not (v_t->>'running')::boolean then
    v_t := v_t || jsonb_build_object('running', true, 'ends_at', now() + make_interval(secs => (v_t->>'remaining')::numeric::float8));
  elsif p_action = 'add' then
    if (v_t->>'running')::boolean then
      v_t := v_t || jsonb_build_object('ends_at', greatest((v_t->>'ends_at')::timestamptz, now()) + make_interval(secs => p_secs),
                                       'duration', (v_t->>'duration')::int + p_secs);
    else
      v_t := v_t || jsonb_build_object('remaining', (v_t->>'remaining')::numeric + p_secs,
                                       'duration', (v_t->>'duration')::int + p_secs);
    end if;
  end if;
  return public._write_state(p_event, jsonb_set(v_state, '{quiz,timer}', coalesce(v_t, 'null'::jsonb)));
end $$;

create or replace function public.host_quiz_reveal(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state jsonb; v_qid text; v_q jsonb; v_ans int; v_dist jsonb; v_total int; v_ok int; v_active int;
begin
  perform public._require_host();
  v_state := public._state(p_event);
  v_qid := v_state->'quiz'->>'qid';
  if v_qid is null then raise exception 'No hay pregunta activa'; end if;
  select q into v_q from jsonb_array_elements(public._content(p_event,'quiz')) q where q->>'id' = v_qid;
  v_ans := (v_q->>'answer')::int;
  select coalesce(jsonb_agg(coalesce(n, 0) order by i), '[]'::jsonb) into v_dist
    from generate_series(0, jsonb_array_length(v_q->'options') - 1) i
    left join (select choice, count(*)::int n from public.quiz_answers
                where event_id = p_event and question_id = v_qid group by choice) c on c.choice = i;
  select count(*), count(*) filter (where choice = v_ans) into v_total, v_ok
    from public.quiz_answers where event_id = p_event and question_id = v_qid;
  select count(*) into v_active from public.participants where event_id = p_event and active;
  v_state := jsonb_set(v_state, '{quiz,phase}', '"revealed"');
  v_state := jsonb_set(v_state, '{quiz,timer}', 'null');
  v_state := jsonb_set(v_state, '{quiz,reveal}', jsonb_build_object(
    'answer', v_ans, 'answer_text', v_q->'options'->>v_ans,
    'context', v_q->>'context', 'date', v_q->>'date',
    'distribution', v_dist, 'answered', v_total, 'correct', v_ok, 'active', v_active));
  if not coalesce(v_state->'quiz'->'revealed', '[]'::jsonb) ? v_qid then
    v_state := jsonb_set(v_state, '{quiz,revealed}', coalesce(v_state->'quiz'->'revealed', '[]'::jsonb) || to_jsonb(v_qid));
  end if;
  v_state := v_state || jsonb_build_object('screen', jsonb_build_object('type','quiz_reveal'));
  return public._write_state(p_event, v_state);
end $$;

create or replace function public.host_quiz_scores(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform public._require_host();
  v := public._quiz_scores(p_event);
  insert into public.result_snapshots(event_id, kind, data) values (p_event, 'quiz', v);
  return v;
end $$;

create or replace function public.host_get_content(p_event text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  return public._content(p_event, p_key);
end $$;

create or replace function public.host_set_content(p_event text, p_key text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state jsonb;
begin
  perform public._require_host();
  if p_key not in ('awards','forecast','quiz','wrapped','capsule','notes') then
    raise exception 'Clave de contenido no válida';
  end if;
  v_state := public._state(p_event);
  if p_key in ('awards','forecast') and v_state->'rounds'->>p_key <> 'pending'
     and exists (select 1 from public.votes where event_id = p_event and round = p_key) then
    raise exception 'Ya hay votos en esta ronda: no se puede cambiar su contenido (reinicia la ronda primero)';
  end if;
  insert into public.content(event_id, key, data) values (p_event, p_key, p_data)
  on conflict (event_id, key) do update set data = excluded.data, updated_at = now();
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.host_participant(p_event text, p_pid text, p_active boolean, p_remote boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  update public.participants set active = p_active, remote = p_remote where event_id = p_event and id = p_pid;
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

-- Libera el dispositivo de una participante (cambio de móvil). Sus
-- respuestas se quedan: están ligadas a la participante, no al móvil.
create or replace function public.host_release_session(p_event text, p_pid text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  delete from public.sessions where event_id = p_event and participant_id = p_pid;
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

-- Borra la respuesta de una participante para que pueda repetirla.
create or replace function public.host_clear_response(p_event text, p_activity text, p_pid text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  if p_activity in ('awards','forecast') then
    delete from public.votes where event_id = p_event and round = p_activity and voter = p_pid;
  elsif p_activity = 'capsule' then
    delete from public.capsules where event_id = p_event and participant_id = p_pid;
  elsif p_activity = 'quiz_current' then
    delete from public.quiz_answers where event_id = p_event and participant_id = p_pid
       and question_id = public._state(p_event)->'quiz'->>'qid';
  else
    raise exception 'Actividad no válida';
  end if;
  delete from public.submissions where event_id = p_event and activity = p_activity and participant_id = p_pid;
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true);
end $$;

-- Reinicia UNA ronda (borra sus respuestas) — con confirmación.
create or replace function public.host_reset_round(p_event text, p_round text, p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state jsonb;
begin
  perform public._require_host();
  if p_confirm <> 'REINICIAR' then raise exception 'Confirmación incorrecta'; end if;
  v_state := public._state(p_event);
  if p_round in ('awards','forecast') then
    delete from public.votes where event_id = p_event and round = p_round;
    delete from public.submissions where event_id = p_event and activity = p_round;
  elsif p_round = 'quiz' then
    delete from public.quiz_answers where event_id = p_event;
    v_state := v_state || jsonb_build_object('quiz', public._default_state()->'quiz');
  else
    raise exception 'Ronda no reiniciable';
  end if;
  v_state := jsonb_set(v_state, array['rounds', p_round], '"pending"');
  return public._write_state(p_event, v_state);
end $$;

-- Reinicio TOTAL del evento — confirmación explícita.
create or replace function public.host_reset_event(p_event text, p_confirm text, p_include_capsules boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  if p_confirm <> 'BORRAR ' || upper(p_event) then
    raise exception 'Confirmación incorrecta: escribe BORRAR %', upper(p_event);
  end if;
  delete from public.votes where event_id = p_event;
  delete from public.submissions where event_id = p_event and (p_include_capsules or activity <> 'capsule');
  delete from public.quiz_answers where event_id = p_event;
  delete from public.sessions where event_id = p_event;
  if p_include_capsules then delete from public.capsules where event_id = p_event; end if;
  return public._write_state(p_event, public._default_state());
end $$;

create or replace function public.host_regenerate_invite(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text := upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
begin
  perform public._require_host();
  update public.events set invite_code = v where id = p_event;
  return jsonb_build_object('invite_code', v);
end $$;

-- Modo prueba: rellena respuestas aleatorias de las participantes activas
-- que aún no han respondido. SOLO en el evento de prueba.
create or replace function public.host_simulate(p_event text, p_what text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p record; it jsonb; v_ids text[]; v_state jsonb; v_qid text; v_n int; v_count int := 0;
begin
  perform public._require_host();
  if p_event <> 'test' then raise exception 'La simulación solo funciona en modo prueba'; end if;
  v_state := public._state(p_event);
  select array_agg(id) into v_ids from public.participants where event_id = p_event;
  for p in select id from public.participants where event_id = p_event and active loop
    if p_what in ('awards','forecast') then
      continue when exists (select 1 from public.submissions where event_id = p_event and activity = p_what and participant_id = p.id);
      for it in select * from jsonb_array_elements(public._content(p_event, p_what)) loop
        insert into public.votes(event_id, round, item_id, voter, choice)
        values (p_event, p_what, it->>'id', p.id,
                case when random() < 0.08 then null else v_ids[1 + floor(random() * array_length(v_ids,1))::int] end);
      end loop;
      insert into public.submissions(event_id, activity, participant_id) values (p_event, p_what, p.id);
      v_count := v_count + 1;
    elsif p_what = 'quiz' then
      v_qid := v_state->'quiz'->>'qid';
      continue when v_qid is null or v_state->'quiz'->>'phase' <> 'open';
      select jsonb_array_length(q->'options') into v_n from jsonb_array_elements(public._content(p_event,'quiz')) q where q->>'id' = v_qid;
      insert into public.quiz_answers(event_id, question_id, participant_id, choice)
      values (p_event, v_qid, p.id, floor(random() * v_n)::int) on conflict do nothing;
      v_count := v_count + 1;
    end if;
  end loop;
  update public.event_state set version = version + 1, updated_at = now() where event_id = p_event;
  return jsonb_build_object('ok', true, 'count', v_count);
end $$;

-- Copia los contenidos del evento real al de prueba (para ensayar).
create or replace function public.host_copy_content_to_test() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  insert into public.content(event_id, key, data)
  select 'test', key, data from public.content where event_id = 'live'
  on conflict (event_id, key) do update set data = excluded.data, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Exportación completa (recuentos, nunca quién votó a quién).
create or replace function public.host_export(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_host();
  return jsonb_build_object(
    'exported_at', now(), 'event', p_event,
    'state', public._state(p_event),
    'awards', public._tally(p_event, 'awards'),
    'forecast', public._tally(p_event, 'forecast'),
    'quiz_ranking', public._quiz_scores(p_event),
    'quiz_questions', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', q->>'id', 'prompt', q->>'prompt', 'answer_text', q->'options'->>((q->>'answer')::int),
        'answered', (select count(*) from public.quiz_answers a where a.event_id = p_event and a.question_id = q->>'id'),
        'correct', (select count(*) from public.quiz_answers a where a.event_id = p_event and a.question_id = q->>'id'
                      and a.choice = (q->>'answer')::int))), '[]'::jsonb)
      from jsonb_array_elements(coalesce(public._content(p_event,'quiz'),'[]'::jsonb)) q
      where q->>'answer' ~ '^\d+$'),
    'submissions', (select coalesce(jsonb_agg(jsonb_build_object('activity', activity, 'participant', participant_id, 'at', submitted_at)), '[]'::jsonb)
                      from public.submissions where event_id = p_event),
    'capsules_saved', (select count(*) from public.capsules where event_id = p_event)
  );
end $$;

-- Predicciones finales, visibles para participantes una vez reveladas.
create or replace function public.forecast_summary(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_host() then
    perform public._require_pid(p_event);
    if public._state(p_event)->'rounds'->>'forecast' <> 'revealed' then
      raise exception 'Las predicciones aún no se han revelado' using errcode = 'P0001';
    end if;
  end if;
  return jsonb_build_object('items', public._tally(p_event, 'forecast'),
    'participants', (select jsonb_object_agg(id, name) from public.participants where event_id = p_event));
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.event_lobby(text, text), public.join_event(text, text, text), public.leave_event(text),
  public.player_view(text), public.submit_votes(text, text, jsonb), public.submit_quiz_answer(text, text, int),
  public.submit_capsule(text, text, text, text, text),
  public.open_capsule(text), public.forecast_summary(text),
  public.host_whoami(), public.host_overview(text), public.host_set_state(text, jsonb), public.host_results(text, text),
  public.host_quiz_open(text, int, int), public.host_quiz_timer(text, text, int), public.host_quiz_reveal(text),
  public.host_quiz_scores(text), public.host_get_content(text, text), public.host_set_content(text, text, jsonb),
  public.host_participant(text, text, boolean, boolean), public.host_release_session(text, text),
  public.host_clear_response(text, text, text), public.host_reset_round(text, text, text),
  public.host_reset_event(text, text, boolean), public.host_regenerate_invite(text),
  public.host_simulate(text, text), public.host_copy_content_to_test(), public.host_export(text),
  public.is_host(), public.my_pid(text)
to authenticated;

-- Realtime: avisar a los dispositivos cuando cambia el estado.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.event_state;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
