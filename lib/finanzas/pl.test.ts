import { test } from "node:test";
import assert from "node:assert/strict";
import { avisosSinCapturar, calcularPL, entradaVacia, escalarMetas, finDeMes, metaMonto, resumenCanalPL, sumarEntradas, sumarMetas, type EntradaPL } from "./pl.ts";
test("merma de productos e insumos descuenta una sola vez; meta compara total y conserva pendientes",()=>{
 const e={...entradaVacia(),ventaNeta:1000,alimento:200,merma:140,mermaProductos:40,mermaInsumos:100,mermaPendiente:true,mermaInsumosPendiente:true};
 const filas=calcularPL(e,[{renglon:"merma",tipo:"pct",valor:.02}],{ventaNeta:1000,ventaRappi:0,plantilla:{cocina:0,gerencia:0}});
 assert.equal(filas.find(f=>f.clave==="merma")!.meta,20);
 for(const k of ["margen_bruto","ebitda_tienda","ebitda"])assert.equal(filas.find(f=>f.clave===k)!.monto,660);
 assert.equal(filas.find(f=>f.clave==="merma_insumos")!.monto,100);
 assert.match(filas.find(f=>f.clave==="merma_insumos")!.nombre,/pendiente/);
 const total=sumarEntradas([e,e]);assert.equal(total.mermaInsumos,200);assert.equal(total.mermaProductos,80);assert.equal(total.merma,280);assert.equal(total.mermaInsumosPendiente,true);
});
test("nómina desglosada por concepto: suma el renglón, no cambia el EBITDA y el resto va a ajustes",()=>{
 const ctx={ventaNeta:1000,ventaRappi:0,plantilla:{cocina:0,gerencia:0}};
 const base={...entradaVacia(),ventaNeta:1000,nomina:{cocina:300,gerencia:120}};
 const e:EntradaPL={...base,nominaDesglose:{cocina:{sueldo:200,imss:40,cesantia:30,retiro:5,impuesto:4,infonavit:10,bono:6},gerencia:{sueldo:100}}};
 const filas=calcularPL(e,[],ctx),m=(k:string)=>filas.find(f=>f.clave===k)!.monto;
 assert.equal(m("nomina_cocina_sueldo"),200);assert.equal(m("nomina_cocina_otros"),5);assert.equal(m("nomina_gerencia_otros"),20);
 const detalle=filas.filter(f=>f.clave.startsWith("nomina_cocina_")).reduce((t,f)=>t+(f.monto??0),0);assert.equal(Math.round(detalle*100)/100,300);
 assert.equal(m("ebitda"),calcularPL(base,[],ctx).find(f=>f.clave==="ebitda")!.monto);
 assert.equal(calcularPL(base,[],ctx).find(f=>f.clave==="nomina_cocina_otros")!.monto,300);
 assert.equal(sumarEntradas([e,e]).nominaDesglose!.cocina.imss,80);
});

test("venta bruta sin IVA y descuentos: bruta − descuentos = venta neta de los canales; no cambia EBITDA ni %", () => {
  const ctx = { ventaNeta: 300, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } };
  const e: EntradaPL = { ...entradaVacia(), ventaNeta: 300, alimento: 90, canales: {
    dodo: { bruta: 140, brutaSinIva: 120.69, neta: 100, alimento: 30 }, rappi: { bruta: 300, brutaSinIva: 258.62, neta: 200, alimento: 60 } } };
  const filas = calcularPL(e, [], ctx), f = (k: string) => filas.find((x) => x.clave === k)!;
  assert.deepEqual(filas.slice(0, 6).map((x) => x.clave), ["venta_bruta", "venta_bruta_dodo", "venta_bruta_rappi", "venta_bruta_uber", "descuentos_venta", "venta_neta"]);
  assert.equal(f("venta_bruta_uber").monto, 0, "sin canal Uber Eats queda en cero (y la pantalla lo oculta)");
  assert.equal(f("venta_bruta").monto, 379.31);
  assert.equal(f("venta_bruta_dodo").monto, 120.69);
  assert.equal(f("venta_bruta_rappi").monto, 258.62);
  assert.equal(f("descuentos_venta").monto, 79.31);
  assert.equal(f("venta_bruta").pct, 1.2644);
  assert.equal(f("venta_bruta").meta, null);
  const sinBruta = calcularPL({ ...e, canales: { ...e.canales, rappi: { ...e.canales.rappi, brutaSinIva: null } } }, [], ctx);
  assert.equal(sinBruta.find((x) => x.clave === "venta_bruta")!.monto, null);
  assert.equal(sinBruta.find((x) => x.clave === "descuentos_venta")!.monto, null);
  assert.equal(sinBruta.find((x) => x.clave === "venta_bruta_dodo")!.monto, 120.69);
  for (const k of ["margen_bruto", "ebitda_tienda", "ebitda"]) assert.equal(f(k).monto, sinBruta.find((x) => x.clave === k)!.monto);
});

