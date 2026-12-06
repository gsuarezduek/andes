/**
 * Pasa el Markdown que a veces escribe el modelo al formato de WhatsApp antes
 * de mandar la respuesta: WhatsApp marca la negrita con un solo asterisco
 * (`*texto*`) y no tiene títulos, así que `**texto**` se vería con los
 * asteriscos dobles y `## Título` con los numerales. Pura, testeada.
 */
export function toWhatsAppFormat(text: string): string {
  return (
    text
      // Títulos: "# Algo", "### Algo" al principio de una línea → "Algo".
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, "$1")
      // Negrita de Markdown → negrita de WhatsApp. Exige texto pegado a los
      // asteriscos, como Markdown, para no tocar un "**" suelto.
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "*$1*")
  );
}
