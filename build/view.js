/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/frontend/api.ts"
/*!*****************************!*\
  !*** ./src/frontend/api.ts ***!
  \*****************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   bookerErrorMessage: () => (/* binding */ bookerErrorMessage),
/* harmony export */   loadCurrentBooker: () => (/* binding */ loadCurrentBooker),
/* harmony export */   requestBooker: () => (/* binding */ requestBooker),
/* harmony export */   submitAppointment: () => (/* binding */ submitAppointment)
/* harmony export */ });
async function submitAppointment(bookingFormData) {
  const response = await fetch(window.rrze_appointment?.ajaxUrl || '/wp-admin/admin-ajax.php', {
    method: 'POST',
    body: bookingFormData
  });
  return response.json();
}

/** Returns a localized message for an unavailable booking identity. */
function bookerErrorMessage() {
  return window.rrze_appointment?.i18n?.bookingDetailsError || 'Unable to load your booking details. Please reload the page and try again. If the problem persists, contact the website administrator.';
}
function isBooker(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const booker = value;
  return typeof booker.bookerEmail === 'string' && booker.bookerEmail.trim() !== '' && typeof booker.bookerName === 'string' && booker.bookerName.trim() !== '';
}

/**
 * Loads the current SSO identity or an explicit same-origin login URL.
 * @param returnTo URL to restore after the SSO flow finishes.
 */
async function requestBooker(returnTo) {
  const response = await fetch(window.rrze_appointment?.restUrl || '/wp-json/rrze/v2/appointment/booker', {
    method: 'POST',
    credentials: 'same-origin',
    mode: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      returnTo
    })
  });
  if (!response.ok) {
    throw new Error(bookerErrorMessage());
  }
  const payload = await response.json();
  if (!payload || typeof payload !== 'object') {
    throw new Error(bookerErrorMessage());
  }
  const bookerResponse = payload;
  if (bookerResponse.error || typeof bookerResponse.needsLogin !== 'boolean') {
    throw new Error(bookerErrorMessage());
  }
  if (bookerResponse.needsLogin) {
    if (typeof bookerResponse.loginUrl !== 'string' || !bookerResponse.loginUrl.trim()) {
      throw new Error(bookerErrorMessage());
    }
    const loginUrl = new URL(bookerResponse.loginUrl, window.location.href);
    if (loginUrl.origin !== window.location.origin || loginUrl.username || loginUrl.password) {
      throw new Error(bookerErrorMessage());
    }
  } else if (!isBooker(bookerResponse.data)) {
    throw new Error(bookerErrorMessage());
  }
  return bookerResponse;
}
async function loadCurrentBooker() {
  const requestData = new FormData();
  requestData.append('action', 'rrze_appointment_get_booker');
  const response = await fetch(window.rrze_appointment?.ajaxUrl || '/wp-admin/admin-ajax.php', {
    method: 'POST',
    credentials: 'same-origin',
    mode: 'same-origin',
    cache: 'no-store',
    body: requestData
  });
  if (!response.ok) {
    throw new Error(bookerErrorMessage());
  }
  const payload = await response.json();
  if (!payload || typeof payload !== 'object') {
    throw new Error(bookerErrorMessage());
  }
  const bookerResponse = payload;
  if (bookerResponse.success !== true || !isBooker(bookerResponse.data)) {
    throw new Error(bookerErrorMessage());
  }
  return bookerResponse.data;
}

/***/ },

/***/ "./src/frontend/appointment-form.ts"
/*!******************************************!*\
  !*** ./src/frontend/appointment-form.ts ***!
  \******************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   initializeAppointmentForms: () => (/* binding */ initializeAppointmentForms)
/* harmony export */ });
/* harmony import */ var _api__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./api */ "./src/frontend/api.ts");
/* harmony import */ var _booking_dialog__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./booking-dialog */ "./src/frontend/booking-dialog.ts");
/* harmony import */ var _slot_parser__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./slot-parser */ "./src/frontend/slot-parser.ts");
/* harmony import */ var _month_schedule__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./month-schedule */ "./src/frontend/month-schedule.ts");
/* harmony import */ var _scheduling_booking_window__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../scheduling/booking-window */ "./src/scheduling/booking-window.ts");
/* harmony import */ var _scheduling_dates__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../scheduling/dates */ "./src/scheduling/dates.ts");
/* harmony import */ var _calendar__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./calendar */ "./src/frontend/calendar.ts");








