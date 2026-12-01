/**
 * modo.js — el interruptor del día D del mapa: serie o película (ver pelicula.js).
 * Aparte y sin JSON para que i18n.js y ficha.js lo importen también en los tests de Node.
 */
export const PELICULA = {
  youtubeId: '',   // D: el id de la película en YouTube (el_chico_del_futuro/pelicula/YOUTUBE_PELICULA_PUBLICA.md)
};

const modoUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('modo') : null;

/** Mapa de la película: con el id (día D) o, para revisarlo antes, con `?modo=pelicula`. `?modo=serie` lo fuerza. */
export const modoPelicula = modoUrl === 'pelicula' || (PELICULA.youtubeId !== '' && modoUrl !== 'serie');
