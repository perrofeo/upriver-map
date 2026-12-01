/**
 * main.js — punto de entrada del mapa de Upriver.
 *
 * Reescritura del arranque de gods-eye-view sin proveedores externos, sin
 * claves y sin capas en vivo: globo liso sobre el elipsoide, teselas propias
 * desde el build, estilos GLSL, director de escenas (autoría), enlaces
 * compartibles y el gestor de render de gods-eye-view.
 */

import * as Cesium from 'cesium';
import { MUNDO } from './mundo.js';
import { Basemap, rectanguloMundo } from './basemap.js';
import { GestorEstilos } from './estilos.js';
import { GestorCapas } from './capas/gestor.js';
import { GestorEnlace } from './enlace.js';
import { SceneDirector } from './scenes/director.js';
import { installRenderGovernor, governorRequestRender, getRenderGovernorDiagnostics } from './renderGovernor.js';
import { montarInterfaz } from './interfaz.js';
import { crearCapaFiccion } from './capas/ficcion.js';
import { montarAutor } from './autor.js';
import { aplicarDom, t } from './i18n.js';
import { crearTelemetria, instalarTelemetria, avisar } from './telemetria.js';
import episodiosJson from './data/upriver/episodios.json';
import poses from './data/upriver/poses.json';
import asentamientosRaw from './data/upriver/asentamientos.geojson?raw';
import rutasRaw from './data/upriver/rutas.geojson?raw';
import imperioRaw from './data/upriver/imperio.geojson?raw';
import accidentesRaw from './data/upriver/accidentes.geojson?raw';
import localizacionesRaw from './data/upriver/localizaciones.geojson?raw';
import hidrografiaRaw from './data/upriver/hidrografia.geojson?raw';
import { modoPelicula, aplicarPelicula } from './pelicula.js';

/** Capas de ficción, en el orden del panel. */
const CAPAS_FICCION_BASE = [
  { id: 'hidrografia', icono: '≈', geojson: hidrografiaRaw },
  { id: 'rutas', icono: '〜', geojson: rutasRaw },
  { id: 'imperio', icono: '▲', geojson: imperioRaw },
  { id: 'asentamientos', icono: '⌂', geojson: asentamientosRaw },
  { id: 'accidentes', icono: '≋', geojson: accidentesRaw },
  { id: 'localizaciones', icono: '◦', geojson: localizacionesRaw },
].map((c) => ({ ...c, nombre: t(`capa.${c.id}`) }));

// El mapa de la película (pelicula.js): la película como único episodio, sin su último acto.
const { episodios: EPISODIOS, capas: CAPAS } = modoPelicula
  ? aplicarPelicula(episodiosJson, CAPAS_FICCION_BASE)
  : { episodios: episodiosJson, capas: CAPAS_FICCION_BASE };

// Cero servicios de terceros: sin token de ion no hay ninguna llamada a Cesium ion.
Cesium.Ion.defaultAccessToken = '';

function describirError(error) {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try { return JSON.stringify(error); } catch { return String(error); }
}

