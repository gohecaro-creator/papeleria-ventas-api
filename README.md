# API de Ventas (Papelería - Proyecto Formativo)

API REST en **Node.js + Express + PostgreSQL** con autenticación JWT (`login` / `logout`), CRUD completo de Ventas (`pedidos`, `detalle_pedido_productos`, `detalle_pedido_servicios`, `pagos_pedido`), exportación CSV y vistas SQL (`vista_pedidos_resumen`, `vista_ventas`, `vista_compras_resumen`).

## Endpoints principales

### Autenticación
- `POST /api/auth/login` — Inicia sesión con `correo` y `password`, devuelve `token` JWT y `usuario`.
- `POST /api/auth/register` — Registra un nuevo vendedor.
- `POST /api/auth/logout` — Cierra sesión e invalida el token actual en `sesiones_revocadas`.
- `GET /api/auth/me` — Devuelve el usuario autenticado.

### Ventas (requieren `Authorization: Bearer <token>`)
- `GET /api/ventas` — Consulta ventas con KPIs (`total_recaudado`, `numero_ventas`, `ticket_promedio`), búsqueda (`?search=`), método de pago (`?metodo=`) y paginación (`?page=&limit=`).
- `GET /api/ventas/:id` — Consulta el detalle de una venta (acepta `1` o `VT0001`).
- `POST /api/ventas` — Inserta una nueva venta con productos/servicios y pago.
- `PUT /api/ventas/:id` — Modifica cliente, estado, descuento, método de pago e ítems.
- `DELETE /api/ventas/:id` — Elimina una venta (o `?modo=anular` para cambiar estado a `Anulado`).
- `GET /api/ventas/export` — Exporta historial en formato CSV.
- `GET /api/catalogos` — Devuelve clientes, productos, servicios, estados y métodos de pago.

## Usuarios de prueba iniciales
- **Administrador**: `admin@papeleria.com` / `Admin123*`
- **Vendedor**: `vendedor@papeleria.com` / `Ventas123*`

## Pruebas locales
```bash
npm install
npm test
```

## Despliegue en Render (gratis)
1. Sube la carpeta `ventas_api` a un repositorio en GitHub.
2. En [Render](https://render.com) elige **New + > Blueprint** y conecta el repositorio (detectará `render.yaml` automáticamente), **o** crea manualmente:
   - Un **PostgreSQL** gratuito.
   - Un **Web Service** apuntando a `ventas_api` (`Build: npm install`, `Start: npm start`).
   - Variables de entorno:
     - `DATABASE_URL`: la Internal/External Database URL de Render.
     - `DATABASE_SSL`: `true`
     - `JWT_SECRET`: cualquier cadena secreta larga.
3. Al arrancar por primera vez, `src/db/init.js` crea todas las tablas, las 3 vistas SQL y los 5 registros de ejemplo del mockup automáticamente.
