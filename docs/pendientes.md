# Pendientes que dependen del dueño

Cosas que solo puede hacer o decidir el dueño (en la app, en WordPress o en Railway). Leerlo cuando pregunte qué falta o cuando la tarea toque uno de estos temas. Cuando confirma que algo está hecho, se borra la línea.

- Programar el cron diario de `POST /api/daily-summary` en Railway (mismo mecanismo que `/api/sync`). Sin programar al 28/12/2026.
- Correr «Revisar montos fijos» en WhatsApp → Plantillas para pasar los montos escritos a mano a variables (v154).
- Bot → Políticas «Kilómetros» y los dos ejemplos del pack de km: cambiar los $20.000 por `{{pack_km:auto}}` / `{{pack_km:camioneta}}` (v194) y probar en Probar.
- PROD-03, sin decidir: si las condiciones económicas (seguro, km por día, km extra, hora extra) tienen que cambiar según el auto. Hoy son iguales para todos, salvo la franquicia y el pack de km, que ya distinguen auto y camioneta. Opciones en `docs/features/plataforma.md` (v12).
