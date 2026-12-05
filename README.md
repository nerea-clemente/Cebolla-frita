# Cebolla Frita · The Annual Girls Forecast 2026/27

Web multijugador en directo para la junta anual de siete amigas: The 2026 Awards, The 2027 Forecast, The WhatsApp Archives, Friendship Wrapped 2026, The 2027 Time Capsule y The Grand Finale.

**La web acompaña; la anfitriona dirige el show.** Nada avanza solo.

## Enlaces

| Interfaz | URL | Para quién |
|---|---|---|
| Participantes (móvil) | `https://nerea-clemente.github.io/Cebolla-frita/` + `#i=CÓDIGO` | Todas (también Nerea, desde su móvil). Usad el enlace o el QR del panel, que ya llevan el código. |
| Panel de anfitriona | `https://nerea-clemente.github.io/Cebolla-frita/host.html` | Nerea, en el portátil (con email y contraseña) |
| Presentación (tele) | `https://nerea-clemente.github.io/Cebolla-frita/screen.html` | Se abre desde el panel, en el mismo navegador |
| Abrir cápsulas (dic. 2027) | `https://nerea-clemente.github.io/Cebolla-frita/capsula.html` | Cada una, con su código |

El **QR** se genera en el panel (Invitación y QR, con descarga en PNG) y sale en la tele en la pantalla de bienvenida. No se publica en el repositorio porque contiene el código de invitación.

## Documentación
- **[docs/INSTRUCCIONES.md](docs/INSTRUCCIONES.md)**: puesta en marcha de Supabase, cómo llevar el evento, recuperación, exportación y límites de la cápsula.
- **[docs/CONTENIDO.md](docs/CONTENIDO.md)**: formato del quiz (JSON/CSV), Wrapped y demás contenido.

## Arquitectura
- **Frontend**: HTML + CSS + JavaScript sin compilación (GitHub Pages). Librerías y tipografías incluidas en el repo (`vendor/`, `assets/fonts/`): no depende de CDNs el día del evento.
- **Backend**: Supabase. Todo pasa por funciones del servidor (`supabase/schema.sql`) con Row Level Security. Los móviles no pueden leer tablas, votos ajenos, respuestas del quiz ni cápsulas.
- **Tiempo real**: Supabase Realtime sobre `event_state`, más un sondeo de respaldo cada pocos segundos (si Realtime falla, todo sigue funcionando).
- **Identidad**: sesión anónima de Supabase + código de invitación + nombre elegido, ligados en el servidor. Sin emails ni contraseñas para las invitadas.
- **Cápsulas**: cifrado AES-GCM en el propio móvil. El servidor solo guarda texto cifrado.
- **Modo prueba**: un segundo evento (`?evento=test`) con datos totalmente separados.

```
index.html / host.html / screen.html / capsula.html
config.js              ← URL + anon key de Supabase (públicas por diseño)
js/  core · player · host · screen · wrapped · capsule-crypto
css/ base · player · host · screen · wrapped
supabase/schema.sql    ← toda la base de datos y sus reglas
supabase/tests/        ← pruebas del backend
```

El contenido privado (estadísticas de WhatsApp y banco del quiz) **no** está en el repositorio: se carga en Supabase desde el panel o con el archivo privado `contenido-privado.sql`. Las exportaciones originales de WhatsApp no deben subirse nunca aquí.

## Estado de las pruebas

**Probado** (PostgreSQL 16 local imitando Supabase + navegador Chromium con varios móviles independientes a la vez):
- 71 pruebas del backend: invitación, identidad, RLS, permisos, duplicados, rondas cerradas, empates, abstenciones, quiz, tiempo, cambio de móvil, cápsulas, modo prueba y reinicios.
- Recorrido completo con 3 móviles + panel + tele: entrar a la vez, mantener la identidad al recargar, nombre bloqueado en otro móvil, invitación falsa rechazada, Awards (progreso en la tele, resultados ocultos, empate a tres), Forecast (resultados y publicación en móviles), quiz (sin respuesta en el móvil, recuento, temporizador, revelado, puntos, ranking, podio), Wrapped, cápsula (cifrado, código y apertura con código), Grand Finale (Lifetime el último), pausa global, cambio de móvil con liberación. Sin errores de JavaScript.

**No probado todavía** (requiere el proyecto real de Supabase):
- Supabase Realtime real (en local se probó el sondeo de respaldo).
- Acceso anónimo y login de anfitriona reales de Supabase.
- Móviles físicos iPhone/Android (probado con emulación).
- Apertura de cápsulas en diciembre de 2027 tras una posible pausa del proyecto gratuito (ver límites en INSTRUCCIONES §7).
