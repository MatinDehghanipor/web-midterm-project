"use strict";

// ارجاع به عناصر اصلی صفحه برای مراحل بعدی پروژه.
const searchForm = document.querySelector("#search-form");
const cityInput = document.querySelector("#city-input");
const statusMessage = document.querySelector("#status-message");

// پیام راهنمای مرحله اول را بدون بارگذاری مجدد صفحه نمایش می‌دهد.
function handleSearchSubmit(event) {
  event.preventDefault();
  const city = cityInput.value.trim();

  if (!city) {
    statusMessage.textContent = "لطفاً نام شهر را وارد کنید.";
    cityInput.focus();
    return;
  }

  statusMessage.textContent = "ساختار صفحه آماده است؛ جستجوی واقعی در مرحله اتصال API فعال می‌شود.";
}

searchForm.addEventListener("submit", handleSearchSubmit);
