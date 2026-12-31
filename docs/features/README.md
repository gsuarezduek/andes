# Historial de funcionalidades

Detalle de cada versión de Andes, separado por área. `CLAUDE.md` tiene solo las reglas generales, `.claude/rules/` las de cada área y `docs/pendientes.md` lo que depende del dueño; esto se lee cuando la tarea toca un área o cuando un comentario del código cita una versión ("ver v34").

## Áreas

| Archivo | Qué cubre |
|---|---|
| [fases-0-11.md](fases-0-11.md) | Estado de las fases del brief: fundaciones, datos/auth, entrega, devolución, dashboard, sync, refinamientos, tests, documentos, liquidación, firma remota, reportes. |
| [entrega-devolucion.md](entrega-devolucion.md) | Wizard de inspección, evidencia offline, km, liquidación, devolución tardía, firma remota en vivo, contrato/condiciones generales, acta. |
| [caja.md](caja.md) | Ingresos/egresos, garantías, pagos en USD, condonar saldo, facturación, exportar CSV, aprobación de cambios de empleados. |
| [caja-cuentas.md](caja-cuentas.md) | Proveedores/asociados, subcuentas, Saldos, traspasos, Caja fuerte, Billetera, USD de referencia, comisiones, fondos, Bitcoin, cuentas de Finanzas, compensaciones. |
| [api-mcp.md](api-mcp.md) | Acceso para agentes y rutinas: tokens de API, servidor MCP de solo lectura (`/api/mcp`) y REST (`/api/v1`). |
| [whatsapp.md](whatsapp.md) | Inbox, webhook, ventana de 24 h, ecos de Coexistence, estados de triage, bot con tools, adjuntos, aviso de sonido. |
| [calendario.md](calendario.md) | Grilla de flota, ventana de 90 días, barras/horarios/lugares, presupuestos, precios por forma de pago, resaltados. |
| [vehiculos.md](vehiculos.md) | Ficha, apodo, camionetas, GPS, service y alertas, competencia, autos de terceros y contrato de cesión, permisos. |
| [reservas.md](reservas.md) | Notas de equipo, estados/colores, indicador de pago, ajustes de flujo, verificación, menciones. |
| [sync-vikrentcar.md](sync-vikrentcar.md) | Tarifas y temporadas, plugin andes-sync, standby, opcionales, cupones, cambios post-entrega, métodos de pago. |
| [stripe-plugin.md](stripe-plugin.md) | Pasarela de pago para VikRentCar: registro, validación, log, webhook, seña. |
| [usuarios-auth.md](usuarios-auth.md) | Logins, recuperar contraseña, borrar usuarios (nombre congelado), roles Finanzas/Socio/propietario, inactividad, "Ver como…". |
| [reportes.md](reportes.md) | Períodos, egresos por categoría, conversión y respuesta de WhatsApp, ocupación/rentabilidad, egresos vía cuentas corrientes. |
| [habitaciones.md](habitaciones.md) | Sync iCal, espejos entre canales, bloqueos, cobros en otra moneda, corrección de fechas. |
| [tareas-equipo.md](tareas-equipo.md) | Tareas, recurrentes, horarios del equipo, días especiales, agenda del Home. |
| [plataforma.md](plataforma.md) | Auditoría v12 (seguridad, UX, performance), nube y limpieza de archivos, paleta de comandos, tema, navegación, correos. |

## Índice por versión

En orden cronológico. Los números repetidos son secciones distintas.

