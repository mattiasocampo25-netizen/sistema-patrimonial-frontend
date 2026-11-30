# Impresión de etiquetas QR en Brother QL-800

SIGEP imprime en la QL-800 conectada por USB a la PC donde se abre la web. Usa
Brother b-PAC 3.4, su extensión para Firefox/Chrome/Edge y una plantilla de
P-touch Editor para rollos DK-1201 de 29 × 90 mm. El servidor de Vercel no
accede a la impresora.

## Preparación de cada PC

1. Instalar el controlador de Brother QL-800 y el componente b-PAC compatible
   con el navegador. La descarga oficial está en
   <https://support.brother.com/g/s/es/dev/en/bpac/download/index.html>.
2. Instalar y activar la extensión Brother b-PAC. Para Firefox, el SDK incluye
   `Redist/Extensions/bpac.xpi`.
3. Descargar `public/templates/ql800-dk1201.lbx` desde el botón del modal de
   SIGEP o copiarlo a una ubicación estable en esa PC.
4. En Inventario, abrir el QR de un bien, pegar la ruta completa de la plantilla
   local y pulsar **Imprimir etiqueta**. La ruta se guarda en el almacenamiento
   local de ese navegador; no se envía a Supabase.
5. Comprobar que la etiqueta salió y que el QR abre la ficha correcta. Solo
   entonces pulsar **Confirmar que la etiqueta salió correctamente** para
   actualizar `hasQR`.

La plantilla contiene un objeto de código QR denominado `QRBien`. Su URL de
muestra es reemplazada por `/?id=<UUID del bien>` antes de cada impresión. La
vista previa PNG del modal tiene otro diseño y no representa la plantilla de
P-touch. Descargar PNG o ZIP no cambia el estado `hasQR`.

`public/vendor/bpac.js` es el módulo original de Brother, copiado sin cambios
de `Brother bPAC3 SDK/Redist/Extensions/bpac.js` versión 3.4.0170.
