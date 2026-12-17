import test from "node:test";
import assert from "node:assert/strict";
import {leerHistorialRappi,ventasRappi,combinarDiasRappi,archivoEnVivo,esEnVivo} from "./rappi.ts";
import type {RappiGuardada} from "./rappi.ts";
import {comisionesCobro,comisionRappi,regalias} from "../finanzas/comisiones.ts";
import {costearProductos,costeo} from "./calculos.ts";
const headers=["ID orden","ID tienda","Fecha","Hora","Estado","Pago","Importe productos","Descuento restaurante","Subtotal restaurante","Descuento Rappi","Total a facturar"];
const ph=["ID orden","Renglon","Producto","Opciones","Cantidad","Importe renglon"];
function hoja(nombre:string,filas:(string|number)[][]){return {nombre,celdas:new Map(filas.flatMap((f,i)=>f.map((v,j)=>[`${String.fromCharCode(65+j)}${i+1}`,v] as [string,string|number])))};}
const fila:[string,string,string,string,string,string,number,number,number,number,number]=["2478186591","MX1930486109","2026-10-05","17:11","Finalizado","PayPal",159,60,99,70,29];
const leer=(cambios:Partial<typeof fila>={},pp:(string|number)[][]=[[fila[0],1,"Pepperoni","30 cm",1,159]])=>leerHistorialRappi([hoja("Ordenes",[headers,Object.assign([...fila],cambios)]),hoja("Productos",[ph,...pp])],"2026-10-06");
test("Rappi: conserva ambos descuentos, ID completo, tamaño y total facturable",()=>{const r=leer();assert.equal(r.ordenes[0].subtotal_restaurante,99);assert.equal(r.ordenes[0].facturar,29);assert.equal(r.productos[0].opciones,"30 cm");assert.match(r.productos[0].clave,/^[0-9a-f]{64}$/);});
for(const [titulo,c] of Object.entries({"fecha futura":{2:"2026-10-07"},"fecha imposible":{2:"2026-02-30"},"hora inválida":{3:"25:00"},"ID corto":{0:"6591"},"estado desconocido":{4:"En progreso"},"descuento que no cuadra":{7:61},"importe negativo":{6:-159},"centavos inválidos":{6:159.001}}))test(`Rappi: rechaza ${titulo}`,()=>assert.throws(()=>leer(c as Partial<typeof fila>)));
test("Rappi: rechaza órdenes duplicadas y productos ajenos o que no suman",()=>{assert.throws(()=>leer({},[["123456",1,"Otro","",1,159]]));assert.throws(()=>leer({},[[fila[0],1,"Pizza","",1,158]]));assert.throws(()=>leer({},[[fila[0],1,"Pizza","",1,100],[fila[0],1,"Pizza","",1,59]]));assert.throws(()=>leerHistorialRappi([hoja("Ordenes",[headers,fila,fila]),hoja("Productos",[ph,[fila[0],1,"Pizza","",1,159]])],"2026-10-06"));});
test("Rappi: distingue órdenes en vivo del portal de las subidas por Excel",()=>{const n=archivoEnVivo("2026-10-25","2026-10-25");assert.equal(n,"portal-rappi-2026-10-25_2026-10-25.json");assert.equal(esEnVivo(n),true);assert.equal(esEnVivo("rappi-octubre.xlsx"),false);assert.equal(esEnVivo("Portal-Rappi-octubre.xlsx"),false);});
function guardada():RappiGuardada{const r=leer();return {...r.ordenes[0],sucursal_id:"s",sumar:true,archivo:"rappi.xlsx",registrado_en:"2026-10-06",rappi_lineas:r.productos.map(p=>({...p,producto_id:1}))};}
test("Rappi: solo finalizadas de fuente Rappi; el cobro no entra a caja",()=>{const r=ventasRappi([guardada(),{...guardada(),sumar:false},{...guardada(),estado:"Cancelado"},{...guardada(),estado:"Con reclamo"}],[]);assert.equal(r.dias[0].total,99);assert.equal(r.dias[0].pedidos,1);assert.equal(r.dias[0].efectivo,0);assert.equal(r.dias[0].en_linea,99);assert.equal(r.pedidos[0].dodo_id,"rappi:2478186591");assert.equal(r.productos[0].dodo_id,-1);});
test("Rappi: vincula al SKU Dodo y reparte descuentos conservando centavos",()=>{const o={...guardada(),subtotal_restaurante:1,rappi_lineas:[{...guardada().rappi_lineas[0],cantidad:3,importe:1,producto_id:1},{...guardada().rappi_lineas[0],linea:2,cantidad:1,importe:2,producto_id:2}],bruto:3};const r=ventasRappi([o],[{id:1,clave:"a",nombre:"Pizza",dodo_id:123}]);assert.equal(r.productos[0].dodo_id,123);assert.equal(r.productos.reduce((s,p)=>s+p.importe,0),1);assert.equal(Math.round(r.lineas.reduce((s,p)=>s+p.precio,0)*100),100);assert.equal(r.productos.reduce((s,p)=>s+p.cantidad,0),4);});
test("Rappi: combina total, pedidos y canal sin tocar el original; admite días solo Rappi",()=>{const d={sucursal_id:"s",fecha:"2026-10-05",pedidos:10,total:116,efectivo:16,tarjeta:100,en_linea:0,iva:16,venta_m2:1,ventas_dia_desglose:[]};const r=ventasRappi([guardada()],[]);const combinado=combinarDiasRappi([d],r.dias);assert.equal(combinado[0].total,215);assert.equal(combinado[0].efectivo,16);assert.equal(combinado[0].pedidos,11);assert.equal(combinado[0].ventas_dia_desglose.find(x=>x.tipo==="agregador")?.total,99);assert.equal(d.total,116);assert.equal(combinarDiasRappi([],r.dias)[0].total,99);});
test("Rappi: P&L cobra comisión Rappi y regalías, sin comisión de terminal/app; costo vigente del SKU",()=>{const r=ventasRappi([guardada()],[{id:1,clave:"x",nombre:"Pizza",dodo_id:123}]);const dias=r.dias.map(d=>({...d,agregador:{total:d.total,tarjeta:0,en_linea:d.total}}));assert.equal(comisionesCobro(dias,()=>.1).total,0);assert.equal(comisionRappi(dias,()=>.18),17.82);assert.equal(regalias(dias,()=>.05),4.27);const c=costeo(costearProductos(r.productos,r.dias,[{dodo_id:123,categoria:"pizza"}],[{dodo_id:123,costo:20,vigente_desde:"2026-10-01"},{dodo_id:123,costo:30,vigente_desde:"2026-11-01"}]));assert.equal(c.total.costo,20);assert.equal(c.sinCosto.length,0);assert.equal(costeo(costearProductos(r.productos,r.dias,[],[])).sinCosto.length,1);});

