// A small library of classic Life patterns (RLE). These are mathematical objects in the public domain.
export const PATTERNS = [
  { id: 'glider', name: 'Glider', kind: 'Spaceship', note: 'Moves diagonally one cell every 4 generations.', rle: 'bo$2bo$3o!' },
  { id: 'lwss', name: 'Lightweight spaceship', kind: 'Spaceship', note: 'Travels horizontally at c/2.', rle: 'bo2bo$o4b$o3bo$4o!' },
  { id: 'blinker', name: 'Blinker', kind: 'Oscillator', note: 'The smallest oscillator, period 2.', rle: '3o!' },
  { id: 'toad', name: 'Toad', kind: 'Oscillator', note: 'Period 2.', rle: 'b3o$3o!' },
  { id: 'pulsar', name: 'Pulsar', kind: 'Oscillator', note: 'A symmetric period-3 oscillator.', rle: '2b3o3b3o2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2$2b3o3b3o$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!' },
  { id: 'pentadecathlon', name: 'Pentadecathlon', kind: 'Oscillator', note: 'Period 15.', rle: '2bo4bo$2ob4ob2o$2bo4bo!' },
  { id: 'gun', name: 'Glider gun', kind: 'Gun', note: 'Emits a new glider every 30 generations, forever.', rle: '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!' },
  { id: 'rpent', name: 'R-pentomino', kind: 'Methuselah', note: 'Five cells that take 1103 generations to settle.', rle: 'b2o$2o$bo!' },
  { id: 'acorn', name: 'Acorn', kind: 'Methuselah', note: 'Seven cells, 5206 generations of chaos.', rle: 'bo$3bo$2o2b3o!' },
  { id: 'diehard', name: 'Diehard', kind: 'Methuselah', note: 'Vanishes completely after 130 generations.', rle: '6bo$2o$bo3b3o!' },
];