/** Attaches the calendar, list navigation and booking controls to each rendered block. */
function initializeAppointmentForms() {
  const i18n = window.rrze_appointment?.i18n || {};
  const frontendLocale = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.resolveFrontendLocale)();
  const weekdays = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.getWeekdayLabels)(frontendLocale);

  /**
   * Initializes independent selection and navigation state for this form.
   *
   * @param form       Published appointment form.
   * @param instanceId Unique namespace for accessible control IDs.
   */
  function initializeAppointmentForm(form, instanceId) {
    const showSlotsAsList = form.dataset.showSlotsAsList === '1';
    const readOnly = form.dataset.readOnly === '1';
    const dateList = form.querySelector('.rrze-appointment__date-list');
    const calendar = form.querySelector('.rrze-appointment__calendar');
    const daySlotsContainer = form.querySelector('.rrze-appointment__day-slots');
    const daySlotsList = form.querySelector('.rrze-appointment__day-slots-list');
    const slotData = form.querySelector('.rrze-appointment__slot-data');
    if (!slotData || (showSlotsAsList ? !dateList : !calendar || !daySlotsContainer || !daySlotsList)) {
      return;
    }
    const calendarElement = calendar;
    const daySlotsContainerElement = daySlotsContainer;
    const daySlotsListElement = daySlotsList;
    const slotDataElement = slotData;
    const availabilityStatusElement = form.querySelector('.rrze-appointment__availability-status');
    const selectedInfoElement = form.querySelector('.rrze-appointment__selected-info');
    if (daySlotsListElement) {
      daySlotsListElement.id = `${instanceId}-slots`;
    }
    calendarElement?.setAttribute('role', 'group');
    calendarElement?.setAttribute('aria-label', i18n.chooseDate || 'Choose an appointment date');
    function showAvailabilityMessage(message) {
      if (!availabilityStatusElement) {
        return;
      }
      availabilityStatusElement.textContent = message;
      availabilityStatusElement.classList.remove('is-hidden');
    }
    function clearAvailabilityMessage() {
      if (!availabilityStatusElement) {
        return;
      }
      availabilityStatusElement.textContent = '';
      availabilityStatusElement.classList.add('is-hidden');
    }
    function setInteractionStatus(message = '') {
      if (!selectedInfoElement) {
        return;
      }
      selectedInfoElement.textContent = message;
      selectedInfoElement.classList.toggle('is-hidden', !message);
    }
    const schedule = new _month_schedule__WEBPACK_IMPORTED_MODULE_3__.MonthSchedule(form, slotDataElement);
    const slotsByDate = schedule.dates;
    const months = schedule.months;
    if (!months.length) {
      return;
    }
    const moreButton = form.querySelector('.rrze-appointment__more');
    const retryButton = form.querySelector('.rrze-appointment__retry');
    const monthLinks = form.querySelector('.rrze-appointment__month-links:not([data-linked-page])');
    const listMonths = new Set(schedule.paged ? [months[0]] : months);
    let availableDates = [];
    let availableDateSet = new Set();
    let currentMonthIndex = 0;
    let requestedIndex = 0;
    let navigationVersion = 0;
    let activeDate = '';
    let selectedSlotValue = '';
    const bookedSlots = new Set(window.rrze_appointment?.bookedSlots || []);
    const bookingCutoffMinutes = parseInt(form.dataset.bookingCutoff || '0', 10);
    const bookingMaxAdvanceMinutes = parseInt(form.dataset.bookingMaxAdvance || '0', 10);
    const allowBookingsWithoutSso = form.dataset.disableSso === '1';
    const hideWeekends = form.dataset.hideWeekends === '1';

    /**
     * Resolves a slot's absolute start, including times from cached radio markup.
     * @param slotValue Canonical appointment identifier.
     * @return Instant used to check the booking window.
     */
    function parseSlotStart(slotValue) {
      const timestamp = schedule.timestamps.get(slotValue);
      if (timestamp !== undefined) {
        return new Date(timestamp * 1000);
      }
      const parsedSlot = (0,_slot_parser__WEBPACK_IMPORTED_MODULE_2__.parseSlotValue)(slotValue);
      if (!parsedSlot.date || !parsedSlot.time) {
        return null;
      }
      const slotStart = new Date(`${parsedSlot.date}T${parsedSlot.time}:00`);
      return Number.isNaN(slotStart.getTime()) ? null : slotStart;
    }
    function isSlotInPast(slotValue) {
      const slotStart = parseSlotStart(slotValue);
      if (!slotStart) {
        return false;
      }
      return slotStart <= new Date();
    }
    function isSlotPastBookingCutoff(slotValue) {
      const slotStart = parseSlotStart(slotValue);
      if (!slotStart) {
        return false;
      }
      return (0,_scheduling_booking_window__WEBPACK_IMPORTED_MODULE_4__.isBookingClosed)(slotStart, new Date(), bookingCutoffMinutes);
    }

    /**
     * Checks the opening window for interactive booking controls.
     * @param slotValue Canonical appointment identifier.
     * @return Whether the visitor must wait before booking.
     */
    function isSlotTooFarInAdvance(slotValue) {
      const slotStart = parseSlotStart(slotValue);
      if (readOnly || !slotStart) {
        return false;
      }
      return (0,_scheduling_booking_window__WEBPACK_IMPORTED_MODULE_4__.isBookingNotOpen)(slotStart, new Date(), bookingMaxAdvanceMinutes);
    }
    function isSlotUnavailable(slotValue) {
      return bookedSlots.has(slotValue) || isSlotInPast(slotValue) || isSlotPastBookingCutoff(slotValue);
    }
    function getBookingAdvanceMessage() {
      const days = Math.max(1, Math.ceil(bookingMaxAdvanceMinutes / (24 * 60)));
      const template = days === 1 ? i18n.bookingAdvanceDay || 'These appointments can only be booked %d day in advance.' : i18n.bookingAdvanceDays || 'These appointments can only be booked %d days in advance.';
      return template.replace('%d', String(days));
    }

    /** Includes only visible dates in the loaded portion of the schedule. */
    function refreshDates() {
      availableDates = Array.from(slotsByDate.keys()).filter(date => slotsByDate.get(date)?.some(slot => !isSlotUnavailable(slot.value))).sort();
      availableDateSet = new Set(availableDates);
    }

    /**
     * Keeps one selection value for submission and supports radio markup from cached pages.
     *
     * @param slotValue Selected canonical appointment identifier.
     */
    function selectHiddenSlotInput(slotValue) {
      slotDataElement.querySelectorAll('input[name="rrze_appointment_slot"]').forEach(input => {
        if (input.type === 'hidden') {
          input.value = slotValue;
        } else {
          input.checked = input.value === slotValue;
        }
      });
    }
    refreshDates();
    activeDate = availableDates[0] || '';
    if (activeDate) {
      currentMonthIndex = months.indexOf(activeDate.slice(0, 7));
      requestedIndex = currentMonthIndex;
    }
    function showBookingDialog(slotValue, booker = {}, triggerButton = null) {
      (0,_booking_dialog__WEBPACK_IMPORTED_MODULE_1__.openBookingDialog)({
        booker,
        form,
        frontendLocale,
        i18n,
        instanceId,
        slotValue,
        triggerButton,
        isSlotTooFarInAdvance,
        isSlotUnavailable,
        onBookingSucceeded: bookedSlotValue => {
          bookedSlots.add(bookedSlotValue);
          renderAvailability();
        },
        onSlotSelected: selectedValue => {
          selectedSlotValue = selectedValue;
          selectHiddenSlotInput(selectedValue);
        }
      });
    }

    /**
     * Builds the time button that starts a guest booking or restores SSO on return.
     * @param slot Display name and canonical appointment value.
     * @return Interactive appointment button.
     */
    function createSlotButton(slot) {
      const isUnavailable = isSlotUnavailable(slot.value);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rrze-appointment__slot-button';
      button.textContent = slot.label;
      button.dataset.slotValue = slot.value;
      const slotDate = (0,_slot_parser__WEBPACK_IMPORTED_MODULE_2__.parseSlotValue)(slot.value).date;
      if (slotDate) {
        button.setAttribute('aria-label', `${slot.label}, ${(0,_scheduling_dates__WEBPACK_IMPORTED_MODULE_5__.formatDateLongDisplay)(slotDate, frontendLocale)}`);
      }
      if (isUnavailable) {
        button.classList.add('is-booked');
        button.disabled = true;
        return button;
      }
      const isBookingNotOpenYet = isSlotTooFarInAdvance(slot.value);
      if (isBookingNotOpenYet) {
        const bookingAdvanceMessage = getBookingAdvanceMessage();
        button.classList.add('is-not-open');
        button.title = bookingAdvanceMessage;
        button.setAttribute('aria-label', `${button.getAttribute('aria-label') || slot.label}, ${bookingAdvanceMessage}`);
      }
      if (selectedSlotValue && slot.value === selectedSlotValue) {
        button.classList.add('is-active');
      }
      button.addEventListener('click', () => {
        if (allowBookingsWithoutSso) {
          showBookingDialog(slot.value, {}, button);
          return;
        }
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        form.setAttribute('aria-busy', 'true');
        setInteractionStatus(i18n.bookingDetailsLoading || 'Loading booking details…');
        (0,_api__WEBPACK_IMPORTED_MODULE_0__.requestBooker)(window.location.href.split('#')[0]).then(bookerResponse => {
          button.disabled = false;
          button.removeAttribute('aria-busy');
          form.removeAttribute('aria-busy');
          setInteractionStatus();
          if (bookerResponse.needsLogin) {
            const loginUrl = (bookerResponse.loginUrl || '').trim();
            if (!loginUrl) {
              return;
            }
            sessionStorage.setItem('rrze_appt_block', form.dataset.blockId || '');
            sessionStorage.setItem('rrze_appt_slot', slot.value);
            sessionStorage.setItem('rrze_appt_page', window.location.href.split('#')[0]);
            window.location.href = loginUrl;
            return;
          }
          const booker = bookerResponse.data || {};
          showBookingDialog(slot.value, booker, button);
        }).catch(() => {
          button.disabled = false;
          button.removeAttribute('aria-busy');
          form.removeAttribute('aria-busy');
          setInteractionStatus((0,_api__WEBPACK_IMPORTED_MODULE_0__.bookerErrorMessage)());
        });
      });
      return button;
    }

    /**
     * Displays a day's appointments as booking controls or read-only times.
     * @param date       Selected ISO date.
     * @param container  The group containing its heading and times.
     * @param list       Element that receives the times.
     * @param focusTitle Whether to focus the heading after selecting a day.
     */
    function renderDateSlots(date, container, list, focusTitle = false) {
      const slots = (slotsByDate.get(date) || []).filter(slot => !isSlotUnavailable(slot.value));
      list.innerHTML = '';
      list.className = 'rrze-appointment__day-slots-list rrze-appointment__slot-grid';
      if (slots.length === 0) {
        container.classList.add('is-hidden');
        return;
      }
      const hasNotOpenSlots = slots.some(slot => isSlotTooFarInAdvance(slot.value));
      const hasBookableSlots = slots.some(slot => !isSlotTooFarInAdvance(slot.value));
      container.classList.remove('is-hidden');
      const slotsTitleElement = container.querySelector('.rrze-appointment__day-slots-title');
      if (slotsTitleElement) {
        slotsTitleElement.textContent = (hasBookableSlots ? i18n.availableOn || 'Available appointments on %s' : i18n.appointmentsOn || 'Appointments on %s').replace('%s', (0,_scheduling_dates__WEBPACK_IMPORTED_MODULE_5__.formatDateDisplay)(date, frontendLocale));
        slotsTitleElement.tabIndex = -1;
      }
      const existingNotice = container.querySelector('.rrze-appointment__booking-window-notice');
      existingNotice?.remove();
      if (hasNotOpenSlots) {
        const bookingWindowNotice = document.createElement('p');
        bookingWindowNotice.className = 'rrze-appointment__booking-window-notice';
        bookingWindowNotice.textContent = getBookingAdvanceMessage();
        list.before(bookingWindowNotice);
      }
      slots.forEach(slot => {
        if (readOnly) {
          const time = document.createElement('span');
          time.textContent = slot.label;
          list.appendChild(time);
        } else {
          list.appendChild(createSlotButton(slot));
        }
      });
      if (focusTitle && slotsTitleElement instanceof HTMLElement) {
        slotsTitleElement.focus();
      }
    }
    function renderDaySlots(date, focusTitle = false) {
      if (daySlotsContainerElement && daySlotsListElement) {
        renderDateSlots(date, daySlotsContainerElement, daySlotsListElement, focusTitle);
      }
    }

    /** Displays the loaded list months in chronological, labeled date groups. */
    function renderDateList() {
      if (!dateList) {
        return;
      }
      const dateGroups = document.createDocumentFragment();
      availableDates.filter(date => listMonths.has(date.slice(0, 7))).forEach(date => {
        const slots = slotsByDate.get(date) || [];
        if (!slots.some(slot => !isSlotUnavailable(slot.value))) {
          return;
        }
        const section = document.createElement('section');
        section.className = 'rrze-appointment__day-slots';
        section.dataset.date = date;
        const heading = document.createElement('h3');
        heading.className = 'rrze-appointment__day-slots-title';
        heading.id = `${instanceId}-date-${date}`;
        section.setAttribute('aria-labelledby', heading.id);
        const list = document.createElement('div');
        section.append(heading, list);
        renderDateSlots(date, section, list);
        dateGroups.appendChild(section);
      });
      dateList.replaceChildren(dateGroups);
    }

    /**
     * Refreshes the visible controls after bookings and completed requests.
     * @param focusMonth Move keyboard focus to the new calendar month heading.
     */
    function renderAvailability(focusMonth = false) {
      refreshDates();
      if (showSlotsAsList) {
        renderDateList();
        if (moreButton) {
          moreButton.hidden = months.every(month => listMonths.has(month));
        }
      } else {
        renderCalendar(focusMonth);
        renderDaySlots(activeDate);
      }
      const visible = availableDates.some(date => showSlotsAsList ? listMonths.has(date.slice(0, 7)) : date.startsWith(months[currentMonthIndex]));
      if (visible) {
        clearAvailabilityMessage();
      } else {
        showAvailabilityMessage(i18n.noSlotsAvailable || 'No time slots available.');
      }
    }

    /**
     * Resumes an SSO booking only while its month and appointment are still selected.
     *
     * @param slotValue Saved canonical appointment identifier.
     * @param version   Navigation that initiated identity lookup.
     */
    async function reopenBooking(slotValue, version) {
      const exists = slotsByDate.get(activeDate)?.some(slot => slot.value === slotValue);
      if (!exists || isSlotUnavailable(slotValue)) {
        setInteractionStatus(i18n.noSlotsAvailable || 'No time slots available.');
        return;
      }
      form.setAttribute('aria-busy', 'true');
      setInteractionStatus(i18n.bookingDetailsLoading || 'Loading booking details…');
      const booker = await (0,_api__WEBPACK_IMPORTED_MODULE_0__.loadCurrentBooker)();
      if (version === navigationVersion) {
        setInteractionStatus();
        showBookingDialog(slotValue, booker);
      }
    }

    /** Clears the recovery controls when the visitor navigates again. */
    function clearMonthError() {
      if (retryButton) {
        retryButton.hidden = true;
      }
      if (monthLinks) {
        monthLinks.hidden = true;
      }
    }

    /**
     * Offers a normal WordPress page request for the exact month that failed to load.
     *
     * @param month Requested YYYY-MM from this block's month index.
     */
    function showMonthLink(month) {
      if (!monthLinks) {
        return;
      }
      const url = new URL(window.location.href);
      // The password form restores the fragment from the last calendar parameter.
      url.searchParams.delete(form.id);
      url.searchParams.set(form.id, month);
      url.hash = form.id;
      const link = document.createElement('a');
      link.href = url.href;
      link.textContent = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.formatMonthTitle)(new Date(month + '-01T00:00:00'), frontendLocale);
      monthLinks.replaceChildren(link);
      monthLinks.hidden = false;
    }

    /**
     * Loads months until the requested navigation can be displayed.
     * Older responses may populate the cache but cannot change the selected view.
     *
     * @param index     First candidate in the chronological month index.
     * @param mode      Initial selection, calendar navigation, list extension or SSO resumption.
     * @param slotValue Canonical appointment to restore after login.
     */
    async function navigate(index, mode, slotValue = '') {
      const version = ++navigationVersion;
      clearMonthError();
      const firstIndex = index;
      try {
        while (index >= 0 && index < months.length) {
          const month = months[index];
          requestedIndex = index;
          if (!schedule.has(month)) {
            form.setAttribute('aria-busy', 'true');
            setInteractionStatus(i18n.loadingAppointments || 'Loading appointments…');
            if (!showSlotsAsList) {
              renderCalendar();
            }
            await schedule.load(month);
          }
          if (version !== navigationVersion) {
            return;
          }
          refreshDates();
          if (showSlotsAsList) {
            listMonths.add(month);
          }
          const first = availableDates.find(date => date.startsWith(month));
          if (mode === 'initial' && !first) {
            ++index;
            continue;
          }
          if (mode === 'more' && !first) {
            index = months.findIndex(candidate => !listMonths.has(candidate));
            continue;
          }
          currentMonthIndex = index;
          activeDate = first || '';
          if (mode === 'calendar' || mode === 'restore') {
            activeDate = slotValue.slice(0, 10);
          }
          break;
        }
        renderAvailability(mode === 'calendar');
        setInteractionStatus();
        if (mode === 'more' && activeDate) {
          form.querySelector(`section[data-date="${activeDate}"] h3`)?.focus();
        }
        if (mode === 'restore') {
          await reopenBooking(slotValue, version);
        }
      } catch {
        if (version === navigationVersion) {
          requestedIndex = currentMonthIndex;
          renderAvailability();
          const failedMonth = months[index];
          if (failedMonth && !schedule.has(failedMonth)) {
            showMonthLink(failedMonth);
          }
          setInteractionStatus(mode === 'restore' ? (0,_api__WEBPACK_IMPORTED_MODULE_0__.bookerErrorMessage)() : i18n.monthLoadError || 'Unable to load appointments. Please try again.');
          if (retryButton) {
            retryButton.hidden = false;
            retryButton.onclick = () => void navigate(firstIndex, mode, slotValue);
          }
        }
      } finally {
        if (version === navigationVersion) {
          form.removeAttribute('aria-busy');
        }
      }
    }

    /**
     * Renders the selected calendar month and neighboring navigation targets.
     * @param focusNavigation Announce the new month to keyboard users.
     */
    function renderCalendar(focusNavigation = false) {
      if (!calendarElement || !daySlotsListElement) {
        return;
      }
      const daySlotsListId = daySlotsListElement.id;
      calendarElement.innerHTML = '';
      const monthDate = new Date(months[currentMonthIndex] + '-01T00:00:00');
      const year = monthDate.getFullYear();
      const monthIndex = monthDate.getMonth();
      const monthWrapper = document.createElement('div');
      monthWrapper.className = 'rrze-appointment__calendar-month';
      const titleRow = document.createElement('div');
      titleRow.className = 'rrze-appointment__calendar-title';
      /**
       * Creates a labeled navigation button for a neighboring scheduled month.
       * @param step Month index offset.
       * @return Navigation button, disabled at the edge of the schedule.
       */
      function monthButton(step) {
        const index = requestedIndex + step;
        const target = months[index];
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rrze-appointment__calendar-nav';
        button.dataset.direction = step < 0 ? 'previous' : 'next';
        button.textContent = step < 0 ? '‹' : '›';
        button.disabled = !target;
        const direction = step < 0 ? i18n.previousMonth || 'Previous month' : i18n.nextMonth || 'Next month';
        button.setAttribute('aria-label', target ? direction + ': ' + (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.formatMonthTitle)(new Date(target + '-01T00:00:00'), frontendLocale) : direction);
        button.addEventListener('click', () => void navigate(index, 'calendar'));
        return button;
      }
      const previousMonthButton = monthButton(-1);
      const nextMonthButton = monthButton(1);
      const titleText = document.createElement('span');
      titleText.className = 'rrze-appointment__calendar-month-title';
      titleText.id = `${instanceId}-month-title`;
      titleText.tabIndex = -1;
      titleText.setAttribute('role', 'status');
      titleText.setAttribute('aria-live', 'polite');
      titleText.setAttribute('aria-atomic', 'true');
      titleText.textContent = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.formatMonthTitle)(monthDate, frontendLocale);
      titleRow.appendChild(previousMonthButton);
      titleRow.appendChild(titleText);
      titleRow.appendChild(nextMonthButton);
      monthWrapper.appendChild(titleRow);
      const grid = document.createElement('div');
      grid.className = ['rrze-appointment__calendar-grid', hideWeekends ? 'is-hide-weekends' : ''].filter(Boolean).join(' ');
      const today = new Date();
      const todayDateString = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.toDateString)(today.getFullYear(), today.getMonth(), today.getDate());

      /**
       * Adds one day to the visible calendar and connects it to the time selection.
       * @param day        Day number printed on the button.
       * @param dateString ISO calendar date.
       */
      function appendDayButton(day, dateString) {
        const dayOfWeek = new Date(year, monthIndex, day).getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const isPast = dateString < todayDateString;
        const isToday = dateString === todayDateString;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rrze-appointment__calendar-day';
        button.dataset.date = dateString;
        if (isWeekend || isPast) {
          button.classList.add('is-past');
        }
        if (isWeekend) {
          button.classList.add('is-weekend');
        }
        if (isToday) {
          button.classList.add('is-today');
          button.setAttribute('aria-current', 'date');
        }
        button.textContent = String(day);
        let isAvailable = false;
        if (availableDateSet.has(dateString)) {
          const dateSlots = slotsByDate.get(dateString) || [];
          const hasAvailable = dateSlots.some(slot => !isSlotUnavailable(slot.value) && !isSlotTooFarInAdvance(slot.value));
          const hasNotOpen = dateSlots.some(slot => !isSlotUnavailable(slot.value) && isSlotTooFarInAdvance(slot.value));
          const isSelectable = hasAvailable || hasNotOpen;
          if (hasAvailable) {
            button.classList.add('is-available');
            button.setAttribute('aria-pressed', 'false');
            isAvailable = true;
          }
          if (hasNotOpen && !hasAvailable) {
            button.classList.add('is-not-open');
            button.setAttribute('aria-pressed', 'false');
          }
          if (!isSelectable) {
            button.classList.add('is-booked');
          }
          if (dateString === activeDate && isSelectable) {
            button.classList.add('is-active');
            button.setAttribute('aria-pressed', 'true');
          }
          if (isSelectable) {
            button.setAttribute('aria-controls', daySlotsListId);
            button.addEventListener('click', () => {
              ++navigationVersion;
              requestedIndex = currentMonthIndex;
              form.removeAttribute('aria-busy');
              setInteractionStatus();
              clearMonthError();
              activeDate = dateString;
              renderCalendar();
              renderDaySlots(activeDate, true);
            });
          } else {
            button.disabled = true;
          }
        } else {
          button.disabled = true;
        }
        let availabilityLabel = i18n.unavailable || 'no available appointments';
        if (isAvailable) {
          availabilityLabel = i18n.available || 'available appointments';
        }
        if (button.classList.contains('is-not-open')) {
          availabilityLabel = `${i18n.notOpen || 'appointments not yet bookable'}, ${getBookingAdvanceMessage()}`;
        }
        const accessibleName = [(0,_scheduling_dates__WEBPACK_IMPORTED_MODULE_5__.formatDateLongDisplay)(dateString, frontendLocale), isToday ? i18n.today || 'today' : '', dateString === activeDate && isAvailable ? i18n.selected || 'selected' : '', availabilityLabel].filter(Boolean);
        button.setAttribute('aria-label', accessibleName.join(', '));
        grid.appendChild(button);
      }
      if (hideWeekends) {
        weekdays.slice(0, 5).forEach(weekday => {
          const cell = document.createElement('div');
          cell.className = 'rrze-appointment__weekday';
          cell.textContent = weekday.short;
          cell.setAttribute('aria-hidden', 'true');
          cell.title = weekday.long;
          grid.appendChild(cell);
        });
        (0,_scheduling_dates__WEBPACK_IMPORTED_MODULE_5__.getWorkweekMonthGridCells)(year, monthIndex).forEach(cell => {
          if (cell.type === 'empty') {
            const empty = document.createElement('div');
            empty.className = 'rrze-appointment__calendar-empty';
            grid.appendChild(empty);
            return;
          }
          appendDayButton(cell.day, cell.dateString);
        });
      } else {
        weekdays.forEach(weekday => {
          const cell = document.createElement('div');
          cell.className = 'rrze-appointment__weekday';
          cell.textContent = weekday.short;
          cell.setAttribute('aria-hidden', 'true');
          cell.title = weekday.long;
          grid.appendChild(cell);
        });
        const firstWeekdayIndex = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
        const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
        for (let emptyCellIndex = 0; emptyCellIndex < firstWeekdayIndex; emptyCellIndex += 1) {
          const empty = document.createElement('div');
          empty.className = 'rrze-appointment__calendar-empty';
          grid.appendChild(empty);
        }
        for (let day = 1; day <= daysInMonth; day += 1) {
          const dateString = (0,_calendar__WEBPACK_IMPORTED_MODULE_6__.toDateString)(year, monthIndex, day);
          appendDayButton(day, dateString);
        }
      }
      monthWrapper.appendChild(grid);
      calendarElement.appendChild(monthWrapper);
      if (focusNavigation) {
        titleText.focus();
      }
    }
    moreButton?.addEventListener('click', () => {
      const next = months.findIndex(month => !listMonths.has(month));
      if (next >= 0) {
        void navigate(next, 'more');
      }
    });
    renderAvailability();
    if (schedule.paged) {
      slotDataElement.querySelectorAll('input[type="radio"]').forEach(radio => radio.remove());
      form.querySelector('.rrze-appointment__fallback-times')?.remove();
      clearMonthError();
    }
    const storedSlot = sessionStorage.getItem('rrze_appt_slot');
    const storedPage = sessionStorage.getItem('rrze_appt_page');
    const storedBlock = sessionStorage.getItem('rrze_appt_block');
    const storedIndex = storedSlot ? months.indexOf(storedSlot.slice(0, 7)) : -1;
    if (storedSlot && !readOnly && storedIndex >= 0 && !allowBookingsWithoutSso && (!storedPage || storedPage === window.location.href.split('#')[0]) && (!storedBlock || storedBlock === form.dataset.blockId)) {
      for (const key of ['rrze_appt_slot', 'rrze_appt_page', 'rrze_appt_block']) {
        sessionStorage.removeItem(key);
      }
      void navigate(storedIndex, 'restore', storedSlot);
    } else if (schedule.paged && !availableDates.length && months.length > 1) {
      // A cached first month can expire before the visitor opens the page.
      void navigate(1, 'initial');
    }
  }
  document.querySelectorAll('form.rrze-appointment').forEach((form, index) => {
    initializeAppointmentForm(form, `rrze-appt-${index + 1}`);
  });
}

