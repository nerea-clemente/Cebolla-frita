# Pruebas del backend

Prueban `schema.sql` en un PostgreSQL 16 local, imitando Supabase (`stub_supabase.sql` crea los roles `anon`/`authenticated` y `auth.uid()`).

```bash
initdb -D /tmp/pg && pg_ctl -D /tmp/pg -o "-k /tmp -p 5499" start
psql -h /tmp -p 5499 -U postgres -c "create database cf"
psql -h /tmp -p 5499 -U postgres -d cf -f supabase/tests/stub_supabase.sql -f supabase/schema.sql
PSQL="psql -h /tmp -p 5499 -U postgres -d cf -tA -q" python3 supabase/tests/run_tests.py
```
Cubren: invitación, identidad, RLS, permisos de anfitriona, votos duplicados, rondas cerradas, empates, abstenciones, quiz (respuestas ocultas, duplicados, tiempo, puntuación y empates), cambio de móvil, cápsulas privadas y fecha de apertura, aislamiento del modo prueba y reinicios.
