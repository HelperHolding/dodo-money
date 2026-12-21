import test from "node:test";
import assert from "node:assert/strict";
import {deRappi,deUber,diasDelivery,filtrarAgregador,filtroAgregador,horasDelivery,mezclaDelivery,nombreAgregador,unirDiario} from "./delivery.ts";
import type {RappiGuardada} from "./rappi.ts";
import type {UberGuardada} from "./uber.ts";

const rappi=(o:Partial<RappiGuardada>={}):RappiGuardada=>({rappi_id:"1001",tienda_id:"MX111",fecha:"2026-12-17",hora:"20:15:00",estado:"Finalizado",pago:"Tarjeta",bruto:300,
  descuento_restaurante:50,subtotal_restaurante:250,descuento_rappi:20,facturar:230,sucursal_id:"s1",sumar:true,archivo:"portal-rappi-2026-12-17_2026-12-17.json",registrado_en:"2026-12-17T20:30:00Z",
  rappi_lineas:[{rappi_id:"1001",linea:1,nombre:"Pizza Pepperoni",opciones:"",cantidad:1,importe:300,producto_id:9}],...o});
const uber=(o:Partial<UberGuardada>={}):UberGuardada=>({uber_id:"u1",pedido:"A61F4",fecha:"2026-12-17",hora:"21:33",estado:"Finalizado",subtotal:149,
  promo_restaurante:0,comision:0,cargo_oferta:0,ajuste_marketing:0,retencion_iva:0,retencion_isr:0,otros:0,neto:149,conceptos:{},tienda_id:"t",sucursal_id:"s1",sumar:true,
  archivo:"portal-uber-2026-12-17_2026-12-17.json",registrado_en:"2026-12-17T21:45:00Z",
  uber_lineas:[{uber_id:"u1",linea:1,nombre:"Pepperoni",opciones:"",cantidad:1,importe:149,producto_id:1}],...o});

const lista=[deRappi(rappi()),deRappi(rappi({rappi_id:"1002",tienda_id:"MX1930494033",subtotal_restaurante:100})),deUber(uber()),
  deUber(uber({uber_id:"u2",estado:"Cancelado"})),deRappi(rappi({rappi_id:"1003",fecha:"2026-12-18",archivo:"dodo-is",registrado_en:""}))];

test("Delivery: cada pedido lleva su agregador y el filtro lee la URL",()=>{
  assert.deepEqual(lista.map(p=>p.agregador),["rappi","turbo","uber","uber","rappi"]);
  assert.equal(filtrarAgregador(lista,"todos").length,5);
  assert.deepEqual(filtrarAgregador(lista,"turbo").map(p=>p.id),["1002"]);
  assert.equal(filtroAgregador("uber"),"uber");assert.equal(filtroAgregador("otro"),"todos");assert.equal(filtroAgregador(undefined),"todos");
  assert.equal(nombreAgregador("todos"),"Delivery");assert.equal(nombreAgregador("turbo"),"Rappi Turbo");
});

test("Delivery: venta y pedidos por día y agregador, solo lo que suma",()=>{
  const dias=diasDelivery(lista);
  assert.deepEqual(dias.map(d=>d.fecha),["2026-12-17","2026-12-18"]);
  assert.deepEqual(dias[0].venta,{rappi:250,turbo:100,uber:149});
  assert.deepEqual(dias[0].pedidos,{rappi:1,turbo:1,uber:1});
  assert.deepEqual(dias[1].venta,{rappi:250,turbo:0,uber:0});
  const m=mezclaDelivery(dias);
  assert.deepEqual(m.venta,{rappi:500,turbo:100,uber:149});assert.deepEqual(m.pedidos,{rappi:2,turbo:1,uber:1});
});

test("Delivery: con el reparto de Turbo del tablero, Turbo es el estimado y Rappi el resto del día",()=>{
  // 18 dic capturado en Dodo IS: Turbo no se distingue en el pedido, el reparto estima $50 y 1 pedido.
  const dias=diasDelivery(lista,[{sucursal_id:"s1",fecha:"2026-12-17",pedidos:1,total:100,estimado:false},{sucursal_id:"s1",fecha:"2026-12-18",pedidos:1,total:50,estimado:true}]);
  assert.deepEqual(dias[0].venta,{rappi:250,turbo:100,uber:149});
  assert.deepEqual(dias[1].venta,{rappi:200,turbo:50,uber:0});
  assert.deepEqual(dias[1].pedidos,{rappi:0,turbo:1,uber:0});
});

test("Delivery: por hora y suma de calendarios",()=>{
  const h=horasDelivery(lista);
  assert.deepEqual(h.get(20)?.venta,{rappi:500,turbo:100,uber:0});assert.deepEqual(h.get(21)?.pedidos,{rappi:0,turbo:0,uber:1});
  const u=unirDiario({venta:{"2026-12-17":100.1},ordenes:{"2026-12-17":1}},{venta:{"2026-12-17":49.2,"2026-12-18":10},ordenes:{"2026-12-17":2,"2026-12-18":1}});
  assert.deepEqual(u,{venta:{"2026-12-17":149.3,"2026-12-18":10},ordenes:{"2026-12-17":3,"2026-12-18":1}});
});
