# Nosotras 💜

Aplicación para organizar el hogar en pareja: **tareas y pendientes** con prioridad, responsable y fecha límite (con **pasos** y **notas** que cualquiera de las dos puede agregar), y **recordatorios de pagos**: impuestos, servicios, obligaciones, seguros y mantenimientos, con repetición automática e historial.

- Funciona en **computador y celular** (se instala como app desde el navegador, sin tiendas).
- **Ambas ven lo mismo** y los cambios aparecen al instante en todos los dispositivos.
- Gratis: se publica en GitHub Pages y usa el plan gratuito de Supabase.

| Inicio | Tareas | Detalle de tarea | Pagos |
|---|---|---|---|
| Vencidas, para hoy, próximos 7 días, total por pagar del mes y cómo va cada una | Filtros por responsable, estado, prioridad y búsqueda; agrupadas por urgencia | Estado, prioridad, responsable, fecha, pasos con progreso y notas | Vencidos / próximos / al día, “Pagado” con deshacer, historial |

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

Después, en **Ajustes → Avisos → Activar avisos** en cada dispositivo.

---

## 3. Cómo funcionan los recordatorios y avisos

- Cada recordatorio tiene **próximo vencimiento**, **repetición** (semanal, quincenal, mensual, bimestral, trimestral, semestral, anual o una sola vez) y **días de anticipación** para avisar.
- **Marcar como pagado** guarda el pago en el historial (valor, fecha, quién pagó, referencia) y mueve el vencimiento al siguiente periodo. Hay **Deshacer** por si fue un error. Un pago del día 31 se mantiene en fin de mes (no “se corre” al 28).
- Los de **una sola vez** se archivan al pagarse.
- **Avisos del sistema:** al abrir la app, cada dispositivo notifica (una vez al día) las tareas vencidas o para hoy y los pagos dentro de su ventana de aviso que le corresponden a esa persona o a ambas.
- ⚠️ **Limitación actual:** si nadie abre la app, no llegan avisos. La solución es la mejora n.º 1 de [`docs/SUGERENCIAS.md`](docs/SUGERENCIAS.md) (notificaciones push con la app cerrada).

## 4. Seguridad y datos

- **Row Level Security (RLS):** cada usuaria solo puede leer/escribir datos de su propio hogar. Verificado con pruebas en Postgres (otra cuenta no ve ni modifica nada, no puede unirse a un hogar completo).
- Solo las usuarias con sesión iniciada tienen permisos; la clave anónima sin sesión no puede leer tablas.
- **Respaldo:** Ajustes → **Exportar respaldo (JSON)**. Recomendado una vez al mes.
- **Plan gratuito de Supabase:** un proyecto se **pausa si no tiene actividad durante 1 semana**. Con uso normal no pasa; si ocurre, se reactiva desde el panel de Supabase (**Resume project**) sin perder datos.

## 5. Estructura del proyecto

```
index.html              Punto de entrada
manifest.webmanifest    Datos para instalar como app (PWA)
sw.js                   Service worker: funciona sin conexión y avisos
css/styles.css          Estilos (claro/oscuro, móvil y escritorio)
js/config.js            ← Aquí van la URL y la clave de Supabase
js/app.js               Interfaz: vistas, formularios y acciones
js/utils.js             Fechas, recurrencias, formato de moneda
js/notify.js            Avisos del sistema
js/icons.js             Íconos SVG
js/store/base.js        Lógica común (pagar, deshacer, completar tareas)
js/store/local.js       Modo demo (localStorage)
js/store/supabase.js    Modo sincronizado (Supabase + tiempo real)
supabase/schema.sql     Tablas, seguridad RLS, funciones y tiempo real
tests/utils.test.js     Pruebas de fechas y recurrencias (npm test)
docs/SUGERENCIAS.md     Mejoras propuestas, pendientes de validar
```

Sin dependencias ni compilación: HTML, CSS y JavaScript estándar. La única librería externa es `@supabase/supabase-js`, que se carga desde CDN solo en modo sincronizado.

## 6. Mantenimiento

- **Pruebas:** `npm test` (requiere Node 18+).
- **Publicar cambios:** al modificar archivos, sube el número de `CACHE` en `sw.js` (p. ej. `nosotras-v2`) para que los celulares descarguen la versión nueva.
- **Cambiar el esquema:** `schema.sql` se puede ejecutar de nuevo sin perder datos (crea solo lo que falta y reemplaza políticas/funciones).
