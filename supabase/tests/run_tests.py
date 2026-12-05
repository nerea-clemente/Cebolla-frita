#!/usr/bin/env python3
"""Pruebas del backend contra un Postgres local con el stub de Supabase.

Uso: python3 supabase/tests/run_tests.py  (ver supabase/tests/README.md)
Cada llamada se ejecuta como el rol `authenticated` con un usuario distinto,
igual que haría Supabase con cada móvil.
"""
import json, subprocess, sys, uuid, os

PSQL = os.environ.get("PSQL", "psql -h /var/tmp/pgcf -p 5499 -U postgres -d cf -tA -q").split()
HOST = "00000000-0000-0000-0000-00000000a0a0"
users = {n: str(uuid.uuid4()) for n in ["andrea", "cristina", "fatima", "laura", "nerea", "elia", "anita", "intrusa"]}
passed = failed = 0

def sql(q, as_user=None):
    pre = ""
    if as_user:
        pre = f"set role authenticated; select set_config('request.jwt.claim.sub','{as_user}',false) \\g /dev/null\n"
    r = subprocess.run(PSQL, input=pre + q, capture_output=True, text=True)
    return r.stdout.strip(), r.stderr.strip()

def rpc(user, fn, *args):
    a = ", ".join("null" if x is None else (f"'{json.dumps(x)}'::jsonb" if isinstance(x, (dict, list)) else
                  (str(x).lower() if isinstance(x, bool) else (str(x) if isinstance(x, int) else "'" + str(x).replace("'", "''") + "'")))
                  for x in args)
    out, err = sql(f"select public.{fn}({a});", user)
    if err and "ERROR" in err:
        return None, err.split("ERROR:")[1].strip().splitlines()[0]
    return (json.loads(out) if out else None), None

def check(name, cond, extra=""):
    global passed, failed
    if cond:
        passed += 1; print(f"  ok  {name}")
    else:
        failed += 1; print(f"  FALLO {name} {extra}")

# ---------- preparación ----------
sql(f"insert into auth.users values ('{HOST}','host@example.com'); insert into hosts values ('{HOST}') on conflict do nothing;")
for ev in ("live", "test"):
    sql(f"select host_reset_event('{ev}', 'BORRAR {ev.upper()}', true);", HOST)
code = sql("select invite_code from events where id='live'")[0]
EV = "live"

print("\n== Entrada e identidad ==")
r, e = rpc(users["andrea"], "event_lobby", EV, "MALCODIGO")
check("código de invitación incorrecto rechazado", e and "BAD_INVITE" in e, e)
r, e = rpc(users["andrea"], "join_event", EV, "MALCODIGO", "andrea")
check("join con código malo rechazado", e and "BAD_INVITE" in e)
r, e = rpc(users["andrea"], "join_event", EV, code.lower(), "andrea")
check("andrea entra (código sin distinguir mayúsculas)", r and r["ok"], e)
r, e = rpc(users["intrusa"], "join_event", EV, code, "andrea")
check("otro móvil no puede quitarle el nombre a andrea", e and "TAKEN" in e, e)
r, e = rpc(users["andrea"], "join_event", EV, code, "andrea")
check("andrea vuelve a entrar tras recargar (misma sesión)", r and r["ok"], e)
for n in ["cristina", "fatima", "laura", "nerea"]:
    rpc(users[n], "join_event", EV, code, n)
r, e = rpc(users["intrusa"], "player_view", EV)
check("sin sesión no se ve el estado", e and "NO_SESSION" in e)
v, e = rpc(users["andrea"], "player_view", EV)
check("player_view devuelve mi nombre", v and v["me"]["name"] == "Andrea", e)
check("no hay contenido de rondas cerradas", v and v["content"] == {}, v and v["content"])

print("\n== Acceso directo a tablas (RLS) ==")
for t in ["votes", "quiz_answers", "capsules", "content", "events", "sessions", "submissions"]:
    out, err = sql(f"select count(*) from public.{t};", users["andrea"])
    check(f"tabla {t} bloqueada", "permission denied" in err, out + err)
out, err = sql("select count(*) from public.event_state;", users["andrea"])
check("event_state legible para quien está dentro", out == "1", out + err)
out, err = sql("select count(*) from public.event_state;", users["intrusa"])
check("event_state NO legible para quien no está dentro", out == "0", out + err)
r, e = rpc(users["andrea"], "host_overview", EV)
check("participante no puede usar funciones de anfitriona", e and "anfitriona" in e, e)
r, e = rpc(users["andrea"], "host_set_state", EV, {"activity": "quiz"})
check("participante no puede cambiar el estado", e and "anfitriona" in e)

