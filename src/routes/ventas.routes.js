const express = require('express');

function formatCodigoVenta(idPedido) {
  return `VT${String(idPedido).padStart(4, '0')}`;
}

function parseVentaId(rawId) {
  const cleaned = String(rawId || '').trim().toUpperCase();
  if (/^VT\d+$/.test(cleaned)) {
    return Number.parseInt(cleaned.slice(2), 10);
  }
  if (/^\d+$/.test(cleaned)) {
    return Number.parseInt(cleaned, 10);
  }
  return null;
}

function normalizeVentaRow(row) {
  return {
    id_pedido: Number(row.id_pedido),
    codigo: formatCodigoVenta(row.id_pedido),
    fecha_pedido: row.fecha_pedido,
    id_cliente: Number(row.id_cliente),
    cliente_nombre: row.cliente_nombre,
    cliente_documento: row.cliente_documento || '',
    id_usuario: Number(row.id_usuario),
    vendedor_nombre: row.vendedor_nombre || '',
    estado: row.nombre_estado,
    articulos_count: Number(row.articulos_count || 0),
    subtotal: Number(row.subtotal || 0),
    descuento: Number(row.descuento || 0),
    total: Number(row.total || 0),
    iva_incluido: Number(row.iva_incluido || 0),
    abonado: Number(row.abonado || 0),
    saldo: Number(row.saldo || 0),
    metodo_pago: row.metodo_pago || 'Efectivo',
  };
}

async function fetchVentaDetail(db, idPedido) {
  const { rows } = await db.query(
    `SELECT v.id_pedido,
            v.fecha_pedido,
            v.id_cliente,
            c.nombre AS cliente_nombre,
            c.documento AS cliente_documento,
            v.id_usuario,
            u.nombre AS vendedor_nombre,
            v.nombre_estado,
            v.subtotal,
            v.descuento,
            v.total,
            v.iva_incluido,
            v.abonado,
            v.saldo,
            COALESCE(pg.metodo_pago, 'Efectivo') AS metodo_pago,
            COALESCE(dp.cnt, 0) + COALESCE(ds.cnt, 0) AS articulos_count
       FROM vista_pedidos_resumen v
       JOIN clientes c ON c.id_cliente = v.id_cliente
       JOIN usuarios u ON u.id_usuario = v.id_usuario
       LEFT JOIN (
         SELECT id_pedido, MAX(metodo_pago) AS metodo_pago
           FROM pagos_pedido
          GROUP BY id_pedido
       ) pg ON pg.id_pedido = v.id_pedido
       LEFT JOIN (
         SELECT id_pedido, COUNT(*)::int AS cnt
           FROM detalle_pedido_productos
          GROUP BY id_pedido
       ) dp ON dp.id_pedido = v.id_pedido
       LEFT JOIN (
         SELECT id_pedido, COUNT(*)::int AS cnt
           FROM detalle_pedido_servicios
          GROUP BY id_pedido
       ) ds ON ds.id_pedido = v.id_pedido
      WHERE v.id_pedido = $1
      LIMIT 1`,
    [idPedido]
  );

  if (rows.length === 0) {
    return null;
  }

  const [prodRows, servRows, pagoRows] = await Promise.all([
    db.query(
      `SELECT d.id_detalle_producto AS id_detalle,
              'Producto' AS tipo,
              d.id_producto AS id_item,
              p.nombre_producto AS nombre_item,
              d.cantidad,
              d.precio_unitario,
              (d.cantidad * d.precio_unitario) AS subtotal_linea
         FROM detalle_pedido_productos d
         JOIN productos p ON p.id_producto = d.id_producto
        WHERE d.id_pedido = $1
        ORDER BY d.id_detalle_producto ASC`,
      [idPedido]
    ),
    db.query(
      `SELECT d.id_detalle_servicio AS id_detalle,
              'Servicio' AS tipo,
              d.id_servicio AS id_item,
              s.nombre_servicio AS nombre_item,
              d.cantidad,
              d.precio_unitario,
              (d.cantidad * d.precio_unitario) AS subtotal_linea
         FROM detalle_pedido_servicios d
         JOIN servicios s ON s.id_servicio = d.id_servicio
        WHERE d.id_pedido = $1
        ORDER BY d.id_detalle_servicio ASC`,
      [idPedido]
    ),
    db.query(
      `SELECT id_pago, fecha_pago, metodo_pago, monto
         FROM pagos_pedido
        WHERE id_pedido = $1
        ORDER BY id_pago ASC`,
      [idPedido]
    ),
  ]);

  const venta = normalizeVentaRow(rows[0]);
  return {
    ...venta,
    items: [...prodRows.rows, ...servRows.rows].map((item) => ({
      ...item,
      id_detalle: Number(item.id_detalle),
      id_item: Number(item.id_item),
      cantidad: Number(item.cantidad),
      precio_unitario: Number(item.precio_unitario),
      subtotal_linea: Number(item.subtotal_linea),
    })),
    pagos: pagoRows.rows.map((p) => ({
      ...p,
      id_pago: Number(p.id_pago),
      monto: Number(p.monto),
    })),
  };
}

