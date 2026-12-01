#!/usr/bin/env python3
"""Minutaje de la PELÍCULA para el mapa: a qué segundo de la película corresponde cada aparición.

Las apariciones del mapa están en segundos DENTRO de cada episodio publicado (episodios.json). La película
(v3 cartel, 44:20) se montó con los planos sueltos, no con los episodios, así que el OTIO no da la conversión.
Se hace COMPARANDO IMÁGENES: miniaturas de 48×27 en gris, normalizadas (resisten el reetalonado), de cada
episodio y de la película a 2 fotogramas por segundo; cada miniatura del episodio busca su gemela en la
película y, dentro de cada aparición, manda el desfase (película − episodio) que más se repite.

    python3 mapa/scripts/minutaje_pelicula.py            # desde el_chico_del_futuro/
    python3 mapa/scripts/minutaje_pelicula.py --informe  # además, el detalle por aparición

Los vídeos nunca entran enteros en la RAM: ffmpeg los decodifica en flujo y sólo se guardan las miniaturas
(caché en ~/.cache/upriver_minutaje/, por nombre, tamaño y fecha del fichero).
Salida: mapa/src/data/upriver/minutaje_pelicula.json.
"""
from __future__ import annotations

import collections
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import time

import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parents[2]          # el_chico_del_futuro/
DATOS = RAIZ / 'mapa/src/data/upriver'
PELICULA = RAIZ / 'pelicula/master/v3_cartel/UPRIVER_PELICULA_v3_master.mp4'
SALIDA = DATOS / 'minutaje_pelicula.json'
CACHE = pathlib.Path.home() / '.cache/upriver_minutaje'
FPS = 2
W, H = 48, 27
UMBRAL = 0.88          # correlación mínima para dar por buena una gemela
COBERTURA_MIN = 0.30   # por debajo, la aparición no está en la película


def miniaturas(video: pathlib.Path) -> np.ndarray:
    st = video.stat()
    clave = hashlib.sha1(f'{video}|{st.st_size}|{int(st.st_mtime)}|{FPS}|{W}x{H}'.encode()).hexdigest()[:16]
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f'{video.stem}_{clave}.npy'
    if f.exists():
        return np.load(f)
    t0 = time.time()
    p = subprocess.Popen(
        ['ffmpeg', '-v', 'error', '-i', str(video), '-an',
         '-vf', f'fps={FPS},scale={W}:{H}:flags=area,format=gray', '-f', 'rawvideo', '-'],
        stdout=subprocess.PIPE)
    trozos, n = [], W * H
    while True:
        b = p.stdout.read(n * 240)
        if not b:
            break
        trozos.append(np.frombuffer(b, np.uint8))
    p.wait()
    a = np.concatenate(trozos)
    a = a[: len(a) // n * n].reshape(-1, n).astype(np.float32)
    np.save(f, a)
    print(f'  {video.name}: {len(a)} miniaturas en {time.time() - t0:.0f} s', file=sys.stderr)
    return a


def normalizar(a: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    m = a - a.mean(axis=1, keepdims=True)
    s = np.linalg.norm(m, axis=1, keepdims=True)
    util = (s[:, 0] / np.sqrt(a.shape[1])) > 6.0       # negros y fundidos planos no sirven
    return m / np.maximum(s, 1e-6), util


def main() -> None:
    informe = '--informe' in sys.argv
    eps = json.load(open(DATOS / 'episodios.json', encoding='utf-8'))['episodios']
    peli, peli_util = normalizar(miniaturas(PELICULA))
    duracion_peli = len(peli) / FPS

    gemelas = {}   # n episodio -> (t_peli por miniatura, correlación)
    for e in eps:
        fuente = RAIZ / e['fuente'].split(' (')[0]
        ep, ep_util = normalizar(miniaturas(fuente))
        corr = ep @ peli[peli_util].T                     # (miniaturas del episodio) × (película útil)
        idx_util = np.flatnonzero(peli_util)
        mejor = corr.argmax(axis=1)
        gemelas[e['n']] = (idx_util[mejor] / FPS, np.where(ep_util, corr.max(axis=1), 0.0), e['duracion'])

    salida = {'_comentario': (
        'Generado por mapa/scripts/minutaje_pelicula.py: segundo de la PELÍCULA (v3 cartel) de cada aparición, '
        'por comparación de imágenes con los másters publicados de los episodios. Clave: id del lugar; valor: una '
        'entrada por aparición, en el mismo orden, con desde/hasta en segundos de la película, o null si no está.'),
        'pelicula': str(PELICULA.relative_to(RAIZ)), 'duracion': round(duracion_peli, 1),
        'generado': time.strftime('%Y-%m-%d'), 'apariciones': {}}
    filas = []
    for capa in sorted(DATOS.glob('*.geojson')):
        for feat in json.load(open(capa, encoding='utf-8')).get('features', []):
            fid, aps = feat.get('id') or feat['properties'].get('id'), feat['properties'].get('apariciones') or []
            if not aps:
                continue
            res = []
            for ap in aps:
                t_peli, score, dur = gemelas[ap['episodio']]
                d = ap.get('desde', 0) or 0
                h = ap.get('hasta', dur) if ap.get('hasta') is not None else dur
                i0, i1 = int(d * FPS), max(int(d * FPS) + 1, int(h * FPS))
                ts_ep = np.arange(i0, min(i1, len(t_peli))) / FPS
                ok = score[i0:i1] >= UMBRAL
                desfases = np.round(t_peli[i0:i1][ok] - ts_ep[ok])
                if len(ts_ep) == 0 or ok.sum() == 0:
                    res.append(None); filas.append((fid, ap, None, 0.0)); continue
                (desfase, votos), = collections.Counter(desfases.tolist()).most_common(1)
                cerca = np.abs(desfases - desfase) <= 1
                cobertura = cerca.sum() / len(ts_ep)
                if cobertura < COBERTURA_MIN:
                    res.append(None); filas.append((fid, ap, None, cobertura)); continue
                buenos = ts_ep[ok][cerca]
                tramo = {'desde': round(float(buenos.min() + desfase), 1),
                         'hasta': round(float(buenos.max() + desfase + 1 / FPS), 1),
                         'cobertura': round(float(cobertura), 2)}
                res.append(tramo); filas.append((fid, ap, tramo, cobertura))
            salida['apariciones'][fid] = res
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    dentro = sum(1 for f in filas if f[2])
    print(f'{dentro} de {len(filas)} apariciones están en la película ({duracion_peli/60:.1f} min) → {SALIDA.relative_to(RAIZ)}')
    if informe:
        for fid, ap, tramo, cob in sorted(filas, key=lambda f: (f[1]['episodio'], f[1].get('desde', 0) or 0)):
            ep = f"EP{ap['episodio']:02d} {ap.get('desde', 0) or 0:>5.0f}-{ap.get('hasta') if ap.get('hasta') is not None else 'fin':>5}"
            peli_txt = f"{tramo['desde']:7.1f}-{tramo['hasta']:7.1f}  ({tramo['desde']//60:.0f}:{tramo['desde']%60:04.1f})" if tramo else '   —   no está'
            print(f'  {ep}  →  {peli_txt}  cob {cob:.2f}  {fid}')


if __name__ == '__main__':
    main()
