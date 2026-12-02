# Dominio, DNS, SSL y CDN

Dominio **ayacuchomarket.com**, comprado y gestionado en **Cloudflare Registrar** (criterio 9).

| Nombre                      | Qué sirve                           | Proveedor |
| --------------------------- | ----------------------------------- | --------- |
| `ayacuchomarket.com` (apex) | Redirige a `www` (308)              | Vercel    |
| `www.ayacuchomarket.com`    | Web (Next.js PWA)                   | Vercel    |
| `api.ayacuchomarket.com`    | API NestJS (`/health`, `/api/v1/*`) | Render    |

## Registros DNS (zona en Cloudflare)

| Tipo    | Nombre | Destino                                                                     | Notas                                                           |
| ------- | ------ | --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `A`     | `@`    | IP de Vercel que indica _Settings → Domains_ (históricamente `76.76.21.21`) | Un `A` en el apex: el apex no admite `CNAME` salvo _flattening_ |
| `CNAME` | `www`  | `cname.vercel-dns.com` (o el valor que muestre Vercel)                      |                                                                 |
| `CNAME` | `api`  | `<servicio>.onrender.com` (el host del servicio `mercado-api` en Render)    |                                                                 |

- Los valores exactos los dan **Vercel** (_Project → Settings → Domains_) y **Render** (_Service → Settings → Custom
  Domains_); si difieren de esta tabla, mandan ellos.
- En Cloudflare, estos tres registros deben estar en **"Solo DNS"** (nube gris), no con proxy (nube naranja): así
  Vercel y Render ven al cliente real y emiten sus propios certificados sin conflicto. Verificado en las capturas de [`evidencias/dominio/`](evidencias/dominio/README.md);
  captura `01-cloudflare-dns.png` (los tres registros figuran como «DNS only»).

## SSL / TLS

- **Automático y sin costo**: Vercel (para `ayacuchomarket.com` y `www`) y Render (para `api`) emiten y renuevan
  certificados Let's Encrypt cuando el DNS apunta a ellos. No se sube ni se gestiona ningún certificado a mano.
- HTTPS obligatorio: HTTP se redirige a HTTPS en ambos. La cookie de refresh es `Secure` en producción (`COOKIE_SECURE=true`).
- Si Cloudflare estuviera con proxy, el modo SSL tendría que ser _Full (strict)_; con "Solo DNS" no interviene.

## Redirección apex → www (308)

Vercel → _Domains_: `ayacuchomarket.com` configurado como **Redirect to `www.ayacuchomarket.com`** con código **308**
(redirección permanente que conserva el método HTTP; los buscadores la tratan como definitiva). El dominio
canónico es `www`. Comprobación:

```powershell
curl.exe -sI https://ayacuchomarket.com | Select-String "HTTP|location"
# HTTP/2 308
# location: https://www.ayacuchomarket.com/
```

## CDN

- **Web:** el CDN/Edge de Vercel sirve estáticos, imágenes y HTML prerrenderizado desde la ubicación más cercana al
  usuario. Es el CDN del criterio 8; no hay que configurar nada más.
- **API:** Render **no** tiene CDN. La caché del catálogo es de la aplicación (Redis, 60 s; ver [`cache.md`](cache.md)).
  Las respuestas públicas llevan `Cache-Control: public, s-maxage=60`, útil si algún día se pone un CDN delante de
  `api.ayacuchomarket.com`. Hoy el proxy de Vercel (`/api/*`) tiene el caché de reescrituras desactivado a propósito.

## Qué depende de este dominio en la configuración

| Variable                   | Dónde  | Valor                                                                                            |
| -------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| `APP_WEB_URL`              | Render | `https://www.ayacuchomarket.com` (enlaces de correo; comprobación de `Origin` en refresh/logout) |
| `CORS_ORIGINS`             | Render | `https://www.ayacuchomarket.com` (sin barra final)                                               |
| `API_ORIGIN`               | Vercel | `https://api.ayacuchomarket.com` (destino del `proxy.ts`)                                        |
| `ORIGIN_SECRET`            | Ambos  | El mismo valor (≥ 32 caracteres)                                                                 |
| `MP_NOTIFICATION_URL`      | Render | `https://api.ayacuchomarket.com/api/v1/payments/webhook`                                         |
| `FRONT_URL_PAGO_RESULTADO` | Render | `https://www.ayacuchomarket.com/pedidos`                                                         |

Ver [`despliegue.md`](despliegue.md) para el detalle de cada variable.

## Comprobaciones

```powershell
nslookup ayacuchomarket.com
nslookup www.ayacuchomarket.com
nslookup api.ayacuchomarket.com
curl.exe -sI https://www.ayacuchomarket.com        # 200, certificado válido
curl.exe -s  https://api.ayacuchomarket.com/health # {"status":"ok"}
```
