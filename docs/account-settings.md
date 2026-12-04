# Tu cuenta: preferencias del negocio y ayuda

## Entrega

La pantalla conserva perfil, correo, fotografías, equipo por UUID, seguridad, notificaciones y enlaces legales. Añade navegación horizontal con iconos, breadcrumb, formularios con estados de foco/error, preferencias del negocio y chat de ayuda.

`businesses.language` es la fuente de verdad del idioma; los metadatos personales antiguos no se consultan ni se escriben para el idioma. El catálogo `src/i18n/account.ts` prepara español, inglés, portugués, francés, italiano, alemán, neerlandés y criollo haitiano y traduce la navegación y los campos principales al idioma guardado. Esto no es una traducción completa de toda la aplicación: las explicaciones, FAQ y otros módulos siguen en español.

Moneda y zona horaria se guardan en sus columnas existentes. El propietario puede cambiar el país mediante un catálogo ISO de 249 países y territorios con búsqueda; el rol sigue siendo de solo lectura. El mismo catálogo está disponible en onboarding. Se conserva la zona guardada; si no existe se usa la del dispositivo. Los offsets se calculan para la fecha actual y respetan horario de verano. Cambiar moneda no convierte cantidades históricas.

## Base de datos y función

Migración: `supabase/migrations/20261203212547_account_preferences_and_help.sql`.

- Añade `businesses.language`, sin renombrar columnas ni tablas.
- Política restrictiva de UPDATE: solo propietario.
- Trigger adicional para impedir que RPCs SECURITY DEFINER permitan a administradores eludir esta regla; valida idioma, formato de moneda y zona IANA.
- Tabla privada de cuotas de ayuda y RPC autenticada; 30 consultas por usuario por hora. No se guardan conversaciones de ayuda.

Función desplegada: `cuadralo-help`, JWT obligatorio más validación con `getUser`, pertenencia al negocio comprobada. Solo recibe preguntas y el idioma, no consulta inventario, ventas ni datos personales. No ejecuta acciones. Límite de cuerpo 24 KB, 8 mensajes de 2.000 caracteres, 500 tokens de salida y timeout de 25 segundos. OpenAI usa `store:false`. Los mensajes se transmiten al proveedor y no deben contener secretos.

La función usa exclusivamente secretos de servidor `OPENAI_API_KEY` o el existente `OPENAI_API`, con `gpt-4.1-mini`. No se incorporan claves al cliente. Si el proveedor falla, la interfaz conserva la pregunta y ofrece soporte.

## Validación

- `npm run lint` (frontend; funciones Deno se separan de TypeScript del navegador).
- `npm run build`.
- `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=test-key npx bun test`: 21 pruebas (incluye los ocho idiomas y los 249 países y territorios).
- Pruebas PostgreSQL: edición del propietario, rechazo de administrador y terceros, rechazo mediante RPC privilegiada, idioma y zona inválidos, cuota, reinicio de cuota y bloqueo anónimo.
- Verificación en Supabase: columna, política restrictiva, trigger, RLS y revocación anónima.
- Endpoint desplegado sin sesión: HTTP 401.

Pendiente de validación manual con sesión real: respuesta del proveedor y guardado desde la interfaz. No se dispone de una sesión del usuario para probar ese recorrido. La prueba visual automatizada no pudo ejecutarse porque el Chromium de este entorno no tiene binario y la descarga fue rechazada por la red.

## Riesgos observados

- Supabase advierte que está desactivada la protección contra contraseñas filtradas: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- Siete RPCs preexistentes SECURITY DEFINER son ejecutables por usuarios autenticados. Esta advertencia requiere revisar sus autorizaciones según cada operación; no demuestra por sí sola una vulnerabilidad. Esta entrega cubre la edición de preferencias por onboarding. Guía: https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable
- La tabla privada de cuotas tiene RLS sin políticas y privilegios directos revocados intencionalmente: solo la función controlada puede acceder.
- El límite es por usuario, no un presupuesto global del proveedor. Un administrador debe configurar los límites de gasto del proveedor según su operación.

## Archivos

- `src/screens/ProfileScreen.tsx`
- `src/components/account/HelpChat.tsx`
- `src/i18n/account.ts`
- `src/repositories/businessRepository.ts`
- `src/types/cuadralo.ts`
- `supabase/functions/cuadralo-help/index.ts`
- `supabase/migrations/20261203212547_account_preferences_and_help.sql`
- `tests/account_preferences.test.ts`
- `tests/security_and_onboarding.test.ts` (mock corregido: update en lugar de upsert)
- `tsconfig.json`
- `docs/account-settings.md`

Ampliación aplicada: `supabase/migrations/20261203213910_expanded_languages.sql`, actualiza la validación de idioma y el trigger sin renombrar columnas. Catálogo: `src/i18n/countries.ts`.