/***/ },

/***/ "./src/frontend/booking-dialog.ts"
/*!****************************************!*\
  !*** ./src/frontend/booking-dialog.ts ***!
  \****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   openBookingDialog: () => (/* binding */ openBookingDialog)
/* harmony export */ });
/* harmony import */ var _scheduling_dates__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../scheduling/dates */ "./src/scheduling/dates.ts");
/* harmony import */ var _api__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./api */ "./src/frontend/api.ts");
/* harmony import */ var _slot_parser__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./slot-parser */ "./src/frontend/slot-parser.ts");



function openBookingDialog({
  booker = {},
  form,
  frontendLocale,
  i18n,
  instanceId,
  slotValue,
  triggerButton = null,
  isSlotTooFarInAdvance,
  isSlotUnavailable,
  onBookingSucceeded,
  onSlotSelected
}) {
  const existingDialog = document.querySelector('.rrze-appointment__overlay-box[role="dialog"]');
  if (existingDialog) {
    existingDialog.focus();
    return;
  }
  if (isSlotUnavailable(slotValue)) {
    return;
  }
  const parsedSlot = (0,_slot_parser__WEBPACK_IMPORTED_MODULE_2__.parseSlotValue)(slotValue);
  if (!parsedSlot.date || !parsedSlot.time) {
    return;
  }
  const isOpeningNotification = isSlotTooFarInAdvance(slotValue);
  onSlotSelected(slotValue);
  form.querySelectorAll('.rrze-appointment__slot-button.is-active').forEach(activeButton => activeButton.classList.remove('is-active'));
  triggerButton?.classList.add('is-active');
  const titleId = `${instanceId}-dialog-title`;
  const introId = `${instanceId}-dialog-intro`;
  const appointmentId = `${instanceId}-dialog-appointment`;
  const statusId = `${instanceId}-dialog-status`;
  const overlayElement = document.createElement('div');
  overlayElement.className = 'rrze-appointment__overlay';
  const dialogElement = document.createElement('div');
  dialogElement.className = 'rrze-appointment__overlay-box';
  dialogElement.setAttribute('role', 'dialog');
  dialogElement.setAttribute('aria-modal', 'true');
  dialogElement.tabIndex = -1;
  dialogElement.setAttribute('aria-labelledby', titleId);
  dialogElement.setAttribute('aria-describedby', `${introId} ${appointmentId}`);
  const dialogHeader = document.createElement('div');
  dialogHeader.className = 'rrze-appointment__overlay-header';
  const dialogHeading = document.createElement('h2');
  dialogHeading.className = 'rrze-appointment__overlay-title';
  dialogHeading.id = titleId;
  dialogHeading.textContent = isOpeningNotification ? i18n.notifyDialogTitle || 'Notify me when booking opens' : i18n.dialogTitle || 'Request appointment';
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'rrze-appointment__overlay-close';
  closeButton.setAttribute('aria-label', i18n.closeDialog || 'Close dialog');
  closeButton.textContent = '×';
  dialogHeader.appendChild(dialogHeading);
  dialogHeader.appendChild(closeButton);
  const dialogIntroduction = document.createElement('p');
  dialogIntroduction.className = 'rrze-appointment__overlay-intro';
  dialogIntroduction.id = introId;
  dialogIntroduction.textContent = isOpeningNotification ? i18n.notifyDialogIntro || 'Enter your details and we will email you as soon as this appointment opens for booking.' : i18n.dialogIntro || 'Enter your details to request this appointment. You will receive an email to confirm it.';
  const appointmentSummary = document.createElement('div');
  appointmentSummary.className = 'rrze-appointment__overlay-appointment';
  appointmentSummary.id = appointmentId;
  const appointmentLabel = document.createElement('span');
  appointmentLabel.className = 'rrze-appointment__overlay-appointment-label';
  appointmentLabel.textContent = i18n.selectedAppointment || 'Selected appointment';
  const appointmentDate = document.createElement('strong');
  appointmentDate.className = 'rrze-appointment__overlay-appointment-date';
  appointmentDate.textContent = (0,_scheduling_dates__WEBPACK_IMPORTED_MODULE_0__.formatDateDisplay)(parsedSlot.date, frontendLocale);
  const appointmentTime = document.createElement('span');
  appointmentTime.className = 'rrze-appointment__overlay-appointment-time';
  appointmentTime.textContent = parsedSlot.endTime ? `${parsedSlot.time}–${parsedSlot.endTime}` : parsedSlot.time;
  appointmentSummary.appendChild(appointmentLabel);
  appointmentSummary.appendChild(appointmentDate);
  appointmentSummary.appendChild(appointmentTime);
  const previousBodyOverflow = document.body.style.overflow;
  const inertPageElements = [];
  function isolateDialog() {
    Array.from(document.body.children).forEach(child => {
      if (child !== overlayElement && child instanceof HTMLElement && !child.hasAttribute('inert')) {
        child.setAttribute('inert', '');
        inertPageElements.push(child);
      }
    });
  }
  function restorePage() {
    inertPageElements.forEach(pageElement => {
      pageElement.removeAttribute('inert');
    });
  }
  function getFocusableElements() {
    return Array.from(dialogElement.querySelectorAll('input, textarea, select, button:not([disabled]), [tabindex]:not([tabindex="-1"])'));
  }
  function trapFocus(keyboardEvent) {
    if (keyboardEvent.key !== 'Tab') {
      return;
    }
    const focusableElements = getFocusableElements();
    if (focusableElements.length === 0) {
      return;
    }
    const firstFocusableElement = focusableElements[0];
    const lastFocusableElement = focusableElements[focusableElements.length - 1];
    if (!lastFocusableElement) {
      return;
    }
    if (keyboardEvent.shiftKey) {
      if (dialogElement.ownerDocument.activeElement === firstFocusableElement) {
        keyboardEvent.preventDefault();
        lastFocusableElement.focus();
      }
    } else if (dialogElement.ownerDocument.activeElement === lastFocusableElement) {
      keyboardEvent.preventDefault();
      firstFocusableElement.focus();
    }
  }
  const dialogForm = document.createElement('form');
  dialogForm.className = 'rrze-appointment__overlay-form';
  dialogForm.noValidate = true;
  const formFields = document.createElement('div');
  formFields.className = 'rrze-appointment__overlay-fields';
  const nameLabel = document.createElement('label');
  nameLabel.className = 'rrze-appointment__overlay-label';
  const nameLabelText = document.createElement('span');
  nameLabelText.textContent = `${i18n.yourName || 'Name'} (${i18n.required || 'required'})`;
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = `${instanceId}-name`;
  nameInput.className = 'rrze-appointment__overlay-name';
  nameInput.autocomplete = 'name';
  nameInput.placeholder = i18n.namePlaceholder || 'First and last name';
  nameInput.value = booker.bookerName || '';
  nameInput.readOnly = Boolean(booker.bookerName);
  nameInput.required = true;
  nameLabel.appendChild(nameLabelText);
  nameLabel.appendChild(nameInput);
  const emailLabel = document.createElement('label');
  emailLabel.className = 'rrze-appointment__overlay-label';
  const emailLabelText = document.createElement('span');
  emailLabelText.textContent = `${i18n.yourEmail || 'Email address'} (${i18n.required || 'required'})`;
  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.id = `${instanceId}-email`;
  emailInput.className = 'rrze-appointment__overlay-email';
  emailInput.autocomplete = 'email';
  emailInput.placeholder = 'name@example.com';
  emailInput.value = booker.bookerEmail || '';
  emailInput.readOnly = Boolean(booker.bookerEmail);
  emailInput.required = true;
  emailLabel.appendChild(emailLabelText);
  emailLabel.appendChild(emailInput);
  const waitlistLabel = document.createElement('label');
  waitlistLabel.className = 'rrze-appointment__overlay-waitlist rrze-appointment__overlay-label--wide';
  const waitlistCheckbox = document.createElement('input');
  waitlistCheckbox.type = 'checkbox';
  waitlistCheckbox.className = 'rrze-appointment__overlay-waitlist-checkbox';
  waitlistLabel.appendChild(waitlistCheckbox);
  waitlistLabel.appendChild(document.createTextNode(` ${i18n.waitlist || 'Notify me if an earlier appointment becomes available.'}`));
  const statusMessage = document.createElement('p');
  statusMessage.id = statusId;
  statusMessage.className = 'rrze-appointment__overlay-status is-hidden';
  statusMessage.setAttribute('role', 'status');
  statusMessage.setAttribute('aria-live', 'polite');
  statusMessage.setAttribute('aria-atomic', 'true');
  const dialogActions = document.createElement('div');
  dialogActions.className = 'rrze-appointment__overlay-actions';
  const confirmButton = document.createElement('button');
  confirmButton.type = 'submit';
  confirmButton.className = 'rrze-appointment__overlay-confirm';
  confirmButton.textContent = isOpeningNotification ? i18n.notifyButton || 'Notify me' : i18n.book || 'Request appointment';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'rrze-appointment__overlay-cancel';
  cancelButton.textContent = i18n.cancel || 'Cancel';
  let isClosed = false;
  let isSubmitting = false;
  function closeBookingDialog() {
    if (isClosed || isSubmitting) {
      return;
    }
    isClosed = true;
    document.removeEventListener('keydown', handleDocumentKeyDown);
    document.body.style.overflow = previousBodyOverflow;
    restorePage();
    overlayElement.remove();
    if (triggerButton?.isConnected && !triggerButton.disabled) {
      triggerButton.focus();
      return;
    }
    const replacementSlotButton = Array.from(form.querySelectorAll('.rrze-appointment__slot-button')).find(button => button.dataset.slotValue === slotValue && !button.disabled);
    const focusFallback = replacementSlotButton || form.querySelector('.rrze-appointment__day-slots:not(.is-hidden) .rrze-appointment__day-slots-title') || form.querySelector('.rrze-appointment__calendar-month-title') || form.querySelector('.rrze-appointment__availability-status:not(.is-hidden)');
    focusFallback?.focus();
  }
  function handleDocumentKeyDown(keyboardEvent) {
    if (keyboardEvent.key === 'Escape') {
      closeBookingDialog();
    }
  }
  function clearStatus() {
    statusMessage.textContent = '';
    statusMessage.className = 'rrze-appointment__overlay-status is-hidden';
    statusMessage.setAttribute('role', 'status');
    statusMessage.setAttribute('aria-live', 'polite');
  }
  function showStatus(message, type) {
    statusMessage.textContent = message;
    statusMessage.className = `rrze-appointment__overlay-status is-${type}`;
    statusMessage.setAttribute('role', type === 'error' ? 'alert' : 'status');
    statusMessage.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  }
  function showFieldError(input, message) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', statusId);
    input.setAttribute('aria-errormessage', statusId);
    showStatus(message, 'error');
    input.focus();
  }
  [nameInput, emailInput].forEach(input => {
    const clearFieldError = () => {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      input.removeAttribute('aria-errormessage');
      if (statusMessage.classList.contains('is-error')) {
        clearStatus();
      }
    };
    input.addEventListener('input', clearFieldError);
    input.addEventListener('change', clearFieldError);
  });
  closeButton.addEventListener('click', closeBookingDialog);
  cancelButton.addEventListener('click', closeBookingDialog);
  overlayElement.addEventListener('click', mouseEvent => {
    if (mouseEvent.target === overlayElement) {
      closeBookingDialog();
    }
  });
  overlayElement.addEventListener('keydown', trapFocus);
  document.addEventListener('keydown', handleDocumentKeyDown);
  dialogForm.addEventListener('submit', submitEvent => {
    submitEvent.preventDefault();
    if (isSubmitting) {
      return;
    }
    clearStatus();
    const bookerName = nameInput.value.trim();
    if (!bookerName) {
      showFieldError(nameInput, i18n.nameRequired || 'Enter your name.');
      return;
    }
    const bookerEmail = emailInput.value.trim();
    const hasValidEmailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bookerEmail);
    if (!bookerEmail || !hasValidEmailFormat) {
      showFieldError(emailInput, i18n.emailRequired || 'Enter a valid email address.');
      return;
    }
    confirmButton.disabled = true;
    cancelButton.disabled = true;
    closeButton.disabled = true;
    isSubmitting = true;
    dialogForm.setAttribute('aria-busy', 'true');
    showStatus(isOpeningNotification ? i18n.notifySending || 'Saving notification…' : i18n.booking || 'Sending request…', 'loading');
    const bookingFormData = new FormData();
    bookingFormData.append('action', isOpeningNotification ? 'rrze_appointment_notify_opening' : 'rrze_appointment_book');
    bookingFormData.append('nonce', window.rrze_appointment?.nonce || '');
    bookingFormData.append('slot', slotValue);
    bookingFormData.append('post_id', form.dataset.postId || '0');
    bookingFormData.append('block_id', form.dataset.blockId || '');
    bookingFormData.append('booker_email', bookerEmail);
    bookingFormData.append('booker_name', bookerName);
    bookingFormData.append('booker_waitlist', waitlistCheckbox.checked ? '1' : '0');
    (0,_api__WEBPACK_IMPORTED_MODULE_1__.submitAppointment)(bookingFormData).then(bookingResponse => {
      if (bookingResponse.success) {
        const responseData = typeof bookingResponse.data === 'object' ? bookingResponse.data : null;
        if (isOpeningNotification && responseData?.redirectUrl) {
          window.location.assign(responseData.redirectUrl);
          return;
        }
        if (!isOpeningNotification) {
          onBookingSucceeded(slotValue);
        }
        isSubmitting = false;
        dialogForm.removeAttribute('aria-busy');
        showStatus(isOpeningNotification ? i18n.notifySuccess || 'We will email you when this appointment opens for booking.' : i18n.booked || 'Check your inbox to confirm the appointment. We sent a confirmation link to your email address.', 'success');
        formFields.hidden = true;
        dialogIntroduction.hidden = true;
        dialogHeading.textContent = isOpeningNotification ? i18n.notifySuccessTitle || 'Notification registered' : i18n.successTitle || 'Check your inbox';
        dialogHeading.tabIndex = -1;
        dialogElement.classList.add('is-success');
        confirmButton.remove();
        cancelButton.textContent = i18n.close || 'Close';
        cancelButton.disabled = false;
        closeButton.disabled = false;
        dialogHeading.focus();
        return;
      }
      isSubmitting = false;
      dialogForm.removeAttribute('aria-busy');
      const responseMessage = typeof bookingResponse.data === 'string' ? bookingResponse.data : bookingResponse.data?.message;
      showStatus(responseMessage || i18n.bookingError || "We couldn't request this appointment. Please try again.", 'error');
      confirmButton.disabled = false;
      cancelButton.disabled = false;
      closeButton.disabled = false;
    }).catch(() => {
      isSubmitting = false;
      dialogForm.removeAttribute('aria-busy');
      showStatus(i18n.networkError || 'Connection problem. Check your internet connection and try again.', 'error');
      confirmButton.disabled = false;
      cancelButton.disabled = false;
      closeButton.disabled = false;
    });
  });
  dialogActions.appendChild(cancelButton);
  dialogActions.appendChild(confirmButton);
  formFields.appendChild(nameLabel);
  formFields.appendChild(emailLabel);
  if (!isOpeningNotification) {
    formFields.appendChild(waitlistLabel);
  }
  dialogForm.appendChild(formFields);
  dialogForm.appendChild(statusMessage);
  dialogForm.appendChild(dialogActions);
  dialogElement.appendChild(dialogHeader);
  dialogElement.appendChild(dialogIntroduction);
  dialogElement.appendChild(appointmentSummary);
  dialogElement.appendChild(dialogForm);
  overlayElement.appendChild(dialogElement);
  document.body.appendChild(overlayElement);
  document.body.style.overflow = 'hidden';
  if (!nameInput.value) {
    nameInput.focus();
  } else if (!emailInput.value) {
    emailInput.focus();
  } else {
    confirmButton.focus();
  }
  isolateDialog();
}

