-- © 2026 Valentina Balanta. Todos los derechos reservados.
CREATE TABLE IF NOT EXISTS entidades (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL UNIQUE);
-- Los temas son también las «skills» de cada veedor.
CREATE TABLE IF NOT EXISTS temas (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, usuario TEXT NOT NULL UNIQUE COLLATE NOCASE, clave TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','veedor')), activo INTEGER NOT NULL DEFAULT 1,
  debe_cambiar INTEGER NOT NULL DEFAULT 1, creado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usuario_temas (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id), tema_id INTEGER NOT NULL REFERENCES temas(id), PRIMARY KEY (usuario_id, tema_id));
CREATE TABLE IF NOT EXISTS sesiones (huella TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), vence INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS intentos (usuario TEXT NOT NULL, cuando INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS casos (
  id INTEGER PRIMARY KEY, entidad_id INTEGER NOT NULL REFERENCES entidades(id), asunto TEXT NOT NULL, asunto_original TEXT,
  radicados TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL CHECK (estado IN ('Pendiente de respuesta','Prórroga – sin respuesta de fondo','Respuesta parcial',
    'En vía judicial (tutela)','Trasladada por competencia','Carpeta vacía','Por verificar','Respondida')),
  prioridad TEXT NOT NULL CHECK (prioridad IN ('Alta','Media','Baja')),
  responsable_id INTEGER REFERENCES usuarios(id), ultima_actuacion TEXT NOT NULL, plazo INTEGER NOT NULL DEFAULT 15 CHECK (plazo IN (10,15,30)),
  siguiente_paso TEXT NOT NULL DEFAULT '', observacion TEXT NOT NULL DEFAULT '', carpeta_url TEXT, creado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS caso_temas (
  caso_id INTEGER NOT NULL REFERENCES casos(id), tema_id INTEGER NOT NULL REFERENCES temas(id), PRIMARY KEY (caso_id, tema_id));
CREATE TABLE IF NOT EXISTS correos (
  id TEXT PRIMARY KEY, fecha TEXT NOT NULL, tipo TEXT NOT NULL, entidad_id INTEGER REFERENCES entidades(id), entidad_texto TEXT,
  remitente TEXT, asunto TEXT NOT NULL, radicados TEXT, adjuntos TEXT);
CREATE TABLE IF NOT EXISTS caso_correos (
  caso_id INTEGER NOT NULL REFERENCES casos(id), correo_id TEXT NOT NULL REFERENCES correos(id), PRIMARY KEY (caso_id, correo_id));
CREATE TABLE IF NOT EXISTS documentos (
  id TEXT PRIMARY KEY, nombre TEXT NOT NULL, tipo TEXT NOT NULL, carpeta TEXT, modificado TEXT, caso_id INTEGER REFERENCES casos(id));
CREATE TABLE IF NOT EXISTS actuaciones (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL REFERENCES casos(id), usuario_id INTEGER REFERENCES usuarios(id),
  cuando TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('nota','cambio')), texto TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS casos_responsable ON casos(responsable_id);
CREATE INDEX IF NOT EXISTS correo_casos ON caso_correos(correo_id);
CREATE INDEX IF NOT EXISTS documentos_caso ON documentos(caso_id);
CREATE INDEX IF NOT EXISTS actuaciones_caso ON actuaciones(caso_id);
-- Dónde queda cada caso en el mapa. tipo: 'lugar' (el asunto nombra el sitio, o lo marcó una persona) o 'localidad'.
CREATE TABLE IF NOT EXISTS ubicaciones (
  caso_id INTEGER PRIMARY KEY REFERENCES casos(id), lat REAL NOT NULL, lon REAL NOT NULL, lugar TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('lugar','localidad')));
-- Lo que llega de la app. Muchos reportes pueden pertenecer al mismo caso.
CREATE TABLE IF NOT EXISTS reportes (
  id TEXT PRIMARY KEY, caso_id INTEGER NOT NULL REFERENCES casos(id), tipo TEXT NOT NULL, descripcion TEXT NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL, direccion TEXT, creado TEXT NOT NULL, recibido_en TEXT NOT NULL);
-- Casos repetidos: el repetido queda «dentro» del principal. No se borra nada, por eso siempre se puede separar.
CREATE TABLE IF NOT EXISTS uniones (
  caso_id INTEGER PRIMARY KEY REFERENCES casos(id), principal_id INTEGER NOT NULL REFERENCES casos(id), CHECK (caso_id <> principal_id));
-- Posibles repetidos que decide una persona. b es siempre el caso más nuevo o el documento por ubicar.
CREATE TABLE IF NOT EXISTS sugerencias (
  id INTEGER PRIMARY KEY, tipo TEXT NOT NULL CHECK (tipo IN ('caso','documento')), caso_id INTEGER NOT NULL REFERENCES casos(id), b TEXT NOT NULL,
  motivo TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','unida','descartada')), UNIQUE (tipo, caso_id, b));
-- Registro de todo lo que se une, separa, crea o descarta. usuario_id vacío = lo hizo el sistema.
CREATE TABLE IF NOT EXISTS registro (
  id INTEGER PRIMARY KEY, cuando TEXT NOT NULL, usuario_id INTEGER REFERENCES usuarios(id), fuente TEXT NOT NULL CHECK (fuente IN ('app','drive','crm')),
  accion TEXT NOT NULL, caso_id INTEGER REFERENCES casos(id), detalle TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fuentes (nombre TEXT PRIMARY KEY, cuando TEXT NOT NULL, ok INTEGER NOT NULL, resultado TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS uniones_principal ON uniones(principal_id);
CREATE INDEX IF NOT EXISTS reportes_caso ON reportes(caso_id);
-- Sede de cada entidad: es el punto de sus casos cuando el asunto no nombra un lugar.
CREATE TABLE IF NOT EXISTS sedes (entidad_id INTEGER PRIMARY KEY REFERENCES entidades(id), lat REAL NOT NULL, lon REAL NOT NULL);
-- Usuarios que esperan el código que se envía por correo. Solo se guarda la huella del código.
CREATE TABLE IF NOT EXISTS usuarios_por_confirmar (
  id INTEGER PRIMARY KEY, datos TEXT NOT NULL, codigo TEXT NOT NULL, vence INTEGER NOT NULL, intentos INTEGER NOT NULL DEFAULT 0, creado_por INTEGER NOT NULL REFERENCES usuarios(id));
-- Próximo seguimiento de cada caso y a quién se le recuerda por correo. enviado_en vacío: el recordatorio de esa fecha sigue pendiente.
CREATE TABLE IF NOT EXISTS seguimientos (caso_id INTEGER PRIMARY KEY REFERENCES casos(id), fecha TEXT NOT NULL, correos TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '', enviado_en TEXT);
-- Casos ya avisados en el computador, una vez por fecha de seguimiento («dia»).
CREATE TABLE IF NOT EXISTS avisados (caso_id INTEGER NOT NULL REFERENCES casos(id), dia TEXT NOT NULL, PRIMARY KEY (caso_id, dia));
-- Navegadores que aceptaron recibir avisos, y lo ya avisado a cada persona (una vez por fecha de seguimiento).
CREATE TABLE IF NOT EXISTS suscripciones (endpoint TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), datos TEXT NOT NULL, creado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS avisados_persona (usuario_id INTEGER NOT NULL REFERENCES usuarios(id), caso_id INTEGER NOT NULL REFERENCES casos(id), dia TEXT NOT NULL, PRIMARY KEY (usuario_id, caso_id, dia));
-- Señales para unir un correo con su caso: números que cita, tema que nombra, conversación y destinatarios. 'leido' = ya se revisó.
CREATE TABLE IF NOT EXISTS correo_pistas (correo_id TEXT NOT NULL REFERENCES correos(id), tipo TEXT NOT NULL, valor TEXT NOT NULL, PRIMARY KEY (correo_id, tipo, valor)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pistas_valor ON correo_pistas(tipo, valor);