import {resumenPanelRappi} from './rappi.ts';
test('panel Rappi: separa historial de ventas sumadas y conserva descuentos',()=>{
 const r=resumenPanelRappi([guardada(),{...guardada(),sumar:false},{...guardada(),estado:'Cancelado'},{...guardada(),estado:'Con reclamo'}]);
 assert.equal(r.cantidad,1);assert.equal(r.total,99);assert.equal(r.ticket,99);assert.equal(r.enDodo,1);
 assert.equal(r.descuentoRestaurante,60);assert.equal(r.descuentoRappi,70);assert.equal(r.estados[0].cantidad,2);assert.equal(r.estados[1].cantidad,1);assert.equal(r.estados[2].cantidad,1);
 assert.equal(r.productos[0].cantidad,1);assert.equal(r.dias[0].ordenes,1);
});
test('panel Rappi: días ordenados, variantes separadas y periodo vacío',()=>{
 const a=guardada(),b={...guardada(),fecha:'2026-10-04',rappi_lineas:[{...a.rappi_lineas[0],opciones:'Otra variante',cantidad:2}]};
 const r=resumenPanelRappi([a,b]);assert.deepEqual(r.dias.map(d=>d.fecha),['2026-10-04','2026-10-05']);assert.equal(r.productos.length,2);assert.equal(r.productos[0].cantidad,2);
 const vacio=resumenPanelRappi([]);assert.equal(vacio.ticket,null);assert.equal(vacio.total,0);assert.equal(vacio.productos.length,0);
});