test("finDeMes", () => {
  assert.equal(finDeMes("2026-10"), "2026-10-31");
  assert.equal(finDeMes("2028-02"), "2028-02-29");
});

test("sumarMetas: el consolidado suma las metas en pesos de cada sucursal", () => {
  const a = { metas: [{ renglon: "alimento", tipo: "pct" as const, valor: 0.3 }, { renglon: "renta", tipo: "monto" as const, valor: 30000 }], ctx: { ventaNeta: 100000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } } };
  const b = { metas: [{ renglon: "alimento", tipo: "pct" as const, valor: 0.3 }], ctx: { ventaNeta: 50000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } } };
  const m = sumarMetas([a, b]);
  assert.deepEqual(m.find((x) => x.renglon === "alimento"), { renglon: "alimento", tipo: "monto", valor: 45000, fijo: false });
  assert.deepEqual(m.find((x) => x.renglon === "renta"), { renglon: "renta", tipo: "monto", valor: 30000, fijo: true });
  assert.equal(m.some((x) => x.renglon === "marketing"), false);
});

const E: EntradaPL = {
  ...entradaVacia(),
  ventaNeta: 100000, descuentos: 2000, alimento: 31000, merma: null,
  nomina: { cocina: 20000, gerencia: 8000 },
  gastos: { renta: 9000, servicios: 4500, marketing: 3000, otros: 500 },
  sinCuenta: 200, agregadores: 0, comisionesCobro: 1300, faltantes: 150, regalias: 5000, oficina: 4000,
  memos: { insumos: 28000, inversiones: 15000, regalias: 4800 },
};
const CTX = { ventaNeta: 100000, ventaRappi: 20000, plantilla: { cocina: 19000, gerencia: 8000 } };

test('P&L financiero Rappi: ingresos separados no inflan ventas ni se duplican en EBITDA',()=>{
 const e={...entradaVacia(),ventaNeta:1000,rappiFueraBase:60,rappiExcedente:40,rappiAjustes:30,agregadores:50};
 const filas=calcularPL(e,[],CTX),m=(k:string)=>filas.find(f=>f.clave===k)!.monto;
 assert.equal(m('venta_neta'),1000);assert.equal(m('margen_bruto'),1000);assert.equal(m('ebitda_tienda'),1020);assert.equal(m('ebitda'),1020);
 const s=sumarEntradas([e,e]);assert.equal(s.rappiExcedente,80);assert.equal(s.rappiFueraBase,120);assert.equal(s.rappiAjustes,60);
});

test("calcularPL: otros suma comisiones de cobro, faltantes y gastos sin cuenta; EBITDA de tienda y EBITDA", () => {
  const filas = calcularPL(E, [], CTX);
  const f = (c: string) => filas.find((x) => x.clave === c)!;
  assert.equal(f("otros").monto, 500 + 200 + 1300 + 150);
  assert.equal(f("merma").monto, null);
  assert.equal(f("ebitda_tienda").monto, 100000 - (31000 + 20000 + 8000 + 9000 + 4500 + 3000 + 2150 + 5000));
  assert.equal(f("ebitda").monto, f("ebitda_tienda").monto! - 4000);
  assert.equal(f("renta").pct, 0.09);
});

test("metaMonto: %, monto fijo, % de Rappi y plantilla", () => {
  assert.equal(metaMonto({ renglon: "alimento", tipo: "pct", valor: 0.3 }, CTX), 30000);
  assert.equal(metaMonto({ renglon: "renta", tipo: "monto", valor: 30000 }, CTX), 30000);
  assert.equal(metaMonto({ renglon: "agregadores", tipo: "pct_rappi", valor: 0.18 }, CTX), 3600);
  assert.equal(metaMonto({ renglon: "nomina_cocina", tipo: "plantilla", valor: 0 }, CTX), 19000);
});

