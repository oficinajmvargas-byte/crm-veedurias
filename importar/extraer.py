# © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
"""Pasa el tracker (.xlsx) a JSON.  Uso: python3 -I extraer.py tracker.xlsx salida.json [enlaces.json]
enlaces.json es opcional: {"7": "https://drive.google.com/drive/folders/..."} con la fila de cada proceso,
porque al exportar la hoja los enlaces a las carpetas se pierden."""
import collections, datetime, json, re, sys, zipfile
from xml.etree import ElementTree as T

M = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
z = zipfile.ZipFile(sys.argv[1])
comunes = [''.join(t.text or '' for t in s.iter(M + 't')) for s in T.fromstring(z.read('xl/sharedStrings.xml'))]
rel = {r.get('Id'): r.get('Target') for r in T.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
hojas = {s.get('name'): 'xl/' + rel[s.get(R + 'id')].lstrip('/').replace('xl/', '')
         for s in T.fromstring(z.read('xl/workbook.xml')).find(M + 'sheets')}
enlaces = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else {}

def filas(hoja, desde):
    g = collections.defaultdict(dict)
    for c in T.fromstring(z.read(hojas[hoja])).iter(M + 'c'):
        m = re.match(r'([A-Z]+)(\d+)', c.get('r'))
        if int(m[2]) < desde: continue
        v = c.find(M + 'v')
        x = ''.join(t.text or '' for t in c.iter(M + 't')) if c.get('t') == 'inlineStr' else (v.text if v is not None else None)
        if c.get('t') == 's' and x: x = comunes[int(x)]
        if x: g[int(m[2])][m[1]] = x
    return sorted(g.items())

def fecha(x):
    return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(float(x)))).isoformat() if x else None

json.dump({
    'procesos': [dict(entidad=r['A'], proceso=r['B'], estado=r.get('C'), prioridad=r.get('F'), fecha=fecha(r.get('H')), paso=r.get('I'),
                      observacion=r.get('J'), tema=r.get('K'), carpeta=enlaces.get(str(n)), correo=r.get('N'))
                 for n, r in filas('Procesos', 7) if r.get('A') and r.get('B')],
    'correos': [dict(id=r['J'], fecha=fecha(r.get('A')), tipo=r.get('B'), entidad=r.get('C'), remitente=r.get('D'), asunto=r.get('E'),
                     radicados=r.get('F'), adjuntos=r.get('G')) for _, r in filas('Correos 2026', 5) if r.get('J')],
    'drive': [dict(id=r['F'], modificado=fecha(r.get('A')), nombre=r.get('B'), carpeta=r.get('C'), tipo=r.get('D'))
              for _, r in filas('Drive 2026', 5) if r.get('F')],
}, open(sys.argv[2], 'w'), ensure_ascii=False)
