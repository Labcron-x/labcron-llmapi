// Aviso si el panel no carga (caché vieja, router reiniciando o compilación incompleta). Archivo aparte: la CSP
// solo permite scripts del mismo origen.
(function () {
  var aviso = document.getElementById('labcron-aviso')
  var root = document.getElementById('root')
  function mostrar() { if (!root.hasChildNodes()) aviso.style.display = 'flex' }
  document.getElementById('labcron-recargar').onclick = function () {
    var u = new URL(location.href); u.searchParams.set('v', Date.now()); location.replace(u)
  }
  window.addEventListener('error', function (e) {
    if (e.target && (e.target.tagName === 'SCRIPT' || e.target.tagName === 'LINK')) setTimeout(mostrar, 1500)
  }, true)
  setTimeout(mostrar, 10000)
  new MutationObserver(function () { if (root.hasChildNodes()) aviso.style.display = 'none' }).observe(root, { childList: true })
})()
