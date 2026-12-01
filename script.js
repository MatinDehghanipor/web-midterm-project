const form = document.querySelector('#search-form');
const input = document.querySelector('#city-input');
const searchButton = document.querySelector('#search-button');
const message = document.querySelector('#message');
const results = document.querySelector('#city-results');
const cityList = document.querySelector('#city-list');
const currentCard = document.querySelector('#current-weather');
const forecastSection = document.querySelector('#forecast');
const forecastList = document.querySelector('#forecast-list');
const recentSection = document.querySelector('#recent-cities');
const recentList = document.querySelector('#recent-list');
const unitToggle = document.querySelector('#unit-toggle');
let selectedCity = null;
let displayedWeather = null;
let displayedStale = false;
let isLoading = false;
const REQUEST_TIMEOUT = 15000;
const CACHE_TTL = 30 * 60 * 1000;
const CACHE_PREFIX = 'weather:v1:';
const UNIT_KEY = 'weather:unit';
const RECENT_KEY = 'weather:recent';
let temperatureUnit = readPreference(UNIT_KEY, 'C') === 'F' ? 'F' : 'C';
let recentCities = loadRecentCities();

// Read a preference safely when storage is unavailable or malformed.
function readPreference(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch (error) {
    return fallback;
  }
}

// Persist a preference without interrupting the app on storage failures.
function savePreference(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // The preference remains usable for the current page session.
  }
}

// Restore only valid, distinct recent cities, keeping the five newest.
function loadRecentCities() {
  const saved = readPreference(RECENT_KEY, []);
  if (!Array.isArray(saved)) return [];
  const seen = new Set();
  return saved.filter(city => {
    if (!city || typeof city.name !== 'string' || !city.name.trim() ||
        !Number.isFinite(city.latitude) || Math.abs(city.latitude) > 90 ||
        !Number.isFinite(city.longitude) || Math.abs(city.longitude) > 180) return false;
    const key = getCacheKey(city.latitude, city.longitude);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);
}

// Display recent cities as direct forecast shortcuts, without geocoding.
function renderRecentCities() {
  recentList.replaceChildren();
  for (const city of recentCities) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = [city.name, city.admin1, city.country].filter(Boolean).join('، ');
    button.disabled = isLoading;
    // Open the saved coordinates directly.
    button.addEventListener('click', () => {
      if (isLoading) return;
      input.value = city.name;
      input.removeAttribute('aria-invalid');
      cityList.replaceChildren();
      selectCity(city);
    });
    recentList.append(button);
  }
  recentSection.hidden = !recentCities.length;
}

// Move a successfully viewed city to the front and save at most five cities.
function rememberCity(city) {
  const key = getCacheKey(city.latitude, city.longitude);
  recentCities = [city, ...recentCities.filter(item =>
    getCacheKey(item.latitude, item.longitude) !== key)].slice(0, 5);
  savePreference(RECENT_KEY, recentCities);
  renderRecentCities();
}

// Convert raw Celsius readings only for display, keeping cached data unchanged.
function formatTemperature(value) {
  if (!Number.isFinite(value)) return 'نامشخص';
  return formatValue(temperatureUnit === 'F' ? value * 9 / 5 + 32 : value,
    temperatureUnit === 'F' ? '°F' : '°C');
}

// Synchronize the toggle label and its accessible state with the selected unit.
function updateUnitToggle() {
  const fahrenheit = temperatureUnit === 'F';
  unitToggle.textContent = fahrenheit ? 'تغییر به سلسیوس (°C)' : 'تغییر به فارنهایت (°F)';
  unitToggle.setAttribute('aria-pressed', String(fahrenheit));
}

// Change the unit locally and redraw both cards without an API request.
function toggleTemperatureUnit() {
  if (isLoading) return;
  temperatureUnit = temperatureUnit === 'C' ? 'F' : 'C';
  savePreference(UNIT_KEY, temperatureUnit);
  updateUnitToggle();
  if (selectedCity && displayedWeather) {
    renderForecast(displayedWeather, displayedStale);
    renderCurrentWeather(selectedCity, displayedWeather);
  }
}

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
  isLoading = loading;
  form.setAttribute('aria-busy', String(loading));
  results.setAttribute('aria-busy', String(loading));
  input.disabled = loading;
  searchButton.disabled = loading;
  searchButton.textContent = loading ? 'در حال دریافت…' : 'جستجو';
  cityList.querySelectorAll('button').forEach(button => { button.disabled = loading; });
  recentList.querySelectorAll('button').forEach(button => { button.disabled = loading; });
  unitToggle.disabled = loading;
}

