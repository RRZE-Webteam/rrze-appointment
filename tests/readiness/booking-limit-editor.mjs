/** Exercise Gutenberg's Duplicate action on an offer in the guarded audit site. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const [ root, postId ] = process.argv.slice( 2 );
const config = JSON.parse(
	await readFile( resolve( root, 'manifest.json' ), 'utf8' )
);
const site = new URL( config.nat_url );
if (
	site.origin !== 'http://127.0.0.1:' + config.port ||
	! config.database.startsWith( 'rrze_appt_audit_' ) ||
	resolve( config.wordpress ) !== resolve( root, 'wordpress' ) ||
	! /^\d+$/.test( postId )
) {
	throw new Error(
		'This editor test requires the disposable WordPress installation.'
	);
}

/**
 * Reads the persisted quota ID of each appointment block in document order.
 * This function runs in the editor's browser context.
 *
 * @return {Array<string|undefined>} Quota identifiers, including missing values.
 */
function readIds() {
	return window.wp.data
		.select( 'core/block-editor' )
		.getBlocks()
		.filter( ( block ) => block.name === 'rrze/appointment' )
		.map( ( block ) => block.attributes.bookingLimitId );
}

/**
 * Edits a positive personal limit using the published block's booking rules.
 *
 * @param {import('playwright').Page} page Authenticated Gutenberg page.
 * @return {Promise<boolean>} Whether both quota fields are available to an editor.
 */
async function configureLimit( page ) {
	await page.keyboard.press( 'Escape' );
	await page.evaluate( () => {
		const [ offer ] = window.wp.data
			.select( 'core/block-editor' )
			.getBlocks();
		window.wp.data
			.dispatch( 'core/block-editor' )
			.selectBlock( offer.clientId );
		window.wp.data
			.dispatch( 'core/interface' )
			.enableComplementaryArea( 'core', 'edit-post/block' );
	} );
	const rules = page.getByRole( 'button', {
		name: 'Booking rules',
		exact: true,
	} );
	await rules.waitFor();
	if ( ( await rules.getAttribute( 'aria-expanded' ) ) !== 'true' ) {
		await rules.click();
	}
	await page.getByLabel( 'Latest booking time', { exact: true } ).waitFor();
	const maximum = page.getByRole( 'spinbutton', {
		name: /limit|maximum|appointments|bookings/i,
	} );
	const period = page.locator(
		'select:has(option[value="day"]):has(option[value="week"]):has(option[value="month"])'
	);
	if ( ! ( await maximum.count() ) || ! ( await period.count() ) ) {
		return false;
	}
	await maximum.fill( '2' );
	await maximum.press( 'Tab' );
	await period.selectOption( 'month' );
	return true;
}

const browser = await chromium.launch( {
	channel: process.env.RRZE_AUDIT_BROWSER_CHANNEL || undefined,
} );
try {
	const page = await browser.newPage();
	await page.route( '**/*', ( route ) => {
		const url = new URL( route.request().url() );
		return url.protocol === 'http:' && url.origin === site.origin
			? route.continue()
			: route.abort();
	} );
	const loginUrl = new URL( 'wp-login.php', site ).href;
	const editUrl = new URL(
		'wp-admin/post.php?post=' + postId + '&action=edit',
		site
	).href;
	// The request client shares the browser's cookies and uses the normal WordPress login form.
	await page.request.get( loginUrl, { maxRedirects: 0 } );
	const login = await page.request.post( loginUrl, {
		form: {
			log: 'audit',
			pwd: (
				await readFile( resolve( root, 'admin-password.txt' ), 'utf8' )
			).trim(),
			redirect_to: editUrl,
			testcookie: '1',
		},
		maxRedirects: 0,
	} );
	if ( login.status() !== 302 ) {
		throw new Error(
			'The disposable WordPress administrator could not sign in (HTTP ' +
				login.status() +
				').'
		);
	}
	await page.goto( editUrl );
	await page.waitForFunction( () =>
		window.wp?.data
			?.select( 'core/block-editor' )
			?.getBlocks()
			.some( ( block ) => block.name === 'rrze/appointment' )
	);
	const [ original ] = await page.evaluate( readIds );
	const configured = await configureLimit( page );
	await page.evaluate( () => {
		const store = 'core/block-editor';
		const [ offer ] = window.wp.data.select( store ).getBlocks();
		window.wp.data.dispatch( store ).duplicateBlocks( [ offer.clientId ] );
	} );
	await page.waitForFunction(
		() =>
			window.wp.data.select( 'core/block-editor' ).getBlocks().length ===
			2
	);
	// The block edit component may assign the new ID in an effect after insertion.
	const assigned = await page
		.waitForFunction(
			() => {
				const ids = window.wp.data
					.select( 'core/block-editor' )
					.getBlocks()
					.map( ( block ) => block.attributes.bookingLimitId );
				return (
					ids.length === 2 &&
					ids.every( Boolean ) &&
					ids[ 0 ] !== ids[ 1 ]
				);
			},
			undefined,
			{ timeout: 5000 }
		)
		.then(
			() => true,
			( error ) => {
				if ( error.name === 'TimeoutError' ) {
					return false;
				}
				throw error;
			}
		);
	const beforeSave = await page.evaluate( readIds );
	await page.evaluate( () =>
		window.wp.data.dispatch( 'core/editor' ).savePost()
	);
	await page.reload();
	await page.waitForFunction(
		() =>
			window.wp?.data?.select( 'core/block-editor' )?.getBlocks()
				.length === 2
	);
	const reloaded = await page.evaluate( readIds );
	const settingsPersisted =
		configured &&
		( await page.evaluate( () => {
			const [ offer ] = window.wp.data
				.select( 'core/block-editor' )
				.getBlocks();
			return (
				offer.attributes.bookingLimit === 2 &&
				offer.attributes.bookingLimitPeriod === 'month'
			);
		} ) );
	console.log(
		JSON.stringify( {
			settingsPersisted,
			distinct: assigned,
			originalPreserved:
				Boolean( original ) && reloaded[ 0 ] === original,
			copyPersisted:
				Boolean( beforeSave[ 1 ] ) && reloaded[ 1 ] === beforeSave[ 1 ],
		} )
	);
} finally {
	await browser.close();
}
