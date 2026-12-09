# Caminos

PWA de navegación GPS paso a paso en español. Interfaz oscura de alto contraste, maniobras gigantes, salidas de rotonda señaladas y voz nativa del dispositivo.

## Funcionalidad

- Planificador con origen GPS o búsqueda manual (Nominatim + debounce).
- Rutas para **auto**, **moto** y **a pie** con Valhalla y hasta 2 alternativas.
- Mapa Leaflet con teselas oscuras, ruta neón, alternativas en gris y pin de destino.
- Navegación en tiempo real con `watchPosition` de alta precisión.
- Banner de maniobra al 35 % de la pantalla, mapa al 55 % y barra inferior al 10 %.
- Iconos SVG detallados para giros, incorporaciones, rampas, ferry y rotondas con salida resaltada.
- Voz `es-ES` / `es-MX` con tono de aviso Web Audio 0,8 s antes de hablar.
- Avisos a 300 m, 100 m y 25 m; aviso de llegada.
- Mapa orientado al rumbo con zoom automático cerca de la maniobra.
- Anti-recalculación falsa: solo recalcula tras **40 m fuera de ruta durante 4 s**.
- Wake Lock para mantener la pantalla encendida y caché de la ruta activa para reanudar.
- Cachea la última búsqueda de rutas y las teselas visitadas para uso sin conexión.

## Stack

- Next.js 16 (App Router) + TypeScript + Tailwind CSS 3.
- Leaflet 1.9 + react-leaflet 5.
- Valhalla (`valhalla1.openstreetmap.de`) para rutas.
- Nominatim para geocodificación.
- `speechSynthesis` y Web Audio nativos. Sin SDKs de mapas ni dependencias pesadas.

## Estructura

```
app/
  layout.tsx            Metadatos, manifiesto y viewport
  page.tsx              Entrada de la app
  globals.css           Tema oscuro, Leaflet y reduced-motion
components/
  NavigationApp.tsx     Estado de planificación, caché y arranque
  PlannerScreen.tsx     Mapa + buscador + transporte + tarjetas de ruta
  NavigationScreen.tsx  HUD de navegación, recálculo y errores GPS
  NavigationBanner.tsx  Maniobra gigante, distancia y píldora "Luego"
  NavigationBottomBar.tsx  ETA, voz y cancelación
  MapView*.tsx          Leaflet, rutas, cámara y rotación heading-up
  ManeuverIcon.tsx      Todos los iconos de maniobra (rotondas incluidas)
  SearchBox.tsx         Autocompletado con teclado y accesibilidad
  TransportPicker.tsx   Auto / Moto / A pie
  RouteCards.tsx        Alternativas y ruta seleccionada
hooks/
  useNavigation.ts      Motor GPS, voz, llegada, zoom y recálculo
  useWakeLock.ts        Screen Wake Lock con visibilidad
services/
  valhalla.ts           POST /route, errores, alternativas y timeout
  nominatim.ts          Búsqueda, reverse y caché en memoria
  geolocation.ts        Fix tipado y mensajes de error
  speech.ts             Selección de voz y cola TTS
  audio.ts              Tono de dos notas para despertar el altavoz
utils/
  routeBuilder.ts       Valhalla → RoutePlan con distancias acumuladas
  maneuvers.ts          Tipos Valhalla → textos y voz en español
  geo.ts                Haversine, proyección local, snapping y rumbos
  polyline.ts           Decodificador polyline6
  storage.ts            IndexedDB con fallback a localStorage
  format.ts             Distancias, tiempos, ETA y precisión
  mapTiles.ts           Configuración de teselas y atribución
types/                  Modelos de navegación, Valhalla y mapa
public/
  manifest.json         Manifiesto PWA
  sw.js                 App shell + caché de teselas
  icons/                Iconos PWA generados
scripts/
  generate-icons.ps1    Regenera los PNG de public/icons
```

## Desarrollo

```bash
npm install
npm run dev
```

Abre `http://localhost:3000`.

Comprobaciones:

```bash
npm run typecheck
npm run build
npm run start
```

La PWA y el service worker solo se activan en producción (`npm run build && npm run start`). En desarrollo las teselas y la app siguen funcionando, pero sin caché offline.

## Variables de entorno

Copia `.env.example` a `.env.local`.

