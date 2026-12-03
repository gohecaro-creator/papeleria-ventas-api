const express = require('express');

function createCatalogosRouter(db) {
  const router = express.Router();

  router.get('/', async (_req, res, next) => {
    try {
      const [clientes, productos, servicios, estados] = await Promise.all([
        db.query('SELECT id_cliente, nombre, documento, telefono, correo FROM clientes ORDER BY nombre ASC'),
        db.query('SELECT id_producto, nombre_producto, precio, stock FROM productos ORDER BY nombre_producto ASC'),
        db.query('SELECT id_servicio, nombre_servicio, precio FROM servicios ORDER BY nombre_servicio ASC'),
        db.query('SELECT id_estado, nombre_estado FROM estados ORDER BY id_estado ASC'),
      ]);

      return res.json({
        clientes: clientes.rows,
        productos: productos.rows.map((p) => ({ ...p, precio: Number(p.precio) })),
        servicios: servicios.rows.map((s) => ({ ...s, precio: Number(s.precio) })),
        estados: estados.rows,
        metodos_pago: ['Efectivo', 'Transferencia', 'Tarjeta'],
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createCatalogosRouter };