test("calcularPL con metas: diferencia = real − meta; EBITDA meta = venta − metas", () => {
  const filas = calcularPL(E, [{ renglon: "alimento", tipo: "pct", valor: 0.3 }, { renglon: "renta", tipo: "monto", valor: 30000 }], CTX);
  const ali = filas.find((x) => x.clave === "alimento")!;
  assert.deepEqual([ali.meta, ali.metaPct, ali.diferencia], [30000, 0.3, 1000]);
  assert.equal(filas.find((x) => x.clave === "marketing")!.meta, null);
});

test("venta 0: los % quedan en null (mes sin ventas importadas)", () => {
  const filas = calcularPL({ ...entradaVacia(), gastos: { renta: 1000 } }, [], { ventaNeta: 0, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  assert.equal(filas.find((x) => x.clave === "renta")!.pct, null);
});

test("sumarEntradas: consolidado", () => {
  const s = sumarEntradas([E, { ...E, gastos: { renta: 1000 }, memos: { insumos: 1, inversiones: 0, regalias: 0.1 } }]);
  assert.equal(s.ventaNeta, 200000);
  assert.equal(s.gastos.renta, 10000);
  assert.equal(s.gastos.servicios, 4500);
  assert.equal(s.merma, null);
  assert.equal(s.memos.insumos, 28001);
  assert.equal(s.memos.regalias, 4800.1);
});

test("escalarMetas: solo el monto fijo se reparte por días", () => {
  assert.deepEqual(escalarMetas([
    { renglon: "renta", tipo: "monto", valor: 31000 },
    { renglon: "alimento", tipo: "pct", valor: 0.3 },
    { renglon: "nomina_cocina", tipo: "plantilla", valor: 0 },
  ], 7 / 31), [
    { renglon: "renta", tipo: "monto", valor: 7000 },
    { renglon: "alimento", tipo: "pct", valor: 0.3 },
    { renglon: "nomina_cocina", tipo: "plantilla", valor: 0 },
  ]);
});

test("margen bruto: venta − alimento − merma, con su meta", () => {
  const ctx = { ventaNeta: 1000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } };
  const filas = calcularPL({ ...entradaVacia(), ventaNeta: 1000, alimento: 310, merma: 15 },
    [{ renglon: "alimento", tipo: "pct", valor: 0.3 }, { renglon: "merma", tipo: "pct", valor: 0.02 }], ctx);
  const mb = filas.find((f) => f.clave === "margen_bruto")!;
  assert.deepEqual([mb.tipo, mb.monto, mb.pct, mb.meta, mb.diferencia], ["total", 675, 0.675, 680, -5]);
  const sinMerma = calcularPL({ ...entradaVacia(), ventaNeta: 100, alimento: 30 }, [], { ...ctx, ventaNeta: 100 });
  assert.equal(sinMerma.find((f) => f.clave === "margen_bruto")!.monto, 70);
});

test("meta fija en pesos y 'sin capturar': costo fijo con meta y real en cero", () => {
  const ctx = { ventaNeta: 100000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } };
  const filas = calcularPL({ ...entradaVacia(), ventaNeta: 100000, alimento: 30000, gastos: { servicios: 4000 } }, [
    { renglon: "renta", tipo: "monto", valor: 30000 }, { renglon: "servicios", tipo: "monto", valor: 20000 },
    { renglon: "alimento", tipo: "pct", valor: 0.3 },
  ], ctx);
  const f = (c: string) => filas.find((x) => x.clave === c)!;
  assert.deepEqual([f("renta").metaFija, f("renta").sinCapturar, f("renta").diferencia], [true, true, -30000]);
  assert.deepEqual([f("servicios").metaFija, f("servicios").sinCapturar], [true, false]);
  assert.deepEqual([f("alimento").metaFija, f("alimento").sinCapturar], [false, false]);
  assert.deepEqual([f("marketing").metaFija, f("marketing").sinCapturar], [false, false]);
  assert.deepEqual(avisosSinCapturar(filas), ["Renta sin capturar en este periodo (meta $30,000.00)."]);
});

