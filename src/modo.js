/**
 * modo.js — el interruptor del día D del mapa: serie o película (ver pelicula.js).
 * Aparte y sin JSON para que i18n.js y ficha.js lo importen también en los tests de Node.
 */
export const PELICULA = {
  youtubeId: '',   // D: el id de la película en YouTube (el_chico_del_futuro/pelicula/YOUTUBE_PELICULA_PUBLICA.md)
};

const modoUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('modo') : null;

/** Mapa de la película, siempre (03.12, Igor: el de la serie cuenta el último acto): antes del día D, sin enlaces; con el id,
 * cada lugar enlaza a su minuto. El de la serie sólo con `?modo=serie`. */
export const modoPelicula = modoUrl !== 'serie';
