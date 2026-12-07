export type BookingView = 'current' | 'past';
export type PrintPeriod = 'today' | 'days' | 'current' | 'past' | 'all';

export interface PrintBooking {
	date: string;
	dateLabel: string;
	time: string;
	title: string;
	hostKey: string;
	personName: string;
	bookerName: string;
}

export interface PrintResponse {
	items: PrintBooking[];
	sensitiveMode: boolean;
	hasPastView: boolean;
}

export interface AdminBooking {
	id: string;
	date: string;
	dateLabel: string;
	time: string;
	title: string;
	personName: string;
	bookerName: string;
	bookerEmail: string;
	anonymized: boolean;
}

export interface BookingsResponse {
	items: AdminBooking[];
	expiresInSeconds?: number;
	view: BookingView;
	hasPastView: boolean;
	canCancel: boolean;
	sensitiveMode: boolean;
	cancellationReasonEnabled: boolean;
}

export interface AdminConfig {
	url: string;
	cancelUrl: string;
	printUrl: string;
	canViewPast: boolean;
	nonce: string;
	loginUrl?: string;
	dashboardUrl?: string;
	accessMessages?: Record<
		string,
		{ title: string; description: string; action: string }
	>;
}

declare global {
	interface Window {
		rrzeAppointmentAdmin?: AdminConfig;
	}
}