/***/ },

/***/ "./src/frontend/bootstrap.ts"
/*!***********************************!*\
  !*** ./src/frontend/bootstrap.ts ***!
  \***********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _appointment_form__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./appointment-form */ "./src/frontend/appointment-form.ts");

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _appointment_form__WEBPACK_IMPORTED_MODULE_0__.initializeAppointmentForms);
} else {
  (0,_appointment_form__WEBPACK_IMPORTED_MODULE_0__.initializeAppointmentForms)();
}

/***/ },

/***/ "./src/frontend/calendar.ts"
/*!**********************************!*\
  !*** ./src/frontend/calendar.ts ***!
  \**********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   formatMonthTitle: () => (/* binding */ formatMonthTitle),
/* harmony export */   getWeekdayLabels: () => (/* binding */ getWeekdayLabels),
/* harmony export */   resolveFrontendLocale: () => (/* binding */ resolveFrontendLocale),
/* harmony export */   toDateString: () => (/* binding */ toDateString)
/* harmony export */ });
function resolveFrontendLocale() {
  const requestedLocale = window.rrze_appointment?.locale || document.documentElement.lang || 'de-DE';
  try {
    new Intl.DateTimeFormat(requestedLocale).format();
    return requestedLocale;
  } catch (error) {
    return 'de-DE';
  }
}
function getWeekdayLabels(locale) {
  return Array.from({
    length: 7
  }, (unused, index) => {
    const date = new Date(2024, 0, index + 1);
    return {
      short: date.toLocaleDateString(locale, {
        weekday: 'short'
      }),
      long: date.toLocaleDateString(locale, {
        weekday: 'long'
      })
    };
  });
}
function formatMonthTitle(date, locale) {
  return date.toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric'
  });
}
function toDateString(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/***/ },

