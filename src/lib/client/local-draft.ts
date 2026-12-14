/**
 * Borradores de texto en este navegador (localStorage), para que lo escrito
 * sobreviva a una recarga: un deploy (ver `AutoRefresh`), un error, cerrar la
 * pestaña o irse de la pantalla y volver. Las claves empiezan con `andes:`.
 * localStorage puede fallar (modo privado, cuota llena): sin borrador, la
 * pantalla sigue andando igual.
 */
export function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** Guarda el borrador, o lo borra si quedó vacío. */
export function writeDraft(key: string, value: string) {
  try {
    if (value.trim()) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // sin borrador local
  }
}