print("\n== The 2026 Awards ==")
votes = {f"a0{i}": "fatima" for i in range(1, 9)}
r, e = rpc(users["andrea"], "submit_votes", EV, "awards", votes)
check("no se puede votar con la ronda sin abrir", e and "ROUND_CLOSED" in e, e)
st = rpc(HOST, "host_overview", EV)[0]["state"]
rpc(HOST, "host_set_state", EV, {"activity": "awards", "rounds": {**st["rounds"], "awards": "open"}})
v, _ = rpc(users["andrea"], "player_view", EV)
check("al abrir, el móvil recibe las 8 categorías", v and len(v["content"]["awards"]) == 8)
r, e = rpc(users["andrea"], "submit_votes", EV, "awards", {"a01": "fatima"})
check("votación incompleta rechazada", e and "Falta votar" in e, e)
r, e = rpc(users["andrea"], "submit_votes", EV, "awards", {**votes, "a02": "noexiste"})
check("voto a alguien inexistente rechazado", e and "no válido" in e, e)
# andrea: fatima en todo, a08 abstención
r, e = rpc(users["andrea"], "submit_votes", EV, "awards", {**votes, "a08": None})
check("andrea vota (con una abstención)", r and r["ok"], e)
r, e = rpc(users["andrea"], "submit_votes", EV, "awards", votes)
check("voto duplicado impedido", e and "ALREADY_SUBMITTED" in e, e)
# empate en a01: cristina->laura, fatima->laura, laura->fatima (fatima 2, laura 2)
rpc(users["cristina"], "submit_votes", EV, "awards", {**votes, "a01": "laura", "a08": "elia"})
rpc(users["fatima"], "submit_votes", EV, "awards", {**votes, "a01": "laura", "a08": "elia"})
r, e = rpc(users["laura"], "submit_votes", EV, "awards", {**votes, "a08": "anita"})
check("se puede votar a una misma / repetir nombre", r and r["ok"], e)
ov, _ = rpc(HOST, "host_overview", EV)
done = [p["id"] for p in ov["participants"] if "awards" in p["submitted"]]
check("la anfitriona ve quién ha completado", sorted(done) == ["andrea", "cristina", "fatima", "laura"], done)
check("nerea (sin votar) no bloquea: aparece como pendiente", "nerea" not in done)
r, e = rpc(HOST, "host_results", EV, "awards")
check("resultados ocultos mientras la votación está abierta", e and "Cierra" in e, e)
rpc(HOST, "host_set_state", EV, {"rounds": {**st["rounds"], "awards": "closed"}})
r, e = rpc(users["nerea"], "submit_votes", EV, "awards", votes)
check("tras cerrar no se puede votar", e and "ROUND_CLOSED" in e)
res, e = rpc(HOST, "host_results", EV, "awards")
a01 = next(x for x in res if x["id"] == "a01")
check("empate detectado en a01 (fátima y laura, 2 votos)", a01["tie"] and a01["winners"] == ["fatima", "laura"] and a01["max"] == 2, a01)
a08 = next(x for x in res if x["id"] == "a08")
check("a08: elia gana con 2, 1 abstención", a08["winners"] == ["elia"] and a08["abstentions"] == 1 and a08["total"] == 4, a08)
a02 = next(x for x in res if x["id"] == "a02")
check("a02: fátima gana con 4", a02["winners"] == ["fatima"] and a02["max"] == 4, a02)

