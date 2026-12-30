// One entry per kind of map. GR/hiking is the same pipeline with other tags and another speed.
export const MODES = {
  bike: {
    route: 'bicycle', title: 'Fietskaart',
    // Overpass filters; each line is one set of relations.
    filters: ['["network"~"^(icn|ncn)$"]', '["network"="rcn"]["ref"~"^LF"]'],
    regional: '["network"="rcn"]["network:type"!="node_network"]',   // added with --regional
    level: { icn: 1, ncn: 2, rcn: 4 }, speed: 16, hours: 5, days: 3,
  },
  hike: {
    route: 'hiking', title: 'Wandelkaart',
    filters: ['["network"~"^(iwn|nwn)$"]', '["ref"~"^GR"]'],
    regional: '["network"="rwn"]["network:type"!="node_network"]',
    level: { iwn: 1, nwn: 2, rwn: 4 }, speed: 4, hours: 6, days: 5,
  },
};
export const EUROPE = [34, -11, 71.5, 42]; // south, west, north, east
export function args() {
  const a = {}; const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) if (v[i].startsWith('--')) a[v[i].slice(2)] = v[i + 1] && !v[i + 1].startsWith('--') ? v[++i] : true;
  return a;
}
