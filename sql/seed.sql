-- Datos iniciales de ejemplo (Papelería - Historial de Ventas)

INSERT INTO estados (nombre_estado) VALUES
  ('Pendiente'),
  ('Completado'),
  ('Anulado')
ON CONFLICT (nombre_estado) DO NOTHING;

INSERT INTO roles (nombre_rol) VALUES
  ('Administrador'),
  ('Vendedor')
ON CONFLICT (nombre_rol) DO NOTHING;

INSERT INTO clientes (nombre, documento, telefono, correo) VALUES
  ('Maria Garcia', '1020304001', '3001112233', 'maria.garcia@correo.com'),
  ('Ana Rodriguez', '1020304002', '3002223344', 'ana.rodriguez@correo.com'),
  ('Laura Martinez', '1020304003', '3003334455', 'laura.martinez@correo.com'),
  ('Valentina Cruz', '1020304004', '3004445566', 'valentina.cruz@correo.com')
ON CONFLICT (documento) DO NOTHING;

INSERT INTO categorias_producto (nombre_categoria) VALUES
  ('Cuadernos y Papel'),
  ('Escritura y Arte'),
  ('Oficina')
ON CONFLICT (nombre_categoria) DO NOTHING;

INSERT INTO productos (nombre_producto, precio, stock, id_categoria_producto) VALUES
  ('Cuaderno Argollado Norma 100H', 16185.00, 50, 1),
  ('Resma Papel Carta Reprograf', 20825.00, 40, 1),
  ('Caja Marcadores Sharpie x12', 45000.00, 25, 2),
  ('Kit Geometría y Colores Faber', 38450.00, 30, 2),
  ('Carpeta Archivadora A-Z', 14200.00, 60, 3),
  ('Calculadora Científica Casio', 62650.00, 15, 3);

INSERT INTO servicios (nombre_servicio, precio) VALUES
  ('Impresión Láser a Color', 2500.00),
  ('Anillado y Pasta Transparente', 8000.00),
  ('Plastificado Tamaño Carta', 4500.00),
  ('Fotocopia Doble Cara', 400.00);