| Versión | Archivo |
|---|---|
| Estado actual | [fases-0-11](fases-0-11.md) |
| v2 (mejoras post-fase-6) | [fases-0-11](fases-0-11.md) |
| v3 — Refinamientos de flota, entrega y acta (post-fase-11) | [entrega-devolucion](entrega-devolucion.md) |
| v4 — Calendario de flota (timeline) | [calendario](calendario.md) |
| v5 — Tarifa por día del auto (desde VikRentCar, actualizada por sync) | [sync-vikrentcar](sync-vikrentcar.md) |
| v6 — Plugin andes-sync configurable + más datos + reservas sin confirmar | [sync-vikrentcar](sync-vikrentcar.md) |
| v7 — Notas del equipo (vehículos y reservas) + nombres/colores de estado unificados | [reservas](reservas.md) |
| v8 — Caja (registro de cobros y pagos) | [caja](caja.md) |
| v9 — Indicador de pago (borde) en Calendario / Alquileres / Home | [reservas](reservas.md) |
| v10 — Historial de logins (sección Usuarios) | [usuarios-auth](usuarios-auth.md) |
| v11 — Recuperar contraseña | [usuarios-auth](usuarios-auth.md) |
| Add-on — Andes Pay Stripe (pasarela de pago para VikRentCar) | [stripe-plugin](stripe-plugin.md) |
| v12 — Auditoría integral: seguridad, UX del wizard, Configuración/Reportes/Caja, arquitectura y performance | [plataforma](plataforma.md) |
| v13 — Usuarios dentro de Configuración + Reportes por mes cerrado | [reportes](reportes.md) |
| v14 — Tareas (coordinación de equipo) | [tareas-equipo](tareas-equipo.md) |
| v15 — % de gracia configurable para "Service vencido" + Alertas arriba del Home | [vehiculos](vehiculos.md) |
| v16 — Avanzar sin señal (desacoplar la confirmación de la evidencia) | [entrega-devolucion](entrega-devolucion.md) |
| v17 — WhatsApp (mensajería con clientes) | [whatsapp](whatsapp.md) |
| v18 — Bot de IA de WhatsApp | [whatsapp](whatsapp.md) |
| v19 — Corrección de la integración con Chakra contra su documentación real | [whatsapp](whatsapp.md) |
| v20 — El webhook de Chakra confirmado contra una cuenta real (y una corrección sobre la corrección) | [whatsapp](whatsapp.md) |
| v21 — Pendiente de respuesta, ecos de Coexistence y conversaciones únicas en Reportes | [whatsapp](whatsapp.md) |
| v22 — Vínculo a reservas, badge de no leídos en el menú, y el bot en la misma página de WhatsApp | [whatsapp](whatsapp.md) |
| v23 — "No leído" en vez de "Pendiente", fondo distinto y filtro | [whatsapp](whatsapp.md) |
| v24 — El bot de WhatsApp puede consultar disponibilidad, precios y reservas propias | [whatsapp](whatsapp.md) |
| v25 — Inbox de WhatsApp: búsqueda, auto-refresh, pestaña en la reserva, auto-vínculo y fijado | [whatsapp](whatsapp.md) |
| v26 — Entrenar el bot desde el Playground + fix de fechas y cotización temprana | [whatsapp](whatsapp.md) |
| v27 — Estados de triage del inbox de WhatsApp: "A confirmar" y "A recuperar" | [whatsapp](whatsapp.md) |
| v28 — Estado "Transferido" + panel "Estados" explicativo y configurable | [whatsapp](whatsapp.md) |
| v29 — Caja: cuentas corrientes unificadas (Proveedores/Asociados), Billetera y moneda ARS/USD | [caja-cuentas](caja-cuentas.md) |
| v30 — Calendario: ventana de 90 días asimétrica, modo mes, apodo y temporadas | [calendario](calendario.md) |
| v31 — Vehículos: apodo, camionetas y ficha en pestañas + GPS | [vehiculos](vehiculos.md) |
| v32 — Precios de la competencia | [vehiculos](vehiculos.md) |
| v33 — Ajustes de flujo sueltos (service/arreglo, reasignación, orden de reservas, usuarios, sesión) | [reservas](reservas.md) |
| v34 — Fix real de "Borrar un usuario": nombre congelado en toda interacción | [usuarios-auth](usuarios-auth.md) |
| v35 — Links clicables en el chat de WhatsApp | [whatsapp](whatsapp.md) |
| v36 — Garantías separadas de Caja + "Cuentas propias" pasa a "Saldos" con página por cuenta | [caja](caja.md) |
| v37 — MovementRow rediseñado: detalle en modal, menos ruido en la fila | [caja](caja.md) |
| v38 — Ciclo de vida de las garantías: activas → Devolver/Cobrar → historial | [caja](caja.md) |
| v39 — Saldos: cada mes colapsable, el actual abierto | [caja-cuentas](caja-cuentas.md) |
| v41 — Cuentas corrientes y Asociados: tarjeta clickeable → página individual (mismo patrón que Saldos) | [caja-cuentas](caja-cuentas.md) |
| v42 — Reportes: egresos por categoría (torta) | [reportes](reportes.md) |
| v43 — Valor de referencia del USD, traspasos entre cuentas, Caja fuerte unificada y comisiones automáticas | [caja-cuentas](caja-cuentas.md) |
| v44 — Saldos: total del día, tarjetas cuadradas con actividad del mes, ajuste manual de saldo y Caja fuerte como una cuenta más | [caja-cuentas](caja-cuentas.md) |
| v45 — Garantías: "Devolver" acepta un monto parcial, la diferencia queda como ingreso | [caja](caja.md) |
| v46 — Garantías para todos los roles + editar la cuenta de un pago a proveedor/asociado | [caja](caja.md) |
| v47 — Subcuentas agrupadas bajo su cuenta principal (buscador y Configuración) | [caja-cuentas](caja-cuentas.md) |
| v48 — Filtro por cuenta en la página de un proveedor/asociado | [caja-cuentas](caja-cuentas.md) |
| v49 — "Destino" + aclaración ("¿a dónde fue?") del destino en pagos a proveedores/asociados | [caja-cuentas](caja-cuentas.md) |
| v50 — Reportes: % de conversión de WhatsApp | [reportes](reportes.md) |
| v46 — Usuarios observadores y propietario | [usuarios-auth](usuarios-auth.md) |
| v49 — Pagos de la reserva en dólares (con cotización) | [caja](caja.md) |
| v51 — Reportes: ocupación, rentabilidad, extras, reservas y respuesta de WhatsApp | [reportes](reportes.md) |
| v52 — Cuentas corrientes con el formato de Movimientos (fila limpia + modal) | [caja-cuentas](caja-cuentas.md) |
| v53 — Verificación de reservas por un admin | [reservas](reservas.md) |
| v54 — Alerta de pagos pendientes acotada por fecha, cargar pagos en finalizadas y condonar saldo | [caja](caja.md) |
| v55 — Calendario: colores unificados (service y presupuesto) | [calendario](calendario.md) |
| v56 — Configuración → Nube (uso de base de datos y archivos) | [plataforma](plataforma.md) |
| v57 — Km mal cargado: aviso en el wizard + "Excluir de Reportes" | [entrega-devolucion](entrega-devolucion.md) |
| v56 — Limpiar archivos de la nube (descargar, comprimir, eliminar) | [plataforma](plataforma.md) |
| v57 — Paleta de comandos (Ctrl/⌘ + K) | [plataforma](plataforma.md) |
| v58 — Habitaciones (alquiler temporario: Airbnb / Booking / directas) | [habitaciones](habitaciones.md) |
| v59 — Horarios del equipo | [tareas-equipo](tareas-equipo.md) |
| v60 — Tareas recurrentes + fix de doble-click en "Hecha" | [tareas-equipo](tareas-equipo.md) |
| v61 — Fondos de inversión en cuentas propias | [caja-cuentas](caja-cuentas.md) |
| v62 — Tareas: agrupadas por urgencia, buscador y pestañas "Mis tareas"/"Todas" | [tareas-equipo](tareas-equipo.md) |
| v63 — Editar/eliminar movimientos y garantías, abierto a cualquier rol | [caja](caja.md) |
| v64 — Saldos: desglose "En cuenta" / "En fondos" para cuentas con fondos de inversión | [caja-cuentas](caja-cuentas.md) |
| v65 — Fix: no se podía tipear la fecha de vencimiento de licencia en celular | [entrega-devolucion](entrega-devolucion.md) |
| v66 — Firma remota "en vivo": el cliente sigue la entrega/devolución desde el paso 1 y firma sola al completarse | [entrega-devolucion](entrega-devolucion.md) |
| v67 — El cliente completa sus propios datos faltantes desde /sign/[id] | [entrega-devolucion](entrega-devolucion.md) |
| v68 — Fix: espejos de Habitaciones por solapamiento, no por fecha exacta | [habitaciones](habitaciones.md) |
| v69 — Fix: el bloqueo diario de Airbnb por "anticipación mínima" dejaba la habitación marcada como ocupada | [habitaciones](habitaciones.md) |
| v70 — Ajuste de saldo también en cuentas de Asociados/Proveedores | [caja-cuentas](caja-cuentas.md) |
| v71 — Horarios de retiro/devolución: presupuestos + vista "22 días" por default con horarios en la barra | [calendario](calendario.md) |
| v72 — Calendario: una sola vista (90 días), con prioridad horario > nombre en cada barra | [calendario](calendario.md) |
| v73 — Mencionar (@) a un compañero en una nota de reserva genera una tarea | [reservas](reservas.md) |
| v74 — Días especiales (feriados): botón para cargarlos + resaltado amarillo en Horarios y Calendario | [tareas-equipo](tareas-equipo.md) |
| v75 — WhatsApp: adjuntos salientes (fotos/archivos) + emojis en el compositor | [whatsapp](whatsapp.md) |
| v76 — Fixes de v75 reportados por el dueño al probar con la cuenta real | [whatsapp](whatsapp.md) |
| v77 — Vehículos de terceros, unificados con Vehicle/Rental (contratos completos) | [vehiculos](vehiculos.md) |
| v78 — Alta/edición de vehículos abierta a cualquier usuario + borrar presupuestos del Calendario abierto a cualquier usuario | [vehiculos](vehiculos.md) |
| v79 — Caja: "Hay que facturar" en los ingresos + pestaña Facturación + libro de facturas | [caja](caja.md) |
| v80 — Saldos: línea roja "En garantías" en el resumen de cada cuenta | [caja](caja.md) |
| v81 — Calendario: código de lugar (OFI/AER/HOT/OTR) junto al horario de retiro/devolución | [calendario](calendario.md) |
| v82 — Calendario: fila el doble de alta para un alquiler de 1 solo día | [calendario](calendario.md) |
| v83 — Posponer la alerta de service | [vehiculos](vehiculos.md) |
| v84 — Código de cupón de VikRentCar en el detalle de la reserva | [sync-vikrentcar](sync-vikrentcar.md) |
| v85 — Rol "Finanzas" + "Observador" pasa de checkbox a rol + cuentas de Medios de pago restringidas a Finanzas | [usuarios-auth](usuarios-auth.md) |
| v86 — Selector de tema (Automático / Claro / Oscuro) en Perfil | [plataforma](plataforma.md) |
| v87 — Logout automático por inactividad a 10 minutos | [usuarios-auth](usuarios-auth.md) |
| v88 — Notas del service en Mantenimiento + "Info de la reserva" editable | [vehiculos](vehiculos.md) |
| v89 — Habitaciones: cobros en otra moneda que la del total (con cotización) | [habitaciones](habitaciones.md) |
| v90 — Extender alquiler: ofrecer reenviar el acta de entrega | [entrega-devolucion](entrega-devolucion.md) |
| v91 — El propietario no se desconecta por inactividad | [usuarios-auth](usuarios-auth.md) |
| v92 — El bot de WhatsApp cotiza con las temporadas de las fechas pedidas | [whatsapp](whatsapp.md) |
| v92 — Configuración → Contrato (condiciones generales editables, versionadas) | [entrega-devolucion](entrega-devolucion.md) |
| v93 — Permisos (Vehículos → pestaña nueva): registro de contratos/permisos vinculados a una reserva | [vehiculos](vehiculos.md) |
| v94 — Reorganización de la navegación: GPS a Vehículos, Horarios/Accesos a Tareas, Competencia oculta | [plataforma](plataforma.md) |
| v95 — El costo de un mantenimiento va siempre como deuda al proveedor | [caja](caja.md) |
| v96 — Compensación entre cuentas corrientes | [caja-cuentas](caja-cuentas.md) |
| v97 — Agenda del día en el Home + tareas con agenda | [tareas-equipo](tareas-equipo.md) |
| v98 — Fix: las habitaciones desaparecían el día de entrada | [habitaciones](habitaciones.md) |
| v97 — Facturación automática por cuenta + pedidos de clientes + agregar a mano | [caja](caja.md) |
| v99 — Cambios en VikRentCar con la reserva ya entregada: lugar de devolución y aviso de total | [sync-vikrentcar](sync-vikrentcar.md) |
| v100 — Contrato de cesión con el dueño de un auto de tercero | [vehiculos](vehiculos.md) |
| v101 — Presupuestos de 1 día + "Guardar y enviar por WhatsApp" desde el alta | [calendario](calendario.md) |
| v102 — Facturación: vista por mes + tres tarjetas | [caja](caja.md) |
| v103 — Las tareas recurrentes aparecen el día antes de su fecha | [tareas-equipo](tareas-equipo.md) |
| v104 — Cargar movimientos desde la página de una cuenta (Saldos) | [caja-cuentas](caja-cuentas.md) |
| v106 — Métodos de pago de VikRentCar: solo los activos | [sync-vikrentcar](sync-vikrentcar.md) |
| v105 — Cuentas de Finanzas: sin filtraciones + destacadas en Saldos | [caja-cuentas](caja-cuentas.md) |
| v107 — "Ver como…" cualquier rol de rango menor | [usuarios-auth](usuarios-auth.md) |
| v108 — El rol "Observador" pasa a llamarse "Socio" | [usuarios-auth](usuarios-auth.md) |
| v109 — Caja: un empleado ya no ve el total de Ingresos | [caja](caja.md) |
| v107 — Cuentas Bitcoin (saldo en BTC, aparte del disponible) | [caja-cuentas](caja-cuentas.md) |
| v110 — Cotizadores con el precio según la forma de pago (descuentos de VikRentCar) | [calendario](calendario.md) |
| v111 — Calendario: sombra sobre las otras filas al presupuestar | [calendario](calendario.md) |
| v112 — Franquicia distinta para camionetas | [vehiculos](vehiculos.md) |
| v113 — Calendario: alto de fila normalizado (máx. el doble) | [calendario](calendario.md) |
| v114 — Calendario: click en el auto lo resalta + fondo opaco de la etiqueta | [calendario](calendario.md) |
| v115 — Habitaciones: una columna por noche + nombre con la plataforma | [habitaciones](habitaciones.md) |
| v116 — Aviso de sonido de WhatsApp: ruta en vez de Server Action | [whatsapp](whatsapp.md) |
| v117 — Habitaciones: botón "Nueva reserva" arriba, y dos estadías solapadas se pueden cargar | [habitaciones](habitaciones.md) |
| v118 — Devolución tardía: se cobra en la liquidación, contra la hora en que volvió el auto | [entrega-devolucion](entrega-devolucion.md) |
| v116 — Habitaciones: una estadía con datos cargados nunca se oculta como espejo | [habitaciones](habitaciones.md) |
| v119 — Caja: exportar CSV con filtros (cuentas, tipo, categoría) | [caja](caja.md) |
| v117 — Habitaciones: corregir las fechas de una estadía de Airbnb/Booking | [habitaciones](habitaciones.md) |
| v120 — Configuración → Correos: quién recibe qué, destinatarios del informe mensual y envío de actas | [plataforma](plataforma.md) |
| v121 — Caja: un empleado ya no elimina; sus ediciones las aprueba un admin o Finanzas | [caja](caja.md) |
| v122 — Autos de terceros: lugares de retiro/devolución y "Datos de pago y retiro" editables | [vehiculos](vehiculos.md) |
| v123 — Reportes: lo que el cliente le paga directo a una cuenta corriente cuenta también como egreso, con categoría por cuenta | [reportes](reportes.md) |
| v124 — Caja → Movimientos: filtro por varias cuentas a la vez | [caja](caja.md) |
| v125 — Reportes: resumen de autos de terceros en "Ocupación y rentabilidad" | [reportes](reportes.md) |
| v126 — Garantías: corregir lo devuelto o cobrado ajusta la otra parte | [caja](caja.md) |
| v127 — Competencia de vuelta como pestaña de Vehículos, abierta a todos, con precios por día cargados a mano | [vehiculos](vehiculos.md) |
| v128 — Arqueo de efectivo desde el Home (todos arquean, solo admins ven diferencias e historial) | [caja-cuentas](caja-cuentas.md) |
| v129 — Competencia: renombrar y borrar categorías | [vehiculos](vehiculos.md) |
| v130 — Competencia: "Actualizar precios ahora" en segundo plano, con estado por competidor | [vehiculos](vehiculos.md) |
| v131 — Habitaciones: ficha de ingreso del huésped firmada en el celular (inventario, garantía, documento, PDF y mail) | [habitaciones](habitaciones.md) |
| v132 — Competencia: solo precios a mano, carga múltiple con fechas y total, fecha y aviso de precio viejo | [vehiculos](vehiculos.md) |
| v133 — Sync: asignación automática de unidad a las reservas web sin unidad + alerta "Reserva sin disponibilidad" | [sync-vikrentcar](sync-vikrentcar.md) |
| v134 — Cuentas corrientes: "+ Pago / + Deuda / Compensar" también en Asociados, con cartel explicativo en cada formulario | [caja-cuentas](caja-cuentas.md) |
| v135 — Competencia: disponibilidad (sin stock / limitada), nota, modelo cotizado y lugar; corregir sin versionar | [vehiculos](vehiculos.md) |
| v136 — Competencia: alertas configurables (diferencia, disponibilidad, precios viejos, variación semanal) y panel de alertas | [vehiculos](vehiculos.md) |
| v137 — Datos para pagar (alias/CBU) a la vista en Asociados y Cuentas corrientes, con copiar | [caja-cuentas](caja-cuentas.md) |
| v138 — Competencia: ocupación propia y tarifa con temporada en la comparación; acción sugerida en las alertas | [vehiculos](vehiculos.md) |
| v139 — Competencia: orden de los competidores (↑ ↓) en la tabla, las listas y las alertas | [vehiculos](vehiculos.md) |
| v140 — Competencia: control de calidad de la carga (faltantes por vista, agregar filas para completarlos) | [vehiculos](vehiculos.md) |
| v141 — Compensaciones a la vista en Movimientos, sin sumar en ningún total | [caja-cuentas](caja-cuentas.md) |
| v142 — Competencia: Panorama (heatmap categoría × vista, tendencia semanal) y temporada alta | [vehiculos](vehiculos.md) |
| v143 — Presupuestos: lugar de retiro/devolución y traslado como en la web (plugin v1.10.0) | [calendario](calendario.md) |
| v144 — Entrega: los pagos que ya están en Caja no se pierden del contrato (Quitar, borrador viejo, eliminar en Caja) | [entrega-devolucion](entrega-devolucion.md) |
| v145 — Descuento opcional por pago en efectivo (10% sobre el saldo, casilla al cargar el pago) | [caja](caja.md) |
| v146 — Reserva → Pagos: la garantía separada de los pagos del alquiler | [reservas](reservas.md) |
| v147 — WhatsApp: acciones en lote, vista previa de adjuntos y fix de los PDF del chat | [whatsapp](whatsapp.md) |
| v148 — WhatsApp: etiquetas con IA, alertas, tiempo sin respuesta y bandeja de CVs | [whatsapp](whatsapp.md) |
| v149 — WhatsApp: ficha de la reserva en el chat, plantillas base y borrador con IA | [whatsapp](whatsapp.md) |
| v150 — WhatsApp: panel de la consulta, cotizar/reservar precargado, consultas sin cerrar y métricas | [whatsapp](whatsapp.md) |
| v151 — Facturación: rango de fechas personalizado (Desde / Hasta) | [caja](caja.md) |
| v152 — WhatsApp: lista de chats por último mensaje y selector "Ordenar por" | [whatsapp](whatsapp.md) |
| v153 — WhatsApp: métricas unificadas entre Métricas y Reportes, vínculo automático consulta↔reserva | [whatsapp](whatsapp.md) |
| v154 — WhatsApp: plantillas rápidas con precios y condiciones automáticos (variables, revisión de montos fijos) | [whatsapp](whatsapp.md) |
| v155 — Bot de WhatsApp: modelo de IA elegible (Haiku 4.5 / Haiku 5.5 / Sonnet 5.5 / Opus 5.5) y «Probar con» en el Playground | [whatsapp](whatsapp.md) |
| v156 — Bot de WhatsApp: alquiler largo configurable, descuentos explícitos, lista de precios con caja/SUV desde la flota, formato WhatsApp y ejemplos editables | [whatsapp](whatsapp.md) |
| v157 — Arqueo / conciliación en cada cuenta (admin+): ajuste del saldo a lo real, pérdidas y sobrantes destacados y en el Neto de Reportes | [caja-cuentas](caja-cuentas.md) |
| v158 — Sync: la unidad de la web no gana si en Andes ya está ocupada por un alquiler activo, service o reserva fija (elige otra libre o avisa) | [sync-vikrentcar](sync-vikrentcar.md) |
| v159 — Fondos de inversión: «Cargar saldo real» calcula el rendimiento (o la pérdida), que suma al fondo, al saldo de la cuenta y al Neto de Reportes | [caja-cuentas](caja-cuentas.md) |
| v160 — Wizard de entrega: el borrador del celular ya no restaura una unidad vieja (la pantalla mostraba un auto y se validaba otro); el aviso de solapamiento nombra el auto | [entrega-devolucion](entrega-devolucion.md) |
| v161 — WhatsApp: «Por responder» (el cliente escribió último, menos de 30 días) reemplaza a «Sin cerrar» en el Inicio; filtro «Esperando al cliente»; «Cerrar» con motivo y cierre automático por inactividad (apagado hasta el OK del dueño) | [whatsapp](whatsapp.md) |
| v162 — El bot y las plantillas toman el traslado al aeropuerto de la web (antes, un monto viejo escrito en Políticas); variable `{{entrega_aeropuerto}}` | [whatsapp](whatsapp.md) |
| v163 — Caja: campo Fecha al cargar un ingreso o egreso (otro día, sin tocar la base); `recordedAt` guarda cuándo se cargó; la comisión toma la misma fecha | [caja](caja.md) |
| v164 — Garantías: filtro por fecha (Total / Por mes / Personalizado, por toma o resolución) con Tomado/Cobrado/Devuelto del período, y exportar CSV | [caja](caja.md) |
| v165 — Acceso para agentes: tokens de solo lectura, servidor MCP (`/api/mcp`) y REST (`/api/v1`) con reservas, Caja, saldos y garantías | [api-mcp](api-mcp.md) |
| v166 — API para agentes: flota, disponibilidad por fechas, alertas del día, estadías de Habitaciones, tareas y Reportes | [api-mcp](api-mcp.md) |
| v167 — API para agentes: carga de ingresos y egresos de Caja con permiso aparte (`cash:write`), marcada «vía agente» y sin duplicados al reintentar | [api-mcp](api-mcp.md) |
| v168 — API para agentes: el agente borra lo que cargó ese mismo token en las últimas 24 h, con el borrado de Caja | [api-mcp](api-mcp.md) |
| v169 — Habitaciones: fix, la extensión de una estadía que Booking une en un solo evento ya no queda oculta | [habitaciones](habitaciones.md) |
| v170 — Bot de WhatsApp: horario de atención configurable (por ejemplo, solo de 20 a 8), cruzando la medianoche | [whatsapp](whatsapp.md) |
| v171 — Bot de WhatsApp: hasta 40 ejemplos con aviso al llegar al tope; en cada respuesta, solo los 6 más parecidos al mensaje; tokens y demora en Probar | [whatsapp](whatsapp.md) |
| v172 — Bot de WhatsApp: herramienta `create_booking_link`, link `/r/<token>` a la web con todo precargado y pre-reserva «Pendiente de pago» en el calendario | [whatsapp](whatsapp.md) |
| v173 — Descargar confirmación de reserva (PDF) para el cliente, en español, portugués o inglés | [reservas](reservas.md) |
| v174 — Detalle de reserva: comprobante (PDF) arriba a la derecha y verificación compacta dentro de las notas del equipo | [reservas](reservas.md) |
| v175 — WhatsApp: etiquetas nuevas (estado, alertas, tema, fuente) con filtros y reglas automáticas; la IA lee fotos y PDF, compara comprobantes y guarda ubicaciones | [whatsapp](whatsapp.md) |
| v176 — WhatsApp: enviar el comprobante (PDF) de la reserva al cliente desde el chat, en es/pt/en | [whatsapp](whatsapp.md) |
| v177 — Transferencias: el cliente sube el comprobante en la web y el auto queda bloqueado hasta confirmar; comprobantes visibles en VikRentCar y en Andes (andes-sync 1.12.0) | [sync-vikrentcar](sync-vikrentcar.md) |
| v178 — VikRentCar: el margen de 2 h entre alquileres sigue para la web, pero no frena al equipo en el wp-admin | [sync-vikrentcar](sync-vikrentcar.md) |
| v179 — WhatsApp: correcciones de v175 (comprobante en PDF con respuesta fija, vista previa de Cotizado en Probar, destinatario sin datos ≠ «no coincide», Sin tema, fuente y estado vuelven a automático, cabecera a 375 px) | [whatsapp](whatsapp.md) |
| v180 — Galería de fotos de cada acta en la ficha de la reserva; el acta incluye hasta 40 fotos (antes 8) y avisa las que no entraron | [entrega-devolucion](entrega-devolucion.md) |
| v181 — WhatsApp: «Marcar como respondido» en el chat, «Por responder» ignora los chats con la reserva vinculada Finalizada o Cancelada (salvo mensajes posteriores a la devolución) y tooltip de la pestaña | [whatsapp](whatsapp.md) |
| v182 — Habitaciones: «Marcar como cancelada» en las estadías de Airbnb/Booking (cancelaciones de último momento y no-shows que el sync no detecta) | [habitaciones](habitaciones.md) |
| v183 — Caja fuerte sin «Billetera»; arqueos/conciliaciones de cada cuenta con resumen de pérdidas y sobrantes por período y detalle desplegable | [caja-cuentas](caja-cuentas.md) |
| v184 — Caja: la comisión automática por egreso no sale sobre egresos de una categoría de comisiones ni con «Sin comisión automática» (casilla en «+ Egreso» y `skip_commission` en el MCP) | [caja-cuentas](caja-cuentas.md) |
| v185 — WhatsApp: interruptor «Bot a cargo» por chat (contesta siempre, aunque el bot esté apagado o fuera de horario), cabecera del chat fija y sin la fila de Fuente en la lista | [whatsapp](whatsapp.md) |
| v186 — Arqueo (Home) y «Conciliar saldo» con color según hace cuánto se hicieron (verde/naranja/rojo) y botones plegados mientras están en verde | [caja-cuentas](caja-cuentas.md) |
| v187 — Sync: editar los datos del cliente ya no fija la unidad automática (`vehicleEditedAt`) + «Historial del auto» de cada reserva (sync y empleados) | [sync-vikrentcar](sync-vikrentcar.md) |
| v188 — Reservas vencidas sin entregar: alerta en el Home y «Cancelar reserva» (admin) que conserva pagos y notas | [reservas](reservas.md) |
| v189 — Costo de un service o mantenimiento: «Queda a deber» (deuda al proveedor) o «Ya se pagó» (egreso desde una cuenta propia a un proveedor, asociado u «Otros») | [vehiculos](vehiculos.md) |
| v190 — Agentes: `list_fund_yields`, `create_fund_yield`, `delete_fund_yield` y `update_cash_movement` (fecha, categoría, detalle); editar un movimiento ya no crea comisiones | [api-mcp](api-mcp.md) |
| v191 — Cuentas que rinden sobre el saldo (Mercado Pago): «Cargar rendimiento» sin fondo, mismo modelo que los rendimientos de fondos; MCP las acepta | [caja-cuentas](caja-cuentas.md) |
| v192 — Sync: un alquiler con la devolución vencida ocupa el auto solo las próximas 24 h (antes, sin fecha de fin: un atraso de minutos movía reservas de meses después) | [sync-vikrentcar](sync-vikrentcar.md) |
| v193 — Página de una cuenta: pestañas «Balances» (ingresos, egresos, rendimientos y balance por período, con el detalle por mes) y «Conciliaciones» | [caja-cuentas](caja-cuentas.md) |
| v194 — Bot de WhatsApp: variables `{{pack_km:auto}}`… en Políticas y Ejemplos (misma fuente que las plantillas); aviso si el pack de km de la web no coincide | [whatsapp](whatsapp.md) |
| v195 — Comisión por egreso: editar un egreso a una categoría de comisiones (pantalla o `update_cash_movement`) elimina su comisión automática | [caja-cuentas](caja-cuentas.md) |
| v196 — Página de una cuenta: pestañas «Comisiones», «Rendimientos» y «Por categoría», con el período compartido | [caja-cuentas](caja-cuentas.md) |
| v197 — Competencia: sin la vista +60 días (Comparación, Calidad de la carga, Panorama y alertas quedan en Hoy y +30; los datos a +60 quedan como historial) | [vehiculos](vehiculos.md) |
| v198 — Bloquear un auto sin reserva desde el Calendario; andes-sync 1.13.0 lo publica en la web (primera escritura, token aparte) | [sync-vikrentcar](sync-vikrentcar.md) |
| v199 — Saldos: lo retenido de una garantía resuelta ya no se cuenta dos veces (el saldo deja afuera el ingreso derivado; toma − devolución) | [caja-cuentas](caja-cuentas.md) |
| v200 — Aplicar después el descuento en efectivo que no se marcó: botón en la reserva y lista «Descuento en efectivo sin marcar» en Caja con corrección en lote | [caja](caja.md) |
| v201 — Reservas manuales: Andes ocupa su auto en la web sola (crea, mueve, actualiza y libera la orden por andes-sync); ya no se cargan dos veces ni se fusionan | [sync-vikrentcar](sync-vikrentcar.md) |
| v202 — Tareas rediseñadas: círculo con «Deshacer», alta rápida de una línea, filtros que filtran al tocar, detalle en ventana, agrupar por persona/vehículo y «Hecha por» en el historial | [tareas-equipo](tareas-equipo.md) |
| v203 — Tareas: chip «Va a agenda» con su hora en el alta rápida | [tareas-equipo](tareas-equipo.md) |
| v204 — Alta de reserva: la devolución arranca en la fecha del retiro | [reservas](reservas.md) |
| v205 — Cheques diferidos: el egreso resta del saldo en la fecha de cobro (pendiente hasta entonces), saldo proyectado en Saldos, vista «Cheques diferidos» con totales semanales, cuotas y herramientas MCP | [caja-cuentas](caja-cuentas.md) |
| v206 — Alta de reserva manual con precio, lugares y extras de la web precargados y editables | [reservas](reservas.md) |
| v207 — Precio del alta con el descuento del efectivo; la orden de la web toma el nombre nuevo del cliente | [reservas](reservas.md) |
| v208 — Pestaña «Cheques» en la barra de Caja (al lado de Saldos, solo admin) | [caja-cuentas](caja-cuentas.md) |
| v209 — Los packs de km de la reserva pasan a «Packs de KM» en la entrega (antes iban en accesorios) | [reservas](reservas.md) |
| v210 — «+ Cargar cheque» en la página de Cheques (mismo formulario de egreso con el cheque fijo) | [caja-cuentas](caja-cuentas.md) |
| v211 — Aviso automático de cheques: tarea urgente para cada admin el día de cobro (y el día hábil anterior y 2 días antes), se cierra sola al confirmarlos | [caja-cuentas](caja-cuentas.md) |
| v212 — Caja → +Ingreso con reserva de auto se carga como pago de la reserva (baja el saldo) y ofrece el 10% en efectivo | [caja](caja.md) |
| v213 — Caja: alta de movimientos en una ventana, Ingreso/Egreso adentro, monto grande con miles, cuentas más usadas y opciones como chips; los errores ya no se tapan ni borran lo cargado | [caja](caja.md) |
| v214 — Caja en cuatro pestañas (Movimientos · Pendientes con su número · Cuentas ctes. · Saldos) con sub-pestañas; la pestaña queda en la URL y los links viejos siguen andando | [caja](caja.md) |
| v215 — Caja: movimientos en una sola lista por día (Todos/Ingresos/Egresos), filtros en chips, franja de totales y «+» flotante en el celular | [caja](caja.md) |
| v216 — Los cambios de Andes a una reserva de la web (fechas, auto elegido por un empleado, total, cancelación con casilla) llegan a la orden de VikRentCar (andes-sync 1.15.0) | [sync-vikrentcar](sync-vikrentcar.md) |
| v217 — Caja del empleado: selector «Ingresos · Mis movimientos» en vez de dos listas (sin cambiar qué ve) | [caja](caja.md) |
| v218 — El chat de WhatsApp guarda el borrador y no se recarga solo después de un deploy mientras hay algo escrito | [whatsapp](whatsapp.md) |
| v219 — Las notas del equipo de la reserva guardan el borrador (con la @mención) y frenan la recarga por deploy | [reservas](reservas.md) |
| v220 — Vehículos → Tarifas: calendario de precios de la web por modelo y día, totales por cantidad de días (tabla de VikRentCar, andes-sync 1.16.0) y aviso cuando Andes cotiza distinto | [sync-vikrentcar](sync-vikrentcar.md) |
| v221 — La tabla de precios por días de la web sale de la regla de alquiler largo («desde 7 días: 10 %, 15: 15 %, 30: 20 %»): vista previa, llave en Tarifas, ajuste en cada sync y restaurar (andes-sync 1.17.0) | [sync-vikrentcar](sync-vikrentcar.md) |
| v222 — El −5 % por transferencia/cripto va sobre el precio con el descuento por alquiler largo, como la web (14,5 % en vez de 15 %) | [whatsapp](whatsapp.md) |
| v223 — «Ver en VikRentCar» también en las reservas manuales publicadas en la web | [reservas](reservas.md) |
| v224 — Caja: historial de pedidos de cambio de empleados ya resueltos, con quién los aprobó o rechazó (`/caja/pedidos-cambio`) | [caja](caja.md) |
| v225 — Un empleado ve en Caja los egresos que cargaron otros empleados (no los de admin o superiores) | [caja](caja.md) |
| v226 — El botón «Hecha» de las tareas del Home y de la Agenda se nota como botón (borde, tilde y verde al pasar el mouse) | [tareas-equipo](tareas-equipo.md) |
| v227 — Tareas con estados (pendiente, en proceso, bloqueada, terminada) y devoluciones que ve todo el equipo | [tareas-equipo](tareas-equipo.md) |
| v229 — Editar precio y extras de una reserva ya creada (también de la web y con el auto entregado), con historial | [reservas](reservas.md) |
| v230 — Crear reservas desde el Calendario, «Pasar a reserva» desde un presupuesto y extras en el presupuesto | [calendario](calendario.md) |
| v231 — Chats internos de WhatsApp: tema «Equipo» y Proveedor a mano, sin alertas, estados automáticos ni bot | [whatsapp](whatsapp.md) |
| v232 — Calendario en los campos de fecha (`DateField`): ícono que abre el selector del sistema, sigue tipeable | [tareas-equipo](tareas-equipo.md) |
| v233 — Configuración → Consumo de IA: tokens y costo estimado por mes y por herramienta (bot, analizador de precios…) | [plataforma](plataforma.md) |
| v234 — Configuración reordenada en secciones, con íconos, Bot visible y «‹ Configuración» arriba en cada pantalla | [plataforma](plataforma.md) |
| v235 — Configuración: estado de cada pantalla y recuadro «Falta configurar» con lo que no anda | [plataforma](plataforma.md) |
| v236 — Configuración en dos paneles en computadora: menú fijo a la izquierda en cada pantalla | [plataforma](plataforma.md) |
| v237 — Estados de entrega de WhatsApp en el chat (fallido con el motivo de Meta) y comprobante por un link propio de 30 días | [whatsapp](whatsapp.md) |
| v238 — El bot no contestaba si la charla terminaba en un mensaje nuestro; no manda respuestas vacías | [whatsapp](whatsapp.md) |
| v239 — Aviso «sin CBU/alias» con los nombres de las cuentas y casilla «No usa CBU/CVU ni alias» para excluirlas | [plataforma](plataforma.md) |
| v240 — WhatsApp: responder citando un mensaje, y ver lo que cita el cliente | [whatsapp](whatsapp.md) |
| v241 — Chats de proveedores y asociados internos solos, por el teléfono de su cuenta en Caja | [whatsapp](whatsapp.md) |
| v242 — Reserva manual en la web: la orden va debajo del nombre, sin cartel | [sync-vikrentcar](sync-vikrentcar.md) |
| v243 — Extender alquiler también antes de la entrega, con aviso si el auto está ocupado | [entrega-devolucion](entrega-devolucion.md) |
| v244 — WhatsApp: buscador de mensajes del chat en la barra de la derecha | [whatsapp](whatsapp.md) |
| v245 — Las extensiones suman km incluidos en la devolución | [entrega-devolucion](entrega-devolucion.md) |
| v246 — La orden de una reserva manual publicada, en listados y buscadores | [sync-vikrentcar](sync-vikrentcar.md) |
| v247 — El permiso de cruce a Chile vale un día de alquiler, no $1 | [reservas](reservas.md) |
| v248 — Descuento acordado en la reserva (comprobante con el precio cerrado) | [reservas](reservas.md) |
| v249 — Presupuesto: total con traslado al lado del campo y descuento | [calendario](calendario.md) |
| v250 — Buscador de la bandeja en todos los chats, sin tildes y con índice | [whatsapp](whatsapp.md) |
| v251 — Multas de tránsito: revisión mensual, Ciudad automática, cruce con la reserva y alerta en el Home | [vehiculos](vehiculos.md) |
| v252 — Multas: Guaymallén también se consulta sola | [vehiculos](vehiculos.md) |
| v253 — Multas: montos con punto de miles y monto editable | [vehiculos](vehiculos.md) |
| v254 — Tareas: meta del equipo del mes (contra el mes anterior), ritmo, % a tiempo y pendientes | [tareas-equipo](tareas-equipo.md) |
| v255 — Tareas: racha de días sin vencidas del equipo y de cada persona (reemplaza la meta de v254) | [tareas-equipo](tareas-equipo.md) |
| v256 — «Con racha» por usuario y racha personal en el Home | [tareas-equipo](tareas-equipo.md) |
| v258 — /users agrupado por rol (empleados, admins, finanzas, socios, propietario) e inactivos como archivados | [usuarios-auth](usuarios-auth.md) |
| v259 — Gráfico de km por período con escala ajustada, lecturas dudosas y corrección de km por un admin | [vehiculos](vehiculos.md) |
| v260 — Clave de la API de Anthropic editable por el propietario desde Consumo de IA (Railway queda de respaldo) | [plataforma](plataforma.md) |
| v261 — Bot: caché de 1 hora del prompt, caché del chat y una llamada menos por respuesta con los modelos 5.x | [whatsapp](whatsapp.md) |
| v262 — Paleta de comandos: buscar una reserva por su N° | [plataforma](plataforma.md) |
| v263 — Paleta de comandos: buscar reservas por nombre del cliente | [plataforma](plataforma.md) |
| v264 — Cotización con horas extra en check_availability (bot y API) y regla única de hora extra | [whatsapp](whatsapp.md) |
| v265 — Paleta de comandos: buscar chats de WhatsApp pegando un teléfono | [plataforma](plataforma.md) |
| v266 — Paleta de comandos: reservas por teléfono del cliente | [plataforma](plataforma.md) |
| v267 — Precios en USD por modelo, temporadas y fines de semana largos, con dólar blue (carga y vista previa, sin publicar) | [sync-vikrentcar](sync-vikrentcar.md) |
| v268 — Precios en USD: publicar en VikRentCar (precio de 1 día, temporadas de Andes, republicación por el dólar, restaurar; andes-sync 1.18.0) | [sync-vikrentcar](sync-vikrentcar.md) |
| v269 — Temporadas en años bisiestos: Andes lee y escribe como VikRentCar (el 01/03 se iguala al 29/02) | [sync-vikrentcar](sync-vikrentcar.md) |
| v270 — Agentes: ver, cargar y publicar los precios en USD (alcance `pricing:write`) | [api-mcp](api-mcp.md) |
| v271 — Presupuesto: el encabezado muestra los días que se facturan, no las columnas del calendario | [calendario](calendario.md) |
| v272 — Autos de terceros: tarifa por día cargada a mano (precio en Calendario, presupuesto, alta y bot) | [vehiculos](vehiculos.md) |
| v273 — Precios en USD: un solo dólar en toda la web (conversor, PayPal, paso de pago) y aviso de retiros lejanos (andes-sync 1.19.0, mdz-fx 1.1.0) | [sync-vikrentcar](sync-vikrentcar.md) |
| v274 — Reserva: cambiar fecha u horario y extender en el mismo ícono (dos pestañas) | [reservas](reservas.md) |
| v275 — Presupuesto en dólares: precios en USD de Tarifas, traslado y extras con el dólar de precios, pasa a reserva en pesos | [calendario](calendario.md) |
| v276 — Enviar la reserva en dólares por WhatsApp (precio de la reserva con el dólar de precios, es/pt/en) | [reservas](reservas.md) |
| v277 — Reserva en dólares antes de la entrega (pagos con su valor en USD del día) y el ícono $ con pestañas Pagos / Precio y extras / Moneda | [reservas](reservas.md) |
| v278 — Reserva en dólares: wizard de entrega, contrato y acta en US$ (la devolución sigue trabada) | [reservas](reservas.md) |
| v279 — Reserva en dólares: devolución con liquidación y acta en US$, extensiones, condonar saldo y descuento en efectivo | [reservas](reservas.md) |
| v280 — Los empleados pueden cancelar una reserva que no se entregó (antes solo admin) | [reservas](reservas.md) |
| v281 — La garantía en el resumen de pagos de la reserva: dónde entró y si se devolvió; la anotada en la entrega sin cargar en Caja | [reservas](reservas.md) |
| v282 — Turnos de entrega en el bot: tope de 2 entregas por turno de 30 min, aviso de horario lleno y próximo turno libre (sin bloquear el link) | [whatsapp](whatsapp.md) |
| v283 — Reportes: detalle de las pérdidas y sobrantes por arqueo, por cuenta y uno por uno | [caja-cuentas](caja-cuentas.md) |
| v284 — Ayuda con `?` (`HelpTip`) en vez de párrafos fijos: Reportes, Tarifas, Calendario (Leyenda), Pagos y precio, cuentas corrientes y otras intros | [plataforma](plataforma.md) |
| v285 — Menos texto en la entrega/devolución (documentos, conductores, liquidación) y en Configuración, Caja, Bot y otras pantallas | [plataforma](plataforma.md) |
| v286 — Reportes: una sola tarjeta para lo cobrado por cuentas ajenas (sacada «Egresos vía cuentas corrientes», que repetía el número) | [reportes](reportes.md) |
| v287 — Micro-interacciones: cifras tabulares, «Siguiente» señala el campo que falta, tilde animado al confirmar, pestañas deslizantes, sin `window.confirm` | [plataforma](plataforma.md) |
| v288 — Sync: un auto con la devolución vencida ya no deja sin auto a la reserva siguiente (si no hay otra unidad libre) + aviso «El auto todavía no volvió» en el Home y la reserva | [sync-vikrentcar](sync-vikrentcar.md) |
| v289 — Micro-interacciones (2): WhatsApp y verificación al instante, mantener apretado para quitar evidencia, filas borradas que se cierran suave, chip de subida en la entrega | [plataforma](plataforma.md) |
| v290 — Caja (totales y pestañas), nafta de la entrega y Reportes «Por vehículo» bien a 375 px | [plataforma](plataforma.md) |
| v291 — Filas resaltadas al pasar el mouse: todas las tablas (con su columna fija), Caja y Tareas | [plataforma](plataforma.md) |
| v292 — Precio de hoy calculado en el momento (cotizaba mal hasta 15 min después de publicar o de un cambio de temporada) y los precios de cada auto en su ficha | [vehiculos](vehiculos.md) |
| v293 — Hora real de retiro: la entrega avisa si el auto sale antes o después de lo pactado (cobrar las horas de más o no) y el retiro se corrige con el auto entregado | [entrega-devolucion](entrega-devolucion.md) |
| v294 — Calendario: arrastrar con el mouse y barra de desplazamiento también arriba | [calendario](calendario.md) |
| v295 — Corregir el total de una reserva finalizada, solo admin, con motivo y sin cambiar el acta firmada | [reservas](reservas.md) |
| v296 — Descuento opcional también por transferencia a un banco argentino (5%), con el % de cada cuenta | [caja](caja.md) |
| v297 — El Calendario ya no traba la app: las temporadas se calculan una vez por día y por modelo (de unos 6 s a milisegundos) | [calendario](calendario.md) |
| v298 — La bandeja de WhatsApp carga de a 60 chats con «Ver más», sin leer todos los mensajes en cada refresco | [whatsapp](whatsapp.md) |
| v299 — Medios de pago: las cuentas desactivadas van aparte, en «Cuentas desactivadas», y los textos fijos de la pantalla pasan al `?` | [caja-cuentas](caja-cuentas.md) |
| v300 — Más textos fijos al `?`: Configuración (Calendario, General, Correos), Horarios y la ficha de la habitación | [plataforma](plataforma.md) |
| v301 — Menos pedidos de fondo: el Calendario y la bandeja ya no precargan cada ficha en cada refresco, y los agentes que buscan OAuth reciben un 404 corto en vez del login | [plataforma](plataforma.md) |
| v302 — Caja abre en la mitad del tiempo: consultas a la vez y la lista del buscador se pide recién al usarlo | [caja](caja.md) |
| v303 — Configuración y Nube abren sin esperar el recorrido de R2, y el aviso de sonido de WhatsApp ya no cuenta todos los mensajes | [plataforma](plataforma.md), [whatsapp](whatsapp.md) |
| v304 — El descuento de una cuenta propia (−10% efectivo, −5% transferencia) es siempre opcional: se marca con la casilla al cargar el pago | [caja](caja.md) |
| v305 — Fotos en miniatura (la entera, al tocar), guardadas 7 días en el navegador, y la entrega ya no vuelve a bajar lo recién subido | [entrega-devolucion](entrega-devolucion.md) |
| v306 — El descuento de una cuenta de asociado también es opcional: se marca con la casilla al cargar el pago, como en las propias | [caja](caja.md) |
| v307 — Etiquetas de WhatsApp con Haiku 5.5, 30 s de espera y sin IA para «gracias» u «ok» | [whatsapp](whatsapp.md) |
