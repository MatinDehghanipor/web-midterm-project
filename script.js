"use strict";

// عناصر فرم، پیام‌ها و فهرست نتایج جستجو را نگهداری می‌کند.
const searchForm = document.querySelector("#search-form");
const cityInput = document.querySelector("#city-input");
const searchButton = document.querySelector("#search-button");
const statusMessage = document.querySelector("#status-message");
const cityResultsSection = document.querySelector("#city-results-section");
const cityResults = document.querySelector("#city-results");
const weatherSection = document.querySelector("#weather-section");

let selectedCity = null;
let isSearching = false;

// یک پیام مناسب را در صفحه و بدون استفاده از alert نشان می‌دهد.
function showMessage(message, type = "info") {
  statusMessage.textContent = message;
  statusMessage.dataset.type = type;
}

// هنگام ارسال درخواست، دکمه جستجو را غیرفعال می‌کند.
function setLoading(loading) {
  isSearching = loading;
  searchButton.disabled = loading;
  searchButton.textContent = loading ? "در حال جستجو..." : "جستجوی هوا";
  searchForm.setAttribute("aria-busy", String(loading));
}

// نتایج جستجوی قبلی را پاک می‌کند و فهرست را می‌بندد.
function clearCityResults() {
  cityResults.replaceChildren();
  cityResultsSection.hidden = true;
}

// نام شهر را برای سرویس مکان‌یابی Open-Meteo ارسال می‌کند.
async function searchCities(name) {
  const params = new URLSearchParams({ name, count: "5", language: "fa" });
  const url = `https://geocoding-api.open-meteo.com/v1/search?${params}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Geocoding request failed: ${response.status}`);
  const data = await response.json();
  return Array.isArray(data.results) ? data.results : [];
}

// شهر انتخاب‌شده و مختصاتش را برای مرحله دریافت هوا نگه می‌دارد.
function selectCity(city) {
  selectedCity = {
    id: city.id,
    name: city.name,
    admin1: city.admin1 ?? "",
    country: city.country ?? "",
    latitude: city.latitude,
    longitude: city.longitude,
    timezone: city.timezone ?? "",
  };
  clearCityResults();
  cityInput.value = city.name;
  showMessage(`شهر «${city.name}${city.country ? `، ${city.country}` : ""}» انتخاب شد. دریافت آب‌وهوا در مرحله بعد فعال می‌شود.`, "success");
}

// برای هر شهر یک دکمه قابل انتخاب همراه استان و کشور می‌سازد.
function renderCityResults(cities) {
  clearCityResults();
  const fragment = document.createDocumentFragment();
  for (const city of cities) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "city-result";
    const name = document.createElement("strong");
    name.textContent = city.name;
    const location = document.createElement("span");
    location.className = "city-result-location";
    location.textContent = [city.admin1, city.country].filter(Boolean).join("، ") || "موقعیت نامشخص";
    button.append(name, location);
    button.addEventListener("click", () => selectCity(city));
    fragment.append(button);
  }
  cityResults.append(fragment);
  cityResultsSection.hidden = false;
}

// ارسال فرم را کنترل و تعداد نتایج جستجو را مدیریت می‌کند.
async function handleSearchSubmit(event) {
  event.preventDefault();
  if (isSearching) return;
  const name = cityInput.value.trim();
  clearCityResults();
  if (!name) {
    showMessage("لطفاً نام شهر را وارد کنید.", "error");
    cityInput.focus();
    return;
  }
  selectedCity = null;
  weatherSection.hidden = true; // اطلاعات نمونه به‌جای داده واقعی نمایش داده نشود.
  setLoading(true);
  showMessage("در حال جستجوی شهر...", "info");
  try {
    const cities = await searchCities(name);
    if (cities.length === 0) {
      showMessage("شهری با این نام پیدا نشد.", "error");
    } else if (cities.length === 1) {
      selectCity(cities[0]);
    } else {
      renderCityResults(cities);
      showMessage("چند شهر پیدا شد؛ لطفاً شهر موردنظر را انتخاب کنید.", "info");
    }
  } catch (error) {
    console.error("خطا در جستجوی شهر:", error);
    showMessage("ارتباط با سرویس جستجوی شهر برقرار نشد. لطفاً دوباره تلاش کنید.", "error");
  } finally {
    setLoading(false);
  }
}

searchForm.addEventListener("submit", handleSearchSubmit);
