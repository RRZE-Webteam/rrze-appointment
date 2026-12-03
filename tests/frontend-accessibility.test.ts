function renderAppointment(
	bookedSlots: string[] = [],
	bookingMaxAdvance = 0,
	disableSso = true
): HTMLFormElement {
	document.body.innerHTML = `
		<form
			class="rrze-appointment"
			data-disable-sso="${ disableSso ? 1 : 0 }"
			data-hide-weekends="0"
			data-post-id="1"
			data-block-id="test"
			data-booking-max-advance="${ bookingMaxAdvance }"
		>
			<fieldset>
				<legend>Office hours</legend>
				<div class="rrze-appointment__calendar"></div>
				<p class="rrze-appointment__availability-status is-hidden" role="status" aria-live="polite"></p>
				<div class="rrze-appointment__day-slots is-hidden">
					<h3 class="rrze-appointment__day-slots-title">Times on selected day</h3>
					<div class="rrze-appointment__day-slots-list"></div>
				</div>
				<div class="rrze-appointment__slot-data" hidden aria-hidden="true">
					<input type="radio" name="rrze_appointment_slot" value="2099-01-20 10:00-10:30" data-label="10:00 - 10:30">
					<input type="radio" name="rrze_appointment_slot" value="2099-02-02 14:00-14:30" data-label="14:00 - 14:30">
				</div>
				<p class="rrze-appointment__selected-info is-hidden" role="status" aria-live="polite"></p>
			</fieldset>
		</form>`;

	window.rrze_appointment = {
		bookedSlots,
		locale: 'en-GB',
		i18n: {
			available: 'available appointments',
			availableOn: 'Available appointments on %s',
			appointmentsOn: 'Appointments on %s',
			bookingAdvanceDay:
				'These appointments can only be booked %d day in advance.',
			bookingAdvanceDays:
				'These appointments can only be booked %d days in advance.',
			chooseDate: 'Choose an appointment date',
			confirmationDeadline:
				'You have 30 minutes from the time of your request to confirm.',
			nextMonth: 'Next month',
			noSlotsAvailable: 'No time slots available.',
			notifyButton: 'Notify me',
			notifyDialogIntro:
				'Enter your details and we will email you as soon as this appointment opens for booking.',
			notifyDialogTitle: 'Notify me when booking opens',
			notifySending: 'Saving notification…',
			notifySuccess:
				'We will email you when this appointment opens for booking.',
			notifySuccessTitle: 'Notification registered',
			previousMonth: 'Previous month',
			required: 'required',
			selected: 'selected',
			today: 'today',
			unavailable: 'no available appointments',
			notOpen: 'appointments not yet bookable',
		},
	};

	jest.resetModules();
	require( '../src/view' );
	document.dispatchEvent( new Event( 'DOMContentLoaded' ) );

	return document.querySelector< HTMLFormElement >(
		'form.rrze-appointment'
	) as HTMLFormElement;
}

