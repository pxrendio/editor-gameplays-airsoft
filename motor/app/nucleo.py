# -*- coding: utf-8 -*-
"""Motor del Editor de Gameplays (RunCam + GoPro).

Todo lo pesado vive aqui: escanear archivos, crear copias de revision,
sacar el audio, sincronizar por audio, detectar disparos/voz, proponer
momentos, renderizar con ffmpeg y exportar XML para DaVinci.

Los originales NUNCA se modifican: solo se leen.
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime

import numpy as np

APP_DIR = os.path.dirname(os.path.abspath(__file__))
MOTOR_DIR = os.path.dirname(APP_DIR)
BASE_DIR = os.path.dirname(MOTOR_DIR)          # carpeta EditorGameplay
PROYECTOS_DIR = os.path.join(BASE_DIR, 'proyectos')

ES_WINDOWS = os.name == 'nt'
EXT_VIDEO = ('.mp4', '.mov', '.m4v', '.mkv', '.avi')
SR = 8000          # audio de analisis (Hz)
HOP = 80           # 10 ms -> 100 fotogramas de analisis por segundo
FPS_A = 100


class Cancelado(Exception):
    pass


# ----------------------------------------------------------------- utilidades

def _bin(nombre):
    """Ruta a ffmpeg/ffprobe: primero la portable del disco, luego el sistema."""
    exe = nombre + ('.exe' if ES_WINDOWS else '')
    local = os.path.join(MOTOR_DIR, 'ffmpeg', exe)
    if os.path.exists(local):
        return local
    encontrado = shutil.which(nombre)
    if encontrado:
        return encontrado
    raise RuntimeError('No encuentro %s. Ejecuta motor\\REPARAR_INSTALACION.bat' % exe)


def _popen_kwargs():
    if ES_WINDOWS:
        return {'creationflags': 0x08000000}  # CREATE_NO_WINDOW
    return {}


def ruta_guardable(ruta_abs):
    """Guarda rutas relativas a la carpeta del editor cuando estan en el mismo disco,
    asi da igual que el disco sea E:, F: o G:."""
    ruta_abs = os.path.abspath(ruta_abs)
    try:
        if os.path.splitdrive(ruta_abs)[0].lower() == os.path.splitdrive(BASE_DIR)[0].lower():
            return os.path.relpath(ruta_abs, BASE_DIR).replace('\\', '/')
    except ValueError:
        pass
    return ruta_abs.replace('\\', '/')


def ruta_real(ruta_guardada):
    if ruta_guardada is None:
        return None
    if os.path.isabs(ruta_guardada) or re.match(r'^[A-Za-z]:[/\\]', ruta_guardada):
        return os.path.normpath(ruta_guardada)
    return os.path.normpath(os.path.join(BASE_DIR, ruta_guardada))


def escribir_json(ruta, datos):
    tmp = ruta + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)
        f.flush()
        try:
            os.fsync(f.fileno())   # que llegue de verdad al disco antes de sustituir
        except OSError:
            pass
    os.replace(tmp, ruta)   # escritura atomica: si se desenchufa el disco no se corrompe


def leer_json(ruta):
    with open(ruta, encoding='utf-8') as f:
        return json.load(f)


def nombre_seguro(texto):
    t = re.sub(r'[^\w\- ]+', '', texto, flags=re.UNICODE).strip()
    return t[:60] or 'proyecto'


def mmss(t):
    t = max(0, t)
    return '%d:%02d' % (int(t // 60), int(t % 60))


# ----------------------------------------------------------------- proyecto

def dir_proyecto(nombre):
    return os.path.join(PROYECTOS_DIR, nombre)


def ruta_json(nombre):
    return os.path.join(dir_proyecto(nombre), 'proyecto.json')


def listar_proyectos():
    os.makedirs(PROYECTOS_DIR, exist_ok=True)
    salida = []
    for n in sorted(os.listdir(PROYECTOS_DIR)):
        d = dir_proyecto(n)
        if not os.path.isdir(d) or n.startswith('.'):
            continue
        rj = ruta_json(n)
        if not (os.path.exists(rj) or os.path.exists(rj + '.tmp') or os.path.isdir(dir_copias(n))):
            continue
        try:
            p = leer_json(rj)
            if not isinstance(p, dict) or 'momentos' not in p and 'archivos' not in p:
                raise ValueError('incompleto')
            salida.append({'nombre': n, 'creado': p.get('creado'), 'estado': p.get('estado'),
                           'momentos': len(p.get('momentos', [])),
                           'aceptados': sum(1 for m in p.get('momentos', []) if m.get('estado') == 'si')})
        except Exception:
            c = fuentes_recuperacion(n)
            salida.append({'nombre': n, 'estado': 'dañado', 'danado': True,
                           'recuperable': c[0]['fecha'] if c else None})
    return salida


def _json_valido(ruta):
    try:
        q = leer_json(ruta)
        return isinstance(q, dict) and ('momentos' in q or 'archivos' in q)
    except Exception:
        return False


def fuentes_recuperacion(nombre):
    """Versiones buenas de un proyecto, la mas reciente primero: el .tmp que quedo a medias
    (si se puede leer entero) y las copias de seguridad."""
    cands = []
    tmp = ruta_json(nombre) + '.tmp'
    if os.path.exists(tmp) and _json_valido(tmp):
        cands.append(tmp)
    d = dir_copias(nombre)
    if os.path.isdir(d):
        cands += [os.path.join(d, x) for x in os.listdir(d) if x.startswith('proyecto_') and x.endswith('.json')
                  and _json_valido(os.path.join(d, x))]
    cands.sort(key=os.path.getmtime, reverse=True)
    return [{'ruta': c, 'fecha': time.strftime('%d/%m/%Y %H:%M', time.localtime(os.path.getmtime(c)))} for c in cands]


def recuperar_proyecto(nombre):
    """Pone la ultima version buena. El archivo danado se guarda aparte (no se borra)."""
    c = fuentes_recuperacion(nombre)
    if not c:
        raise ValueError('No hay ninguna copia buena de este proyecto. Bórralo y vuelve a crearlo '
                         '(tus vídeos originales no se han tocado).')
    rj = ruta_json(nombre)
    q = leer_json(c[0]['ruta'])
    if os.path.exists(rj):
        os.replace(rj, os.path.join(dir_proyecto(nombre), time.strftime('proyecto_danado_%Y%m%d_%H%M%S.json')))
    q['nombre'] = nombre
    escribir_json(rj, q)
    return c[0]['fecha']


def borrar_proyecto(nombre):
    """Borra la carpeta del proyecto (analisis, copias de revision, narraciones y exportados).
    Los videos originales de las camaras estan en otra carpeta y no se tocan."""
    nombre = str(nombre or '')
    d = os.path.realpath(dir_proyecto(nombre))
    raiz = os.path.realpath(PROYECTOS_DIR)
    if not nombre or os.path.dirname(d) != raiz or not os.path.isdir(d):
        raise ValueError('No encuentro ese proyecto')
    def quitar_solo_lectura(fn, ruta, _):
        try:
            os.chmod(ruta, 0o666)
            fn(ruta)
        except OSError:
            pass
    shutil.rmtree(d, onerror=quitar_solo_lectura)
    if os.path.exists(d):
        raise ValueError('No se ha podido borrar del todo (¿algún archivo abierto en otro programa?). '
                         'Cierra lo que tenga abierto y vuelve a intentarlo.')


CONFIG_RUTA = os.path.join(MOTOR_DIR, 'config', 'configuracion.json')
CONFIG_DEFECTO = {
    'render': {'crf': 20, 'preset': 'veryfast', 'audio_kbps': 192, 'horizontal': [1920, 1080],
               'vertical': [1080, 1920], 'vertical_reparto_mira': 0.5},
    'narracion': {'filtro': 'highpass=f=80', 'bajar_juego': 'threshold=0.02:ratio=8:attack=15:release=400'},
    'deteccion_por_defecto': {'sensibilidad': 1.0, 'solo_mios': False, 'previo': 6.0, 'posterior': 3.0, 'union': 8.0,
                              'mira_antes': 1.5, 'mira_despues': 1.0, 'fps': 30},
    'paletas': [{'id': 'natural', 'nombre': 'Natural', 'css': 'none', 'ffmpeg': ''}],
}


def config():
    """Lee motor/config/configuracion.json (editable a mano). Si falta o esta roto, usa lo de fabrica."""
    c = json.loads(json.dumps(CONFIG_DEFECTO))
    try:
        with open(CONFIG_RUTA, encoding='utf-8') as f:
            usuario = json.load(f)
        for k, v in usuario.items():
            if isinstance(v, dict) and isinstance(c.get(k), dict):
                c[k].update(v)
            else:
                c[k] = v
    except Exception as e:
        print('Aviso: no pude leer configuracion.json (%s); uso valores por defecto' % e)
    return c


def ajustes_defecto():
    a = dict(config()['deteccion_por_defecto'])
    a.update({'paleta': 'natural', 'vineta': False, 'marca_antes': 5.0, 'marca_despues': 3.0})
    return a


AJUSTES_POR_DEFECTO = ajustes_defecto()


TIPOS_CAMARA = ('cuerpo', 'mira', 'otra')
MAX_CAMARAS = 4
MARCA_DEFECTO = {'activa': False, 'nombre': '', 'color': '#ffffff', 'tam': 0.045, 'x': 0.04, 'y': 0.93,
                 'sombra': True, 'logo': None, 'logo_tam': 0.14, 'logo_x': 0.08, 'logo_y': 0.1, 'logo_opacidad': 0.9,
                 'contador': True}


def crear_proyecto(nombre, camaras_lista):
    """camaras_lista: [{nombre, tipo (cuerpo/mira/otra), carpeta, sync (auto/hora)}]. Las que no tienen carpeta se ignoran."""
    nombre = nombre_seguro(nombre)
    d = dir_proyecto(nombre)
    if os.path.exists(ruta_json(nombre)):
        raise ValueError('Ya existe un proyecto con ese nombre')
    cams = []
    for c in camaras_lista or []:
        carpeta = (c.get('carpeta') or '').strip()
        if not carpeta:
            continue
        if not os.path.isdir(carpeta):
            raise ValueError('No existe la carpeta: %s' % carpeta)
        tipo = c.get('tipo') if c.get('tipo') in TIPOS_CAMARA else 'otra'
        cams.append({'id': 'c%d' % (len(cams) + 1), 'nombre': (c.get('nombre') or 'Cámara %d' % (len(cams) + 1)).strip()[:30],
                     'tipo': tipo, 'carpeta': ruta_guardable(carpeta), 'activa': True,
                     'sync': 'hora' if c.get('sync') == 'hora' else 'auto'})
    if not cams:
        raise ValueError('Elige la carpeta de al menos una cámara')
    if len(cams) > MAX_CAMARAS:
        raise ValueError('Como máximo %d cámaras' % MAX_CAMARAS)
    os.makedirs(d, exist_ok=True)
    p = {
        'version': 2, 'nombre': nombre,
        'creado': datetime.now().strftime('%Y-%m-%d %H:%M'),
        'camaras': cams, 'estado': 'nuevo', 'archivos': [], 'momentos': [], 'marcas': [],
        'marca': dict(MARCA_DEFECTO), 'duracion': 0, 'ajustes': ajustes_defecto(),
    }
    escribir_json(ruta_json(nombre), p)
    return p


def _migrar(p):
    """Proyectos de la v1.x (solo 'gopro' y 'runcam') -> lista de camaras."""
    if 'camaras' not in p:
        car = p.get('carpetas') or {}
        cams = []
        usadas = {a['cam'] for a in p.get('archivos', [])}
        if car.get('gopro') or 'gopro' in usadas:
            cams.append({'id': 'gopro', 'nombre': 'Cuerpo', 'tipo': 'cuerpo', 'carpeta': car.get('gopro'), 'activa': True, 'sync': 'auto'})
        if car.get('runcam') or 'runcam' in usadas:
            cams.append({'id': 'runcam', 'nombre': 'Mira', 'tipo': 'mira', 'carpeta': car.get('runcam'), 'activa': True, 'sync': 'auto'})
        p['camaras'] = cams
    p.setdefault('marcas', [])
    marca = dict(MARCA_DEFECTO)
    marca.update(p.get('marca') or {})
    p['marca'] = marca
    for m in p.get('momentos', []):
        m.setdefault('intensidad', 'alta' if m.get('tipo') == 'disparos' else 'media')
    return p


def cargar(nombre):
    p = _migrar(leer_json(ruta_json(nombre)))
    for k, v in ajustes_defecto().items():
        p.setdefault('ajustes', {}).setdefault(k, v)
    return p


def guardar(p):
    escribir_json(ruta_json(p['nombre']), p)


# ----------------------------------------------------------------- copias de seguridad
# Cada vez que se guarda, si la ultima copia tiene mas de COPIA_CADA segundos, se copia
# el proyecto.json ANTERIOR a proyectos/<p>/copias/. Se guardan las ultimas COPIAS_MAX.
COPIA_CADA = 5 * 60
COPIAS_MAX = 20


def dir_copias(nombre):
    return os.path.join(dir_proyecto(nombre), 'copias')


def listar_copias(nombre):
    d = dir_copias(nombre)
    if not os.path.isdir(d):
        return []
    fs = sorted((x for x in os.listdir(d) if x.startswith('proyecto_') and x.endswith('.json')), reverse=True)
    res = []
    for x in fs:
        try:
            q = leer_json(os.path.join(d, x))
            res.append({'archivo': x, 'fecha': time.strftime('%d/%m/%Y %H:%M', time.localtime(os.path.getmtime(os.path.join(d, x)))),
                        'momentos': len(q.get('momentos', [])), 'aceptados': sum(1 for m in q.get('momentos', []) if m.get('estado') == 'si'),
                        'marcas': len(q.get('marcas', []))})
        except Exception:
            pass   # copia danada: no se ofrece
    return res


def copia_seguridad(nombre, forzar=False):
    origen = ruta_json(nombre)
    if not os.path.exists(origen):
        return None
    d = dir_copias(nombre)
    os.makedirs(d, exist_ok=True)
    fs = sorted(x for x in os.listdir(d) if x.startswith('proyecto_') and x.endswith('.json'))
    if fs and not forzar and time.time() - os.path.getmtime(os.path.join(d, fs[-1])) < COPIA_CADA:
        return None
    destino = os.path.join(d, time.strftime('proyecto_%Y%m%d_%H%M%S.json'))
    shutil.copy2(origen, destino)
    os.utime(destino, None)   # fecha = cuando se hizo la copia
    for x in fs[:max(0, len(fs) + 1 - COPIAS_MAX)]:
        try:
            os.remove(os.path.join(d, x))
        except OSError:
            pass
    return destino


def restaurar_copia(nombre, archivo):
    archivo = os.path.basename(archivo)
    ruta = os.path.join(dir_copias(nombre), archivo)
    if not (archivo.startswith('proyecto_') and os.path.exists(ruta)):
        raise ValueError('No encuentro esa copia')
    q = leer_json(ruta)                 # comprueba que se puede leer antes de tocar nada
    copia_seguridad(nombre, forzar=True)  # por si te arrepientes de restaurar
    q['nombre'] = nombre
    escribir_json(ruta_json(nombre), q)


# ----------------------------------------------------------------- camaras

def camaras(p, solo_activas=False):
    return [c for c in p.get('camaras', []) if c.get('activa', True) or not solo_activas]


def camara(p, cid):
    return next((c for c in p.get('camaras', []) if c['id'] == cid), None)


def cam_activa(p, cid):
    c = camara(p, cid)
    return bool(c and c.get('activa', True))


def cam_ref(p, solo_activas=True):
    """Camara principal: la primera de cuerpo (manda el audio y es la base del montaje)."""
    lista = camaras(p, solo_activas)
    for c in lista:
        if c['tipo'] == 'cuerpo':
            return c['id']
    return lista[0]['id'] if lista else None


def ids_mira(p):
    return [c['id'] for c in camaras(p, True) if c['tipo'] == 'mira']


def archivos_cam(p, cid):
    return sorted([a for a in p['archivos'] if a['cam'] == cid and a.get('t0') is not None and not a.get('error')],
                  key=lambda a: a['t0'])


# ----------------------------------------------------------------- escaneo

RE_GOPRO_NUEVO = re.compile(r'^G([XHL])(\d{2})(\d{4})$', re.I)     # GX010123
RE_GOPRO_VIEJO = re.compile(r'^GOPR(\d{4})$', re.I)                 # GOPR0123
RE_GOPRO_CAP = re.compile(r'^GP(\d{2})(\d{4})$', re.I)              # GP010123


def ffprobe(ruta):
    cmd = [_bin('ffprobe'), '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', ruta]
    r = subprocess.run(cmd, capture_output=True, **_popen_kwargs())
    if r.returncode != 0:
        raise RuntimeError('ffprobe no puede leer %s' % os.path.basename(ruta))
    return json.loads(r.stdout.decode('utf-8', 'replace'))


def _fecha(txt):
    if not txt:
        return None
    try:
        return datetime.fromisoformat(txt.replace('Z', '+00:00')).timestamp()
    except Exception:
        return None


def _fps(s):
    for k in ('avg_frame_rate', 'r_frame_rate'):
        v = s.get(k)
        if v and '/' in v:
            a, b = v.split('/')
            if float(b) > 0 and float(a) > 0:
                return float(a) / float(b)
    return 30.0


def info_video(ruta):
    j = ffprobe(ruta)
    fmt = j.get('format', {})
    vs = [s for s in j.get('streams', []) if s.get('codec_type') == 'video' and s.get('disposition', {}).get('attached_pic', 0) == 0]
    au = [s for s in j.get('streams', []) if s.get('codec_type') == 'audio']
    if not vs:
        return None
    v = vs[0]
    tags = dict(fmt.get('tags', {}))
    tags.update({k: val for k, val in v.get('tags', {}).items()})
    tc = None
    for s in j.get('streams', []):
        t = s.get('tags', {}).get('timecode')
        if t:
            tc = t
            break
    tc = tc or tags.get('timecode')
    rot = 0
    for sd in v.get('side_data_list', []) or []:
        if 'rotation' in sd:
            rot = int(sd['rotation'])
    return {
        'dur': float(fmt.get('duration') or v.get('duration') or 0),
        'w': int(v.get('width', 0)), 'h': int(v.get('height', 0)),
        'fps': round(_fps(v), 3), 'codec': v.get('codec_name', '?'),
        'audio': bool(au), 'creacion': _fecha(tags.get('creation_time')),
        'timecode': tc, 'rot': rot,
        'tam': int(fmt.get('size') or os.path.getsize(ruta)),
    }


def _gopro_clave(nombre_sin_ext):
    m = RE_GOPRO_NUEVO.match(nombre_sin_ext)
    if m:
        return int(m.group(3)), int(m.group(2))
    m = RE_GOPRO_VIEJO.match(nombre_sin_ext)
    if m:
        return int(m.group(1)), 0
    m = RE_GOPRO_CAP.match(nombre_sin_ext)
    if m:
        return int(m.group(2)), int(m.group(1))
    return None


def _buscar_lrv(ruta):
    """Copia ligera que la camara guarda al lado: .LRV (GoPro) o .LRF (DJI). Es una copia de revision gratis."""
    d, f = os.path.split(ruta)
    base = os.path.splitext(f)[0]
    candidatos = []
    m = RE_GOPRO_NUEVO.match(base)
    if m:
        candidatos.append('GL%s%s' % (m.group(2), m.group(3)))
    candidatos.append(base)
    try:
        existentes = {x.lower(): x for x in os.listdir(d)}
    except OSError:
        return None
    for c in candidatos:
        for ext in ('.lrv', '.lrf'):
            x = existentes.get((c + ext).lower())
            if x:
                return os.path.join(d, x)
    return None


def _validar_ligera(ruta_ligera, dur_original):
    """La copia ligera solo vale si se puede leer, tiene video H.264 y dura lo mismo."""
    try:
        inf = info_video(ruta_ligera)
    except Exception:
        return None
    if not inf or abs(inf['dur'] - dur_original) > 2.0 or inf['codec'] not in ('h264',):
        return None
    return inf


RE_DJI = re.compile(r'^DJI_(\d{14})_', re.I)


def _fecha_nombre(nombre_sin_ext):
    """DJI_20261213102611_0010_D -> hora de la camara escrita en el nombre."""
    m = RE_DJI.match(nombre_sin_ext)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), '%Y%m%d%H%M%S').timestamp()
    except ValueError:
        return None


def escanear(p, avisar):
    """Lista los videos de las carpetas de todas las camaras. Conserva lo ya procesado."""
    previos = {a['ruta']: a for a in p.get('archivos', [])}
    nuevos = []
    ilegibles = p['ilegibles'] = []
    for c in p['camaras']:
        cid = c['id']
        carpeta = ruta_real(c.get('carpeta'))
        if not carpeta:
            continue
        if not os.path.isdir(carpeta):
            raise RuntimeError('No encuentro la carpeta de «%s»: %s (¿está enchufado el disco?)' % (c['nombre'], carpeta))
        rutas = []
        for raiz, _dirs, fs in os.walk(carpeta):
            for f in fs:
                if f.lower().endswith(EXT_VIDEO) and not f.startswith('._'):
                    rutas.append(os.path.join(raiz, f))
        rutas.sort()
        for i, r in enumerate(rutas):
            avisar('%s: leyendo %s (%d/%d)' % (c['nombre'], os.path.basename(r), i + 1, len(rutas)), (i + 1) / max(1, len(rutas)))
            rg = ruta_guardable(r)
            if rg in previos and previos[rg].get('tam') == os.path.getsize(r) and previos[rg]['cam'] == cid:
                nuevos.append(previos[rg])
                continue
            try:
                inf = info_video(r)
            except Exception as e:
                avisar('  ! %s' % e, None)
                ilegibles.append('%s: no se puede abrir (archivo cortado o dañado)' % os.path.basename(r))
                continue
            if not inf or inf['dur'] < 1:
                continue
            base = os.path.splitext(os.path.basename(r))[0]
            clave = _gopro_clave(base)
            lrv = _buscar_lrv(r)
            inf_lrv = _validar_ligera(lrv, inf['dur']) if lrv else None
            if not inf_lrv:
                lrv = None
            if inf.get('creacion') is None:
                inf['creacion'] = _fecha_nombre(base)
            a = {'id': None, 'cam': cid, 'ruta': rg,
                 'nombre': os.path.basename(r), 'grabacion': clave[0] if clave else None,
                 'capitulo': clave[1] if clave else None,
                 'lrv': ruta_guardable(lrv) if lrv else None,
                 'lrv_audio': bool(inf_lrv and inf_lrv.get('audio')),
                 't0': None, 'deriva': 0.0, 'sync': None}
            a.update(inf)
            nuevos.append(a)
    # ids estables y unicos (los ya analizados conservan el suyo: su analisis se llama asi)
    usados = {a['id'] for a in nuevos if a['id']}
    for a in nuevos:
        if not a['id']:
            k = 0
            while '%s_%03d' % (a['cam'], k) in usados:
                k += 1
            a['id'] = '%s_%03d' % (a['cam'], k)
            usados.add(a['id'])
    p['archivos'] = nuevos
    return p


# ----------------------------------------------------------------- copias de revision + audio

def necesita_proxy(a):
    return not (a['codec'] == 'h264' and a['h'] <= 1088 and a['w'] <= 1920 and a['fps'] <= 61)


def ruta_proxy(p, a):
    return os.path.join(dir_proyecto(p['nombre']), 'revision', a['id'] + '.mp4')


def ruta_analisis(p, a):
    return os.path.join(dir_proyecto(p['nombre']), 'analisis', a['id'] + '.npz')


def fuente_revision(p, a):
    """Lo que reproduce el navegador: copia ligera, LRV de la GoPro o el original."""
    pr = ruta_proxy(p, a)
    if os.path.exists(pr):
        return pr
    if a.get('lrv'):
        lr = ruta_real(a['lrv'])
        if lr and os.path.exists(lr):
            return lr
    return ruta_real(a['ruta'])


def ejecutar_ffmpeg(args, dur_total, avisar, texto, cancelar, cwd=None):
    cmd = [_bin('ffmpeg'), '-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1'] + args
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=cwd, **_popen_kwargs())
    errores = []

    import threading

    def leer_err():
        for linea in proc.stderr:
            errores.append(linea.decode('utf-8', 'replace'))
    th = threading.Thread(target=leer_err, daemon=True)
    th.start()
    ult = 0
    for linea in proc.stdout:
        if cancelar():
            proc.kill()
            raise Cancelado()
        l = linea.decode('utf-8', 'replace').strip()
        if l.startswith('out_time_us=') or l.startswith('out_time_ms='):
            try:
                us = int(l.split('=')[1])
                if time.time() - ult > 0.5 and dur_total > 0:
                    avisar(texto, min(1.0, us / 1e6 / dur_total))
                    ult = time.time()
            except ValueError:
                pass
    proc.wait()
    th.join(timeout=2)
    if proc.returncode != 0:
        raise RuntimeError('ffmpeg falló (%s): %s' % (texto, ''.join(errores[-6:]).strip()))


FLAGS_TOLERANTE = ['-fflags', '+discardcorrupt+genpts', '-err_detect', 'ignore_err']


def _trozo_valido(ruta_mp4, minimo):
    try:
        inf = info_video(ruta_mp4)
        return inf and inf['dur'] >= minimo
    except Exception:
        return False


def procesar_archivo(p, a, avisar, cancelar):
    """Una sola lectura del original: crea la copia de revision (si hace falta) y saca el audio.
    Si el archivo esta danado, aprovecha lo que se pueda leer; si no se puede nada, lanza error
    y el analisis sigue con los demas."""
    rn = ruta_analisis(p, a)
    if os.path.exists(rn):
        return
    os.makedirs(os.path.dirname(rn), exist_ok=True)
    origen = ruta_real(a['ruta'])
    lrv = ruta_real(a['lrv']) if a.get('lrv') else None
    if lrv and not os.path.exists(lrv):
        lrv = None
    raw = rn[:-4] + '.raw'
    hacer_proxy = (not lrv) and necesita_proxy(a)
    # con copia ligera con audio se analiza la ligera: leer 100 GB pasa a leer 3 GB
    fuente = lrv if (lrv and a.get('lrv_audio', True)) else origen
    pr = ruta_proxy(p, a)
    pr_tmp = pr[:-4] + '_tmp.mp4'

    def construir(hw):
        args = (['-hwaccel', 'auto'] if (hacer_proxy and hw) else []) + FLAGS_TOLERANTE + ['-i', fuente]
        if hacer_proxy:
            args += ['-map', '0:v:0', '-map', '0:a:0?',
                     '-vf', 'scale=-2:540,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast',
                     '-crf', '28', '-g', '15', '-c:a', 'aac', '-b:a', '96k', '-ac', '2',
                     '-movflags', '+faststart', pr_tmp]
        if a.get('audio'):
            args += ['-map', '0:a:0', '-vn', '-ac', '1', '-ar', str(SR), '-f', 's16le', raw]
        else:
            args += ['-map', '0:v:0', '-f', 'null', '-']
        return args

    if hacer_proxy:
        os.makedirs(os.path.dirname(pr), exist_ok=True)
    texto = ('Creando copia de revisión + audio: ' if hacer_proxy else 'Sacando audio: ') + a['nombre']
    error = None
    for intento, hw in enumerate((True, False) if hacer_proxy else (False,)):
        try:
            ejecutar_ffmpeg(construir(hw), a['dur'], avisar, texto + ('' if intento == 0 else ' (modo compatible)'), cancelar)
            error = None
            break
        except Cancelado:
            raise
        except RuntimeError as e:
            error = e
            comprobar_escritura(os.path.dirname(rn))   # si el disco no deja escribir, mejor decirlo claro
    if error is not None:
        # archivo danado: ¿se pudo leer una parte?
        audio_ok = os.path.exists(raw) and os.path.getsize(raw) > SR * 2 * 5
        video_ok = (not hacer_proxy) or _trozo_valido(pr_tmp, 5)
        if not (audio_ok and video_ok):
            for f in (raw, pr_tmp):
                if os.path.exists(f):
                    os.remove(f)
            raise ArchivoDanado(str(error))
        a['aviso'] = 'Archivo dañado: solo se ha podido leer una parte (%s)' % mmss(os.path.getsize(raw) / (SR * 2))
    if hacer_proxy and os.path.exists(pr_tmp):
        os.replace(pr_tmp, pr)
    if a.get('audio') and os.path.exists(raw):
        x = np.fromfile(raw, dtype=np.int16)
        feats = caracteristicas(x)
        np.savez(rn, **feats)
        os.remove(raw)
    else:
        n = int(a['dur'] * FPS_A)
        z = np.full(n, -100, np.float16)
        np.savez(rn, hp=z, voz=z, tot=z, env1k=np.zeros(int(a['dur'] * 1000), np.float16))


class ArchivoDanado(Exception):
    pass


def comprobar_escritura(carpeta):
    """Prueba a escribir en el disco. Si falla, el problema es el disco, no el video."""
    prueba = os.path.join(carpeta, '_prueba_escritura.tmp')
    try:
        os.makedirs(carpeta, exist_ok=True)
        with open(prueba, 'wb') as f:
            f.write(b'0' * 1024 * 1024)
            f.flush()
            os.fsync(f.fileno())
        os.remove(prueba)
    except OSError as e:
        raise RuntimeError('No puedo escribir en el disco (%s). Windows suele avisar «Hay un problema con esta unidad»: '
                           'cierra el editor, expulsa el disco con seguridad, vuelve a enchufarlo (mejor en un USB trasero o con otro cable) '
                           'y en el Explorador: clic derecho en el disco → Propiedades → Herramientas → Comprobar. Luego vuelve a analizar: '
                           'sigue donde lo dejó.' % e)


def caracteristicas(x):
    """Energia por bandas cada 10 ms + envolvente a 1 kHz para afinar la sincronia."""
    x = x.astype(np.float32) / 32768.0
    n = len(x) // HOP
    hp = np.empty(n, np.float32)
    voz = np.empty(n, np.float32)
    tot = np.empty(n, np.float32)
    nfft = 128
    ventana = np.hanning(HOP).astype(np.float32)
    frec = np.fft.rfftfreq(nfft, 1.0 / SR)
    b_voz = (frec >= 250) & (frec < 1500)
    b_hp = (frec >= 1500) & (frec < 3900)
    bloque = 200000
    for i in range(0, n, bloque):
        j = min(n, i + bloque)
        fr = x[i * HOP:j * HOP].reshape(j - i, HOP) * ventana
        esp = np.abs(np.fft.rfft(fr, nfft, axis=1)) ** 2
        hp[i:j] = esp[:, b_hp].sum(1)
        voz[i:j] = esp[:, b_voz].sum(1)
        tot[i:j] = esp.sum(1)
    db = lambda e: (10 * np.log10(e + 1e-9)).astype(np.float16)
    y = np.abs(np.diff(x, prepend=0) - 0.0)  # derivada = filtro paso alto sencillo
    m = len(y) // 8
    env1k = y[:m * 8].reshape(m, 8).max(1)
    return {'hp': db(hp), 'voz': db(voz), 'tot': db(tot), 'env1k': env1k.astype(np.float16)}


# ----------------------------------------------------------------- sincronizacion

def _onset(hp_db):
    """Rasgo para sincronizar: solo los golpes que sobresalen del ruido de fondo (disparos,
    gritos, golpes). Escaso y nitido, asi la correlacion da un pico claro."""
    h = hp_db.astype(np.float32)
    if len(h) < 50:
        return np.zeros(len(h), np.float32)
    base = _mediana_movil(h, 300)
    d = h - base
    subida = np.maximum(0, np.diff(h, prepend=h[:1]))
    o = np.maximum(0, d - 6) * (subida > 2)
    return np.sqrt(o)


def _xcorr_fft(ref, q):
    n = 1
    while n < len(ref) + len(q):
        n *= 2
    F = np.fft.rfft(ref, n) * np.conj(np.fft.rfft(q, n))
    c = np.fft.irfft(F, n)
    # lag k>=0: ref[k+i] ~ q[i]; lags negativos al final
    return c, n


def _cargar_feats(p, a, cache):
    if a['id'] not in cache:
        d = np.load(ruta_analisis(p, a))
        cache[a['id']] = {k: d[k] for k in d.files}
    return cache[a['id']]


def _colocar_por_reloj(lista):
    """Coloca los archivos de UNA camara usando su reloj y su numeracion (capitulos GoPro, cortes DJI)."""
    if lista and all(a['grabacion'] is not None for a in lista):
        lista.sort(key=lambda a: (a['grabacion'], a['capitulo'] or 0, a['nombre']))
        por_numero = True
    else:
        lista.sort(key=lambda a: (a['creacion'] or 0, a['nombre']))
        por_numero = False
    t_fin = None
    grab_prev = None
    for a in lista:
        if por_numero and a['grabacion'] == grab_prev and t_fin is not None:
            a['t0'] = t_fin            # capitulos seguidos: sin hueco
            a['sync'] = {'metodo': 'capitulo', 'confianza': 1}
        else:
            c = a['creacion']
            if c is None or (t_fin is not None and c < t_fin - 3):
                c = (t_fin or 0) + 2.0   # reloj ausente o hacia atras: se pone a continuacion
                a['sync'] = {'metodo': 'orden', 'confianza': 0}
            elif t_fin is not None and abs(c - t_fin) < 3.0:
                c = t_fin                # archivo partido por la camara (DJI corta cada ~4 GB): va pegado
                a['sync'] = {'metodo': 'capitulo', 'confianza': 0.9}
            else:
                a['sync'] = {'metodo': 'reloj', 'confianza': 0.5}
            a['t0'] = c
        a['deriva'] = 0.0
        t_fin = a['t0'] + a['dur']
        grab_prev = a['grabacion']


def sincronizar(p, avisar):
    """La camara principal se coloca por su reloj; las demas se encajan contra ella por el sonido
    (o por la hora, si el usuario lo eligio). Si otra camara demuestra que un archivo de la principal
    esta mal colocado, se corrige y se repite."""
    for a in p['archivos']:
        if a.get('error'):
            a['t0'] = None
    validos = [a for a in p['archivos'] if not a.get('error')]
    cache = {}
    ref = cam_ref(p, solo_activas=False)
    por_cam = {c['id']: [a for a in validos if a['cam'] == c['id']] for c in p['camaras']}
    ref_lista = por_cam.get(ref) or []
    if not ref_lista:   # la principal no tiene videos: manda la primera que tenga
        for c in p['camaras']:
            if por_cam.get(c['id']):
                ref, ref_lista = c['id'], por_cam[c['id']]
                break
    _colocar_por_reloj(ref_lista)
    otras = [c for c in p['camaras'] if c['id'] != ref and por_cam.get(c['id'])]
    for c in otras:
        _colocar_por_reloj(por_cam[c['id']])
        if c.get('sync') == 'hora':
            for a in por_cam[c['id']]:
                a['sync'] = dict(a['sync'] or {}, metodo='hora')
    for vuelta in range(3):
        corr_total = {}
        for c in otras:
            if c.get('sync') == 'hora':
                continue
            corr_total.update(_alinear(p, ref_lista, por_cam[c['id']], cache, avisar, c['nombre']))
        if not corr_total:
            break
        orden = sorted(ref_lista, key=lambda x: x['t0'])
        for gid, d in corr_total.items():
            idx = next(i for i, x in enumerate(orden) if x['id'] == gid)
            orden[idx]['t0'] -= d
            orden[idx]['sync'] = {'metodo': 'audio_puente', 'confianza': 0.8}
            j = idx + 1
            while j < len(orden) and orden[j]['sync'].get('metodo') == 'capitulo':
                orden[j]['t0'] -= d
                j += 1
    # origen comun en 0
    todos = [a for a in validos if a['t0'] is not None]
    if todos:
        cero = min(a['t0'] for a in todos)
        for a in todos:
            a['t0'] = round(a['t0'] - cero, 4)
        p['origen_reloj'] = cero
        p['duracion'] = max(a['t0'] + a['dur'] * (1 + a.get('deriva', 0)) for a in todos)
    return p


def _cubre(lista, t):
    for a in lista:
        if a['t0'] is not None and a['t0'] <= t < a['t0'] + a['dur'] * (1 + a.get('deriva', 0)):
            return a
    return None


def _alinear(p, gop, run, cache, avisar, nombre_cam=''):
    """Encaja cada archivo de una camara contra el audio de la camara principal.
    Devuelve correcciones {id_archivo_cuerpo: segundos} cuando la mira demuestra que
    un archivo del cuerpo esta mal colocado por su reloj (hace de puente entre archivos)."""
    correcciones = {}
    base = min(a['t0'] for a in gop)
    fin = max(a['t0'] + a['dur'] for a in gop)
    L = int((fin - base) * FPS_A) + 10
    ref = np.zeros(L, np.float32)
    for a in gop:
        o = _onset(_cargar_feats(p, a, cache)['hp'])
        i = int(round((a['t0'] - base) * FPS_A))
        ref[i:i + len(o)] = o[:max(0, L - i)]
    ref -= ref.mean()
    Fref = None
    nfft_ref = None
    buenos = []
    for k, a in enumerate(run):
        avisar('Sincronizando %s por sonido: %s (%d/%d)' % (nombre_cam, a['nombre'], k + 1, len(run)), (k + 1) / len(run))
        q = _onset(_cargar_feats(p, a, cache)['hp']).astype(np.float32)
        q -= q.mean()
        n = 1
        while n < L + len(q):
            n *= 2
        if nfft_ref != n:
            Fref = np.fft.rfft(ref, n)
            nfft_ref = n
        c = np.fft.irfft(Fref * np.conj(np.fft.rfft(q, n)), n)
        # lags validos: desde -len(q)+1 hasta L-1
        lags = np.concatenate([np.arange(0, L), np.arange(-len(q) + 1, 0)])
        vals = np.concatenate([c[:L], c[n - len(q) + 1:]])
        # exige solapamiento minimo de 20 s (o la mitad del archivo)
        minsol = min(len(q) // 2, 20 * FPS_A)
        sol = np.minimum(L, lags + len(q)) - np.maximum(0, lags)
        vals = np.where(sol >= minsol, vals, -np.inf)
        ib = int(np.argmax(vals))
        pico = vals[ib]
        fin_ = vals[np.isfinite(vals)]
        med = np.median(fin_)
        mad = np.median(np.abs(fin_ - med)) * 1.4826 + 1e-9
        z = (pico - med) / mad
        # segundo pico fuera de +-1 s
        v2 = vals.copy()
        lo, hi = max(0, ib - FPS_A), min(len(v2), ib + FPS_A)
        v2[lo:hi] = -np.inf
        segundo = np.max(v2) if np.isfinite(np.max(v2)) else med
        ratio = (pico - med) / max(1e-9, segundo - med)
        a['_xc'] = (lags, vals, med, mad)
        if z > 12 and ratio > 1.25:
            a['t0'] = base + lags[ib] / FPS_A
            a['sync'] = {'metodo': 'audio', 'confianza': round(float(min(1.0, (ratio - 1) / 1.5)), 2), 'z': round(float(z), 1)}
            _afinar(p, a, gop, cache, correcciones)
            buenos.append(a)
        else:
            a['sync'] = {'metodo': 'sin_match', 'confianza': 0, 'z': round(float(z), 1)}
    # los que no encajan: reloj de la RunCam + desfase medio de los que si encajaron
    desf = [b['t0'] - b['creacion'] for b in buenos if b.get('creacion')]
    # segunda pasada: buscar el pico solo cerca de donde dice el reloj (+-3 s)
    if desf:
        off = float(np.median(desf))
        for a in run:
            if a['sync']['metodo'] != 'sin_match' or not a.get('creacion'):
                continue
            lags, vals, med, mad = a['_xc']
            pred = (a['creacion'] + off - base) * FPS_A
            cerca = np.abs(lags - pred) <= 3 * FPS_A
            if cerca.any():
                v = np.where(cerca, vals, -np.inf)
                ib = int(np.argmax(v))
                z = (v[ib] - med) / mad
                if z > 8:
                    a['t0'] = base + lags[ib] / FPS_A
                    a['sync'] = {'metodo': 'audio', 'confianza': 0.6, 'z': round(float(z), 1)}
                    _afinar(p, a, gop, cache, correcciones)
    for a in run:
        a.pop('_xc', None)
        if a['sync']['metodo'] == 'sin_match':
            if desf and a.get('creacion'):
                a['t0'] = a['creacion'] + float(np.median(desf))
                a['sync'] = {'metodo': 'reloj', 'confianza': 0.3}
            elif a.get('creacion') and base - 6 * 3600 < a['creacion'] < base + 6 * 3600:
                # sin ninguna referencia comun: se coloca por reloj tal cual (revisar a mano)
                a['t0'] = a['creacion']
                a['sync'] = {'metodo': 'reloj_sin_verificar', 'confianza': 0}
            else:
                a['t0'] = base
                a['sync'] = {'metodo': 'manual', 'confianza': 0}
            a['deriva'] = 0.0
    return correcciones


def _env1k_global(p, gop, cache, g0, g1):
    """Envolvente a 1 kHz de la GoPro entre los tiempos globales g0 y g1."""
    n = int(round((g1 - g0) * 1000))
    out = np.zeros(n, np.float32)
    for a in gop:
        a0, a1 = a['t0'], a['t0'] + a['dur']
        if a1 <= g0 or a0 >= g1:
            continue
        e = _cargar_feats(p, a, cache)['env1k'].astype(np.float32)
        s = max(g0, a0)
        f = min(g1, a1)
        i0 = int(round((s - a0) * 1000))
        j0 = int(round((s - g0) * 1000))
        k = min(int(round((f - s) * 1000)), len(e) - i0, n - j0)
        if k > 0:
            out[j0:j0 + k] = e[i0:i0 + k]
    return out


def _onset1k(e):
    """Igual que _onset pero a 1 ms: solo lo que sobresale >12 dB del fondo."""
    l = 20 * np.log10(e + 1e-5)
    if len(l) == 0:
        return l
    o = np.maximum(0, l - np.median(l) - 12)
    o = np.sqrt(o)
    return o - o.mean()


def _corr_valida(r, q):
    """Correlacion 'valid' de r con q (len(r) >= len(q)) usando FFT."""
    n = 1
    while n < len(r) + len(q):
        n *= 2
    c = np.fft.irfft(np.fft.rfft(r, n) * np.conj(np.fft.rfft(q, n)), n)
    return c[:len(r) - len(q) + 1]


def _recta_robusta(x, y):
    """Recta y = b*x + c resistente a ventanas erroneas (Theil-Sen + reajuste con las buenas)."""
    if len(x) == 0:
        return 0.0, 0.0
    if len(x) < 3:
        return 0.0, float(np.median(y))
    pend = [(y[j] - y[i]) / (x[j] - x[i]) for i in range(len(x)) for j in range(i + 1, len(x)) if x[j] != x[i]]
    b = float(np.median(pend)) if pend else 0.0
    c = float(np.median(y - b * x))
    ok = np.abs(y - (b * x + c)) < 0.008
    if ok.sum() >= 3:
        b, c = np.polyfit(x[ok], y[ok], 1)
    if abs(b) > 3e-4:          # ningun reloj real se desvia tanto: se ignora la deriva
        b, c = 0.0, float(np.median(y))
    return float(b), float(c)


def _afinar(p, a, gop, cache, correcciones=None):
    """Afina al milisegundo y mide la deriva entre relojes con ventanas de 20 s.
    Cada ventana busca +-3 s, asi detecta si un archivo del cuerpo esta mal colocado."""
    e = _cargar_feats(p, a, cache)['env1k'].astype(np.float32)
    dur = a['dur']
    margen = 3.0
    win = min(20.0, dur)
    pasos = []        # (t_local_centro, lag, id_cuerpo)
    t = 0.0
    while t + win <= dur + 1e-6:
        q = _onset1k(e[int(t * 1000):int((t + win) * 1000)])
        if len(q) > 100 and q.max() > 0.5:
            g0 = a['t0'] + t - margen
            r = _onset1k(_env1k_global(p, gop, cache, g0, g0 + win + 2 * margen))
            if len(r) > len(q):
                c = _corr_valida(r, q)
                ib = int(np.argmax(c))
                med = np.median(c)
                mad = np.median(np.abs(c - med)) * 1.4826 + 1e-9
                z = (c[ib] - med) / mad
                c2 = c.copy()
                c2[max(0, ib - 300):ib + 300] = -np.inf   # fuera de la propia rafaga
                seg = np.max(c2) if np.isfinite(np.max(c2)) else med
                claridad = (c[ib] - med) / max(1e-9, seg - med)   # pico principal vs el siguiente
                z = min(z, 1e3) if claridad > 1.3 else 0
                if z > 8:
                    lag = ib / 1000.0 - margen
                    g = _cubre(gop, a['t0'] + t + win / 2 + lag)
                    pasos.append((t + win / 2, lag, g['id'] if g else None, float(claridad)))
        t += 30.0
    if os.environ.get('DBG'):
        print('PASOS', a['nombre'], round(a['t0'], 3), [(round(u, 1), round(v * 1000, 1), g, round(zz)) for u, v, g, zz in pasos])
    if not pasos:
        return
    grupos = {}
    for x, y, g, zz in pasos:
        grupos.setdefault(g, []).append((x, y, zz))
    # grupo principal = archivo del cuerpo con mas ventanas; su mediana marca la referencia
    principal = max(grupos, key=lambda g: len(grupos[g]))
    ref_lag = float(np.median([v for _, v, _ in grupos[principal]]))
    inl = [(u, v) for u, v, _, _ in pasos if abs(v - ref_lag) < 0.03]
    x = np.array([u for u, _ in inl])
    y = np.array([v for _, v in inl])
    b, c0 = _recta_robusta(x, y)
    # otros archivos del cuerpo que la mira ve desplazados -> correccion (si hay pruebas claras)
    if correcciones is not None:
        for g, lista in grupos.items():
            if g is None:
                continue
            arch_g = next((z for z in gop if z['id'] == g), None)
            if not arch_g or (arch_g.get('sync') or {}).get('confianza') == 1:
                continue        # capitulo GoPro: su posicion es segura
            difs = np.array([v - (b * u + c0) for u, v, _ in lista])
            dif = float(np.median(difs))
            acuerdo = np.sum(np.abs(difs - dif) < 0.02)
            fuerte = max(zz for _, _, zz in lista)
            if abs(dif) > 0.03 and (acuerdo >= 2 or fuerte > 2.0) and g not in correcciones:
                correcciones[g] = dif
    a['t0'] = a['t0'] + float(c0)
    a['deriva'] = float(b)
    a['sync']['ventanas'] = int(len(x))


# ----------------------------------------------------------------- deteccion

def _mediana_movil(x, ancho):
    """Mediana movil aproximada (bloques) - barata para horas de audio."""
    blq = max(1, ancho // 6)
    n = len(x)
    nb = (n + blq - 1) // blq
    pad = np.concatenate([x, np.full(nb * blq - n, x[-1] if n else 0, x.dtype)])
    med_b = np.median(pad.reshape(nb, blq), axis=1)
    k = 3
    ext = np.concatenate([np.full(k, med_b[0]), med_b, np.full(k, med_b[-1])])
    ventanas = np.lib.stride_tricks.sliding_window_view(ext, 2 * k + 1)
    suav = np.median(ventanas, axis=1)
    return np.repeat(suav, blq)[:n]


def detectar_disparos(hp_db, sens, voz_db=None):
    """Disparo = golpe seco en agudos: sube de golpe (<30 ms), sobresale del fondo y,
    a diferencia de la voz, no tiene mas energia en graves que en agudos."""
    h = hp_db.astype(np.float32)
    if len(h) < 50:
        return np.array([], int), np.array([])
    base = _mediana_movil(h, 300)
    d = h - base
    umbral = 9.0 / max(0.3, sens)
    subida = h - np.minimum.reduce([np.roll(h, k) for k in (2, 3, 4)])
    loc = np.ones(len(h), bool)
    for k in (1, 2):
        loc &= h >= np.roll(h, k)
        loc &= h > np.roll(h, -k)
    cand = (d > umbral) & (subida > 4.0) & loc
    if voz_db is not None:
        cand &= (h - voz_db.astype(np.float32)) > -6.0
    cand[:4] = False
    idx = np.nonzero(cand)[0]
    return idx, d[idx]


def detectar_voz(voz_db, hp_db):
    v = voz_db.astype(np.float32)
    if len(v) < 50:
        return np.zeros(len(v), bool), v
    base = _mediana_movil(v, 1000)
    d = v - base
    k = 25
    suav = np.convolve(d, np.ones(k) / k, mode='same')
    tonal = (v - hp_db.astype(np.float32)) > 3      # la voz tiene mas energia en graves que en agudos
    activa = (suav > 7) & tonal
    # quitar islas < 0.3 s
    return activa, suav


def _tramos(bool_arr, min_len):
    if not len(bool_arr):
        return []
    b = np.concatenate([[False], bool_arr, [False]]).astype(np.int8)
    dif = np.diff(b)
    ini = np.nonzero(dif == 1)[0]
    fin = np.nonzero(dif == -1)[0]
    return [(i, f) for i, f in zip(ini, fin) if f - i >= min_len]


# ----------------------------------------------------------------- solo mis disparos
# Tus disparos se distinguen de los de los demas y de los ruidos de camara por:
#  1) volumen: en la camara de la mira (pegada a tu replica) suenan muchisimo mas fuerte;
#     en la de cuerpo/casco tambien, aunque menos;
#  2) comparacion entre camaras: tu disparo suena mucho mas en la mira que en el cuerpo;
#     uno lejano suena parecido en las dos;
#  3) timbre: un disparo es un chasquido agudo; un golpe a la camara es grave y apagado;
#  4) lo aprendido de tus kills (K): el disparo mas fuerte justo antes de cada K es tuyo.
MIO_DB_MIRA = 18.0      # dB sobre el fondo para contar como tuyo (camara en la replica)
MIO_DB_CUERPO = 14.0    # idem en camara de cuerpo/casco
MIO_DIF_CAMARAS = 5.0   # dB mas fuerte en tu camara que en las otras


def camara_propia(p):
    """Camara que mejor oye TUS disparos: la de la mira si la hay; si no, la principal."""
    acts = camaras(p, True)
    for c in acts:
        if c.get('tipo') == 'mira':
            return c['id']
    return cam_ref(p)


class _Oido:
    """Nivel de disparo (dB sobre el fondo) de una camara en cualquier instante global."""

    def __init__(self, p, cam, cache):
        self.tramos = []
        for a in p['archivos']:
            if a['cam'] != cam or a['t0'] is None or a.get('error'):
                continue
            try:
                f = _cargar_feats(p, a, cache)
            except Exception:
                continue
            h = f['hp'].astype(np.float32)
            if len(h) < 50:
                continue
            self.tramos.append((a['t0'], 1 + a.get('deriva', 0), h - _mediana_movil(h, 300)))

    def nivel(self, t, ventana=4):
        for t0, esc, d in self.tramos:
            i = int(round((t - t0) / esc * FPS_A))
            if 0 <= i < len(d):
                return float(d[max(0, i - ventana):i + ventana + 1].max())
        return None


def filtrar_mios(p, disparos_cam, oidos, aj, avisos=None):
    """disparos_cam: [(t, fuerza_d, cam, timbre_ok)] de la camara propia. Devuelve los tuyos."""
    if not disparos_cam:
        return []
    sens = max(0.3, aj.get('sensibilidad', 1.0))
    propia = disparos_cam[0][2]
    tipo = (camara(p, propia) or {}).get('tipo')
    umbral = (MIO_DB_MIRA if tipo == 'mira' else MIO_DB_CUERPO) / sens
    otras = [o for c, o in oidos.items() if c != propia]
    dif_min = MIO_DIF_CAMARAS / sens

    # aprender de las kills: el disparo mas fuerte en los 3 s antes de cada K
    kills = sorted(m['t'] for m in p.get('marcas', []) if m.get('tipo') == 'kill')
    ts = np.array([x[0] for x in disparos_cam])
    aprendidos = []
    for tk in kills:
        sel = [x for x in disparos_cam if tk - 3.0 <= x[0] <= tk + 0.3]
        if sel:
            aprendidos.append(max(x[1] for x in sel))
    if len(aprendidos) >= 3:
        umbral = min(umbral, max(9.0 / sens, float(np.median(aprendidos)) - 8.0))
        if avisos is not None:
            avisos.append('🎯 «Solo mis disparos» ha aprendido de %d kills: tus disparos suenan ~%.0f dB sobre el fondo.'
                          % (len(aprendidos), float(np.median(aprendidos))))
    mios = []
    for t, fz, cam, timbre_ok in disparos_cam:
        if not timbre_ok or fz < umbral:
            continue
        if otras:
            nv = [o.nivel(t) for o in otras]
            nv = [x for x in nv if x is not None]
            if nv and fz - max(nv) < dif_min:
                continue     # suena casi igual en las otras camaras: es de otro jugador
        mios.append((t, fz, cam))
    return mios


def detectar(p, avisar, avisos=None):
    aj = p['ajustes']
    cache = {}
    dur = p.get('duracion', 0)
    n = int(dur * FPS_A) + 1
    disparos = []           # (t_global, fuerza, cam)
    voz_g = np.zeros(n, bool)
    grito_g = np.zeros(n, np.float32)
    activas = {c['id'] for c in camaras(p, True)}
    ref = cam_ref(p)
    solo_mios = bool(aj.get('solo_mios'))
    propia = camara_propia(p) if solo_mios else None
    mios_cand = []
    arch = [a for a in p['archivos'] if a['t0'] is not None and not a.get('error') and a['cam'] in activas]
    for k, a in enumerate(arch):
        avisar('Buscando disparos y voz: %s' % a['nombre'], (k + 1) / max(1, len(arch)))
        f = _cargar_feats(p, a, cache)
        idx, fuerza = detectar_disparos(f['hp'], aj['sensibilidad'], f['voz'])
        esc = 1 + a.get('deriva', 0)
        if solo_mios:
            if a['cam'] == propia:
                h = f['hp'].astype(np.float32)
                tot = f['tot'].astype(np.float32)
                vz = f['voz'].astype(np.float32)
                for i, fz in zip(idx, fuerza):
                    # timbre: agudo y no dominado por graves (golpes a la camara, viento, manipulacion)
                    timbre_ok = (h[i] - vz[i]) > 0 and (h[i] - tot[i]) > -10
                    mios_cand.append((a['t0'] + i / FPS_A * esc, float(fz), a['cam'], bool(timbre_ok)))
        else:
            for i, fz in zip(idx, fuerza):
                disparos.append((a['t0'] + i / FPS_A * esc, float(fz), a['cam']))
        if a['cam'] == ref:      # la voz se escucha en la camara principal
            act, suav = detectar_voz(f['voz'], f['hp'])
            i0 = int(round(a['t0'] * FPS_A))
            m = min(len(act), n - i0)
            if m > 0:
                voz_g[i0:i0 + m] |= act[:m]
                grito_g[i0:i0 + m] = np.maximum(grito_g[i0:i0 + m], suav[:m])
    if solo_mios:
        oidos = {c: _Oido(p, c, cache) for c in activas}
        disparos = filtrar_mios(p, sorted(mios_cand), oidos, aj, avisos)
    disparos.sort()
    dedup = []                  # el mismo disparo oido por varias camaras cuenta una vez
    for t, fz, cam in disparos:
        if dedup and t - dedup[-1][0] < 0.035:
            if fz > dedup[-1][1]:
                dedup[-1] = (t, fz, cam)
            continue
        dedup.append((t, fz, cam))
    disparos = dedup
    umbral = 9.0 / max(0.3, aj['sensibilidad'])

    grupos = []
    for t, fz, cam in disparos:
        if grupos and t - grupos[-1][-1][0] <= aj['union']:
            grupos[-1].append((t, fz, cam))
        else:
            grupos.append([(t, fz, cam)])
    momentos = []
    for g in grupos:
        fmax = max(x[1] for x in g)
        if len(g) < 2 and fmax < umbral + 3:
            continue
        momentos.append({'ini': g[0][0] - aj['previo'], 'fin': g[-1][0] + aj['posterior'],
                         'disparos': [round(x[0], 3) for x in g], 'tipo': 'disparos', 'fuerza': fmax})
    if n > 0 and voz_g.any():   # gritos fuertes sin disparos cerca ("¡tocado!", "¡cuidado!")
        lim = np.percentile(grito_g[voz_g], 92) if voz_g.sum() > 100 else 99
        fuertes = voz_g & (grito_g > max(lim, 14))
        for i, f in _tramos(fuertes, 30):
            t0, t1 = i / FPS_A, f / FPS_A
            if any(m['ini'] - 3 < t1 and m['fin'] + 3 > t0 for m in momentos):
                continue
            momentos.append({'ini': t0 - 4, 'fin': t1 + 3, 'disparos': [], 'tipo': 'voz', 'fuerza': float(grito_g[i:f].max())})

    def silencio_antes(t):
        i = int(t * FPS_A)
        lim = max(0, i - 4 * FPS_A)
        while i > lim and i < n and voz_g[i]:
            i -= 1
        return i / FPS_A

    def silencio_despues(t):
        i = int(t * FPS_A)
        lim = min(n - 1, i + 4 * FPS_A)
        while 0 <= i < lim and voz_g[i]:
            i += 1
        return i / FPS_A

    for m in momentos:      # no cortar frases: el borde se mueve hasta el silencio (max 4 s)
        m['ini'] = max(0.0, silencio_antes(max(0.0, m['ini'])) - 0.2)
        m['fin'] = min(dur, silencio_despues(min(dur, m['fin'])) + 0.2)
    momentos.sort(key=lambda m: m['ini'])
    unidos = []
    for m in momentos:
        if unidos and m['ini'] <= unidos[-1]['fin'] + 0.5:
            u = unidos[-1]
            u['fin'] = max(u['fin'], m['fin'])
            u['disparos'] += m['disparos']
            u['fuerza'] = max(u['fuerza'], m['fuerza'])
            if m['tipo'] == 'disparos':
                u['tipo'] = 'disparos'
        else:
            unidos.append(m)
    for m in unidos:
        i0, i1 = int(m['ini'] * FPS_A), int(m['fin'] * FPS_A)
        habla = float(voz_g[i0:i1].sum()) / FPS_A if n else 0
        m['habla'] = round(habla, 1)
        m['puntuacion'] = round(len(m['disparos']) * 1.0 + min(habla, 10) * 0.6 + max(0, m['fuerza'] - umbral) * 0.3, 1)
    # intensidad: el tercio mas movido = alta
    if unidos:
        corte = np.percentile([m['puntuacion'] for m in unidos], 60)
        for m in unidos:
            m['intensidad'] = 'alta' if (m['tipo'] == 'disparos' and m['puntuacion'] >= corte) else 'media'
    # el resto de la partida en fragmentos tranquilos (para no perder nada), cortados en silencios
    tranquilos = []
    for s0, s1 in _cobertura_union(p):
        huecos = [(s0, s1)]
        for m in unidos:
            nuevos_h = []
            for h0, h1 in huecos:
                if m['fin'] <= h0 or m['ini'] >= h1:
                    nuevos_h.append((h0, h1))
                    continue
                if m['ini'] > h0:
                    nuevos_h.append((h0, m['ini']))
                if m['fin'] < h1:
                    nuevos_h.append((m['fin'], h1))
            huecos = nuevos_h
        for h0, h1 in huecos:
            if h1 - h0 < 3:
                continue
            piezas_n = max(1, int(math.ceil((h1 - h0) / 45.0)))
            bordes = [h0]
            for k in range(1, piezas_n):
                ideal = h0 + (h1 - h0) * k / piezas_n
                mejor = ideal
                for d in np.arange(0, 6, 0.2):   # buscar un silencio cerca del corte ideal
                    for c in (ideal - d, ideal + d):
                        i = int(c * FPS_A)
                        if 0 <= i < n and not voz_g[max(0, i - 20):i + 20].any():
                            mejor = c
                            break
                    else:
                        continue
                    break
                bordes.append(mejor)
            bordes.append(h1)
            for a0, a1 in zip(bordes[:-1], bordes[1:]):
                if a1 - a0 >= 3:
                    i0, i1 = int(a0 * FPS_A), int(a1 * FPS_A)
                    tranquilos.append({'ini': round(a0, 2), 'fin': round(a1, 2), 'disparos': [], 'tipo': 'tranquilo',
                                       'intensidad': 'baja', 'fuerza': 0, 'puntuacion': 0,
                                       'habla': round(float(voz_g[i0:i1].sum()) / FPS_A, 1) if n else 0})
    todos = unidos + tranquilos
    for m in todos:
        m['camaras'] = camaras_auto(p, m)
    # conservar lo que el usuario ya reviso
    revisados = [m for m in p.get('momentos', []) if m.get('estado') in ('si', 'no') or m.get('editado')]
    nuevos = [m for m in todos if not any(r['ini'] < m['fin'] - 0.5 and r['fin'] > m['ini'] + 0.5 for r in revisados)]
    sig = max([int(str(m.get('id', 'm0'))[1:]) for m in p.get('momentos', []) if re.match(r'^m\d+$', str(m.get('id', '')))] + [0]) + 1
    for m in nuevos:
        m['id'] = 'm%d' % sig
        sig += 1
        m['estado'] = 'pendiente'
        m['nota'] = ''
        m['narracion'] = None
    p['momentos'] = sorted(revisados + nuevos, key=lambda m: m['ini'])
    seg = int(dur) + 1
    act = np.zeros(seg, np.float32)
    for t, fz, cam in disparos:
        if 0 <= int(t) < seg:
            act[int(t)] += 1
    vz = np.zeros(seg, np.float32)
    if n:
        m = (len(voz_g) // FPS_A) * FPS_A
        vz[:m // FPS_A] = voz_g[:m].reshape(-1, FPS_A).mean(1)
    p['actividad'] = {'disparos': [int(x) for x in act], 'voz': [round(float(x), 2) for x in vz]}
    p['disparos'] = [round(t, 2) for t, _, _ in disparos]
    return p


def _cobertura_union(p):
    """Tramos de la partida en los que alguna camara activa grabo."""
    tr = sorted((a['t0'], a['t0'] + a['dur'] * (1 + a.get('deriva', 0)))
                for c in camaras(p, True) for a in archivos_cam(p, c['id']))
    out = []
    for s0, s1 in tr:
        if out and s0 <= out[-1][1] + 1.0:
            out[-1] = (out[-1][0], max(out[-1][1], s1))
        else:
            out.append((s0, s1))
    return out


def cobertura(p, cid, t):
    if not cam_activa(p, cid):
        return None
    return _cubre(archivos_cam(p, cid), t)


def camaras_auto(p, m):
    """Camara principal por defecto; mira desde X s antes de cada rafaga hasta X s despues."""
    aj = p['ajustes']
    base = cam_ref(p)
    if base is None:
        return []
    miras = [c for c in ids_mira(p) if c != base]
    cambios = [{'t': round(float(m['ini']), 3), 'cam': base}]
    if not miras:
        return cambios
    rafagas = []
    for t in sorted(m.get('disparos') or []):
        if rafagas and t - rafagas[-1][1] < 3.0:
            rafagas[-1][1] = t
        else:
            rafagas.append([t, t])
    for a, b in rafagas:
        mira = next((c for c in miras if cobertura(p, c, a)), None)
        if not mira:
            continue
        ia = max(m['ini'], a - aj['mira_antes'])
        ib = min(m['fin'], b + aj['mira_despues'])
        ult = cambios[-1]
        if ult['cam'] == mira and ult.get('_fin') is not None and ia - ult['_fin'] < 1.5:
            ult['_fin'] = max(ult['_fin'], ib)      # rafagas seguidas: se queda en la mira
            continue
        if abs(ia - ult['t']) < 0.05 and ult['cam'] == base:
            cambios[-1] = {'t': round(ia, 3), 'cam': mira, '_fin': ib}
        else:
            cambios.append({'t': round(ia, 3), 'cam': mira, '_fin': ib})
    salida = []
    for c in cambios:
        salida.append({'t': round(float(c['t']), 3), 'cam': c['cam']})
        if c.get('_fin') is not None and c['_fin'] < m['fin'] - 0.3:
            salida.append({'t': round(float(c['_fin']), 3), 'cam': base})
    limpio = []
    for c in sorted(salida, key=lambda c: c['t']):
        if limpio and limpio[-1]['cam'] == c['cam']:
            continue
        if limpio and abs(limpio[-1]['t'] - c['t']) < 0.05:
            limpio[-1] = c
            continue
        limpio.append(c)
    return limpio


# ----------------------------------------------------------------- render

def _cortes_cobertura(p, g0, g1):
    pts = {g0, g1}
    for c in camaras(p, True):
        for a in archivos_cam(p, c['id']):
            for t in (a['t0'], a['t0'] + a['dur'] * (1 + a.get('deriva', 0))):
                if g0 < t < g1:
                    pts.add(t)
    return sorted(pts)


def _archivo_en(p, cid, t):
    a = cobertura(p, cid, t)
    if not a:
        return None
    return a, (t - a['t0']) / (1 + a.get('deriva', 0))


def tramos_momento(p, m):
    """Divide un momento en tramos con un solo archivo por camara. Cada tramo: camara en pantalla + fuentes."""
    base = cam_ref(p)
    orden = [c['id'] for c in camaras(p, True)]
    if base in orden:
        orden.remove(base)
        orden.insert(0, base)
    cambios = sorted(m.get('camaras') or [{'t': m['ini'], 'cam': base}], key=lambda c: c['t'])
    pts = set(_cortes_cobertura(p, m['ini'], m['fin']))
    for c in cambios:
        if m['ini'] < c['t'] < m['fin']:
            pts.add(c['t'])
    pts = sorted(pts)
    tramos = []
    for a, b in zip(pts[:-1], pts[1:]):
        if b - a < 0.02:
            continue
        mid = (a + b) / 2
        elegida = base
        for c in cambios:
            if c['t'] <= mid:
                elegida = c['cam']
        fuentes = {}
        for cid in orden:
            x = _archivo_en(p, cid, mid)
            if x:
                arch = x[0]
                fuentes[cid] = (arch, (a - arch['t0']) / (1 + arch.get('deriva', 0)))
        cam = elegida if elegida in fuentes else next((c for c in orden if c in fuentes), None)
        tramos.append({'a': a, 'b': b, 'cam': cam, 'fuentes': fuentes})
    return tramos


def _cover(w, h):
    return 'scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,setsar=1' % (w, h, w, h)


def _desenfoque(w, h, etq_in, etq_out, k):
    """Video entero centrado sobre una copia ampliada y desenfocada (vertical desde horizontal)."""
    return ('[%s]split=2[bg%d][fg%d];[bg%d]scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,'
            'scale=%d:%d,boxblur=6:2,scale=%d:%d,setsar=1[bgb%d];[fg%d]scale=%d:-2,setsar=1[fgs%d];'
            '[bgb%d][fgs%d]overlay=(W-w)/2:(H-h)/2[%s]'
            % (etq_in, k, k, k, w, h, w, h, w // 8, h // 8, w, h, k, k, w, k, k, k, etq_out))


def filtro_color(p):
    aj = p.get('ajustes', {})
    pal = next((x for x in config()['paletas'] if x['id'] == aj.get('paleta')), None)
    partes = [pal['ffmpeg']] if pal and pal.get('ffmpeg') else []
    if aj.get('vineta'):
        partes.append('vignette=angle=PI/5')
    return ','.join(partes)


def ruta_marca(p, formato):
    return os.path.join(dir_proyecto(p['nombre']), 'marca', 'superpuesto_%s.png' % formato)


def _fuente_texto():
    for f in ('C:/Windows/Fonts/arialbd.ttf', 'C:/Windows/Fonts/segoeuib.ttf', 'C:/Windows/Fonts/arial.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf'):
        if os.path.exists(f):
            return f
    return None


def _texto_ff(t):
    return t.replace('\\', '\\\\').replace(':', '\\:').replace("'", "\u2019").replace('%', '\\%')


# ----------------------------------------------------------------- codificador (CPU o tarjeta grafica)

GPU_CODECS = (('h264_nvenc', 'NVIDIA'), ('h264_qsv', 'Intel'), ('h264_amf', 'AMD'))
_GPU = {}


def detectar_gpu():
    """Prueba de verdad cada codificador por hardware (que ffmpeg lo tenga no basta: hace falta la tarjeta y su driver)."""
    if 'r' in _GPU:
        return _GPU['r']
    res = None
    for codec, marca in GPU_CODECS:
        try:
            r = subprocess.run([_bin('ffmpeg'), '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30',
                                '-t', '0.5', '-pix_fmt', 'yuv420p', '-c:v', codec, '-f', 'null', '-'],
                               capture_output=True, timeout=30, **_popen_kwargs())
            if r.returncode == 0:
                res = {'codec': codec, 'marca': marca}
                break
        except Exception:
            pass
    _GPU['r'] = res
    return res


def args_video(cfg, gpu=None):
    crf = int(cfg['render']['crf'])
    if gpu == 'h264_nvenc':
        return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', str(crf + 1), '-b:v', '0', '-pix_fmt', 'yuv420p']
    if gpu == 'h264_qsv':
        return ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', str(crf + 2), '-pix_fmt', 'nv12']
    if gpu == 'h264_amf':
        return ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', str(crf), '-qp_p', str(crf + 2), '-pix_fmt', 'yuv420p']
    return ['-c:v', 'libx264', '-preset', str(cfg['render']['preset']), '-crf', str(crf), '-pix_fmt', 'yuv420p']


def args_salida(cfg, fps, gpu=None):
    return args_video(cfg, gpu) + ['-r', str(fps), '-video_track_timescale', str(int(fps) * 512),
                                   '-c:a', 'aac', '-b:a', '%dk' % int(cfg['render']['audio_kbps']), '-ar', '48000', '-ac', '2']


def _atempo(f):
    partes, x = [], float(f)
    while x < 0.5:
        partes.append('atempo=0.5')
        x /= 0.5
    partes.append('atempo=%.4f' % x)
    return ','.join(partes)


def tramos_lentos(p, m, factor=0.5, antes=0.8, despues=0.7):
    """Ventanas de camara lenta (tiempo del clip) alrededor de cada kill marcada. Sin narracion: la voz no se puede ralentizar."""
    if m.get('narracion'):
        return []
    ini, fin = float(m['ini']), float(m['fin'])
    D = fin - ini
    vent = []
    for x in sorted(p.get('marcas', []), key=lambda x: x['t']):
        if x.get('tipo') != 'kill' or not (ini + 0.2 < x['t'] < fin - 0.2):
            continue
        a, b = max(0.0, x['t'] - ini - antes), min(D, x['t'] - ini + despues)
        if vent and a <= vent[-1][1] + 0.3:
            vent[-1][1] = b
        else:
            vent.append([a, b])
    return [(a, b) for a, b in vent if b - a > 0.2]


def geometria_contador(p, W, H):
    """Contador de kills arriba a la derecha: (tamaño de letra, margen derecho, y de arriba).
    Pequeño; en vertical algo más abajo para no chocar con la interfaz de Reels/TikTok.
    Si el logo está en esa esquina, el contador se pone justo debajo. (El editor web usa la misma cuenta.)"""
    lado = min(W, H)
    fs = int(round(lado * 0.04))
    mx = int(round(lado * 0.03))
    y = int(round(H * (0.035 if W > H else 0.06)))
    mk = p.get('marca') or {}
    if mk.get('activa') and mk.get('logo') and float(mk.get('logo_x', 0)) > 0.6 and float(mk.get('logo_y', 1)) < 0.4:
        lt = float(mk.get('logo_tam', 0.14)) * lado
        m = lado * 0.025
        cy = max(lt / 2 + m, min(H - lt / 2 - m, float(mk['logo_y']) * H))
        y = max(y, int(round(cy + lt / 2 + lado * 0.015)))
    return fs, mx, y


def tramos_contador(p, m):
    """[(desde, hasta, n)] en tiempo del clip: cuántas kills lleva el jugador en cada trozo (0 = no se muestra)."""
    kills = sorted(float(x['t']) for x in p.get('marcas', []) if x.get('tipo') == 'kill')
    ini, fin = float(m['ini']), float(m['fin'])
    n = sum(1 for t in kills if t <= ini)
    cortes = [t for t in kills if ini < t < fin]
    salida, a = [], 0.0
    for t in cortes:
        salida.append((a, t - ini, n))
        a, n = t - ini, n + 1
    salida.append((a, fin - ini + 1.0, n))
    return [x for x in salida if x[2] > 0 and x[1] > x[0]]


# ----------------------------------------------------------------- pixelar caras
# p['pixelados'] = [{id, cam, r, pts: [[t_global, x, y], ...]}]; x, y = centro del ovalo
# relativo al fotograma ORIGINAL de esa camara (0-1); r = semiancho relativo al ancho.
PIX_ALTO = 1.3       # el ovalo es un 30 % mas alto que ancho (una cabeza)
PIX_BLOQUES = 12     # cuadros de pixelado a lo ancho del ovalo


def _simplificar(pts, tol=0.004, maxn=60):
    """Quita puntos que casi caen en la recta de sus vecinos (Ramer-Douglas-Peucker)."""
    if len(pts) <= 2:
        return pts
    def rdp(a, b):
        t0, x0, y0 = pts[a]
        t1, x1, y1 = pts[b]
        peor, k = -1, None
        for i in range(a + 1, b):
            t, x, y = pts[i]
            u = (t - t0) / (t1 - t0) if t1 > t0 else 0
            e = max(abs(x - (x0 + (x1 - x0) * u)), abs(y - (y0 + (y1 - y0) * u)))
            if e > peor:
                peor, k = e, i
        if peor > tol:
            return rdp(a, k)[:-1] + rdp(k, b)
        return [a, b]
    idx = rdp(0, len(pts) - 1)
    res = [pts[i] for i in idx]
    if len(res) > maxn:    # demasiados: muestreo uniforme
        paso = (len(res) - 1) / (maxn - 1)
        res = [res[int(round(i * paso))] for i in range(maxn)]
    return res


def _expr_lineal(pts, k):
    """Expresion ffmpeg de la coordenada k (1=x, 2=y) interpolada linealmente en t."""
    if len(pts) == 1:
        return '%.5f' % pts[0][k]
    e = '%.5f' % pts[-1][k]
    for i in range(len(pts) - 2, -1, -1):
        t0, t1 = pts[i][0], pts[i + 1][0]
        v0, v1 = pts[i][k], pts[i + 1][k]
        if t1 - t0 < 1e-4:
            continue
        e = 'if(lt(t,%.4f),%.5f+(%.5f)*(t-%.4f),%s)' % (t1, v0, (v1 - v0) / (t1 - t0), t0, e)
    return 'if(lt(t,%.4f),%.5f,%s)' % (pts[0][0], pts[0][k], e)


def pixelados_en(p, cam, a, b):
    """Ovalos de esa camara visibles entre a y b (tiempo global), con tiempos locales al tramo."""
    res = []
    for px in p.get('pixelados', []) or []:
        pts = sorted(px.get('pts') or [])
        if px.get('cam') != cam or not pts:
            continue
        t0, t1 = pts[0][0], pts[-1][0] + 0.1
        if t1 < a or t0 > b:
            continue
        loc = [(t - a, x, y) for t, x, y in pts]
        res.append({'r': float(px.get('r', 0.06)), 'pts': _simplificar(loc), 'ini': t0 - a, 'fin': t1 - a})
    return res


def filtro_pixelado(etiqueta, ovalos, k, filtros, src_w, src_h):
    """Anade a filtros el pixelado de los ovalos sobre [etiqueta] (fotograma original de
    src_w x src_h); devuelve la etiqueta nueva."""
    src_w, src_h = src_w or 1920, src_h or 1080
    ultimo = etiqueta
    for j, o in enumerate(ovalos):
        ex, ey = _expr_lineal(o['pts'], 1), _expr_lineal(o['pts'], 2)
        cw = max(8, min(src_w, int(round(2 * o['r'] * src_w / 2)) * 2))
        ch = max(8, min(src_h, int(round(cw * PIX_ALTO / 2)) * 2))
        bx = PIX_BLOQUES
        by = max(2, int(round(bx * ch / cw)))
        cx = 'clip(iw*(%s)-%d,0,iw-%d)' % (ex, cw // 2, cw)
        cy = 'clip(ih*(%s)-%d,0,ih-%d)' % (ey, ch // 2, ch)
        a, b, c = 'px%s_%d_a' % (k, j), 'px%s_%d_b' % (k, j), 'px%s_%d' % (k, j)
        filtros.append('[%s]split[%s][%s]' % (ultimo, a, b))
        filtros.append("[%s]crop=w=%d:h=%d:x='%s':y='%s',scale=%d:%d:flags=area,scale=%d:%d:flags=neighbor,format=rgba,"
                       "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(pow(2*X/W-1,2)+pow(2*Y/H-1,2),1)'[%s_p]"
                       % (b, cw, ch, cx, cy, bx, by, cw, ch, c))
        filtros.append("[%s][%s_p]overlay=x='%s':y='%s':enable='between(t,%.3f,%.3f)'[%s]"
                       % (a, c, cx.replace('iw', 'main_w').replace('ih', 'main_h'),
                          cy.replace('iw', 'main_w').replace('ih', 'main_h'), max(0, o['ini']), o['fin'], c))
        ultimo = c
    return ultimo


# ----------------------------------------------------------------- hit marker
def ruta_hitmarker(p):
    return os.path.join(dir_proyecto(p['nombre']), 'marca', 'hitmarker.png')


HM_DUR = 0.35


def comando_momento(p, m, formato, salida, fps, estilo_v='apilado', extra=None):
    extra = extra or {}
    cfg = config()
    W, H = cfg['render']['horizontal'] if formato == 'h' else cfg['render']['vertical']
    H_mira = int(round(H * float(cfg['render'].get('vertical_reparto_mira', 0.5)) / 2) * 2)
    tramos = tramos_momento(p, m)
    D = m['fin'] - m['ini']
    base = cam_ref(p)
    tipos = {c['id']: c['tipo'] for c in p['camaras']}
    entradas, filtros, etiquetas_v = [], [], []
    contador = {'n': 0}

    def _contar():
        contador['n'] += 1
        return contador['n'] - 1

    def entrada(arch, ft, dur):
        entradas.extend(['-ss', '%.3f' % max(0, ft), '-t', '%.3f' % (dur + 0.1), '-i', ruta_real(arch['ruta'])])
        return _contar()

    def fuente(tr, cid, d, k):
        """Entrada de video de esa camara para el tramo, con las caras ya pixeladas."""
        arch, ft = tr['fuentes'][cid]
        i = entrada(arch, ft, d)
        ovalos = pixelados_en(p, cid, tr['a'], tr['b'])
        if not ovalos:
            return '%d:v' % i
        return filtro_pixelado('%d:v' % i, ovalos, '%d%s' % (k, cid), filtros, arch.get('w'), arch.get('h'))

    for k, tr in enumerate(tramos):
        d = tr['b'] - tr['a']
        post = 'fps=%d,format=yuv420p,trim=duration=%.3f,setpts=PTS-STARTPTS' % (fps, d)
        cam = tr['cam']
        if cam is None:
            entradas.extend(['-f', 'lavfi', '-t', '%.3f' % d, '-i', 'color=c=black:s=%dx%d:r=%d' % (W, H, fps)])
            filtros.append('[%d:v]%s[v%d]' % (_contar(), post, k))
        elif formato == 'h' or estilo_v == 'recorte':
            i = fuente(tr, cam, d, k)
            filtros.append('[%s]%s,%s[v%d]' % (i, _cover(W, H), post, k))
        elif estilo_v == 'apilado' and tipos.get(cam) == 'mira' and base in tr['fuentes'] and base != cam:
            ir = fuente(tr, cam, d, k)
            ig = fuente(tr, base, d, k)
            filtros.append('[%s]%s,%s[r%d]' % (ir, _cover(W, H_mira), post, k))
            filtros.append('[%s]%s,%s[g%d]' % (ig, _cover(W, H - H_mira), post, k))
            filtros.append('[r%d][g%d]vstack=inputs=2[v%d]' % (k, k, k))
        elif estilo_v == 'apilado':
            i = fuente(tr, cam, d, k)
            filtros.append('[%s]%s,%s[v%d]' % (i, _cover(W, H), post, k))
        else:   # desenfoque
            i = fuente(tr, cam, d, k)
            filtros.append('[%s]%s[in%d]' % (i, post, k))
            filtros.append(_desenfoque(W, H, 'in%d' % k, 'v%d' % k, k))
        etiquetas_v.append('[v%d]' % k)
    color = filtro_color(p)
    filtros.append('%sconcat=n=%d:v=1:a=0%s[vc]' % (''.join(etiquetas_v), len(etiquetas_v), (',' + color) if color else ''))
    ultimo = 'vc'
    # rotulo (recopilatorios: «KILL 3»...)
    fuente = _fuente_texto()
    marca = p.get('marca') or {}
    con_contador = marca.get('contador', True) and any(x.get('tipo') == 'kill' for x in p.get('marcas', []))
    if m.get('etiqueta') and fuente and not (con_contador and m['etiqueta'].startswith('KILL ')):
        tam = int(min(W, H) * 0.07)
        filtros.append("[%s]drawtext=fontfile='%s':text='%s':fontsize=%d:fontcolor=white:borderw=%d:bordercolor=black@0.8:"
                       "x=(w-text_w)/2:y=h*0.1:enable='lt(t,2.8)'[vt]"
                       % (ultimo, _texto_ff(fuente), _texto_ff(m['etiqueta']), tam, max(2, tam // 14)))
        ultimo = 'vt'
    # nombre de operador y logo (imagen preparada en el editor)
    marca = p.get('marca') or {}
    rm = ruta_marca(p, formato)
    if marca.get('activa') and os.path.exists(rm):
        entradas.extend(['-loop', '1', '-t', '%.3f' % (D + 0.2), '-i', rm])
        i = _contar()
        filtros.append('[%d:v]scale=%d:%d,format=rgba[mk]' % (i, W, H))
        filtros.append('[%s][mk]overlay=0:0:shortest=1[vm]' % ultimo)
        ultimo = 'vm'
    # contador de kills (sube con cada marca K)
    if marca.get('contador', True) and fuente:
        fs, mx, yc = geometria_contador(p, W, H)
        caja = max(4, int(fs * 0.3))
        for k, (a, b, n) in enumerate(tramos_contador(p, m)):
            filtros.append("[%s]drawtext=fontfile='%s':text='KILLS %d':fontsize=%d:fontcolor=white:box=1:boxcolor=black@0.5:boxborderw=%d:"
                           "x=w-text_w-%d:y=%d:enable='between(t,%.3f,%.3f)'[kc%d]"
                           % (ultimo, _texto_ff(fuente), n, fs, caja, mx + caja, yc + caja, a, b, k))
            ultimo = 'kc%d' % k
    # hit marker: aparece un instante en cada kill (K)
    rh = ruta_hitmarker(p)
    kills_m = [float(x['t']) - m['ini'] for x in p.get('marcas', []) if x.get('tipo') == 'kill' and m['ini'] <= float(x['t']) < m['fin']]
    if marca.get('hm') and kills_m and os.path.exists(rh):
        lado = int(min(W, H) * float(marca.get('hm_tam', 0.09)) / 2) * 2
        cy = H // 2
        if formato == 'v' and estilo_v == 'apilado' and any(c.get('tipo') == 'mira' for c in camaras(p, True)) and len(camaras(p, True)) > 1:
            cy = H_mira // 2   # en la mitad de la mira
        entradas.extend(['-loop', '1', '-t', '%.3f' % (D + 0.2), '-i', rh])
        i = _contar()
        en = '+'.join('between(t,%.3f,%.3f)' % (t, t + HM_DUR) for t in kills_m)
        filtros.append('[%d:v]scale=%d:%d,format=rgba[hmi]' % (i, lado, lado))
        filtros.append("[%s][hmi]overlay=%d:%d:shortest=1:enable='%s'[vhm]" % (ultimo, (W - lado) // 2, cy - lado // 2, en))
        ultimo = 'vhm'
    filtros.append('[%s]null[vfin]' % ultimo)

    # audio: de la camara principal (continuo); si no grabo, de otra; si ninguna, silencio
    orden_audio = [base] + [c['id'] for c in camaras(p, True) if c['id'] != base]
    etiquetas_a = []
    pts = _cortes_cobertura(p, m['ini'], m['fin'])
    ka = 0
    for a, b in zip(pts[:-1], pts[1:]):
        d = b - a
        if d < 0.02:
            continue
        mid = (a + b) / 2
        fuente_a = None
        for cid in orden_audio:
            x = _archivo_en(p, cid, mid)
            if x and x[0].get('audio'):
                fuente_a = (x[0], (a - x[0]['t0']) / (1 + x[0].get('deriva', 0)))
                break
        fmt = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=%.3f,asetpts=PTS-STARTPTS' % d
        if fuente_a:
            i = entrada(fuente_a[0], fuente_a[1], d)
        else:
            entradas.extend(['-f', 'lavfi', '-t', '%.3f' % d, '-i', 'anullsrc=r=48000:cl=stereo'])
            i = _contar()
        filtros.append('[%d:a]%s[a%d]' % (i, fmt, ka))
        etiquetas_a.append('[a%d]' % ka)
        ka += 1
    filtros.append('%sconcat=n=%d:v=0:a=1,apad,atrim=duration=%.3f,afade=t=in:d=0.08,afade=t=out:st=%.3f:d=0.15[juego]'
                   % (''.join(etiquetas_a), len(etiquetas_a), D, max(0, D - 0.15)))
    narr = m.get('narracion')
    ruta_narr = os.path.join(dir_proyecto(p['nombre']), narr) if narr else None
    if ruta_narr and os.path.exists(ruta_narr):
        entradas.extend(['-i', ruta_narr])
        i = _contar()
        off = max(0.0, float(m.get('narr_off') or 0))
        fn = cfg['narracion'].get('filtro') or 'anull'
        filtros.append('[%d:a]atrim=start=%.3f,asetpts=PTS-STARTPTS,%s,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=%.3f,asplit=2[nk][nm]' % (i, off, fn, D))
        filtros.append('[juego][nk]sidechaincompress=%s[duck]' % cfg['narracion'].get('bajar_juego', 'threshold=0.02:ratio=8'))
        filtros.append('[duck][nm]amix=inputs=2:normalize=0,alimiter=limit=0.95[afin]')
    else:
        filtros.append('[juego]anull[afin]')
    # camara lenta en las kills: se trocea el resultado y los trozos de la kill van mas despacio
    D_out = D
    lentos = tramos_lentos(p, m, float(extra.get('lenta_factor') or 0.5)) if extra.get('lenta') else []
    if lentos:
        f = float(extra.get('lenta_factor') or 0.5)
        cortes, pos = [], 0.0
        for a, b in lentos:
            if a > pos + 0.01:
                cortes.append((pos, a, False))
            cortes.append((a, b, True))
            pos = b
        if pos < D - 0.01:
            cortes.append((pos, D, False))
        n = len(cortes)
        filtros.append('[vfin]split=%d%s' % (n, ''.join('[vs%d]' % i for i in range(n))))
        filtros.append('[afin]asplit=%d%s' % (n, ''.join('[as%d]' % i for i in range(n))))
        pares = []
        for i, (a, b, lento) in enumerate(cortes):
            filtros.append('[vs%d]trim=start=%.3f:end=%.3f,setpts=%s[vl%d]' % (i, a, b, '(PTS-STARTPTS)/%.4f' % f if lento else 'PTS-STARTPTS', i))
            filtros.append('[as%d]atrim=start=%.3f:end=%.3f,asetpts=PTS-STARTPTS%s[al%d]' % (i, a, b, (',' + _atempo(f)) if lento else '', i))
            pares.append('[vl%d][al%d]' % (i, i))
            if lento:
                D_out += (b - a) * (1 / f - 1)
        filtros.append('%sconcat=n=%d:v=1:a=1[vout][aout]' % (''.join(pares), n))
    else:
        filtros.append('[vfin]null[vout]')
        filtros.append('[afin]anull[aout]')
    args = entradas + ['-filter_complex', ';'.join(filtros), '-map', '[vout]', '-map', '[aout]'] + args_salida(cfg, fps, extra.get('gpu')) + [
        '-t', '%.3f' % D_out, '-movflags', '+faststart', salida]
    return args, D_out


TIPOS_MARCA = {'kill': ('KILL', 'kills'), 'risa': ('MOMENTO DIVERTIDO', 'divertidos'), 'epico': ('ÉPICO', 'epicos')}


def momentos_de_marcas(p, tipo, antes=None, despues=None):
    """Convierte las marcas de un tipo en clips para el recopilatorio (se unen si se solapan)."""
    aj = p['ajustes']
    antes = float(aj.get('marca_antes', 5.0) if antes is None else antes)
    despues = float(aj.get('marca_despues', 3.0) if despues is None else despues)
    marcas = sorted([x for x in p.get('marcas', []) if x['tipo'] == tipo], key=lambda x: x['t'])
    clips = []
    for x in marcas:
        ini, fin = max(0.0, x['t'] - antes), min(p['duracion'], x['t'] + despues)
        if clips and ini <= clips[-1]['fin']:
            clips[-1]['fin'] = fin
            clips[-1]['n'] += 1
            continue
        clips.append({'ini': ini, 'fin': fin, 'n': 1})
    salida = []
    num = 0
    for k, c in enumerate(clips):
        num += c['n']
        dentro = next((m for m in p['momentos'] if m['ini'] <= c['ini'] and m['fin'] >= c['fin'] and m.get('camaras')), None)
        if dentro:
            cams = [z for z in dentro['camaras'] if c['ini'] < z['t'] < c['fin']]
            antes_c = [z for z in dentro['camaras'] if z['t'] <= c['ini']]
            inicio = antes_c[-1]['cam'] if antes_c else cam_ref(p)
            camaras_c = [{'t': c['ini'], 'cam': inicio}] + cams
        else:
            disp = [t for t in p.get('disparos', []) if c['ini'] <= t <= c['fin']]
            camaras_c = camaras_auto(p, {'ini': c['ini'], 'fin': c['fin'], 'disparos': disp})
        etiqueta = TIPOS_MARCA[tipo][0] + (' %d' % num if tipo == 'kill' else '')
        salida.append({'id': 'r%d' % k, 'ini': c['ini'], 'fin': c['fin'], 'camaras': camaras_c, 'etiqueta': etiqueta})
    return salida


# ----------------------------------------------------------------- extras de exportacion

MUSICA_DIR = os.path.join(BASE_DIR, 'musica')
WHISPER_DIR = os.path.join(MOTOR_DIR, 'whisper')
EXT_MUSICA = ('.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac')


def listar_musica():
    os.makedirs(MUSICA_DIR, exist_ok=True)
    return sorted(f for f in os.listdir(MUSICA_DIR) if f.lower().endswith(EXT_MUSICA))


def _ruta_filtro(ruta):
    """Ruta para usarla dentro de un filtro de ffmpeg (Windows: C\\:/...)."""
    return ruta.replace('\\', '/').replace(':', '\\:').replace("'", "\\'")


def clip_tarjeta(p, formato, texto, subtexto, dur, fps, salida, gpu, avisar, cancelar):
    """Intro / outro: fondo oscuro, logo en el centro y texto, con fundido. Mismo formato que los clips para poder unirlos."""
    cfg = config()
    W, H = cfg['render']['horizontal'] if formato == 'h' else cfg['render']['vertical']
    lado = min(W, H)
    fuente = _fuente_texto()
    entradas = ['-f', 'lavfi', '-t', '%.3f' % dur, '-i', 'color=c=0x0d0f12:s=%dx%d:r=%d' % (W, H, fps),
                '-f', 'lavfi', '-t', '%.3f' % dur, '-i', 'anullsrc=r=48000:cl=stereo']
    filtros, ultimo = [], '0:v'
    logo = os.path.join(dir_proyecto(p['nombre']), 'marca', 'logo.png')
    hay_logo = bool((p.get('marca') or {}).get('logo')) and os.path.exists(logo)
    y_texto = H * 0.5
    if hay_logo:
        entradas += ['-loop', '1', '-t', '%.3f' % dur, '-i', logo]
        t = int(lado * 0.34)
        filtros.append('[2:v]scale=%d:%d:force_original_aspect_ratio=decrease,format=rgba[lg]' % (t, t))
        filtros.append('[%s][lg]overlay=(W-w)/2:(H-h)/2-%d:shortest=1[c1]' % (ultimo, int(lado * 0.08)))
        ultimo = 'c1'
        y_texto = H * 0.5 + lado * 0.17
    if fuente and texto:
        fs = int(min(lado * 0.085, 1.7 * W / max(4, len(texto))))
        filtros.append("[%s]drawtext=fontfile='%s':text='%s':fontsize=%d:fontcolor=white:x=(w-text_w)/2:y=%d[c2]"
                       % (ultimo, _texto_ff(fuente), _texto_ff(texto), fs, int(y_texto)))
        ultimo = 'c2'
        y_texto += fs * 1.5
    if fuente and subtexto:
        fs = int(min(lado * 0.045, 1.7 * W / max(4, len(subtexto))))
        filtros.append("[%s]drawtext=fontfile='%s':text='%s':fontsize=%d:fontcolor=0xf2c94c:x=(w-text_w)/2:y=%d[c3]"
                       % (ultimo, _texto_ff(fuente), _texto_ff(subtexto), fs, int(y_texto)))
        ultimo = 'c3'
    filtros.append('[%s]fade=t=in:d=0.4,fade=t=out:st=%.3f:d=0.5,format=yuv420p[v]' % (ultimo, max(0, dur - 0.5)))
    args = entradas + ['-filter_complex', ';'.join(filtros), '-map', '[v]', '-map', '1:a'] + args_salida(cfg, fps, gpu) + [
        '-t', '%.3f' % dur, '-movflags', '+faststart', salida]
    ejecutar_ffmpeg(args, dur, avisar, 'Creando %s' % os.path.basename(salida), cancelar)


def duracion_video(ruta):
    try:
        r = subprocess.run([_bin('ffprobe'), '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', ruta],
                           capture_output=True, timeout=60, **_popen_kwargs())
        return float(r.stdout.decode().strip())
    except Exception:
        return 0.0


def poner_musica(entrada, musica, vol, salida, avisar, cancelar):
    """Musica de fondo en bucle, baja, con fundidos. Solo se recodifica el audio."""
    D = duracion_video(entrada)
    fil = ('[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=%.3f,afade=t=in:d=1.5,afade=t=out:st=%.3f:d=2.5[m];'
           '[0:a][m]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[a]' % (float(vol), max(0, D - 2.5)))
    ejecutar_ffmpeg(['-i', entrada, '-stream_loop', '-1', '-i', musica, '-filter_complex', fil, '-map', '0:v', '-map', '[a]',
                     '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', '%.3f' % D, '-movflags', '+faststart', salida],
                    D, avisar, 'Poniendo música', cancelar)


def hacer_miniatura(video, t, texto, formato, salida, p):
    """Miniatura: fotograma con más color y contraste, texto grande con borde y el logo si hay."""
    W, H = (1280, 720) if formato == 'h' else (1080, 1920)
    lado = min(W, H)
    fuente = _fuente_texto()
    entradas = ['-ss', '%.3f' % max(0, t), '-i', video]
    filtros = ['[0:v]scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,eq=contrast=1.12:saturation=1.3,unsharp=5:5:0.6[b]' % (W, H, W, H)]
    ultimo = 'b'
    if fuente and texto:
        palabras = texto.upper().split()
        lineas, act = [], ''
        maxc = 14 if formato == 'h' else 10
        for w in palabras:
            if act and len(act) + 1 + len(w) > maxc:
                lineas.append(act)
                act = w
            else:
                act = (act + ' ' + w).strip()
        if act:
            lineas.append(act)
        lineas = lineas[:3]
        fs = int(min(lado * (0.16 if formato == 'h' else 0.13), 1.3 * W / max(4, max(len(x) for x in lineas))))
        y0 = H * (0.62 if formato == 'h' else 0.40) - (len(lineas) - 1) * fs * 1.05
        for k, ln in enumerate(lineas):
            filtros.append("[%s]drawtext=fontfile='%s':text='%s':fontsize=%d:fontcolor=white:borderw=%d:bordercolor=black:"
                           "shadowx=%d:shadowy=%d:shadowcolor=black@0.6:x=%s:y=%d[t%d]"
                           % (ultimo, _texto_ff(fuente), _texto_ff(ln), fs, max(3, fs // 11), fs // 14, fs // 14,
                              ('%d' % int(W * 0.05)) if formato == 'h' else '(w-text_w)/2', int(y0 + k * fs * 1.05), k))
            ultimo = 't%d' % k
    logo = os.path.join(dir_proyecto(p['nombre']), 'marca', 'logo.png')
    mk = p.get('marca') or {}
    if mk.get('logo') and not mk.get('activa') and os.path.exists(logo):   # si la marca va activa, el logo ya está en el vídeo
        entradas += ['-i', logo]
        t2 = int(lado * 0.2)
        filtros.append('[1:v]scale=%d:%d:force_original_aspect_ratio=decrease[lg];[%s][lg]overlay=%d:%d[l]' % (t2, t2, ultimo, int(lado * 0.04), int(lado * 0.04)))
        ultimo = 'l'
    r = subprocess.run([_bin('ffmpeg'), '-hide_banner', '-loglevel', 'error', '-y'] + entradas +
                       ['-filter_complex', ';'.join(filtros), '-map', '[%s]' % ultimo, '-frames:v', '1', '-q:v', '2', salida],
                       capture_output=True, timeout=120, **_popen_kwargs())
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode('utf-8', 'replace')[-300:])


# --- subtitulos automaticos (whisper.cpp, se descarga una vez en el PC del usuario)

WHISPER_MODELO = 'ggml-small.bin'
WHISPER_URL_MODELO = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + WHISPER_MODELO
WHISPER_URL_RESPALDO = 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.2/whisper-bin-x64.zip'


def _whisper_exe():
    if not os.path.isdir(WHISPER_DIR):
        return None
    for raiz, _, archivos in os.walk(WHISPER_DIR):
        for n in ('whisper-cli.exe', 'whisper-cli', 'main.exe'):
            if n in archivos:
                return os.path.join(raiz, n)
    return shutil.which('whisper-cli')


def whisper_listo():
    return bool(_whisper_exe()) and os.path.exists(os.path.join(WHISPER_DIR, WHISPER_MODELO))


def _descargar(url, destino, avisar, texto, cancelar):
    import urllib.request
    req = urllib.request.Request(url, headers={'User-Agent': 'EditorGameplay'})
    tmp = destino + '.part'
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, 'wb') as f:
        total = int(r.headers.get('Content-Length') or 0)
        hecho = 0
        while True:
            if cancelar():
                raise Cancelado()
            trozo = r.read(1 << 20)
            if not trozo:
                break
            f.write(trozo)
            hecho += len(trozo)
            avisar('%s (%d MB)' % (texto, hecho >> 20), hecho / total if total else None)
    os.replace(tmp, destino)


def preparar_whisper(avisar, cancelar):
    """Descarga whisper.cpp (Windows x64) y el modelo una sola vez, dentro de motor/whisper."""
    import zipfile
    os.makedirs(WHISPER_DIR, exist_ok=True)
    if not _whisper_exe():
        url = WHISPER_URL_RESPALDO
        try:
            import urllib.request
            req = urllib.request.Request('https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest', headers={'User-Agent': 'EditorGameplay'})
            with urllib.request.urlopen(req, timeout=30) as r:
                for a in json.load(r).get('assets', []):
                    if a.get('name') == 'whisper-bin-x64.zip':
                        url = a['browser_download_url']
        except Exception:
            pass
        z = os.path.join(WHISPER_DIR, 'whisper.zip')
        _descargar(url, z, avisar, 'Descargando el programa de subtítulos', cancelar)
        with zipfile.ZipFile(z) as zf:
            zf.extractall(WHISPER_DIR)
        os.remove(z)
        if not _whisper_exe():
            raise RuntimeError('No encuentro whisper-cli.exe dentro de la descarga. Avísanos con el botón Opinión.')
    modelo = os.path.join(WHISPER_DIR, WHISPER_MODELO)
    if not os.path.exists(modelo):
        _descargar(WHISPER_URL_MODELO, modelo, avisar, 'Descargando el modelo de voz (~470 MB, solo una vez)', cancelar)
    return {'listo': whisper_listo()}


def _srt_a_segmentos(texto):
    segs = []
    for bloque in re.split(r'\n\s*\n', texto.strip()):
        lineas = [l for l in bloque.strip().splitlines() if l.strip()]
        if len(lineas) < 2 or '-->' not in lineas[1 if '-->' not in lineas[0] else 0]:
            continue
        i = 0 if '-->' in lineas[0] else 1
        a, b = [x.strip().replace(',', '.') for x in lineas[i].split('-->')]
        seg = lambda x: sum(float(v) * k for v, k in zip(x.split(':'), (3600, 60, 1)))
        txt = ' '.join(lineas[i + 1:]).strip()
        if txt and not txt.startswith('['):
            segs.append((seg(a), seg(b), txt))
    return segs


def transcribir(video, carpeta, avisar, cancelar):
    """Devuelve [(ini, fin, texto)] en trozos cortos (pocas palabras, estilo shorts)."""
    exe = _whisper_exe()
    if not exe or not whisper_listo():
        raise RuntimeError('Los subtítulos no están preparados')
    wav = os.path.join(carpeta, 'voz.wav')
    ejecutar_ffmpeg(['-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 1, avisar, 'Sacando la voz', cancelar)
    base = os.path.join(carpeta, 'voz')
    r = subprocess.run([exe, '-m', os.path.join(WHISPER_DIR, WHISPER_MODELO), '-f', wav, '-l', 'es', '-osrt', '-of', base,
                        '-ml', '22', '-sow', '-t', str(max(2, (os.cpu_count() or 4) - 1))],
                       capture_output=True, timeout=1800, **_popen_kwargs())
    if r.returncode != 0 or not os.path.exists(base + '.srt'):
        raise RuntimeError('whisper falló: ' + r.stderr.decode('utf-8', 'replace')[-300:])
    with open(base + '.srt', encoding='utf-8', errors='replace') as f:
        return _srt_a_segmentos(f.read())


def _ass_tiempo(t):
    t = max(0.0, t)
    return '%d:%02d:%05.2f' % (int(t // 3600), int(t % 3600 // 60), t % 60)


def escribir_ass(segs, ruta, W=1080, H=1920):
    fs = int(min(W, H) * 0.075)
    cab = ('[Script Info]\nScriptType: v4.00+\nPlayResX: %d\nPlayResY: %d\nWrapStyle: 0\n\n'
           '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, '
           'ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n'
           'Style: Shorts,Arial,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,%d,2,2,60,60,%d,1\n\n'
           '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
           % (W, H, fs, max(3, fs // 12), int(H * 0.27)))
    with open(ruta, 'w', encoding='utf-8') as f:
        f.write(cab)
        for a, b, t in segs:
            t = t.upper().replace('{', '(').replace('}', ')').replace('\n', ' ')
            f.write('Dialogue: 0,%s,%s,Shorts,,0,0,0,,%s\n' % (_ass_tiempo(a), _ass_tiempo(b), t))


def poner_subtitulos(video, carpeta, gpu, avisar, cancelar, segs=None):
    """Transcribe el clip y quema los subtítulos (estilo shorts). Si no hay voz, lo deja igual."""
    os.makedirs(carpeta, exist_ok=True)
    if segs is None:
        segs = transcribir(video, carpeta, avisar, cancelar)
    if not segs:
        return False
    escribir_ass(segs, os.path.join(carpeta, 'subs.ass'))
    tmp = os.path.join(carpeta, 'con_subs.mp4')
    D = duracion_video(video)
    ejecutar_ffmpeg(['-i', video, '-vf', 'ass=subs.ass', '-map', '0:v', '-map', '0:a'] + args_video(config(), gpu) +
                    ['-c:a', 'copy', '-movflags', '+faststart', tmp], D, avisar, 'Poniendo subtítulos', cancelar, cwd=carpeta)
    os.replace(tmp, video)
    return True



def exportar(p, opciones, avisar, cancelar):
    fps = int(opciones.get('fps') or p['ajustes'].get('fps', 30))
    estilo_v = opciones.get('estilo_v') or ('apilado' if ids_mira(p) else 'desenfoque')
    aceptados = sorted([m for m in p['momentos'] if m.get('estado') == 'si'], key=lambda m: m['ini'])
    quiere_montaje = any(opciones.get(k) for k in ('montaje_h', 'montaje_v', 'sueltos_h', 'sueltos_v'))
    recop_tipos = [t for t in (opciones.get('recop_tipos') or []) if t in TIPOS_MARCA]
    recop_formatos = [f for f in (opciones.get('recop_formatos') or ['h']) if f in ('h', 'v')]
    if quiere_montaje and not aceptados:
        raise RuntimeError('No hay momentos aceptados. Acepta alguno con la tecla A.')
    if not quiere_montaje and not recop_tipos:
        raise RuntimeError('Elige qué quieres exportar.')
    # extras
    gpu = None
    if opciones.get('gpu'):
        g = detectar_gpu()
        gpu = g['codec'] if g else None
        if not g:
            avisar('No hay tarjeta gráfica compatible: exporto con el procesador', None)
    extra = {'lenta': bool(opciones.get('lenta')), 'lenta_factor': float(opciones.get('lenta_factor') or 0.5), 'gpu': gpu}
    musica = None
    if opciones.get('musica'):
        musica = os.path.join(MUSICA_DIR, os.path.basename(opciones['musica']))
        if not os.path.exists(musica):
            raise RuntimeError('No encuentro la música %s en la carpeta «musica»' % opciones['musica'])
    subtitulos = bool(opciones.get('subtitulos'))
    if subtitulos and not whisper_listo():
        raise RuntimeError('Los subtítulos no están preparados: pulsa «Preparar subtítulos» en Exportar (descarga una sola vez).')
    avisos = []
    sello = datetime.now().strftime('%Y%m%d_%H%M')
    dexp = os.path.join(dir_proyecto(p['nombre']), 'exportados')
    os.makedirs(dexp, exist_ok=True)
    tmp = os.path.join(dexp, '_tmp')
    os.makedirs(tmp, exist_ok=True)
    nom_fmt = {'h': 'horizontal', 'v': 'vertical'}
    # lista de trabajos: (grupo, formato, momento, ruta_salida)
    trabajos = []
    grupos = {}
    for f in ('h', 'v'):
        if opciones.get('montaje_' + f) or opciones.get('sueltos_' + f):
            for n, m in enumerate(aceptados, 1):
                if opciones.get('sueltos_' + f):
                    dsub = os.path.join(dexp, 'momentos_%s_%s' % (nom_fmt[f], sello))
                    os.makedirs(dsub, exist_ok=True)
                    ruta = os.path.join(dsub, 'momento_%02d_%s.mp4' % (n, mmss(m['ini']).replace(':', 'm')))
                else:
                    ruta = os.path.join(tmp, 'm_%s_%02d.mp4' % (f, n))
                trabajos.append(('montaje_' + f, f, m, ruta))
                grupos.setdefault('montaje_' + f, []).append(ruta)
    for t in recop_tipos:
        clips = momentos_de_marcas(p, t)
        for f in recop_formatos:
            for n, m in enumerate(clips, 1):
                ruta = os.path.join(tmp, 'r_%s_%s_%02d.mp4' % (t, f, n))
                trabajos.append(('recop_%s_%s' % (t, f), f, m, ruta))
                grupos.setdefault('recop_%s_%s' % (t, f), []).append(ruta)
    if not trabajos:
        raise RuntimeError('No hay nada que exportar (¿hay marcas de ese tipo?).')
    total = sum(m['fin'] - m['ini'] for _, _, m, _ in trabajos) or 1
    if shutil.disk_usage(dexp).free < total * 2.0e6 * 1.5:
        raise RuntimeError('Poco espacio libre en el disco: hacen falta unos %.1f GB' % (total * 3e6 / 1e9))
    hecho = 0.0
    usados = set()          # codificadores usados (si se mezclan, al unir se recodifica)
    info = {}               # ruta -> (duracion, segundo bueno para la miniatura, puntuacion)
    for k, (g, f, m, ruta) in enumerate(trabajos, 1):
        D0 = m['fin'] - m['ini']

        def av(txt, fr, base=hecho, D=D0):
            avisar(txt, (base + (fr or 0) * D) / total)
        texto = 'Renderizando %s (%d/%d)' % (nom_fmt[f], k, len(trabajos))
        args, D = comando_momento(p, m, f, ruta, fps, estilo_v, extra)
        try:
            ejecutar_ffmpeg(args, D, av, texto, cancelar)
        except Cancelado:
            raise
        except Exception as e:
            if not extra['gpu']:
                raise
            # la tarjeta grafica ha fallado: se sigue con el procesador
            avisos.append('La tarjeta gráfica falló (%s); he seguido con el procesador.' % str(e)[-120:])
            extra['gpu'] = None
            args, D = comando_momento(p, m, f, ruta, fps, estilo_v, extra)
            ejecutar_ffmpeg(args, D, av, texto + ' (procesador)', cancelar)
        usados.add(extra['gpu'])
        if subtitulos and f == 'v':
            try:
                poner_subtitulos(ruta, os.path.join(tmp, 'subs_%d' % k), extra['gpu'], av, cancelar)
            except Cancelado:
                raise
            except Exception as e:
                avisos.append('Sin subtítulos en %s: %s' % (os.path.basename(ruta), str(e)[-150:]))
        bueno = [t for t in (m.get('disparos') or []) + [x['t'] for x in p.get('marcas', []) if x.get('tipo') == 'kill'] if m['ini'] <= t <= m['fin']]
        t_bueno = (min(bueno) - m['ini'] - 0.25) if bueno else D * 0.4
        info[ruta] = (D, max(0.0, t_bueno), float(m.get('puntuacion') or len(bueno)))
        hecho += D0
    hechos = []
    tarjetas = {}

    def tarjeta(f, tipo):
        clave = (f, tipo)
        if clave not in tarjetas:
            mk = p.get('marca') or {}
            if tipo == 'intro':
                texto = (opciones.get('intro_texto') or mk.get('nombre') or p['nombre']).strip()
                sub = (opciones.get('intro_sub') or '').strip()
                dur = 2.5
            else:
                texto = (opciones.get('outro_texto') or '¡Gracias por ver!').strip()
                sub = (opciones.get('outro_sub') or 'Suscríbete para más partidas').strip()
                dur = 3.5
            ruta = os.path.join(tmp, '%s_%s.mp4' % (tipo, f))
            clip_tarjeta(p, f, texto, sub, dur, fps, ruta, extra['gpu'], avisar, cancelar)
            usados.add(extra['gpu'])
            tarjetas[clave] = ruta
            info[ruta] = (dur, None, -1)
        return tarjetas[clave]

    for g, rutas in grupos.items():
        f = g[-1]
        if g.startswith('montaje_'):
            if opciones.get('sueltos_' + f):
                hechos.extend(rutas)
            if not opciones.get('montaje_' + f):
                continue
            salida = os.path.join(dexp, '%s_montaje_%s_%s.mp4' % (p['nombre'], nom_fmt[f], sello))
        else:
            tipo = g.split('_')[1]
            salida = os.path.join(dexp, '%s_recopilatorio_%s_%s_%s.mp4' % (p['nombre'], TIPOS_MARCA[tipo][1], nom_fmt[f], sello))
        partes = list(rutas)
        if opciones.get('intro'):
            partes.insert(0, tarjeta(f, 'intro'))
        if opciones.get('outro'):
            partes.append(tarjeta(f, 'outro'))
        lista = os.path.join(tmp, 'lista_%s.txt' % g)
        with open(lista, 'w', encoding='utf-8') as fh:
            for x in partes:
                fh.write("file '%s'\n" % x.replace('\\', '/').replace("'", "'\\''"))
        if len(usados) > 1:   # trozos con distinto codificador: se unen recodificando para que no haya saltos
            dur = sum(info.get(x, (0,))[0] for x in partes)
            ejecutar_ffmpeg(['-f', 'concat', '-safe', '0', '-i', lista] + args_salida(config(), fps, extra['gpu']) + ['-movflags', '+faststart', salida],
                            dur, avisar, 'Uniendo %s' % os.path.basename(salida), cancelar)
        else:
            ejecutar_ffmpeg(['-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', salida],
                            1, avisar, 'Uniendo %s' % os.path.basename(salida), cancelar)
        hechos.append(salida)
        # miniatura: el mejor momento del video
        if opciones.get('miniatura'):
            off, mejor = 0.0, None
            for x in partes:
                d, tb, punt = info.get(x, (0, None, -1))
                if tb is not None and (mejor is None or punt > mejor[1]):
                    mejor = (off + min(tb, max(0, d - 0.1)), punt)
                off += d
            try:
                rm = salida[:-4] + '_miniatura.jpg'
                hacer_miniatura(salida, mejor[0] if mejor else 1.0, (opciones.get('miniatura_texto') or '').strip(), f, rm, p)
                hechos.append(rm)
            except Exception as e:
                avisos.append('No pude hacer la miniatura: %s' % str(e)[-150:])
    if musica:
        for x in [h for h in hechos if h.endswith('.mp4')]:
            t2 = x[:-4] + '_conmusica.mp4'
            try:
                poner_musica(x, musica, float(opciones.get('musica_vol') or 0.15), t2, avisar, cancelar)
                os.replace(t2, x)
            except Cancelado:
                raise
            except Exception as e:
                avisos.append('Sin música en %s: %s' % (os.path.basename(x), str(e)[-150:]))
    shutil.rmtree(tmp, ignore_errors=True)
    return hechos + ['⚠ ' + a for a in avisos]


# ----------------------------------------------------------------- tuberia completa

def analizar(nombre, avisar, cancelar, solo_detectar=False):
    p = cargar(nombre)
    if not solo_detectar:
        comprobar_escritura(dir_proyecto(nombre))
        avisar('Buscando vídeos…', 0)
        escanear(p, avisar)
        if not p['archivos']:
            raise RuntimeError('No he encontrado vídeos en las carpetas elegidas')
        p['estado'] = 'procesando'
        guardar(p)
        total = sum(a['dur'] for a in p['archivos']) or 1
        hecho = 0.0
        for k, a in enumerate(p['archivos']):
            if cancelar():
                raise Cancelado()
            def av(txt, fr, base=hecho, a=a, k=k):
                avisar('[%d/%d] %s' % (k + 1, len(p['archivos']), txt), (base + (fr or 0) * a['dur']) / total)
            av('Preparando %s' % a['nombre'], 0)
            a.pop('error', None)
            try:
                procesar_archivo(p, a, av, cancelar)
            except ArchivoDanado as e:
                a['error'] = 'No se puede leer (archivo dañado): ' + str(e)[-200:]
                avisar('  ! Salto %s: archivo dañado' % a['nombre'], None)
            hecho += a['dur']
            guardar(p)
        if not any(not a.get('error') for a in p['archivos']):
            raise RuntimeError('No se ha podido leer ningún vídeo. Revisa el disco (Propiedades → Herramientas → Comprobar).')
        avisar('Sincronizando cámaras…', 0)
        sincronizar(p, avisar)
        guardar(p)
    avisar('Detectando momentos…', 0)
    extra = []
    detectar(p, avisar, extra)
    p['estado'] = 'listo'
    p['avisos'] = list(p.get('ilegibles', [])) + ['%s: %s' % (a['nombre'], a.get('error') or a.get('aviso')) for a in p['archivos'] if a.get('error') or a.get('aviso')] + extra
    guardar(p)
    return {'avisos': p['avisos']}
