# CRM de Veedurías

CRM para hacer seguimiento a las **veedurías de José Manuel Vargas**. Cada derecho de petición es **un caso**, con su entidad, radicado, plazo, responsable, correos, documentos del Drive e historial.

Hecho en **TypeScript** (React en la pantalla, Node en el servidor) con base de datos **SQL** (SQLite, ver `sql/esquema.sql`).

## Quién puede hacer qué

| | Veedor | Admin |
|---|---|---|
| Ver, buscar y ordenar casos; crear casos | Sí | Sí |
| Cambiar un caso | Solo los suyos | Todos |
| Tomar casos sin responsable | Sí; los que tienen la skill del tema van primero | Sí |
| Asignar casos a otra persona | No | Sí |
| Crear veedores y admins, poner o quitar skills | No | Sí |
| Ver métricas y vincular correos o archivos sueltos | No | Sí |

Los permisos se comprueban en el servidor (`servidor/api.ts`), no solo en la pantalla.

**Prioridad por skill:** si un caso tiene un tema que es skill de algún veedor activo, solo esas personas (o un admin) lo pueden tomar.

**Plazos:** se cuentan en días hábiles de Colombia, sin festivos, desde la última actuación: 15 por defecto, 10 para documentos y 30 para consultas (Ley 1755 de 2015).

**Casos repetidos:** el sistema une solo lo seguro (mismo radicado y entidad, archivo dentro de la carpeta del caso, o el mismo problema reportado en la app a menos de 150 m y 60 días). Lo que solo se parece queda en la sección «Repetidos» de cada caso para que lo decida una persona. También se puede unir y separar a mano. Nada se borra y todo queda en el registro (en Análisis, junto con lo que más se repite). Reglas en `servidor/unir.ts`.

**Mapa:** cada caso aparece en el lugar que nombra su asunto, en su localidad o en la sede de la entidad. El punto se puede corregir en cada caso. Mapa y coordenadas: © colaboradores de OpenStreetMap.

**Usuarios nuevos:** se crean cuando un admin escribe el código que llega a los correos de confirmación.

**Seguimiento:** cada caso puede tener una fecha de seguimiento. Los correos fijos de `para` reciben el recordatorio. El recordatorio sale solo el día anterior desde las 7 a. m., si el servidor está encendido y el correo está conectado; también se puede enviar a mano o abrir en Gmail.

**Avisos en el computador:** cada persona los activa en «Procesos», en Windows o Mac. Llegan una vez, el día anterior a la fecha de seguimiento desde las 7 a. m., aunque la página esté cerrada. En el Mac donde corre el CRM también los puede mandar el propio sistema, con `"avisos_mac": true` en `conexiones.json`. Para que el CRM arranque solo en ese Mac: `node conectores/autoinicio.ts poner` (y `quitar` para deshacerlo).

**Para varios computadores** debe haber un solo CRM en internet, con `CRM_URL=https://…` y `CRM_ESCUCHAR=0.0.0.0`, y la carpeta de datos en un disco que no se borre. No instales una copia en cada computador: cada una tendría casos distintos.

## Los datos van aparte del código

La base, el tracker y las contraseñas quedan fuera (`.gitignore`). La copia diaria va a **otro repositorio, privado**; el CRM no la guarda si ese repositorio es público.

```bash
python3 -I importar/extraer.py tracker.xlsx datos.json enlaces.json
node importar/importar.ts datos.json crm.sqlite "Nombre" usuario entrada-admin.txt
node importar/ubicar.ts crm.sqlite
node importar/admin.ts crm.sqlite "Otro admin" usuario2 entrada-usuario2.txt
```

**Copia diaria:** con `respaldo` en `conexiones.json`, el CRM guarda cada día sus datos en SQL en la carpeta de un repositorio **privado**. No copia contraseñas ni sesiones, y no deja copia en el computador. Para recuperarla: `node importar/restaurar.ts crm.sql crm.sqlite claves-nuevas.txt`.

## Conexiones

Van en `conexiones.json`, junto a la base y fuera del repositorio. Lo que falte simplemente queda apagado.

```json
{
  "app": "https://…/datos/reportes.json",
  "drive": { "url": "https://script.google.com/macros/s/…/exec", "clave": "la misma CLAVE del conector" },
  "correo": { "usuario": "cuenta@gmail.com", "clave": "contraseña de aplicación", "para": ["admin1@…", "admin2@…"] },
  "respaldo": { "repo": "git@github.com:cuenta/repositorio.git", "rama": "main", "carpeta": "datos", "llave": "/ruta/llave", "conocidos": "/ruta/known_hosts" }
}
```

- **App:** lee los reportes que el equipo ya revisó y publicó, cada 15 minutos.
- **Correo y Drive en internet:** `conectores/oficina.gs` (con `conectores/appsscript.json`) va en Google Apps Script, en la cuenta de la oficina. Entrega los correos nuevos cada 10 minutos y los archivos cada 4 horas. Solo lee, y leer así no marca los correos como leídos. Si un correo sigue sin caso, manda también su texto y sus PDF para buscar el tema: el CRM los lee en el momento y no los guarda. En Vercel necesita `CRM_ENTRADA` = `{"correo":"…","aud":"…"}`; los dos datos salen al ejecutar `instalar`. No usa contraseñas: Google firma cada entrega.
- **Drive en un computador:** instala `conectores/drive.gs` en Google Apps Script como aplicación web. Revisa cada hora y solo lee nombres.
- Las revisiones corren mientras el servidor esté encendido. También hay un botón «Revisar ahora».

## En internet, con Vercel

`npm run vercel` arma la carpeta que se publica y `vercel deploy --prebuilt --prod` la sube. La base completa se guarda en Postgres (Neon) con número de versión, para no perder cambios hechos al mismo tiempo (`servidor/nube.ts`), con una copia por día de las últimas dos semanas.

- Variables privadas del proyecto: `DATABASE_URL`, `CRM_CONEXIONES` (el mismo contenido de `conexiones.json`), `CRM_AVISOS` (claves de los avisos) y `CRON_SECRET`.
- `"usuarios_sin_codigo": true` en las conexiones: un admin crea usuarios sin el código por correo.
- Primera carga: `DATABASE_URL=… node importar/estrenar.ts crm.sqlite`. No reemplaza una base que ya exista.
- La revisión de la app, los recordatorios y los avisos corren una vez al día, después de las 7 a. m.

## Usarlo en un computador

Necesita Node 24 o más nuevo.

```bash
npm install
npm test
CRM_BASE=/ruta/crm.sqlite npm run dev
```

Abre http://localhost:8790

© 2026 Valentina Balanta. Todos los derechos reservados. Ver [LICENSE](LICENSE).

## Versión de solo consulta (GitHub Pages)

`npm run consulta` arma en `dist-consulta/` una página que no necesita servidor: Casos, Mapa, Procesos y Análisis, sin nada que modifique datos. Los casos van en `datos.bin`, comprimidos y cifrados (PBKDF2 y AES-GCM), sin remitentes, correos, celulares ni cédulas. La contraseña queda en `../crm-veedurias-datos/clave-consulta.txt` y nunca se sube. La página se publica en la rama `gh-pages`, siempre en un solo commit, y muestra los datos del día en que se armó.