// Request JSON with a time limit covering both the response and its body.
async function requestJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('HTTP error');
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Clear the previous weather so partial or unrelated results cannot remain visible.
function clearWeather() {
  displayedWeather = null;
  displayedStale = false;
  currentCard.hidden = true;
  forecastSection.hidden = true;
  forecastList.replaceChildren();
}

// Retrieve up to five matching cities in Persian.
async function searchCities(name) {
  const params = new URLSearchParams({ name, count: '5', language: 'fa' });
  const data = await requestJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.error) throw new Error('Invalid search response');
  if (data.results === undefined) return [];
  if (!Array.isArray(data.results)) throw new Error('Invalid search results');
  return data.results.filter(city => city && typeof city.name === 'string' && city.name.trim() &&
    Number.isFinite(city.latitude) && Math.abs(city.latitude) <= 90 &&
    Number.isFinite(city.longitude) && Math.abs(city.longitude) <= 180).slice(0, 5);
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
    timezone: 'auto', forecast_days: '7', temperature_unit: 'celsius'
  });
  const data = await requestJson(`https://api.open-meteo.com/v1/forecast?${params}`);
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
  const currentFields = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'wind_speed_10m', 'weather_code'];
  return !!data?.current && [0, 1].includes(data.current.is_day) &&
    currentFields.every(field => data.current[field] === null || Number.isFinite(data.current[field])) &&
    fields.every(field => Array.isArray(data.daily?.[field]) && data.daily[field].length >= 7) &&
    data.daily.time.slice(0, 7).every(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) &&
    fields.filter(field => field !== 'time').every(field => data.daily[field].slice(0, 7).every(value => value === null || Number.isFinite(value)));
}

