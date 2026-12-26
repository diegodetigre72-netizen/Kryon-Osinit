# KRYON OSINT MOTOR · Tavily

Motor para buscar fuentes públicas en la web y devolver resultados ordenados por módulos para la consola Kryon OSINT.

## Puesta en marcha

1. Subir esta carpeta a un repositorio de GitHub.
2. En Render crear un Web Service conectado a ese repositorio.
3. En Render, en Environment, agregar la variable `TAVILY_API_KEY` con tu clave de Tavily.
4. Abrir la URL de Render. Debe responder que KRYON OSINT MOTOR está vivo y que la API está configurada.
5. Probar una búsqueda:

`/buscar?nombre=Nombre%20Apellido&extra=Ciudad`

6. Abrir la consola HTML y pegar la URL del motor.

## Créditos

Cada búsqueda completa hace 4 consultas básicas a Tavily. Con 1.000 créditos mensuales alcanza para unas 250 búsquedas completas.

## Alcance

Ordena resultados públicos con su fuente. No busca contraseñas, datos privados, IP domiciliaria ni ubicación en tiempo real.
