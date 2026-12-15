# -*- coding: utf-8 -*-
"""Servidor local del Editor de Gameplays. Solo escucha en 127.0.0.1 (nadie de fuera entra)."""
import json
import mimetypes
import os
import re
import string
import subprocess
import sys
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nucleo  # noqa: E402

WEB = os.path.join(nucleo.APP_DIR, 'web')
VERSION = '1.8'
URL_VERSION = 'https://raw.githubusercontent.com/pxrendio/editor-gameplays-airsoft/main/motor/app/server.py'
CANDADO_GUARDAR = threading.Lock()   # dos guardados a la vez no se pisan
_VERSION_NUEVA = {}


def version_nueva():
    """Mira en GitHub si hay una version mas nueva. Sin internet o con error: None."""
    if 't' in _VERSION_NUEVA and time.time() - _VERSION_NUEVA['t'] < 6 * 3600:
        return _VERSION_NUEVA.get('v')
    v = None
    try:
        import urllib.request
        with urllib.request.urlopen(URL_VERSION, timeout=5) as r:
            m = re.search(r"^VERSION = '([0-9.]+)'", r.read(200000).decode('utf-8', 'replace'), re.M)
        if m and tuple(map(int, m.group(1).split('.'))) > tuple(map(int, VERSION.split('.'))):
            v = m.group(1)
    except Exception:
        pass
    _VERSION_NUEVA.update(t=time.time(), v=v)
    return v


# ----------------------------------------------------------------- trabajos en segundo plano

class Trabajo:
    def __init__(self):
        self.lock = threading.Lock()
        self.estado = {'activo': False, 'tipo': None, 'proyecto': None, 'mensaje': '', 'progreso': 0,
                       'error': None, 'resultado': None, 'inicio': None}
        self._cancelar = False

    def info(self):
        with self.lock:
            e = dict(self.estado)
        if e['activo'] and e['inicio'] and e['progreso'] and e['progreso'] > 0.02:
            trans = time.time() - e['inicio']
            e['restante'] = int(trans / e['progreso'] - trans)
        return e

    def lanzar(self, tipo, proyecto, funcion):
        with self.lock:
            if self.estado['activo']:
                raise RuntimeError('Ya hay un trabajo en marcha: %s' % self.estado['mensaje'])
            self.estado = {'activo': True, 'tipo': tipo, 'proyecto': proyecto, 'mensaje': 'Empezando…',
                           'progreso': 0, 'error': None, 'resultado': None, 'inicio': time.time()}
            self._cancelar = False

        def avisar(msg, fr):
            with self.lock:
                self.estado['mensaje'] = msg
                if fr is not None:
                    self.estado['progreso'] = max(0.0, min(1.0, fr))
            if fr is None or fr == 0:
                print('  ' + msg, flush=True)   # la consola muestra cada paso nuevo

        def correr():
            try:
                res = funcion(avisar, lambda: self._cancelar)
                with self.lock:
                    self.estado.update({'activo': False, 'progreso': 1, 'mensaje': 'Terminado', 'resultado': res})
                print('  Terminado: %s' % tipo, flush=True)
            except nucleo.Cancelado:
                with self.lock:
                    self.estado.update({'activo': False, 'mensaje': 'Cancelado', 'error': 'Cancelado'})
            except Exception as e:
                print('\n  ERROR: %s\n' % e, flush=True)
                if not isinstance(e, RuntimeError):
                    traceback.print_exc()
                with self.lock:
                    self.estado.update({'activo': False, 'error': str(e), 'mensaje': 'Error'})
        threading.Thread(target=correr, daemon=True).start()

    def cancelar(self):
        self._cancelar = True


TRABAJO = Trabajo()


# ----------------------------------------------------------------- utilidades HTTP

def unidades():
    if os.name != 'nt':
        return ['/']
    out = []
    for l in string.ascii_uppercase:
        if os.path.exists('%s:\\' % l):
            out.append('%s:\\' % l)
    return out