| Variable | Por defecto | Uso |
| --- | --- | --- |
| `NEXT_PUBLIC_VALHALLA_URL` | `https://valhalla1.openstreetmap.de/route` | Endpoint de rutas |
| `NEXT_PUBLIC_TILE_URL` | Esri Dark Gray Canvas | Teselas del mapa |
| `NEXT_PUBLIC_TILE_ATTRIBUTION` | Atribución de Esri | Texto de atribución |
| `NEXT_PUBLIC_TILE_MAX_NATIVE_ZOOM` | `16` Esri / `20` CARTO | Zoom nativo máximo |

### Teselas: CARTO requiere clave desde 2026

El proyecto se diseñó con CartoDB Dark Matter, pero CARTO empezó a exigir una API key en agosto de 2026: sin clave devuelve teselas con la marca de agua **API KEY REQUIRED**. Para que la app funcione recién clonada, el valor por defecto es **Esri World Dark Gray Base**, que es oscuro, no necesita clave y tiene calles y etiquetas.

Si quieres recuperar el aspecto exacto de Dark Matter, pide una clave gratuita en <https://carto.com/basemaps/apikey> y configura:

```dotenv
NEXT_PUBLIC_TILE_URL=https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=TU_CLAVE
NEXT_PUBLIC_TILE_ATTRIBUTION=© OpenStreetMap contributors · © CARTO
NEXT_PUBLIC_TILE_MAX_NATIVE_ZOOM=20
```

La app detecta `cartocdn.com` y usa subdominios `a–d`; el service worker cachea tanto teselas de CARTO como de Esri.

## GPS, HTTPS y PWA

- `watchPosition` y Wake Lock requieren **HTTPS** o `localhost`. En una LAN con IP (`http://192.168.x.x`) el navegador bloquea la geolocalización.
- Para probar en el móvil, publica la app con HTTPS (Vercel, Netlify, Cloudflare Pages, un túnel) o sirve local con un certificado válido.
- Instalación: abre la app en producción y usa “Añadir a pantalla de inicio”. El manifiesto pide `standalone` y orientación vertical.
- La voz del sistema debe estar instalada en el dispositivo. La app elige `es-ES`, luego `es-MX`, luego otra voz española.
- El primer toque en **Iniciar navegación** desbloquea Web Audio y la voz en iOS/Android.

## Comportamiento de navegación

- La fuente de verdad de las distancias son las maniobras de Valhalla y los índices acumulados de la polilínea, no la suma de longitudes de paso.
- Se considera fuera de ruta a más de 40 m del trazado con precisión GPS aceptable (≤ 80 m).
- El recálculo se dispara tras 4 s continuos fuera de ruta, con 20 s de enfriamiento para evitar tormentas de peticiones.
- El zoom baja en rectas rápidas y sube al acercarse a la maniobra.
- Al llegar, se detiene el seguimiento y se libera el Wake Lock.
- La ruta activa se guarda en IndexedDB (6 h). Las opciones de ruta se guardan 24 h para poder reanudar sin conexión.

## Atribución y uso de servicios públicos

- Teselas por defecto: Esri, HERE, Garmin y colaboradores de OpenStreetMap.
- Rutas: Valhalla público de OpenStreetMap Deutschland.
- Geocodificación: Nominatim público.

Los servidores públicos tienen políticas de uso razonable. La búsqueda con autocompletado se limita con debounce de 460 ms y mínimo 3 caracteres, pero para producción con tráfico conviene **autoalojar Nominatim y Valhalla** o usar un proveedor con SLA. Nominatim desaconseja el autocompletado en su instancia pública; respétalo si despliegas una app con muchos usuarios.

## QA rápida

1. Planifica una ruta con origen manual y destino; comprueba que aparecen alternativas cuando Valhalla las devuelve.
2. Cambia Auto/Moto/A pie y verifica que se vuelve a calcular.
3. Inicia navegación y simula movimiento (DevTools → Sensores → Ubicación) o usa un móvil real.
4. Comprueba los avisos de voz a 300/100/25 m, el tono previo y el botón de silencio.
5. Aléjate más de 40 m durante 4 s y confirma que recalcula; vuelve a la ruta y comprueba que no recalcula sin motivo.
6. Llega al destino y prueba “Ver el mapa” y “Finalizar”.
7. Recarga tras iniciar una ruta: debe ofrecer **Reanudar** durante 6 h.
8. En producción, activa modo avión y comprueba que la app y las teselas visitadas siguen abriendo; una ruta nueva requiere conexión.
