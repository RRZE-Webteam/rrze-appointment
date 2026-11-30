import { useSelect } from '@wordpress/data';
import { useEffect } from '@wordpress/element';
import type { AppointmentEditorProps } from './types';

interface BlockTree {
	getBlockParents: ( id: string ) => string[];
	getBlockOrder: ( root?: string ) => string[];
	areInnerBlocksControlled: ( id: string ) => boolean;
	getBlockAttributes: ( id: string ) => { bookingLimitId?: string };
	wasBlockJustInserted: ( id: string, source?: string ) => boolean;
}

/**
 * Finds matching offers inside one document. Gutenberg stores the children of
 * a synced pattern in a separate entity, even when that pattern appears twice.
 *
 * @param tree Gutenberg selectors for this editor.
 * @param root Root block of the containing entity.
 * @param id   Previously saved offer identity.
 * @return Client IDs of offers with this identity in document order.
 */
function findOffers( tree: BlockTree, root: string, id: string ): string[] {
	const matches: string[] = [];
	for ( const child of tree.getBlockOrder( root ) ) {
		if ( tree.getBlockAttributes( child )?.bookingLimitId === id ) {
			matches.push( child );
		}
		if ( ! tree.areInnerBlocksControlled( child ) ) {
			matches.push( ...findOffers( tree, child, id ) );
		}
	}
	return matches;
}

/**
 * Detects pasted or duplicated subtrees, including when inserted before the original.
 *
 * @param tree Gutenberg selectors for this editor.
 * @param id   Client ID of an offer sharing the saved identity.
 * @return Whether Gutenberg just inserted this block or one of its parents.
 */
function isNewCopy( tree: BlockTree, id: string ): boolean {
	const subtree = [ id, ...tree.getBlockParents( id ) ];
	return subtree.some( ( block ) =>
		[ undefined, 'paste', 'inserter' ].some( ( source ) =>
			tree.wasBlockJustInserted( block, source )
		)
	);
}

/**
 * Persists an offer ID on first edit and gives ordinary Gutenberg copies a new
 * one. The original keeps its saved ID when moved or reopened.
 *
 * @param clientId      Live block ID, unique for each newly inserted copy.
 * @param savedId       Offer ID persisted in the block comment.
 * @param setAttributes Editor attribute update.
 */
export function useBookingLimitId(
	clientId: string,
	savedId: string | undefined,
	setAttributes: AppointmentEditorProps[ 'setAttributes' ]
): void {
	const needsId = useSelect(
		( select ) => {
			if ( ! savedId ) {
				return true;
			}
			const tree = select( 'core/block-editor' ) as BlockTree;
			const parents = tree.getBlockParents( clientId );
			const root =
				parents
					.filter( ( id ) => tree.areInnerBlocksControlled( id ) )
					.pop() || '';
			const matches = findOffers( tree, root, savedId );
			if ( matches.length < 2 ) {
				return false;
			}
			const original =
				matches.find( ( id ) => ! isNewCopy( tree, id ) ) ??
				matches[ 0 ];
			return original !== clientId;
		},
		[ clientId, savedId ]
	);
	useEffect( () => {
		if ( needsId ) {
			setAttributes( { bookingLimitId: clientId } );
		}
	}, [ clientId, needsId, setAttributes ] );
}
