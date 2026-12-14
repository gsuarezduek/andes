/**
 * Estilo del botón «Hecha» de las tareas del Home y de la Agenda: con borde y
 * tilde para que se lea como botón, y al pasar el mouse (o al tocarlo) se
 * pinta de verde, así se nota que el click la marca hecha.
 */
export const TASK_DONE_BUTTON_CLASS =
  "group inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-600/40 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:border-emerald-600 hover:bg-emerald-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 active:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-white dark:disabled:hover:text-emerald-400";

export const TASK_DONE_TITLE = "Marcar la tarea como hecha";