import {leerJsonRappi} from './rappi.ts';
test('Rappi JSON: misma validación que el Excel',()=>{
 const o={rappi_id:'2478186591',tienda_id:'MX1930486109',fecha:'2026-10-05',hora:'17:11',estado:'Finalizado',pago:'PayPal',bruto:159,descuento_restaurante:60,subtotal_restaurante:99,descuento_rappi:70,facturar:29};
 const p={rappi_id:'2478186591',linea:1,nombre:'Pepperoni',opciones:'30 cm',cantidad:1,importe:159};
 const r=leerJsonRappi({ordenes:[o],productos:[p]},'2026-10-06');assert.equal(r.ordenes[0].subtotal_restaurante,99);assert.equal(r.productos[0].clave,leer().productos[0].clave);
 assert.throws(()=>leerJsonRappi({ordenes:[{...o,facturar:30}],productos:[p]},'2026-10-06'));
 assert.throws(()=>leerJsonRappi({ordenes:[o],productos:[{...p,importe:158}]},'2026-10-06'));
 assert.throws(()=>leerJsonRappi({ordenes:'x',productos:[p]},'2026-10-06'));
 assert.throws(()=>leerJsonRappi({ordenes:[o]},'2026-10-06'));
});

test('panel Rappi: bruto antes de descuentos conserva centavos y la base de ventas',()=>{
 const a={...guardada(),bruto:195,descuento_restaurante:39.6,subtotal_restaurante:155.4,descuento_rappi:26.4,facturar:129};
 const b={...a,bruto:239,descuento_restaurante:47.75,subtotal_restaurante:191.25};
 const r=resumenPanelRappi([a,b,{...a,sumar:false},{...a,estado:'Cancelado'},{...a,estado:'Con reclamo'}]);
 assert.equal(r.bruto,434);assert.equal(r.descuentoRestaurante,87.35);assert.equal(r.total,346.65);
 assert.equal(Math.round((r.bruto-r.descuentoRestaurante)*100),Math.round(r.total*100));
 assert.equal(r.cantidad,2);assert.equal(r.descuentoRappi,52.8);assert.equal(resumenPanelRappi([]).bruto,0);
});

