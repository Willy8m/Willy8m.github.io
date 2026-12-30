// Word pool for Rune Rain, grouped by length. Lowercase a–z only.
export const WORDS = `
ash elm fen fog ice ivy jay oak orb owl ray rye sky sun yew wax gem hum bud dew ink kin lux mist moss moon rune star wisp vale cave bell lark fern glow hush iris jade kite leaf lynx myth node opal pine rain reed sage silk tide twig vine wind wolf wren yarn zinc
amber aspen birch bloom brook cedar charm cloud coral crown dusk ember fable flame frost ghost glade gleam grove haven honey lotus lunar maple marsh merry noble ocean pearl petal plume quill raven river robin shade shell snow spell spire stone storm swift thorn torch umbra vapor whirl wyrm zephyr
anchor arcane aurora beacon bramble breeze candle canyon cinder comet copper crystal dragon drizzle falcon feather forest garden glimmer harbor hollow island jasper kindle lantern marble meadow mirror nectar orchid oracle pebble prism quartz ribbon riddle saffron shadow silver spiral summit sunset tunnel velvet willow winter wonder zenith
alchemy blossom cascade chimera compass eclipse emerald evening firefly gallant glacier harvest horizon journey lullaby majesty mariner mystery nebula phoenix pilgrim rainbow sapphire scarlet seaside serpent shimmer skylark solstice sparrow tempest thunder twilight unicorn verdant warlock whisper wildfire
amethyst blizzard bluebell carousel cathedral celestial constellation daydream evergreen fireside goldleaf hailstorm illusion labyrinth lavender moonbeam mountain nightfall obsidian paradise radiance sanctuary seashell snowfall starlight stardust sunflower thistle treasure waterfall whirlwind wildwood
`.trim().split(/\s+/).filter(w => /^[a-z]+$/.test(w));

export function wordsByLength() {
  const m = {};
  for (const w of WORDS) (m[w.length] ||= []).push(w);
  return m;
}
