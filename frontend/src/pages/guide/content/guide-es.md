## {#welcome} Te damos la bienvenida a Voxis

Voxis convierte el audio en transcripciones que puedes buscar y en resúmenes hechos con IA. También puedes exportar tu trabajo y conectar otras herramientas mediante la API o MCP.

Voxis se publica bajo la licencia AGPL-3.0-only. Elige **Descargar el código fuente** en la página de inicio para obtener el código fuente de esta instalación. Abre **Términos y licencia** para leer la licencia.

Tu organización ejecuta Voxis en su propio servidor. Para hacer una transcripción, el servidor envía tu audio a Speechmatics, un servicio de transcripción en la nube, con la cuenta de Speechmatics de tu organización. Envía el audio con un nombre de archivo genérico, no con el nombre original. Después, Voxis le pide a Speechmatics que elimine su copia del trabajo.

Tu administrador puede elegir otro servicio de transcripción. Con el contenedor local de Speechmatics, tu audio se queda en los servidores de tu organización. Con Microsoft MAI-Transcribe, tu audio va al servicio de Microsoft. Pregunta a tu administrador cuál usa esta instalación.

Los resúmenes los escribe un modelo de IA Gemma que tu organización ejecuta por su cuenta. Tu transcripción solo se envía a ese modelo.

Voxis cifra el audio, las transcripciones y los resúmenes que guarda. Los datos de los archivos, como los nombres y los títulos, y los datos de las cuentas se guardan sin ese cifrado. Quienes administran el servidor pueden acceder a tus datos, así que usa Voxis solo si confías en ellos.

## {#sign-in} Inicio de sesión y seguridad de la cuenta

Tu instalación usa el realm de Keycloak incluido, `voxis-oss`, y el cliente `voxis-oss-web`. Para iniciar sesión hace falta HTTPS o localhost, porque se usa PKCE con S256.

- Pide a tu administrador que cree tu cuenta y le dé acceso a Voxis.
- Si puedes iniciar sesión pero ves un mensaje que te pide contactar con tu administrador, tu cuenta todavía no tiene acceso. Tu administrador puede resolverlo en Keycloak.
- Cambia tu contraseña y la autenticación multifactor en la consola de cuenta de Keycloak.
- Voxis no ofrece registro por cuenta propia, inicio de sesión con redes sociales, verificación de correo ni eliminación de la cuenta. Pídeselo a tu administrador.

## {#upload} Subir audio

Elige **Subir** en **Inicio**, o haz clic en **Nueva transcripción** en el menú de la izquierda. Arrastra un archivo de audio a la ventana o búscalo en tu equipo. Voxis acepta los formatos de audio habituales: .mp3, .wav, .m4a, .ogg, .flac, .webm, .aac y .opus.

Mientras se sube un archivo, su fila muestra una pequeña secuencia de pasos e indica el actual: **Subiendo**, **Cifrando**, **Buscando malware** y, por último, **Listo**. Si tu organización no usa el análisis de malware, ese paso no aparece.

Cuando el archivo esté listo, abre su página y haz clic en **Transcribir**.

1. Elige los idiomas que esperas oír o déjalo en automático. Automático es una opción segura: en cualquier caso, la transcripción sigue lo que realmente se dice en el audio.
2. Usa **Distinguir a los hablantes** para elegir si Voxis identifica a cada hablante.
3. Si sabes cuántas personas hablan en la grabación, indica el **Número de hablantes**. Ayuda sobre todo cuando solo hablan una o dos personas. Déjalo en **Detección automática** si no estás seguro. Un número equivocado empeora la separación de hablantes en lugar de mejorarla.
4. Si aparece la opción, activa **Mejorar audio** para limpiar el ruido de fondo antes de transcribir.

Cuando tengas una transcripción terminada, Inicio muestra **Última sesión**: la sesión terminada más reciente de tu organización, con su título, su duración, el número de hablantes y los resúmenes que ya están listos. Haz clic en **Abrir** para ir a ella.

En la biblioteca puedes editar los datos de los archivos, abrir el lector, buscar en el audio y en las transcripciones, y eliminar los archivos que te pertenecen. Cuando buscas en el contenido de las transcripciones, Voxis revisa las transcripciones terminadas por páginas de tamaño limitado. Cuando aparezca **Cargar más coincidencias de transcripciones**, úsalo para seguir buscando en transcripciones terminadas más antiguas.

Para buscar desde cualquier lugar, pulsa Ctrl+K (⌘K en un Mac). Primero muestra los títulos y archivos que coinciden y después las palabras encontradas en tus transcripciones más recientes. Si no aparece nada, elige **Buscar en la Biblioteca** para revisar también las transcripciones más antiguas.

