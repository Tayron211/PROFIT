# PROFIT · Plataforma de entrenamiento personal

Aplicación multiplataforma (**Web / PWA**, **Android** e **iOS**) para entrenadores y alumnos. Combina una interfaz **Grafito Puro & Coral Ember** con **Liquid Glass**, **Bootstrap 5** (sin Tailwind CSS), demostraciones 3D interactivas (**Three.js**), catálogo animado en español (**1,323 ejercicios**), mapa anatómico interactivo giratorio (**89 regiones**), seguimiento de nutrición, cardio, recuperación, progreso y mensajería bidireccional.

- **Despliegue en vivo:** `https://profit-pe.pages.dev`
- **Roles:** Entrenador (administrador) y Alumno (RBAC)

---

## Apartados de la aplicación

### 1. Experiencia de entrada
- **Bienvenida (`welcome-stage`):** portada a pantalla completa con transición limpia al acceso.
- **Inicio de sesión:** tarjeta Liquid Glass plana con control de acceso por rol (Coach / Alumno).
- **Cuestionario inicial (`onboarding.js`):** 5 pasos que configuran nivel, objetivo, días por semana, equipo y peso objetivo, generando automáticamente un plan personalizado y sincronizando metas en *Alimentación*, *Ejercicios* y *Progreso*.

### 2. Entrenamiento y catálogo
- **Mi rutina (Alumno):** banner dinámico de la rutina activa asignada por el coach, tarjeta **`Tu plan activo`**, check-in de **Asistencia hoy**, checklist de ejercicios con pesos centrados, vista previa móvil desplegable en tarjeta única, temporizador de descanso con notificación push y alerta sonora, acceso a **entrenamiento libre (`+ Libre`)** y botón para **finalizar y notificar al coach**.
- **Panel / Alumnos / Rutinas (Coach):** indicadores en tiempo real, alta de alumnos, asignación de rutinas diarias con notas y alertas de sesiones completadas.
- **Ejercicios (`34` guiados en 3D + `1,323` animados):**
  - **25 modelos `.glb` reales** de OpenGym3D + **9 máquinas de gimnasio 3D** construidas en WebGL (`machine3d.js`) sobre maniquí anatómico articulado con pintado dinámico de músculos.
  - Miniaturas `640×640` renderizadas en WebGL con fondo de estudio uniforme (`#bfc5cb`), sin costuras ni sombras de pared curva.
  - Catálogo animado en español con barra compacta de **buscador + 3 selectores Liquid Glass** (`Equipo`, `Zona`, `Tipo`) y botón `Limpiar`.

### 3. Anatomía, cardio y bienestar
- **Cuerpo (`anatomy.js`):** diagrama anatómico de **una sola vista con líneas indicadoras clicables** y botón **Girar a vista trasera / frontal** (89 regiones musculares), conectado directamente a ejercicios recomendados y **Recuperación activa**.
- **Cardio:** cronómetro de precisión con centésimas, modalidad (*Exterior* / *Cinta*), píldora flotante minimizable al navegar por otras pestañas, historial con ritmo y sincronización de `kcal activas` con **Nutrición** y **Progreso**.
- **Nutrición (Alimentación diaria):** buscador de alimentos, diario del día, registro rápido de hidratación (`−` / `+ 250ml`), batido de proteína y balance calórico en vivo con barras por macronutriente.
- **Recuperación activa:** estado muscular calculado según tus rutinas completadas y protocolos guiados con temporizador y audio.

### 4. Seguimiento, logros y comunicación
- **Progreso (con selector elástico `Resumen` | `Logros`):**
  - Resumen conectado de rutinas listas, cardio, agua y recuperación.
  - Planificador semanal, mapa de constancia de 12 semanas, **gráfico SVG suave (Bézier)** de peso corporal con línea de meta, calculadora de discos olímpicos y calculadora de `1RM`.
  - **16 logros y medallas** con tooltips de requisitos.
