const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

async function initDatabase(db) {
  const schemaPath = path.join(__dirname, '..', '..', 'sql', 'schema.sql');
  const seedPath = path.join(__dirname, '..', '..', 'sql', 'seed.sql');

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.query(schemaSql);

  const { rows: estadoCountRows } = await db.query(
    'SELECT COUNT(*)::int AS total FROM estados'
  );
  if (Number(estadoCountRows[0].total) === 0) {
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    await db.query(seedSql);
  }

  const { rows: userCountRows } = await db.query(
    'SELECT COUNT(*)::int AS total FROM usuarios'
  );
  if (Number(userCountRows[0].total) === 0) {
    const { rows: roles } = await db.query(
      'SELECT id_rol, nombre_rol FROM roles ORDER BY id_rol ASC'
    );
    const adminRoleId =
      roles.find((r) => r.nombre_rol === 'Administrador')?.id_rol || roles[0].id_rol;
    const sellerRoleId =
      roles.find((r) => r.nombre_rol === 'Vendedor')?.id_rol || adminRoleId;

    const adminHash = await bcrypt.hash('Admin123*', 10);
    const sellerHash = await bcrypt.hash('Ventas123*', 10);

    await db.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, id_rol, activo)
       VALUES ($1, $2, $3, $4, TRUE), ($5, $6, $7, $8, TRUE)`,
      [
        'Administrador Papelería',
        'admin@papeleria.com',
        adminHash,
        adminRoleId,
        'Vendedor Principal',
        'vendedor@papeleria.com',
        sellerHash,
        sellerRoleId,
      ]
    );
  }

  const { rows: pedidoCountRows } = await db.query(
    'SELECT COUNT(*)::int AS total FROM pedidos'
  );
  if (Number(pedidoCountRows[0].total) === 0) {
    await seedSampleSales(db);
  }
}

async function seedSampleSales(db) {
  const { rows: clientes } = await db.query(
    'SELECT id_cliente, nombre FROM clientes ORDER BY id_cliente ASC'
  );
  const { rows: usuarios } = await db.query(
    'SELECT id_usuario FROM usuarios ORDER BY id_usuario ASC LIMIT 1'
  );
  const { rows: estados } = await db.query(
    "SELECT id_estado FROM estados WHERE nombre_estado = 'Completado' LIMIT 1"
  );
  const { rows: productos } = await db.query(
    'SELECT id_producto FROM productos ORDER BY id_producto ASC'
  );
  const { rows: servicios } = await db.query(
    'SELECT id_servicio FROM servicios ORDER BY id_servicio ASC'
  );

  if (!clientes.length || !usuarios.length || !estados.length || !productos.length || !servicios.length) {
    return;
  }

  const userId = usuarios[0].id_usuario;
  const completedId = estados[0].id_estado;
  const clienteByName = (name) =>
    clientes.find((c) => c.nombre === name)?.id_cliente || clientes[0].id_cliente;

  const sampleSales = [
    {
      fecha: '2026-03-10 14:32:00',
      cliente: 'Maria Garcia',
      metodo: 'Efectivo',
      total: 52370,
      productos: [{ id: productos[0].id_producto, cantidad: 2, precio: 16185 }],
      servicios: [{ id: servicios[0].id_servicio, cantidad: 8, precio: 2500 }],
    },
    {
      fecha: '2026-03-10 14:19:00',
      cliente: 'Ana Rodriguez',
      metodo: 'Transferencia',
      total: 41650,
      productos: [
        { id: productos[1].id_producto, cantidad: 1, precio: 20825 },
        { id: productos[4].id_producto, cantidad: 1, precio: 20825 },
      ],
      servicios: [],
    },
    {
      fecha: '2026-03-10 12:50:00',
      cliente: 'Laura Martinez',
      metodo: 'Transferencia',
      total: 105000,
      productos: [{ id: productos[2].id_producto, cantidad: 2, precio: 45000 }],
      servicios: [{ id: servicios[1].id_servicio, cantidad: 2, precio: 7500 }],
    },
    {
      fecha: '2026-03-09 11:20:00',
      cliente: 'Valentina Cruz',
      metodo: 'Efectivo',
      total: 113850,
      productos: [
        { id: productos[3].id_producto, cantidad: 2, precio: 38450 },
        { id: productos[5].id_producto, cantidad: 1, precio: 36950 },
      ],
      servicios: [],
    },
    {
      fecha: '2026-03-09 10:45:00',
      cliente: 'Maria Garcia',
      metodo: 'Transferencia',
      total: 95300,
      productos: [
        { id: productos[5].id_producto, cantidad: 1, precio: 62650 },
        { id: productos[0].id_producto, cantidad: 2, precio: 16325 },
      ],
      servicios: [],
    },
  ];

  for (const sale of sampleSales) {
    const { rows } = await db.query(
      `INSERT INTO pedidos (fecha_pedido, id_cliente, id_usuario, id_estado, descuento, porcentaje_iva)
       VALUES ($1, $2, $3, $4, 0, 19)
       RETURNING id_pedido`,
      [sale.fecha, clienteByName(sale.cliente), userId, completedId]
    );
    const pedidoId = rows[0].id_pedido;

    for (const p of sale.productos) {
      await db.query(
        `INSERT INTO detalle_pedido_productos (id_pedido, id_producto, cantidad, precio_unitario)
         VALUES ($1, $2, $3, $4)`,
        [pedidoId, p.id, p.cantidad, p.precio]
      );
    }

    for (const s of sale.servicios) {
      await db.query(
        `INSERT INTO detalle_pedido_servicios (id_pedido, id_servicio, cantidad, precio_unitario)
         VALUES ($1, $2, $3, $4)`,
        [pedidoId, s.id, s.cantidad, s.precio]
      );
    }

    await db.query(
      `INSERT INTO pagos_pedido (id_pedido, fecha_pago, metodo_pago, monto)
       VALUES ($1, $2, $3, $4)`,
      [pedidoId, sale.fecha, sale.metodo, sale.total]
    );
  }
}

module.exports = { initDatabase };