Eliminar un archivo es definitivo. Se borran del servidor el audio, sus transcripciones y resúmenes, y su nombre, título y descripción. No se puede deshacer. Las copias que haya en las copias de seguridad existentes de tu organización se conservan hasta que se eliminen esas copias de seguridad.

Voxis no ofrece diccionarios personalizados ni paquetes de vocabulario.

[[screenshot:dashboard-capture|Inicio de Voxis con las opciones de grabar o subir]]

[[screenshot:library-search|Una búsqueda en la biblioteca de Voxis con coincidencias en el contenido de las transcripciones y el control para seguir buscando]]

## {#record} Grabar y recuperar

Para grabar una conversación en directo, haz clic en **Grabar** en **Inicio**. Te lleva a la página de grabación. La página ocupa toda la pantalla, para que nada te interrumpa mientras grabas. **Cancelar**, arriba a la derecha, te devuelve a donde estabas.

1. En **Fuente de captura**, elige qué grabar: **Micrófono** para grabar solo tu micrófono, o **Audio de la reunión** para grabar tu micrófono más el audio de una reunión en línea. **Audio de la reunión** solo funciona en Chrome o Edge en un equipo de escritorio. En Firefox, Safari y los teléfonos aparece desactivado, y Voxis graba solo tu micrófono.
2. En **Micrófono**, comprueba el micrófono que aparece. Si tienes más de uno, elige el correcto en la lista.
3. Para comprobar que Voxis te oye, haz clic en **Probar micrófono** y habla. Verás **Te oímos bien** o **Aún no hay sonido. Revisa el micrófono.** Este paso es opcional y durante la prueba no se graba nada.
4. Haz clic en **Iniciar grabación**.
5. Si elegiste el audio de la reunión, Voxis te pide primero que confirmes que tienes el consentimiento. Después tu navegador te pregunta qué compartir. Asegúrate de que todos en la reunión sepan que se está grabando.

Para grabar una reunión en línea, usa Chrome o Edge en un equipo de escritorio. En Firefox, Safari y los teléfonos, Voxis solo puede grabar tu micrófono.

- Si la reunión se hace en el navegador (Teams, Zoom o Google Meet en la web), comparte la pestaña de esa reunión y deja activada la opción de compartir el audio de la pestaña.
- Si usas la aplicación de Zoom o de Teams, comparte toda la pantalla y activa la opción de compartir el audio del sistema. Viene desactivada hasta que la actives. En Mac esto requiere macOS 14.2 o posterior, y macOS pide una sola vez permiso para grabar el audio del sistema.
- Deja que la reunión suene por el altavoz o los auriculares predeterminados de tu equipo. Voxis no puede oír el audio que la aplicación de la reunión envía a otro dispositivo.
- Usa auriculares si puedes. Con altavoces, tu micrófono vuelve a captar a los demás.
- Si Voxis no oye nada de la reunión durante un minuto, te avisa en la página de grabación y en el título de la pestaña del navegador. Si tu micrófono se desconecta, por ejemplo cuando unos auriculares Bluetooth pierden la conexión, Voxis cambia a otro micrófono y sigue grabando.
- Si dejas de compartir en el navegador, la grabación termina y se guarda. Si se corta internet, Voxis sigue grabando y envía el audio cuando vuelve la conexión.

Puedes hacer clic en **Pausar** en cualquier momento y después en **Reanudar** cuando quieras continuar. Haz clic en **Detener**, el botón principal, cuando termines. **Detener** se activa un par de segundos después de empezar.

Si tu equipo falla o se cierra la pestaña del navegador durante la grabación, no se pierde nada. La próxima vez que abras la página de grabación, Voxis te ofrece **Recuperar** lo que se guardó o **Descartar** la grabación.

Hasta que se suben, los fragmentos de tu grabación se guardan en este navegador. Están cifrados, pero la clave se guarda en el mismo navegador, así que esto solo impide miradas casuales. Cuando cierras sesión, Voxis los borra. Si aún quedan fragmentos sin subir, primero te avisa. También se borran cuando otra persona inicia sesión en este navegador. En un equipo compartido, deja que termine la subida y luego cierra sesión.

Si tu administrador ha configurado un plazo de conservación de grabaciones, el audio de las grabaciones hechas en el navegador se elimina para siempre al terminar ese plazo. La transcripción y los resúmenes se conservan.

Si una transcripción falla, su tarjeta de actividad muestra una categoría de error segura. Abre el elemento, revisa el ajuste del proveedor si corresponde y vuelve a intentarlo.

