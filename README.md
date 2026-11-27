# Nosotras 💜

Aplicación para organizar el hogar en pareja: **tareas y pendientes** con prioridad, responsable y fecha límite (con **pasos** y **notas** que cualquiera de las dos puede agregar), y **recordatorios de pagos**: impuestos, servicios, obligaciones, seguros y mantenimientos, con repetición automática e historial.

- Funciona en **computador y celular** (se instala como app desde el navegador, sin tiendas).
- **Ambas ven lo mismo** y los cambios aparecen al instante en todos los dispositivos.
- Gratis: se publica en GitHub Pages y usa el plan gratuito de Supabase.

| Sección | Qué hace |
|---|---|
| **Inicio** | Vencidas, para hoy, próximos 7 días, total por pagar del mes y resumen de la semana (pagado, por pagar, lista de compras, lo que completó cada una). |
| **Tareas** | Prioridad, responsable, fecha, pasos con progreso y notas. **Tareas que se repiten**: al completarlas se crea la siguiente con los mismos pasos. |
| **Pagos** | Vencidos / próximos / al día, “Pagado” con deshacer, historial. **Plantillas** de obligaciones (Colombia o general) y **Resumen** de gastos fijos: equivalente mensual, por categoría, proyección de 3 meses y pagado por mes. |
| **Compras** | Lista compartida en tiempo real: agregar varias cosas separadas por coma, marcar como comprado, quitar lo comprado. |
| **Ajustes** | Perfil, hogar, invitación, **avisos push con la app cerrada** (diario + resumen de los domingos), **calendario** (enlace que se actualiza solo o archivo .ics), tema, respaldo. |

---

## 1. Probarla en 1 minuto (modo demo)

Sin configurar nada, la app arranca en **modo demo** con datos de ejemplo guardados solo en ese navegador.

```bash
# dentro de la carpeta del proyecto
python -m http.server 8080        # o: npm start
```

Abre <http://localhost:8080>. En **Ajustes → Modo demo** puedes “ver la app como” tu pareja para probar ambos lados.

> No funciona abriendo `index.html` con doble clic: los navegadores bloquean los módulos JavaScript en `file://`. Usa el comando anterior o la extensión *Live Server* de VS Code.

## 2. Activar la sincronización (≈10 minutos, una sola vez)

### 2.1 Crear la base de datos en Supabase
1. Crea una cuenta en <https://supabase.com> → **New project** (plan Free). Guarda la contraseña de la base de datos en un lugar seguro.
2. Menú **SQL Editor → New query** → pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) → **Run**. Debe terminar en “Success”.
3. Menú **Authentication → Sign In / Providers → Email**: déjalo activado.
   - Si prefieren no tener que confirmar el correo al registrarse, desactiva **Confirm email** (más simple; menos seguro si alguien conoce la URL y tu correo). Recomendado: dejarlo activado.

### 2.2 Conectar la app
1. Menú **Project Settings → API** (o **Data API**): copia **Project URL** y la clave **anon / public** (también llamada *publishable*).
2. Pégalas en [`js/config.js`](js/config.js):
   ```js
   window.APP_CONFIG = {
     supabaseUrl: 'https://xxxx.supabase.co',
     supabaseAnonKey: 'eyJhbGciOi...',
   };
   ```
   La clave *anon* es pública por diseño; la seguridad la dan las políticas RLS del esquema. **Nunca** uses la clave `service_role` / `secret`.

### 2.3 Publicar la app (GitHub Pages)
1. Sube este repositorio a GitHub (puede ser privado si tienen GitHub Pro; si no, público — los datos NO están en el repositorio, están en Supabase).
   ```bash
   git remote add origin https://github.com/TU_USUARIO/nosotras-app.git
   git push -u origin main
   ```
2. En GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** → Save.
3. En 1–2 minutos tendrás una URL como `https://TU_USUARIO.github.io/nosotras-app/`.
4. Vuelve a Supabase → **Authentication → URL Configuration** → en **Site URL** pon esa URL (así los correos de confirmación y de “olvidé mi contraseña” abren la app).

Alternativas igual de válidas: Netlify, Vercel o Cloudflare Pages (arrastrar la carpeta; no requiere compilación).