async function init() {
  aplicarDom();
  // Lo primero: el canal con la web que nos embebe. Fuera del iframe queda
  // mudo y todos los `avisar()` del resto de módulos son un no-op.
  instalarTelemetria(crearTelemetria({
    ventana: window,
    padre: window.parent,
    referrer: document.referrer,
  }));
  const arranque = performance.now();
  const carga = document.getElementById('carga');
  const estado = carga.querySelector('.carga-estado');
  const parametros = new URLSearchParams(window.location.search);
  const modoAutor = parametros.has('autor');

  try {
    estado.textContent = t('carga.configurando');
    const creditos = document.createElement('div');
    creditos.id = 'creditos-cesium';
    document.body.appendChild(creditos);

    const viewer = new Cesium.Viewer('globo', {
      timeline: false,
      animation: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      vrButton: false,
      selectionIndicator: false,
      infoBox: false,
      baseLayer: false,
      creditContainer: creditos,
      shadows: false,
      // El cielo de Cesium a media resolución (scripts/cielo.mjs): 200 KB en vez de 850.
      skyBox: new Cesium.SkyBox({
        sources: Object.fromEntries(['px', 'mx', 'py', 'my', 'pz', 'mz'].map((c) => [
          { px: 'positiveX', mx: 'negativeX', py: 'positiveY', my: 'negativeY', pz: 'positiveZ', mz: 'negativeZ' }[c],
          `${import.meta.env.BASE_URL}cielo/${c}.webp`,
        ])),
      }),
      // Sin `terrain`: elipsoide liso. Es la llanura.
    });
    viewer.targetFrameRate = 60;

    const { scene } = viewer;
    const { globe } = scene;
    globe.show = true;
    globe.baseColor = Cesium.Color.fromCssColorString('#14110d');
    globe.showGroundAtmosphere = false;
    globe.enableLighting = false;
    globe.depthTestAgainstTerrain = false;
    scene.skyAtmosphere.show = true;
    scene.fog.enabled = false;
    scene.moon.show = false;
    // Límites de cámara: del detalle de un asentamiento a ver el mundo entero.
    const control = scene.screenSpaceCameraController;
    control.minimumZoomDistance = 250;
    // Hasta ver el continente entero: el tamaño del imperio importa.
    control.maximumZoomDistance = 14_000_000;
    control.enableCollisionDetection = true;

    estado.textContent = t('carga.mapa');
    // Las etiquetas del globo se rasterizan al crearse: la fuente tiene que estar antes.
    await Promise.all([document.fonts.load('500 14px Alegreya'), document.fonts.load('italic 500 14px Alegreya')]).catch(() => {});
    const basemap = await new Basemap(viewer).init();

    const capas = new GestorCapas(viewer);
    const colecciones = {};
    for (const def of CAPAS) {
      colecciones[def.id] = JSON.parse(def.geojson);
      capas.register(crearCapaFiccion({ ...def, geojson: colecciones[def.id] }));
    }
    const estilos = new GestorEstilos(viewer, { onChange: () => enlace?.programar() });

    const enlace = new GestorEnlace(viewer, {
      obtenerEstado: () => ({
        ...estilos.getVisualState(),
        estacion: basemap.estacion,
        capas: capas.getEnabledIds(),
        t: interfaz?.tiempo ?? null,
        seleccion: interfaz?.seleccion ?? null,
      }),
    });

    const director = new SceneDirector(viewer, estilos, capas);

    installRenderGovernor(viewer);

    const interfaz = montarInterfaz({
      viewer, basemap, estilos, capas, enlace, director,
      episodios: EPISODIOS.episodios,
      duracion: EPISODIOS.duracion,
      poses,
    });

    // Restauración del enlace o vista inicial sobre el mundo entero.
    const compartido = enlace.leerHashInicial();
    if (compartido) {
      estado.textContent = t('carga.restaurando');
      await estilos.applyVisualState({
        style: compartido.style,
        bloom: { ...compartido.bloom, version: 2 },
        sharpen: compartido.sharpen,
        styleParams: compartido.styleParams ? { [compartido.style]: compartido.styleParams } : null,
      });
      if (compartido.estacion !== null) interfaz.setEstacion(compartido.estacion);
      const visibles = compartido.capas || CAPAS.map((c) => c.id);
      for (const id of visibles) await capas.setEnabled(id, true, { origin: 'share-restore' });
      // La t se coloca sin mover la cámara: manda la cámara del enlace.
      if (compartido.t !== null) interfaz.setTiempo(compartido.t, { moverCamara: !compartido.camera });
      await enlace.aplicarCamara(compartido.camera, { duracion: 0 });
      if (compartido.seleccion) interfaz.seleccionar(compartido.seleccion);
    } else {
      for (const def of CAPAS) await capas.setEnabled(def.id, true, { origin: 'programmatic' });
      interfaz.setTiempo(0, { moverCamara: false });
      // Arranque: el continente con el imperio dibujado, y de ahí al río.
      interfaz.verImperio({ duracion: 0 });
      setTimeout(() => interfaz.verMundo({ duracion: 3.5 }), 1800);
    }
    interfaz.sincronizar();
    enlace.activar();

    // Modo autor: herramientas de corrección del mundo, solo con ?autor.
    let autor = null;
    if (modoAutor) {
      autor = montarAutor({ viewer, capas, interfaz, estilos, episodios: EPISODIOS.episodios, poses, colecciones });
      interfaz.alSeleccionar = () => autor.pintar();
      autor.pintar();
    }

    // Pestaña oculta: parar el bucle de render (perf, gods-eye-view).
    const visibilidad = () => {
      viewer.useDefaultRenderLoop = !document.hidden;
      if (!document.hidden) governorRequestRender('visibility-restore');
    };
    document.addEventListener('visibilitychange', visibilidad);
    visibilidad();

    carga.classList.add('oculto');
    // Cuánta gente llega a ver el globo de verdad. El pageview de la web dice
    // quién abrió la página; esto dice quién esperó a que montara, que en un
    // build de Cesium no es lo mismo.
    avisar('mapa_listo', { ms: String(Math.round(performance.now() - arranque)) });

    window.__upriver = {
      viewer, basemap, estilos, capas, enlace, director, interfaz, MUNDO, autor, Cesium,
      diagnosticoRender: getRenderGovernorDiagnostics,
    };
  } catch (error) {
    console.error('Upriver: fallo de arranque', error);
    estado.textContent = `${t('carga.error')}: ${describirError(error)}`;
    estado.classList.add('error');
  }
}

init();
