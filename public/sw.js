/* Pendente-TV — o "carteiro" da notificação do celular (vistoria nova).
   Só recebe o aviso que o robô manda e mostra; tocar abre as vistorias.
   NÃO guarda página nenhuma (sem "fetch"): o site continua vindo sempre
   da internet, e uma versão velha nunca fica presa no celular. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Vistoria nova", {
    body: d.corpo || "", tag: d.tag || "vistoria", renotify: true,
    icon: "/icone-192.png", badge: "/icone-badge.png", vibrate: [200, 100, 200],
    data: { url: d.url || "/?vistoria=1" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/?vistoria=1";
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of abertas) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); c.postMessage({ abrir: "vistoria" }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