test("consolidado: una meta que era en % no se vuelve fija; una de monto sí", () => {
  const ctx = { ventaNeta: 150000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } };
  const metas = sumarMetas([
    { metas: [{ renglon: "alimento", tipo: "pct", valor: 0.3 }, { renglon: "renta", tipo: "monto", valor: 30000 }], ctx: { ...ctx, ventaNeta: 100000 } },
    { metas: [{ renglon: "alimento", tipo: "pct", valor: 0.3 }], ctx: { ...ctx, ventaNeta: 50000 } },
  ]);
  const filas = calcularPL({ ...entradaVacia(), ventaNeta: 150000, alimento: 1000 }, metas, ctx);
  assert.equal(filas.find((x) => x.clave === "alimento")!.metaFija, false);
  assert.deepEqual(avisosSinCapturar(filas), ["Renta sin capturar en este periodo (meta $30,000.00)."]);
});


test("P&L por fuente: bruto con IVA, neto sin IVA y costo sin doble resta", () => {
  const dodo = resumenCanalPL([{ fecha: "2026-10-01", total: 116, iva: 16 }],
    [{ fecha: "2026-10-01", importe: 116, importe_sin_descuento: 140 }], 30);
  const rappi = resumenCanalPL([{ fecha: "2026-10-01", total: 232, iva: 32 }],
    [{ fecha: "2026-10-01", importe: 232, importe_sin_descuento: 300 }], 60);
  const e = { ...entradaVacia(), canales: { dodo, rappi }, ventaNeta: 300, alimento: 90 };
  const f = new Map(calcularPL(e, [], { ventaNeta: 300, ventaRappi: 232, plantilla: { cocina: 0, gerencia: 0 } }).map(f => [f.clave, f]));
  // La venta bruta se muestra sin IVA, como la neta: (total − iva)/total de cada día.
  assert.equal(f.get("venta_bruta")!.monto, 379.31);
  assert.equal(f.get("venta_bruta_dodo")!.monto, 120.69);
  assert.equal(f.get("descuentos_venta")!.monto, 79.31);
  assert.equal(f.get("venta_neta_rappi")!.monto, 200);
  assert.equal(f.get("alimento_rappi")!.monto, 60);
  assert.equal(f.get("alimento")!.monto, 90);
  assert.equal(f.get("ebitda")!.monto, 210);
  assert.equal(f.get("margen_bruto")!.monto, 210);
  const suma = sumarEntradas([e, e]);
  assert.deepEqual(suma.canales.rappi, { bruta: 600, brutaSinIva: 517.24, neta: 400, alimento: 120 });
});