describe( 'frontend calendar accessibility', () => {
	afterEach( () => {
		document.body.innerHTML = '';
		delete window.rrze_appointment;
		delete global.fetch;
		jest.useRealTimers();
	} );

	it( 'provides localized control names and preserves meaningful focus', () => {
		const form = renderAppointment();
		const weekdayLabels = Array.from(
			form.querySelectorAll( '.rrze-appointment__weekday' )
		).map( ( weekday ) => weekday.textContent );
		expect( weekdayLabels ).toEqual( [
			'Mon',
			'Tue',
			'Wed',
			'Thu',
			'Fri',
			'Sat',
			'Sun',
		] );
		const nextButton = form.querySelector< HTMLButtonElement >(
			'[data-direction="next"]'
		) as HTMLButtonElement;
		expect( nextButton.getAttribute( 'aria-label' ) ).toContain(
			'Next month'
		);

		nextButton.focus();
		nextButton.click();
		expect( nextButton.ownerDocument.activeElement ).toBe(
			form.querySelector( '.rrze-appointment__calendar-month-title' )
		);

		const availableDay = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__calendar-day.is-available'
		) as HTMLButtonElement;
		expect( availableDay.getAttribute( 'aria-label' ) ).toContain(
			'available appointments'
		);
		expect( availableDay.getAttribute( 'aria-label' ) ).toContain(
			'February 2099'
		);

		availableDay.focus();
		availableDay.click();
		expect( availableDay.ownerDocument.activeElement ).toBe(
			form.querySelector( '.rrze-appointment__day-slots-title' )
		);
		expect( availableDay.getAttribute( 'aria-pressed' ) ).toBe( 'false' );
		expect(
			form
				.querySelector( '.rrze-appointment__calendar-day.is-active' )
				?.getAttribute( 'aria-pressed' )
		).toBe( 'true' );
		const selectedDateSlot = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__slot-button'
		) as HTMLButtonElement;
		expect( selectedDateSlot.getAttribute( 'aria-label' ) ).toContain(
			'2 February 2099'
		);
		expect( selectedDateSlot.getAttribute( 'aria-label' ) ).not.toContain(
			'20 January 2099'
		);
	} );

	it( 'announces when filtering leaves no available appointments', () => {
		const form = renderAppointment( [
			'2099-01-20 10:00-10:30',
			'2099-02-02 14:00-14:30',
		] );
		const status = form.querySelector(
			'.rrze-appointment__availability-status'
		);

		expect( status?.textContent ).toBe( 'No time slots available.' );
		expect( status?.classList.contains( 'is-hidden' ) ).toBe( false );
	} );

	it( 'registers opening notifications for appointments outside the advance window', async () => {
		jest.useFakeTimers();
		jest.setSystemTime( new Date( '2099-01-10T09:00:00' ) );

		const form = renderAppointment( [], 14 * 24 * 60 );
		const availableDays = Array.from(
			form.querySelectorAll< HTMLButtonElement >(
				'.rrze-appointment__calendar-day.is-available'
			)
		);

		expect( availableDays ).toHaveLength( 1 );
		expect( availableDays[ 0 ].getAttribute( 'aria-label' ) ).toContain(
			'20 January 2099'
		);

		form
			.querySelector< HTMLButtonElement >( '[data-direction="next"]' )
			?.click();
		const notOpenDay = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__calendar-day.is-not-open'
		) as HTMLButtonElement;
		expect( notOpenDay.disabled ).toBe( false );
		expect( notOpenDay.getAttribute( 'aria-label' ) ).toContain(
			'appointments not yet bookable'
		);

		notOpenDay.click();
		const notOpenSlot = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__slot-button.is-not-open'
		) as HTMLButtonElement;
		expect( notOpenSlot.disabled ).toBe( false );
		expect( notOpenSlot.getAttribute( 'aria-label' ) ).toContain(
			'These appointments can only be booked 14 days in advance.'
		);
		expect(
			form.querySelector( '.rrze-appointment__booking-window-notice' )
				?.textContent
		).toBe( 'These appointments can only be booked 14 days in advance.' );
		expect(
			form.querySelector( '.rrze-appointment__day-slots-title' )
				?.textContent
		).toContain( 'Appointments on' );

		notOpenSlot.click();
		expect(
			document.querySelector( '.rrze-appointment__overlay-title' )
				?.textContent
		).toBe( 'Notify me when booking opens' );
		expect(
			document.querySelector( '.rrze-appointment__overlay-confirm' )
				?.textContent
		).toBe( 'Notify me' );
		expect(
			document.querySelector( '.rrze-appointment__overlay-waitlist' )
		).toBeNull();

		const fetchMock = jest.fn().mockImplementation(
			() =>
				new Promise( () => {
					// Keep the request pending; this test only inspects its payload.
				} )
		);
		global.fetch = fetchMock as typeof fetch;
		const nameInput = document.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-name'
		) as HTMLInputElement;
		const emailInput = document.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-email'
		) as HTMLInputElement;
		nameInput.value = 'Ada Lovelace';
		emailInput.value = 'Ada+Termin@MÜLLER.DE';
		expect( emailInput.form?.noValidate ).toBe( true );
		document
			.querySelector< HTMLFormElement >(
				'.rrze-appointment__overlay-form'
			)
			?.dispatchEvent(
				new Event( 'submit', { bubbles: true, cancelable: true } )
			);
		await Promise.resolve();
		await Promise.resolve();

		const requestBody = fetchMock.mock.calls[ 0 ][ 1 ].body as FormData;
		expect( requestBody.get( 'action' ) ).toBe(
			'rrze_appointment_notify_opening'
		);
		expect( requestBody.get( 'slot' ) ).toBe( '2099-02-02 14:00-14:30' );
		expect( requestBody.get( 'booker_email' ) ).toBe(
			'Ada+Termin@MÜLLER.DE'
		);
	} );

	it( 'submits Unicode email domains for server normalization when booking', async () => {
		const form = renderAppointment();
		form
			.querySelector< HTMLButtonElement >(
				'.rrze-appointment__slot-button'
			)
			?.click();
		const fetchMock = jest.fn().mockImplementation(
			() =>
				new Promise( () => {
					// Keep the request pending; this test only inspects its payload.
				} )
		);
		global.fetch = fetchMock as typeof fetch;
		const dialogForm = document.querySelector< HTMLFormElement >(
			'.rrze-appointment__overlay-form'
		) as HTMLFormElement;
		const nameInput = dialogForm.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-name'
		) as HTMLInputElement;
		const emailInput = dialogForm.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-email'
		) as HTMLInputElement;
		nameInput.value = 'Ada Lovelace';
		emailInput.value = 'Ada+Termin@MÜLLER.DE';
		expect( dialogForm.noValidate ).toBe( true );
		dialogForm.dispatchEvent(
			new Event( 'submit', { bubbles: true, cancelable: true } )
		);
		await Promise.resolve();
		await Promise.resolve();
		expect( fetchMock ).toHaveBeenCalledTimes( 1 );
		const requestBody = fetchMock.mock.calls[ 0 ][ 1 ].body as FormData;
		expect( requestBody.get( 'action' ) ).toBe( 'rrze_appointment_book' );
		expect( requestBody.get( 'booker_email' ) ).toBe(
			'Ada+Termin@MÜLLER.DE'
		);
	} );

	it( 'shows the server rate-limit message on HTTP 429 and keeps the form usable', async () => {
		const form = renderAppointment();
		form
			.querySelector< HTMLButtonElement >(
				'.rrze-appointment__slot-button'
			)
			?.click();
		const message =
			'Too many requests. Please wait a few minutes and try again.';
		global.fetch = jest.fn().mockResolvedValue( {
			ok: false,
			status: 429,
			json: async () => ( { success: false, data: message } ),
		} );
		const dialogForm = document.querySelector< HTMLFormElement >(
			'.rrze-appointment__overlay-form'
		) as HTMLFormElement;
		const nameInput = dialogForm.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-name'
		) as HTMLInputElement;
		const emailInput = dialogForm.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-email'
		) as HTMLInputElement;
		nameInput.value = 'Ada Lovelace';
		emailInput.value = 'ada@example.org';
		dialogForm.dispatchEvent(
			new Event( 'submit', { bubbles: true, cancelable: true } )
		);
		await new Promise( ( resolve ) => setTimeout( resolve, 0 ) );
		expect(
			dialogForm.querySelector( '.rrze-appointment__overlay-status' )
				?.textContent
		).toBe( message );
		expect( emailInput.value ).toBe( 'ada@example.org' );
		expect( dialogForm.hasAttribute( 'aria-busy' ) ).toBe( false );
		expect(
			dialogForm.querySelector< HTMLButtonElement >(
				'.rrze-appointment__overlay-confirm'
			)?.disabled
		).toBe( false );
		expect(
			form.querySelector( '.rrze-appointment__slot-button' )
		).not.toBeNull();
	} );

	it( 'explains the email step before submission and focuses its instructions after a request', async () => {
		const form = renderAppointment();
		form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__slot-button'
		)!.click();
		const dialog =
			document.querySelector< HTMLElement >( '[role="dialog"]' )!;
		const dialogForm = dialog.querySelector( 'form' )!;
		const guidance = dialogForm.querySelector(
			'.rrze-appointment__overlay-guidance'
		)!;
		expect( guidance.textContent ).toContain(
			'How to confirm your appointment'
		);
		expect( guidance.textContent ).toContain(
			'select “Confirm appointment” on the next page'
		);
		expect( dialog.getAttribute( 'aria-describedby' ) ).toContain(
			guidance.id
		);

		dialogForm.querySelector< HTMLInputElement >( '[type="text"]' )!.value =
			'Ada Lovelace';
		const email = 'ada+$&@example.org';
		dialogForm.querySelector< HTMLInputElement >(
			'[type="email"]'
		)!.value = email;
		global.fetch = jest.fn().mockResolvedValue( {
			json: async () => ( { success: true, data: { reserved: true } } ),
		} );
		dialogForm.dispatchEvent(
			new Event( 'submit', { bubbles: true, cancelable: true } )
		);
		await new Promise( ( resolve ) => setTimeout( resolve, 0 ) );

		const status = dialogForm.querySelector( '[role="status"]' )!;
		const focusedHeading = dialog.ownerDocument.activeElement;
		expect( focusedHeading ).toBe( dialog.querySelector( 'h2' ) );
		expect( focusedHeading?.textContent ).toBe( 'Open your email now' );
		expect( status.textContent ).toContain(
			`We sent the link to ${ email }`
		);
		expect( status.textContent ).toContain(
			'select “Confirm appointment”'
		);
		expect( status.textContent ).toContain(
			'30 minutes from the time of your request'
		);
		expect( status.textContent ).not.toContain(
			'Other people can still book'
		);
		expect( status.classList.contains( 'is-pending' ) ).toBe( true );
		expect( dialog.getAttribute( 'aria-describedby' ) ).toContain(
			status.id
		);
		expect( dialog.getAttribute( 'aria-describedby' ) ).not.toContain(
			guidance.id
		);
		expect( dialog.querySelector( 'input' ) ).toBeNull();
	} );

	it( 'isolates the modal, associates errors, and restores focus', () => {
		const form = renderAppointment();
		const slotButton = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__slot-button'
		) as HTMLButtonElement;
		expect(
			form.querySelector( '.rrze-appointment__day-slots' )?.tagName
		).toBe( 'DIV' );
		expect( slotButton.getAttribute( 'aria-label' ) ).toContain(
			'10:00 - 10:30'
		);
		expect( slotButton.getAttribute( 'aria-label' ) ).toContain(
			'20 January 2099'
		);

		slotButton.click();
		expect( form.hasAttribute( 'inert' ) ).toBe( true );
		expect( document.querySelector( '[role="dialog"]' ) ).not.toBeNull();

		const dialogForm = document.querySelector< HTMLFormElement >(
			'.rrze-appointment__overlay-form'
		) as HTMLFormElement;
		expect( dialogForm.querySelector( 'textarea' ) ).toBeNull();
		dialogForm.dispatchEvent(
			new Event( 'submit', { bubbles: true, cancelable: true } )
		);
		const nameInput = dialogForm.querySelector< HTMLInputElement >(
			'.rrze-appointment__overlay-name'
		) as HTMLInputElement;
		expect( nameInput.getAttribute( 'aria-invalid' ) ).toBe( 'true' );
		expect( nameInput.getAttribute( 'aria-describedby' ) ).toBe(
			'rrze-appt-1-dialog-status'
		);

		document.dispatchEvent(
			new KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true } )
		);
		expect( form.hasAttribute( 'inert' ) ).toBe( false );
		expect( slotButton.ownerDocument.activeElement ).toBe( slotButton );
	} );
} );

