import css from './jb.css?inline';

/** Feuille de style du jeu, présente uniquement tant que le jeu est affiché. */
export function JbStyle() {
  return <style data-jb="">{css}</style>;
}