test("Venta bruta incompleta: no se inventa; el consolidado conserva sin dato", () => {
  const dodo = resumenCanalPL([{ fecha: "2026-10-01", total: 116, iva: 16 }], [], 0);
  assert.deepEqual(dodo, { bruta: null, brutaSinIva: null, neta: 100, alimento: 0 });
  const e = { ...entradaVacia(), canales: { dodo, rappi: { bruta: 300, brutaSinIva: 258.62, neta: 200, alimento: 60 } } };
  const suma = sumarEntradas([entradaVacia(), e]);
  assert.equal(suma.canales.dodo.bruta, null);
  const filas = calcularPL(suma, [], { ventaNeta: 0, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  const fila = (k: string) => filas.find(f => f.clave === k)!.monto;
  assert.equal(fila("venta_bruta"), null);
  assert.equal(fila("descuentos_venta"), null);
  assert.equal(fila("venta_bruta_dodo"), null);
  assert.equal(fila("venta_bruta_rappi"), 258.62);
  assert.equal(resumenCanalPL([], [], 0).bruta, 0);
  // Un faltante no se compensa con un sobrante en otro día.
  assert.equal(resumenCanalPL([{ fecha: "a", total: 100, iva: 0 }, { fecha: "b", total: 100, iva: 0 }],
    [{ fecha: "a", importe: 90, importe_sin_descuento: 100 }, { fecha: "b", importe: 110, importe_sin_descuento: 120 }], 0).bruta, null);
});


test("brutaSinIva: bruta del día por (total − iva)/total; sin detalle completo queda sin dato", () => {
  const canal = resumenCanalPL([{ fecha: "2026-10-01", total: 116, iva: 16 }],
    [{ fecha: "2026-10-01", importe: 116, importe_sin_descuento: 140 }], 0);
  assert.equal(canal.bruta, 140);
  assert.equal(canal.brutaSinIva, 120.69);
  assert.equal(resumenCanalPL([{ fecha: "2026-10-01", total: 116, iva: 16 }], [], 0).brutaSinIva, null);
  assert.equal(resumenCanalPL([{ fecha: "2026-10-01", total: 0, iva: 0 }], [], 0).brutaSinIva, 0);
  assert.deepEqual(entradaVacia().canales.dodo, { bruta: 0, brutaSinIva: 0, neta: 0, alimento: 0 });
  const e = { ...entradaVacia(), canales: { dodo: canal, rappi: { bruta: 300, brutaSinIva: null, neta: 200, alimento: 60 } } };
  const suma = sumarEntradas([e, e]);
  assert.equal(suma.canales.dodo.brutaSinIva, 241.38);
  assert.equal(suma.canales.rappi.brutaSinIva, null);
  assert.equal(suma.canales.rappi.bruta, 600);
});

test("bruta: tolerancia de $1 y diferencia histórica justificada con productos",()=>{
 const dias=[{fecha:"2026-10-01",total:100,iva:16}];
 const productos=[{fecha:"2026-10-01",importe:80,importe_sin_descuento:120}];
 assert.equal(resumenCanalPL(dias,productos,20).bruta,null);
 assert.equal(resumenCanalPL([{...dias[0],conciliada:true}],productos,20).bruta,120);
 assert.equal(resumenCanalPL([{...dias[0],conciliada:true}],[],20).bruta,null);
 assert.equal(resumenCanalPL(dias,[{...productos[0],importe:99}],20).bruta,120);
 assert.equal(resumenCanalPL(dias,[{...productos[0],importe:98.99}],20).bruta,null);
});


test("merma parcial resta una vez y etiqueta resultados provisionales al consolidar",()=>{
 const e={...entradaVacia(),ventaNeta:1000,alimento:300,merma:40,mermaPendiente:true};
 const suma=sumarEntradas([e,{...entradaVacia(),ventaNeta:1000,alimento:300,merma:0}]);
 assert.equal(suma.merma,40);assert.equal(suma.mermaPendiente,true);
 const f=new Map(calcularPL(suma,[],{ventaNeta:2000,ventaRappi:0,plantilla:{cocina:0,gerencia:0}}).map(f=>[f.clave,f]));
 assert.equal(f.get("margen_bruto")!.monto,1360);assert.equal(f.get("ebitda")!.monto,1360);
 assert.match(f.get("ebitda")!.nombre,/provisional/);assert.match(f.get("merma")!.nombre,/parcial/);
});

test("Shared Services es un gasto de tienda: baja el EBITDA de tienda y se suma en el consolidado", () => {
  const base = { ...entradaVacia(), ventaNeta: 1000 };
  const sin = calcularPL(base, [], { ventaNeta: 1000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  const con = calcularPL({ ...base, sharedServices: 25 }, [], { ventaNeta: 1000, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  const f = (fs: typeof sin, c: string) => fs.find((x) => x.clave === c)!.monto;
  assert.equal(f(con, "shared_services"), 25);
  assert.equal(f(sin, "ebitda_tienda")! - f(con, "ebitda_tienda")!, 25);
  assert.equal(sumarEntradas([{ ...base, sharedServices: 25 }, { ...base, sharedServices: 10.5 }, base]).sharedServices, 35.5);
});
test("Uber Eats: su venta entra a la bruta y a la neta por canal; el consolidado la suma solo donde existe", () => {
  const ctx = { ventaNeta: 400, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } };
  const e: EntradaPL = { ...entradaVacia(), ventaNeta: 400, canales: {
    dodo: { bruta: 140, brutaSinIva: 120.69, neta: 100, alimento: 30 }, rappi: { bruta: 300, brutaSinIva: 258.62, neta: 200, alimento: 60 },
    uber: { bruta: 116, brutaSinIva: 100, neta: 100, alimento: 0, pedidos: 1 } } };
  const filas = calcularPL(e, [], ctx), f = (k: string) => filas.find((x) => x.clave === k)!.monto;
  assert.equal(f("venta_bruta"), 479.31);
  assert.equal(f("venta_bruta_uber"), 100);
  assert.equal(f("venta_neta_uber"), 100);
  assert.equal(f("descuentos_venta"), 79.31, "Uber no agrega descuento: su venta es el subtotal");
  const suma = sumarEntradas([e, { ...entradaVacia(), uberComision: 5, uberPromo: 2 }, { ...e, uberComision: 10 }]);
  assert.deepEqual(suma.canales.uber, { bruta: 232, brutaSinIva: 200, neta: 200, alimento: 0, pedidos: 2 });
  assert.equal(suma.uberComision, 15); assert.equal(suma.uberPromo, 2);
  assert.equal(sumarEntradas([entradaVacia()]).canales.uber, undefined);
});
