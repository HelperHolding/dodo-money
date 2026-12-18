import test from "node:test";
import assert from "node:assert/strict";
import {desdeRappi,desdeUber,filtrarPedidos,hace,productosAgregador,resumenAgregador,semanasAgregador,ultimaLectura,type PedidoAgregador} from "./agregador.ts";
import type {RappiGuardada} from "./rappi.ts";
import type {UberGuardada} from "./uber.ts";

const rappi=(o:Partial<RappiGuardada>={}):RappiGuardada=>({rappi_id:"1001",tienda_id:"MX111",fecha:"2026-12-17",hora:"20:15:00",estado:"Finalizado",pago:"Tarjeta",bruto:300,
  descuento_restaurante:50,subtotal_restaurante:250,descuento_rappi:20,facturar:230,sucursal_id:"s1",sumar:true,archivo:"portal-rappi-2026-12-17_2026-12-17.json",registrado_en:"2026-12-17T20:30:00Z",
  rappi_lineas:[{rappi_id:"1001",linea:1,nombre:"Pizza Pepperoni",opciones:"Grande · Orilla rellena",cantidad:2,importe:300,producto_id:9}],...o});
const uber=(o:Partial<UberGuardada>={}):UberGuardada=>({uber_id:"17b0e44e-2bf0-451f-acf6-d72c482a61f4",pedido:"A61F4",fecha:"2026-12-17",hora:"21:33",estado:"Finalizado",subtotal:149,
  promo_restaurante:20,comision:24.19,cargo_oferta:9.99,ajuste_marketing:10,retencion_iva:8.42,retencion_isr:3.05,otros:0,neto:93.35,conceptos:{},tienda_id:"t",sucursal_id:"s1",sumar:true,
  archivo:"portal-uber-2026-12-17_2026-12-17.json",registrado_en:"2026-12-17T21:45:00Z",
  uber_lineas:[{uber_id:"17b0e44e-2bf0-451f-acf6-d72c482a61f4",linea:1,nombre:"pepperoni ",opciones:"Tradicional Pepperoni 35 cm",cantidad:1,importe:149,producto_id:1}],...o});

test("Agregador: Rappi suma el subtotal restaurante y separa la tienda Turbo",()=>{
  const p=desdeRappi(rappi()),t=desdeRappi(rappi({rappi_id:"1002",tienda_id:"MX1930494033"}));
  assert.equal(p.venta,250);assert.equal(p.bruto,300);assert.equal(p.tienda,"Normal");assert.equal(t.tienda,"Turbo");assert.equal(p.hora,"20:15");
  assert.deepEqual(p.importes.find(i=>i.total),{etiqueta:"Subtotal restaurante",valor:250,total:true});
  const d=desdeRappi(rappi({archivo:"dodo-is",registrado_en:""}));assert.equal(d.deDodo,true);assert.equal(d.tienda,null);
});

test("Agregador: Uber suma el subtotal y muestra el neto al depósito",()=>{
  const p=desdeUber(uber());
  assert.equal(p.venta,149);assert.equal(p.folio,"A61F4");assert.equal(p.tienda,null);
  assert.equal(p.importes.find(i=>i.etiqueta==="Comisiones netas")?.valor,24.18);
  assert.equal(p.importes.at(-1)?.valor,93.35);
});

test("Agregador: el resumen cuenta cancelados, reclamos y Dodo IS aparte y guarda el último pedido",()=>{
  const lista=[desdeRappi(rappi()),desdeRappi(rappi({rappi_id:"2",hora:"22:01:00"})),desdeRappi(rappi({rappi_id:"3",estado:"Cancelado"})),
    desdeRappi(rappi({rappi_id:"4",estado:"Con reclamo",subtotal_restaurante:99})),desdeRappi(rappi({rappi_id:"5",sumar:false}))];
  const r=resumenAgregador(lista);
  assert.equal(r.pedidos,2);assert.equal(r.venta,500);assert.equal(r.ticket,250);assert.equal(r.cancelados,1);assert.equal(r.reclamosVenta,99);assert.equal(r.enDodo,1);
  assert.deepEqual(r.ultimo,{fecha:"2026-12-17",hora:"22:01"});assert.deepEqual(r.horas.get(20),{total:250,ordenes:1});
});

test("Agregador: productos con opciones elegidas y unidades por tienda",()=>{
  const lista=[desdeRappi(rappi()),desdeRappi(rappi({rappi_id:"2",tienda_id:"MX1930494033",rappi_lineas:[{rappi_id:"2",linea:1,nombre:"Pizza  pepperoni",opciones:"Grande",cantidad:1,importe:150,producto_id:9}]})),
    desdeRappi(rappi({rappi_id:"3",estado:"Cancelado"}))];
  const [p]=productosAgregador(lista);
  assert.equal(p.unidades,3);assert.equal(p.venta,450);assert.equal(p.pedidos,2);assert.deepEqual(p.porTienda,{Normal:2,Turbo:1});
  assert.deepEqual(p.opciones,[{nombre:"Grande",veces:3},{nombre:"Orilla rellena",veces:2}]);
  assert.equal(productosAgregador([desdeUber(uber())])[0].nombre,"pepperoni");
});

test("Agregador: busca por folio, producto u opción sin acentos y filtra la tienda",()=>{
  const lista:PedidoAgregador[]=[desdeRappi(rappi()),desdeRappi(rappi({rappi_id:"77",tienda_id:"MX1930494033"}))];
  assert.equal(filtrarPedidos(lista,{q:"órilla"}).length,2);
  assert.equal(filtrarPedidos(lista,{q:"77"}).length,1);
  assert.equal(filtrarPedidos(lista,{tienda:"Turbo"})[0].id,"77");
  assert.equal(filtrarPedidos(lista,{q:"hawaiana"}).length,0);
});

test("Agregador: semanas completas desde la primera con pedidos y cambio contra la anterior",()=>{
  // Hoy jueves 17-dic-2026: la semana en curso (14–20) no entra.
  const s=semanasAgregador({venta:{"2026-12-01":100,"2026-12-06":50,"2026-12-08":300,"2026-12-17":999},ordenes:{"2026-12-01":1,"2026-12-06":1,"2026-12-08":2,"2026-12-17":5}},"2026-12-17",4);
  assert.deepEqual(s.map(x=>[x.desde,x.hasta,x.venta,x.pedidos]),[["2026-11-30","2026-12-06",150,2],["2026-12-07","2026-12-13",300,2]]);
  assert.equal(s[1].cambio,1);assert.equal(s[1].ticket,150);assert.equal(s[0].cambio,null);
  assert.deepEqual(semanasAgregador({venta:{},ordenes:{}},"2026-12-17"),[]);
});

test("Agregador: última lectura del portal y texto «hace»",()=>{
  assert.equal(ultimaLectura([desdeRappi(rappi()),desdeRappi(rappi({archivo:"dodo-is",registrado_en:"2026-12-18T00:00:00Z"})),desdeRappi(rappi({registrado_en:"2026-12-17T23:00:00Z"}))]),"2026-12-17T23:00:00Z");
  assert.equal(ultimaLectura([]),null);
  assert.equal(hace(30),"hace un momento");assert.equal(hace(12*60),"hace 12 min");assert.equal(hace(3*3600),"hace 3 h");assert.equal(hace(3*86400),"hace 3 días");
});
