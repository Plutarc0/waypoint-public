// Canvas buttons for roles and phases (B50): 48 px high at 100 %, shrinking with the map but never
// below 40 px on screen. Kept apart from bands.ts so it loads with the buttons, not on first load.
export const BTN_H = 48;
export const BTN_MIN = 40;
export const btnScale = (zoom: number) => Math.max(zoom, BTN_MIN / BTN_H);