print("\n== Quiz ==")
quiz = [
  {"id": "q1", "type": "history", "prompt": "P1", "options": ["A", "B", "C", "D"], "answer": 2, "status": "verificada", "context": "ctx"},
  {"id": "q2", "type": "history", "prompt": "P2", "options": ["A", "B", "C", "D"], "answer": 1, "status": "verificada"},
  {"id": "qx", "type": "who", "prompt": "PENDIENTE", "options": [], "answer": None, "status": "pendiente"},
  {"id": "q3", "type": "who", "prompt": "P3", "options": ["A", "B"], "answer": 0, "status": "verificada"},
]
r, e = rpc(HOST, "host_set_content", EV, "quiz", quiz)
check("la anfitriona importa el quiz", r and r["ok"], e)
ov, _ = rpc(HOST, "host_overview", EV)
check("overview no incluye respuestas del quiz", "quiz" not in ov["content"] and ov["quiz_meta"]["ready"] == 3, ov["quiz_meta"])
check("preguntas pendientes marcadas", ov["quiz_meta"]["total"] == 4)
r, e = rpc(users["andrea"], "submit_quiz_answer", EV, "q1", 2)
check("no se responde antes de abrir la pregunta", e and "QUESTION_CLOSED" in e)
s, e = rpc(HOST, "host_quiz_open", EV, 0, None)
check("abrir pregunta 1 (sin respuesta en el estado)", s and "answer" not in json.dumps(s["quiz"]["question"]) and s["quiz"]["total"] == 3, e)
v, _ = rpc(users["andrea"], "player_view", EV)
check("el móvil no recibe la respuesta correcta", '"answer"' not in json.dumps(v["state"]["quiz"]["question"]) and v["state"]["quiz"]["reveal"] is None)
check("el móvil no recibe preguntas futuras", "P2" not in json.dumps(v) and "P3" not in json.dumps(v))
rpc(users["andrea"], "submit_quiz_answer", EV, "q1", 2)   # bien
rpc(users["cristina"], "submit_quiz_answer", EV, "q1", 2) # bien
rpc(users["fatima"], "submit_quiz_answer", EV, "q1", 0)   # mal
r, e = rpc(users["andrea"], "submit_quiz_answer", EV, "q1", 1)
check("respuesta duplicada impedida", e and "ALREADY_ANSWERED" in e, e)
r, e = rpc(users["laura"], "submit_quiz_answer", EV, "q1", 9)
check("opción fuera de rango rechazada", e and "no válida" in e, e)
ov, _ = rpc(HOST, "host_overview", EV)
check("la anfitriona ve cuántas han respondido (3)", sum(p["quiz_answered"] for p in ov["participants"]) == 3)
s, e = rpc(HOST, "host_quiz_reveal", EV)
rv = s["quiz"]["reveal"]
check("revelar: respuesta, aciertos y reparto", rv["answer"] == 2 and rv["correct"] == 2 and rv["answered"] == 3 and rv["distribution"] == [1, 0, 2, 0], rv)
r, e = rpc(users["laura"], "submit_quiz_answer", EV, "q1", 2)
check("no se responde tras revelar", e and "QUESTION_CLOSED" in e)
v, _ = rpc(users["andrea"], "player_view", EV)
check("andrea tiene 1 punto", v["mine"]["quiz_score"] == 1, v["mine"])
# q2 con temporizador vencido
s, e = rpc(HOST, "host_quiz_open", EV, 1, 30)
check("pregunta 2 con temporizador", s and s["quiz"]["timer"]["running"], e)
rpc(HOST, "host_quiz_timer", EV, "pause")
s, e = rpc(HOST, "host_quiz_timer", EV, "add", 10)
check("pausar y ampliar temporizador", s and not s["quiz"]["timer"]["running"] and s["quiz"]["timer"]["remaining"] > 35, s and s["quiz"]["timer"])
rpc(HOST, "host_quiz_timer", EV, "resume")
rpc(users["andrea"], "submit_quiz_answer", EV, "q2", 0)  # mal
rpc(users["fatima"], "submit_quiz_answer", EV, "q2", 1)  # bien
sql("update event_state set state = jsonb_set(state,'{quiz,timer,ends_at}', to_jsonb(now() - interval '10 seconds')) where event_id='live';")
r, e = rpc(users["cristina"], "submit_quiz_answer", EV, "q2", 1)
check("respuesta fuera de tiempo rechazada", e and "TIME_UP" in e, e)
rpc(HOST, "host_quiz_reveal", EV)
rpc(HOST, "host_quiz_open", EV, 2, None)
rpc(users["cristina"], "submit_quiz_answer", EV, "q3", 1)  # mal
rpc(users["fatima"], "submit_quiz_answer", EV, "q3", 1)    # mal
rpc(HOST, "host_quiz_reveal", EV)
sc, e = rpc(HOST, "host_quiz_scores", EV)
d = {x["id"]: x for x in sc}
check("andrea 1, cristina 1, fátima 1 → empate en 1º", d["andrea"]["score"] == 1 and d["fatima"]["score"] == 1 and d["andrea"]["rank"] == 1 and d["cristina"]["rank"] == 1 and d["fatima"]["rank"] == 1, sc)
check("laura/nerea 0 puntos → puesto 4 (competición)", d["laura"]["rank"] == 4 and d["nerea"]["score"] == 0, sc)
check("las ausentes inactivas (elia, anita) no entran en el ranking", "elia" not in d and "anita" not in d)

