# Pendientes que dependen del dueño

Cosas que solo puede hacer o decidir el dueño (en la app, en WordPress o en Railway). Leerlo cuando pregunte qué falta o cuando la tarea toque uno de estos temas. Cuando confirma que algo está hecho, se borra la línea.

- Casilla remitente de emails y verificación del dominio en Resend.
- Cantidad de empleados. Política de nafta (hoy solo se registra la diferencia, no se cobra).
- Probar en un celular real: flujo offline de la entrega (modo avión), firma por QR y el flujo de entrega a 375px.
- VikRentCar de MDZ (v177, v178; el plugin modificado ya está instalado): subir `minuteslock` a 30 y cambiar el texto de los medios de pago que pide el comprobante por WhatsApp.
- Reservas manuales en la web (v201): avisar al equipo que ya no las cargue en VikRentCar.
- Regla de alquiler largo en la web (v221): andes-sync 1.17.0 ya está instalado (verificado el 21/12/2026); mirar la vista previa en Vehículos → Tarifas, prender «Aplicar la regla en la web» y avisar al equipo que en VikRentCar solo se cambia el precio de 1 día. Revisar en Bot → Políticas y ejemplos los textos que digan «más de 7 días».
- Comprobante por WhatsApp (v237): mandarlo a un teléfono propio y confirmar que llega; si el chat dice «No le llegó», pasar el motivo.
- Multas (v251, v252): tocar «Consultar ahora» en Ciudad y en Guaymallén y, si aparece un acta, revisar que la fecha, la infracción y el monto se lean bien (la lectura de un acta real está sin verificar), y probar en el portal de Provincia si «N° de documento» acepta el CUIT de la empresa.
- Racha de Tareas (v256): apagar «Con racha» a Andrés en Usuarios.
- Precios en USD (v267–v270, v273): el dueño cargó los precios y publicó en la web (22/12/2026). Paso 3 (v273): instalar andes-sync 1.19.0 (`andes-sync.php.zip`) y mdz-fx 1.1.0 (`mdz-fx.zip`), pegar en Fragmentos de código → snippet 90 el código de `wordpress-plugin/code-snippets/mdz-paypal-usd.php`, y recién ahí prender el aviso de retiros lejanos en Vehículos → Tarifas → Precios en USD. Paso 4 (cobrar el saldo en USD) a decidir.
- WordPress: el usuario MySQL de `.env` tiene todos los permisos; crear en hPanel uno de solo lectura (`SELECT`) y sacar las IPs de «MySQL remoto» que no se usen.
- Programar el cron diario de `POST /api/daily-summary` en Railway (mismo mecanismo que `/api/sync`). Sin programar al 28/12/2026.
- PROD-03: decidir cómo se arman las plantillas de condiciones por modelo/segmento (3 opciones en `docs/features/plataforma.md`, v12).
- Completar las plantillas de WhatsApp `/licencia` y `/butaca`, y revisar las demás (v149).
- Cargar en Configuración → Medios de pago el «% de descuento opcional»: 10 en Efectivo (v145) y 5 en BBVA SAS, Mercado Pago SAS y Santander (v296); después corregir las reservas viejas desde Caja → «Descuento en efectivo sin marcar» (v200).
- Cargar en Configuración → Medios de pago el ajuste de saldo de Stripe (v44, en `caja-cuentas.md`) y el de los 4 asociados (v70).
- Prender el cierre automático de WhatsApp en Bot → Bandeja (OK dado, 919 a cerrar) y confirmar que «Marcar leída» saca un chat de «Por responder» (v161).
- Borrar de Políticas del bot el tema «Tarifas de traslado (retiro/devolución en el aeropuerto)»: el monto ahora sale de la web (v162).
- Revisar las 12 reservas vencidas sin entregar que lista el Home y cancelarlas, fusionarlas o borrarlas (v188).
- Correr «Revisar montos fijos» en WhatsApp → Plantillas para pasar los montos escritos a mano a variables (v154).
- Bot → Políticas «Kilómetros» y los dos ejemplos del pack de km: cambiar los $20.000 por `{{pack_km:auto}}` / `{{pack_km:camioneta}}` (v194) y probar en Probar.
- WhatsApp v175: cargar en Configuración → Medios de pago, en la referencia de cada cuenta propia, CBU/CVU y alias (para comparar el destinatario de los comprobantes), y el % de seña en Bot → Etiquetas (vacío = no se compara contra la seña).
