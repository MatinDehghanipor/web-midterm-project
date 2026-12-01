const form = document.querySelector('#search-form');
const input = document.querySelector('#city-input');
const searchButton = document.querySelector('#search-button');
const message = document.querySelector('#message');
const results = document.querySelector('#city-results');
const cityList = document.querySelector('#city-list');
const currentCard = document.querySelector('#current-weather');
const forecastSection = document.querySelector('#forecast');
const forecastList = document.querySelector('#forecast-list');
let selectedCity = null;
const CACHE_TTL = 30 * 60 * 1000;
const CACHE_PREFIX = 'weather:v1:';

// Shared WMO code mapping for current weather and daily forecast cards.
const weatherGroups = [
  [[0], 'صاف', '☀️'], [[1, 2], 'کمی ابری', '⛅'], [[3], 'ابری', '☁️'],
  [[45, 48], 'مه', '🌫️'], [[51, 53, 55, 56, 57], 'نم‌نم باران', '🌦️'],
  [[61, 63, 65, 66, 67], 'باران', '🌧️'], [[71, 73, 75, 77], 'برف', '❄️'],
  [[80, 81, 82], 'رگبار باران', '🌧️'], [[85, 86], 'رگبار برف', '🌨️'],
  [[95, 96, 99], 'رعد و برق', '⛈️']
];

// Return a Persian description and icon, including unknown codes.
function getWeatherInfo(code) {
  const group = weatherGroups.find(([codes]) => codes.includes(code));
  return group ? { description: group[1], icon: group[2] } : { description: 'نامشخص', icon: '❔' };
}

// Show or clear an inline status message.
function showMessage(text = '', type = '') {
  message.textContent = text;
  message.className = type;
  message.hidden = !text;
}

// Prevent duplicate requests while either API is pending.
function setLoading(loading) {
  searchButton.disabled = loading;
  searchButton.textContent = loading ? 'در حال دریافت…' : 'جستجو';
  cityList.querySelectorAll('button').forEach(button => { button.disabled = loading; });
}

// Retrieve up to five matching cities in Persian.
async function searchCities(name) {
  const params = new URLSearchParams({ name, count: '5', language: 'fa' });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
  if (!response.ok) throw new Error('Geocoding request failed');
  const data = await response.json();
  return Array.isArray(data.results) ? data.results.slice(0, 5) : [];
}

// Display matching city names safely using textContent.
function renderCityResults(cities) {
  cityList.replaceChildren();
  for (const city of cities) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = [city.name, city.admin1, city.country].filter(Boolean).join('، ');
    // Start the forecast request for the chosen result.
    button.addEventListener('click', () => selectCity(city));
    item.append(button);
    cityList.append(item);
  }
  results.hidden = false;
}

// Request current and daily weather in one call, as specified in the assignment.
async function fetchWeather(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat, longitude: lon,
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto', forecast_days: '7'
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error('Forecast request failed');
  const data = await response.json();
  if (!isValidWeatherData(data)) throw new Error('Invalid weather response');
  return data;
}

// Build a stable cache key from the selected city's coordinates, not its name.
function getCacheKey(lat, lon) {
  return `${CACHE_PREFIX}${lat},${lon}`;
}

// Check the fields required by both weather renderers before using a cached response.
function isValidWeatherData(data) {
  const fields = ['time', 'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'];
  return !!data?.current && [0, 1].includes(data.current.is_day) &&
    fields.every(field => Array.isArray(data.daily?.[field]) && data.daily[field].length >= 7);
}

// Read a valid cache entry and calculate its age; storage failures count as misses.
function getCachedWeather(lat, lon) {
  try {
    const entry = JSON.parse(localStorage.getItem(getCacheKey(lat, lon)));
    if (!entry || !Number.isFinite(entry.timestamp) || !isValidWeatherData(entry.data)) return null;
    const age = Date.now() - entry.timestamp;
    if (age < 0 || age >= CACHE_TTL) return null;
    return { data: entry.data, ageMinutes: Math.floor(age / 60000) };
  } catch (error) {
    return null;
  }
}

// Save a successful forecast response without breaking the app if storage is unavailable.
function saveCachedWeather(lat, lon, data) {
  try {
    localStorage.setItem(getCacheKey(lat, lon), JSON.stringify({ timestamp: Date.now(), data }));
  } catch (error) {
    // Weather remains usable even if storage is blocked or full.
  }
}

// Format a finite value with its unit without treating zero as missing.
function formatValue(value, unit) {
  return Number.isFinite(value) ? `${value.toLocaleString('fa-IR', { maximumFractionDigits: 1 })} ${unit}` : 'نامشخص';
}

