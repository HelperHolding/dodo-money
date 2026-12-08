// Share de Rappi contra POS para Ventas → Rappi: POS es la venta de Dodo IS sin el agregador (que es Rappi capturado ahí).
export type VentaDiaSucursal = {sucursal_id:string;fecha:string;total:number};
export type ShareRappiPos = {pos:number;rappi:number;full:number;turbo:number;share:number|null};

const centavos=(n:number)=>Math.round(n*100);

/**
 * Rappi y Turbo vienen ya calculados por la página (con IVA). POS = venta de Dodo IS del periodo menos el agregador de
 * la misma sucursal y día, sin bajar de cero. Full service = Rappi sin Turbo. Share = Rappi ÷ (Rappi + POS).
 */
export function shareRappiPos({rappi,turbo,dodo,agregador}:{rappi:number;turbo:number;dodo:readonly VentaDiaSucursal[];agregador:readonly VentaDiaSucursal[]}):ShareRappiPos{
  const agr=new Map<string,number>();
  for(const a of agregador){const k=`${a.sucursal_id}|${a.fecha}`;agr.set(k,(agr.get(k)??0)+centavos(Number(a.total)));}
  let pos=0;
  for(const d of dodo)pos+=Math.max(0,centavos(Number(d.total))-(agr.get(`${d.sucursal_id}|${d.fecha}`)??0));
  const r=Math.max(0,centavos(rappi)),t=Math.min(r,Math.max(0,centavos(turbo)));
  return {pos:pos/100,rappi:r/100,full:(r-t)/100,turbo:t/100,share:r+pos>0?r/(r+pos):null};
}
