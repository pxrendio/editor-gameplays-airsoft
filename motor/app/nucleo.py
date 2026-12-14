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
        rj = ruta_json(n)
        if os.path.exists(rj):
            try:
                p = leer_json(rj)
                salida.append({'nombre': n, 'creado': p.get('creado'), 'estado': p.get('estado'),
                               'momentos': len(p.get('momentos', [])),
                               'aceptados': sum(1 for m in p.get('momentos', []) if m.get('estado') == 'si')})
            except Exception:
                salida.append({'nombre': n, 'estado': 'dañado'})
    return salida


CONFIG_RUTA = os.path.join(MOTOR_DIR, 'config', 'configuracion.json')
CONFIG_DEFECTO = {
    'render': {'crf': 20, 'preset': 'veryfast', 'audio_kbps': 192, 'horizontal': [1920, 1080],
               'vertical': [1080, 1920], 'vertical_reparto_mira': 0.5},
    'narracion': {'filtro': 'highpass=f=80', 'bajar_juego': 'threshold=0.02:ratio=8:attack=15:release=400'},
    'deteccion_por_defecto': {'sensibilidad': 1.0, 'previo': 6.0, 'posterior': 3.0, 'union': 8.0,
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
    a.update({'paleta': 'natural', 'vineta': False})
    return a


AJUSTES_POR_DEFECTO = ajustes_defecto()


def crear_proyecto(nombre, carpeta_gopro, carpeta_runcam):
    nombre = nombre_seguro(nombre)
    d = dir_proyecto(nombre)
    if os.path.exists(ruta_json(nombre)):
        raise ValueError('Ya existe un proyecto con ese nombre')
    for c in (carpeta_gopro, carpeta_runcam):
        if c and not os.path.isdir(c):
            raise ValueError('No existe la carpeta: %s' % c)
    if not carpeta_gopro and not carpeta_runcam:
        raise ValueError('Elige al menos una carpeta')
    os.makedirs(d, exist_ok=True)
    p = {
        'version': 1, 'nombre': nombre,
        'creado': datetime.now().strftime('%Y-%m-%d %H:%M'),
        'carpetas': {'gopro': ruta_guardable(carpeta_gopro) if carpeta_gopro else None,
                     'runcam': ruta_guardable(carpeta_runcam) if carpeta_runcam else None},
        'estado': 'nuevo', 'archivos': [], 'momentos': [], 'duracion': 0,
        'ajustes': ajustes_defecto(),
    }
    escribir_json(ruta_json(nombre), p)
    return p


def cargar(nombre):
    p = leer_json(ruta_json(nombre))
    for k, v in ajustes_defecto().items():
        p.setdefault('ajustes', {}).setdefault(k, v)
    return p


def guardar(p):
    escribir_json(ruta_json(p['nombre']), p)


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
    """Lista los videos de las dos carpetas. Conserva lo ya procesado."""
    previos = {a['ruta']: a for a in p.get('archivos', [])}
    nuevos = []
    ilegibles = p['ilegibles'] = []
    for cam in ('gopro', 'runcam'):
        carpeta = ruta_real(p['carpetas'].get(cam))
        if not carpeta:
            continue
        if not os.path.isdir(carpeta):
            raise RuntimeError('No encuentro la carpeta de %s: %s (¿está enchufado el disco?)' % (cam, carpeta))
        rutas = []
        for raiz, _dirs, fs in os.walk(carpeta):
            for f in fs:
                if f.lower().endswith(EXT_VIDEO) and not f.startswith('._'):
                    rutas.append(os.path.join(raiz, f))
        rutas.sort()
        for i, r in enumerate(rutas):
            avisar('Leyendo %s (%d/%d)' % (os.path.basename(r), i + 1, len(rutas)), (i + 1) / max(1, len(rutas)))
            rg = ruta_guardable(r)
            if rg in previos and previos[rg].get('tam') == os.path.getsize(r):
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
            clave = _gopro_clave(base) if cam == 'gopro' else None
            lrv = _buscar_lrv(r)
            inf_lrv = _validar_ligera(lrv, inf['dur']) if lrv else None
            if not inf_lrv:
                lrv = None
            if inf.get('creacion') is None:
                inf['creacion'] = _fecha_nombre(base)
            a = {'id': '%s_%03d' % (cam[0], len(nuevos)), 'cam': cam, 'ruta': rg,
                 'nombre': os.path.basename(r), 'grabacion': clave[0] if clave else None,
                 'capitulo': clave[1] if clave else None,
                 'lrv': ruta_guardable(lrv) if lrv else None,
                 'lrv_audio': bool(inf_lrv and inf_lrv.get('audio')),
                 't0': None, 'deriva': 0.0, 'sync': None}
            a.update(inf)
            nuevos.append(a)
    # ids estables y unicos
    usados = set()
    for a in nuevos:
        if a['id'] in usados:
            k = 0
            while '%s_%03d' % (a['cam'][0], k) in usados:
                k += 1
            a['id'] = '%s_%03d' % (a['cam'][0], k)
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


def ejecutar_ffmpeg(args, dur_total, avisar, texto, cancelar):
    cmd = [_bin('ffmpeg'), '-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1'] + args
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **_popen_kwargs())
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


def sincronizar(p, avisar):
    arch = [a for a in p['archivos'] if not a.get('error')]
    for a in p['archivos']:
        if a.get('error'):
            a['t0'] = None
    gop = [a for a in arch if a['cam'] == 'gopro']
    run = [a for a in arch if a['cam'] == 'runcam']
    cache = {}

    def colocar_por_reloj(lista, ordenar_gopro):
        if ordenar_gopro and all(a['grabacion'] is not None for a in lista):
            lista.sort(key=lambda a: (a['grabacion'], a['capitulo'] or 0, a['nombre']))
        else:
            # DJI y otras: por hora de la camara (o por nombre si no hay hora)
            lista.sort(key=lambda a: (a['creacion'] or 0, a['nombre']))
        t_fin = None
        grab_prev = None
        for a in lista:
            if ordenar_gopro and a['grabacion'] is not None and a['grabacion'] == grab_prev and t_fin is not None:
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
                # GoPro: la hora de creacion suele ser el FINAL de la grabacion en algunos modelos;
                # entre grabaciones solo importa el orden, la sincronia fina la da el audio.
                a['t0'] = c
            a['deriva'] = 0.0
            t_fin = a['t0'] + a['dur']
            grab_prev = a['grabacion']

    if gop:
        colocar_por_reloj(gop, True)
        ref_lista = gop
    else:
        colocar_por_reloj(run, False)
        ref_lista = run
        run = []

    if run:
        for vuelta in range(3):
            corr = _alinear_runcam(p, gop, run, cache, avisar)
            if not corr:
                break
            # mover los archivos del cuerpo mal colocados (y los capitulos pegados a ellos)
            orden = sorted(gop, key=lambda x: x['t0'])
            for gid, d in corr.items():
                idx = next(i for i, x in enumerate(orden) if x['id'] == gid)
                orden[idx]['t0'] -= d
                orden[idx]['sync'] = {'metodo': 'audio_puente', 'confianza': 0.8}
                j = idx + 1
                while j < len(orden) and orden[j]['sync'].get('metodo') == 'capitulo':
                    orden[j]['t0'] -= d
                    j += 1
    # origen comun en 0
    todos = [a for a in arch if a['t0'] is not None]
    if todos:
        cero = min(a['t0'] for a in todos)
        for a in todos:
            a['t0'] = round(a['t0'] - cero, 4)
        p['origen_reloj'] = cero
        p['duracion'] = max(a['t0'] + a['dur'] * (1 + a.get('deriva', 0)) for a in todos)
    return p


def _alinear_runcam(p, gop, run, cache, avisar):
    """Encaja cada archivo de la mira contra el audio de la camara de cuerpo.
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
        avisar('Sincronizando por audio %s (%d/%d)' % (a['nombre'], k + 1, len(run)), (k + 1) / len(run))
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
                    g = cobertura(p, 'gopro', a['t0'] + t + win / 2 + lag)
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


def detectar(p, avisar):
    aj = p['ajustes']
    cache = {}
    dur = p.get('duracion', 0)
    n = int(dur * FPS_A) + 1
    disparos = []           # (t_global, fuerza, cam)
    voz_g = np.zeros(n, bool)
    grito_g = np.zeros(n, np.float32)
    arch = [a for a in p['archivos'] if a['t0'] is not None]
    for k, a in enumerate(arch):
        avisar('Buscando disparos y voz: %s' % a['nombre'], (k + 1) / max(1, len(arch)))
        f = _cargar_feats(p, a, cache)
        idx, fuerza = detectar_disparos(f['hp'], aj['sensibilidad'], f['voz'])
        esc = 1 + a.get('deriva', 0)
        for i, fz in zip(idx, fuerza):
            disparos.append((a['t0'] + i / FPS_A * esc, float(fz), a['cam']))
        if a['cam'] == 'gopro' or not any(b['cam'] == 'gopro' for b in p['archivos']):
            act, suav = detectar_voz(f['voz'], f['hp'])
            i0 = int(round(a['t0'] * FPS_A))
            m = min(len(act), n - i0)
            if m > 0:
                voz_g[i0:i0 + m] |= act[:m]
                grito_g[i0:i0 + m] = np.maximum(grito_g[i0:i0 + m], suav[:m])
    disparos.sort()
    # quitar duplicados (mismo disparo oido por las dos camaras)
    dedup = []
    for t, fz, cam in disparos:
        if dedup and t - dedup[-1][0] < 0.035:
            if fz > dedup[-1][1]:
                dedup[-1] = (t, fz, cam)
            continue
        dedup.append((t, fz, cam))
    disparos = dedup
    p['_disparos'] = disparos
    umbral = 9.0 / max(0.3, aj['sensibilidad'])

    # agrupar en momentos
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
        ini = g[0][0] - aj['previo']
        fin = g[-1][0] + aj['posterior']
        momentos.append({'ini': ini, 'fin': fin, 'disparos': [round(x[0], 3) for x in g], 'tipo': 'disparos',
                         'fuerza': fmax})
    # gritos fuertes sin disparos cerca ("¡tocado!", "¡cuidado!")
    if n > 0 and voz_g.any():
        lim = np.percentile(grito_g[voz_g], 92) if voz_g.sum() > 100 else 99
        fuertes = voz_g & (grito_g > max(lim, 14))
        for i, f in _tramos(fuertes, 30):
            t0, t1 = i / FPS_A, f / FPS_A
            if any(m['ini'] - 3 < t1 and m['fin'] + 3 > t0 for m in momentos):
                continue
            momentos.append({'ini': t0 - 4, 'fin': t1 + 3, 'disparos': [], 'tipo': 'voz', 'fuerza': float(grito_g[i:f].max())})

    # no cortar frases: si el borde cae hablando, se estira hasta el silencio (max 4 s)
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

    for m in momentos:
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
        m['camaras'] = camaras_auto(p, m)
    # conservar lo que el usuario ya reviso
    revisados = [m for m in p.get('momentos', []) if m.get('estado') in ('si', 'no') or m.get('editado')]
    nuevos = [m for m in unidos if not any(r['ini'] < m['fin'] and r['fin'] > m['ini'] for r in revisados)]
    sig = max([int(str(m.get('id', 'm0'))[1:]) for m in p.get('momentos', []) if str(m.get('id', '')).startswith('m')] + [0]) + 1
    for m in nuevos:
        m['id'] = 'm%d' % sig
        sig += 1
        m['estado'] = 'pendiente'
        m['nota'] = ''
        m['narracion'] = None
    p['momentos'] = sorted(revisados + nuevos, key=lambda m: m['ini'])
    # actividad por segundo para la linea de tiempo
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
    p.pop('_disparos', None)
    return p


def cobertura(p, cam, t):
    for a in p['archivos']:
        if a['cam'] == cam and a['t0'] is not None:
            if a['t0'] <= t < a['t0'] + a['dur'] * (1 + a.get('deriva', 0)):
                return a
    return None


def camaras_auto(p, m):
    """GoPro por defecto; mira de la RunCam desde X s antes de cada rafaga hasta X s despues."""
    aj = p['ajustes']
    hay_runcam = any(a['cam'] == 'runcam' for a in p['archivos'])
    hay_gopro = any(a['cam'] == 'gopro' for a in p['archivos'])
    if not hay_runcam:
        return [{'t': round(m['ini'], 3), 'cam': 'gopro'}]
    if not hay_gopro:
        return [{'t': round(m['ini'], 3), 'cam': 'runcam'}]
    rafagas = []
    for t in sorted(m['disparos']):
        if rafagas and t - rafagas[-1][1] < 3.0:
            rafagas[-1][1] = t
        else:
            rafagas.append([t, t])
    cambios = [{'t': round(m['ini'], 3), 'cam': 'gopro'}]
    for a, b in rafagas:
        if not cobertura(p, 'runcam', a):
            continue
        ia = max(m['ini'], a - aj['mira_antes'])
        ib = min(m['fin'], b + aj['mira_despues'])
        if cambios and cambios[-1]['cam'] == 'runcam':
            cambios[-1]['_fin'] = ib
            continue
        if cambios and cambios[-1].get('_fin') and ia - cambios[-1]['_fin'] < 1.5:
            cambios[-1]['_fin'] = ib
            continue
        if abs(ia - cambios[-1]['t']) < 0.05:
            cambios[-1] = {'t': round(ia, 3), 'cam': 'runcam', '_fin': ib}
        else:
            cambios.append({'t': round(ia, 3), 'cam': 'runcam', '_fin': ib})
    salida = []
    for c in cambios:
        salida.append({'t': round(float(c['t']), 3), 'cam': c['cam']})
        if c.get('_fin') is not None and c['_fin'] < m['fin'] - 0.3:
            salida.append({'t': round(float(c['_fin']), 3), 'cam': 'gopro'})
    # limpiar cambios repetidos
    limpio = []
    for c in salida:
        if limpio and limpio[-1]['cam'] == c['cam']:
            continue
        limpio.append(c)
    return limpio


# ----------------------------------------------------------------- render

def piezas(p, cam, g0, g1):
    """Trozos de archivo que cubren [g0, g1] en tiempo global para una camara."""
    out = []
    for a in sorted([x for x in p['archivos'] if x['cam'] == cam and x['t0'] is not None], key=lambda x: x['t0']):
        esc = 1 + a.get('deriva', 0)
        a0, a1 = a['t0'], a['t0'] + a['dur'] * esc
        s, f = max(g0, a0), min(g1, a1)
        if f - s > 0.02:
            out.append((a, (s - a0) / esc, s, f))
    return out


def _cortes_cobertura(p, g0, g1):
    pts = {g0, g1}
    for a in p['archivos']:
        if a['t0'] is None:
            continue
        for t in (a['t0'], a['t0'] + a['dur'] * (1 + a.get('deriva', 0))):
            if g0 < t < g1:
                pts.add(t)
    return sorted(pts)


def _archivo_en(p, cam, t):
    a = cobertura(p, cam, t)
    if not a:
        return None
    return a, (t - a['t0']) / (1 + a.get('deriva', 0))


def tramos_momento(p, m):
    """Divide un momento en tramos con una sola fuente por camara."""
    cambios = sorted(m.get('camaras') or [{'t': m['ini'], 'cam': 'gopro'}], key=lambda c: c['t'])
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
        elegida = 'gopro'
        for c in cambios:
            if c['t'] <= mid:
                elegida = c['cam']
        g = _archivo_en(p, 'gopro', mid)
        r = _archivo_en(p, 'runcam', mid)
        disp = {'gopro': g, 'runcam': r}
        cam = elegida if disp[elegida] else ('runcam' if elegida == 'gopro' else 'gopro')
        if not disp[cam]:
            cam = None
        def ft(x):
            if not x:
                return None
            arch, _ = x
            return (arch, (a - arch['t0']) / (1 + arch.get('deriva', 0)))
        tramos.append({'a': a, 'b': b, 'cam': cam, 'gopro': ft(g), 'runcam': ft(r)})
    return tramos


def _cover(w, h):
    return 'scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,setsar=1' % (w, h, w, h)


def filtro_color(p):
    aj = p.get('ajustes', {})
    pal = next((x for x in config()['paletas'] if x['id'] == aj.get('paleta')), None)
    partes = [pal['ffmpeg']] if pal and pal.get('ffmpeg') else []
    if aj.get('vineta'):
        partes.append('vignette=angle=PI/5')
    return ','.join(partes)


def comando_momento(p, m, formato, salida, fps):
    cfg = config()
    W, H = cfg['render']['horizontal'] if formato == 'h' else cfg['render']['vertical']
    H_mira = int(round(H * float(cfg['render'].get('vertical_reparto_mira', 0.5)) / 2) * 2)
    tramos = tramos_momento(p, m)
    D = m['fin'] - m['ini']
    entradas = []
    filtros = []
    etiquetas_v = []

    contador = {'n': 0}

    def _contar():
        contador['n'] += 1
        return contador['n'] - 1

    def entrada(arch, ft, dur):
        ruta = ruta_real(arch['ruta'])
        entradas.extend(['-ss', '%.3f' % max(0, ft), '-t', '%.3f' % (dur + 0.1), '-i', ruta])
        return _contar()

    for k, tr in enumerate(tramos):
        d = tr['b'] - tr['a']
        post = 'fps=%d,format=yuv420p,trim=duration=%.3f,setpts=PTS-STARTPTS' % (fps, d)
        if tr['cam'] is None:
            entradas.extend(['-f', 'lavfi', '-t', '%.3f' % d, '-i', 'color=c=black:s=%dx%d:r=%d' % (W, H, fps)])
            i = _contar()
            filtros.append('[%d:v]%s[v%d]' % (i, post, k))
        elif formato == 'v' and tr['cam'] == 'runcam' and tr['gopro']:
            ir = entrada(tr['runcam'][0], tr['runcam'][1], d)
            ig = entrada(tr['gopro'][0], tr['gopro'][1], d)
            filtros.append('[%d:v]%s,%s[r%d]' % (ir, _cover(W, H_mira), post, k))
            filtros.append('[%d:v]%s,%s[g%d]' % (ig, _cover(W, H - H_mira), post, k))
            filtros.append('[r%d][g%d]vstack=inputs=2[v%d]' % (k, k, k))
        else:
            src = tr[tr['cam']]
            i = entrada(src[0], src[1], d)
            filtros.append('[%d:v]%s,%s[v%d]' % (i, _cover(W, H), post, k))
        etiquetas_v.append('[v%d]' % k)
    color = filtro_color(p)
    filtros.append('%sconcat=n=%d:v=1:a=0%s[vout]' % (''.join(etiquetas_v), len(etiquetas_v), (',' + color) if color else ''))

    # audio: siempre de la GoPro (continuo); si no hay GoPro, de la RunCam; si no, silencio
    etiquetas_a = []
    pts = _cortes_cobertura(p, m['ini'], m['fin'])
    ka = 0
    for a, b in zip(pts[:-1], pts[1:]):
        d = b - a
        if d < 0.02:
            continue
        mid = (a + b) / 2
        fuente = None
        for cam in ('gopro', 'runcam'):
            x = _archivo_en(p, cam, mid)
            if x and x[0].get('audio'):
                fuente = (x[0], (a - x[0]['t0']) / (1 + x[0].get('deriva', 0)))
                break
        fmt = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=%.3f,asetpts=PTS-STARTPTS' % d
        if fuente:
            i = entrada(fuente[0], fuente[1], d)
            filtros.append('[%d:a]%s[a%d]' % (i, fmt, ka))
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
        filtros.append('[duck][nm]amix=inputs=2:normalize=0,alimiter=limit=0.95[aout]')
    else:
        filtros.append('[juego]anull[aout]')
    args = entradas + ['-filter_complex', ';'.join(filtros), '-map', '[vout]', '-map', '[aout]',
                       '-c:v', 'libx264', '-preset', str(cfg['render']['preset']), '-crf', str(cfg['render']['crf']), '-pix_fmt', 'yuv420p',
                       '-r', str(fps), '-c:a', 'aac', '-b:a', '%dk' % int(cfg['render']['audio_kbps']), '-ar', '48000',
                       '-t', '%.3f' % D, '-movflags', '+faststart', salida]
    return args, D


def exportar(p, opciones, avisar, cancelar):
    fps = int(opciones.get('fps') or p['ajustes'].get('fps', 30))
    aceptados = sorted([m for m in p['momentos'] if m.get('estado') == 'si'], key=lambda m: m['ini'])
    if not aceptados:
        raise RuntimeError('No hay momentos aceptados. Acepta alguno con la tecla A.')
    sello = datetime.now().strftime('%Y%m%d_%H%M')
    dexp = os.path.join(dir_proyecto(p['nombre']), 'exportados')
    os.makedirs(dexp, exist_ok=True)
    dur_total = sum(m['fin'] - m['ini'] for m in aceptados)
    libre = shutil.disk_usage(dexp).free
    formatos = [f for f in ('h', 'v') if opciones.get('montaje_' + f) or opciones.get('sueltos_' + f)]
    necesario = dur_total * 2.0e6 * max(1, len(formatos)) * 1.3
    if formatos and libre < necesario:
        raise RuntimeError('Poco espacio libre en el disco: hacen falta unos %.1f GB' % (necesario / 1e9))
    hechos = []
    trabajos = []
    for f in formatos:
        trabajos += [(f, m) for m in aceptados]
    total = sum(m['fin'] - m['ini'] for _, m in trabajos) or 1
    hecho = 0.0
    tmp = os.path.join(dexp, '_tmp')
    os.makedirs(tmp, exist_ok=True)
    nom_fmt = {'h': 'horizontal', 'v': 'vertical'}
    piezas_fmt = {'h': [], 'v': []}
    for f, m in trabajos:
        n = aceptados.index(m) + 1
        destino_suelto = opciones.get('sueltos_' + f)
        if destino_suelto:
            dsub = os.path.join(dexp, 'momentos_%s_%s' % (nom_fmt[f], sello))
            os.makedirs(dsub, exist_ok=True)
            salida = os.path.join(dsub, 'momento_%02d_%s.mp4' % (n, mmss(m['ini']).replace(':', 'm')))
        else:
            salida = os.path.join(tmp, '%s_%02d.mp4' % (f, n))
        args, D = comando_momento(p, m, f, salida, fps)

        def av(txt, fr, base=hecho, D=D):
            avisar(txt, (base + (fr or 0) * D) / total)
        ejecutar_ffmpeg(args, D, av, 'Renderizando %s · momento %d/%d' % (nom_fmt[f], n, len(aceptados)), cancelar)
        hecho += D
        piezas_fmt[f].append(salida)
        if destino_suelto:
            hechos.append(salida)
    for f in ('h', 'v'):
        if opciones.get('montaje_' + f) and piezas_fmt[f]:
            lista = os.path.join(tmp, 'lista_%s.txt' % f)
            with open(lista, 'w', encoding='utf-8') as fh:
                for x in piezas_fmt[f]:
                    fh.write("file '%s'\n" % x.replace('\\', '/').replace("'", "'\\''"))
            salida = os.path.join(dexp, '%s_montaje_%s_%s.mp4' % (p['nombre'], nom_fmt[f], sello))
            ejecutar_ffmpeg(['-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', salida],
                            dur_total, avisar, 'Uniendo montaje %s' % nom_fmt[f], cancelar)
            hechos.append(salida)
    shutil.rmtree(tmp, ignore_errors=True)
    if opciones.get('xml'):
        salida = os.path.join(dexp, '%s_DaVinci_%s.fcpxml' % (p['nombre'], sello))
        with open(salida, 'w', encoding='utf-8') as fh:
            fh.write(fcpxml(p, aceptados, fps))
        hechos.append(salida)
    return hechos


# ----------------------------------------------------------------- XML para DaVinci Resolve

def _tc_seg(tc, fps):
    if not tc:
        return 0.0
    m = re.match(r'(\d+):(\d+):(\d+)[:;.](\d+)', tc)
    if not m:
        return 0.0
    h, mi, s, f = (int(x) for x in m.groups())
    return h * 3600 + mi * 60 + s + f / round(fps)


def fcpxml(p, aceptados, fps):
    """FCPXML 1.9: V1 = GoPro (con su audio), V2 = mira RunCam donde toca, A2 = narraciones.
    Rutas absolutas del PC donde se exporta (DaVinci las necesita asi)."""
    from xml.sax.saxutils import quoteattr
    den = int(fps)
    def rt(seg):
        return '%d/%ds' % (int(round(seg * den)), den) if seg else '0s'
    assets = {}
    recursos = ['<format id="r0" name="FFVideoFormat1080p%d" frameDuration="1/%ds" width="1920" height="1080"/>' % (den, den)]

    def asset(a):
        if a['id'] in assets:
            return assets[a['id']]
        rid = 'r%d' % (len(assets) + 1)
        ruta = os.path.abspath(ruta_real(a['ruta'])).replace('\\', '/')
        url = 'file:///' + ruta.lstrip('/')
        from urllib.parse import quote
        url = 'file:///' + quote(ruta.lstrip('/'), safe='/:')
        tc = _tc_seg(a.get('timecode'), a['fps'])
        recursos.append('<asset id=%s name=%s start="%s" duration="%s" hasVideo="1" hasAudio="%d" audioSources="1" audioChannels="2" audioRate="48000" format="r0"><media-rep kind="original-media" src=%s/></asset>'
                        % (quoteattr(rid), quoteattr(a['nombre']), rt(tc), rt(a['dur']), 1 if a.get('audio') else 0, quoteattr(url)))
        assets[a['id']] = (rid, tc)
        return assets[a['id']]

    narr_assets = {}

    def asset_narr(m):
        ruta = os.path.join(dir_proyecto(p['nombre']), m['narracion'])
        if not os.path.exists(ruta):
            return None
        rid = 'n%d' % (len(narr_assets) + 1)
        from urllib.parse import quote
        url = 'file:///' + quote(os.path.abspath(ruta).replace('\\', '/').lstrip('/'), safe='/:')
        recursos.append('<asset id=%s name=%s start="0s" duration="%s" hasAudio="1" audioSources="1" audioChannels="1" audioRate="48000"><media-rep kind="original-media" src=%s/></asset>'
                        % (quoteattr(rid), quoteattr('narracion_' + m['id']), rt(m['fin'] - m['ini']), quoteattr(url)))
        narr_assets[m['id']] = rid
        return rid

    spine = []
    pos = 0.0
    for m in aceptados:
        D = m['fin'] - m['ini']
        tramos = tramos_momento(p, m)
        go = piezas(p, 'gopro', m['ini'], m['fin'])
        conectados = []
        # mira de la RunCam en V2
        for tr in tramos:
            if tr['cam'] == 'runcam' and tr['runcam']:
                a, ft = tr['runcam']
                rid, tc = asset(a)
                conectados.append((tr['a'], '<asset-clip ref="%s" lane="1" offset="{OFF}" name=%s start="%s" duration="%s" format="r0"><adjust-volume amount="-96dB"/></asset-clip>'
                                   % (rid, quoteattr(a['nombre']), rt(tc + ft), rt(tr['b'] - tr['a']))))
        narr = asset_narr(m) if m.get('narracion') else None
        if narr:
            conectados.append((m['ini'], '<asset-clip ref="%s" lane="-1" offset="{OFF}" name="narracion" start="%s" duration="%s"/>' % (narr, rt(float(m.get('narr_off') or 0)), rt(D))))
        # V1: GoPro (o hueco si no hay)
        cursor = m['ini']
        trozos = []
        for a, ft, s, f in go:
            if s - cursor > 0.02:
                trozos.append(('gap', cursor, s, None, None))
            trozos.append(('clip', s, f, a, ft))
            cursor = f
        if m['fin'] - cursor > 0.02:
            trozos.append(('gap', cursor, m['fin'], None, None))
        for tipo, s, f, a, ft in trozos:
            hijos = []
            if tipo == 'clip':
                rid, tc = asset(a)
                inicio = tc + ft
            else:
                inicio = 0.0
            for t, xml in conectados:
                if s - 1e-3 <= t < f - 1e-3:
                    hijos.append(xml.replace('{OFF}', rt(inicio + (t - s))))
            if tipo == 'clip':
                spine.append('<asset-clip ref="%s" offset="%s" name=%s start="%s" duration="%s" format="r0" tcFormat="NDF">%s</asset-clip>'
                             % (rid, rt(pos), quoteattr(a['nombre']), rt(inicio), rt(f - s), ''.join(hijos)))
            else:
                spine.append('<gap name="Hueco" offset="%s" start="0s" duration="%s">%s</gap>' % (rt(pos), rt(f - s), ''.join(hijos)))
            pos += round((f - s) * den) / den
    total = rt(pos)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n<resources>\n%s\n</resources>\n'
            '<library><event name=%s><project name=%s><sequence format="r0" duration="%s" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"><spine>\n%s\n</spine></sequence></project></event></library>\n</fcpxml>\n'
            % ('\n'.join(recursos), quoteattr(p['nombre']), quoteattr(p['nombre'] + ' montaje'), total, '\n'.join(spine)))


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
    detectar(p, avisar)
    p['estado'] = 'listo'
    p['avisos'] = list(p.get('ilegibles', [])) + ['%s: %s' % (a['nombre'], a.get('error') or a.get('aviso')) for a in p['archivos'] if a.get('error') or a.get('aviso')]
    guardar(p)
    return {'avisos': p['avisos']}
