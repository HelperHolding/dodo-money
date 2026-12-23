import test from "node:test";
import assert from "node:assert/strict";
import {leerJsonUber,diasUber,resumenUber,productosUber,gastosUberPL,archivoUber,claveProductoUber,type UberGuardada,combinarDiasUber} from "./uber.ts";

const TIENDA={id:"ce69fca5-d59f-5b87-a1f1-6cede19be2e3",nombre:"Dodo Pizza (La Calma)"};
// Pedido A61F4 del 17-dic-2026, tal como lo arma el extractor desde OrderDetails.
const orden={uber_id:"17b0e44e-2bf0-451f-acf6-d72c482a61f4",pedido:"A61F4",fecha:"2026-12-17",hora:"21:33",estado:"Finalizado",subtotal:149,promo_restaurante:20,comision:24.19,
  cargo_oferta:9.99,ajuste_marketing:10,retencion_iva:8.42,retencion_isr:3.05,otros:0,neto:93.35,conceptos:{Subtotal:149,MarketplaceFee:-24.19}};
const producto={uber_id:orden.uber_id,linea:1,nombre:"Pepperoni",opciones:"Tradicional Pepperoni 35 cm",cantidad:1,importe:149};
const leer=(o:Record<string,unknown>={},p:Record<string,unknown>[]=[producto])=>leerJsonUber({tienda:TIENDA,ordenes:[{...orden,...o}],productos:p},"2026-12-18");

test("Uber JSON: acepta un pedido real y calcula la clave del producto sin acentos ni mayúsculas",()=>{
  const r=leer();
  assert.equal(r.tienda.id,TIENDA.id);assert.equal(r.ordenes[0].neto,93.35);assert.equal(r.productos[0].clave,claveProductoUber("PEPPERONI ","tradicional  pepperoni 35 cm"));
});

for(const [titulo,cambio] of Object.entries({
  "fecha futura":{fecha:"2026-12-19"},"fecha imposible":{fecha:"2026-02-30"},"hora inválida":{hora:"24:00"},"estado en curso":{estado:"En curso"},
  "uber_id que no es uuid":{uber_id:"A61F4"},"folio con guion":{pedido:"A-61"},"neto que no cuadra":{neto:93.36},"comisión negativa":{comision:-24.19,neto:141.73},
  "monto con tres decimales":{subtotal:149.001},"conceptos que no son números":{conceptos:{Subtotal:"149"}},
}))test(`Uber JSON: rechaza ${titulo}`,()=>assert.throws(()=>leer(cambio)));

test("Uber JSON: los productos deben sumar el subtotal; un cancelado puede llegar sin productos",()=>{
  assert.throws(()=>leer({},[{...producto,importe:148}]),/no cuadran/);
  assert.throws(()=>leer({},[]),/no cuadran/);
  assert.throws(()=>leer({},[{...producto,uber_id:"7347b54c-af0c-4f6e-bbc5-2ee0da3f24e7"}]));
  assert.throws(()=>leer({},[producto,producto]));
  assert.equal(leer({estado:"Cancelado",otros:-93.35,neto:0},[]).ordenes[0].estado,"Cancelado");
});

test("Uber JSON: exige la tienda y no admite pedidos repetidos",()=>{
  assert.throws(()=>leerJsonUber({ordenes:[orden],productos:[producto]},"2026-12-18"),/tienda/);
  assert.throws(()=>leerJsonUber({tienda:TIENDA,ordenes:[orden,orden],productos:[producto]},"2026-12-18"),/repetido/);
  assert.equal(archivoUber("2026-12-17","2026-12-17"),"portal-uber-2026-12-17_2026-12-17.json");
});

const guardada=(o:Partial<UberGuardada>={}):UberGuardada=>({...orden,estado:"Finalizado",tienda_id:TIENDA.id,sucursal_id:"s",sumar:true,archivo:"portal-uber-x.json",registrado_en:"",
  uber_lineas:[{...producto,producto_id:1}],...o});

test("Uber: el día suma el subtotal con IVA incluido, solo de finalizados que suman",()=>{
  const d=diasUber([guardada(),guardada({uber_id:"b",subtotal:428}),guardada({uber_id:"c",estado:"Cancelado"}),guardada({uber_id:"d",sumar:false}),guardada({uber_id:"e",fecha:"2026-12-18"})]);
  assert.equal(d.length,2);
  assert.deepEqual(d[0],{sucursal_id:"s",fecha:"2026-12-17",pedidos:2,total:577,efectivo:0,tarjeta:0,en_linea:577,iva:79.59,venta_m2:null});
});

test("Uber: resumen, productos y lo que va al P&L",()=>{
  const ordenes=[guardada(),guardada({uber_id:"b",subtotal:428,promo_restaurante:131.6,comision:63.02,cargo_oferta:9.99,ajuste_marketing:65.8,retencion_iva:19.33,retencion_isr:8.09,neto:261.77,
    uber_lineas:[{...producto,uber_id:"b",nombre:"Cheeseburger",opciones:"Tradicional Cheeseburger 30 cm",importe:279,producto_id:2},{...producto,uber_id:"b",linea:2,producto_id:1}]}),guardada({uber_id:"c",estado:"Cancelado"})];
  const r=resumenUber(ordenes);
  assert.deepEqual([r.pedidos,r.cancelados,r.subtotal,r.promo,r.comision,r.neto,r.ticket],[2,1,577,151.6,87.21,355.12,288.5]);
  const p=productosUber(ordenes);
  assert.deepEqual(p.map(x=>[x.nombre,x.cantidad,x.importe]),[["Pepperoni · Tradicional Pepperoni 35 cm",2,298],["Cheeseburger · Tradicional Cheeseburger 30 cm",1,279]]);
  // Comisión = 87.21 marketplace + 19.98 cargos por oferta − 75.80 ajustes de marketing.
  assert.deepEqual(gastosUberPL(ordenes),{comision:31.39,promo:151.6,otros:0});
});

test("combinarDiasUber: suma al total, al IVA y a «entrega», nunca a «agregador» (de ahí sale la comisión de Rappi)", () => {
  const dodo = [{ sucursal_id: "s1", fecha: "2026-12-17", pedidos: 10, total: 1000, efectivo: 400, tarjeta: 600, en_linea: 0, iva: 137.93, venta_m2: 10,
    ventas_dia_desglose: [{ tipo: "agregador" as const, pedidos: 2, total: 300 }] }];
  const uber = [{ sucursal_id: "s1", fecha: "2026-12-17", pedidos: 1, total: 149, efectivo: 0, tarjeta: 0, en_linea: 149, iva: 20.55, venta_m2: null },
    { sucursal_id: "s1", fecha: "2026-12-18", pedidos: 2, total: 428, efectivo: 0, tarjeta: 0, en_linea: 428, iva: 59.03, venta_m2: null }];
  const r = combinarDiasUber(dodo, uber);
  const d17 = r.find((d) => d.fecha === "2026-12-17")!, d18 = r.find((d) => d.fecha === "2026-12-18")!;
  assert.equal(d17.total, 1149); assert.equal(d17.pedidos, 11); assert.equal(d17.iva, 158.48); assert.equal(d17.en_linea, 149);
  assert.deepEqual(d17.ventas_dia_desglose, [{ tipo: "agregador", pedidos: 2, total: 300 }, { tipo: "entrega", pedidos: 1, total: 149 }]);
  assert.deepEqual(d18.ventas_dia_desglose, [{ tipo: "entrega", pedidos: 2, total: 428 }]);
  assert.equal(dodo[0].total, 1000, "no modifica los días originales");
});
