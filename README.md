# GeekZone Filamentos

App web (PWA) para llevar el control de los rollos de filamento, las impresiones de la Bambu Lab A1 Mini y las ventas de Mercado Libre.

## Qué hace
- **Rollos:** marca, material, color, gramaje, lo que queda y el precio. Marca cuál está "en uso".
- **Impresiones:** se leen solas del historial de Bambu Cloud (Studio y Handy). Las terminadas descuentan los gramos del rollo que coincide en material y color. Si el nombre del archivo coincide con un producto, cuentan como venta; si no, como personal (se cambia con un toque). Las fallidas quedan "por revisar" para indicar los gramos gastados.
- **Ventas:** entran solas desde Mercado Libre (al abrir la app, con aviso en tiempo real y una vez al día). Cada venta muestra la comisión, el envío ($3.900 por unidad, editable), el costo del filamento según los gramos del producto y la ganancia neta.
- **Productos:** se importan desde el Excel "Catalogo nuevo 3D" (eliges qué columna es el nombre, los gramos y el tiempo).
- Protegida con un PIN.

## Despliegue (igual que la app de plantas)
1. Sube esta carpeta a un repo de GitHub e impórtalo en Vercel (framework: Next.js).
2. En Vercel → Storage → crea una base **Neon** y conéctala al proyecto (crea `DATABASE_URL`).
3. Vuelve a desplegar. Las tablas se crean solas.
4. Abre la app, crea tu PIN y ve a **Ajustes** para conectar Bambu Lab y Mercado Libre.
5. (Opcional) Agrega la variable `CRON_SECRET` para proteger la sincronización diaria.

## Mercado Libre
En developers.mercadolibre.cl → DevCenter → Crear aplicación:
- URI de redirect: `https://TU-APP.vercel.app/api/ml/callback`
- Notificaciones: `https://TU-APP.vercel.app/api/ml/notify`, tópico **orders_v2**
- Permisos: lectura en ventas
Luego copia el App ID y la clave secreta en Ajustes y toca "Conectar mi cuenta".

## Notas
- Bambu Lab no tiene una API pública oficial; la app usa la misma API de la nube que usan Bambu Studio y Handy, solo para leer el historial. Si Bambu la cambia, puede que haya que ajustar `lib/bambu.js`.
- La A1 Mini sin AMS no informa qué rollo está puesto: se usa el material y el color elegidos en el slicer, y entre rollos iguales, el marcado "en uso".