/***/ "./src/frontend/month-schedule.ts"
/*!****************************************!*\
  !*** ./src/frontend/month-schedule.ts ***!
  \****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MonthSchedule: () => (/* binding */ MonthSchedule)
/* harmony export */ });
/* harmony import */ var _slot_parser__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./slot-parser */ "./src/frontend/slot-parser.ts");


/** Canonical slot identifiers and their absolute Unix start times in seconds. */

/** Combines the first rendered month with on-demand responses for the same block. */
class MonthSchedule {
  timestamps = new Map();
  loaded = new Set();
  pending = new Map();
  /**
   * Reads this form's seed, or the radio inputs from an earlier cached page.
   *
   * @param form      Published form used to identify the block.
   * @param container Embedded JSON or cached slot inputs.
   */
  constructor(form, container) {
    this.form = form;
    const json = container.querySelector('script[type="application/json"]')?.textContent;
    this.paged = !!json;
    if (json) {
      const seed = JSON.parse(json);
      this.months = seed.months;
      this.dates = new Map();
      this.previewMonths = seed.previewMonths;
      this.store(this.months[0], seed.slots);
    } else {
      this.dates = (0,_slot_parser__WEBPACK_IMPORTED_MODULE_0__.buildSlotsByDate)(Array.from(container.querySelectorAll('input[type="radio"]')));
      this.months = Array.from(new Set(Array.from(this.dates.keys(), date => date.slice(0, 7)))).sort();
      this.loaded = new Set(this.months);
    }
  }