- **Mensajes:** chat bidireccional Coach ↔ Alumno con contador de no leídos.
- **Menú de perfil simplificado:** *Mi perfil* (incluye `Editar mi plan`), *Mensajes*, *Progreso*, *Modo oscuro/claro* y *Cerrar sesión*.

---

## Arquitectura

```text
┌────────────────────────────────────────────────────────────────┐
│                  Frontend (SPA estática / PWA)                 │
│  Bootstrap 5.3 + app.css (Grafito & Coral Ember + Liquid Glass)│
│  Three.js 0.170 (visor 3D + generador de miniaturas 640×640)   │
│  BodyMuscles SVG (89 regiones) + Chart SVG Bézier + Lucide     │
│  Cloudflare Pages (_headers CSP/HSTS + _redirects SPA)         │
└───────────────────────────────┬────────────────────────────────┘
                                │ REST / SSE (o fallback localStorage)
┌───────────────────────────────▼────────────────────────────────┐
│             Backend opcional Rust (Axum + Tokio + SSE)         │
│  src/main.rs · auth.rs · models.rs · state.rs · routes.rs      │
│  Wrapper móvil / escritorio: src-tauri/ (Tauri 2)              │
└────────────────────────────────────────────────────────────────┘
```

- **Hosting estático (producción):** Cloudflare Pages (`static/`), con cabeceras de seguridad (`_headers`) y fallback SPA (`_redirects`).
- **Persistencia en cliente:** `localStorage` + `BroadcastChannel` para sincronización entre pestañas cuando opera sin servidor Rust.
- **Persistencia en servidor:** API REST + `GET /api/events` (SSE) en Rust cuando se ejecuta con `cargo run`.

---

## Estructura y archivos usados

```text
PROFIT/
├── .gitignore                      # Excluye APKs de referencia, target/, .wrangler/ y temporales
├── Cargo.toml                      # Dependencias Rust (Axum, Tokio, Serde, Tower-HTTP)
├── README.md                       # Documentación completa del proyecto
├── src/                            # Backend Rust (Axum + Tokio + SSE)
│   ├── main.rs                     # Arranque HTTP, archivos estáticos y SSE
│   ├── auth.rs                     # Autenticación y sesiones
│   ├── models.rs                   # Tipos de dominio (usuarios, rutinas, ejercicios, asignaciones)
│   ├── state.rs                    # Estado persistente JSON y canal broadcast
│   └── routes.rs                   # Endpoints REST (/api/*)
├── src-tauri/                      # Empaquetado nativo Tauri 2 (Android / iOS / escritorio)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/main.rs
└── static/                         # Aplicación Web / PWA desplegada en Cloudflare Pages
    ├── index.html                  # Shell principal, importmap Three.js, modales y scripts
    ├── manifest.json               # Configuración PWA (ícono SVG, tema #090a0d)
    ├── _headers                    # Cabeceras de seguridad Cloudflare (CSP, HSTS, XFO, caché)
    ├── _redirects                  # Fallback SPA (/* -> /index.html 200)
    ├── css/
    │   └── app.css                 # Sistema de diseño Grafito & Coral Ember + Liquid Glass
    ├── data/
    │   └── gifs-es.json            # Catálogo compactado de 1,323 ejercicios animados en español
    ├── js/
    │   ├── anatomy.js              # Mapa corporal giratorio con líneas guía y 89 regiones
    │   ├── animations.js           # Tarjetas 3D e hidratación de miniaturas WebGL
    │   ├── api.js                  # Cliente REST/SSE con respaldo en localStorage
    │   ├── app.js                  # Router SPA, vistas Coach/Alumno, estado y eventos
    │   ├── body-muscles.umd.min.js # Geometría SVG anatómica (frontal y trasera)
    │   ├── chat.js                 # Mensajería bidireccional Coach ↔ Alumno
    │   ├── data.js                 # Base inicial de usuarios, rutinas y ejercicios guiados
    │   ├── gymmane-data.js         # Catálogo nutricional, protocolos de recuperación y logros
    │   ├── gymmane-features.js     # Lógica de nutrición, recuperación y medallas
    │   ├── gymwp-features.js       # Plan activo, fatiga muscular, técnicas y entrenamiento libre
    │   ├── machine3d.js            # 9 máquinas de gimnasio 3D animadas + miniaturas 640×640
    │   ├── myworkouts-features.js  # Asistencia, cardio, temporizador con push/audio y partículas
    │   ├── onboarding.js           # Cuestionario inicial de 5 pasos y generador de plan
    │   ├── opengym-tools.js        # Gráfico SVG Bézier, heatmap 12 sem, discos y 1RM
    │   ├── repdb-library.js        # Buscador y filtros desplegables del catálogo animado
    │   ├── ui-widgets.js           # Selectores Liquid Glass (portal fixed) y calendario propio
    │   └── viewer3d.js             # Visor Three.js interactivo (.GLB/.FBX) + ProfitGlbThumbs
    └── assets/
        ├── profit-icon.svg         # Logo vectorial "Pulso y Pico" (favicon e ícono PWA)
        ├── sentadilla.jpg          # Fondo de pantalla de bienvenida
        ├── 3d/                     # 25 modelos .glb de OpenGym3D + miniaturas .png de respaldo
        └── gymmane/                # Fuentes locales (Anton, Archivo, Instrument Serif, Space Mono),
                                    # iconos de medallas, recuperación, nutrición y audio rest_over.wav
```

