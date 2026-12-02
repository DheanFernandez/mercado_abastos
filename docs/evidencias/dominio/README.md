# Evidencia del criterio 10: dominio, DNS y CDN

Capturas tomadas el 2026-12-01 para el dominio **ayacuchomarket.com**. Explicación completa de la configuración en
[`docs/dominio-dns-cdn.md`](../../dominio-dns-cdn.md).

**Resumen:** el dominio se compró y se gestiona en **Cloudflare**, que se usa como **registrador y DNS** (sin proxy). La web
(`www`) la sirve **Vercel**, cuya **red Edge** es la CDN; la API (`api`) la sirve **Render**, que no tiene CDN. Los
certificados HTTPS los emiten Vercel y Render automáticamente.

| Archivo                                                      | Qué muestra                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`01-cloudflare-dns.png`](01-cloudflare-dns.png)             | Cloudflare → DNS → Records de `ayacuchomarket.com` (plan free): 3 registros, todos con _Proxy status_ **DNS only** (nube gris): un `CNAME` del apex (`@`) hacia Vercel, con _CNAME flattening_ de Cloudflare, un `CNAME` `api` hacia `mercado-api…onrender.com` (Render) y un `CNAME` `www` hacia un host de Vercel |
| [`02-vercel-domains.png`](02-vercel-domains.png)             | Vercel → proyecto `mercado-abastos` → Domains: `ayacuchomarket.com` con redirección **308** a `www.ayacuchomarket.com`, `www.ayacuchomarket.com` en _Production_ y `mercado-abastos.vercel.app`, los tres con la verificación en azul                                                                               |
| [`03-render-custom-domain.png`](03-render-custom-domain.png) | Render → servicio `mercado-api` → Settings → Custom Domains: `api.ayacuchomarket.com` con _Verified status_ **Verified** y _Certificate status_ **Certificate Issued**. El subdominio `onrender.com` del servicio sigue habilitado                                                                                  |
| [`04-cdn-headers.png`](04-cdn-headers.png)                   | Chrome DevTools → Network → cabeceras de respuesta de `www.ayacuchomarket.com`: `Server: Vercel`, `X-Vercel-Cache: HIT` (la respuesta salió de la caché de la red Edge de Vercel), `X-Vercel-Id: gru1::…` (nodo Edge de São Paulo) y `Strict-Transport-Security: max-age=63072000`                                  |

## Qué demuestra cada criterio

- **Dominio:** `ayacuchomarket.com` registrado en Cloudflare.
- **DNS:** tres registros en la zona de Cloudflare (`CNAME @`, `CNAME www`, `CNAME api`) que apuntan a Vercel y Render.
- **HTTPS/SSL:** certificado emitido en Render (captura 03) y HSTS servido por Vercel (captura 04); no se gestiona ningún
  certificado a mano.
- **CDN:** la **red Edge de Vercel** sirve la web desde caché (`X-Vercel-Cache: HIT`). Cloudflare **no** actúa de CDN ni de
  proxy en este proyecto (registros en «DNS only»), y la API en Render no tiene CDN.

## Notas

- La captura 01 muestra el aviso de Cloudflare «Email cannot reach @ayacuchomarket.com addresses»: el dominio no tiene
  registros MX (no se recibe correo en ese dominio).
