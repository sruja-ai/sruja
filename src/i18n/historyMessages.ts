import { addMessages } from './catalog.ts'

// The text of Version history. It loads with that dialog, which nobody needs at startup, so it does not count against
// the size of the first load.
export const historyEnMessages = {
  'history.numberedLabel': '{label} (#{number})',
  'history.labelWithDate': '{label} · {date}',
  'history.labelWithSource': '{label} ({source})',
  'history.badgeAutomatic': 'Automatic',
  'history.badgeBackup': 'Backup',
  'history.savedNotice': 'Saved “{label}” in this browser.',
  'history.saveError': 'Could not save this version. Check available browser storage and try again.',
  'history.editRoute.phoneOverview': 'To save or restore a version, choose Diagram at the top, then open More and choose Edit diagram.',
  'history.editRoute.phoneCanvas': 'To save or restore a version, open More and choose Edit diagram.',
  'history.editRoute.desktopOverview': 'To save or restore a version, choose Diagram at the top, then Edit diagram in the toolbar.',
  'history.editRoute.desktopCanvas': 'To save or restore a version, choose Edit diagram in the toolbar.',
  'history.readOnlyUnavailable': 'Editing is unavailable right now, so versions cannot be saved or restored here.',
  'history.single.loading': 'Checking for published team versions…',
  'history.single.editable': 'Only one version exists so far. Save a named version above, or edit the diagram to start automatic history.',
  'history.single.viewOnly': 'Only one version exists so far. Switch to editing to save a version or make changes so you can compare them.',
  'history.single.publishedUnknown': 'Only the current copy is available here. Published team versions have not loaded, so there may be more.',
  'history.single.unavailable': 'Only one version exists so far. Editing is unavailable right now, so another version cannot be saved here.',
  'history.restore.confirmTitle': 'Restore “{label}”?',
  'history.restore.effect': 'What this does to your current copy:',
  'history.restore.flowsChanged': 'Flows changed',
  'history.restore.nothingChanges': 'Nothing. It matches this version.',
  'history.restore.otherChanged': 'Other details changed',
  'history.restore.note': 'This replaces the drawing, comments and review records in this diagram. We’ll save the current copy first. Published versions stay unchanged.',
  'history.restore.decisionsChanged': 'Decisions changed',
  'history.restore.policiesChanged': 'Policies changed',
} as const

export type HistoryMessageKey = keyof typeof historyEnMessages

export const historyEsMessages: Record<HistoryMessageKey, string> = {
  'history.numberedLabel': '{label} (#{number})',
  'history.labelWithDate': '{label} · {date}',
  'history.labelWithSource': '{label} ({source})',
  'history.badgeAutomatic': 'Automático',
  'history.badgeBackup': 'Respaldo',
  'history.savedNotice': 'Guardada “{label}” en este navegador.',
  'history.saveError': 'No se pudo guardar esta versión. Revisa el almacenamiento disponible del navegador e inténtalo de nuevo.',
  'history.editRoute.phoneOverview': 'Para guardar o restaurar una versión, elige Diagram arriba, después abre More y elige Edit diagram.',
  'history.editRoute.phoneCanvas': 'Para guardar o restaurar una versión, abre More y elige Edit diagram.',
  'history.editRoute.desktopOverview': 'Para guardar o restaurar una versión, elige Diagram arriba y luego Edit diagram en la barra.',
  'history.editRoute.desktopCanvas': 'Para guardar o restaurar una versión, elige Edit diagram en la barra.',
  'history.readOnlyUnavailable': 'La edición no está disponible ahora mismo, así que no se pueden guardar ni restaurar versiones desde aquí.',
  'history.single.loading': 'Buscando versiones publicadas del equipo…',
  'history.single.editable': 'Solo hay una versión por ahora. Guarda una versión con nombre arriba o edita el diagrama para empezar el historial automático.',
  'history.single.viewOnly': 'Solo hay una versión por ahora. Activa la edición para guardar una versión o hacer cambios y poder compararlos.',
  'history.single.publishedUnknown': 'Aquí solo está disponible la copia actual. Las versiones publicadas del equipo no se han cargado, así que puede haber más.',
  'history.single.unavailable': 'Solo hay una versión por ahora. La edición no está disponible ahora mismo, así que aquí no se puede guardar otra versión.',
  'history.restore.confirmTitle': '¿Restaurar “{label}”?',
  'history.restore.effect': 'Qué cambia en tu copia actual:',
  'history.restore.flowsChanged': 'Cambiaron los flujos',
  'history.restore.nothingChanges': 'Nada. Ya coincide con esta versión.',
  'history.restore.otherChanged': 'Cambiaron otros detalles',
  'history.restore.note': 'Esto reemplaza el dibujo, los comentarios y los registros de revisión en este diagrama. Guardaremos la copia actual primero. Las versiones publicadas no cambian.',
  'history.restore.decisionsChanged': 'Cambiaron las decisiones',
  'history.restore.policiesChanged': 'Cambiaron las políticas',
}

addMessages({ en: historyEnMessages, es: historyEsMessages })