---

## Auditoría de seguridad y depuración aplicada

- **Análisis estático de código (`static/`):**
  - `eval` / `new Function`: **0**
  - `document.write`: **0**
  - Secretos, claves o tokens hardcodeados: **0**
  - Enlaces `http://` inseguros (no locales): **0**
  - `target="_blank"` sin `rel`: **0**
  - `console.log` residuales: **0**
- **Endurecimiento en Cloudflare Pages (`static/_headers`):**
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `Content-Security-Policy` ajustada exclusivamente a orígenes requeridos (`cdn.jsdelivr.net`, `unpkg.com`, `fonts.googleapis.com`, `fonts.gstatic.com`, `raw.githubusercontent.com`).
- **Depuración de archivos innecesarios:**
  - Eliminados **60 archivos gráficos obsoletos sin referencia** (**4.11 MB**): carpeta `static/assets/exercises/` (56 `.jpg` antiguos), `static/assets/press-banca.jpg` y 3 `peek-*.webp` sin uso.
  - Excluidos mediante `.gitignore` los APK locales de referencia (`*.apk`, ~122.8 MB) para mantener el repositorio limpio y ligero.
  - Eliminado código redundante de reglas CSS (`backdrop-filter`, `will-change` en contenedores con texto, restos de paleta verde/amarilla antigua).

> **Nota de seguridad:** Al desplegarse como aplicación estática con cuentas de demostración en el cliente, no almacenes datos sensibles reales ni contraseñas de producción en `localStorage`. Para uso productivo multiusuario, activa el backend Rust (o un Worker con base de datos y hashes Argon2/bcrypt).

---

## Ejecutar localmente

### Solo Frontend (vista rápida)
Sirve la carpeta `static/` con cualquier servidor HTTP local (por ejemplo `python -m http.server 8090` dentro de `static/`).

### Con Backend Rust
```powershell
cargo run --release
```

### Despliegue en Cloudflare Pages
```powershell
wrangler pages deploy static --project-name=profit-pe
```

---

## Atribución de datos y modelos
- Exercise data by [RepDB](https://repdb.co) (`RepDB/exercise-dataset`) y catálogo animado en español `JahelCuadrado/ExerciseGymGifsDB`.
- 3D exercise animations by [OpenGym3D](https://github.com/AssiamahS/opengym3d) (MIT / CC0).