### 2.4 Primer uso
1. **Tú:** abre la URL → **Crear cuenta** → escribe tu nombre → **Crear nuestro hogar**.
2. **Ajustes → Nuestro hogar**: copia el **código de invitación** y envíaselo.
3. **Tu pareja:** abre la URL → **Crear cuenta** → **Unirme con código**.
4. Listo: ambas ven lo mismo. Un hogar admite **máximo 2 personas**.

### 2.5 Instalar en celular y computador
- **iPhone:** Safari → botón Compartir → **Agregar a inicio**.
- **Android:** Chrome → menú ⋮ → **Instalar app**.
- **Computador:** Chrome/Edge → ícono de instalar en la barra de direcciones.

Después, en **Ajustes → Avisos**, activa los avisos en cada dispositivo (requiere la sección 2.6).

### 2.6 Avisos con la app cerrada y calendario por suscripción (≈15 minutos)

Sin este paso la app funciona, pero solo avisa cuando alguna la abre. Con este paso, Supabase revisa cada hora y envía a cada celular, a la hora que elijan, lo vencido, lo de hoy y los pagos próximos; los domingos, además, el resumen de la semana.

Necesitas **Node.js 18 o superior** en el computador. Los comandos `npx supabase …` descargan la herramienta oficial de Supabase en el momento; no requieren Docker.

