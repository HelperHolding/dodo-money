/** Canales de venta del Menú Dodo; el orden es el de las pantallas. */
export const CANALES=[
 {clave:"tienda",nombre:"Tienda",comision:"pos",conVentas:true},
 {clave:"entrega",nombre:"Entrega propia",comision:"pos",conVentas:true},
 {clave:"rappi",nombre:"Rappi Full Service",comision:"rappi_pct",conVentas:true},
 {clave:"rappi_turbo",nombre:"Rappi Turbo",comision:"rappi_pct",conVentas:true},
 {clave:"didi",nombre:"DiDi",comision:"didi_pct",conVentas:false},
 {clave:"uber",nombre:"Uber Eats",comision:"uber_pct",conVentas:false},
] as const;
export type Canal=typeof CANALES[number]["clave"];
export type FuenteComision=typeof CANALES[number]["comision"];
export const esCanal=(x:unknown):x is Canal=>CANALES.some(c=>c.clave===x);
export const nombreCanal=(c:Canal)=>CANALES.find(x=>x.clave===c)!.nombre;
