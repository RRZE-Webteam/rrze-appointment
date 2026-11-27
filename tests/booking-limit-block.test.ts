import { describe, expect, it, jest } from '@jest/globals';
import { getBlockAttributes } from '@wordpress/blocks';
import type { BlockType } from '@wordpress/blocks';
import metadata from '../src/block.json';

// Gutenberg imports these ESM-only editor dependencies even when reading stored attributes.
jest.mock( 'marked', () => ( { Marked: jest.fn() } ) );
jest.mock(
	require.resolve( 'uuid', {
		paths: [ require.resolve( '@wordpress/blocks' ) ],
	} ),
	() => ( {
		v4: jest.fn(),
	} )
);

const block = metadata as unknown as BlockType;

describe( 'booking limit block settings', () => {
	it( 'loads an existing block with its personal limit disabled', () => {
		const attributes = getBlockAttributes( block, '', {
			title: 'Sprechstunde',
		} );

		expect( attributes.title ).toBe( 'Sprechstunde' );
		expect( attributes.bookingLimit ).toBe( 0 );
		expect( attributes.bookingLimitPeriod ).toBe( 'week' );
	} );

	it.each( [ 'day', 'week', 'month' ] )(
		'reads a saved limit per %s',
		( period ) => {
			const saved = { bookingLimit: 2, bookingLimitPeriod: period };
			expect( getBlockAttributes( block, '', saved ) ).toMatchObject(
				saved
			);
		}
	);
} );