1. **Generar las claves** (una sola vez), desde la carpeta del proyecto:
   ```bash
   node scripts/generar-claves-vapid.mjs
   ```
   Muestra `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `CRON_SECRET`. Guárdalas en tu gestor de contraseñas. **La privada y el CRON_SECRET nunca van al repositorio.**
2. Pega **solo la pública** en [`js/config.js`](js/config.js) → `vapidPublicKey`.
3. **Desplegar las funciones del servidor** (`TU_REF` es el código que aparece en la URL del panel: `supabase.com/dashboard/project/TU_REF`):
   ```bash
   npx supabase login
   npx supabase link --project-ref TU_REF
   npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... CRON_SECRET=... VAPID_SUBJECT=mailto:tu-correo@ejemplo.com
   npx supabase functions deploy daily-digest --no-verify-jwt --use-api
   npx supabase functions deploy calendar --no-verify-jwt --use-api
   ```
4. **Actualizar la base de datos:** vuelve a ejecutar [`supabase/schema.sql`](supabase/schema.sql) en el SQL Editor (agrega las tablas nuevas sin borrar datos).
5. **Programar los avisos:** abre [`supabase/cron.sql`](supabase/cron.sql), reemplaza los 2 valores marcados (URL del proyecto y CRON_SECRET), pégalo en el SQL Editor y ejecútalo.
6. Sube los cambios a GitHub (`git push`) para publicar la nueva versión.
7. En **cada** celular y computador: **Ajustes → Avisos → Activar avisos en este dispositivo** → **Enviar aviso de prueba**.
   - **iPhone:** solo funciona con la app instalada en la pantalla de inicio (iOS 16.4 o superior) y abierta desde allí.
8. Elijan la **hora del aviso** y su **zona horaria** en la misma sección. Cada una decide si quiere el aviso diario y el resumen semanal.

**Calendario:** en **Ajustes → Calendario** aparece un enlace privado. Agrégalo en Google Calendar, iPhone/Mac u Outlook y los pagos (con su repetición) y las tareas con fecha aparecen solos. Si el enlace se comparte por error, se genera uno nuevo desde ahí. También pueden descargar un archivo `.ics` (funciona incluso en modo demo), que trae alarmas pero no se actualiza.

**Si algo no llega:** en el SQL Editor, `select * from cron.job_run_details order by start_time desc limit 10;` muestra si el cron corre, y en el panel **Edge Functions → daily-digest → Logs** se ve qué se envió.

---

## 3. Cómo funcionan los recordatorios y avisos

- Cada recordatorio tiene **próximo vencimiento**, **repetición** (semanal, quincenal, mensual, bimestral, trimestral, semestral, anual o una sola vez) y **días de anticipación** para avisar.
- **Marcar como pagado** guarda el pago en el historial (valor, fecha, quién pagó, referencia) y mueve el vencimiento al siguiente periodo. Hay **Deshacer** por si fue un error. Un pago del día 31 se mantiene en fin de mes (no “se corre” al 28).
- Los de **una sola vez** se archivan al pagarse.
- **Avisos del sistema:** al abrir la app, cada dispositivo notifica (una vez al día) las tareas vencidas o para hoy y los pagos dentro de su ventana de aviso que le corresponden a esa persona o a ambas.
- **Avisos push (sección 2.6):** llegan con la app cerrada, a la hora elegida y en la zona horaria del hogar. Cada aviso se envía una sola vez por día y persona aunque la función se ejecute dos veces. Si un dispositivo desinstala la app, su registro se borra solo.
- Los dispositivos con avisos push activos no repiten esos avisos al abrir la app.

## 4. Seguridad y datos

- **Row Level Security (RLS):** cada usuaria solo puede leer/escribir datos de su propio hogar. Verificado con pruebas en Postgres (otra cuenta no ve ni modifica nada, no puede unirse a un hogar completo).
- Solo las usuarias con sesión iniciada tienen permisos; la clave anónima sin sesión no puede leer tablas.
- **Avisos push:** el contenido va cifrado de extremo a extremo hasta el navegador (estándar Web Push, RFC 8291); la clave privada VAPID solo existe en los secretos de Supabase.
- **Calendario:** el enlace usa un código aleatorio de 128 bits por hogar; se puede regenerar.
- **Respaldo:** Ajustes → **Exportar respaldo (JSON)**. Recomendado una vez al mes.
- **Plan gratuito de Supabase:** un proyecto se **pausa si no tiene actividad durante 1 semana**. Con uso normal no pasa; si ocurre, se reactiva desde el panel de Supabase (**Resume project**) sin perder datos.

## 5. Estructura del proyecto

```
index.html              Punto de entrada
manifest.webmanifest    Datos para instalar como app (PWA)
sw.js                   Service worker: funciona sin conexión y avisos
css/styles.css          Estilos (claro/oscuro, móvil y escritorio)
js/config.js            ← URL y clave de Supabase + clave pública VAPID
js/app.js               Interfaz: vistas, formularios y acciones
js/notify.js            Avisos del sistema y suscripción push
js/templates.js         Plantillas de obligaciones por país
js/icons.js             Íconos SVG
js/utils.js             Re-exporta las utilidades compartidas
js/store/base.js        Lógica común (pagar, deshacer, tareas recurrentes, compras)
js/store/local.js       Modo demo (localStorage)
js/store/supabase.js    Modo sincronizado (Supabase + tiempo real)
supabase/schema.sql     Tablas, seguridad RLS, funciones y tiempo real
supabase/cron.sql       Programación horaria de los avisos (pg_cron)
supabase/config.toml    Configuración de despliegue de las funciones
supabase/functions/
  daily-digest/         Aviso diario y resumen semanal (push)
  calendar/             Calendario por suscripción (.ics)
  _shared/              Código compartido app/servidor: fechas, Web Push, mensajes, .ics
scripts/generar-claves-vapid.mjs   Genera las claves de los avisos push
tests/                  Pruebas (npm test): fechas, cifrado Web Push (vector RFC 8291), avisos, calendario
docs/SUGERENCIAS.md     Estado de las mejoras
```

Sin dependencias ni compilación: HTML, CSS y JavaScript estándar. La única librería externa es `@supabase/supabase-js`, que se carga desde CDN solo en modo sincronizado. El archivo `.nojekyll` es necesario para que GitHub Pages publique la carpeta `_shared`.

## 6. Mantenimiento

- **Pruebas:** `npm test` (requiere Node 18+).
- **Publicar cambios:** al modificar archivos, sube el número de `CACHE` en `sw.js` (hoy `nosotras-v2`) para que los celulares descarguen la versión nueva.
- **Cambiar las funciones del servidor:** repite los comandos `npx supabase functions deploy …` de la sección 2.6.
- **Cambiar el esquema:** `schema.sql` se puede ejecutar de nuevo sin perder datos (crea solo lo que falta y reemplaza políticas/funciones).
