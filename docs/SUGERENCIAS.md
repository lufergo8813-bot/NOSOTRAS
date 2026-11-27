# Mejoras — estado

## Implementadas (versión 2)

| Mejora | Dónde está |
|---|---|
| Notificaciones push con la app cerrada | Ajustes → Avisos · `supabase/functions/daily-digest` · `supabase/cron.sql` |
| Sincronizar pagos y tareas con el calendario | Ajustes → Calendario · `supabase/functions/calendar` |
| Tareas recurrentes | Formulario de tarea → “Se repite” |
| Resumen de gastos fijos | Pagos → Resumen |
| Plantillas de obligaciones (Colombia y general) | Pagos → Plantillas · `js/templates.js` |
| Resumen semanal | Inicio → “Esta semana” y aviso push de los domingos |
| Lista de compras compartida | Compras |

## Descartada

- **Comprobantes adjuntos** (foto/PDF del recibo): descartada por decisión de las usuarias.

## Pendientes de validar

| Mejora | Por qué | Esfuerzo |
|---|---|---|
| Entrar con Google | Evita contraseñas; se configura en Supabase y Google Cloud. | Bajo |
| Respaldo automático semanal | Copia de los datos además de la exportación manual (podría ir en la misma función programada). | Bajo |
| Correo con el resumen semanal | Para quien prefiera correo a notificaciones; requiere un servicio de envío (p. ej. Resend). | Medio |