// Fill the current weather card and switch its CSS class for nighttime.
function renderCurrentWeather(city, data) {
  const current = data.current;
  const units = data.current_units || {};
  const info = getWeatherInfo(current.weather_code);
  document.querySelector('#city-name').textContent = [city.name, city.country].filter(Boolean).join('، ');
  document.querySelector('#temperature').textContent = formatValue(current.temperature_2m, units.temperature_2m || '°C');
  document.querySelector('#apparent-temperature').textContent = formatValue(current.apparent_temperature, units.apparent_temperature || '°C');
  document.querySelector('#humidity').textContent = formatValue(current.relative_humidity_2m, units.relative_humidity_2m || '%');
  document.querySelector('#wind-speed').textContent = formatValue(current.wind_speed_10m, units.wind_speed_10m || 'km/h');
  document.querySelector('#weather-description').textContent = info.description;
  document.querySelector('#weather-icon').textContent = info.icon;
  currentCard.classList.toggle('night', current.is_day === 0);
  currentCard.hidden = false;
}

// Format the city's calendar date without shifting it to the browser timezone.
function getDayName(date, index) {
  if (index === 0) return 'امروز';
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('fa-IR', {
    weekday: 'long', timeZone: 'UTC'
  });
}

// Build seven daily cards from the parallel arrays returned by Open-Meteo.
function renderForecast(data) {
  const daily = data.daily;
  const units = data.daily_units || {};
  const fields = ['time', 'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'];
  if (!daily || fields.some(field => !Array.isArray(daily[field]) || daily[field].length < 7)) {
    throw new Error('Invalid daily forecast response');
  }
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 7; i++) {
    const info = getWeatherInfo(daily.weather_code[i]);
    const card = document.createElement('article');
    card.className = 'forecast-card';
    const day = document.createElement('h3');
    day.textContent = getDayName(daily.time[i], i);
    const icon = document.createElement('span');
    icon.className = 'forecast-icon';
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', info.description);
    icon.textContent = info.icon;
    const details = document.createElement('dl');
    const values = [
      ['بیشینه', formatValue(daily.temperature_2m_max[i], units.temperature_2m_max || '°C')],
      ['کمینه', formatValue(daily.temperature_2m_min[i], units.temperature_2m_min || '°C')],
      ['احتمال بارش', formatValue(daily.precipitation_probability_max[i], units.precipitation_probability_max || '%')]
    ];
    for (const [label, value] of values) {
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      details.append(term, description);
    }
    card.append(day, icon, details);
    fragment.append(card);
  }
  forecastList.replaceChildren(fragment);
  forecastSection.hidden = false;
}

// Fetch and render weather after a city is selected.
async function selectCity(city) {
  selectedCity = city;
  results.hidden = true;
  currentCard.hidden = true;
  forecastSection.hidden = true;
  forecastList.replaceChildren();
  setLoading(true);
  showMessage('در حال دریافت وضعیت هوا…');
  try {
    const { latitude, longitude } = city;
    const cached = getCachedWeather(latitude, longitude);
    const data = cached ? cached.data : await fetchWeather(latitude, longitude);
    renderForecast(data);
    renderCurrentWeather(city, data);
    if (cached) {
      showMessage(`داده از حافظه موقت آمده است؛ ${cached.ageMinutes.toLocaleString('fa-IR')} دقیقه پیش دریافت شده.`, 'cache');
    } else {
      saveCachedWeather(latitude, longitude, data);
      showMessage();
    }
  } catch (error) {
    showMessage('دریافت وضعیت هوا ناموفق بود. دوباره تلاش کنید.', 'error');
  } finally {
    setLoading(false);
  }
}

// Handle form submission without refreshing the page.
async function handleSearch(event) {
  event.preventDefault();
  if (searchButton.disabled) return;
  const name = input.value.trim();
  if (!name) { showMessage('لطفاً نام شهر را وارد کنید.', 'error'); return; }
  results.hidden = true;
  currentCard.hidden = true;
  forecastSection.hidden = true;
  forecastList.replaceChildren();
  selectedCity = null;
  setLoading(true);
  showMessage('در حال جستجوی شهر…');
  try {
    const cities = await searchCities(name);
    if (!cities.length) showMessage('شهری با این نام پیدا نشد', 'error');
    else if (cities.length === 1) await selectCity(cities[0]);
    else { renderCityResults(cities); showMessage(); }
  } catch (error) {
    showMessage('جستجوی شهر ناموفق بود. اتصال اینترنت را بررسی کنید.', 'error');
  } finally {
    setLoading(false);
  }
}
form.addEventListener('submit', handleSearch);
