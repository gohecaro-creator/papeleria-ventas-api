const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { newDb, DataType } = require('pg-mem');
const { initDatabase } = require('../src/db/init');
const { createApp } = require('../src/app');

async function createTestContext() {
  const mem = newDb({ autoCreateForeignKeyIndices: true });
  mem.public.registerFunction({
    name: 'round',
    args: [DataType.float, DataType.integer],
    returns: DataType.float,
    implementation: (val, decimals) => {
      if (val === null || val === undefined) return null;
      const factor = 10 ** (decimals || 0);
      return Math.round(Number(val) * factor) / factor;
    },
  });
  const pgAdapter = mem.adapters.createPg();
  const pool = new pgAdapter.Pool();
  await initDatabase(pool);
  const app = createApp(pool);
  return { app, pool };
}

describe('API Ventas - Autenticación y CRUD completo', () => {
  let app;
  let token;

  before(async () => {
    const ctx = await createTestContext();
    app = ctx.app;
  });

  it('GET /api/health responde 200 y estado ok', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('rechaza acceso a /api/ventas sin token', async () => {
    const res = await request(app).get('/api/ventas');
    assert.equal(res.status, 401);
  });

  it('permite iniciar sesión con credenciales válidas y rechaza inválidas', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'admin@papeleria.com', password: 'incorrecta' });
    assert.equal(bad.status, 401);

    const ok = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'admin@papeleria.com', password: 'Admin123*' });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.equal(ok.body.usuario.correo, 'admin@papeleria.com');
    token = ok.body.token;
  });

  it('consulta KPIs y las 5 ventas iniciales del mockup', async () => {
    const res = await request(app)
      .get('/api/ventas')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.kpis.numero_ventas, 5);
    assert.equal(res.body.kpis.total_recaudado, 408170);
    assert.equal(res.body.kpis.ticket_promedio, 81634);
    assert.equal(res.body.ventas.length, 5);
    assert.equal(res.body.ventas[0].codigo, 'VT0001');
  });

  it('la vista SQL vista_ventas devuelve las líneas de productos y servicios completados', async () => {
    const res = await request(app)
      .get('/api/ventas/VT0001')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.venta.items.length, 2);
  });

  it('filtra ventas por búsqueda de cliente/ID y por método de pago', async () => {
    const byName = await request(app)
      .get('/api/ventas?search=Laura')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(byName.status, 200);
    assert.equal(byName.body.ventas.length, 1);
    assert.equal(byName.body.ventas[0].cliente_nombre, 'Laura Martinez');

    const byCode = await request(app)
      .get('/api/ventas?search=VT0004')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(byCode.status, 200);
    assert.equal(byCode.body.ventas.length, 1);
    assert.equal(byCode.body.ventas[0].cliente_nombre, 'Valentina Cruz');

    const byMetodo = await request(app)
      .get('/api/ventas?metodo=Efectivo')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(byMetodo.status, 200);
    assert.equal(byMetodo.body.ventas.length, 2);
  });

  it('inserta, consulta detalle, modifica y elimina una venta', async () => {
    const catalogosRes = await request(app)
      .get('/api/catalogos')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(catalogosRes.status, 200);
    const clienteId = catalogosRes.body.clientes[0].id_cliente;
    const producto = catalogosRes.body.productos[0];
    const servicio = catalogosRes.body.servicios[0];

    // Insertar
    const created = await request(app)
      .post('/api/ventas')
      .set('Authorization', `Bearer ${token}`)
      .send({
        id_cliente: clienteId,
        descuento: 1000,
        porcentaje_iva: 19,
        metodo_pago: 'Tarjeta',
        items: [
          { tipo: 'Producto', id_item: producto.id_producto, cantidad: 2, precio_unitario: 15000 },
          { tipo: 'Servicio', id_item: servicio.id_servicio, cantidad: 2, precio_unitario: 2500 },
        ],
      });
    assert.equal(created.status, 201);
    const createdId = created.body.venta.id_pedido;
    assert.equal(created.body.venta.total, 34000);
    assert.equal(created.body.venta.metodo_pago, 'Tarjeta');
    assert.equal(created.body.venta.items.length, 2);

    // Consultar detalle
    const detail = await request(app)
      .get(`/api/ventas/${created.body.venta.codigo}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.venta.total, 34000);

    // Modificar
    const updated = await request(app)
      .put(`/api/ventas/${createdId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        descuento: 2000,
        metodo_pago: 'Transferencia',
      });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.venta.total, 33000);
    assert.equal(updated.body.venta.metodo_pago, 'Transferencia');

    // Anular (modo=anular)
    const annulled = await request(app)
      .delete(`/api/ventas/${createdId}?modo=anular`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(annulled.status, 200);
    assert.equal(annulled.body.venta.estado, 'Anulado');

    // Eliminar definitivo
    const deleted = await request(app)
      .delete(`/api/ventas/${createdId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(deleted.status, 200);

    const afterDelete = await request(app)
      .get(`/api/ventas/${createdId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(afterDelete.status, 404);
  });

  it('exporta ventas en formato CSV', async () => {
    const csvRes = await request(app)
      .get('/api/ventas/export')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['content-type'], /text\/csv/);
    assert.match(csvRes.text, /VT0001/);
    assert.match(csvRes.text, /Maria Garcia/);
  });

  it('cierra sesión (logout) e invalida el token actual', async () => {
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(logoutRes.status, 200);

    const afterLogout = await request(app)
      .get('/api/ventas')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(afterLogout.status, 401);
  });
});