function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return 'Debes incluir al menos un producto o servicio en la venta.';
  }
  for (const item of items) {
    const tipo = String(item?.tipo || '');
    const idItem = Number(item?.id_item);
    const cantidad = Number(item?.cantidad);
    const precio = Number(item?.precio_unitario);
    if (tipo !== 'Producto' && tipo !== 'Servicio') {
      return 'Cada ítem debe tener tipo "Producto" o "Servicio".';
    }
    if (!Number.isInteger(idItem) || idItem <= 0) {
      return 'Cada ítem debe tener un id_item válido.';
    }
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      return 'La cantidad de cada ítem debe ser mayor a 0.';
    }
    if (!Number.isFinite(precio) || precio < 0) {
      return 'El precio_unitario de cada ítem debe ser mayor o igual a 0.';
    }
  }
  return null;
}

function buildFilterQuery(query) {
  const conditions = [];
  const params = [];

  const search = String(query.search || '').trim();
  if (search) {
    const parsedId = parseVentaId(search);
    if (parsedId !== null) {
      params.push(`%${search.toLowerCase()}%`, parsedId);
      conditions.push(
        `(LOWER(c.nombre) LIKE $${params.length - 1} OR v.id_pedido = $${params.length})`
      );
    } else {
      params.push(`%${search.toLowerCase()}%`);
      conditions.push(`LOWER(c.nombre) LIKE $${params.length}`);
    }
  }

  const metodo = String(query.metodo || '').trim();
  if (metodo && metodo.toLowerCase() !== 'todos' && metodo.toLowerCase() !== 'todos los métodos') {
    params.push(metodo);
    conditions.push(`COALESCE(pg.metodo_pago, 'Efectivo') = $${params.length}`);
  }

  const estado = String(query.estado || '').trim();
  if (estado && estado.toLowerCase() !== 'todos') {
    params.push(estado);
    conditions.push(`v.nombre_estado = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

function createVentasRouter(db) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
      const offset = (page - 1) * limit;

      const { whereClause, params } = buildFilterQuery(req.query);

      const baseFrom = `
        FROM vista_pedidos_resumen v
        JOIN clientes c ON c.id_cliente = v.id_cliente
        JOIN usuarios u ON u.id_usuario = v.id_usuario
        LEFT JOIN (
          SELECT id_pedido, MAX(metodo_pago) AS metodo_pago
            FROM pagos_pedido
           GROUP BY id_pedido
        ) pg ON pg.id_pedido = v.id_pedido
        LEFT JOIN (
          SELECT id_pedido, COUNT(*)::int AS cnt
            FROM detalle_pedido_productos
           GROUP BY id_pedido
        ) dp ON dp.id_pedido = v.id_pedido
        LEFT JOIN (
          SELECT id_pedido, COUNT(*)::int AS cnt
            FROM detalle_pedido_servicios
           GROUP BY id_pedido
        ) ds ON ds.id_pedido = v.id_pedido
      `;

      const [listResult, countResult, kpiResult] = await Promise.all([
        db.query(
          `SELECT v.id_pedido,
                  v.fecha_pedido,
                  v.id_cliente,
                  c.nombre AS cliente_nombre,
                  c.documento AS cliente_documento,
                  v.id_usuario,
                  u.nombre AS vendedor_nombre,
                  v.nombre_estado,
                  v.subtotal,
                  v.descuento,
                  v.total,
                  v.iva_incluido,
                  v.abonado,
                  v.saldo,
                  COALESCE(pg.metodo_pago, 'Efectivo') AS metodo_pago,
                  COALESCE(dp.cnt, 0) + COALESCE(ds.cnt, 0) AS articulos_count
             ${baseFrom}
             ${whereClause}
            ORDER BY v.fecha_pedido DESC, v.id_pedido DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, limit, offset]
        ),
        db.query(
          `SELECT COUNT(*)::int AS total ${baseFrom} ${whereClause}`,
          params
        ),
        db.query(
          `SELECT COUNT(*)::int AS numero_ventas,
                  COALESCE(SUM(total), 0) AS total_recaudado
             FROM vista_pedidos_resumen
            WHERE nombre_estado = 'Completado'`
        ),
      ]);

      const totalRows = Number(countResult.rows[0]?.total || 0);
      const numeroVentas = Number(kpiResult.rows[0]?.numero_ventas || 0);
      const totalRecaudado = Number(kpiResult.rows[0]?.total_recaudado || 0);
      const ticketPromedio =
        numeroVentas > 0 ? Math.round((totalRecaudado / numeroVentas) * 100) / 100 : 0;

      return res.json({
        kpis: {
          total_recaudado: totalRecaudado,
          numero_ventas: numeroVentas,
          ticket_promedio: ticketPromedio,
        },
        pagination: {
          page,
          limit,
          total: totalRows,
          total_pages: Math.max(1, Math.ceil(totalRows / limit)),
        },
        ventas: listResult.rows.map(normalizeVentaRow),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/export', async (req, res, next) => {
    try {
      const { whereClause, params } = buildFilterQuery(req.query);
      const { rows } = await db.query(
        `SELECT v.id_pedido,
                v.fecha_pedido,
                v.id_cliente,
                c.nombre AS cliente_nombre,
                c.documento AS cliente_documento,
                v.id_usuario,
                u.nombre AS vendedor_nombre,
                v.nombre_estado,
                v.subtotal,
                v.descuento,
                v.total,
                v.iva_incluido,
                v.abonado,
                v.saldo,
                COALESCE(pg.metodo_pago, 'Efectivo') AS metodo_pago,
                COALESCE(dp.cnt, 0) + COALESCE(ds.cnt, 0) AS articulos_count
           FROM vista_pedidos_resumen v
           JOIN clientes c ON c.id_cliente = v.id_cliente
           JOIN usuarios u ON u.id_usuario = v.id_usuario
           LEFT JOIN (
             SELECT id_pedido, MAX(metodo_pago) AS metodo_pago
               FROM pagos_pedido
              GROUP BY id_pedido
           ) pg ON pg.id_pedido = v.id_pedido
           LEFT JOIN (
             SELECT id_pedido, COUNT(*)::int AS cnt
               FROM detalle_pedido_productos
              GROUP BY id_pedido
           ) dp ON dp.id_pedido = v.id_pedido
           LEFT JOIN (
             SELECT id_pedido, COUNT(*)::int AS cnt
               FROM detalle_pedido_servicios
              GROUP BY id_pedido
           ) ds ON ds.id_pedido = v.id_pedido
           ${whereClause}
          ORDER BY v.fecha_pedido DESC, v.id_pedido DESC`,
        params
      );

      const header = 'ID,Cliente,Fecha,Articulos,Subtotal,Descuento,IVA Incluido,Total,Metodo,Estado';
      const lines = rows.map((r) => {
        const v = normalizeVentaRow(r);
        const safeClient = `"${String(v.cliente_nombre).replace(/"/g, '""')}"`;
        return [
          v.codigo,
          safeClient,
          new Date(v.fecha_pedido).toISOString(),
          v.articulos_count,
          v.subtotal,
          v.descuento,
          v.iva_incluido,
          v.total,
          v.metodo_pago,
          v.estado,
        ].join(',');
      });

      const csv = `\uFEFF${[header, ...lines].join('\n')}`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="historial_ventas.csv"');
      return res.send(csv);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const idPedido = parseVentaId(req.params.id);
      if (!idPedido) {
        return res.status(400).json({ error: 'ID de venta inválido.' });
      }

      const venta = await fetchVentaDetail(db, idPedido);
      if (!venta) {
        return res.status(404).json({ error: 'Venta no encontrada.' });
      }

      return res.json({ venta });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    const idCliente = Number(req.body?.id_cliente);
    const descuento = Number(req.body?.descuento ?? 0);
    const porcentajeIva = Number(req.body?.porcentaje_iva ?? 19);
    const metodoPago = String(req.body?.metodo_pago || 'Efectivo').trim();
    const items = req.body?.items;

    if (!Number.isInteger(idCliente) || idCliente <= 0) {
      return res.status(400).json({ error: 'Debes seleccionar un cliente válido.' });
    }
    if (!Number.isFinite(descuento) || descuento < 0) {
      return res.status(400).json({ error: 'El descuento no puede ser negativo.' });
    }
    if (!Number.isFinite(porcentajeIva) || porcentajeIva < 0 || porcentajeIva > 100) {
      return res.status(400).json({ error: 'El porcentaje de IVA debe estar entre 0 y 100.' });
    }
    const itemsError = validateItems(items);
    if (itemsError) {
      return res.status(400).json({ error: itemsError });
    }

    const subtotal = items.reduce(
      (sum, item) => sum + Number(item.cantidad) * Number(item.precio_unitario),
      0
    );
    if (descuento > subtotal) {
      return res.status(400).json({
        error: 'El descuento no puede superar el subtotal de la venta.',
      });
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      let idEstado = Number(req.body?.id_estado);
      if (!Number.isInteger(idEstado) || idEstado <= 0) {
        const { rows: estRows } = await client.query(
          "SELECT id_estado FROM estados WHERE nombre_estado = 'Completado' LIMIT 1"
        );
        idEstado = estRows[0]?.id_estado;
      }

      const { rows: insertedPedido } = await client.query(
        `INSERT INTO pedidos (fecha_pedido, id_cliente, id_usuario, id_estado, descuento, porcentaje_iva)
         VALUES (CURRENT_TIMESTAMP, $1, $2, $3, $4, $5)
         RETURNING id_pedido`,
        [idCliente, req.user.id_usuario, idEstado, descuento, porcentajeIva]
      );
      const idPedido = insertedPedido[0].id_pedido;

      for (const item of items) {
        if (item.tipo === 'Producto') {
          await client.query(
            `INSERT INTO detalle_pedido_productos (id_pedido, id_producto, cantidad, precio_unitario)
             VALUES ($1, $2, $3, $4)`,
            [idPedido, item.id_item, item.cantidad, item.precio_unitario]
          );
        } else {
          await client.query(
            `INSERT INTO detalle_pedido_servicios (id_pedido, id_servicio, cantidad, precio_unitario)
             VALUES ($1, $2, $3, $4)`,
            [idPedido, item.id_item, item.cantidad, item.precio_unitario]
          );
        }
      }

      const totalFinal = Math.max(0, subtotal - descuento);
      const montoPago =
        req.body?.monto_pagado !== undefined ? Number(req.body.monto_pagado) : totalFinal;

      await client.query(
        `INSERT INTO pagos_pedido (id_pedido, fecha_pago, metodo_pago, monto)
         VALUES ($1, CURRENT_TIMESTAMP, $2, $3)`,
        [idPedido, metodoPago, montoPago]
      );

      await client.query('COMMIT');
      const venta = await fetchVentaDetail(db, idPedido);
      return res.status(201).json({
        mensaje: 'Venta registrada correctamente',
        venta,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23503') {
        return res.status(400).json({
          error: 'Cliente, producto, servicio o estado referenciado no existe.',
        });
      }
      return next(err);
    } finally {
      client.release();
    }
  });

  router.put('/:id', async (req, res, next) => {
    const idPedido = parseVentaId(req.params.id);
    if (!idPedido) {
      return res.status(400).json({ error: 'ID de venta inválido.' });
    }

    const hasItems = req.body?.items !== undefined;
    if (hasItems) {
      const itemsError = validateItems(req.body.items);
      if (itemsError) {
        return res.status(400).json({ error: itemsError });
      }
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const { rows: existingRows } = await client.query(
        'SELECT * FROM pedidos WHERE id_pedido = $1 LIMIT 1',
        [idPedido]
      );
      if (existingRows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Venta no encontrada.' });
      }

      const current = existingRows[0];
      const nextCliente =
        req.body?.id_cliente !== undefined ? Number(req.body.id_cliente) : current.id_cliente;
      const nextDescuento =
        req.body?.descuento !== undefined ? Number(req.body.descuento) : Number(current.descuento);
      const nextIva =
        req.body?.porcentaje_iva !== undefined
          ? Number(req.body.porcentaje_iva)
          : Number(current.porcentaje_iva);

      let nextEstado = current.id_estado;
      if (req.body?.id_estado !== undefined) {
        nextEstado = Number(req.body.id_estado);
      } else if (req.body?.estado) {
        const { rows: estRows } = await client.query(
          'SELECT id_estado FROM estados WHERE LOWER(nombre_estado) = LOWER($1) LIMIT 1',
          [String(req.body.estado)]
        );
        if (estRows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Estado inválido.' });
        }
        nextEstado = estRows[0].id_estado;
      }

      if (nextDescuento < 0 || !Number.isFinite(nextDescuento)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'El descuento no puede ser negativo.' });
      }

      await client.query(
        `UPDATE pedidos
            SET id_cliente = $1,
                id_estado = $2,
                descuento = $3,
                porcentaje_iva = $4
          WHERE id_pedido = $5`,
        [nextCliente, nextEstado, nextDescuento, nextIva, idPedido]
      );

      if (hasItems) {
        await client.query('DELETE FROM detalle_pedido_productos WHERE id_pedido = $1', [idPedido]);
        await client.query('DELETE FROM detalle_pedido_servicios WHERE id_pedido = $1', [idPedido]);

        for (const item of req.body.items) {
          if (item.tipo === 'Producto') {
            await client.query(
              `INSERT INTO detalle_pedido_productos (id_pedido, id_producto, cantidad, precio_unitario)
               VALUES ($1, $2, $3, $4)`,
              [idPedido, item.id_item, item.cantidad, item.precio_unitario]
            );
          } else {
            await client.query(
              `INSERT INTO detalle_pedido_servicios (id_pedido, id_servicio, cantidad, precio_unitario)
               VALUES ($1, $2, $3, $4)`,
              [idPedido, item.id_item, item.cantidad, item.precio_unitario]
            );
          }
        }
      }

      const { rows: resumenRows } = await client.query(
        'SELECT total FROM vista_pedidos_resumen WHERE id_pedido = $1',
        [idPedido]
      );
      const nuevoTotal = Math.max(0, Number(resumenRows[0]?.total || 0));

      if (req.body?.metodo_pago !== undefined || hasItems || req.body?.descuento !== undefined) {
        const { rows: pagos } = await client.query(
          'SELECT id_pago, metodo_pago FROM pagos_pedido WHERE id_pedido = $1 ORDER BY id_pago ASC LIMIT 1',
          [idPedido]
        );
        const metodoPago = req.body?.metodo_pago
          ? String(req.body.metodo_pago).trim()
          : pagos[0]?.metodo_pago || 'Efectivo';

        if (pagos.length > 0) {
          await client.query(
            'UPDATE pagos_pedido SET metodo_pago = $1, monto = $2 WHERE id_pago = $3',
            [metodoPago, nuevoTotal, pagos[0].id_pago]
          );
        } else {
          await client.query(
            `INSERT INTO pagos_pedido (id_pedido, fecha_pago, metodo_pago, monto)
             VALUES ($1, CURRENT_TIMESTAMP, $2, $3)`,
            [idPedido, metodoPago, nuevoTotal]
          );
        }
      }

      await client.query('COMMIT');
      const venta = await fetchVentaDetail(db, idPedido);
      return res.json({
        mensaje: 'Venta actualizada correctamente',
        venta,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23503') {
        return res.status(400).json({
          error: 'Cliente, producto, servicio o estado referenciado no existe.',
        });
      }
      return next(err);
    } finally {
      client.release();
    }
  });

  router.delete('/:id', async (req, res, next) => {
    const idPedido = parseVentaId(req.params.id);
    if (!idPedido) {
      return res.status(400).json({ error: 'ID de venta inválido.' });
    }

    const modo = String(req.query.modo || 'eliminar').toLowerCase();
    const client = await db.connect();

    try {
      await client.query('BEGIN');

      const { rows: existing } = await client.query(
        'SELECT id_pedido FROM pedidos WHERE id_pedido = $1',
        [idPedido]
      );
      if (existing.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Venta no encontrada.' });
      }

      if (modo === 'anular') {
        const { rows: anuladoRows } = await client.query(
          "SELECT id_estado FROM estados WHERE nombre_estado = 'Anulado' LIMIT 1"
        );
        if (anuladoRows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(500).json({ error: 'No existe el estado Anulado.' });
        }
        await client.query('UPDATE pedidos SET id_estado = $1 WHERE id_pedido = $2', [
          anuladoRows[0].id_estado,
          idPedido,
        ]);
        await client.query('COMMIT');
        const venta = await fetchVentaDetail(db, idPedido);
        return res.json({
          mensaje: `Venta ${formatCodigoVenta(idPedido)} anulada correctamente`,
          venta,
        });
      }

      await client.query('DELETE FROM pagos_pedido WHERE id_pedido = $1', [idPedido]);
      await client.query('DELETE FROM detalle_pedido_productos WHERE id_pedido = $1', [idPedido]);
      await client.query('DELETE FROM detalle_pedido_servicios WHERE id_pedido = $1', [idPedido]);
      await client.query('DELETE FROM pedidos WHERE id_pedido = $1', [idPedido]);

      await client.query('COMMIT');
      return res.json({
        mensaje: `Venta ${formatCodigoVenta(idPedido)} eliminada correctamente`,
        id_pedido: idPedido,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      return next(err);
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = { createVentasRouter, formatCodigoVenta, parseVentaId };
