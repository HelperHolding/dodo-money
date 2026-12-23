// @ts-expect-error El ejecutor nativo de pruebas de Node necesita la extensión .ts.
import { publica } from "./ruta.ts";

/**
 * A dónde regresa un Server Action después de guardar.
 * Si la página ya está activa, el router de Next agrega `/dodopizza`. Si el formulario se envía antes (o sin JavaScript),
 * Next manda el `Location` tal cual, sin prefijo, y helperholding.com responde 404: ahí hay que ponerlo.
 */
export function destinoRegreso(ruta: string, conRouter: boolean): string {
  return conRouter ? ruta : publica(ruta);
}
