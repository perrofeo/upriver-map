/**
 * pelicula.js — el mapa de la PELÍCULA (v3 cartel, 44:20) en lugar del de la serie.
 *
 * Interruptor del día D: `PELICULA.youtubeId`, en modo.js. Vacío = el mapa de la película sin enlaces (03.12; antes, el de la serie). Con el id, el mapa
 * pasa a la película: una sola línea de tiempo (la película), cada lugar enlaza a su minuto en ella.
 * Para revisarlo antes de D: `?modo=pelicula` (sin enlaces a YouTube mientras no haya id). `?modo=serie` fuerza
 * el de la serie.
 *
 * La película NO destripa su último acto (Igor, 30.11 y 01.12: «lo que me recomiendes»): el mapa se para en la
 * ciudad, como el tráiler. Fuera las apariciones del EP09 y del EP10 (el ritual, la Yacumama liberada, la crecida,
 * el rescate, la vuelta), todo lo que en la película cae después de CORTE, los lugares que sólo salen ahí y la
 * crecida automática de la línea de tiempo. Las estaciones del bosque se quedan: inundarse cada año es naturaleza.
 *
 * El minutaje lo calcula `scripts/minutaje_pelicula.py` comparando imágenes de los episodios con la película.
 */
import minutaje from './data/upriver/minutaje_pelicula.json';
import { PELICULA, modoPelicula } from './modo.js';

export { PELICULA, modoPelicula };

/** Último episodio que entra y segundo de la película a partir del cual no se enseña nada. */
const EPISODIO_MAX = 8;
// 30:16,5: termina el material del EP08 (bajan de la ciudad al atardecer). Lo que sigue en la película es el
// EP09 y el último acto (minutaje_pelicula.json, 01.12.2026).
export const CORTE = 1816.5;

/** Textos que dejan caer el final o nombran la serie: en el modo película, recortados del original. */
const TEXTOS = {
  urin: { descripcion: {
    es: 'Estrato bajo, barrio paria de adobe y totora.',
    en: 'Lower tier, a pariah quarter of adobe and totora reed.',
    eu: 'Beheko maila, adobezko eta totorazko auzo paria.',
  } },
  palafito: { descripcion: {
    es: 'Hogar de Jeshuco y de su abuelo Yawá, en un caño lateral a las afueras del poblado. El abuelo vive apartado.',
    en: 'Home of Jeshuco and his grandfather Yawá, on a side creek on the outskirts of the village. The grandfather lives apart.',
    eu: 'Jeshucoren eta Yawá aitonaren etxea, herrixkaren kanpoaldeko albo-ubide batean. Aitona aparte bizi da.',
  } },
  viaje: { descripcion: {
    es: 'Del palafito, en la llanura kukama, río arriba hasta la puerta del imperio.',
    en: 'From the stilt house, on the Kukama floodplain, upriver to the gate of the empire.',
    eu: 'Palafitotik, kukama lautadan, ibaian gora inperioaren ateraino.',
  } },
  poblado: { descripcion: {
    es: 'El poblado kukama donde arranca la historia, en la llanura, fuera del imperio: el imperio queda río arriba, más allá de la ciudad, aunque sus barcos y sus máquinas ya llegan hasta aquí. El palafito del abuelo queda a sus afueras, apartado.',
    en: 'The Kukama village where the story begins, on the floodplain, outside the empire: the empire lies upriver, beyond the city, though its ships and machines already reach this far. The grandfather’s stilt house stands apart on its outskirts.',
    eu: 'Istorioa hasten den herrixka kukama, lautadan, inperiotik kanpo: inperioa ibaian gora dago, hiritik haratago, nahiz eta bere ontziak eta makinak honaino iristen diren jada. Aitonaren palafitoa kanpoaldean dago, aparte.',
  } },
};

const TITULO = { es: 'La película', en: 'The film', eu: 'Filma' };

/**
 * Devuelve la tabla de «episodios» y las capas como las ve el mapa de la película: la película es el único
 * episodio y cada aparición lleva su segundo en ella.
 */
export function aplicarPelicula(episodiosJson, capas) {
  // La línea de tiempo acaba en el corte: después no hay nada que enseñar y el recorrido no debe rodar 14 minutos
  // en vacío. Los enlaces a YouTube siguen siendo segundos de la película entera.
  const duracion = CORTE;
  const episodios = {
    obra: 'pelicula',
    duracion,
    episodios: [{ n: 1, titulo: TITULO, slug: 'film', youtubeId: PELICULA.youtubeId, duracion, inicio: 0 }],
  };
  const nuevas = capas.map((capa) => {
    const gj = JSON.parse(capa.geojson);
    gj.features = gj.features.filter((f) => {
      const p = f.properties;
      const aps = p.apariciones || [];
      if (TEXTOS[f.id]) Object.assign(p, TEXTOS[f.id]);
      if (!aps.length) return true;
      const tramos = minutaje.apariciones[f.id] || [];
      p.apariciones = aps.flatMap((ap, i) => {
        const tramo = tramos[i];
        if (ap.episodio > EPISODIO_MAX || !tramo || tramo.desde >= CORTE) return [];
        const { estacion, medido, ...resto } = ap;   // sin crecida automática
        return [{ ...resto, episodio: 1, desde: tramo.desde, hasta: Math.min(tramo.hasta, CORTE) }];
      });
      // Un lugar que sólo existía en el final (el sitio del ritual, el humo del horizonte) no se enseña.
      return p.apariciones.length > 0 || aps.some((ap) => ap.episodio <= EPISODIO_MAX);
    });
    return { ...capa, geojson: JSON.stringify(gj) };
  });
  return { episodios, capas: nuevas };
}