// Read a valid cache entry and calculate its age; storage failures count as misses.
function getCachedWeather(lat, lon, allowExpired = false) {
  try {
    const entry = JSON.parse(localStorage.getItem(getCacheKey(lat, lon)));
    if (!entry || !Number.isFinite(entry.timestamp) || !isValidWeatherData(entry.data)) return null;
    const age = Date.now() - entry.timestamp;
    if (age < 0 || (!allowExpired && age >= CACHE_TTL)) return null;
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
  document.querySelector('#temperature').textContent = formatTemperature(current.temperature_2m);
  document.querySelector('#apparent-temperature').textContent = formatTemperature(current.apparent_temperature);
  document.querySelector('#humidity').textContent = formatValue(current.relative_humidity_2m, units.relative_humidity_2m || '%');
  document.querySelector('#wind-speed').textContent = formatValue(current.wind_speed_10m, units.wind_speed_10m || 'km/h');
  document.querySelector('#weather-description').textContent = info.description;
  document.querySelector('#weather-icon').textContent = info.icon;
  currentCard.classList.toggle('night', current.is_day === 0);
  currentCard.hidden = false;
}

// Format the city's calendar date without shifting it to the browser timezone.
function getDayName(date, index, stale = false) {
  if (index === 0 && !stale) return 'امروز';
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('fa-IR', {
    weekday: 'long', timeZone: 'UTC'
  });
}

// Compare the forecast's first date with today's date in the city's timezone.
function isForecastForToday(data) {
  try {
    if (!data.timezone) return true;
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: data.timezone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const parts = Object.fromEntries(today.map(part => [part.type, part.value]));
    return data.daily.time[0] === `${parts.year}-${parts.month}-${parts.day}`;
  } catch (error) {
    return false;
  }
}

// Build seven daily cards from the parallel arrays returned by Open-Meteo.
function renderForecast(data, stale = false) {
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
    day.textContent = getDayName(daily.time[i], i, stale);
    if (stale) {
      day.textContent += ' — ' + new Date(`${daily.time[i]}T00:00:00Z`).toLocaleDateString('fa-IR', { timeZone: 'UTC' });
    }
    const icon = document.createElement('span');
    icon.className = 'forecast-icon';
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', info.description);
    icon.textContent = info.icon;
    const details = document.createElement('dl');
    const values = [
      ['بیشینه', formatTemperature(daily.temperature_2m_max[i])],
      ['کمینه', formatTemperature(daily.temperature_2m_min[i])],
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
async function selectCity(city, fromSearch = false) {
  if (isLoading && !fromSearch) return;
  selectedCity = city;
  results.hidden = true;
  clearWeather();
  setLoading(true);
  showMessage('در حال دریافت وضعیت هوا…', 'loading');
  try {
    const { latitude, longitude } = city;
    const cached = getCachedWeather(latitude, longitude);
    let data;
    let stale = null;
    if (cached) {
      data = cached.data;
    } else {
      try {
        data = await fetchWeather(latitude, longitude);
      } catch (error) {
        // Use only the same city's valid historical response if refreshing fails.
        stale = getCachedWeather(latitude, longitude, true);
        if (!stale) throw error;
        data = stale.data;
      }
    }
    // A cached forecast can cross midnight in the selected city's timezone.
    const historicalDates = Boolean(stale) || !isForecastForToday(data);
    renderForecast(data, historicalDates);
    renderCurrentWeather(city, data);
    displayedStale = historicalDates;
    displayedWeather = data;
    if (stale) {
      showMessage(`دادهٔ قدیمی؛ به‌روزرسانی ناموفق بود. اطلاعات ${stale.ageMinutes.toLocaleString('fa-IR')} دقیقه پیش نمایش داده می‌شود.`, 'stale');
    } else if (cached) {
      showMessage(`داده از حافظه موقت آمده است؛ ${cached.ageMinutes.toLocaleString('fa-IR')} دقیقه پیش دریافت شده.`, 'cache');
    } else {
      saveCachedWeather(latitude, longitude, data);
      showMessage();
    }
    rememberCity(city);
  } catch (error) {
    clearWeather();
    selectedCity = null;
    if (cityList.children.length) results.hidden = false;
    showMessage(error.name === 'AbortError' ? 'زمان دریافت وضعیت هوا به پایان رسید. دوباره تلاش کنید.' : 'دریافت وضعیت هوا ناموفق بود. دوباره تلاش کنید.', 'error');
  } finally {
    setLoading(false);
  }
}

// Handle form submission without refreshing the page.
async function handleSearch(event) {
  event.preventDefault();
  if (isLoading) return;
  const name = input.value.trim();
  if (!name) {
    // Do not leave old weather visible after replacing its cache warning.
    clearWeather();
    selectedCity = null;
    results.hidden = true;
    cityList.replaceChildren();
    showMessage('لطفاً نام شهر را وارد کنید.', 'error');
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  results.hidden = true;
  cityList.replaceChildren();
  clearWeather();
  selectedCity = null;
  setLoading(true);
  showMessage('در حال جستجوی شهر…', 'loading');
  try {
    const cities = await searchCities(name);
    if (!cities.length) showMessage('شهری با این نام پیدا نشد', 'error');
    else if (cities.length === 1) await selectCity(cities[0], true);
    else { renderCityResults(cities); showMessage(); }
  } catch (error) {
    showMessage(error.name === 'AbortError' ? 'زمان جستجوی شهر به پایان رسید. دوباره تلاش کنید.' : 'جستجوی شهر ناموفق بود. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.', 'error');
  } finally {
    setLoading(false);
  }
}
// Remove the empty-input warning when the user starts correcting the value.
input.addEventListener('input', () => {
  if (input.hasAttribute('aria-invalid') && input.value.trim()) {
    input.removeAttribute('aria-invalid');
    showMessage();
  }
});
form.addEventListener('submit', handleSearch);

// Initialize the persisted controls and recent-city shortcuts.
unitToggle.addEventListener('click', toggleTemperatureUnit);
updateUnitToggle();
renderRecentCities();