  /**
   * Returns whether this month is ready for synchronous navigation.
   *
   * @param month ISO calendar month.
   * @return Whether this month is loaded.
   */
  has(month) {
    return this.loaded.has(month);
  }

  /**
   * Validates the complete response before making its times visible to the calendar.
   *
   * @param month Expected ISO calendar month.
   * @param times Canonical slots mapped to Unix timestamps.
   */
  store(month, times) {
    if (!times || typeof times !== 'object') {
      throw new Error('Invalid calendar month');
    }
    const days = new Map();
    for (const [value, timestamp] of Object.entries(times)) {
      const {
        date,
        time,
        endTime
      } = (0,_slot_parser__WEBPACK_IMPORTED_MODULE_0__.parseSlotValue)(value);
      if (date.slice(0, 7) !== month || !endTime || !Number.isFinite(timestamp)) {
        throw new Error('Invalid appointment time');
      }
      const slots = days.get(date) || [];
      slots.push({
        value,
        time,
        label: time + ' - ' + endTime
      });
      days.set(date, slots);
    }
    for (const [date, slots] of days) {
      this.dates.set(date, slots);
      for (const slot of slots) {
        this.timestamps.set(slot.value, times[slot.value]);
      }
    }
    this.loaded.add(month);
  }

  /**
   * Coalesces overlapping requests for a month and allows retry after a failure.
   *
   * @param month ISO month from the published index.
   * @return Promise that resolves when all times are available.
   */
  load(month) {
    if (this.has(month)) {
      return Promise.resolve();
    }
    let request = this.pending.get(month);
    if (!request) {
      request = this.fetchMonth(month).finally(() => this.pending.delete(month));
      this.pending.set(month, request);
    }
    return request;
  }