print("\n== Cambio de dispositivo ==")
nuevo = str(uuid.uuid4())
r, e = rpc(nuevo, "join_event", EV, code, "laura")
check("nuevo móvil de laura bloqueado hasta liberar", e and "TAKEN" in e)
rpc(HOST, "host_release_session", EV, "laura")
r, e = rpc(nuevo, "join_event", EV, code, "laura")
check("tras liberar, laura entra con el nuevo móvil", r and r["ok"], e)
v, _ = rpc(nuevo, "player_view", EV)
check("conserva sus respuestas (awards enviados)", "awards" in v["mine"]["submitted"], v["mine"])
r, e = rpc(users["laura"], "player_view", EV)
check("el móvil antiguo pierde el acceso", e and "NO_SESSION" in e)
r, e = rpc(users["andrea"], "join_event", EV, code, "elia")
check("andrea no puede cambiarse a otro nombre tras votar", e and "ALREADY_PLAYING" in e, e)

print("\n== Cápsula del tiempo ==")
r, e = rpc(users["andrea"], "submit_capsule", EV, "hashA", "CIPHER", "iv", "salt")
check("cápsula rechazada con ronda cerrada", e and "ROUND_CLOSED" in e)
rpc(HOST, "host_set_state", EV, {"rounds": {**st["rounds"], "capsule": "open"}})
r, e = rpc(users["andrea"], "submit_capsule", EV, "hashA", "CIPHER", "iv", "salt")
check("andrea guarda su cápsula (cifrada)", r and r["ok"], e)
r, e = rpc(users["andrea"], "submit_capsule", EV, "hashA2", "C2", "iv", "salt")
check("no se duplica la cápsula", e and "ALREADY_SUBMITTED" in e)
ov, _ = rpc(HOST, "host_overview", EV)
check("la anfitriona ve que andrea completó la cápsula", "capsule" in next(p for p in ov["participants"] if p["id"] == "andrea")["submitted"])
check("el panel no contiene el texto de la cápsula", "CIPHER" not in json.dumps(ov))
ex, _ = rpc(HOST, "host_export", EV)
check("la exportación no contiene cápsulas ni votos individuales", "CIPHER" not in json.dumps(ex) and "voter" not in json.dumps(ex))
r, e = rpc(users["cristina"], "open_capsule", "hashA")
check("antes de diciembre de 2027 la cápsula está bloqueada", r and r["locked"] and "ciphertext" not in r, r)
sql("update events set capsule_unlock_at = now() - interval '1 day' where id='live';")
r, e = rpc(users["cristina"], "open_capsule", "hashA")
check("con fecha cumplida, el código abre la cápsula", r and r["ciphertext"] == "CIPHER", r)
sql("update events set capsule_unlock_at = '2027-12-01 00:00:00+01' where id='live';")

print("\n== Modo prueba aislado ==")
tcode = sql("select invite_code from events where id='test'")[0]
r, e = rpc(users["anita"], "join_event", "test", code, "anita")
check("el código real no sirve para el evento de prueba", e and "BAD_INVITE" in e)
r, e = rpc(HOST, "host_simulate", "live", "awards")
check("la simulación no puede tocar el evento real", e and "prueba" in e)
tst = rpc(HOST, "host_overview", "test")[0]["state"]
rpc(HOST, "host_set_state", "test", {"rounds": {**tst["rounds"], "awards": "open"}})
r, e = rpc(HOST, "host_simulate", "test", "awards")
check("simulación en modo prueba", r and r["count"] == 5, r or e)
n_live = sql("select count(*) from votes where event_id='live'")[0]
check("datos de prueba no se mezclan con los reales", n_live == str(4 * 8), n_live)

print("\n== Reinicio ==")
r, e = rpc(HOST, "host_reset_event", "test", "si")
check("reinicio sin confirmación correcta rechazado", e and "Confirmación" in e)
r, e = rpc(HOST, "host_reset_event", "test", "BORRAR TEST")
check("reinicio con confirmación", r is not None, e)

print(f"\n{passed} correctas, {failed} fallidas")
sys.exit(1 if failed else 0)