def proyecto_para_web(nombre):
    p = nucleo.cargar(nombre)
    for a in p['archivos']:
        a['src'] = '/media/%s/%s' % (nombre, a['id'])
        a['proxy'] = os.path.exists(nucleo.ruta_proxy(p, a)) or bool(a.get('lrv'))
        a['existe'] = os.path.exists(nucleo.ruta_real(a['ruta']))
    p['base_dir'] = nucleo.BASE_DIR
    p['ref'] = nucleo.cam_ref(p)
    p['tiene_marca'] = {f: os.path.exists(nucleo.ruta_marca(p, f)) for f in ('h', 'v')}
    p['tiene_logo'] = os.path.exists(os.path.join(nucleo.dir_proyecto(nombre), 'marca', 'logo.png'))
    p['hay_fuente'] = bool(nucleo._fuente_texto())
    return p


class Manejador(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'EditorGameplay/1.0'

    def log_message(self, fmt, *args):
        pass  # consola limpia

    # --- respuestas
    def _json(self, datos, codigo=200):
        cuerpo = json.dumps(datos, ensure_ascii=False).encode('utf-8')
        self.send_response(codigo)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(cuerpo)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(cuerpo)

    def _error(self, msg, codigo=400):
        self._json({'error': msg}, codigo)

    def _leer_cuerpo(self):
        n = int(self.headers.get('Content-Length') or 0)
        return self.rfile.read(n) if n else b''

    def _archivo(self, ruta, tipo=None):
        """Sirve archivos con soporte de Range (necesario para avanzar/retroceder en el vídeo)."""
        if not os.path.isfile(ruta):
            return self._error('No existe: %s' % ruta, 404)
        tam = os.path.getsize(ruta)
        tipo = tipo or mimetypes.guess_type(ruta)[0] or 'application/octet-stream'
        rango = self.headers.get('Range')
        ini, fin = 0, tam - 1
        codigo = 200
        if rango:
            m = re.match(r'bytes=(\d*)-(\d*)', rango)
            if m:
                if m.group(1):
                    ini = int(m.group(1))
                    if m.group(2):
                        fin = min(tam - 1, int(m.group(2)))
                elif m.group(2):
                    ini = max(0, tam - int(m.group(2)))
                if ini >= tam:
                    self.send_response(416)
                    self.send_header('Content-Range', 'bytes */%d' % tam)
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                codigo = 206
        largo = fin - ini + 1
        self.send_response(codigo)
        self.send_header('Content-Type', tipo)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(largo))
        if codigo == 206:
            self.send_header('Content-Range', 'bytes %d-%d/%d' % (ini, fin, tam))
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        if self.command == 'HEAD':
            return
        try:
            with open(ruta, 'rb') as f:
                f.seek(ini)
                quedan = largo
                while quedan > 0:
                    trozo = f.read(min(1 << 20, quedan))
                    if not trozo:
                        break
                    self.wfile.write(trozo)
                    quedan -= len(trozo)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    # --- rutas
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        ruta = unquote(u.path)
        try:
            if ruta == '/favicon.ico':
                self.send_response(204); self.send_header('Content-Length', '0'); self.end_headers(); return
            if ruta == '/' or ruta == '/index.html':
                return self._archivo(os.path.join(WEB, 'index.html'), 'text/html; charset=utf-8')
            if ruta.startswith('/web/'):
                f = os.path.normpath(os.path.join(WEB, ruta[5:]))
                if not f.startswith(WEB):
                    return self._error('no', 403)
                tipo = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'}.get(os.path.splitext(f)[1])
                return self._archivo(f, tipo)
            if ruta.startswith('/media/'):
                _, _, nombre, fid = ruta.split('/', 3)
                p = nucleo.cargar(nombre)
                a = next((x for x in p['archivos'] if x['id'] == fid), None)
                if not a:
                    return self._error('archivo desconocido', 404)
                return self._archivo(nucleo.fuente_revision(p, a), 'video/mp4')
            if ruta.startswith('/marca/'):
                _, _, nombre, f = ruta.split('/', 3)
                if f not in ('logo.png', 'superpuesto_h.png', 'superpuesto_v.png', 'hitmarker.png'):
                    return self._error('no', 404)
                return self._archivo(os.path.join(nucleo.dir_proyecto(nombre), 'marca', f), 'image/png')
            if ruta.startswith('/narr/'):
                _, _, nombre, mid = ruta.split('/', 3)
                p = nucleo.cargar(nombre)
                m = next((x for x in p['momentos'] if x['id'] == mid), None)
                if not m or not m.get('narracion'):
                    return self._error('sin narración', 404)
                return self._archivo(os.path.join(nucleo.dir_proyecto(nombre), m['narracion']), 'audio/wav')
            if ruta == '/api/proyectos':
                return self._json({'proyectos': nucleo.listar_proyectos(), 'base': nucleo.BASE_DIR})
            if ruta == '/api/proyecto':
                return self._json(proyecto_para_web(q['p']))
            if ruta == '/api/extras':
                g = nucleo.detectar_gpu()
                return self._json({'gpu': g, 'musica': nucleo.listar_musica(), 'subtitulos': nucleo.whisper_listo()})
            if ruta == '/api/recopilatorio':
                p = nucleo.cargar(q['p'])
                return self._json({'clips': nucleo.momentos_de_marcas(p, q['tipo'])})
            if ruta == '/api/copias':
                return self._json({'copias': nucleo.listar_copias(q['p'])})
            if ruta == '/api/version_nueva':
                return self._json({'actual': VERSION, 'nueva': version_nueva()})
            if ruta == '/api/config':
                c = nucleo.config()
                return self._json({'paletas': c['paletas'], 'version': VERSION, 'feedback_url': c.get('feedback_url'), 'web_proyecto': c.get('web_proyecto')})
            if ruta == '/api/trabajo':
                return self._json(TRABAJO.info())
            if ruta == '/api/dirs':
                d = q.get('ruta') or nucleo.BASE_DIR
                if not os.path.isdir(d):
                    d = nucleo.BASE_DIR
                d = os.path.abspath(d)
                dirs, nvid = [], 0
                try:
                    for x in sorted(os.listdir(d), key=str.lower):
                        if x.startswith('.') or x.startswith('$'):
                            continue
                        full = os.path.join(d, x)
                        if os.path.isdir(full):
                            dirs.append(x)
                        elif x.lower().endswith(nucleo.EXT_VIDEO):
                            nvid += 1
                except PermissionError:
                    pass
                padre = os.path.dirname(d)
                return self._json({'ruta': d, 'padre': padre if padre != d else None, 'dirs': dirs,
                                   'videos': nvid, 'unidades': unidades()})
            return self._error('ruta desconocida', 404)
        except Exception as e:
            traceback.print_exc()
            return self._error(str(e), 500)

    def do_POST(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        ruta = u.path
        try:
            if ruta == '/api/narracion':
                return self._narracion(q['p'], q['m'], self._leer_cuerpo())
            if ruta == '/api/marca_archivo':
                # imagenes de la marca: logo original y superpuestos ya compuestos (h / v)
                que = q['que']
                if que not in ('logo', 'superpuesto_h', 'superpuesto_v', 'hitmarker'):
                    return self._error('archivo no permitido')
                d = os.path.join(nucleo.dir_proyecto(q['p']), 'marca')
                os.makedirs(d, exist_ok=True)
                cuerpo = self._leer_cuerpo()
                if len(cuerpo) > 20 * 1024 * 1024:
                    return self._error('Imagen demasiado grande (máx. 20 MB)')
                with open(os.path.join(d, que + '.png'), 'wb') as f:
                    f.write(cuerpo)
                return self._json({'ok': True})
            if ruta == '/api/musica':
                # subir una cancion a la carpeta «musica» del editor
                nombre = os.path.basename(q.get('nombre') or '')
                if not nombre.lower().endswith(nucleo.EXT_MUSICA):
                    return self._error('Formato de música no válido (mp3, wav, m4a, aac, ogg, flac)')
                cuerpo = self._leer_cuerpo()
                if len(cuerpo) > 200 * 1024 * 1024:
                    return self._error('Archivo demasiado grande (máx. 200 MB)')
                os.makedirs(nucleo.MUSICA_DIR, exist_ok=True)
                with open(os.path.join(nucleo.MUSICA_DIR, nombre), 'wb') as f:
                    f.write(cuerpo)
                return self._json({'ok': True, 'musica': nucleo.listar_musica()})
            datos = json.loads(self._leer_cuerpo() or b'{}')
            if ruta == '/api/preparar_subtitulos':
                TRABAJO.lanzar('subtitulos', q.get('p') or '', lambda av, ca: nucleo.preparar_whisper(av, ca))
                return self._json({'ok': True})
            if ruta == '/api/proyectos':
                cams = datos.get('camaras')
                if cams is None:   # formato antiguo
                    cams = [{'nombre': 'Cuerpo', 'tipo': 'cuerpo', 'carpeta': datos.get('gopro')},
                            {'nombre': 'Mira', 'tipo': 'mira', 'carpeta': datos.get('runcam')}]
                p = nucleo.crear_proyecto(datos.get('nombre', ''), cams)
                return self._json({'ok': True, 'nombre': p['nombre']})
            if ruta == '/api/analizar':
                nombre = q['p']
                solo = bool(datos.get('solo_detectar'))
                if 'ajustes' in datos:
                    p = nucleo.cargar(nombre)
                    p['ajustes'].update({k: (float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v) for k, v in datos['ajustes'].items()})
                    nucleo.guardar(p)
                TRABAJO.lanzar('analizar', nombre, lambda av, ca: nucleo.analizar(nombre, av, ca, solo))
                return self._json({'ok': True})
            if ruta == '/api/guardar':
                with CANDADO_GUARDAR:
                    p = nucleo.cargar(q['p'])
                    if 'vista' in datos and isinstance(datos['vista'], dict):   # donde lo dejaste
                        p['vista'] = datos['vista']
                    if 'momentos' in datos:
                        p['momentos'] = datos['momentos']
                    if 'sync' in datos:   # ajustes manuales de sincronia {id: t0}
                        for a in p['archivos']:
                            if a['id'] in datos['sync']:
                                a['t0'] = float(datos['sync'][a['id']])
                                a['sync'] = dict(a.get('sync') or {}, metodo='manual')
                    if 'ajustes' in datos:
                        p['ajustes'].update(datos['ajustes'])
                    if 'marcas' in datos:
                        p['marcas'] = datos['marcas']
                    if 'pixelados' in datos and isinstance(datos['pixelados'], list):
                        p['pixelados'] = datos['pixelados']
                    if 'marca' in datos:
                        p['marca'].update(datos['marca'])
                    if 'camaras' in datos:   # activar/desactivar, renombrar, cambiar tipo
                        for c in p['camaras']:
                            nuevo = datos['camaras'].get(c['id'])
                            if nuevo:
                                for k in ('activa', 'nombre', 'tipo', 'sync'):
                                    if k in nuevo:
                                        c[k] = nuevo[k]
                                if c.get('tipo') not in nucleo.TIPOS_CAMARA:
                                    c['tipo'] = 'otra'
                                c['sync'] = 'hora' if c.get('sync') == 'hora' else 'auto'
                                c['nombre'] = str(c.get('nombre') or c['id'])[:30]
                        if not any(c.get('activa', True) for c in p['camaras']):
                            return self._error('Deja al menos una cámara activada')
                    nucleo.copia_seguridad(q['p'])
                    nucleo.guardar(p)
                    return self._json({'ok': True})
            if ruta in ('/api/borrar_proyecto', '/api/recuperar_proyecto'):
                e = TRABAJO.info()
                if e.get('activo') and e.get('proyecto') == q['p']:
                    return self._error('Este proyecto está analizando o exportando. Espera a que acabe o cancélalo.')
                with CANDADO_GUARDAR:
                    if ruta == '/api/borrar_proyecto':
                        nucleo.borrar_proyecto(q['p'])
                        return self._json({'ok': True})
                    return self._json({'ok': True, 'fecha': nucleo.recuperar_proyecto(q['p'])})
            if ruta == '/api/restaurar':
                with CANDADO_GUARDAR:
                    nucleo.restaurar_copia(q['p'], str(datos.get('archivo') or ''))
                return self._json({'ok': True})
            if ruta == '/api/recalcular_camaras':
                p = nucleo.cargar(q['p'])
                if datos.get('todos'):
                    for m in p['momentos']:
                        m['camaras'] = nucleo.camaras_auto(p, m)
                    nucleo.guardar(p)
                    return self._json({'momentos': p['momentos']})
                for m in p['momentos']:
                    if m['id'] == datos.get('id'):
                        m['camaras'] = nucleo.camaras_auto(p, m)
                        return self._json({'camaras': m['camaras']})
                return self._error('momento no encontrado')
            if ruta == '/api/exportar':
                nombre = q['p']
                def f(av, ca):
                    p = nucleo.cargar(nombre)
                    return nucleo.exportar(p, datos, av, ca)
                TRABAJO.lanzar('exportar', nombre, f)
                return self._json({'ok': True})
            if ruta == '/api/cancelar':
                TRABAJO.cancelar()
                return self._json({'ok': True})
            if ruta == '/api/abrir':
                d = os.path.join(nucleo.dir_proyecto(q['p']), 'exportados')
                os.makedirs(d, exist_ok=True)
                if os.name == 'nt':
                    os.startfile(d)
                return self._json({'ok': True, 'ruta': d})
            if ruta == '/api/borrar_narracion':
                p = nucleo.cargar(q['p'])
                for m in p['momentos']:
                    if m['id'] == q['m'] and m.get('narracion'):
                        f = os.path.join(nucleo.dir_proyecto(q['p']), m['narracion'])
                        if os.path.exists(f):
                            os.remove(f)
                        m['narracion'] = None
                nucleo.guardar(p)
                return self._json({'ok': True})
            return self._error('ruta desconocida', 404)
        except Exception as e:
            traceback.print_exc()
            return self._error(str(e), 500)

    def _narracion(self, nombre, mid, cuerpo):
        """Guarda la grabacion del micro (webm) y la pasa a WAV (DaVinci no lee webm)."""
        d = os.path.join(nucleo.dir_proyecto(nombre), 'narracion')
        os.makedirs(d, exist_ok=True)
        crudo = os.path.join(d, mid + '.webm')
        with open(crudo, 'wb') as f:
            f.write(cuerpo)
        wav = os.path.join(d, mid + '.wav')
        r = subprocess.run([nucleo._bin('ffmpeg'), '-hide_banner', '-loglevel', 'error', '-y', '-i', crudo,
                            '-ac', '1', '-ar', '48000', wav], capture_output=True, **nucleo._popen_kwargs())
        if r.returncode != 0:
            return self._error('No pude convertir la narración: %s' % r.stderr.decode('utf-8', 'replace')[-300:], 500)
        os.remove(crudo)
        p = nucleo.cargar(nombre)
        for m in p['momentos']:
            if m['id'] == mid:
                m['narracion'] = 'narracion/%s.wav' % mid
        nucleo.guardar(p)
        return self._json({'ok': True, 'narracion': 'narracion/%s.wav' % mid})


def main():
    os.makedirs(nucleo.PROYECTOS_DIR, exist_ok=True)
    srv = None
    for puerto in range(8765, 8790):
        try:
            srv = ThreadingHTTPServer(('127.0.0.1', puerto), Manejador)
            break
        except OSError:
            continue
    if not srv:
        print('No encuentro un puerto libre.')
        return
    url = 'http://127.0.0.1:%d/' % srv.server_address[1]
    print('=' * 60)
    print(' EDITOR DE GAMEPLAYS  -  abierto en %s' % url)
    print(' Carpeta del editor: %s' % nucleo.BASE_DIR)
    print(' NO cierres esta ventana mientras editas.')
    print(' Para salir: cierra esta ventana.')
    print('=' * 60, flush=True)
    if '--sin-navegador' not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