describe( 'SSO booking failures', () => {
	afterEach( () => {
		document.body.innerHTML = '';
		delete window.rrze_appointment;
		delete global.fetch;
		sessionStorage.clear();
	} );

	it( 'shows an error without opening an empty form when REST is blocked', async () => {
		global.fetch = jest.fn().mockResolvedValue( { ok: false } );
		const form = renderAppointment( [], 0, false );
		const button = form.querySelector< HTMLButtonElement >(
			'.rrze-appointment__slot-button'
		)!;
		button.click();
		await new Promise( ( resolve ) => setTimeout( resolve, 0 ) );
		expect( document.querySelector( '[role="dialog"]' ) ).toBeNull();
		expect(
			form.querySelector( '.rrze-appointment__selected-info' )
				?.textContent
		).toContain( 'Unable to load your booking details' );
		expect( button.disabled ).toBe( false );
		expect( form.hasAttribute( 'aria-busy' ) ).toBe( false );
	} );

	it( 'shows an error without opening an empty form when the SSO session is missing after return', async () => {
		sessionStorage.setItem( 'rrze_appt_slot', '2099-01-20 10:00-10:30' );
		sessionStorage.setItem(
			'rrze_appt_page',
			window.location.href.split( '#' )[ 0 ]
		);
		global.fetch = jest.fn().mockResolvedValue( {
			ok: true,
			json: async () => ( { success: false } ),
		} );
		const form = renderAppointment( [], 0, false );
		await new Promise( ( resolve ) => setTimeout( resolve, 0 ) );
		expect( document.querySelector( '[role="dialog"]' ) ).toBeNull();
		expect(
			form.querySelector( '.rrze-appointment__selected-info' )
				?.textContent
		).toContain( 'Unable to load your booking details' );
		expect( form.hasAttribute( 'aria-busy' ) ).toBe( false );
	} );
} );