import {aplicarFuenteDodo,claveDia,cotejoRappiDodo,diasConAgregador} from "./rappi.ts";
test("Rappi: en días con agregador en Dodo IS el portal no suma; los demás días siguen sumando",()=>{
 const o=guardada(),otroDia={...o,rappi_id:"2",fecha:"2026-10-06"},otraSuc={...o,rappi_id:"3",sucursal_id:"t"};
 const cubiertos=diasConAgregador([{sucursal_id:"s",fecha:o.fecha,pedidos:1,total:99},{sucursal_id:"s",fecha:"2026-10-07",pedidos:0,total:0}]);
 assert.deepEqual([...cubiertos],[claveDia("s",o.fecha)]);
 const marcadas=aplicarFuenteDodo([o,otroDia,otraSuc],cubiertos);
 assert.deepEqual(marcadas.map(x=>[x.rappi_id,x.sumar,x.enDodo]),[[o.rappi_id,false,true],["2",true,false],["3",true,false]]);
 // Sin duplicar: el día cubierto solo trae el total de Dodo IS; el otro día suma Rappi.
 const r=ventasRappi(marcadas,[]);assert.deepEqual(r.dias.map(d=>[d.sucursal_id,d.fecha]).sort(),[["s","2026-10-06"],["t",o.fecha]]);
 const dodo={sucursal_id:"s",fecha:o.fecha,pedidos:5,total:500,efectivo:0,tarjeta:401,en_linea:99,iva:69,venta_m2:null,ventas_dia_desglose:[{tipo:"agregador" as const,pedidos:1,total:99}]};
 const dia=combinarDiasRappi([dodo],r.dias).find(d=>d.sucursal_id==="s"&&d.fecha===o.fecha)!;
 assert.equal(dia.total,500);assert.equal(dia.ventas_dia_desglose.find(x=>x.tipo==="agregador")!.total,99);
 // Una exclusión manual se conserva en días que Dodo IS no cubre.
 assert.equal(aplicarFuenteDodo([{...otroDia,sumar:false}],cubiertos)[0].sumar,false);
});
test("Rappi: el cotejo compara por día lo capturado en Dodo IS contra «A facturar» del portal",()=>{
 // Hawaiana 30 cm del 15 nov 2026: $199 de lista, $151.25 de subtotal restaurante y $99 a facturar; Dodo IS registra $99.
 const o={...guardada(),bruto:199,descuento_restaurante:47.75,subtotal_restaurante:151.25,descuento_rappi:52.25,facturar:99};
 const c=cotejoRappiDodo([o,{...o,rappi_id:"2"},{...o,rappi_id:"3",estado:"Cancelado"},{...o,rappi_id:"4",fecha:"2026-10-06"}],[{sucursal_id:"s",fecha:o.fecha,pedidos:2,total:198}]);
 assert.deepEqual(c.map(d=>[d.fecha,d.dodoPedidos,d.dodoTotal,d.rappiOrdenes,d.rappiTotal,d.diferencia]),[["2026-10-06",0,0,1,99,-99],[o.fecha,2,198,2,198,0]]);
});
import {esDeDodo,ordenesDesdeDodo} from "./rappi.ts";
test("Rappi: los pedidos de agregador de Dodo IS se ven como órdenes y suman lo capturado",()=>{
 // Pedido real del 15 nov 2026: Pepperoni Mediano $82 + Coca Light $38 = $120, lo mismo que «A facturar» en el portal.
 const [o]=ordenesDesdeDodo([{dodo_id:"ABC",sucursal_id:"s",fecha:"2026-11-15",hora:"16:15:00",total:"120",total_sin_descuento:"120",agregador:"Rappi",
  pedido_productos:[{renglon:2,nombre:"Coca Light 0,6 L",precio:"38",precio_sin_descuento:"38",dodo_id:7},{renglon:1,nombre:"Pepperoni Mediano",precio:"82",precio_sin_descuento:"82",dodo_id:5}]}]);
 assert.equal(o.rappi_id,"dodo:ABC");assert.equal(o.hora,"16:15");assert.equal(o.estado,"Finalizado");assert.equal(o.sumar,true);assert.ok(esDeDodo(o));
 assert.equal(o.subtotal_restaurante,120);assert.equal(o.facturar,120);assert.equal(o.descuento_rappi,0);
 assert.deepEqual(o.rappi_lineas.map(l=>[l.linea,l.nombre,l.importe,l.producto_id]),[[1,"Pepperoni Mediano",82,-5],[2,"Coca Light 0,6 L",38,-7]]);
 // Junto con una orden del portal que ya viene en Dodo IS (sumar=false), la venta cuenta una sola vez.
 const portal={...guardada(),fecha:"2026-11-15",sumar:false};
 const r=resumenPanelRappi([portal,o]);assert.equal(r.cantidad,1);assert.equal(r.total,120);assert.equal(r.enDodo,1);
});
import {TIENDA_TURBO,diasDeTienda,fraccionTurbo,quitarAgregador,rappiPorTienda} from "./rappi.ts";
test("Rappi Turbo: el portal va por tienda y la venta de Dodo IS se reparte con su proporción",()=>{
 const base={...guardada(),fecha:"2026-11-15",sumar:false,enDodo:true};
 // Portal del 15: normal 300 en 2 órdenes, Turbo 100 en 1 (25 %); Dodo IS registró 320 en 3 pedidos.
 const portal=[{...base,rappi_id:"1",subtotal_restaurante:150},{...base,rappi_id:"2",subtotal_restaurante:150},{...base,rappi_id:"3",tienda_id:TIENDA_TURBO,subtotal_restaurante:100},{...base,rappi_id:"4",tienda_id:TIENDA_TURBO,estado:"Cancelado" as const,subtotal_restaurante:500}];
 assert.deepEqual(fraccionTurbo(portal).get("s|2026-11-15"),{fraccion:.25,turbo:1,todas:3});
 // Un día anterior sin Dodo IS: el portal suma por su tienda, exacto.
 const previo=[{...guardada(),rappi_id:"5",fecha:"2026-11-10",subtotal_restaurante:99},{...guardada(),rappi_id:"6",fecha:"2026-11-10",tienda_id:TIENDA_TURBO,subtotal_restaurante:50}];
 const r=rappiPorTienda([...portal,...previo],[{sucursal_id:"s",fecha:"2026-11-15",pedidos:3,total:320}]);
 assert.deepEqual(r.turbo.map(d=>[d.fecha,d.pedidos,d.total,d.estimado]),[["2026-11-10",1,50,false],["2026-11-15",1,80,true]]);
 assert.deepEqual(r.normal.map(d=>[d.fecha,d.pedidos,d.total,d.estimado]),[["2026-11-10",1,99,false],["2026-11-15",2,240,true]]);
 assert.equal(diasDeTienda(r.turbo)[1].iva,11.03);
});
test("Tablero: el POS de Dodo IS sin la venta de agregador; sin agregador queda igual",()=>{
 const d={sucursal_id:"s",fecha:"2026-11-15",pedidos:73,total:20000,efectivo:9000,tarjeta:6468,en_linea:0,iva:2758.62,venta_m2:200,ventas_dia_desglose:[{tipo:"agregador",pedidos:26,total:4532}]};
 const [x]=quitarAgregador([d]);
 assert.deepEqual([x.pedidos,x.total,x.iva,x.efectivo,x.tarjeta,x.venta_m2],[47,15468,2133.52,9000,6468,154.68]);
 assert.deepEqual(quitarAgregador([{...d,ventas_dia_desglose:[]}])[0].total,20000);
});
// Piezas automáticas: nombres reales que manda Rappi (vía Delever) en diciembre de 2026 y el catálogo de productos de venta.
import {piezasAutomaticas,resolverPiezasRappi} from "./rappiPiezas.ts";
const CATALOGO_VENTA=Object.entries({33:"Hawaiana Mediano",51:"Quatro estaciones Mediano",121:"Doble Pepperoni Mediano",133:"Pollo Ranch Mediano",200:"Papas Gajo Medium",198:"Papas francesas Medium",34:"Hawaiana Mediano T",35:"Hawaiana Grande",40:"Pepperoni Mediano",42:"Pepperoni Grande",43:"Pepperoni Grande T",53:"Quatro estaciones Grande",65:"Quatro quesos Mediano",67:"Quatro quesos Grande",71:"Jamón y champiñones Mediano",117:"Tres Carnes Grande",115:"Tres Carnes Mediano",123:"Doble Pepperoni Grande",135:"Pollo Ranch Grande",139:"Ranch Picante Mediano",156:"Coca-Cola 0,6 L",157:"Coca-Cola 2 L",161:"Dodster Classico 1 pza",199:"Papas francesas Grande",201:"Papas Gajo Grande",204:"Dodster chimichurri 1 pza",205:"Dodster Buffalo 1 pza",232:"Dip Ranch Dip",239:"Fuze tea 0,6 L",247:"Dip Mango Habanero Dip",1000011:"Rolls con manzana 8",1000013:"Sidral mundet 2 L",1000014:"Coca Zero 0,6 L",1000018:"Dip BBQ Dip",1000031:"Rappi interno · orden 2481137909 · Pepperoni mediana + dip Ranch"}).map(([d,nombre])=>({dodo_id:Number(d),nombre}));
const ids=(nombre:string)=>piezasAutomaticas(nombre,CATALOGO_VENTA)?.map(p=>p.cantidad===1?p.dodo_id:`${p.cantidad}×${p.dodo_id}`)??null;
test("Rappi automático: pizza Tradicional por tamaño (30 cm mediana, 35 cm grande), nunca la Thin",()=>{
 assert.deepEqual(ids("Pepperoni · Tradicional Pepperoni 30 cm"),[40]);
 assert.deepEqual(ids("Pepperoni · Tradicional Pepperoni 35 cm"),[42]);
 assert.deepEqual(ids("Tres Carnes · Traditional Tres Carnes 35 cm"),[117]);
 assert.deepEqual(ids("Jamón y Champiñones · Tradicional Jamón y champiñonas 30 cm"),[71]);
 assert.deepEqual(ids("Pizza Quatro Quesos · 35 cm"),[67]);
 assert.deepEqual(ids("Pizza Spicy Ranch · 30 cm"),[139]);
 assert.equal(piezasAutomaticas("Pepperoni · Tradicional Pepperoni 35 cm",CATALOGO_VENTA)?.[0].nombre,"Pepperoni Grande");
});
test("Rappi automático: extras del renglón suman sus piezas",()=>{
 assert.deepEqual(ids("Jamón y champiñonas · Tradicional Jamón y champiñonas 30 cm · Coca-Cola Zero · 600 ml"),[71,1000014]);
 assert.deepEqual(ids("Pepperoni · 35 cm · Sidral Mundet · 2 L"),[42,1000013]);
 assert.deepEqual(ids("Quatro estaciones · Tradicional Quatro estaciones 35 cm · Dip de Ranch"),[53,232]);
 assert.deepEqual(ids("Papas Gajo · Papas Gajo 240g · Dip de Ranch"),[201,232]);
 assert.deepEqual(ids("Dodster chimichurri 1 pza · Dip de Ranch"),[204,232]);
 assert.deepEqual(ids("Dodster Buffalo · Fuze tea limon ligero 600 ml"),[205,239]);
 assert.deepEqual(ids("Pizza Spicy Ranch · 30 cm · Dip de BBQ · Rolls de manzana"),[139,1000018,1000011]);
});
test("Rappi automático: productos sueltos",()=>{
 assert.deepEqual(ids("Dip Mango Habanero Dip"),[247]);
 assert.deepEqual(ids("Dip de Ranch"),[232]);
 assert.deepEqual(ids("Coca-Cola · 2 L"),[157]);
 assert.deepEqual(ids("Papas francesas · Papas francesas 240g"),[199]);
 assert.deepEqual(ids("Rolls de manzana · Rolls de manzana 8"),[1000011]);
 assert.deepEqual(ids("Dodster Classico 1 pza"),[161]);
});
test("Rappi automático: combos conocidos solo si traen todas sus pizzas y bebidas",()=>{
 assert.deepEqual(ids("GO BIG · Tradicional Pepperoni 35 cm · Coca-Cola 2 L"),[42,157]);
 assert.deepEqual(ids("Plan Dúo Coca-Cola · Tradicional Tres Carnes 35 cm · Coca-Cola 0,6 L · Coca-Cola 0,6 L"),[117,"2×156"]);
 assert.deepEqual(ids("Dodo Liguilla · Tradicional Doble Pepperoni 35 cm · Tradicional Pollo Ranch 35 cm"),[123,135]);
 assert.deepEqual(ids("Dodster GO · Dodster Classico 1 pza · Coca-Cola 0,6 L"),[161,156]);
 assert.deepEqual(ids("Completo y dulce · Tradicional Hawaiana 30 cm · Rolls de manzana 8"),[33,1000011]);
 assert.deepEqual(ids("Solo Dodo Coca-Cola · Tradicional Hawaiana 35 cm · Coca Zero 0,6 L"),[35,1000014]);
 // Plan Dúo lleva dos refrescos; el formato viejo trae uno solo y quedaría corto.
 assert.equal(ids("Plan Dúo Coca - Cola · Pizza Tres Carnes 35 cm · Coca Cola 600ml."),null);
 assert.equal(ids("Solo Dodo Coca-Cola · Coca Cola 600ml. · Rolls con piña · Dip de Buffalo"),null);
 assert.equal(ids("Solo Dodo Coca-Cola"),null);
});
test("Rappi automático: sin tamaño, extra desconocido o combo desconocido queda sin vínculo",()=>{
 for(const n of ["Papas gajo","Papas gajo · Dip de Buffalo","Mix Perfecto · Tres carnes · Coca-Cola","Tres Carnes · Traditional Tres Carnes 30 cm · Queso Cheddar",
  "Medio Tiempo Dodo · Tradicional BBQ Carne Supreme 35 cm · Tradicional Dodo Supreme 35 cm · Boneless 260 g","Dodo hat-trick · Pizza Cheeseburger · Pizza Pollo Hawai Supreme · Pizza Tres carnes · Rolls con piña",
  "Solo Dodo Coca-Cola · Coca Cola Zero 600ml. · Jamon y Champiñones","Pepperoni · Delgada Pepperoni 30 cm","Pepperoni mediana + dip Ranch"])assert.equal(ids(n),null,n);
});
test("Rappi: piezas a mano mandan sobre el vínculo simple y este sobre el automático",()=>{
 const catalogo=[{id:1,clave:"a",nombre:"GO BIG · Tradicional Pepperoni 35 cm · Coca-Cola 2 L",dodo_id:null},{id:2,clave:"b",nombre:"Pepperoni · Tradicional Pepperoni 30 cm",dodo_id:42},{id:3,clave:"c",nombre:"Pepperoni · Tradicional Pepperoni 30 cm · Dip de Ranch",dodo_id:null},{id:4,clave:"d",nombre:"Papas gajo",dodo_id:null}];
 const r=resolverPiezasRappi(catalogo,[{rappi_producto_id:1,dodo_id:42,cantidad:1},{rappi_producto_id:1,dodo_id:157,cantidad:2}],CATALOGO_VENTA);
 assert.deepEqual(r.map(c=>[c.id,c.automatico??false,c.piezas?.map(p=>`${p.cantidad}×${p.dodo_id}`)??null]),[[1,false,["1×42","2×157"]],[2,false,["1×42"]],[3,true,["1×40","1×232"]],[4,false,null]]);
});
test("Rappi: el P&L costea cada pieza; el importe va a la primera",()=>{
 const o={...guardada(),rappi_lineas:[{...guardada().rappi_lineas[0],cantidad:2,producto_id:9}]};
 const r=ventasRappi([o],[{id:9,clave:"x",nombre:"GO BIG",dodo_id:null,piezas:[{dodo_id:42,cantidad:1,nombre:"Pepperoni Grande"},{dodo_id:157,cantidad:1,nombre:"Coca-Cola 2 L"}]}]);
 assert.deepEqual(r.productos.map(p=>[p.dodo_id,p.cantidad,p.importe,p.importe_sin_descuento]),[[42,2,99,159],[157,2,0,0]]);
 assert.equal(r.lineas.length,2);
 const c=costeo(costearProductos(r.productos,r.dias,[{dodo_id:42,categoria:"pizza"},{dodo_id:157,categoria:"bebida"}],[{dodo_id:42,costo:60,vigente_desde:"2026-10-01"},{dodo_id:157,costo:29,vigente_desde:"2026-10-01"}]));
 assert.equal(c.total.costo,178);
});