  /**
   * Reads a published month with the page's cookies, or uses the authorized draft preview.
   *
   * @param month ISO month selected in this form.
   */
  async fetchMonth(month) {
    if (this.previewMonths && Object.prototype.hasOwnProperty.call(this.previewMonths, month)) {
      this.store(month, this.previewMonths[month]);
      return;
    }
    const body = new FormData();
    body.set('action', 'rrze_appointment_get_month');
    body.set('month', month);
    body.set('post_id', this.form.dataset.postId || '');
    body.set('block_id', this.form.dataset.blockId || '');
    body.set('nonce', window.rrze_appointment?.nonce || '');
    const response = await fetch(window.rrze_appointment?.ajaxUrl || '/wp-admin/admin-ajax.php', {
      method: 'POST',
      body,
      credentials: 'same-origin',
      mode: 'same-origin',
      cache: 'no-store'
    });
    if (!response.ok) {
      throw new Error('Calendar request failed');
    }
    const result = await response.json();
    if (result?.success !== true || result.data?.month !== month) {
      throw new Error('Unexpected calendar month');
    }
    this.store(month, result.data.slots);
  }
}

/***/ },

/***/ "./src/frontend/slot-parser.ts"
/*!*************************************!*\
  !*** ./src/frontend/slot-parser.ts ***!
  \*************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   buildSlotsByDate: () => (/* binding */ buildSlotsByDate),
