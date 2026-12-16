// Pure helpers: no DOM, no fetch. Tested in tests/weather.test.mjs.

const WMO = {
  0: ['Clear sky', 'clear'],
  1: ['Mainly clear', 'clear'],
  2: ['Partly cloudy', 'partly'],
  3: ['Overcast', 'cloud'],
  45: ['Fog', 'fog'],
  48: ['Freezing fog', 'fog'],
  51: ['Light drizzle', 'drizzle'],
  53: ['Drizzle', 'drizzle'],
  55: ['Heavy drizzle', 'drizzle'],
  56: ['Freezing drizzle', 'drizzle'],
  57: ['Freezing drizzle', 'drizzle'],
  61: ['Light rain', 'rain'],
  63: ['Rain', 'rain'],
  65: ['Heavy rain', 'rain'],
  66: ['Freezing rain', 'rain'],
  67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'],
  73: ['Snow', 'snow'],
  75: ['Heavy snow', 'snow'],
  77: ['Snow grains', 'snow'],
  80: ['Rain showers', 'rain'],
  81: ['Rain showers', 'rain'],
  82: ['Violent showers', 'rain'],
  85: ['Snow showers', 'snow'],
  86: ['Heavy snow showers', 'snow'],
  95: ['Thunderstorm', 'storm'],
  96: ['Thunderstorm, hail', 'storm'],
  99: ['Thunderstorm, hail', 'storm'],
};

export function describeCode(code) {
  const hit = WMO[code];
  return hit ? { label: hit[0], kind: hit[1] } : { label: 'Unknown', kind: 'cloud' };
}

export const cToF = (c) => (c * 9) / 5 + 32;
export const kmhToMph = (k) => k * 0.621371;
export const mmToIn = (mm) => mm / 25.4;

export function fmtTemp(c, unit) {
  if (c == null || Number.isNaN(c)) return '–';
  return `${Math.round(unit === 'F' ? cToF(c) : c)}°`;
}

export function fmtWind(kmh, unit) {
  if (kmh == null) return '–';
  return unit === 'F' ? `${Math.round(kmhToMph(kmh))} mph` : `${Math.round(kmh)} km/h`;
}

export function fmtPrecip(mm, unit) {
  if (mm == null) return '–';
  return unit === 'F' ? `${mmToIn(mm).toFixed(2)} in` : `${mm.toFixed(1)} mm`;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(deg) {
  if (deg == null) return '';
  const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return COMPASS[i];
}

export function uvLabel(uv) {
  if (uv == null) return '';
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

// Open-Meteo local time strings look like "2026-12-04T20:15".
export function hourOf(localIso) {
  return Number(localIso.slice(11, 13));
}

export function fmtHour(localIso) {
  const h = hourOf(localIso);
  return `${String(h).padStart(2, '0')}:00`;
}

export function fmtClock(localIso) {
  return localIso ? localIso.slice(11, 16) : '–';
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayName(dateStr, index) {
  if (index === 0) return 'Today';
  const [y, m, d] = dateStr.split('-').map(Number);
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function fmtLongDate(localIso) {
  const [y, m, d] = localIso.slice(0, 10).split('-').map(Number);
  const wd = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS[m - 1]}, ${localIso.slice(11, 16)}`;
}

/** Index of the first hourly slot at or after the current hour. */
export function startHourIndex(hourlyTimes, currentIso) {
  const key = currentIso.slice(0, 13);
  const i = hourlyTimes.findIndex((t) => t.slice(0, 13) >= key);
  return i < 0 ? 0 : i;
}

/** Take next n hours from a forecast response's hourly block. */
export function nextHours(hourly, currentIso, n = 24) {
  const start = startHourIndex(hourly.time, currentIso);
  const out = [];
  for (let i = start; i < Math.min(start + n, hourly.time.length); i++) {
    out.push({
      time: hourly.time[i],
      temp: hourly.temperature_2m[i],
      pop: hourly.precipitation_probability?.[i] ?? null,
      code: hourly.weather_code[i],
      isDay: hourly.is_day?.[i] ?? 1,
    });
  }
  return out;
}

/** Daily rows plus position of each min–max range on the week's scale (0..1). */
export function dailyRows(daily) {
  const lo = Math.min(...daily.temperature_2m_min);
  const hi = Math.max(...daily.temperature_2m_max);
  const span = hi - lo || 1;
  return daily.time.map((date, i) => ({
    date,
    name: dayName(date, i),
    code: daily.weather_code[i],
    min: daily.temperature_2m_min[i],
    max: daily.temperature_2m_max[i],
    pop: daily.precipitation_probability_max?.[i] ?? null,
    from: (daily.temperature_2m_min[i] - lo) / span,
    to: (daily.temperature_2m_max[i] - lo) / span,
  }));
}

/** Chart geometry for a temperature line. Returns points + y ticks. */
export function lineGeometry(values, { width, height, padTop = 16, padBottom = 8 }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const usable = height - padTop - padBottom;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const points = values.map((v, i) => ({
    x: +(i * step).toFixed(2),
    y: +(padTop + (1 - (v - min) / range) * usable).toFixed(2),
  }));
  return { points, min, max, step };
}

export function pathFrom(points) {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
}

export function forecastUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max',
    timezone: 'auto',
    forecast_days: '7',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

export function geocodeUrl(q) {
  const p = new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' });
  return `https://geocoding-api.open-meteo.com/v1/search?${p}`;
}

export function placeLabel(r) {
  return [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean).join(', ');
}

export const placeKey = (p) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

/** All hourly slots of one local date ("YYYY-MM-DD"), shaped like nextHours(). */
export function dayHours(hourly, date) {
  const out = [];
  hourly.time.forEach((t, i) => {
    if (t.slice(0, 10) !== date) return;
    out.push({
      time: t,
      temp: hourly.temperature_2m[i],
      pop: hourly.precipitation_probability?.[i] ?? null,
      code: hourly.weather_code[i],
      isDay: hourly.is_day?.[i] ?? 1,
    });
  });
  return out;
}

/** Full weekday name for a date string, e.g. "Saturday". */
export function longDayName(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `${names[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/* ---------- shareable links ---------- */
/** URL hash for a place: "#38.7167,-9.1333,Lisbon%2C%20Portugal". */
export function placeHash(p) {
  return `#${p.lat.toFixed(4)},${p.lon.toFixed(4)},${encodeURIComponent(p.name)}`;
}

/** Parse a place hash back into { name, lat, lon }, or null if it isn't one. */
export function parsePlaceHash(hash) {
  const m = /^#?(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,(.*))?$/.exec(hash || '');
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  let name = '';
  try { name = decodeURIComponent(m[3] || '').trim(); } catch { name = ''; }
  return { name: name.slice(0, 80) || `${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon };
}

/* ---------- air quality ---------- */
export function airQualityUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'european_aqi,pm2_5',
    timezone: 'auto',
  });
  return `https://air-quality-api.open-meteo.com/v1/air-quality?${p}`;
}

/** European AQI bands (0–20 good … >100 extremely poor). */
export function aqiLabel(aqi) {
  if (aqi == null || Number.isNaN(aqi)) return '';
  if (aqi <= 20) return 'Good';
  if (aqi <= 40) return 'Fair';
  if (aqi <= 60) return 'Moderate';
  if (aqi <= 80) return 'Poor';
  if (aqi <= 100) return 'Very poor';
  return 'Extremely poor';
}
