-- Esquema PostgreSQL completo para el proyecto formativo (Papelería - Módulo de Ventas)
-- Compatible con PostgreSQL 14+

CREATE TABLE IF NOT EXISTS estados (
  id_estado SERIAL PRIMARY KEY,
  nombre_estado VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS roles (
  id_rol SERIAL PRIMARY KEY,
  nombre_rol VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS usuarios (
  id_usuario SERIAL PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  correo VARCHAR(150) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  id_rol INTEGER NOT NULL REFERENCES roles(id_rol),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sesiones_revocadas (
  jti VARCHAR(120) PRIMARY KEY,
  expira_en TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes (
  id_cliente SERIAL PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  documento VARCHAR(40) NOT NULL UNIQUE,
  telefono VARCHAR(30),
  correo VARCHAR(150)
);

CREATE TABLE IF NOT EXISTS categorias_producto (
  id_categoria_producto SERIAL PRIMARY KEY,
  nombre_categoria VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS proveedores (
  id_proveedor SERIAL PRIMARY KEY,
  nombre_proveedor VARCHAR(120) NOT NULL,
  nit VARCHAR(40) UNIQUE,
  telefono VARCHAR(30),
  correo VARCHAR(150)
);

CREATE TABLE IF NOT EXISTS productos (
  id_producto SERIAL PRIMARY KEY,
  nombre_producto VARCHAR(150) NOT NULL,
  precio NUMERIC(12, 2) NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  id_categoria_producto INTEGER REFERENCES categorias_producto(id_categoria_producto)
);

CREATE TABLE IF NOT EXISTS servicios (
  id_servicio SERIAL PRIMARY KEY,
  nombre_servicio VARCHAR(150) NOT NULL,
  precio NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pedidos (
  id_pedido SERIAL PRIMARY KEY,
  fecha_pedido TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  id_cliente INTEGER NOT NULL REFERENCES clientes(id_cliente),
  id_usuario INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  id_estado INTEGER NOT NULL REFERENCES estados(id_estado),
  descuento NUMERIC(12, 2) NOT NULL DEFAULT 0,
  porcentaje_iva NUMERIC(5, 2) NOT NULL DEFAULT 19
);

CREATE TABLE IF NOT EXISTS detalle_pedido_servicios (
  id_detalle_servicio SERIAL PRIMARY KEY,
  id_pedido INTEGER NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
  id_servicio INTEGER NOT NULL REFERENCES servicios(id_servicio),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(12, 2) NOT NULL CHECK (precio_unitario >= 0)
);

CREATE TABLE IF NOT EXISTS detalle_pedido_productos (
  id_detalle_producto SERIAL PRIMARY KEY,
  id_pedido INTEGER NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
  id_producto INTEGER NOT NULL REFERENCES productos(id_producto),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(12, 2) NOT NULL CHECK (precio_unitario >= 0)
);

CREATE TABLE IF NOT EXISTS pagos_pedido (
  id_pago SERIAL PRIMARY KEY,
  id_pedido INTEGER NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
  fecha_pago TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  metodo_pago VARCHAR(50) NOT NULL DEFAULT 'Efectivo',
  monto NUMERIC(12, 2) NOT NULL CHECK (monto >= 0)
);

CREATE TABLE IF NOT EXISTS compras (
  id_compra SERIAL PRIMARY KEY,
  num_factura_proveedor VARCHAR(60) NOT NULL,
  id_proveedor INTEGER NOT NULL REFERENCES proveedores(id_proveedor),
  id_categoria_producto INTEGER NOT NULL REFERENCES categorias_producto(id_categoria_producto),
  id_usuario INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  id_estado INTEGER NOT NULL REFERENCES estados(id_estado),
  fecha_compra TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS detalle_compras (
  id_detalle_compra SERIAL PRIMARY KEY,
  id_compra INTEGER NOT NULL REFERENCES compras(id_compra) ON DELETE CASCADE,
  id_producto INTEGER NOT NULL REFERENCES productos(id_producto),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(12, 2) NOT NULL CHECK (precio_unitario >= 0),
  porcentaje_descuento NUMERIC(5, 2) NOT NULL DEFAULT 0,
  porcentaje_iva NUMERIC(5, 2) NOT NULL DEFAULT 19
);

-- Vista de resumen de pedidos (con multiplicación corregida en cálculo de iva_incluido)
CREATE OR REPLACE VIEW vista_pedidos_resumen AS
SELECT p.id_pedido,
       p.fecha_pedido,
       p.id_cliente,
       p.id_usuario,
       e.nombre_estado,
       COALESCE(s.valor, 0) + COALESCE(pr.valor, 0) AS subtotal,
       p.descuento,
       COALESCE(s.valor, 0) + COALESCE(pr.valor, 0) - p.descuento AS total,
       ROUND(
         ((COALESCE(s.valor, 0) + COALESCE(pr.valor, 0) - p.descuento)
           * p.porcentaje_iva / (100 + p.porcentaje_iva))::numeric,
         2
       ) AS iva_incluido,
       COALESCE(pg.valor, 0) AS abonado,
       COALESCE(s.valor, 0) + COALESCE(pr.valor, 0) - p.descuento - COALESCE(pg.valor, 0) AS saldo
  FROM pedidos p
  JOIN estados e ON e.id_estado = p.id_estado
  LEFT JOIN (
    SELECT id_pedido, SUM(precio_unitario * cantidad) AS valor
      FROM detalle_pedido_servicios
     GROUP BY id_pedido
  ) s ON s.id_pedido = p.id_pedido
  LEFT JOIN (
    SELECT id_pedido, SUM(precio_unitario * cantidad) AS valor
      FROM detalle_pedido_productos
     GROUP BY id_pedido
  ) pr ON pr.id_pedido = p.id_pedido
  LEFT JOIN (
    SELECT id_pedido, SUM(monto) AS valor
      FROM pagos_pedido
     GROUP BY id_pedido
  ) pg ON pg.id_pedido = p.id_pedido;

-- "Ventas": líneas de los pedidos Completados (servicios + productos)
CREATE OR REPLACE VIEW vista_ventas AS
SELECT p.id_pedido,
       p.fecha_pedido,
       p.id_cliente,
       p.id_usuario,
       'Servicio'::text AS tipo_item,
       s.id_servicio AS id_item,
       s.nombre_servicio AS nombre_item,
       d.cantidad,
       d.precio_unitario,
       d.cantidad * d.precio_unitario AS subtotal_linea
  FROM pedidos p
  JOIN estados e ON e.id_estado = p.id_estado AND e.nombre_estado = 'Completado'
  JOIN detalle_pedido_servicios d ON d.id_pedido = p.id_pedido
  JOIN servicios s ON s.id_servicio = d.id_servicio
UNION ALL
SELECT p.id_pedido,
       p.fecha_pedido,
       p.id_cliente,
       p.id_usuario,
       'Producto'::text AS tipo_item,
       pr.id_producto AS id_item,
       pr.nombre_producto AS nombre_item,
       d.cantidad,
       d.precio_unitario,
       d.cantidad * d.precio_unitario AS subtotal_linea
  FROM pedidos p
  JOIN estados e ON e.id_estado = p.id_estado AND e.nombre_estado = 'Completado'
  JOIN detalle_pedido_productos d ON d.id_pedido = p.id_pedido
  JOIN productos pr ON pr.id_producto = d.id_producto;

-- Totales de cada compra
CREATE OR REPLACE VIEW vista_compras_resumen AS
SELECT c.id_compra,
       c.num_factura_proveedor,
       c.id_proveedor,
       c.id_categoria_producto,
       c.id_usuario,
       e.nombre_estado,
       c.fecha_compra,
       ROUND(COALESCE(SUM(d.cantidad * d.precio_unitario), 0)::numeric, 2) AS subtotal_bruto,
       ROUND(COALESCE(SUM(d.cantidad * d.precio_unitario * d.porcentaje_descuento / 100), 0)::numeric, 2) AS descuento_total,
       ROUND(COALESCE(SUM(d.cantidad * d.precio_unitario * (1 - d.porcentaje_descuento / 100)), 0)::numeric, 2) AS subtotal,
       ROUND(COALESCE(SUM(d.cantidad * d.precio_unitario * (1 - d.porcentaje_descuento / 100) * d.porcentaje_iva / 100), 0)::numeric, 2) AS iva_total,
       ROUND(COALESCE(SUM(d.cantidad * d.precio_unitario * (1 - d.porcentaje_descuento / 100) * (1 + d.porcentaje_iva / 100)), 0)::numeric, 2) AS total
  FROM compras c
  JOIN estados e ON e.id_estado = c.id_estado
  LEFT JOIN detalle_compras d ON d.id_compra = c.id_compra
 GROUP BY c.id_compra, c.num_factura_proveedor, c.id_proveedor, c.id_categoria_producto,
          c.id_usuario, e.nombre_estado, c.fecha_compra;