/* harmony export */   parseSlotValue: () => (/* binding */ parseSlotValue)
/* harmony export */ });
function parseSlotValue(value) {
  const slotString = String(value || '').trim();
  const match = slotString.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})(?:-(\d{1,2}:\d{2}))?/);
  return {
    date: match?.[1] || '',
    time: match?.[2] || '',
    endTime: match?.[3] || '',
    value: slotString
  };
}
function formatSlotLabel(value) {
  const parsed = parseSlotValue(value);
  if (!parsed.time) {
    return '';
  }
  return parsed.endTime ? `${parsed.time} - ${parsed.endTime}` : parsed.time;
}
function buildSlotsByDate(inputs) {
  const slotsByDate = new Map();
  inputs.forEach(input => {
    const value = input.value || '';
    const parsed = parseSlotValue(value);
    if (!parsed.date) {
      return;
    }
    const label = input.dataset.label?.trim() || input.closest('button')?.textContent?.trim() || input.closest('label')?.querySelector('span')?.textContent?.trim() || formatSlotLabel(value) || value;
    const slots = slotsByDate.get(parsed.date) || [];
    slots.push({
      value,
      label,
      time: parsed.time
    });
    slotsByDate.set(parsed.date, slots);
  });
  return slotsByDate;
}

/***/ },

/***/ "./src/scheduling/booking-window.ts"
/*!******************************************!*\
  !*** ./src/scheduling/booking-window.ts ***!
  \******************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   isBookingClosed: () => (/* binding */ isBookingClosed),
/* harmony export */   isBookingNotOpen: () => (/* binding */ isBookingNotOpen)
/* harmony export */ });
const MILLISECONDS_PER_MINUTE = 60 * 1000;
function isBookingClosed(slotStart, now, bookingCutoffMinutes) {
  const normalizedCutoffMinutes = Math.max(0, bookingCutoffMinutes || 0);
  return slotStart.getTime() - now.getTime() <= normalizedCutoffMinutes * MILLISECONDS_PER_MINUTE;
}
function isBookingNotOpen(slotStart, now, bookingMaxAdvanceMinutes) {
  const normalizedMaxAdvanceMinutes = Math.max(0, bookingMaxAdvanceMinutes || 0);
  return normalizedMaxAdvanceMinutes > 0 && slotStart.getTime() - now.getTime() > normalizedMaxAdvanceMinutes * MILLISECONDS_PER_MINUTE;
}

/***/ },

/***/ "./src/scheduling/dates.ts"
/*!*********************************!*\
  !*** ./src/scheduling/dates.ts ***!
  \*********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   formatDate: () => (/* binding */ formatDate),
/* harmony export */   formatDateDisplay: () => (/* binding */ formatDateDisplay),
/* harmony export */   formatDateLongDisplay: () => (/* binding */ formatDateLongDisplay),
/* harmony export */   formatDateWithWeekdayDisplay: () => (/* binding */ formatDateWithWeekdayDisplay),
/* harmony export */   getCalendarDates: () => (/* binding */ getCalendarDates),
/* harmony export */   getDateRange: () => (/* binding */ getDateRange),
/* harmony export */   getWorkweekMonthGridCells: () => (/* binding */ getWorkweekMonthGridCells),
/* harmony export */   normalizeDateList: () => (/* binding */ normalizeDateList),
/* harmony export */   parseDateString: () => (/* binding */ parseDateString)
/* harmony export */ });
const MAX_DATE_RANGE_DAYS = 366;

/**
 * Formats a local calendar date as `YYYY-MM-DD` without a timezone conversion.
 * @param date Local JavaScript date to format.
 */
function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function getWorkweekMonthGridCells(year, monthIndex) {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const monthEnd = new Date(year, monthIndex, daysInMonth);
  const firstWeekday = new Date(year, monthIndex, 1);
  while (firstWeekday <= monthEnd) {
    const dayOfWeek = firstWeekday.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      break;
    }
    firstWeekday.setDate(firstWeekday.getDate() + 1);
  }
  if (firstWeekday > monthEnd) {
    return [];
  }
  const cells = [];
  const firstWeekdayIndex = (firstWeekday.getDay() + 6) % 7;
  for (let index = 0; index < firstWeekdayIndex; index += 1) {
    cells.push({
      type: 'empty'
    });
  }
  const cursor = new Date(firstWeekday);
  while (cursor <= monthEnd) {
    const dayOfWeek = cursor.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      cells.push({
        type: 'day',
        day: cursor.getDate(),
        dateString: formatDate(cursor)
      });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const trailingCells = (5 - cells.length % 5) % 5;
  for (let index = 0; index < trailingCells; index += 1) {
    cells.push({
      type: 'empty'
    });
  }
  return cells;
}
function parseDateString(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  return new Date(year, month - 1, day);
}
function formatDateDisplay(dateString, locale = 'de-DE') {
  const date = parseDateString(dateString);
  return date ? date.toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }) : dateString;
}
function formatDateWithWeekdayDisplay(dateString, locale = 'de-DE') {
  const date = parseDateString(dateString);
  return date ? date.toLocaleDateString(locale, {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }) : dateString;
}
function formatDateLongDisplay(dateString, locale = 'de-DE') {
  const date = parseDateString(dateString);
  return date ? date.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }) : dateString;
}
function normalizeDateList(values) {
  if (!Array.isArray(values)) {
    return [];
  }
  return [...new Set(values.map(value => {
    if (typeof value === 'string') {
      return value.slice(0, 10);
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return formatDate(value);
    }
    return '';
  }).filter(Boolean))].sort();
}
function getDateRange(startDate, endDate) {
  if (!startDate || !endDate || endDate < startDate) {
    return [];
  }
  const fromDate = new Date(`${startDate}T00:00:00`);
  const toDate = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return [];
  }
  const dates = [];
  const currentDate = new Date(fromDate);
  while (currentDate <= toDate) {
    dates.push(formatDate(currentDate));
    currentDate.setDate(currentDate.getDate() + 1);
    if (dates.length >= MAX_DATE_RANGE_DAYS) {
      break;
    }
  }
  return dates;
}
function getCalendarDates(attributes) {
  const selectedDates = normalizeDateList(attributes.selectedDates);
  if (selectedDates.length > 0) {
    return selectedDates;
  }
  if (!attributes.startDate) {
    return [];
  }
  const endDate = attributes.useEndDate && attributes.endDate ? attributes.endDate : attributes.startDate;
  return getDateRange(attributes.startDate, endDate);
}

/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	var __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		var cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			var e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/define property getters */
/******/ 	(() => {
/******/ 		// define getter functions for harmony exports
/******/ 		__webpack_require__.d = (exports, definition) => {
/******/ 			for(var key in definition) {
/******/ 				if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 					Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 				}
/******/ 			}
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	(() => {
/******/ 		__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop))
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	(() => {
/******/ 		// define __esModule on exports
/******/ 		__webpack_require__.r = (exports) => {
/******/ 			if(typeof Symbol !== 'undefined' && Symbol.toStringTag) {
/******/ 				Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
/******/ 			}
/******/ 			Object.defineProperty(exports, '__esModule', { value: true });
/******/ 		};
/******/ 	})();
/******/ 	
/************************************************************************/
var __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!*********************!*\
  !*** ./src/view.ts ***!
  \*********************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _frontend_bootstrap__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./frontend/bootstrap */ "./src/frontend/bootstrap.ts");

})();

/******/ })()
;
//# sourceMappingURL=view.js.map