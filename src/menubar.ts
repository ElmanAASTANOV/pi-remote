/** The words of the Mac's own menu bar, which the Rust part draws. See `menu` in src-tauri/src/lib.rs. */
import { say } from './language'

export const menuWords = {
  about: say('menubar.about'),
  update: say('menubar.update'),
  hide: say('menubar.hide'),
  hideOthers: say('menubar.hideOthers'),
  showAll: say('menubar.showAll'),
  quit: say('menubar.quit'),
  device: say('menubar.device'),
  terminal: say('menubar.terminal'),
  tab: say('menubar.tab'),
  refresh: say('menubar.refresh'),
  save: say('menubar.save'),
  close: say('menubar.close'),
  edit: say('menubar.edit'),
  undo: say('menubar.undo'),
  redo: say('menubar.redo'),
  cut: say('menubar.cut'),
  copy: say('menubar.copy'),
  paste: say('menubar.paste'),
  selectAll: say('menubar.selectAll'),
  window: say('menubar.window'),
  minimize: say('menubar.minimize'),
  fullscreen: say('menubar.fullscreen'),
}
