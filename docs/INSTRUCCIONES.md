# Cebolla Frita · Instrucciones

Guía completa para poner en marcha, presentar y mantener **Cebolla Frita · The Annual Girls Forecast 2026/27**.

- [1. Puesta en marcha (una sola vez, ~15 min)](#1-puesta-en-marcha-una-sola-vez-15-min)
- [2. Antes de empezar el evento](#2-antes-de-empezar-el-evento)
- [3. Cómo llevar el evento](#3-cómo-llevar-el-evento)
- [4. Editar el contenido](#4-editar-el-contenido)
- [5. Problemas y recuperación](#5-problemas-y-recuperación)
- [6. Exportar resultados](#6-exportar-resultados)
- [7. La cápsula del tiempo y sus límites](#7-la-cápsula-del-tiempo-y-sus-límites)

---

## 1. Puesta en marcha (una sola vez, ~15 min)

La web (GitHub Pages) es estática: no guarda nada. Los votos, el estado del evento y el contenido privado viven en **Supabase**, protegidos con reglas de seguridad.

### 1.1 Crear el proyecto de Supabase
1. Entra en <https://supabase.com> → **New project** (el plan gratuito sirve).
2. Ponle un nombre (p. ej. `cebolla-frita`), una contraseña de base de datos (guárdala) y la región **West EU**.
3. Espera a que termine de crearse (1–2 min).

### 1.2 Crear la base de datos
1. En el proyecto: **SQL Editor → New query**.
2. Copia y pega **todo** el archivo [`supabase/schema.sql`](../supabase/schema.sql) → **Run**. Debe terminar sin errores.
3. Nueva query → pega el archivo privado **`contenido-privado.sql`** (te lo he dado aparte; **no** está en GitHub) → **Run**. Carga las estadísticas de Wrapped y el banco del quiz (2 preguntas confirmadas + 23 huecos pendientes).

> Se puede volver a ejecutar `schema.sql` cuando quieras: no borra datos.

### 1.3 Activar los accesos
1. **Authentication → Sign In / Providers** (o *Providers*): activa **Allow anonymous sign-ins**. Así las invitadas entran sin email ni contraseña.
2. **Authentication → Users → Add user → Create new user**: crea la cuenta de anfitriona de Nerea (email + contraseña segura, marca *Auto confirm user*).
3. En **SQL Editor**, ejecuta (cambiando el email):
   ```sql
   insert into public.hosts(user_id)
   select id from auth.users where email = 'EMAIL-DE-NEREA';
   ```
4. **Database → Publications → supabase_realtime**: comprueba que la tabla `event_state` está activada (el script lo hace solo; si no aparece, actívala aquí).

### 1.4 Conectar la web
1. **Project Settings → API** (o *Data API* / *API Keys*): copia la **Project URL** y la **anon public key**.
2. En GitHub, edita [`config.js`](../config.js) y rellena:
   ```js
   supabaseUrl: "https://xxxxxxxx.supabase.co",
   supabaseAnonKey: "eyJ..."   // la anon/public, NUNCA la service_role
   ```
3. Guarda (commit). GitHub Pages se actualiza en 1–2 minutos.

La *anon key* es pública por diseño: la seguridad la ponen las reglas RLS y las funciones del servidor. **Nunca** pongas en el repositorio la *service_role key* ni contraseñas.

---

## 2. Antes de empezar el evento

1. Abre el **panel de anfitriona** (`host.html`) en el portátil e inicia sesión.
2. Abre la **presentación** con el botón «Abrir presentación ↗» **en el mismo navegador**, llévala a la tele y pulsa **F** para pantalla completa.
3. **Ensayo**: en el panel cambia a **Prueba** (arriba). Es un evento independiente con su propio QR. Usa Ajustes → «Copiar el contenido real a la prueba», entra con 2 o 3 móviles y practica. Los botones «Simular votos/respuestas» rellenan votos de las participantes activas. **Vuelve a «Evento real» antes de empezar.**
4. **Participantes**: por defecto juegan Andrea, Cristina, Fátima, Laura y Nerea. Elia y Anita aparecen como «a distancia» y no bloquean nada, pero son nominables en todo. Si se conectan, actívalas en **Participantes → Juega**.
5. **Invitación y QR**: el enlace lleva el código de invitación. La tele lo muestra en la pantalla de bienvenida. Para Elia y Anita, copia el enlace y mándaselo por WhatsApp.
6. Nerea juega desde **su móvil** como una más (eligiendo «Nerea»), aparte del panel.

---

## 3. Cómo llevar el evento

**Regla de oro: nada avanza solo.** Todo cambio en la tele y en los móviles ocurre cuando pulsas un botón.

Arriba del panel tienes siempre «Bienvenida + QR», «Descanso» y **«Pausar todo»** (congela móviles y tele). En cada ronda tienes **notas para presentar**. El orden se cambia con ↑↓ y puedes volver a cualquier ronda en cualquier momento.

| Ronda | Qué hacer |
|---|---|
| **01 · The 2026 Awards** | «Presentar en pantalla» → «Abrir votación». En la tele sale el progreso (sin votos). Cuando acaben, «Cerrar votación». Los resultados quedan **ocultos** en el panel hasta que pulses «Ver resultados aquí» (así juegas sin spoilers). Guárdalos para la Grand Finale. |
| **02 · The 2027 Forecast** | Igual que los Awards. Al cerrar, «Mostrar» enseña cada predicción con su reparto de votos. «Resumen en pantalla» las enseña todas. «Publicar en los móviles» deja que cada una las vea y las descargue. |
| **03 · The WhatsApp Archives** | Activa el temporizador si quieres (20–30 s). «Abrir pregunta 1» → ves cuántas han respondido → «Revelar respuesta» → «Siguiente pregunta». Puedes pausar o ampliar el tiempo (+10 s), bloquear respuestas o volver atrás. El ranking solo se calcula cuando pulsas «Calcular ranking», y solo sale en la tele cuando eliges «Ranking» o «Podio». |
| **04 · Friendship Wrapped 2026** | Sin móviles. «Empezar Wrapped» y avanza con «Siguiente» o con las flechas ← → del teclado. |
| **05 · The 2027 Time Capsule** | «Abrir la cápsula». Cada una escribe en privado; al guardar ve el sobre cerrándose y su **código de recuperación**. Recuérdales que hagan captura del código. Tú solo ves quién la ha guardado. |
| **06 · The Grand Finale** | «Preparar la Grand Finale» genera los pasos: intro → ranking del quiz → podio → los 8 premios (categoría y después ganadora, con **Lifetime Achievement el último**) → predicciones → cierre. Avanza con «Siguiente paso». |

**Empates**: nunca se sortean. Si hay empate, salen todas las empatadas («Premio compartido»). El ranking del quiz usa puestos compartidos (1, 1, 3…).

**Abstenciones**: en Awards y Forecast se puede elegir «Me abstengo».

---

## 4. Editar el contenido

Todo se edita en el panel → **Contenido** y se guarda en Supabase (no en GitHub).

- **Premios, predicciones, preguntas de la cápsula, notas**: botón «Editar» (JSON). Los premios y predicciones no se pueden cambiar cuando ya hay votos (reinicia la ronda primero).
- **Wrapped**: objeto con las cifras. Las actuales son **preliminares** (`"verified": false`). Cuando las compruebes con el análisis final, cambia lo que haga falta y pon `"verified": true`. El formato está en [`CONTENIDO.md`](CONTENIDO.md).
- **Banco del quiz**: «Importar JSON o CSV» (descarga la «Plantilla CSV»). Solo se juegan las preguntas con estado `verificada`; las `pendiente` se ignoran y el panel avisa de cuántas faltan. **No se ha inventado ninguna pregunta**: las 23 restantes están vacías esperando el banco verificado.

---

## 5. Problemas y recuperación

| Problema | Solución |
|---|---|
| Alguien recarga o cierra el navegador | Vuelve a abrir el enlace: sigue dentro con su nombre y sus respuestas. |
| Alguien cambia de móvil / «Ese nombre ya está en uso» | Participantes → **Liberar móvil**. Entra con el nuevo; sus respuestas se conservan (van ligadas a la participante, no al móvil). |
| Alguien eligió el nombre equivocado | En la sala de espera tiene «¿No eres X?» (solo si aún no ha respondido nada). Si ya respondió: Liberar móvil + Borrar respuesta. |
| Una respuesta enviada por error o incompleta | Participantes → «Borrar respuesta…» (Awards, Forecast, pregunta actual o cápsula) → puede repetirla. |
| Alguien no está / no contesta | No bloquea nada: cierra la votación cuando quieras (el panel avisa de quién falta). «Sin conectar» = nunca entró. «Desconectada» = entró pero su móvil no da señal ahora. |
| Se refresca el panel o la tele | Recuperan el estado solos: todo vive en el servidor. |
| Se cae la conexión un momento | Los móviles muestran «Sin conexión · reintentando…» y se ponen al día solos. |
| El enlace se ha filtrado | Invitación y QR → «Generar código nuevo». Quien ya está dentro sigue dentro. |
| Hay que repetir una ronda entera | Ajustes → Reiniciar ronda (escribe REINICIAR). |
| Empezar de cero | Ajustes → Reinicio total (escribe BORRAR LIVE). Las cápsulas se conservan salvo que lo marques. |

---

## 6. Exportar resultados

Panel → **Resultados**:
- **Exportar todo (JSON)**: estado, recuentos de Awards y Forecast, ranking y detalle del quiz y entregas.
- **Exportar resultados (CSV)**: tabla para Excel o Sheets.
- **Descargar predicciones (TXT)**: el resumen de 2027 para revisarlo en diciembre de 2027.

Las exportaciones nunca incluyen quién votó a quién ni el contenido de las cápsulas. Además, cada vez que se calculan resultados se guarda una copia en la tabla `result_snapshots` de Supabase.

---

## 7. La cápsula del tiempo y sus límites

**Cómo funciona**: cada cápsula se cifra **en el propio móvil** con un código de recuperación aleatorio (`CF-XXXX-XXXX-XXXX-XXXX`). Al servidor solo llega texto cifrado. Ni el panel ni la propia Nerea desde Supabase pueden leerla.

**Para abrirla en diciembre de 2027**: entrar en `capsula.html`, escribir el código (o cargar la «copia cifrada» descargada). El servidor no la entrega antes del **1 de diciembre de 2027**.

**Límites (sin cuentas tradicionales):**
1. **Sin el código no hay cápsula.** No existe «he olvidado mi contraseña». El código se guarda también en ese móvil (pestaña «Mi 2027»), pero si se borra el navegador o se cambia de móvil, solo queda lo que la persona haya apuntado o descargado.
2. **Quien tenga el código puede abrirla** (a partir de la fecha). Es como una llave física: no debe compartirse.
3. **La copia cifrada descargada** se puede abrir sin servidor, incluso antes de la fecha si la dueña insiste: es suya.
4. **Supabase gratuito pausa los proyectos inactivos** (tras ~1 semana sin uso). Antes de diciembre de 2027 hay que entrar en Supabase y pulsar «Restore project». Un proyecto pausado mucho tiempo puede dejar de poder restaurarse, así que conviene entrar cada pocos meses o pasar a un plan de pago. **Por eso es importante que cada una descargue su copia cifrada.**
5. El «acceso anónimo» debe seguir activado en Supabase para abrir las cápsulas desde la web.
6. El borrador que se escribe antes de enviar se guarda sin cifrar **solo en ese móvil** hasta que se envía.
7. La sesión de cada invitada está ligada a su navegador. Si borra los datos del navegador, la anfitriona debe liberar su nombre para que vuelva a entrar (sus respuestas no se pierden).
