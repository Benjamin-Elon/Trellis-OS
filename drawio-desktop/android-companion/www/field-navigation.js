/** One application navigation; work destinations remain local to Work. */ // NEW
export const ROOT_DESTINATIONS = Object.freeze(['communities', 'messages', 'exchange', 'work']);
export const WORK_DESTINATIONS = Object.freeze(['work', 'garden', 'alerts']);

/** Persist only a valid destination, and never strand an identity without work on an empty Work tab. */ // NEW
export function navigationState(destination, workTab, hasWork) {
    return {
        destination: ROOT_DESTINATIONS.includes(destination) && (destination !== 'work' || hasWork) ? destination : 'communities',
        workTab: WORK_DESTINATIONS.includes(workTab) ? workTab : 'work',
        destinations: ROOT_DESTINATIONS.filter(value => value !== 'work' || hasWork)
    };
} // NEW