La imagen de abajo es un ejemplo controlado con datos sintéticos. Ilustra la tarjeta de error, no un incidente real del servicio.

[[screenshot:activity-failure|Una tarjeta de actividad controlada de Voxis con un mensaje seguro de error de transcripción]]

[[screenshot:record|La página de grabación antes de empezar, con la fuente de captura, el micrófono y el botón de inicio]]

## {#summaries} Leer resúmenes y exportar

El lector muestra la transcripción, los hablantes y tus resúmenes. En una pantalla ancha, tus resúmenes aparecen junto a la transcripción, en **Resúmenes**. En una pantalla más pequeña o en un teléfono, abre la pestaña **Resúmenes**. Hay cuatro, uno por botón:

- **Resumen** — de qué trató la conversación.
- **Puntos clave** — los datos importantes.
- **Tareas** — quién debe hacer qué.
- **Preguntas y respuestas** — las preguntas planteadas y cómo se respondieron.

No se escribe nada hasta que lo pides. El modelo local Gemma escribe cada resumen a partir del conjunto público de instrucciones que ha configurado tu administrador.

Un botón cuyo resumen está listo no lleva ninguna marca. Los demás llevan un pequeño indicador: un círculo vacío para **Sin generar**, un círculo giratorio para **Generando…** y un punto rojo para **Error**. Abre uno que esté vacío y verás un solo botón, por ejemplo **Generar Resumen**. Haz clic en él y solo se genera ese resumen. Para generar de una vez todos los pendientes, haz clic en **Generar todo**, encima de los resúmenes. Para reemplazar un resumen que ya tienes, ábrelo y haz clic en **Regenerar**, en la fila de herramientas bajo su texto.

También puedes darles a tus resúmenes un enfoque profesional. Bajo **Generar todo** está **Estilo de resumen**, con siete opciones: **General**, **Legal**, **Análisis de inversiones**, **Periodismo**, **Negociación**, **Comité de decisión** e **Investigación**. Como dice la línea de debajo, el estilo se aplica al siguiente resumen que generes, sea cual sea el botón en el que hagas clic a continuación: **Generar Resumen**, **Generar todo** o **Regenerar**. Si no ves esta opción, no está activada en tu cuenta. También puedes fijar tu estilo habitual una sola vez, en **Ajustes**, en **Resúmenes y exportación**. Los resúmenes para casos críticos están desactivados salvo que tu administrador los active.

Puedes exportar en PDF, DOCX y JSON. La exportación a PDF no admite de forma fiable la escritura china, japonesa ni coreana; para esas escrituras usa DOCX o JSON. La exportación BAP es opcional y está desactivada salvo que el operador la active.

Para guardar una copia de tu propio trabajo, descarga el audio y exporta cada transcripción y cada resumen. También puedes usar una clave API o las herramientas MCP para obtener muchos elementos a la vez.

[[screenshot:reader|El lector de transcripciones de Voxis]]

[[screenshot:briefings|La columna Resúmenes con sus cuatro botones y un resumen abierto]]

## {#admin} Administración, API y MCP

Los administradores pueden consultar el estado del servicio, fijar el plazo de conservación de las grabaciones y editar las instrucciones públicas de presentación de Gemma. El nombre del modelo en uso, el entorno de ejecución, la revisión, la cuantización y los datos de uso disponibles aparecen en el área de administración cuando el servidor los informa. Esta edición no aplica cuotas de almacenamiento.

Para conectar otra herramienta, crea una clave API: abre **Ajustes**, luego **Claves API** y luego **Crear clave API**. Ponle a la clave el nombre de la herramienta, desmarca los permisos que no necesite y elige cuánto debe durar: mejor 90 días que sin caducidad. Voxis te muestra la clave una sola vez, junto con un texto de configuración listo para varias herramientas. Las herramientas compatibles con MCP se conectan a tu dirección de Voxis seguida de /mcp, por ejemplo `https://your-voxis-address/mcp`.

Una clave necesita **Lectura de resúmenes** para ver los resúmenes. Sin ese permiso, al exportar una transcripción obtienes solo el texto, y la exportación BAP se rechaza.

Trata esta clave como la llave de tu casa. Cualquiera que la tenga puede leer tus transcripciones. Si alguna vez pierdes una clave o la compartes por error, haz clic en **Revocar** en ella y crea una nueva.

Las claves API y las herramientas MCP siguen las mismas reglas de organización y propiedad que la aplicación. No pongas las claves en el código del navegador y compártelas solo con herramientas de confianza. Una clave deja de funcionar aproximadamente un minuto después de que su propietario se desactive o pierda el acceso.
